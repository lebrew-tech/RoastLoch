import { parseRoasts, splitClassicVariation } from './import.mjs'
import { inferMissing } from './infer.mjs'
import { normalizeRecord } from './record.mjs'

export const NEXT_BRIDGE_CHANNEL = 'lebrew-roastsee-next-v1'

export function isAllowedOrigin(origin, currentOrigin) {
  if (typeof origin !== 'string' || !/^https?:\/\//.test(origin)) return false
  if (origin === currentOrigin || origin === 'https://lebrew-tech.github.io') return true
  const local = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::(\d{1,5}))?$/.exec(origin)
  return !!local && (local[1] === undefined || +local[1] <= 65535)
}

const positive = value => Number.isFinite(value) && value > 0 ? value : null
const color = value => positive(value) && value <= 300 ? value : null
const eventKeys = ['yellow', 'fc', 'sc', 'drop']

function localDate({ date, startedAt, ts }) {
  if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) return date
  const start = new Date(startedAt ?? ts)
  return Number.isFinite(start.getTime()) ? start.toLocaleDateString('sv-SE') : ''
}

function slug(value) {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9_-]+/g, '').slice(0, 96)
}

function liveIds(state) {
  const { deviceRecordId, recordNo, sessionId } = state
  const session = slug(sessionId)
  const count = Number.isSafeInteger(recordNo) ? 'r' + recordNo : ''
  // 炉次计数在设备重启后可重复。开炉时尚无设备编号，刷新网页后仍要能找到最初的 ID。
  const prefix = 'next-live-' + (localDate(state) || 'undated') + '-'
  return [slug(deviceRecordId), count && [count, session].filter(Boolean).join('-'), session]
    .filter(Boolean).map(key => (prefix + key).slice(0, 120))
}

function withEdits(record, saved) {
  if (!saved) return record
  const previous = saved.nextInferred
  const lines = (saved.cupping?.notes ?? '').split('\n')
  const index = previous?.note ? lines.lastIndexOf(previous.note) : -1
  if (index >= 0) lines.splice(index, 1)
  const keep = (key, value) => previous?.[key] === value ? null : value
  const temperatures = (saved.samples ?? []).filter(s => s.bt != null || s.et != null)
    .map(({ second, bt, et }) => ({ second, bt, et }))
  return {
    ...record, bean: saved.bean, cupping: { ...saved.cupping, notes: lines.join('\n') }, brews: saved.brews,
    batchNo: !saved.batchNo || saved.batchNo === saved.id ? record.batchNo : saved.batchNo,
    roast: {
      ...record.roast, ...saved.roast,
      date: saved.roast?.date || record.roast.date,
      audioUnit: record.roast.audioUnit,
      level: keep('level', saved.roast?.level),
      dropAgtron: record.roast.dropAgtron ?? keep('dropAgtron', saved.roast?.dropAgtron)
    },
    events: Object.fromEntries(eventKeys.map(k => [k, record.events[k] ?? keep(k, saved.events?.[k])])),
    samples: [...record.samples, ...temperatures]
  }
}

export function buildBridgeRecord(state, existingRecord) {
  const ids = liveIds(state)
  const id = [state.id, existingRecord?.id].find(id => ids.includes(id)) ?? ids[0]
  if (!id) throw Error('未收到有效的 NEXT 炉次编号')
  const samples = Array.from(state.samples?.values() ?? [], s => ({ ...s }))
  if (!samples.some(s => Number.isFinite(s.agtron_variation))) splitClassicVariation(samples, true)
  const { deviceRecordId, recordNo } = state
  const batchNo = deviceRecordId || (Number.isSafeInteger(recordNo) && recordNo > 0
    ? 'NEXT-' + String(recordNo).padStart(2, '0') : recordNo)
  const merged = withEdits({
    id, batchNo, source: 'NEXT Live',
    roast: { date: localDate(state), audioUnit: 'level', dropAgtron: color(state.dropAgtron) },
    events: { ...state.events }, samples
  }, existingRecord)
  merged.events.yellow ??= samples.find(s => s.yellowFlag === 1 && s.second > 0)?.second
  const record = normalizeRecord(merged)
  if (state.roasting !== false && record.events.drop == null) return record

  // inferMissing 可校正过早的黄点及偏晚的下豆点。实时桥的直测值始终锁定。
  const explicit = {
    events: Object.fromEntries(Object.entries(record.events).filter(([, value]) => value != null)),
    roast: { dropAgtron: record.roast.dropAgtron ?? undefined }
  }
  const inferred = inferMissing(record, { liveSamples: samples, explicit })
  const note = inferred.cupping.notes.slice(record.cupping.notes.length).trim()
  if (!note && inferred.roast.level === record.roast.level) return record
  return normalizeRecord({ ...inferred, nextInferred: {
    note,
    yellow: record.events.yellow == null ? inferred.events.yellow : null,
    fc: record.events.fc == null ? inferred.events.fc : null,
    drop: record.events.drop == null ? inferred.events.drop : null,
    dropAgtron: record.roast.dropAgtron == null ? inferred.roast.dropAgtron : null,
    level: !record.roast.level ? inferred.roast.level : ''
  } })
}

