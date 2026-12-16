import assert from 'node:assert/strict'
import test from 'node:test'
import { beanColor, normalizeRecord } from '../shared/record.mjs'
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
