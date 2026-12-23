import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createMcpHandler } from '../shared/mcp.mjs'
import { hashRecord, SYNC_MANIFEST_PATH, syncWithGitHub } from '../shared/github-sync.mjs'
import { metrics, normalizeRecord, toMarkdown } from '../shared/record.mjs'

const a = normalizeRecord({
  id: 'guji', batchNo: 'Batch 01', updatedAt: '2026-01-01T00:00:00.000Z',
  bean: { name: '古吉', origin: 'Ethiopia' },
  roast: { date: '2026-01-01', greenWeight: 250, roastedWeight: 215, machine: 'R1', level: '浅中烘' },
  events: { yellow: 240, fc: 480, sc: 540, drop: 600 },
  samples: Array.from({ length: 601 }, (_, second) => ({
    second, agtron: 120 - second / 10, crack: second >= 480 && second <= 490 ? 1 : 0,
    ror: second === 0 ? -8 : second === 1 ? 8 : 0, bt: second / 3
  })),
  cupping: { score: 84.25, notes: '原始手记', ratings: { 香气: 7 } },
  brews: [{ day: 5, method: 'V60' }]
})
const b = normalizeRecord({
  id: 'huila', updatedAt: a.updatedAt, bean: { name: 'Huila' },
  roast: { date: '2026-01-02', greenWeight: 200, roastedWeight: 174.5, dropAgtron: 59.625 },
  events: { yellow: 238.125, fc: 481.25, drop: 605 }, cupping: { score: 85.5 }
})
const request = (method, params = {}, id = 1) => ({ jsonrpc: '2.0', id, method, params })
const tool = (name, args, id) => request('tools/call', { name, arguments: args }, id)
async function call(handle, name, args, error) {
  const { result } = await handle(tool(name, args))
  const [{ type, text }] = result.content
  assert.equal(type, 'text')
  if (error) {
    assert.equal(result.isError, true, name)
    assert.match(text, error)
  } else {
    assert.ok(!result.isError, text)
    return JSON.parse(text)
  }
}

function archive(t, records = [a, b]) {
  const base = realpathSync(fileURLToPath(new URL('.', import.meta.url)))
  const dataDir = mkdtempSync(join(base, '.mcp-'))
  t.after(() => {
    assert.equal(dirname(realpathSync(dataDir)), base)
    rmSync(dataDir, { recursive: true })
  })
  const save = (id, data) => writeFileSync(join(dataDir, id + '.json'), JSON.stringify(data))
  save('index', records.map(r => r.id))
  for (const r of records) save(r.id, r)
  const read = id => JSON.parse(readFileSync(join(dataDir, id + '.json'), 'utf8'))
  return { dataDir, read, handle: createMcpHandler({ dataDir, allowWrite: true }) }
}