function historyRecords(history, existingRecords) {
  if (history?.format !== 'NEXT-HISTORY-2' ||
      !Array.isArray(history.samples) || history.schemaVersion || history.records || history.roasts) return null
  const parsed = parseRoasts(JSON.stringify(history), 'next-history.json')
  if (parsed.length !== 1 || parsed[0].source !== 'NEXT History') return null
  const id = 'next-history-' + (slug(history.recordId) || slug(history.crc32) || parsed[0].id)
  const saved = existingRecords.find(r => r.id === id)
  const record = normalizeRecord(withEdits({ ...parsed[0], id }, saved))
  return { records: [record], persist: true }
}

const validFrame = s => Number.isFinite(s?.second) && s.second >= 0

export function applyBridgeMessage(sessionMap, msg, existingRecords = []) {
  if (msg?.channel !== NEXT_BRIDGE_CHANNEL || msg.v !== 1) return null
  const { sessionId, type } = msg
  if (type === 'history') return historyRecords(msg.history, existingRecords)
  if (!['start', 'frame', 'milestones', 'snapshot'].includes(type) ||
      typeof sessionId !== 'string' || !slug(sessionId)) return null
  if (type === 'frame' && !validFrame(msg.sample)) return null
  if (type === 'snapshot' && (!Array.isArray(msg.samples) || !msg.samples.every(validFrame))) return null

  const previous = sessionMap.get(sessionId)
  const state = previous ?? {
    sessionId, date: localDate(msg), samples: [], events: {}, dropAgtron: null, roasting: true
  }
  if (typeof msg.deviceRecordId === 'string' && slug(msg.deviceRecordId)) state.deviceRecordId = msg.deviceRecordId
  if (Number.isSafeInteger(msg.recordNo)) state.recordNo = msg.recordNo
  const ids = state.id ? [state.id] : liveIds(state)
  const saved = existingRecords.find(r => ids.includes(r.id))
  // 重载时增量帧可能比握手快照先到，不能用单帧替换已保存的曲线。
  if (!previous && saved?.samples && type !== 'snapshot') {
    state.samples = saved.samples.filter(s => (s.bt == null && s.et == null) ||
      s.agtron != null || s.ror != null || s.crack != null)
  }
  if (type === 'start') state.roasting = true
  if (type === 'frame') {
    state.roasting = !state.events.drop
    const sample = msg.sample
    const i = state.samples.findIndex(s => s.second === sample.second)
    if (i >= 0) state.samples[i] = sample
    else {
      state.samples.push(sample)
      if (sample.second < state.samples.at(-2)?.second) state.samples.sort((a, b) => a.second - b.second)
    }
  }
  if (type === 'snapshot') {
    const bySecond = new Map(msg.samples.map(s => [s.second, s]))
    state.samples = [...bySecond.values()].sort((a, b) => a.second - b.second)
    state.roasting = msg.roasting === true
  }
  if (type === 'milestones' || type === 'snapshot') {
    for (const k of eventKeys) state.events[k] = positive(msg.events?.[k]) ?? state.events[k] ?? null
    state.dropAgtron = color(msg.dropAgtron) ?? state.dropAgtron
    if (state.events.drop) state.roasting = false
  }
  const record = buildBridgeRecord(state, saved)
  state.id = record.id
  sessionMap.set(sessionId, state)
  return { state, record, persist: !previous || type !== 'frame' }
}
