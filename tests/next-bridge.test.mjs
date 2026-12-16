import test from 'node:test'
import assert from 'node:assert/strict'
import { NEXT_BRIDGE_CHANNEL, applyBridgeMessage, buildBridgeRecord, isAllowedOrigin } from '../shared/next-bridge.mjs'
import { normalizeRecord } from '../shared/record.mjs'
import { connectNext } from '../src/next-bridge.js'

const envelope = { channel: 'lebrew-roastsee-next-v1', v: 1, sessionId: 'A-01', date: '2026-12-15' }
const message = (type, fields) => ({ ...envelope, type, ...fields })

test('NEXT 只允许完整同源地址、官方 Pages 和本地 HTTP(S) 端口', () => {
  const origin = 'https://lab.example'
  for (const url of [origin, 'https://lebrew-tech.github.io', 'http://127.0.0.1:8000',
    'https://127.0.0.1', 'https://localhost:5173', 'http://localhost']) {
    assert.equal(isAllowedOrigin(url, origin), true, url)
  }
  for (const url of ['https://evil.localhost.com', 'http://localhost.evil', 'http://localhost:99999',
    'https://lebrew-tech.github.io.evil', 'https://localhost/console', 'http://localhost@evil.example',
    'http://lab.example', 'file://', 'null', '', undefined]) {
    assert.equal(isAllowedOrigin(url, origin), false, url)
  }
  assert.equal(isAllowedOrigin('null', 'null'), false)
})

test('忽略其他频道、错误版本、非法采样与未知类型，无效消息不创建会话', () => {
  assert.equal(NEXT_BRIDGE_CHANNEL, envelope.channel)
  const sessions = new Map()
  for (const invalid of [null, message('start', { v: 2 }), message('start', { channel: 'other' }),
    message('start', { sessionId: '' }), message('frame', { sample: { second: -1 } }),
    message('snapshot', { samples: [{ second: Infinity }] }), message('unknown')]) {
    assert.equal(applyBridgeMessage(sessions, invalid), null)
  }
  assert.equal(sessions.size, 0)
})

test('开炉后迟到的设备标识不拆炉，双通道同秒更新并按时间排序，刷新后快照仍能匹配', () => {
  const sessions = new Map()
  const started = applyBridgeMessage(sessions, message('start'))
  assert.ok(started.persist && started.state.roasting)
  assert.equal(started.record.roast.machine, '')
  const info = { recordNo: 0, deviceRecordId: 'A01234' }
  const send = sample => applyBridgeMessage(sessions, message('frame', { ...info, sample }))
  send({ second: 1, agtron: 95, stable_agtron: 94 })
  send({ second: 0, agtron: 0, stable_agtron: 32767 })
  const live = send({ second: 1, agtron: 91, stable_agtron: 90.8, ror: -4, crack: 0 })
  assert.equal(live.record.id, started.record.id)
  assert.equal(live.persist, false)
  assert.deepEqual(live.record.samples.map(s => [s.second, s.agtron, s.stable_agtron, s.ror, s.crack]),
    [[0, null, null, null, null], [1, 91, 90.8, -4, 0]])
  const marked = applyBridgeMessage(sessions, message('milestones', { events: { yellow: 1, fc: 230 } }))
  assert.ok(marked.persist)
  const snapshot = message('snapshot', {
    ...info, samples: [{ second: 0, agtron: 100 }, { second: 0, agtron: 99 }, { second: 260, agtron: 62 }],
    events: { drop: 260 }, dropAgtron: 62, roasting: false
  })
  const final = applyBridgeMessage(sessions, snapshot)
  assert.ok(final.persist && !final.state.roasting)
  assert.deepEqual(final.record.events, { yellow: 1, fc: 230, sc: null, drop: 260 })
  assert.deepEqual(final.record.samples.map(s => s.agtron), [99, 62])
  assert.equal(final.record.roast.level, '中烘')
  const restored = applyBridgeMessage(new Map(), snapshot, [final.record])
  assert.equal(restored.record.id, started.record.id)
  assert.equal(restored.record.events.fc, 230)
})

