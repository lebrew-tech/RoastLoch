import assert from 'node:assert/strict'
import test from 'node:test'
import { beanColor, normalizeRecord } from '../shared/record.mjs'
import { drawMini, drawTracks } from '../src/chart.js'
import {
  placeLabels, ribbon, sampleAt, scaleFor, series, timeDomain, timeTicks, trackBands, zoomDomain
} from '../src/telemetry.js'

const fixture = normalizeRecord({ samples: [
  { second: 0, agtron: 104, stable_agtron: 104, ror: 0, crack: 0, bt: 180 },
  { second: .5, bt: 165 },
  { second: 1, agtron: 108, stable_agtron: 108, ror: 2, crack: 3, bt: 145 },
  { second: 2, agtron: 0, crack: 0 },
  { second: 3, agtron: 90 },
  { second: 4, agtron: 84 },
  { second: 10, agtron: 60 }
] })

const roaster = normalizeRecord({ samples: [
  { second: 0, bt: 180, et: 190, bt_ror: -5, power: 75 },
  { second: 1, bt: 160, et: 180, bt_ror: 3, power: 0 },
  { second: 2, bt: 170, et: 182, bt_ror: 7, power: 60 },
  { second: 8, bt: 188, et: 195, bt_ror: 1, power: 20 },
] })

test('BT / ET 线性插值，豆温 ROR 与火力阶梯保持，缺测区不外推', () => {
  const p = sampleAt(roaster, .5)
  assert.deepEqual([p.bt, p.et, p.bt_ror, p.power], [170, 185, -5, 75])
  assert.equal(sampleAt(roaster, 1.5).power, 0)
  assert.equal(sampleAt(roaster, 4).power, null)
  assert.equal(sampleAt(roaster, 4).bt_ror, null)
  assert.equal(scaleFor([{ bt_ror: 5 }], ['bt_ror'], 3).min, 0)
  assert.equal(scaleFor([{ bt_ror: -5 }], ['bt_ror'], 3).max, 0)
  assert.deepEqual(scaleFor([{ power: 0 }], ['power'], 2).ticks, [0, 25, 50, 75, 100])
  assert.equal(scaleFor(fixture.samples, ['power'], 2), null)
})

test('缩略图回落到 BT，多轨画布绘制虚线 ET、豆温 ROR 和不跨缺口的阶梯火力填充', () => {
  const lines = [], fills = []
  const ctx = {
    scale() {}, save() {}, restore() {}, rect() {}, clip() {}, fillText() {},
    setLineDash(dash) { this.dash = dash },
    beginPath() { this.points = [] },
    moveTo(x, y) { this.points.push([x, y]) },
    lineTo(x, y) { this.points.push([x, y]) },
    stroke() { lines.push({ color:this.strokeStyle, dash:this.dash, points:this.points }) },
    fillRect(...rect) { fills.push([this.fillStyle, ...rect]) }
  }
  drawMini({ clientWidth: 240, clientHeight: 22, getContext: () => ctx }, roaster)
  assert.equal(lines[0].color, '#B85A26')
  assert.ok(lines[0].points[0][1] < lines[0].points[2][1])
  const x = t => 40 + 30 * t
  const layout = { left:40, right:280, top:34, bottom:300, x, offsets:[0], domain:{start:0, end:8} }
  const maps = drawTracks(ctx, roaster.samples, [series(roaster)], layout, { artisan:true, btRor:true, power:true })
  assert.deepEqual(Object.keys(maps), ['bt', 'bt_ror', 'power'])
  assert.deepEqual(lines.find(l => l.color === '#6D7772').dash, [4, 4])
  assert.ok(lines.some(l => l.color === '#2A6F68' && l.points[0][1] === maps.bt_ror(-5)))
  const power = lines.find(l => l.color === '#7B4EA3')
  assert.deepEqual(power.points.slice(2, 4), [[x(1), maps.power(75)], [x(1), maps.power(0)]])
  assert.deepEqual(fills[0], ['rgba(123,78,163,0.08)', x(0), maps.power(75), 30, maps.power(0) - maps.power(75)])
  assert.ok(fills.every(([, left,, width]) => left + width <= x(2)))
})

test('插值保持独立采样率，ROR 和音频只作阶梯保持', () => {
  const s = sampleAt(fixture, .5)
  assert.equal(s.agtron, 106)
  assert.equal(s.bt, 165)
  assert.equal(s.crack, 0)
  assert.equal(s.ror, 0)
  assert.equal(sampleAt(fixture, .75).bt, 155)
  assert.equal(sampleAt(fixture, 1).crack, 3)
  assert.equal(sampleAt(fixture, 2).crack, 0)
  assert.equal(sampleAt(fixture, 3.5).agtron, 87)
})

test('缺测、占位和越界时间均断开，色谱带同步透明', () => {
  for (const t of [-1, 1.5, 2, 2.5, 6, 11]) assert.equal(sampleAt(fixture, t).agtron, null)
  const band = ribbon(fixture)
  assert.ok(band.includes(beanColor(108)))
  assert.match(band, /transparent 10\.0000%,transparent 30\.0000%/)
  assert.match(band, /transparent 40\.0000%,transparent 100\.0000%/)
  assert.equal(ribbon(normalizeRecord({})), 'none')
  assert.equal(sampleAt(normalizeRecord({}), 0).agtron, null)
})