test('MCP 协商版本、保留请求 ID、忽略通知并列出七项工具及输入约束', async t => {
  const { handle, read } = archive(t)
  for (const protocolVersion of ['2024-11-05', '2025-03-26']) {
    const { jsonrpc, id, result } = await handle(request('initialize', { protocolVersion }, 'init'))
    assert.equal(jsonrpc, '2.0')
    assert.equal(id, 'init')
    assert.equal(result.protocolVersion, protocolVersion)
    assert.deepEqual(result.serverInfo, { name: 'roastloch-mcp', version: '1.0.0' })
    assert.ok(result.capabilities.tools && result.capabilities.resources)
  }
  const fallback = await handle(request('initialize', { protocolVersion: 'unknown' }))
  assert.equal(fallback.result.protocolVersion, '2025-03-26')
  assert.equal(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null)
  const notification = tool('update_roast_notes', { id: a.id, notes: 'unconfirmed' })
  delete notification.id
  assert.equal(await handle(notification), null)
  assert.deepEqual(read(a.id), a)
  assert.deepEqual(await handle(request('ping', {}, 0)), { jsonrpc: '2.0', id: 0, result: {} })
  assert.equal((await handle(request('missing'))).error.code, -32601)
  const { result: { tools } } = await handle(request('tools/list'))
  assert.deepEqual(tools.map(row => row.name).sort(), ['add_brew_log', 'analyze_roast', 'compare_roasts',
    'get_roast', 'list_roasts', 'update_roast_notes', 'update_roast_profile'])
  for (const { description, inputSchema } of tools) {
    assert.ok(description)
    assert.equal(inputSchema.type, 'object')
    assert.equal(inputSchema.additionalProperties, false)
  }
  const hints = Object.fromEntries(tools.map(row => [row.name, row.annotations]))
  for (const name of ['list_roasts', 'get_roast', 'compare_roasts', 'analyze_roast'])
    assert.deepEqual(hints[name], { readOnlyHint:true, destructiveHint:false, idempotentHint:true, openWorldHint:true }, name)
  assert.deepEqual(hints.update_roast_notes, { readOnlyHint:false, destructiveHint:true, idempotentHint:false, openWorldHint:true })
  assert.deepEqual(hints.add_brew_log, { readOnlyHint:false, destructiveHint:false, idempotentHint:false, openWorldHint:true })
  assert.deepEqual(hints.update_roast_profile, { readOnlyHint:false, destructiveHint:true, idempotentHint:true, openWorldHint:true })
})

test('MCP 列表、检索、摘要资源、Markdown 卡片与非法路径', async t => {
  const { handle } = archive(t)
  assert.equal((await call(handle, 'list_roasts', { limit: 1 })).length, 1)
  const rows = await call(handle, 'list_roasts', { query: 'eThIoPiA' })
  assert.equal(rows.length, 1)
  const expected = {
    id: a.id, batchNo: a.batchNo, date: a.roast.date, bean: a.bean, level: a.roast.level,
    machine: a.roast.machine, greenWeight: 250, roastedWeight: 215, metrics: metrics(a),
    events: a.events, cuppingScore: 84.25, brewCount: 1, sampleCount: 601, updatedAt: a.updatedAt
  }
  for (const [key, value] of Object.entries(expected)) assert.deepEqual(rows[0][key], value, key)
  assert.ok(!('samples' in rows[0]))
  const { result: { resources } } = await handle(request('resources/list'))
  const { result: { resourceTemplates } } = await handle(request('resources/templates/list'))
  assert.equal(resources[0].uri, 'roastloch://roasts')
  assert.equal(resourceTemplates[0].uriTemplate, 'roastloch://roast/{id}')
  const read = uri => handle(request('resources/read', { uri }))
  const summaries = await call(handle, 'list_roasts', {})
  for (const scheme of ['roastloch://', 'roastlab://']) {
    const [index] = (await read(scheme + 'roasts')).result.contents
    assert.equal(index.uri, scheme + 'roasts')
    assert.equal(index.mimeType, 'application/json')
    assert.deepEqual(JSON.parse(index.text), summaries)
    const [card] = (await read(scheme + 'roast/guji')).result.contents
    assert.equal(card.uri, scheme + 'roast/guji')
    assert.equal(card.mimeType, 'text/markdown')
    assert.equal(card.text, toMarkdown(a))
    assert.ok((await read(scheme + 'roast/../index')).error)
  }
})

