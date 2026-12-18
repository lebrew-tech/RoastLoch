import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { EN, resolveLang, t, ratingLabel, phaseLabels, markerLabels } from '../shared/i18n.mjs'
import { normalizeRecord, ratingKeys, toMarkdown } from '../shared/record.mjs'
import { checkEvents, compareRows, sourceLabel } from '../src/almanac.js'
import { coverPage, corridorPage, comparison, dataPage, mcpConfig } from '../src/pages.js'
import { editForm } from '../src/forms.js'
import { errorText, setLang } from '../src/lang.js'
import { connectNext } from '../src/next-bridge.js'

test('语言优先级为 URL、偏好、中文，参数不区分大小写，缺键保持原文', () => {
  assert.equal(resolveLang('?x=1&LANG=En', 'zh'), 'en')
  assert.equal(resolveLang('?lang=ZH', 'en'), 'zh')
  assert.equal(resolveLang('?lang=fr', 'en'), 'en')
  assert.equal(resolveLang('', 'fr'), 'zh')
  assert.equal(resolveLang(), 'zh')
  assert.equal(t('en', 'missing'), 'missing')
  assert.equal(t('en', 'constructor'), 'constructor')
  assert.equal(t('zh', '第 {day} 天', {day:0}), '第 0 天')
  assert.equal(t('en', '第 {day} 天', {day:0}), 'Day 0')
  assert.equal(t('en', '上传 {up} · 拉取 {down} · 删除 {removed}', {up:0,down:2,removed:1}),
    'Uploaded 0 · Downloaded 2 · Deleted 1')
})

