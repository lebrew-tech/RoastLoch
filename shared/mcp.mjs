import { lstatSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { checkEvents, phases, searchRecords } from './almanac.mjs'
import { openGitHubArchive, syncWithGitHub } from './github-sync.mjs'
import { phaseLabels } from './i18n.mjs'
import { inferMissing } from './infer-samples.mjs'
import { metrics, normalizeRecord, ratingKeys, toMarkdown } from './record.mjs'

const text = { type:'string' }
const requiredText = { ...text, pattern:'\\S' }
const positive = { type:'number', exclusiveMinimum:0 }
const percent = { type:'number', minimum:0, maximum:100 }
const id = { ...requiredText, description:'Roast ID or unique batch number' }
const english = ['aroma','acidity','sweetness','body','aftertaste','balance']
const fields = (keys, schema) => Object.fromEntries(keys.map(k => [k, schema]))
const object = (properties, required = []) => ({ type:'object', properties, required, additionalProperties:false })
const patch = properties => ({ ...object(properties), minProperties:1 })
const writes = new Set(['add_brew_log','update_roast_profile','update_roast_notes'])
// Write semantics: notes/profile can overwrite existing fields (destructive);
// notes append and brew logs add a new entry on every call (not idempotent),
// while re-applying the same profile patch changes nothing further.
// Every tool may reach the external GitHub archive, so all are open-world.
const writeHints = {
  update_roast_notes:{ destructiveHint:true, idempotentHint:false },
  add_brew_log:{ destructiveHint:false, idempotentHint:false },
  update_roast_profile:{ destructiveHint:true, idempotentHint:true }
}
const tool = (name, description, inputSchema) => ({
  name, description, inputSchema,
  annotations:{
    readOnlyHint:!writes.has(name),
    destructiveHint:writeHints[name]?.destructiveHint ?? false,
    idempotentHint:writeHints[name]?.idempotentHint ?? true,
    openWorldHint:true
  }
})

export const tools = [
  tool('list_roasts', 'Search roast summaries, newest roast date first. Times are seconds and DTR/loss are percentages.',
    object({ query:text, limit:{ type:'integer', minimum:1 } })),
  tool('get_roast', 'Read a roast with metrics, milestone snapshots and available BT/ET (°C), BT RoR (°C/min) and power (%) ranges. Raw samples are opt-in and downsampled.',
    object({ id, includeSamples:{ type:'boolean', default:false },
      maxSamples:{ type:'integer', minimum:2, maximum:400, default:80 } }, ['id'])),
  tool('compare_roasts', 'Compare two roasts. Deltas are B minus A in seconds, Agtron, percentage points or score points.',
    object({ idA:id, idB:id }, ['idA','idB'])),
  tool('analyze_roast', 'Analyze phases, BT/ET (°C), BT RoR (°C/min), power (%), Agtron decline, RoR and the densest 15 s of first crack (count is active frames). Inferences never change the roast.',
    object({ id }, ['id'])),
  tool('update_roast_notes', 'Edit cupping results. Notes append by default. Use one key per rating, in English or Chinese.',
    object({ id, score:percent, flavors:{ type:'array', items:requiredText },
      ratings:patch(fields([...ratingKeys,...english], { type:'number', minimum:0, maximum:10 })),
      notes:text, notesMode:{ type:'string', enum:['append','replace'], default:'append' }
    }, ['id'])),
  tool('add_brew_log', 'Append a brew by days after roasting. Temperature is °C, TDS and extraction yield are percentages.',
    object({ id, day:{ type:'integer', minimum:0 }, method:requiredText, ratio:requiredText,
      temp:{ type:'number', minimum:0, maximum:110 }, tds:percent, ey:percent, notes:text
    }, ['id','day','method'])),
  tool('update_roast_profile', 'Edit bean or roast details. Use grams, °C, YYYY-MM-DD and elapsed seconds for milestones.',
    object({ id, batchNo:requiredText,
      bean:patch({ name:requiredText, ...fields(['english','origin','estate','variety','process','altitude'], text) }),
      roast:patch({ date:requiredText, level:text, machine:text, greenWeight:positive, roastedWeight:positive,
        chargeTemp:positive, dropAgtron:{ ...positive, maximum:300 } }),
      events:patch(fields(['tp','yellow','fc','sc','drop'], positive))
    }, ['id']))
]

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v)

