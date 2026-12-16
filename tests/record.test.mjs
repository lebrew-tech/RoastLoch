import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beanColor, metrics, normalizeRecord, toMarkdown } from '../shared/record.mjs'
import { checkEvents } from '../shared/almanac.mjs'
import { extractPacketMilestones, inferMissing } from '../shared/infer.mjs'

test('规范化保留有效零值，合并同秒多仪器采样，缺测留空', () => {
  const r = normalizeRecord({
    samples: [
      { second: '5', agtron: '100', ror: -2.5, crack: 0, stable_agtron: 0 },
      { second: '0', agtron: 0, ror: 0, agtron_variation: 0 },
      { second: 5, bt: '110.5', et: 155 }, { second: 7, agtron: 'NaN', bt: ' ' },
      { second: -1 }, { second: null }
    ],
    cupping: { flavors: ' 杏子、莓果，，蜜糖 ', ratings: { 甜感: '8.5', 余韵: 0, 酸质: 99 } },
    brews: [{ day: '7', tds: '1.23' }, { day: 0, ey: 19.6 }]
  })
  assert.deepEqual(r.samples.map(s => s.second), [0, 5, 7])
  assert.deepEqual(r.samples[1], { second: 5, agtron: 100, stable_agtron: null, ror: -2.5,
    agtron_variation: null, crack: 0, bt: 110.5, et: 155 })
  assert.equal(r.samples[0].agtron, null)
  assert.equal(r.samples[0].ror, 0)
  assert.equal(r.samples[0].agtron_variation, 0)
  assert.equal(r.samples[2].agtron, null)
  assert.equal(r.samples[2].bt, null)
  assert.deepEqual(r.cupping.flavors, ['杏子', '莓果', '蜜糖'])
  assert.equal(r.cupping.ratings.甜感, 8.5)
  assert.equal(r.cupping.ratings.余韵, 0)
  assert.equal(r.cupping.ratings.酸质, null)
  assert.deepEqual(r.brews.map(b => [b.day, b.tds, b.ey]), [[0, null, 19.6], [7, 1.23, null]])
  assert.equal(r.roast.date, '')
  assert.equal(r.demo, false)
  assert.deepEqual(normalizeRecord(r), r)
  assert.notEqual(normalizeRecord({}).id, r.id)
})

test('豆温 ROR 与火力按秒合并，越界和缺测不覆盖有效值，也不增加空键', () => {
  const r = normalizeRecord({ samples: [
    { second: 0, bt_ror: '-12.5', power: '100' }, { second: 0, agtron: 100, power: 101 },
    { second: 1, bt_ror: 0 }, { second: 1, power: 0 },
    { second: 2, bt_ror: 'NaN', power: -1 }
  ] })
  const [a, b, c] = r.samples
  assert.deepEqual([a.bt_ror, a.power, a.agtron], [-12.5, 100, 100])
  assert.deepEqual([b.bt_ror, b.power], [0, 0])
  assert.ok(!('bt_ror' in c) && !('power' in c))
  assert.deepEqual(normalizeRecord(r), r)
})

test('回温点仅保留正数，按语言导出并排在所有已填节点前', () => {
  const r = normalizeRecord({ events: { tp: '62', yellow: 200 } })
  assert.equal(r.events.tp, 62)
  assert.doesNotThrow(() => checkEvents(r.events))
  assert.match(toMarkdown(r), /\| 回温点 \/ TP \| 01:02 \|\n\| 黄点/)
  assert.match(toMarkdown(r, 'en'), /\| Turning point \/ TP \| 01:02 \|\n\| Yellow/)
  for (const tp of [null, '', 0, -1, 'NaN']) {
    const old = normalizeRecord({ events: { tp } })
    assert.deepEqual(old.events, { yellow: null, fc: null, sc: null, drop: null })
    assert.doesNotMatch(toMarkdown(old), /回温点/)
  }
  for (const key of ['yellow', 'fc', 'sc', 'drop']) {
    assert.throws(() => checkEvents({ tp: 61, [key]: 60 }), /回温点.*先后顺序/)
    assert.throws(() => checkEvents({ tp: 60, [key]: 60 }, 'en'), /in order/)
  }
})

