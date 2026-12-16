import Papa from 'papaparse'
import { normalizeRecord, roasterSample } from './record.mjs'

const key = name => String(name ?? '').toLowerCase().replace(/[\s_.-]/g, '')
const value = input => {
  if (typeof input === 'string') {
    input = input.trim().replace(',', '.')
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(input)) return null
    input = Number(input)
  }
  return Number.isFinite(input) ? input : null
}

function seconds(input) {
  const clock = /^(-?)(?:(\d+):)?(\d+):([0-5]?\d(?:[.,]\d+)?)$/.exec(String(input).trim())
  if (!clock) return value(input)
  const [, sign, hours, minutes, s] = clock
  if (hours && Number(minutes) >= 60) return null
  return (sign ? -1 : 1) * (Number(hours || 0) * 3600 + Number(minutes) * 60 + value(s))
}

const eventNames = new Map([
  ['tp', 'tp'], ['tptime', 'tp'], ['turningpoint', 'tp'], ['回温', 'tp'], ['回温点', 'tp'],
  ['yellow', 'yellow'], ['ytime', 'yellow'], ['黄点', 'yellow'], ['drye', 'yellow'], ['dryend', 'yellow'],
  ['fc', 'fc'], ['fctime', 'fc'], ['fcs', 'fc'], ['一爆', 'fc'], ['firstcrack', 'fc'],
  ['sc', 'sc'], ['sctime', 'sc'], ['scs', 'sc'], ['二爆', 'sc'], ['secondcrack', 'sc'],
  ['drop', 'drop'], ['dtime', 'drop'], ['下豆', 'drop'],
])

function readNodes(nodes) {
  const events = {}
  for (const [name, node] of Object.entries(nodes ?? {})) {
    const event = eventNames.get(key(node?.key ?? node?.label ?? name))
    const time = seconds(node?.time_s ?? node?.seconds ?? node?.second ?? node)
    if (event && time > 0) events[event] = time
  }
  return events
}

function tableTP(row, second) {
  const input = row.tp ?? row.回温 ?? row.回温点
  if (input == null && !row.event) return null
  // 采样行里的 1 是节点标记，00:01 则明确表示第 1 秒。
  if (second > 0 && (value(input) === 1 || eventNames.get(key(row.event || input)) === 'tp')) return second
  const time = seconds(input)
  return time > 0 ? time : null
}

function roasterChannels(row, fahrenheit = false) {
  const rate = value(row.btror ?? row.豆温ror)
  return {
    bt_ror: fahrenheit && rate != null ? rate * 5 / 9 : rate,
    power: value(row.power ?? row.火力 ?? row.gas),
  }
}

function readTable(text) {
  // Artisan 的 CSV 通常以制表符分隔，首行元数据与第二行表头列数不同。
  const line = text.split(/\r\n?|\n/).find(s => /(^|[,;\t])\s*"?\s*(time_?s?|time1|seconds?|t|时间)\s*"?\s*([,;\t]|$)/i.test(s))
  if (!line) throw Error('未识别表头，请提供带有时间和 Agtron 或 BT/ET 列的文件')
  const delimiter = line.includes('\t') ? '\t' : line.includes(';') ? ';' : ','
  const { data, errors } = Papa.parse(text, { delimiter, skipEmptyLines: 'greedy' })
  if (errors.length) throw Error('表格引号或分隔符有误')
  const index = data.findIndex(row => row.some(cell => /^(times?|time1|seconds?|t|时间)$/.test(key(cell))))
  if (index < 0) throw Error('缺少时间列')
  const meta = {}
  for (const cell of data.slice(0, index).flat()) {
    const pair = /^([^:]+):(.*)$/.exec(cell)
    if (pair) meta[key(pair[1])] = pair[2].trim()
  }
  return { columns: data[index], samples: data.slice(index + 1), meta }
}