test('MCP 按炉号查询，默认省略曲线，按预算等距抽样并保留里程碑和端点', async t => {
  const close = { ...a, id: 'close', batchNo: 'Batch 03', events: { yellow: 240, fc: 540, sc: 590, drop: 599 } }
  const { handle } = archive(t, [a, close])
  const full = await call(handle, 'get_roast', { id: a.batchNo })
  assert.ok(!('samples' in full))
  assert.equal(full.sampleCount, 601)
  assert.deepEqual(full.metrics, metrics(a))
  assert.deepEqual(full.cupping, a.cupping)
  assert.deepEqual(full.brews, a.brews)
  for (const [key, second] of Object.entries(a.events)) assert.deepEqual(full.eventSamples[key], a.samples[second])
  const get = maxSamples => call(handle, 'get_roast', { id: a.id, includeSamples: true, ...(maxSamples && { maxSamples }) })
  assert.deepEqual((await get(11)).samples, a.samples.filter(s => s.second % 60 === 0))
  assert.deepEqual((await get(5)).samples.map(s => s.second), [0, 240, 480, 540, 600])
  assert.deepEqual((await get(2)).samples, [a.samples[0], a.samples.at(-1)])
  const { samples } = await get()
  assert.equal(samples.length, 80)
  assert.ok(samples.every((s, i) => !i || s.second > samples[i - 1].second))
  for (const second of [0, ...Object.values(a.events)]) assert.ok(samples.some(s => s.second === second))
  const dense = await call(handle, 'get_roast', { id: close.id, includeSamples: true, maxSamples: 6 })
  assert.deepEqual(dense.samples.map(s => s.second), [0, 240, 540, 590, 599, 600])
})

test('MCP 对比按 B 减 A 保留小数精度和缺失值，阶段差值用百分点', async t => {
  const { handle } = archive(t)
  const result = await call(handle, 'compare_roasts', { idA: a.id, idB: b.batchNo })
  assert.deepEqual(result.a.bean, a.bean)
  assert.deepEqual(result.b.roast, b.roast)
  const { delta } = result
  assert.deepEqual(delta.events, { yellow: -1.875, fc: 1.25, sc: null, drop: 5 })
  assert.equal(delta.cuppingScore, 1.25)
  for (const key of ['loss', 'dtr', 'dropAgtron']) assert.equal(delta[key], metrics(b)[key] - metrics(a)[key])
  assert.equal(delta.phases.length, 3)
  const durations = [238.125, 243.125, 123.75]
  durations.forEach((seconds, i) => {
    assert.ok(Math.abs(delta.phases[i] - (seconds / 605 * 100 - [40, 40, 20][i])) < 1e-10)
  })
})

test('MCP 曲线分析排除下豆后空仓帧，推断缺失一爆不写回档案', async t => {
  const cooled = normalizeRecord({ ...a, samples: [...a.samples, { second: 601, agtron: 1, ror: 99 }] })
  const missing = normalizeRecord({ ...a, id: 'missing', events: { ...a.events, fc: null } })
  const { handle, read } = archive(t, [cooled, missing])
  const result = await call(handle, 'analyze_roast', { id: a.id })
  assert.deepEqual(result.phases.map(p => [p.seconds, p.percent, p.agtronPerMinute]),
    [[240, 40, 6], [240, 40, 6], [120, 20, 6]])
  assert.deepEqual(result.agtron, { start: 120, end: 60, max: 120, min: 60 })
  assert.deepEqual(result.ror, { peak: 8, mean: 0 })
  assert.ok(result.crackWindow.start <= 480 && result.crackWindow.end >= 490)
  assert.equal(result.crackWindow.count, 11)
  const { inference } = await call(handle, 'analyze_roast', { id: missing.id })
  assert.equal(inference.events.fc, 480)
  assert.ok(inference.notes.length)
  assert.deepEqual(read(missing.id), missing)
})