test('阻止危险文件名、异常日期和版本覆盖', () => {
  for (const id of ['../oops', 'a/b', 'a\\b', 'index', 'ROAST_INDEX', 'COM1', 'NUL', 'aux']) {
    assert.throws(() => normalizeRecord({ id }), /ID/)
  }
  assert.throws(() => normalizeRecord({ schemaVersion: 'v2' }), /版本/)
  assert.throws(() => normalizeRecord({ roast: { date: '2026-02-29' } }), /日期/)
  assert.throws(() => normalizeRecord({ samples: {} }), /数组/)
  assert.throws(() => normalizeRecord({ brews: [null] }), /对象/)
  assert.equal(normalizeRecord({ roast: { date: '2024-02-29' } }).roast.date, '2024-02-29')
})

test('标准 JSON 回读同样排除历史占位值和超量程值，音量档位只限制历史版', () => {
  const samples = [{ second: 0, agtron: 32767, stable_agtron: 301, crack: 64 },
    { second: 1, agtron: 300, stable_agtron: 85, crack: 63 }]
  const r = normalizeRecord({ source: 'NEXT History', samples, roast: { audioUnit: 'level', dropAgtron: 32767 } })
  assert.equal(r.roast.dropAgtron, null)
  assert.deepEqual(r.samples.map(s => [s.agtron, s.stable_agtron, s.crack]), [[null, null, null], [300, 85, 63]])
  assert.equal(normalizeRecord({ source: 'NEXT Live', samples, roast: { audioUnit: 'level' } }).samples[0].crack, 64)
})

test('DTR、失重率和下豆色值只按实测节点与有效参数计算', () => {
  const samples = [{ second: 400, agtron: 79, crack: 62 }, { second: 500, agtron: 61 }, { second: 510, agtron: 59 }]
  const roast = { greenWeight: '250', roastedWeight: '212.5' }
  const measure = (events, params = roast) => metrics(normalizeRecord({ events, roast: params, samples }))
  assert.deepEqual(measure({ fc: 400, drop: 500 }), { duration: 500, dtr: 20, loss: 15, dropAgtron: 61 })
  assert.deepEqual(measure({ fc: 400 }, { greenWeight: 0 }), { duration: 510, dtr: null, loss: null, dropAgtron: null })
  assert.equal(measure({ drop: 500 }).dtr, null)
  assert.equal(measure({ drop: 500, fc: 501 }).dtr, null)
  assert.equal(measure({ drop: 495 }).dropAgtron, null)
  assert.equal(measure({ drop: 500 }, { dropAgtron: 65 }).dropAgtron, 65)
  assert.equal(metrics(normalizeRecord({})).duration, null)
})

test('豆色模拟的 OKLab 锚点、插值、范围与占位值', () => {
  assert.equal(beanColor(45), '#542b17')
  assert.equal(beanColor(75), '#9d5827')
  assert.equal(beanColor(120), '#e4bf6e')
  assert.equal(beanColor(1), beanColor(15))
  assert.equal(beanColor(180), beanColor(150))
  assert.equal(beanColor(0), beanColor(null))
  assert.notEqual(beanColor(0), beanColor(15))
  for (let a = 16; a <= 150; a++) assert.ok(beanColor(a) >= beanColor(a - 1))
})

function readYaml(markdown) {
  const rows = markdown.split('\n')
  assert.equal(rows.shift(), '---')
  const end = rows.indexOf('---')
  assert.ok(end > 0)
  return Object.fromEntries(rows.slice(0, end).map(row => {
    const i = row.indexOf(': ')
    return [row.slice(0, i), JSON.parse(row.slice(i + 2))]
  }))
}