test('首个实时帧可独立开炉，ID 安全且有长度上限，相同炉号跨会话不混写', () => {
  const first = message('frame', { recordNo: 7, sample: { second: 0, agtron: 90 } })
  const live = applyBridgeMessage(new Map(), first)
  assert.equal(live.persist, true)
  assert.match(live.record.id, /^next-live-2026-12-15-r7/)
  const other = applyBridgeMessage(new Map(), { ...first, sessionId: 'A-02' }, [live.record])
  assert.notEqual(other.record.id, live.record.id)
  const state = { ...envelope, deviceRecordId: '../DEV/' + 'Z'.repeat(180) }
  assert.match(buildBridgeRecord(state).id, /^next-live-2026-12-15-dev/)
  assert.match(buildBridgeRecord(state).id, /^[a-z0-9_-]{1,120}$/)
})

test('实时炉号仅为正整数补 NEXT 前缀，优先使用设备编号并保留用户自定炉号', () => {
  const start = message('start', { recordNo: 1 })
  const { record } = applyBridgeMessage(new Map(), start)
  assert.equal(record.batchNo, 'NEXT-01')
  assert.equal(buildBridgeRecord({ ...start, recordNo: 123 }).batchNo, 'NEXT-123')
  assert.equal(buildBridgeRecord({ ...start, deviceRecordId: 'DEV-1' }).batchNo, 'DEV-1')
  for (const recordNo of [0, -1, 1.5]) {
    assert.doesNotMatch(buildBridgeRecord({ ...start, recordNo }).batchNo, /^NEXT-/)
  }
  const snapshot = { ...start, type: 'snapshot', samples: [], roasting: true }
  for (const batchNo of ['我的炉号', '1']) {
    const saved = { ...record, batchNo }
    assert.equal(applyBridgeMessage(new Map(), snapshot, [saved]).record.batchNo, batchNo)
  }
})

test('只有会话、已知炉号、已知设备编号三种开炉状态都可在刷新后找回', () => {
  const info = { recordNo: 4, deviceRecordId: '04ef' }
  for (const ids of [{}, { recordNo: 4 }, info]) {
    const saved = applyBridgeMessage(new Map(), message('start', ids)).record
    const snapshot = message('snapshot', { ...info, samples: [{ second: 1, agtron: 111 }], roasting: true })
    const restored = applyBridgeMessage(new Map(), snapshot, [saved])
    assert.equal(restored.record.id, saved.id)
  }
})

test('恢复连接后若先收到增量帧，保留之前的曲线直到快照到达', () => {
  const first = message('frame', { sample: { second: 1, agtron: 105 } })
  const saved = applyBridgeMessage(new Map(), first).record
  const sessions = new Map()
  const frame = message('frame', { sample: { second: 2, agtron: 104 } })
  const resumed = applyBridgeMessage(sessions, frame, [saved]).record
  assert.deepEqual(resumed.samples.map(s => s.second), [1, 2])
  const snapshot = message('snapshot', { samples: [first.sample, {second: 2, agtron: 103}], roasting: true })
  assert.equal(applyBridgeMessage(sessions, snapshot, [resumed]).record.samples[1].agtron, 103)
})

test('保留部分填写的手工信息，迟到的黄点触发帧不覆盖已校准的黄点', () => {
  const saved = { bean: { name: '手动豆名' }, events: { yellow: 178 }, cupping: { score: 83 } }
  const r = buildBridgeRecord({ ...envelope, samples: [{ second: 210, agtron: 97, yellowFlag: 1 }] }, saved)
  assert.equal(r.bean.name, '手动豆名')
  assert.equal(r.roast.machine, '')
  assert.equal(r.cupping.score, 83)
  assert.equal(r.events.yellow, 178)
})

test('NEXT 重传保留手填回温点和叠加的烘豆机轨道，色值仍取新快照', () => {
  const saved = buildBridgeRecord({ ...envelope, events: { tp: 60 }, samples: [
    { second: 60, agtron: 99, bt: 85, bt_ror: 0 }, { second: 61, power: 0 }
  ] })
  const snapshot = message('snapshot', { samples: [{ second: 60, agtron: 98 }], roasting: true })
  const { record } = applyBridgeMessage(new Map(), snapshot, [saved])
  assert.equal(record.events.tp, 60)
  assert.deepEqual(record.samples, [{ ...saved.samples[0], agtron: 98 }, saved.samples[1]])
})

