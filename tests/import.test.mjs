import test from 'node:test'
import assert from 'node:assert/strict'
import { parseRoasts, overlayArtisan } from '../shared/import.mjs'
import { metrics } from '../shared/record.mjs'

const curve = ['time_s', 'curve_agtron', 'stable_agtron', 'agtron_ror', 'audio_level']
const classic = ['time', ...curve, 'distance', 'yellow_time', 'yellow_flag', 'record_no']
const live = [...classic, 'device_record_id', 'boot_id', 'sn', 'agtron_variation', 'voice_raw']
live[5] = 'crack_density_per_s_approx'
const frames = [
  ['14:00:01', 1, 90.5, 90.5, 0, 0, 250, 1, 0, 7, '00003abe', '9', 'SN', 0, 0],
  ['14:00:09', 9, 91, 91, 2.5, 3.333, 240, 9, 1, 7, '00003abe', '9', 'SN', .056, 5],
  ['14:00:10', 10, 92, 92, null, 7, 245, 10, 1, 7, '00003abe', '9', 'SN', null, 11],
]
const table = (cols, rows, delimiter) => [cols, ...rows].map(r => r.join(delimiter)).join('\r\n')

test('NEXT Curve JSON 按 key 取节点，0 占位、负 ROR 与独立稳定色值分别处理', () => {
  const [r] = parseRoasts(JSON.stringify({
    timeUnit: 's', columns: curve,
    nodes: ['y_time', 'fc_time', 'sc_time', 'd_time'].map((key, i) => ({ key, time_s: [10, 80, 0, 100][i] })),
    samples: [[0, 0, 0, 0, 0], [50, 88, 86.5, -3.125, 5], [100, 60, null, null, 0]],
  }), '曲线.json')
  assert.equal(r.bean.name, '曲线')
  assert.equal(r.source, 'NEXT Curve')
  assert.deepEqual(r.events, { yellow: 10, fc: 80, sc: null, drop: 100 })
  assert.equal(metrics(r).dtr, 20)
  assert.equal(metrics(r).dropAgtron, 60)
  assert.deepEqual(r.samples.map(s => [s.agtron, s.stable_agtron, s.ror, s.crack]), [
    [null, null, 0, 0], [88, 86.5, -3.125, 5], [60, null, null, 0],
  ])
})

test('NEXT Live 1.2.3 JSON、CSV、TSV 读取设备秒表、首个黄点脉冲、波动与已换算的爆裂密度', () => {
  for (const input of [JSON.stringify({ kind: 'live-data', columns: live, records: frames }),
    table(live, frames, ','), table(live, frames, '\t')]) {
    const [r] = parseRoasts(input)
    assert.equal(r.batchNo, '00003abe')
    assert.equal(r.source, 'NEXT Live')
    assert.equal(r.roast.audioUnit, 'density')
    assert.deepEqual(r.events, { yellow: 9, fc: null, sc: null, drop: null })
    assert.deepEqual(r.samples.map(s => [s.second, s.agtron, s.stable_agtron, s.agtron_variation, s.crack]), [
      [1, 90.5, 90.5, 0, 0], [9, 91, 91, .056, 3.333], [10, 92, 92, null, 7],
    ])
    assert.equal(metrics(r).dtr, null)
  }
})

test('NEXT Live 同步前暂缺记录 ID 不拆炉，不同炉次计数或同计数不同设备 ID 不串炉', () => {
  const rows = structuredClone(frames)
  rows[0][10] = null
  rows[2][9] = 8
  rows[2][10] = '8a'
  rows.push([...rows[2]])
  rows[3][10] = '8b'
  const records = parseRoasts(table(live, rows, ','))
  assert.deepEqual(records.map(r => [r.batchNo, r.samples.length]), [['00003abe', 2], ['8a', 1], ['8b', 1]])
  rows[0][1] = null
  assert.throws(() => parseRoasts(JSON.stringify({ columns: live, records: rows })), /时间/)
})