test('MCP 编辑回温点，详情与分析按烘焙阶段汇总实测温度、豆温升速与火力', async t => {
  const roast = normalizeRecord({ ...a, samples: [
    { second: 0, bt: 190, et: 205, bt_ror: -12, power: 70 },
    { second: 80, bt: 94, bt_ror: 0, power: 80 },
    { second: 240, bt: 150, bt_ror: 16, power: 60 },
    { second: 480, bt: 185, et: 220, power: 30 },
    { second: 600, bt: 197, bt_ror: 5, power: 0 },
    { second: 601, bt: 10, et: 20, bt_ror: -50, power: 100 }
  ] })
  const { handle, read } = archive(t, [roast, b])
  const id = roast.id
  await call(handle, 'update_roast_profile', { id, events: { tp: 80 } })
  const detail = await call(handle, 'get_roast', { id })
  const analysis = await call(handle, 'analyze_roast', { id })
  assert.equal(detail.events.tp, 80)
  assert.equal(analysis.tp, 80)
  assert.deepEqual(detail.eventSamples.tp, roast.samples[1])
  for (const result of [detail, analysis]) {
    assert.deepEqual(result.bt, { start: 190, min: 94, max: 197, end: 197 })
    assert.deepEqual(result.et, { start: 205, min: 205, max: 220, end: 220 })
    assert.deepEqual(result.bt_ror, { start: -12, min: -12, max: 16, end: 5 })
    assert.deepEqual(result.power, { start: 70, min: 0, max: 80, end: 0 })
    assert.equal(result.phases[0].bt.end, 150)
    assert.equal(result.phases[2].power.max, 30)
  }
  const compared = await call(handle, 'compare_roasts', { idA: b.id, idB: id })
  assert.equal(compared.delta.events.tp, null)
  assert.ok(!('power' in compared.a))
  assert.deepEqual(read(id).samples, roast.samples)
})

test('MCP 按累计爆裂密度选窗口，较短的密集爆裂优先于长时间零星爆裂', async t => {
  const density = { ...a, roast: { ...a.roast, audioUnit: 'density' },
    samples: a.samples.map(({ second }) => ({ second,
      crack: second >= 480 && second <= 495 ? 1 : second >= 520 && second <= 525 ? 45 : 0
    })) }
  const { handle } = archive(t, [density])
  const result = await call(handle, 'analyze_roast', { id: a.id })
  assert.deepEqual(result.crackWindow, { start: 520, end: 525, count: 6 })
})

test('MCP 手记默认追加，六维中英文评分键统一入库，冲煮排序和参数编辑均保留全部采样', async t => {
  const { handle, read } = archive(t)
  const update = async (name, changes) => {
    const before = read(a.id)
    await call(handle, name, { id: a.id, ...changes })
    const after = read(a.id)
    assert.ok(Date.parse(after.updatedAt) > Date.parse(before.updatedAt))
    assert.deepEqual(after, normalizeRecord(after))
    assert.deepEqual(after.samples, a.samples)
    if (name !== 'add_brew_log') assert.deepEqual(after.brews, before.brews)
    if (name !== 'update_roast_profile') assert.deepEqual(after.events, before.events)
    if (name !== 'update_roast_notes') assert.deepEqual(after.cupping, before.cupping)
    return after
  }
  const { cupping } = await update('update_roast_notes', {
    score: 86.25, flavors: ['红莓', 'jasmine'], notes: 'Clean finish',
    ratings: { aroma: 8.5, acidity: 8, sweetness: 10, body: 6, aftertaste: 9, balance: 0 }
  })
  assert.equal(cupping.score, 86.25)
  assert.deepEqual(cupping.flavors, ['红莓', 'jasmine'])
  assert.match(cupping.notes, /^原始手记\n+Clean finish$/)
  assert.deepEqual(cupping.ratings, { 香气: 8.5, 酸质: 8, 甜感: 10, 醇厚度: 6, 余韵: 9, 平衡感: 0 })
  const replaced = await update('update_roast_notes', {
    notesMode: 'replace', notes: '新笔记', ratings: { 平衡感: 7, 甜感: 8 }
  })
  assert.deepEqual(replaced.cupping, { ...cupping, notes: '新笔记',
    ratings: { ...cupping.ratings, 平衡感: 7, 甜感: 8 } })
  const brew = { day: 0, method: 'Origami', ratio: '1:15', temp: 93, tds: 1.24, ey: 18.6, notes: '花香' }
  assert.deepEqual((await update('add_brew_log', brew)).brews, [brew, ...a.brews])
  const edited = await update('update_roast_profile', {
    batchNo: 'Batch 03', bean: { name: '花魁' }, events: { fc: 482.5 },
    roast: { greenWeight: 251, roastedWeight: 214.75, machine: 'R2', chargeTemp: 200, level: '中烘' }
  })
  assert.equal(edited.batchNo, 'Batch 03')
  assert.deepEqual(edited.bean, { ...a.bean, name: '花魁' })
  assert.deepEqual(edited.events, { ...a.events, fc: 482.5 })
  assert.deepEqual(edited.roast, { ...a.roast,
    greenWeight: 251, roastedWeight: 214.75, machine: 'R2', chargeTemp: 200, level: '中烘' })
  assert.deepEqual(read('index'), [b.id, a.id])
  assert.deepEqual(read(b.id), b)
})