test('只有独立且量纲可比的稳定色值才显示第二条曲线', () => {
  assert.equal(series(fixture).stable, false)
  const stable = n => series(normalizeRecord({ samples: [{ second: 0, agtron: 102, stable_agtron: n }] })).stable
  assert.equal(stable(.085), false)
  assert.equal(stable(103.2), true)
})

test('下豆后采样不参与叠画和量程，明确的下豆色值只补该时刻读数', () => {
  const r = normalizeRecord({ events: { drop: 6 }, roast: { dropAgtron: 63.5 },
    samples: [{ second: 5, agtron: 64 }, { second: 7, agtron: 151 }] })
  assert.equal(sampleAt(r, 6).agtron, 63.5)
  assert.equal(sampleAt(r, 5.5).agtron, null)
  assert.equal(sampleAt(r, 7).agtron, null)
  assert.equal(series(r).samples.length, 1)
  assert.equal(r.samples.length, 2)
})

test('共用量程排除占位点，保留零音频与负 ROR，极小波动有可读刻度', () => {
  const rows = [...fixture.samples, { agtron: 139, ror: -4.2 }]
  assert.deepEqual(scaleFor(rows, ['agtron'], 5).ticks, [60, 80, 100, 120, 140])
  assert.ok(scaleFor(rows, ['ror'], 2).min <= -4.2)
  assert.equal(scaleFor(rows, ['et'], 2), null)
  assert.equal(scaleFor([{crack: 0}], ['crack'], 2).min, 0)
  assert.deepEqual(scaleFor([{v: .015}, {v: .025}], ['v'], 2).ticks, [.01, .02, .03])
})

test('一爆时间为共同零点，缺 FC 时退回开炉。局部缩放不超过时间范围', () => {
  const a = normalizeRecord({ events: { fc: 535, drop: 600 } })
  const b = normalizeRecord({ events: { fc: 480, drop: 590 } })
  const fc = timeDomain([a, b], true)
  assert.deepEqual(fc, { start: -535, end: 110, offsets: [535, 480] })
  assert.deepEqual(timeDomain([a, fixture], true), { start: 0, end: 600, offsets: [0, 0] })
  assert.deepEqual(timeDomain([a, b], false), { start: 0, end: 600, offsets: [0, 0] })
  assert.deepEqual(zoomDomain(fc, 0), { start: -30, end: 30 })
  assert.deepEqual(zoomDomain(fc, 110), { start: 80, end: 110 })
  assert.deepEqual(zoomDomain(fc, -520), { start: -535, end: -490 })
  assert.ok(timeTicks(fc, 300).includes(0))
  assert.deepEqual(timeTicks({ start: 0, end: 600 }, 660), [0,60,120,180,240,300,360,420,480,540,600])
})

test('相邻二爆与下豆标签在窄屏中避让且不越界', () => {
  const xs = placeLabels([4, 201, 226, 230], 230, 46)
  assert.deepEqual(xs, [23, 115, 161, 207])
  const dual = placeLabels([2, 2, 205, 210, 241, 244, 289, 290], 290, 44)
  assert.ok(dual[0] >= 16 && dual.at(-1) <= 274)
  assert.ok(dual.slice(1).every((x,i) => x - dual[i] >= 32))
})

test('紧凑图表保留温度和波动轨，每轨有正的绘图区，不侵入时间轴', () => {
  assert.deepEqual(trackBands({artisan:true, temp:true}, 34, 180).map(t=>t.key), ['bt'])
  assert.deepEqual(trackBands({artisan:true, btRor:true, power:true}, 34, 180).map(t=>t.divisions), [4, 3, 2])
  assert.deepEqual(trackBands({artisan:true, power:true}, 34, 180).map(t=>t.key), ['bt', 'power'])
  assert.deepEqual(trackBands({btRor:true, power:true}, 34, 180).map(t=>t.key), ['agtron', 'ror', 'crack', 'power'])
  assert.deepEqual(trackBands({temp:true, btRor:true, power:true, variation:true}, 34, 180).map(t=>t.key),
    ['agtron', 'ror', 'crack', 'bt', 'bt_ror', 'power', 'agtron_variation'])
  for (const bottom of [105, 146, 200, 288]) {
    const bands = trackBands({temp:true, variation:true}, 34, bottom)
    assert.deepEqual(bands.map(t=>t.key), ['agtron', 'ror', 'crack', 'bt', 'agtron_variation'])
    bands.forEach(({start, end, pad}, i) => {
      assert.ok(start + pad < end - pad)
      assert.ok(i ? start > bands[i-1].end : start === 34)
    })
    assert.ok(Math.abs(bands.at(-1).end - bottom) < 1e-8)
  }
})

test('后半程持续降频（如 3–5s 一帧）保持连续，孤立长断帧仍断开', () => {
  const samples = [
    ...Array.from({ length: 12 }, (_, i) => ({ second: i, agtron: 110 - i * 0.2 })),
    { second: 15, agtron: 105 }, { second: 18, agtron: 103 }, { second: 22, agtron: 100 },
    { second: 25, agtron: 98 }, { second: 29, agtron: 95 }, { second: 42, agtron: 80 }
  ]
  const r = normalizeRecord({ samples })
  assert.equal(sampleAt(r, 20).agtron, 101.5)
  assert.equal(sampleAt(r, 35).agtron, null)
})