// Validate against exactly the subset of JSON Schema used by the registry above.
function validate(schema, value, path = 'arguments') {
  const fail = () => { throw Error('Invalid ' + path) }
  switch (schema.type) {
    case 'object':
      if (!isObject(value) || Object.keys(value).length < schema.minProperties) fail()
      for (const k of schema.required) if (!Object.hasOwn(value,k)) throw Error('Missing ' + path + '.' + k)
      for (const [k,v] of Object.entries(value)) {
        if (!Object.hasOwn(schema.properties,k)) throw Error('Unknown field in ' + path)
        validate(schema.properties[k], v, path + '.' + k)
      }
      break
    case 'array':
      if (!Array.isArray(value)) fail()
      for (const item of value) validate(schema.items, item, path)
      break
    case 'string':
      if (typeof value !== 'string' || (schema.pattern && !value.trim()) || (schema.enum && !schema.enum.includes(value))) fail()
      break
    case 'boolean':
      if (typeof value !== 'boolean') fail()
      break
    case 'integer':
    case 'number':
      if (!Number.isFinite(value) || (schema.type === 'integer' && !Number.isSafeInteger(value)) ||
          value <= schema.exclusiveMinimum || value < schema.minimum || value > schema.maximum) fail()
      break
  }
}

const defaultDir = fileURLToPath(new URL('../public/data/roasts/', import.meta.url))
const newest = (a,b) => b.roast.date.localeCompare(a.roast.date) || b.batchNo.localeCompare(a.batchNo,'zh',{ numeric:true })

function writeJSON(path, value) {
  const temp = path + '.' + crypto.randomUUID() + '.tmp'
  writeFileSync(temp, JSON.stringify(value, null, Array.isArray(value) ? 2 : 0) + '\n', { flag:'wx', mode:0o600 })
  try { renameSync(temp, path) }
  catch (error) {
    unlinkSync(temp)
    throw error
  }
}

function localArchive(dataDir = defaultDir) {
  const ids = []
  for (const file of readdirSync(dataDir, { withFileTypes:true })) {
    if (!file.name.endsWith('.json')) continue
    if (!file.isFile()) throw Error('Expected regular archive files')
    if (file.name !== 'index.json') ids.push(file.name.slice(0,-5))
  }
  function read(id) {
    const file = join(dataDir, id + '.json')
    if (!ids.includes(id) || !lstatSync(file).isFile()) throw Error('Invalid roast file')
    const content = readFileSync(file,'utf8').replace(/^\uFEFF/,'')
    try { return JSON.parse(content) }
    catch { throw Error('Invalid JSON in the roast archive') }
  }
  return {
    ids, read,
    save(record, original) {
      const records = ids.map(id => {
        const raw = read(id)
        if (raw.id !== id) throw Error('Archive ID mismatch')
        if (id !== record.id) return normalizeRecord(raw)
        if (!isDeepStrictEqual(raw, original)) throw Error('Roast changed during edit. Reload and retry.')
        return record
      })
      writeJSON(join(dataDir, record.id + '.json'), record)
      try { writeJSON(join(dataDir, 'index.json'), records.sort(newest).map(r => r.id)) }
      catch { throw Error('Roast saved but index.json needs rebuilding. Do not repeat the edit.') }
    }
  }
}