test('Markdown YAML 多行输入安全往返，演示标志、节点、杯测、TDS 与 EY 对应原始记录', () => {
  const r = normalizeRecord({
    id: 'guji', demo: true, bean: { name: '花魁 | #01 "A"' }, events: { fc: 400, drop: 500 },
    cupping: { notes: '红莓\n---\nid: "假值"\u2028清甜' },
    brews: [{ day: 3, method: 'V60', tds: 1.28, ey: 19.53, notes: '桃 | 花\n<茶>' }]
  })
  const md = toMarkdown(r)
  const meta = readYaml(md)
  const { samples, ...fields } = r
  for (const [k, v] of Object.entries(fields)) assert.deepEqual(meta[k], v)
  assert.equal(meta.schemaVersion, 'roast-record.v1')
  assert.deepEqual(meta.tags, ['RoastLoch', 'demo'])
  assert.match(md, /^# RoastLoch · 花魁/m)
  assert.equal(meta.sampleCount, samples.length)
  assert.equal(meta.metrics.dtr, 20)
  assert.match(md, /演示样本 DEMO/)
  assert.match(md, /06:40 \/ — \/ 08:20/)
  assert.match(toMarkdown(normalizeRecord({ events: { fc: 62.5 } })), /01:02.5/)
  assert.ok(md.includes('1.28 | 19.53 | 桃 \\| 花<br>&lt;茶&gt;'))
  assert.ok(toMarkdown(normalizeRecord({})).includes('暂无冲煮记录'))
})

test('CLI 多炉选择、叠加、元数据、重建、冲突保护与显式替换', t => {
  const base = realpathSync(fileURLToPath(new URL('.', import.meta.url)))
  const folder = mkdtempSync(join(base, '.ingest-'))
  t.after(() => {
    assert.equal(dirname(realpathSync(folder)), base)
    rmSync(folder, { recursive: true })
  })
  const cli = fileURLToPath(new URL('../tools/ingest_roast.mjs', import.meta.url))
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^ROAST(?:LOCH|LAB)_MARKDOWN_DIR$/i.test(key)))
  const run = (...args) => spawnSync(process.execPath, [cli, '--root', folder, ...args], { cwd: folder, encoding: 'utf8', env })
  const ok = (...args) => {
    const result = run(...args)
    assert.equal(result.status, 0, result.stderr)
  }
  const save = (name, value) => writeFileSync(join(folder, name), value)
  const read = name => readFileSync(join(folder, name), 'utf8')
  const data = 'public/data/roasts/'
  save('next.csv', 'roast,second,agtron\n1,0,108\n2,0,97\n2,10,85\n2,15,60')
  save('bt.csv', 'Time,BT,ET\n0,150,180\n10,170,190\n15,173,195')
  save('meta.json', JSON.stringify({ id: 'ethiopia', roast: { date: '2026-12-12' }, events: { fc: 10, drop: 15 } }))
  ok('next.csv', '--roast', '2', '--bean', '水洗', '--meta', 'meta.json', '--artisan', 'bt.csv')
  const indexPath = data + 'index.json'
  const recordPath = data + 'ethiopia.json'
  const card = 'markdown/ethiopia.md'
  const index = 'markdown/ROAST_INDEX.md'
  const indexAlias = 'markdown/index.md'
  assert.deepEqual(JSON.parse(read(indexPath)), ['ethiopia'])
  const r = JSON.parse(read(recordPath))
  assert.equal(r.batchNo, '2')
  assert.equal(r.bean.name, '水洗')
  assert.equal(r.samples[0].agtron, 97)
  assert.equal(r.samples[1].bt, 170)
  assert.equal(read(card), toMarkdown(r))
  assert.deepEqual(readYaml(read(card)).tags, ['RoastLoch'])
  assert.equal(read(indexAlias), read(index))
  assert.equal(readYaml(read(index)).title, 'RoastLoch 烘焙年鉴')
  assert.deepEqual(readYaml(read(index)).tags, ['RoastLoch'])
  assert.deepEqual(readYaml(read(index)).files, ['ethiopia.md'])
  assert.match(read(index), /\[水洗\]\(\.\/ethiopia\.md\)/)
  assert.match(read(index), /60 \/ 33\.3%/)
  const other = normalizeRecord({ id: 'other', demo: true })
  save('backup.json', JSON.stringify([other, { ...r, demo: true }]))
  assert.match(run('backup.json').stderr, /ID 重复/)
  assert.throws(() => read(data + 'other.json'), /ENOENT/)
  assert.deepEqual(JSON.parse(read(recordPath)), r)
  ok('backup.json', '--replace')
  assert.deepEqual(JSON.parse(read(indexPath)), ['ethiopia', 'other'])
  assert.equal(readYaml(read(index)).demoCount, 2)
  assert.deepEqual(readYaml(read(index)).files, ['ethiopia.md', 'other.md'])
  assert.equal(read(indexAlias), read(index))
  assert.match(read(card), /演示样本 DEMO/)
  save(card, '')
  const indexBefore = statSync(join(folder, indexPath))
  ok('--refresh')
  assert.equal(read(card), toMarkdown({ ...r, demo: true }))
  const indexAfter = statSync(join(folder, indexPath))
  assert.equal(indexAfter.ino, indexBefore.ino)
  assert.equal(indexAfter.mtimeMs, indexBefore.mtimeMs)
  assert.match(run('next.csv', '--roast', 'unknown').stderr, /未找到/)
  assert.match(run('next.csv', '--artisan', 'bt.csv').stderr, /唯一炉次/)
  assert.match(run('next.csv', '--roast', '1', '--artisan', 'next.csv').stderr, /Artisan/)
  save('meta.json', JSON.stringify({ bean: '错误字段' }))
  assert.match(run('next.csv', '--meta', 'meta.json').stderr, /元数据/)
  save('meta.json', JSON.stringify({ id: 'artisan-1', bean: { name: '瑰夏' } }))
  ok('bt.csv', '--meta', 'meta.json')
  assert.equal(JSON.parse(read(data + 'artisan-1.json')).batchNo, 'artisan-1')
  const mirror = join(folder, 'mirror')
  mkdirSync(mirror)
  save('mirror/keep.md', 'note')
  save('mirror/index.md', 'user index')
  assert.match(run('--refresh', '--markdown-dir', mirror).stderr, /同名文件/)
  assert.equal(read('mirror/index.md'), 'user index')
  rmSync(join(mirror, 'index.md'))
  env.ROASTLAB_MARKDOWN_DIR = 'alternate'
  env.ROASTLOCH_MARKDOWN_DIR = 'new-mirror'
  ok('--refresh', '--markdown-dir', mirror)
  assert.throws(() => read('alternate/index.md'), /ENOENT/)
  assert.throws(() => read('new-mirror/index.md'), /ENOENT/)
  assert.equal(read('mirror/ethiopia.md'), read(card))
  assert.equal(read('mirror/ROAST_INDEX.md'), read(index))
  assert.equal(read('mirror/index.md'), read(index))
  assert.equal(read('mirror/keep.md'), 'note')
  assert.equal(read('mirror/artisan-1.md'), read('markdown/artisan-1.md'))
  ok('--refresh')
  assert.equal(read('new-mirror/index.md'), read(index))
  assert.throws(() => read('alternate/index.md'), /ENOENT/)
  delete env.ROASTLOCH_MARKDOWN_DIR
  for (const name of ['mirror/index.md', 'mirror/ROAST_INDEX.md']) {
    save(name, read(name).replaceAll('RoastLoch', 'RoastLab'))
  }
  rmSync(join(folder, data + 'artisan-1.json'))
  env.ROASTLAB_MARKDOWN_DIR = mirror
  ok('--refresh')
  assert.throws(() => read('mirror/artisan-1.md'), /ENOENT/)
  assert.throws(() => read('markdown/artisan-1.md'), /ENOENT/)
  assert.equal(read('mirror/index.md'), read(index))
  assert.equal(read('mirror/ROAST_INDEX.md'), read(index))
  save(data + 'mismatch.json', JSON.stringify(r))
  assert.match(run('--refresh').stderr, /文件名/)
})