test('NEXT 经典 Live 与 Curve 保留原始音频档位，波动数据不冒充同量纲色值', () => {
  const row = ['01:28:35.05', 180.1, 84.6, .056, 2.5, 6, 327, 180, 0, 3]
  for (const input of [JSON.stringify({ columns: classic, records: [row] }),
    table(classic, [row], ','), table(classic, [row], '\t'),
    table(curve, [row.slice(1, 6)], ','), table(curve, [row.slice(1, 6)], '\t')]) {
    const [r] = parseRoasts(input)
    assert.equal(r.roast.audioUnit, 'level')
    assert.equal(r.events.yellow, null)
    assert.deepEqual(r.samples[0], {
      second: 180.1, agtron: 84.6, stable_agtron: null, agtron_variation: .056,
      ror: 2.5, crack: 6, bt: null, et: null,
    })
  }
  const spikeRows = Array.from({ length: 10 }, (_, i) => [
    `15:22:${String(i).padStart(2, '0')}`, i + 1, i === 0 ? 104.6 : 115 - i, i === 0 ? 76.38 : 0.4, 1.5, 0, 300, i + 1, 0, 1
  ])
  const [spiked] = parseRoasts(table(classic, spikeRows, ','))
  assert.equal(spiked.samples.every(s => s.stable_agtron === null), true)
  assert.equal(spiked.samples[0].agtron_variation, 76.38)
})

test('NEXT-HISTORY-2 名义半秒采样保留时间偏移与空点，切掉下豆后补位，接收日不冒充烘焙日', () => {
  const [r] = parseRoasts(JSON.stringify({
    format: 'NEXT-HISTORY-2', recordId: 'legacy-1-a1234567', receivedAt: '2026-12-15T08:00:00Z',
    durationSeconds: 650, deviceDate: null, windowStartSeconds: 50, nominalIntervalSeconds: .5,
    nodes: { yellow: null, fc: { seconds: 520 }, sc: { seconds: 0 }, drop: { seconds: 650, agtron: 60.5 } },
    samples: [{ t: 50, agtron: 93, audioLevel: 0 }, { t: 50.5, agtron: 32767, audioLevel: 32767 },
      { t: 51, agtron: null, audioLevel: 9 }, { t: 650.5, agtron: null, audioLevel: null }],
  }))
  assert.equal(r.batchNo, 'legacy-1-a1234567')
  assert.equal(r.roast.date, '')
  assert.equal(r.roast.audioUnit, 'level')
  assert.equal(metrics(r).dropAgtron, 60.5)
  assert.equal(metrics(r).dtr, 20)
  assert.deepEqual(r.samples.map(s => [s.second, s.agtron, s.crack]), [[50, 93, 0], [50.5, null, null], [51, null, 9]])
})

test('多炉 CSV 保留原始炉号、带引号的逗号、0 与缺测，排序且不合并不同炉次', () => {
  const [a, b] = parseRoasts('\uFEFFroast,second,agtron,crack\n"F,01",5,80,0\n002,0,96,4\n"F,01",1,,')
  assert.equal(a.batchNo, 'F,01')
  assert.equal(b.batchNo, '002')
  assert.notEqual(a.id, b.id)
  assert.deepEqual(a.samples.map(s => [s.second, s.agtron, s.crack]), [[1, null, null], [5, 80, 0]])
  assert.equal(b.samples[0].agtron, 96)
})

test('Artisan 原生制表符 CSV 依据 CHARGE 校时，华氏转摄氏，过滤预热与冷却', () => {
  const [r] = parseRoasts([
    'Date:15.12.2026\tUnit:F\tCHARGE:00:10\tTP:00:35\tDRYe:03:30\tFCs:05:40\tFCe:06:04\tSCs:00:00\tSCe:00:00\tDROP:07:00',
    'Time1\tTime2\tET\tBT\tEvent', '00:00\t\t430\t425\t', '00:10\t00:00\t428\t392\tCHARGE',
    '03:30\t03:20\t392\t-1\tDRY End', '07:00\t06:50\t446\t410\tDROP', '08:00\t07:50\t104\t104\tCOOL',
  ].join('\n'))
  assert.equal(r.source, 'Artisan')
  assert.equal(r.roast.date, '2026-12-15')
  assert.deepEqual(r.events, { tp: 25, yellow: 200, fc: 330, sc: null, drop: 410 })
  assert.deepEqual(r.samples.map(s => [s.second, s.bt, s.et, s.agtron]), [
    [0, 200, 220, null], [200, null, 200, null], [410, 210, 230, null],
  ])
})