function readRows({ columns, samples, records }) {
  const rows = samples ?? records
  if (!Array.isArray(rows) || !rows.length) throw Error('文件中没有采样数据')
  return rows.map((row, i) => {
    if (!row || typeof row !== 'object') throw Error('采样数据格式有误')
    if (!Array.isArray(row)) return Object.fromEntries(Object.entries(row).map(([name, v]) => [key(name), v]))
    if (!Array.isArray(columns) || row.length !== columns.length) {
      throw Error('第 ' + (i + 1) + ' 行采样与表头列数不符')
    }
    return Object.fromEntries(columns.map((name, j) => [key(name), row[j]]))
  })
}

function artisan(rows, doc, filename) {
  const meta = doc.meta ?? {}
  const stamp = row => seconds(row.time1 ?? row.time ?? row.times ?? row.second ?? row.seconds ?? row.t ?? row.时间)
  const events = readNodes(doc.nodes ?? doc.events)
  const charge = rows.find(row => key(row.event) === 'charge')
  const start = seconds(meta.charge) ?? (charge && stamp(charge)) ?? 0
  for (const [event, time] of Object.entries(readNodes(meta))) {
    if (time > start) events[event] = time - start
  }
  function temp(input, field) {
    const v = value(input)
    if (v == null || v === -1) return null
    return /f|℉/i.test(meta.unit || field) ? (v - 32) * 5 / 9 : v
  }
  const fields = Object.keys(rows[0])
  const bt = fields.find(k => /^(bt|beantemp(?:erature)?|豆温)(?:[(\[]?(?:°?[cf]|℃|℉)[)\]]?)?$/.test(k))
  const et = fields.find(k => /^(et|environment(?:al)?temp(?:erature)?|环境温|炉温)(?:[(\[]?(?:°?[cf]|℃|℉)[)\]]?)?$/.test(k))
  const samples = []
  for (const row of rows) {
    const time = stamp(row)
    if (time == null) throw Error('Artisan 时间无效')
    const second = seconds(row.time2) ?? (time - start)
    if (second < 0) continue
    const event = eventNames.get(key(row.event))
    if (event && second > 0) events[event] = second
    events.tp ??= tableTP(row, second)
    samples.push({ second, bt: temp(row[bt], bt), et: temp(row[et], et), agtron: value(row.agtron),
      ...roasterChannels(row, /f|℉/i.test(meta.unit || bt)) })
  }
  const roast = { date: meta.date?.replace(/^(\d\d)\.(\d\d)\.(\d{4})$/, '$3-$2-$1') }
  const data = samples.filter(s => !events.drop || s.second <= events.drop)
  if (!data.some(s => s.bt != null || s.et != null)) throw Error('缺少有效的 Agtron 或 BT/ET 温度')
  return normalizeRecord({ source: 'Artisan', bean: { name: filename }, roast, events, samples: data })
}

// 经典版把波动量标为 stable_agtron。忽略少量尖峰，保留与深烘读数同量级的独立色值。
export function splitClassicVariation(samples, bridge = false) {
  const pairs = samples.filter(s => s.agtron > 0 && (bridge ? Number.isFinite(s.stable_agtron) : s.stable_agtron > 0))
  const deltas = pairs.filter(s => bridge
    ? s.agtron >= 15 && s.agtron <= 220 && s.stable_agtron >= -30 &&
      s.stable_agtron <= 30 && s.stable_agtron <= s.agtron / 2
    : s.stable_agtron < s.agtron / 4)
  if (pairs.length && deltas.length / pairs.length >= 0.85) {
    for (const sample of samples) {
      sample.agtron_variation = sample.stable_agtron
      sample.stable_agtron = null
    }
  }
}