test('inferMissing 与 packets 里程碑：直测优先，缺失时按测距/色值/音频推断且写入备注', () => {
  const pktCsv = 'type,Y_time,Y_agtron,FC_time,SC_time,D_time,D_agtron,text\n' +
    'Agtron Roast Milestones,104,117.7,0,0,417,50.9,"Y_time:104, D_time:417"'
  const pm = extractPacketMilestones(pktCsv)
  assert.deepEqual(pm.events, { yellow: 104, fc: null, sc: null, drop: 417 })
  assert.equal(pm.dropAgtron, 50.9)

  const liveRows = ['time_s,curve_agtron,distance,audio_level']
  const samples = []
  for (let t = 0; t <= 420; t += 10) {
    const ag = t <= 190 ? 105 + (t / 190) * 20 : t <= 400 ? 125 - ((t - 190) / 210) * 40 : 48
    const dist = t <= 400 ? 300 : 200
    const crack = t === 260 ? 1 : (t >= 370 && t <= 400 ? 3 : 0)
    liveRows.push(`${t},${ag.toFixed(1)},${dist},${crack}`)
    samples.push({ second: t, agtron: +ag.toFixed(1), crack })
  }
  const base = normalizeRecord({ source: 'NEXT Live', samples })
  const auto = inferMissing(base, { liveText: liveRows.join('\n'), packetMilestones: pm })
  assert.equal(auto.events.drop, 400)
  assert.equal(auto.roast.dropAgtron, 85)
  assert.equal(auto.events.yellow, 190)
  assert.equal(auto.events.fc, 370)
  assert.equal(auto.roast.level, '浅烘')
  assert.match(auto.cupping.notes, /自动推断补全/)

  // 显式直测值不可被推断覆盖
  const kept = inferMissing(normalizeRecord({ ...base, events: { fc: 360, drop: 410 }, roast: { dropAgtron: 81.2 } }), {
    liveText: liveRows.join('\n'), packetMilestones: pm, explicit: { events: { fc: 360, drop: 410 }, roast: { dropAgtron: 81.2 } }
  })
  assert.equal(kept.events.fc, 360)
  assert.equal(kept.events.drop, 410)
  assert.equal(kept.roast.dropAgtron, 81.2)
})