async function archive({ repo, branch, token, fetchImpl, dataDir }) {
  const config = { repo, branch, token }
  const store = repo ? await openGitHubArchive({ config, fetchImpl }) : localArchive(dataDir)
  const originals = new Map()
  async function read(id) {
    if (!originals.has(id)) {
      const raw = await store.read(id)
      if (raw?.id !== id || !id || id.trim() !== id) throw Error('Archive ID mismatch')
      originals.set(id, raw)
    }
    return normalizeRecord(originals.get(id))
  }
  async function list() {
    const records = []
    for (const id of store.ids) records.push(await read(id))
    return records.sort(newest)
  }
  async function find(id) {
    if (store.ids.includes(id)) return read(id)
    const matches = (await list()).filter(r => r.batchNo === id)
    if (matches.length > 1) throw Error('Ambiguous batch number. Use the roast ID.')
    if (!matches.length) throw Error('Roast not found')
    return matches[0]
  }
  async function save(record, previous) {
    const raw = originals.get(record.id)
    // Reject lossy normalization of duplicate timestamps, unknown channels or invalid samples.
    const changed = (rows, normalized) => rows.length !== normalized.length || rows.some((row, i) =>
      Object.keys(row).some(k => row[k] !== normalized[i][k]))
    if (changed(raw.samples ?? [], record.samples)) {
      throw Error('Cannot safely preserve the original samples. Check the source archive.')
    }
    if (changed(raw.brews ?? [],previous.brews) || changed([raw.events ?? {}],[previous.events])) {
      throw Error('Cannot safely preserve the original brews or events. Check the source archive.')
    }
    if (!repo) return store.save(record, raw)
    const result = await syncWithGitHub({ config, fetchImpl, localRecords:[record], expectedRecord:previous })
    if (!result.pushed.includes(record.id)) throw Error('Cloud edit conflict. Reload and retry.')
  }
  return { list, read, find, save }
}

function summary(r) {
  const { date, level, machine, greenWeight, roastedWeight } = r.roast
  return {
    id:r.id, batchNo:r.batchNo, date, bean:r.bean, level, machine, greenWeight, roastedWeight,
    metrics:metrics(r), events:r.events, cuppingScore:r.cupping.score,
    brewCount:r.brews.length, sampleCount:r.samples.length, updatedAt:r.updatedAt
  }
}

function nearest(rows, second) {
  if (!rows.length || second == null) return null
  return rows.reduce((a,b) => Math.abs(a.second - second) <= Math.abs(b.second - second) ? a : b)
}

// Keep both endpoints. Pin each milestone to its nearest available interior slot.
function downsample(rows, markers, limit = 80) {
  if (rows.length <= limit) return rows
  const stride = (rows.length - 1) / (limit - 1)
  const indices = Array.from({ length:limit }, (_, i) => Math.round(i * stride))
  const pinned = new Set([0,rows.length-1])
  for (const marker of markers) {
    const target = rows.indexOf(marker)
    if (target < 0 || pinned.has(target)) continue
    const available = indices.filter(i => !pinned.has(i))
    if (!available.length) break
    const closest = available.reduce((a,b) => Math.abs(a-target) <= Math.abs(b-target) ? a : b)
    indices[indices.indexOf(closest)] = target
    pinned.add(target)
  }
  return indices.sort((a,b) => a-b).map(i => rows[i])
}

function roasterStats(rows) {
  const stats = {}
  for (const row of rows) for (const key of ['bt','et','bt_ror','power']) {
    const value = row[key]
    if (value == null) continue
    const range = stats[key] ??= { start:value, min:value, max:value }
    range.end = value
    range.min = Math.min(range.min, value)
    range.max = Math.max(range.max, value)
  }
  return stats
}

const phaseNames = phaseLabels('en')
function curveStats(rows, events) {
  const { yellow, fc, drop } = events
  const boundaries = [0,yellow,fc,drop]
  const stages = phases(events).map((percent,i) => {
    const start = boundaries[i], end = boundaries[i+1]
    const seconds = end - start
    const stage = rows.filter(s => s.second >= start && s.second <= end)
    const first = stage.find(s => s.agtron != null)
    const last = stage.findLast(s => s.agtron != null)
    const agtronPerMinute = first && last !== first
      ? (first.agtron - last.agtron) * 60 / (last.second - first.second) : null
    return { name:phaseNames[i], seconds, percent, agtronPerMinute, ...roasterStats(stage) }
  })
  return { phases:stages, ...roasterStats(rows) }
}

function detail(r, { includeSamples, maxSamples } = {}) {
  const { samples, ...record } = r
  const m = metrics(r)
  const eventSamples = Object.fromEntries(Object.entries(r.events).map(([k,v]) => [k, nearest(samples, v)]))
  return {
    ...record, metrics:m, ...curveStats(samples.filter(s => s.second <= m.duration),r.events),
    eventSamples, sampleCount:samples.length,
    ...(includeSamples && { samples:downsample(samples, Object.values(eventSamples), maxSamples) })
  }
}

