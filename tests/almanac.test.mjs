import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { metrics, normalizeRecord, ratingKeys, toMarkdown } from '../shared/record.mjs'
import { advance, checkEvents, clock, compareRows, phases, searchRecords, smooth, sourceLabel } from '../src/almanac.js'
import { brewForm, editedRecord, editForm, esc } from '../src/forms.js'
import { coverMetrics, coverPage, corridorPage, recordPanel, roastProfile } from '../src/pages.js'

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const archive = id => JSON.parse(read('public/data/roasts/' + id + '.json'))
const guji = normalizeRecord({
  id: 'fixture-guji', batchNo: 'RL-026', demo: true, source: 'RoastSee NEXT · 模拟',
  bean: { name: '花魁 · 日晒', english: 'Guji, Ethiopia', origin: '埃塞俄比亚', process: '日晒' },
  roast: { date: '2026-12-12', level: '浅中烘', machine: 'Aillio Bullet R1 V2' },
  events: { yellow: 244, fc: 468, drop: 556 },
  cupping: { score: 88.5, flavors: ['白桃', '草莓'] },
  brews: [{ day: 3, method: 'V60', ratio: '1:16', temp: 93, tds: 1.39, ey: 19.6 }]
})
const boquete = normalizeRecord({
  id: 'fixture-boquete', batchNo: 'RL-025', demo: true, source: 'RoastSee NEXT · 模拟',
  bean: { name: '翡翠庄园 · 绿标水洗瑰夏', english: 'Boquete, Panama', variety: '瑰夏 Geisha', process: '水洗' },
  roast: { date: '2026-12-05', level: '浅烘', machine: 'Aillio Bullet R1 V2' }
})
const cauca = normalizeRecord({
  id: 'fixture-cauca', batchNo: 'RL-024', demo: true, source: 'RoastSee NEXT · 模拟',
  bean: { name: '天堂庄园 · 双重厌氧', english: 'Cauca, Colombia', process: '双重厌氧' },
  roast: { date: '2026-11-28', level: '中深烘' }
})
const fixtures = [guji, boquete, cauca]

test('记录本展示六项核心指标和炉次摘要，保留手记、冲煮和回放入口', () => {
  const r = normalizeRecord({
    ...guji, roast: { ...guji.roast, greenWeight: 500, roastedWeight: 400, dropAgtron: 79.4 },
    events: {yellow: 223, fc: 430, drop: 467}
  })
  const strip = coverMetrics(r, false)
  assert.equal(strip.match(/<div>/g).length, 6)
  for (const v of ['79.4','7.9%','07:47','500g / 400g','20.0%','03:43','07:10']) assert.ok(strip.includes(v))
  const row = corridorPage([r],r)
  assert.match(row, /500→400g · 20.0% · DTR 7.9% · 浅中烘/)
  assert.match(row, /79.4 Agtron/)
  assert.ok(row.includes(`data-select="${r.id}" aria-current="true"`))
  assert.ok(row.includes(`data-pair="${r.id}"`))
  const page = coverPage(r,'静态档案',4,false)
  for (const id of ['filter','corridor','profile','quick-note','note-form','append-brew','brew','play','jump','color-value']) {
    assert.equal(page.split('id="' + id + '"').length, 2, id)
  }
  assert.match(page,/第 3 天.*V60/)
  assert.match(page,/TDS 1.39% · EY 19.60%/)
  assert.match(page,/导出 JSON<\/button>\s*<button[^>]*data-action="delete"><svg.*删除<\/button>/)
})

test('本机和静态炉次都能编辑与删除，仅本机覆盖可撤销，新建表单不提供删除', () => {
  for (const [local,original] of [[true,false],[false,true],[true,true]]) {
    const panel = recordPanel(fixtures,guji,'',local,original,2)
    assert.match(panel,/data-action="edit"/)
    assert.match(panel,/data-action="delete">删除炉次/)
    assert.equal(panel.includes('data-action="revert"'),local && original)
    assert.match(panel,/data-action="restore-archive">恢复内置档案 \(2\)/)
  }
  assert.doesNotMatch(editForm(guji),/data-action="delete"/)
  assert.match(editForm(guji,{canDelete:true}),/class="actions sticky".*type="button" data-action="delete">删除炉次/s)
})