test('Artisan 的回温标记、豆温变化率与火力可叠加，华氏温差仅换算比例', () => {
  const [artisan] = parseRoasts('Time;BT (°F);BT RoR;火力;Event\n0;392;-18;75,5;CHARGE\n45;194;0;0;回温')
  const [next] = parseRoasts('second,agtron,ror\n0,110,-2\n45,90,0')
  const r = overlayArtisan(next, artisan)
  assert.equal(r.events.tp, 45)
  assert.deepEqual(r.samples.map(s => [s.bt, s.bt_ror, s.power, s.ror]), [[200, -10, 75.5, -2], [90, 0, 0, 0]])
})

test('纯温度和混合 CSV 识别回温时间或标记列、BT ROR 与火力别名', () => {
  const [pure] = parseRoasts('second,bt,bt_ror,power,tp\n0,200,-1,100,00:30\n30,98,0,101,')
  assert.equal(pure.events.tp, 30)
  assert.equal(pure.samples[0].bt_ror, -1)
  assert.equal(pure.samples[0].power, 100)
  assert.ok(!('power' in pure.samples[1]))
  const [mixed] = parseRoasts('second,agtron,bt,bt_ror,gas,回温\n0,105,200,-5,70,0\n35,90,99,0,0,1')
  assert.equal(mixed.events.tp, 35)
  assert.deepEqual(mixed.samples.map(s => [s.bt_ror, s.power]), [[-5, 70], [0, 0]])
})

test('纯温度 JSON 表格读取回温节点，明确的时钟值优先于行标记', () => {
  const [r] = parseRoasts(JSON.stringify({ columns: ['time_s', 'bt', 'tp'],
    nodes: [{ key: 'tp', time_s: 32 }], samples: [[0, 200, 0], [35, 98, 1]] }))
  assert.equal(r.events.tp, 32)
  const [clock] = parseRoasts('second,bt,tp\n35,98,00:01')
  assert.equal(clock.events.tp, 1)
})

test('Artisan 叠加仅补缺失事件，异步点保留原始时刻，同秒合并且不改变输入', () => {
  const [base] = parseRoasts(JSON.stringify({ columns: curve, nodes: [{ key: 'fc_time', time_s: 3.8 }],
    samples: [[0, 110, null, 0, 0], [4, 72, null, 3, 12]] }))
  const [bt] = parseRoasts('Time;BT (°C);ET;Event\n-00:01;210;220;\n00:00;201,5;210;CHARGE\n00:03.5;180;200;FCs\n00:04;195;212;SCs\n00:06;201;213;DROP')
  const r = overlayArtisan(base, bt)
  assert.equal(r.id, base.id)
  assert.deepEqual(r.events, { yellow: null, fc: 3.8, sc: 4, drop: 6 })
  assert.deepEqual(r.samples.map(s => [s.second, s.agtron, s.bt, s.crack]), [
    [0, 110, 201.5, 0], [3.5, null, 180, null], [4, 72, 195, 12], [6, null, 201, null],
  ])
  assert.equal(base.samples[0].bt, null)
  assert.throws(() => overlayArtisan(base, base), /Artisan/)
})

test('单炉 JSON 与整本备份均可回读；未识别、空白、损坏、全占位数据报错', () => {
  const [r] = parseRoasts('second,agtron\n0,116')
  for (const payload of [r, [r], { records: [r] }, { roasts: [r] }]) {
    assert.deepEqual(parseRoasts(JSON.stringify(payload)), [r])
  }
  for (const invalid of ['  ', '[', '{}', '[]', 'time_s,curve_agtron\n1,0', 'second,agtron\nx,10',
    'time,BT\n00:02,-1', 'second,agtron\n1,"83', 'time,foo\n0,92', 'roast,second,agtron\nA,1',
    '{"columns":["time_s","curve_agtron"],"samples":[[1]]}', '{"schemaVersion":"roast-record.v2"}']) {
    assert.throws(() => parseRoasts(invalid), /[\u4e00-\u9fff]/)
  }
})