const writes = [
  ['update_roast_notes', { id: a.id, notes: 'append me' }],
  ['add_brew_log', { id: a.id, day: 2, method: 'V60' }],
  ['update_roast_profile', { id: a.id, bean: { name: 'new bean' } }]
]
test('MCP 本地默认只读，拒绝无效类型、越界值、额外字段、错误日期和逆序节点', async t => {
  const { dataDir, handle, read } = archive(t)
  const readonly = createMcpHandler({ dataDir })
  for (const [name, args] of writes) await call(readonly, name, args, /ROASTLOCH_ALLOW_WRITE=1.*--allow-write/)
  for (const [name, inputs] of [
    ['list_roasts', [{ limit: 0 }, { limit: 1.2 }, { query: 1 }]],
    ['get_roast', [{}, { id: '../outside' }, { id: a.id, includeSamples: 'true' },
      { id: a.id, maxSamples: 401 }, { id: a.id, maxSamples: 0 }]],
    ['compare_roasts', [{ idA: a.id }]],
    ['analyze_roast', [{ id: a.id, samples: [] }]],
    ['update_roast_notes', [{}, { score: -1 }, { score: 101 }, { score: '98' }, { ratings: { body: 11 } },
      { ratings: { nose: 7 } }, { flavors: ['胡椒', 0] }, { notes: 'edit', notesMode: 'erase' }, { samples: [] }]],
    ['add_brew_log', [{ day: -1, method: 'V60' }, { day: 5, method: ' ' }, { day: 1, method: 'V60', ey: 120 }]],
    ['update_roast_profile', [{ events: { tp: 0 } }, { events: { tp: 240 } }, { events: { tp: '80' } },
      { events: { yellow: 480 } }, { events: { drop: 0 } }, { roast: { greenWeight: -1 } },
      { roast: { dropAgtron: 301 } }, { roast: { date: '2026-02-29' } }, { bean: { unknown: 1 } }]]
  ]) {
    for (const input of inputs) await call(handle, name, name.startsWith('update') || name === 'add_brew_log'
      ? { id: a.id, ...input } : input, /./)
  }
  assert.deepEqual(read(a.id), a)
})

test('MCP 不覆盖同号的其他炉次，不让规范化合并原始重复帧', async t => {
  const duplicate = { ...a, samples: [...a.samples, { second: 600, bt: 198 }] }
  const other = { ...b, batchNo: a.batchNo }
  const { handle, read } = archive(t, [duplicate, other])
  await call(handle, 'update_roast_notes', { id: a.batchNo, notes: 'ambiguous' }, /ambiguous/i)
  await call(handle, 'add_brew_log', { id: a.id, day: 1, method: 'V60' }, /samples/i)
  assert.deepEqual(read(a.id), duplicate)
  assert.deepEqual(read(b.id), other)
})

test('MCP 编辑手记时遇到无法保留的节点或冲煮扩展字段，拒绝有损写入', async t => {
  const records = [
    { ...a, events: { ...a.events, other: 90 } },
    { ...b, brews: [{ day: 2, method: 'V60', comment: '保留批注' }] }
  ]
  const { handle, read } = archive(t, records)
  for (const r of records) {
    await call(handle, 'update_roast_notes', { id: r.id, notes: '新手记' }, /brews|events/i)
    assert.deepEqual(read(r.id), r)
  }
})