test('经典波动量达到 85% 时归回波动轨，深烘色值与原始样本保留', () => {
  const samples = Array.from({ length: 20 }, (_, second) =>
    ({ second, agtron: 105, stable_agtron: second < 3 ? 100 : second % 2 ? -0.5 : 30 }))
  const state = { ...envelope, samples, roasting: true }
  const classic = buildBridgeRecord(state)
  assert.ok(classic.samples.every(s => s.stable_agtron === null))
  assert.equal(classic.samples[3].agtron_variation, -0.5)
  assert.equal(samples[3].stable_agtron, -0.5)
  samples[3].stable_agtron = 100
  assert.equal(buildBridgeRecord(state).samples[0].stable_agtron, 100)
  state.samples = [{ second: 7, agtron: 22, stable_agtron: 21.8 }]
  assert.equal(buildBridgeRecord(state).samples[0].stable_agtron, 21.8)
})

test('收炉才启用测距、音频和峰顶推断，直测里程碑、人工笔记和叠加温度受保护', () => {
  const samples = Array.from({ length: 43 }, (_, i) => ({
    second: i * 10, agtron: i > 40 ? 35 : i === 18 ? 120 : 71,
    distance: i > 40 ? 190 : 300, crack: i >= 37 && i <= 40 ? 3 : 0
  }))
  const active = buildBridgeRecord({ ...envelope, samples, roasting: true })
  assert.equal(active.events.fc, null)
  assert.equal(active.roast.level, '')
  const edited = normalizeRecord({
    ...active, bean: { name: '花魁', origin: '埃塞俄比亚' },
    roast: { ...active.roast, machine: 'M', greenWeight: 240, roastedWeight: 201, chargeTemp: 168 },
    samples: [...active.samples, { second: 180, bt: 145 }],
    cupping: { score: 86, flavors: ['莓果'], notes: '测试手记' }, brews: [{ method: 'V60', day: 7 }]
  })
  const snapshot = message('snapshot', { samples, roasting: false })
  const { record } = applyBridgeMessage(new Map(), snapshot, [edited])
  assert.deepEqual(record.events, { yellow: 180, fc: 370, sc: null, drop: 400 })
  assert.equal(record.roast.dropAgtron, 71)
  assert.equal(record.roast.level, '浅中烘')
  assert.match(record.cupping.notes, /^测试手记\n【自动推断补全】.*测距.*黄点.*音频/)
  const repeated = applyBridgeMessage(new Map(), snapshot, [record]).record
  assert.equal(repeated.cupping.notes, record.cupping.notes)
  assert.deepEqual(normalizeRecord(repeated), repeated)
  const late = { ...snapshot, events: { yellow: 75, fc: 350, drop: 420 }, dropAgtron: 51 }
  const corrected = applyBridgeMessage(new Map(), late, [repeated]).record
  assert.equal(corrected.roast.level, '中深烘')
  assert.equal(corrected.events.fc, 350)
  assert.equal(corrected.cupping.notes, '测试手记')
  const manual = normalizeRecord({
    ...repeated, events: { ...repeated.events, fc: 374 }, roast: { ...repeated.roast, level: '自定义' },
    cupping: { ...repeated.cupping, notes: repeated.cupping.notes + '\n手填一爆' }
  })
  const restored = applyBridgeMessage(new Map(), snapshot, [manual]).record
  assert.equal(restored.roast.level, '自定义')
  assert.equal(restored.events.fc, 374)
  assert.match(restored.cupping.notes, /^测试手记\n手填一爆\n【自动推断补全】/)
  assert.doesNotMatch(restored.cupping.notes, /音频/)
  const direct = buildBridgeRecord({
    ...envelope, roasting: true, samples, events: { yellow: 75, fc: 350, sc: 395, drop: 420 }, dropAgtron: 51
  }, edited)
  assert.deepEqual(direct.events, { yellow: 75, fc: 350, sc: 395, drop: 420 })
  assert.equal(direct.roast.dropAgtron, 51)
  assert.equal(direct.roast.level, '中深烘')
  assert.equal(direct.samples[18].bt, 145)
  for (const field of ['bean', 'cupping', 'brews']) assert.deepEqual(direct[field], edited[field])
  for (const field of ['machine', 'greenWeight', 'roastedWeight', 'chargeTemp']) {
    assert.equal(direct.roast[field], edited.roast[field])
  }
})