test('没有选中炉次时仍可新建或连接，仅有隐藏档案时可恢复', () => {
  const page = coverPage(null,'',4,false,3)
  const panel = recordPanel([],null,'',false,false,3)
  assert.match(page,/class="empty-sheet".*暂无烘焙记录.*data-action="new"/s)
  assert.match(page,/data-view="data"/)
  assert.match(panel,/暂无选中炉次/)
  for (const html of [page,panel]) {
    assert.match(html,/data-action="restore-archive">恢复内置档案 \(3\)/)
    assert.doesNotMatch(html,/data-action="(edit|delete|revert)"/)
  }
  assert.doesNotMatch(coverPage(null,'',4,false),/restore-archive/)
  assert.doesNotMatch(recordPanel([],null,'',false,false),/restore-archive/)
})

test('实时采样只更新豆色与已烘焙时长，不冒充下豆数据；列表、笔记与冲煮转义输入', () => {
  const unsafe = '</textarea><script>alert(1)</script>'
  const r = normalizeRecord({ batchNo: unsafe, bean: {name: unsafe, english: unsafe},
    cupping: {notes: unsafe, flavors: [unsafe]}, brews: [{method: unsafe, notes: unsafe}],
    samples: [{second: 81, agtron: 96.5}], events: {yellow: 65.5} })
  const strip = coverMetrics(r,true)
  assert.match(strip,/已烘焙<b>01:21/)
  assert.match(strip,/下豆 Agtron<b class="missing-kpi">缺失/)
  assert.match(strip,/01:05.5/)
  assert.doesNotMatch(strip,/96\.5|0%|0g/)
  assert.match(coverMetrics(r,false),/总时长<b class="missing-kpi">缺失/)
  const row = corridorPage([r],r,r.id)
  assert.match(row,/96\.5 Agtron/)
  assert.doesNotMatch(corridorPage([r],r),/96\.5 Agtron/)
  for (const html of [row,coverPage(r,'本机',1,true)]) {
    assert.ok(html.includes(esc(unsafe)))
    assert.ok(!html.includes('<script>'))
  }
})

test('时间截取到整秒，阶段条只在三个节点齐全且有序时生成', () => {
  assert.equal(clock(null), '—')
  assert.equal(clock(0), '00:00')
  assert.equal(clock(67.9), '01:07')
  assert.equal(clock(-3662), '61:02')
  assert.deepEqual(phases({ yellow: 240, fc: 480, drop: 600 }), [40, 40, 20])
  assert.deepEqual(phases({ yellow: 240, drop: 600 }), [])
  assert.deepEqual(phases({ yellow: 240, fc: 240, drop: 600 }), [])
  assert.doesNotThrow(() => checkEvents({ fc: 400, sc: null, drop: 500 }))
  assert.throws(() => checkEvents({ yellow: 250, drop: 200 }), /先后顺序/)
  assert.throws(() => checkEvents({ fc: 400, sc: 400 }), /先后顺序/)
})