const repo = 'coffee/journal', branch = 'data/main', token = 'unit-test-only-credential'
const path = id => 'roastlab-sync/roasts/' + id + '.json'
function repository() {
  const files = new Map(), calls = []
  const fetchImpl = async (url, { method = 'GET', headers, body } = {}) => {
    const { pathname, searchParams } = new URL(url)
    const file = pathname.split('/contents/')[1]
    const data = body && JSON.parse(body)
    calls.push({ method, file, url, auth: new Headers(headers).get('Authorization'),
      branch: data?.branch ?? searchParams.get('ref') })
    if (pathname === '/repos/' + repo) return Response.json({ permissions: { push: true } })
    const current = files.get(file)
    if (method === 'GET') return current ? Response.json(current) : Response.json({}, { status: 404 })
    if (method !== 'PUT' || current?.sha !== data.sha) return Response.json({}, { status: 409 })
    const sha = 'rev-' + calls.length
    files.set(file, { sha, encoding: 'base64', content: data.content })
    return Response.json({ content: { sha } })
  }
  const read = file => JSON.parse(Buffer.from(files.get(file).content, 'base64').toString('utf8'))
  const sync = localRecords => syncWithGitHub({ config: { repo, branch, token }, fetchImpl, localRecords })
  const handle = token => createMcpHandler({ repo, branch, token, fetchImpl })
  return { read, sync, handle, files, calls, fetchImpl }
}

test('MCP 公开仓库无令牌可读，404 视为空，三项写操作均需 Contents 写权限', async () => {
  const remote = repository()
  assert.deepEqual(await call(remote.handle(), 'list_roasts', {}), [])
  await remote.sync([a])
  remote.calls.length = 0
  const handle = remote.handle()
  assert.equal((await call(handle, 'list_roasts', {}))[0].id, a.id)
  assert.equal((await call(handle, 'get_roast', { id: a.id })).sampleCount, 601)
  for (const [name, args] of writes) await call(handle, name, args, /ROASTLOCH_GITHUB_TOKEN.*Contents: Read and write/)
  assert.ok(remote.calls.some(c => c.file === SYNC_MANIFEST_PATH))
  assert.ok(remote.calls.some(c => c.file === path(a.id)))
  assert.ok(remote.calls.every(c => c.auth === null && c.method === 'GET' && c.branch === branch))
})

test('MCP 鉴权增量写回 GitHub，清单版本、摘要与另一设备拉取的完整记录一致', async () => {
  const remote = repository()
  await remote.sync([a, b])
  const unchanged = remote.read(SYNC_MANIFEST_PATH).roasts[b.id]
  remote.calls.length = 0
  const handle = remote.handle(token)
  for (const [name, args] of writes) await call(handle, name, args)
  const updated = remote.read(path(a.id))
  assert.deepEqual(updated.samples, a.samples)
  assert.match(updated.cupping.notes, /append me/)
  assert.equal(updated.brews[0].day, 2)
  assert.equal(updated.bean.name, 'new bean')
  assert.ok(Date.parse(updated.updatedAt) > Date.parse(a.updatedAt))
  const { roasts } = remote.read(SYNC_MANIFEST_PATH)
  assert.deepEqual(roasts[a.id], { updatedAt: updated.updatedAt, sha: remote.files.get(path(a.id)).sha,
    hash: hashRecord(updated) })
  assert.deepEqual(roasts[b.id], unchanged)
  for (const c of remote.calls) {
    assert.equal(c.auth, 'Bearer ' + token)
    assert.ok(!c.url.includes(token))
    if (c.file) assert.equal(c.branch, branch)
    if (c.method !== 'GET') assert.ok([path(a.id), SYNC_MANIFEST_PATH].includes(c.file))
  }
  assert.deepEqual((await remote.sync([a, b])).pulled, [updated])
})