function telemetry(rows, doc, filename, batchNo) {
  const first = rows[0]
  const history = doc.format === 'NEXT-HISTORY-2'
  const live = doc.kind === 'live-data' || 'yellowflag' in first || 'recordno' in first || 'crackdensitypersapprox' in first
  const source = history ? 'NEXT History' : live ? 'NEXT Live' : 'curveagtron' in first ? 'NEXT Curve' : 'CSV'
  const events = readNodes(doc.nodes ?? doc.events)
  const audioUnit = 'crackdensitypersapprox' in first ? 'density' : 'audiolevel' in first ? 'level' : ''
  const samples = []
  for (const row of rows) {
    // time 是接收时钟，yellow_time 是秒表。只采纳 yellow_flag 的首个脉冲。
    const second = seconds('times' in row ? row.times : row.second ?? row.seconds ?? row.t ?? row.time ?? row.时间)
    if (second == null || second < 0) throw Error('采样时间必须是非负秒数')
    if (history && second > (events.drop ?? doc.durationSeconds)) continue
    events.tp ??= tableTP(row, second)
    if (!events.yellow && second > 0 && value(row.yellowflag) === 1) events.yellow = second
    const agtron = value(row.curveagtron ?? row.agtron)
    const crack = value(row.crackdensitypersapprox ?? row.audiolevel ?? row.crack ?? row.voice)
    samples.push({
      second, agtron: agtron === 32767 ? null : agtron,
      stable_agtron: value(row.stableagtron), agtron_variation: value(row.agtronvariation),
      ror: value(row.agtronror ?? row.ror), crack: crack === 32767 ? null : crack,
      bt: value(row.bt), et: value(row.et), ...roasterChannels(row),
    })
  }
  if ('curveagtron' in first && !('agtronvariation' in first)) splitClassicVariation(samples)
  const roast = { date: doc.deviceDate ?? doc.date ?? '', audioUnit, dropAgtron: events.drop && value(doc.nodes?.drop?.agtron) }
  const record = normalizeRecord({ source, bean: { name: filename }, batchNo, roast, events, samples })
  if (!record.samples.some(s => s.agtron > 0 || s.bt != null || s.et != null)) throw Error('没有有效色值或温度')
  return record
}

export function parseRoasts(text, filename = '') {
  if (typeof text !== 'string' || !text.trim()) throw Error('导入文件为空')
  const name = filename.split(/[\\/]/).pop().replace(/\.[^.]+$/, '')
  let doc
  if (/^\s*[[{]/.test(text)) {
    try { doc = JSON.parse(text.trim()) } catch { throw Error('JSON 文件格式错误') }
    const records = Array.isArray(doc) ? doc : doc.roasts ?? doc.records
    if (doc.schemaVersion === 'roast-record.v1') return [normalizeRecord(doc)]
    if (Array.isArray(records) && records.length && records.every(r => r?.schemaVersion === 'roast-record.v1')) {
      return records.map(r => normalizeRecord(r))
    }
    if (doc.schemaVersion || Array.isArray(doc)) throw Error('不支持的炉次记录格式')
  } else {
    doc = readTable(text.replace(/^\uFEFF/, ''))
  }
  const rows = readRows(doc)
  const first = rows[0]
  if ('time1' in first || !('curveagtron' in first || 'agtron' in first)) {
    return [artisan(rows, doc, name)]
  }
  // 1.2.3 同步设备前 ID 留空，炉次计数仍有效。只在计数对应唯一 ID 时并回同炉。
  const ids = new Map()
  for (const { devicerecordid: id, recordno } of rows) {
    if (!id || recordno == null || recordno === '') continue
    ids.set(recordno, ids.has(recordno) && ids.get(recordno) !== id ? null : id)
  }
  const groups = new Map()
  for (const row of rows) {
    const batch = String(row.roast ?? '').trim() || String(row.devicerecordid ?? '').trim()
      || String(ids.get(row.recordno) ?? row.recordno ?? doc.recordId ?? '').trim()
    if (!groups.has(batch)) groups.set(batch, [])
    groups.get(batch).push(row)
  }
  return Array.from(groups, ([batch, group]) => telemetry(group, doc, name, batch))
}

export function overlayArtisan(record, artisanRecord) {
  if (artisanRecord.source !== 'Artisan') throw Error('请提供 Artisan 温度文件')
  const events = { ...record.events }
  for (const [key, time] of Object.entries(artisanRecord.events)) events[key] ??= time
  const temperatures = artisanRecord.samples
    .filter(s => events.drop == null || s.second <= events.drop)
    .map(roasterSample)
  if (!temperatures.some(s => s.bt != null || s.et != null)) throw Error('烘焙时段内没有温度数据')
  return normalizeRecord({ ...record, events, samples: [...record.samples, ...temperatures], updatedAt: new Date().toISOString() })
}