test('双炉差值按 B − A 计算，区分秒、百分点和分数，缺失节点不推断', () => {
  const a = normalizeRecord({
    events: { yellow: 200, fc: 400, drop: 500 }, cupping: { score: 86.25 },
    roast: { greenWeight: 100, roastedWeight: 87, dropAgtron: 64.5 }
  })
  const b = normalizeRecord({
    events: { yellow: 200, fc: 450, sc: 480, drop: 500 }, cupping: { score: 87.75 },
    roast: { greenWeight: 200, roastedWeight: 170, dropAgtron: 57 }
  })
  const rows = Object.fromEntries(compareRows(a, b).map(([name, ...cells]) => [name, cells]))
  assert.deepEqual(rows.黄点, ['03:20', '03:20', '0s'])
  assert.deepEqual(rows.一爆, ['06:40', '07:30', '+50s'])
  assert.deepEqual(rows.二爆, ['—', '08:00', '—'])
  assert.deepEqual(rows['下豆 Agtron'], ['64.5', '57.0', '-7.5'])
  assert.deepEqual(rows['发展率 DTR'], ['20.0%', '10.0%', '-10 个百分点'])
  assert.equal(rows.失重率[2], '+2 个百分点')
  assert.deepEqual(rows.杯测总分, ['86.25分', '87.75分', '+1.5分'])
  b.events.fc = 400.5
  assert.deepEqual(compareRows(a,b)[1], ['一爆', '06:40', '06:40.5', '+0.5s'])
})

test('回温点可补录与清空，双炉任一有值才显示首行，列表只取下豆前最后有效豆温', () => {
  const a = normalizeRecord({ ...guji, samples: [
    { second: 555, bt: 189 }, { second: 556, et: 207 }, { second: 557, bt: 100 }
  ] })
  const b = editedRecord(a, [['events.tp', '75']])
  assert.match(editForm(b), /回温 \(秒\).*name="events\.tp".*value="75".*name="events\.yellow"/s)
  assert.match(roastProfile(b), /入豆温.*回温点<\/dt><dd>01:15.*二爆/)
  assert.doesNotMatch(roastProfile(a), /回温点/)
  assert.equal(coverMetrics(b,false).match(/<div>/g).length, 6)
  assert.match(corridorPage([b],b), /189\.0°C BT/)
  assert.throws(() => editedRecord(b, [['events.tp', '244']]), /先后顺序/)
  assert.equal(compareRows(a,a).length, 8)
  assert.deepEqual(compareRows(a,b)[0], ['回温', '—', '01:15', '—'])
  assert.deepEqual(compareRows(b,a,'en')[0], ['TP', '01:15', '—', '—'])
  assert.deepEqual(compareRows(b, editedRecord(b, [['events.tp','80']]))[0], ['回温', '01:15', '01:20', '+5s'])
  assert.deepEqual(editedRecord(b, [['events.tp', '']]).events, a.events)
})

test('档案检索同时匹配多个关键词、英文大小写、风味和烘豆机', () => {
  assert.deepEqual(searchRecords(fixtures, '  '), fixtures)
  assert.deepEqual(searchRecords(fixtures, '  gUJi  白桃   '), [guji])
  assert.deepEqual(searchRecords(fixtures, 'bullet 水洗 geisha'), [boquete])
  assert.deepEqual(searchRecords(fixtures, cauca.batchNo + ' ' + cauca.roast.date), [cauca])
  assert.deepEqual(searchRecords(fixtures, '瑰夏 古吉'), [])
})

test('来源徽标保留演示身份，修改后的本机副本不能误报同步', () => {
  const real = normalizeRecord({ id: 'fixture' })
  assert.equal(sourceLabel(guji, false, guji), '演示样本 · DEMO')
  assert.equal(sourceLabel({ ...guji, batchNo: 'EDIT' }, true, guji), 'DEMO · 已保存到本机浏览器')
  assert.equal(sourceLabel(real, true, undefined), '已保存到本机浏览器')
  assert.equal(sourceLabel(real, false, real), '静态档案')
  assert.equal(sourceLabel(structuredClone(real), true, real), '静态档案')
  assert.equal(sourceLabel({ ...real, brews: guji.brews }, true, real), '已保存到本机浏览器')
})

test('倍速回放仅在首次向前穿过一爆时触发，结束时停在最后一秒', () => {
  assert.deepEqual(advance(45, 1, 4, 60, 50, false), { second: 49, pulse: false })
  assert.deepEqual(advance(49, .25, 4, 60, 50, false), { second: 50, pulse: true })
  assert.deepEqual(advance(49, 1, 12, 60, 50, false), { second: 60, pulse: true })
  assert.equal(advance(49, 1, 12, 60, 50, true).pulse, false)
  assert.equal(advance(50, 1, 1, 60, 50, false).pulse, false)
  assert.equal(advance(55, 1, -12, 60, 50, false).pulse, false)
  assert.equal(advance(49, 1, 4, 60, null, false).pulse, false)
})