test('MCP 读写之间另一台设备修改同一炉时，拒绝覆盖新手记', async () => {
  const remote = repository()
  await remote.sync([a])
  const edited = { ...a, updatedAt: '2026-01-02T00:00:00.000Z', cupping: { ...a.cupping, notes: '平板手记' } }
  let changed = false
  const handle = createMcpHandler({ repo, branch, token, fetchImpl: async (url, init) => {
    const response = await remote.fetchImpl(url, init)
    if (!changed && init.method === 'GET' && url.includes(path(a.id))) {
      changed = true
      await remote.sync([edited])
    }
    return response
  } })
  await call(handle, 'update_roast_notes', { id: a.id, notes: '旧版本追加' }, /./)
  assert.deepEqual(remote.read(path(a.id)), edited)
})

test('MCP 写完炉次后清单首次返回 503，仅重试清单，另一设备能拉取且手记不重复', async () => {
  const remote = repository()
  await remote.sync([a])
  remote.calls.length = 0
  let attempts = 0
  const handle = createMcpHandler({ repo, branch, token, fetchImpl: async (url, init) => {
    if (init.method === 'PUT' && url.endsWith(SYNC_MANIFEST_PATH) && ++attempts === 1) {
      return Response.json({}, { status: 503 })
    }
    return remote.fetchImpl(url, init)
  } })
  await call(handle, 'update_roast_notes', { id: a.id, notes: '只追加一次' })
  assert.equal(attempts, 2)
  assert.equal(remote.calls.filter(c => c.method === 'PUT' && c.file === path(a.id)).length, 1)
  const { pulled } = await remote.sync([a])
  assert.equal(pulled[0].cupping.notes, a.cupping.notes + '\n只追加一次')
  assert.deepEqual(pulled[0].samples, a.samples)
})

test('MCP 炉次已保存但清单持续写入失败时明确提示核对，避免再次追加', async () => {
  const remote = repository()
  await remote.sync([a])
  const handle = createMcpHandler({ repo, branch, token, fetchImpl: async (url, init) => {
    if (init.method === 'PUT' && url.endsWith(SYNC_MANIFEST_PATH)) throw Error(token)
    return remote.fetchImpl(url, init)
  } })
  await call(handle, 'update_roast_notes', { id:a.id, notes:'仅一次' }, /file saved.*manifest.*before repeating/i)
  assert.equal(remote.read(path(a.id)).cupping.notes, a.cupping.notes + '\n仅一次')
})

test('MCP 401 / 403 提示配置令牌，网络异常、工具和资源均不回显凭据', async () => {
  for (const status of [401, 403, 0]) {
    const handle = createMcpHandler({ repo, token: status ? '' : token, fetchImpl: async () => {
      if (!status) throw Error(token)
      return Response.json({ message: token }, { status })
    } })
    const reply = await handle(tool('list_roasts', {}))
    assert.equal(reply.result.isError, true)
    if (status) assert.match(reply.result.content[0].text, /ROASTLOCH_GITHUB_TOKEN/)
    assert.ok(!JSON.stringify(reply).includes(token))
  }
  const remote = repository()
  await remote.sync([{ ...a, bean: { ...a.bean, name: token } }])
  const handle = remote.handle(token)
  for (const message of [tool('list_roasts', {}), tool('get_roast', { id: a.id }),
    request('resources/read', { uri: 'roastloch://roast/guji' }), request('resources/read', { uri: 'roastloch://roasts' }),
    request('resources/read', { uri: 'roastlab://roast/guji' }), request('resources/read', { uri: 'roastlab://roasts' })]) {
    assert.ok(!JSON.stringify(await handle(message)).includes(token))
  }
})

function runServer(input, config = {}, args = [], nodeArgs = []) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^ROAST(?:LOCH|LAB)_/i.test(key)))
  return spawnSync(process.execPath, [...nodeArgs, 'mcp/server.mjs', ...args], {
    cwd: fileURLToPath(new URL('../', import.meta.url)), input, encoding: 'utf8', timeout: 10_000,
    env: { ...env, ...config }
  })
}