const difference = (a,b) => a == null || b == null ? null : b - a
function compare(a,b) {
  return { a,b, delta:{
    events:Object.fromEntries(Object.keys({ ...a.events,...b.events }).map(k => [k,difference(a.events[k],b.events[k])])),
    dropAgtron:difference(a.metrics.dropAgtron,b.metrics.dropAgtron),
    dtr:difference(a.metrics.dtr,b.metrics.dtr), loss:difference(a.metrics.loss,b.metrics.loss),
    cuppingScore:difference(a.cupping.score,b.cupping.score),
    phases:phaseNames.map((_,i) => difference(a.phases[i]?.percent,b.phases[i]?.percent))
  } }
}

// Density is measured in cracks/s. Level is an ordinal signal, so count active frames instead.
function denseWindow(rows, { fc, sc }, unit) {
  if (fc == null) return null
  const audio = rows.filter(s => s.crack > 0 && s.second >= fc && (sc == null || s.second < sc))
  const weight = s => unit === 'density' ? s.crack : 1
  let best = null, left = 0, score = 0, max = 0
  for (let i = 0; i < audio.length; i++) {
    const end = audio[i].second
    score += weight(audio[i])
    while (end - audio[left].second > 15) score -= weight(audio[left++])
    if (score > max) {
      max = score
      best = { start:audio[left].second, end, count:i - left + 1 }
    }
  }
  return best
}

function analyze(r) {
  const m = metrics(r)
  const rows = r.samples.filter(s => s.second <= m.duration)
  const agtron = { start:null, end:null, max:null, min:null }
  let peak = null, sum = 0, count = 0
  for (const s of rows) {
    if (s.agtron != null) {
      agtron.start ??= s.agtron
      agtron.end = s.agtron
      agtron.max = Math.max(agtron.max ?? -Infinity,s.agtron)
      agtron.min = Math.min(agtron.min ?? Infinity,s.agtron)
    }
    if (s.ror != null) {
      peak = Math.max(peak ?? -Infinity,s.ror)
      sum += s.ror
      count++
    }
  }
  const { events, roast, cupping } = inferMissing({ ...r, cupping:{ notes:'' } })
  return {
    id:r.id, metrics:m, ...curveStats(rows,r.events), ...(r.events.tp != null && { tp:r.events.tp }),
    agtron, ror:{ peak, mean:count ? sum/count : null },
    crackWindow:denseWindow(rows,events,roast.audioUnit), inference:{ events, roast, notes:cupping.notes }
  }
}

function edit(name, { id, ...patch }, r) {
  if (!Object.keys(patch).length) throw Error('Specify a field to update')
  const updatedAt = new Date(Math.max(Date.now(), Date.parse(r.updatedAt) + 1)).toISOString()
  const next = { ...r, updatedAt }
  if (name === 'update_roast_notes') {
    const { notes, notesMode, ratings, ...fields } = patch
    const cupping = { ...r.cupping, ...fields, ratings:{ ...r.cupping.ratings } }
    if (notesMode && notes == null) throw Error('notesMode requires notes')
    if (notes != null) {
      if (notesMode !== 'replace' && !notes.trim()) throw Error('Cannot append an empty note')
      cupping.notes = notesMode === 'replace' ? notes : [cupping.notes,notes.trim()].filter(Boolean).join('\n')
    }
    for (const [key,value] of Object.entries(ratings ?? {})) {
      const label = ratingKeys[english.indexOf(key)] ?? key
      if (key !== label && Object.hasOwn(ratings,label)) throw Error('Duplicate rating')
      cupping.ratings[label] = value
    }
    next.cupping = cupping
  } else if (name === 'add_brew_log') {
    next.brews = [...r.brews,patch]
  } else {
    next.batchNo = patch.batchNo ?? r.batchNo
    for (const key of ['bean','roast','events']) next[key] = { ...r[key], ...patch[key] }
  }
  const record = normalizeRecord(next)
  if (name === 'update_roast_profile') checkEvents(record.events, 'en')
  return record
}