test('NEXT-HISTORY-2 历史复用文件解析器，保留空日期，重传不另建炉次、不接受伪装备份', () => {
  const history = {
    format: 'NEXT-HISTORY-2', recordId: 'Legacy-0007', receivedAt: '2026-12-15T10:00:00Z', deviceDate: null,
    nodes: { fc: { seconds: 520 }, drop: { seconds: 650, agtron: 64.5 } },
    samples: [{ t: 50, agtron: 105, audioLevel: 1 }, { t: 50.5, agtron: 32767, audioLevel: 32767 }]
  }
  const send = (history, existing) => applyBridgeMessage(new Map(), message('history', { history }), existing)
  const { records: [r], persist } = send(history)
  assert.ok(persist)
  assert.equal(r.source, 'NEXT History')
  assert.equal(r.roast.date, '')
  assert.equal(r.roast.dropAgtron, 64.5)
  assert.equal(r.events.fc, 520)
  assert.deepEqual(r.samples.map(s => [s.second, s.agtron, s.crack]), [[50, 105, 1], [50.5, null, null]])
  r.bean.name = '豆种'
  const again = send(history, [r]).records[0]
  assert.equal(again.id, r.id)
  assert.equal(again.bean.name, '豆种')
  const noId = send({ ...history, recordId: undefined, crc32: 'A1234567' })
  assert.equal(noId.records[0].id, 'next-history-a1234567')
  assert.equal(send({ ...history, records: [r] }), null)
  assert.equal(send({ ...history, format: 'other' }), null)
})

test('本机跨端口握手只接受指定窗口，首帧、节流、里程碑、卸载和断线均保存', async t => {
  const origin = 'http://127.0.0.1:8000'
  const sent = [], writes = [], timers = new Map()
  const opener = { postMessage: (data, target) => sent.push({ data, target }) }
  const handlers = {}
  const previous = Object.getOwnPropertyDescriptors(globalThis)
  for (const [name, value] of Object.entries({
    window: { opener, addEventListener: (key, fn) => { handlers[key] = fn } },
    document: { referrer: origin + '/next_upper_computer.html', addEventListener() {} },
    location: { origin: 'http://127.0.0.1:4173' },
    BroadcastChannel: undefined
  })) {
    Object.defineProperty(globalThis, name, { configurable: true, value })
    t.after(() => {
      if (previous[name]) Object.defineProperty(globalThis, name, previous[name])
      else delete globalThis[name]
    })
  }
  t.mock.method(globalThis, 'setInterval', fn => { handlers.check = fn })
  t.mock.method(globalThis, 'setTimeout', (fn, ms) => { timers.set(ms, fn); return ms })
  t.mock.method(globalThis, 'clearTimeout', ms => timers.delete(ms))
  let records = []
  const bridge = connectNext({
    getRecords: () => records, receive: rows => { records = rows },
    save: async rows => { writes.push(rows[0]) }, onStatus() {}, notify() {}
  })
  assert.equal(sent[0].target, origin)
  assert.equal(sent[0].data.type, 'ping')
  const send = async (type, payload, from = opener, sourceOrigin = origin) => {
    handlers.message({ data: message(type, payload), origin: sourceOrigin, source: from })
    await Promise.resolve()
  }
  await send('start', {}, {})
  await send('start', {}, opener, 'https://evil.example')
  assert.equal(bridge.status.online, false)
  await send('pong', { app: 'RoastSee-NEXT-Console', roasting: true, sampleCount: 0 })
  assert.ok(bridge.status.online)
  const frame = second => send('frame', { sample: { second, agtron: 110 - second } })
  await send('start')
  await frame(1)
  await frame(2)
  await frame(3)
  assert.equal(writes.length, 2)
  await timers.get(5000)()
  assert.equal(writes.at(-1).samples.length, 3)
  await send('milestones', { events: { yellow: 2 } })
  assert.equal(writes.at(-1).events.yellow, 2)
  await frame(4)
  await handlers.beforeunload()
  assert.equal(writes.at(-1).samples.length, 4)
  await frame(5)
  const now = Date.now()
  t.mock.method(Date, 'now', () => now + 31000)
  handlers.check()
  assert.equal(bridge.status.online, false)
  assert.equal(writes.at(-1).samples.length, 5)
})