test('逐项核对界面、图表、共享校验错误和字典，所有占位符一一匹配', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
  const keys = new Set(ratingKeys)
  const files = readdirSync(new URL('../src/', import.meta.url)).filter(f => f.endsWith('.js')).map(f => 'src/' + f)
  files.push('shared/almanac.mjs', 'shared/record.mjs', 'shared/i18n.mjs')
  for (const file of files) {
    const source = read(file).split('export const EN =')[0]
    for (const [,key] of source.matchAll(/\b(?:tr\(|t\(lang,\s*)'([^']+)'/g)) keys.add(key)
    if (file.startsWith('src/') || file === 'shared/i18n.mjs') {
      for (const [,key] of source.matchAll(/'([^'\n]*\p{Script=Han}[^'\n]*)'/gu)) {
        if (key !== '中文') keys.add(key)
      }
    }
  }
  for (const name of ['import','github-sync','next-bridge','record']) {
    const source = read('shared/' + name + '.mjs')
    for (const [,key] of source.matchAll(/(?:throw Error\(|\d{3}: |errors\[response.status\] \?\? )'([^']+)'/g)) {
      if (/\p{Script=Han}/u.test(key) && key !== '第 ') keys.add(key)
    }
  }
  assert.deepEqual(new Set(Object.keys(EN)), keys)
  const vars = value => (value.match(/\{\w+\}/g) ?? []).sort()
  for (const [key,english] of Object.entries(EN)) {
    assert.ok(english.trim(),key)
    assert.doesNotMatch(english,/\p{Script=Han}/u,key)
    assert.deepEqual(vars(english),vars(key),key)
    const values = Object.fromEntries(vars(key).map(name => [name.slice(1,-1), 0]))
    for (const lang of ['en','zh']) assert.deepEqual(vars(t(lang,key,values)),[],key)
  }
})

test('六维键、阶段、节点、表头和错误随语言变化，切换后不改变记录或 Markdown 元数据', ctx => {
  assert.deepEqual(ratingKeys, ['香气','酸质','甜感','醇厚度','余韵','平衡感'])
  assert.deepEqual(ratingKeys.map(k => ratingLabel('zh', k)),ratingKeys)
  assert.deepEqual(ratingKeys.map(k => ratingLabel('en', k)),['Aroma','Acidity','Sweetness','Body','Aftertaste','Balance'])
  assert.deepEqual(phaseLabels('zh'),['脱水','梅纳','发展'])
  assert.deepEqual(phaseLabels('en'),['Drying','Maillard','Development'])
  assert.deepEqual(markerLabels('zh'),{ yellow:'黄点', fc:'一爆', sc:'二爆', drop:'下豆' })
  assert.deepEqual(markerLabels('en'),{ yellow:'Yellow', fc:'FC', sc:'SC', drop:'Drop' })
  assert.equal(markerLabels('zh', true).tp, '回温')
  assert.equal(markerLabels('en', true).tp, 'TP')
  assert.equal(t('en', 'BT ROR'), 'BT RoR')
  assert.equal(t('en', '实线 BT，虚线 ET · 豆温 ROR · 火力 %'), 'Solid BT, dashed ET · BT RoR · Power %')
  assert.equal(t('en', '曲线视图'), 'Chart view')
  assert.equal(t('en', '全部'), 'All')
  assert.equal(t('en', '仅 NEXT'), 'NEXT only')
  assert.equal(t('en', '仅烘豆机'), 'Roaster only')
  const r = normalizeRecord({ bean:{name:'手写豆名'}, roast:{level:'浅烘'}, events:{yellow:210,fc:340,drop:408},
    cupping:{notes:'手写笔记',ratings:{香气:8}}, brews:[{method:'V60',day:2,notes:'冲煮笔记'}] })
  const before = structuredClone(r)
  ctx.after(() => setLang('zh'))
  setLang('en')
  assert.throws(() => checkEvents({yellow:40,fc:1}), /in order/)
  assert.match(errorText('第 3 行采样与表头列数不符'), /row 3/)
  assert.match(sourceLabel(r,true), /browser/)
  assert.match(compareRows(r,r)[5][3], / pp$/)
  const label = sourceLabel(r,false)
  const cover = coverPage(r,label,4,false)
  for (const value of ['手写豆名','手写笔记','冲煮笔记','Aroma','Day 2','Development','Jump to FC']) assert.ok(cover.includes(value))
  const data = dataPage([r],r,label,true,true,2)
  assert.match(data,/Open NEXT Console/)
  assert.match(data,/Sync to RoastLoch/)
  assert.equal(t('en', 'RoastLoch. 咖啡烘焙记录本'), 'RoastLoch. Coffee Roast Journal')
  assert.equal(t('en', 'RoastLoch 记录本'), 'RoastLoch journal')
  assert.match(data,/AI \/ MCP Integration/)
  assert.match(data,/Contents: Read and write/)
  assert.match(editForm(r),/name="ratings.香气"/)
  assert.match(editForm(r),/Turning point \(s\)/)
  const md = toMarkdown(r,'en')
  assert.equal(md.split('\n---\n')[0],toMarkdown(r).split('\n---\n')[0])
  assert.match(md,/## Roast profile/)
  for (const html of [cover,corridorPage([r],r),comparison([r],r,r,true),data,editForm(r,{canDelete:true}),
    coverPage(null,'',4,false,2),corridorPage([],null),comparison([],null,null,false),
    dataPage([],null,'',false,false,2),md.split('\n---\n')[1]]) {
    const shell = html.replaceAll(/手写豆名|手写笔记|冲煮笔记|name="ratings\.[^"]+"|value="浅烘"/g,'')
    assert.doesNotMatch(shell,/\p{Script=Han}/u)
  }
  setLang('zh')
  assert.match(dataPage([r],r,label,true,true),/同步到 RoastLoch/)
  assert.match(coverPage(r,sourceLabel(r,false),4,false),/脱水/)
  assert.deepEqual(r,before)
})

test('MCP 卡片只使用仓库、分支和令牌占位符，公开读取删除该行后仍可解析', () => {
  const config = mcpConfig(' coffee/log ',' batch/2026 ','never-echo')
  assert.ok(!config.includes('never-echo'))
  const server = JSON.parse(config).mcpServers.roastloch
  assert.equal(server.command, 'roastloch-mcp')
  assert.deepEqual(server.env, {
    ROASTLOCH_GITHUB_REPO:'coffee/log', ROASTLOCH_GITHUB_BRANCH:'batch/2026',
    ROASTLOCH_GITHUB_TOKEN:'<Optional for public read; required for write>'
  })
  assert.doesNotThrow(() => JSON.parse(config.replace(/.*ROASTLOCH_GITHUB_TOKEN.*\n/,'')))
  assert.deepEqual(JSON.parse(mcpConfig('','')).mcpServers, {roastloch:{command:'roastloch-mcp'}})
})

test('默认 NEXT 地址跟随英文模式，自定义地址保持原样', ctx => {
  const fields = { '#console-url':{}, '#next-open':{}, '#next-pull':{} }
  const opened = []
  const previous = Object.getOwnPropertyDescriptors(globalThis)
  for (const [key,value] of Object.entries({
    window:{ addEventListener(){}, open(href){ opened.push(href) } },
    document:{ addEventListener(){}, querySelector:key=>fields[key] },
    location:{ origin:'http://localhost:5173' }, BroadcastChannel:undefined
  })) {
    Object.defineProperty(globalThis,key,{configurable:true,value})
    ctx.after(() => {
      if (previous[key]) Object.defineProperty(globalThis,key,previous[key])
      else delete globalThis[key]
    })
  }
  ctx.after(() => setLang('zh'))
  ctx.mock.method(globalThis,'setInterval',()=>{})
  connectNext({ onStatus(){}, notify(){} }).bindPanel()
  fields['#next-open'].onclick()
  setLang('en')
  fields['#next-open'].onclick()
  fields['#console-url'].value = 'http://localhost:8000/console?debug=1'
  fields['#next-open'].onclick()
  const base = 'https://lebrew-tech.github.io/RoastSee-NEXT-Console/'
  assert.deepEqual(opened,[base,base+'?lang=en','http://localhost:8000/console?debug=1'])
})