test('MCP GitHub 仓库、分支和令牌按 CLI、新变量、旧变量的顺序读取', () => {
  const url = 'https://api.github.com/repos/' + repo + '/contents/' + SYNC_MANIFEST_PATH + '?ref=' + encodeURIComponent(branch)
  const mock = `globalThis.fetch = async (url, { headers }) => {
    const ok = url === '${url}' && headers.Authorization === 'Bearer ${token}'
    return new Response(null, { status: ok ? 404 : 403 })
  }`
  const input = JSON.stringify(request('resources/read', { uri: 'roastloch://roasts' })) + '\n'
  for (const [config, args] of [
    [{ ROASTLAB_GITHUB_REPO: repo, ROASTLAB_GITHUB_BRANCH: branch, ROASTLAB_GITHUB_TOKEN: token }],
    [{ ROASTLOCH_GITHUB_REPO: repo, ROASTLOCH_GITHUB_BRANCH: branch, ROASTLOCH_GITHUB_TOKEN: token,
       ROASTLAB_GITHUB_REPO: 'old/repo', ROASTLAB_GITHUB_BRANCH: 'old', ROASTLAB_GITHUB_TOKEN: 'old' }],
    [{ ROASTLOCH_GITHUB_REPO: 'env/repo', ROASTLOCH_GITHUB_BRANCH: 'env', ROASTLOCH_GITHUB_TOKEN: 'env' },
      ['--github', repo, '--branch', branch, '--token', token]]
  ]) {
    const child = runServer(input, config, args, ['--import', 'data:text/javascript,' + encodeURIComponent(mock)])
    assert.equal(child.status, 0, child.stderr)
    assert.equal(JSON.parse(child.stdout).result?.contents[0].text, '[]')
  }
})

test('MCP 真实 stdio 逐行收发，跳过通知，解析错误后继续，CLI 与环境配置只操作临时目录', t => {
  const { dataDir, read } = archive(t)
  const input = [
    JSON.stringify(request('initialize', { protocolVersion: '2025-03-26' })),
    JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    '{bad json',
    JSON.stringify(tool('update_roast_notes', { id: a.id, notes: '测试换行\n结束' }, 2)),
    JSON.stringify(tool('get_roast', { id: a.id }, 'read')),
    JSON.stringify(request('ping', {}, 4)), ''
  ].join('\n')
  const readonly = { ROASTLOCH_DATA_DIR: dataDir, ROASTLOCH_ALLOW_WRITE: '0' }
  const legacy = { ROASTLAB_DATA_DIR: dataDir, ROASTLAB_ALLOW_WRITE: '1' }
  for (const [writable, config, args] of [
    [false, { ROASTLOCH_DATA_DIR: dataDir }],
    [true, { ROASTLOCH_DATA_DIR: dataDir, ROASTLOCH_ALLOW_WRITE: '1' }],
    [true, legacy],
    [false, { ...readonly, ...legacy, ROASTLAB_DATA_DIR: join(dataDir, 'missing') }],
    [true, { ...readonly, ROASTLOCH_DATA_DIR: join(dataDir, 'missing') }, ['--data-dir', dataDir, '--allow-write']]
  ]) {
    const before = read(a.id).cupping.notes
    const child = runServer(input, config, args)
    assert.equal(child.status, 0, child.stderr)
    const replies = child.stdout.trimEnd().split(/\r?\n/).map(line => JSON.parse(line))
    assert.deepEqual(replies.map(r => r.id), [1, null, 2, 'read', 4])
    assert.equal(replies[0].result.serverInfo.name, 'roastloch-mcp')
    assert.equal(replies[1].error.code, -32700)
    assert.equal(Boolean(replies[2].result.isError), !writable)
    const { cupping } = JSON.parse(replies[3].result.content[0].text)
    assert.equal(cupping.notes, before + (writable ? '\n测试换行\n结束' : ''))
    assert.deepEqual(cupping, read(a.id).cupping)
    assert.deepEqual(replies[4].result, {})
  }
  const invalid = runServer('', {}, ['--token', token, '--' + token])
  assert.equal(invalid.status, 1)
  assert.equal(invalid.stdout, '')
  assert.match(invalid.stderr, /^roastloch-mcp:/)
  assert.ok(!invalid.stderr.includes(token))
})