async function callTool({ name, arguments:args = {} }, options) {
  const definition = tools.find(tool => tool.name === name)
  if (!definition) throw Error('Unknown tool')
  validate(definition.inputSchema,args)
  if (writes.has(name)) {
    if (options.repo && !options.token?.trim()) throw Error('Set ROASTLOCH_GITHUB_TOKEN with Contents: Read and write to edit GitHub records.')
    if (!options.repo && options.allowWrite !== true) throw Error('Local archive is read-only. Set ROASTLOCH_ALLOW_WRITE=1 or use --allow-write.')
  }
  const store = await archive(options)
  if (name === 'list_roasts') {
    const matches = searchRecords(await store.list(), args.query ?? '')
    return matches.slice(0,args.limit).map(summary)
  }
  if (name === 'compare_roasts') return compare(detail(await store.find(args.idA)),detail(await store.find(args.idB)))
  const r = await store.find(args.id)
  if (name === 'get_roast') return detail(r,args)
  if (name === 'analyze_roast') return analyze(r)
  if (!writes.has(name)) throw Error('Unknown tool')
  const record = edit(name,args,r)
  await store.save(record,r)
  return detail(record)
}

const index = { name:'Roast index', uri:'roastloch://roasts', mimeType:'application/json' }
const card = { name:'Roast card', uriTemplate:'roastloch://roast/{id}', mimeType:'text/markdown' }
const rpcError = (id, code, message) => ({ jsonrpc:'2.0', id, error:{ code, message } })
const versions = ['2024-11-05','2025-03-26']

export function createMcpHandler(options = {}) {
  const token = options.token?.trim()
  // Protect error text, JSON data, Markdown (before escaping), and reflected request IDs.
  const redact = value => !token ? value : JSON.parse(JSON.stringify(value, (_,v) =>
    typeof v === 'string' ? v.replaceAll(token,'[REDACTED]') : v))
  async function dispatch(request) {
    if (!isObject(request) || request.jsonrpc !== '2.0' || typeof request.method !== 'string') {
      return rpcError(null,-32600,'Invalid request')
    }
    const { id, method, params = {} } = request
    if (id === undefined) return null
    if (typeof id !== 'string' && !Number.isSafeInteger(id)) return rpcError(null,-32600,'Invalid request ID')
    if (!isObject(params)) return rpcError(id,-32602,'Invalid parameters')
    const ok = result => ({ jsonrpc:'2.0', id, result })
    switch (method) {
      case 'initialize':
        return ok({
          protocolVersion:versions.includes(params.protocolVersion) ? params.protocolVersion : versions.at(-1),
          capabilities:{ tools:{}, resources:{} }, serverInfo:{ name:'roastloch-mcp', version:'1.0.0' }
        })
      case 'ping': return ok({})
      case 'tools/list': return ok({ tools })
      case 'tools/call':
        try {
          const data = await callTool(params,options)
          return ok({ content:[{ type:'text', text:JSON.stringify(redact(data)) }] })
        } catch (error) {
          return ok({ isError:true, content:[{ type:'text', text:error.message }] })
        }
      case 'resources/list': return ok({ resources:[index] })
      case 'resources/templates/list': return ok({ resourceTemplates:[card] })
      case 'resources/read': {
        const { uri } = params
        if (typeof uri !== 'string') return rpcError(id,-32602,'Expected a resource URI')
        const canonical = uri.replace(/^roastlab:/,'roastloch:')
        const match = /^roastloch:\/\/roast\/([a-zA-Z0-9_-]{1,120})$/.exec(canonical)
        if (canonical !== index.uri && !match) return rpcError(id,-32002,'Resource not found')
        try {
          const store = await archive(options)
          const text = match ? toMarkdown(redact(await store.read(match[1])))
            : JSON.stringify(redact((await store.list()).map(summary)))
          return ok({ contents:[{ uri, mimeType:(match ? card : index).mimeType, text }] })
        } catch (error) {
          return rpcError(id,-32002,error.message)
        }
      }
      default: return rpcError(id,-32601,'Method not found')
    }
  }

  return async request => {
    if (!Array.isArray(request)) return redact(await dispatch(request))
    if (!request.length) return rpcError(null,-32600,'Invalid request')
    const responses = []
    for (const item of request) {
      const response = await dispatch(item)
      if (response) responses.push(response)
    }
    return responses.length ? redact(responses) : null
  }
}