test('标本与光晕按不同时间常数衰减，拖拽、初始与缺测直接同步', () => {
  const bean = smooth(110, 60, 120, 120)
  const halo = smooth(110, 60, 120, 420)
  assert.ok(Math.abs(bean - (60 + 50 / Math.E)) < 1e-10)
  assert.ok(bean < halo && halo < 110)
  assert.equal(smooth(110, 60, 0, 420), 60)
  assert.equal(smooth(null, 60, 16, 420), 60)
  assert.equal(smooth(110, null, 16, 120), null)
})

test('编辑表单转义不可信文本，保留六维风味和完整冲煮字段', () => {
  const unsafe = `</textarea><script>"&'</script>`
  const html = editForm(normalizeRecord({ bean: { name: unsafe }, cupping: { notes: unsafe } }))
  assert.equal(esc(null), '')
  assert.equal(esc(unsafe), '&lt;/textarea&gt;&lt;script&gt;&quot;&amp;&#39;&lt;/script&gt;')
  assert.ok(!html.includes('<script>'))
  assert.ok(html.includes('value="' + esc(unsafe) + '"'))
  assert.ok(html.includes('>' + esc(unsafe) + '</textarea>'))
  for (const k of ratingKeys) assert.ok(html.includes('name="ratings.' + k + '"'))
  const brew = brewForm()
  for (const k of ['day', 'method', 'ratio', 'temp', 'tds', 'ey', 'notes']) assert.ok(brew.includes('name="' + k + '"'))
})

test('编辑合并规范化表单，不改原始采样、冲煮与演示状态，拒绝空关键字段和倒序节点', () => {
  const original = structuredClone(guji)
  const form = new FormData()
  form.set('batchNo', '  A-17  ')
  form.set('bean.name', '  古吉  ')
  form.set('roast.chargeTemp', '188.5')
  form.set('events.yellow', '')
  form.set('cupping.flavors', '红莓，蜂蜜,桃')
  for (const k of ratingKeys) form.set('ratings.' + k, '8.25')
  const r = editedRecord(guji, form)
  assert.equal(r.batchNo, 'A-17')
  assert.equal(r.bean.name, '古吉')
  assert.equal(r.roast.chargeTemp, 188.5)
  assert.equal(r.events.yellow, null)
  assert.deepEqual(r.cupping.flavors, ['红莓', '蜂蜜', '桃'])
  assert.ok(ratingKeys.every(k => r.cupping.ratings[k] === 8.25))
  for (const key of ['id', 'demo', 'source', 'brews', 'samples']) assert.deepEqual(r[key], guji[key])
  for (const k of ['bean.name', 'batchNo']) assert.throws(() => editedRecord(guji, [[k, '  ']]), /豆名和炉号/)
  assert.throws(() => editedRecord(guji, [['events.fc', '1']]), /先后顺序/)
  assert.deepEqual(guji, original)
})

test('静态档案 JSON 均合法且与 Markdown 卡片和总目录严格同步', () => {
  const ids = archive('index')
  assert.ok(ids.length > 0)
  const index = read('markdown/ROAST_INDEX.md')
  assert.equal(read('markdown/index.md'), index)
  for (const id of ids) {
    const r = archive(id)
    assert.deepEqual(normalizeRecord(r), r)
    checkEvents(r.events)
    assert.ok(r.samples.length > 0)
    assert.equal(read('markdown/' + r.id + '.md'), toMarkdown(r))
    const row = index.split('\n').find(line => line.includes('[' + r.bean.name + '](./' + r.id + '.md)'))
    assert.ok(row?.includes(r.batchNo))
  }
})
