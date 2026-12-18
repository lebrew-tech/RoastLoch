import { resolveLang } from '../shared/i18n.mjs'
import { tr, getLang, setLang, errorText } from './lang.js'
import '@fontsource/noto-serif-sc/600.css'
import '@fontsource/newsreader/latin-500-italic.css'
import '@fontsource/newsreader/latin-500.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import './style.css'
import './chart.css'
import { hasRoasterData, normalizeRecord, metrics, toMarkdown } from '../shared/record.mjs'
import { parseRoasts, overlayArtisan } from '../shared/import.mjs'
import { mountChart, sampleAt, ribbon, drawMini } from './chart.js'
import { advance, clock, sourceLabel, searchRecords } from './almanac.js'
import { loadLocal, loadArchive, saveLocal, deleteLocal, loadHidden, saveHidden, preference } from './storage.js'
import { enter, specimenMotion } from './motion.js'
import { coverPage, coverMetrics, issue, roastProfile, brewList, corridorPage, rowColor, dataPage, comparison,
  options, icon, recordPanel, bindGitHubPanel, updateGitHubStatus } from './pages.js'
import { editForm, editedRecord, esc } from './forms.js'
import { connectNext } from './next-bridge.js'
import { connectGitHubSync } from './github-sync.js'

const $ = selector => document.querySelector(selector)
const main = $('#main'), drawer = $('#drawer'), status = $('#status')
const archive = new Map(), local = new Map()
const hidden = loadHidden()
const desktop = matchMedia('(min-width: 960px)')
let records, current, view = 'cover', chart, pair = [], aligned = false
let speed = Number(preference('speed'))
if (![1,4,12].includes(speed)) speed = 4
let second = 0, duration = 0, fired = false, frame, last, paint
let timer, writing = false
let next, syncFrame, lastPaint = 0, refreshList = false, refreshCurrent = false
let github, resumeSync, hiddenBeforeSync
let editAgain, pendingImport, loadError

function updateTitle() {
  document.title = (current ? current.bean.name + ' · ' : '') + tr('RoastLoch. 咖啡烘焙记录本')
}

function localizeHeader() {
  document.documentElement.lang = getLang() === 'en' ? 'en' : 'zh-CN'
  updateTitle()
  $('.logo').ariaLabel = tr('RoastLoch 记录本')
  $('nav').ariaLabel = tr('主导航')
  $('nav [data-view="cover"]').textContent = tr('记录本')
  $('nav [data-view="compare"]').textContent = tr('双炉对比')
  $('nav [data-view="data"]').textContent = tr('连接与导入')
  $('header [data-action="new"] span').textContent = tr('新建')
  $('#lang-toggle').textContent = getLang() === 'en' ? '中文' : 'EN'
  $('#lang-toggle').lang = getLang() === 'en' ? 'zh-CN' : 'en'
  if (next) onStatus(next.status)
  else $('#next-link').textContent = tr('NEXT 待连接')
  if (github) updateGitHubStatus(github.status)
  if (!next) main.textContent = loadError
    ? tr('记录本加载失败') + ' · ' + errorText(loadError)
    : tr('正在打开烘焙记录本…')
}

function toggleLang() {
  if (writing) return
  const url = new URL(location.href)
  setLang(getLang() === 'en' ? 'zh' : 'en')
  preference('lang', getLang())
  for (const key of [...url.searchParams.keys()]) {
    if (key.toLowerCase() === 'lang') url.searchParams.delete(key)
  }
  url.searchParams.set('lang', getLang())
  history.replaceState(history.state, '', url)
  localizeHeader()
  status.textContent = ''
  if (!next) return

  // Keep drafts in memory only. Reuse controls so even partial number input survives.
  const playing = frame != null
  const fields = [...document.querySelectorAll('main form input, main textarea, #console-url, dialog[open] :is(input,textarea)')]
  const details = [...main.querySelectorAll('details')].map(el => el.open)
  const open = ['note-form','brew'].filter(id => document.getElementById(id)?.hidden === false)
  const selected = $('#selection')?.value
  const top = drawer.scrollTop
  const hadError = !!$('#form-error')?.textContent
  render(true)
  const validate = drawer.open && editAgain()
  for (const old of fields) {
    const field = old.id ? document.getElementById(old.id) : document.getElementById(old.form.id).elements.namedItem(old.name)
    if (field.placeholder) old.placeholder = field.placeholder
    if (field.ariaLabel) old.ariaLabel = field.ariaLabel
    if (old.id) {
      field.value = old.value
      field.checked = old.checked
    } else field.replaceWith(old)
  }
  main.querySelectorAll('details').forEach((el,i) => { el.open = details[i] })
  if (selected) $('#selection').value = selected
  $('#gh-repo')?.dispatchEvent(new Event('input'))
  if (open.includes('note-form')) {
    $('#note-form').hidden = false
    $('#note-view').hidden = $('#quick-note').hidden = true
  }
  if (open.includes('brew')) {
    $('#brew').hidden = false
    $('#append-brew').hidden = true
  }
  if (drawer.open) {
    $('#editor').dispatchEvent(new Event('input'))
    if (hadError) {
      try { validate($('#editor')) }
      catch (error) { $('#form-error').textContent = errorText(error.message) }
    }
    drawer.scrollTop = top
    $('#drawer .lang-toggle').focus({preventScroll:true})
  }
  if (playing) play()
}

function notify(message) {
  clearTimeout(timer)
  status.textContent = message
  timer = setTimeout(() => status.textContent = '', 4200)
}

function setLocal(r) {
  local.set(r.id,r)
  if (hidden.delete(r.id)) saveHidden(hidden)
}

function listRecords() {
  const visible = [...archive].filter(([id]) => !hidden.has(id))
  records = [...new Map([...visible, ...local]).values()].sort((a,b) =>
    b.roast.date.localeCompare(a.roast.date) || b.batchNo.localeCompare(a.batchNo, 'zh', { numeric: true }))
}

function merge(id) {
  listRecords()
  current = records.find(r => r.id === id) ?? records[0] ?? null
  preference('current', current?.id ?? '')
  fired = false
  if (!current) {
    pair = []
    second = duration = 0
    return
  }
  pair = [current, records.find(r => r !== current)]
  duration = metrics(current).duration ?? 0
  second = current.demo && current.events.fc ? Math.min(duration, Math.max(0, current.events.fc - 52))
    : duration
  if (current.id === next?.status.active) second = duration
}

function onStatus({ active, online, elapsed, broadcast, count, lastSync }) {
  const link = $('#next-link')
  const wasLive = link.dataset.state === 'live'
  link.dataset.state = active ? 'live' : online ? 'online' : 'offline'
  link.textContent = active ? tr('实时烘焙中 · {time}', {time:clock(elapsed)}) : online ? tr('上位机已连') : tr('NEXT 待连接')
  link.title = active ? tr('查看实时炉次') : tr('连接与导入')
  if ($('#next-panel')) {
    $('#next-state').textContent = link.textContent
    $('#next-transport').textContent = broadcast ? 'BroadcastChannel + postMessage' : tr('postMessage（广播不可用）')
    $('#next-time').textContent = lastSync?.toLocaleTimeString(getLang(), {hour12:false}) ?? tr('尚未同步')
    $('#next-count').textContent = tr('{count} 个采样点', {count})
  }
  if (view === 'cover' && current && chart && !active && wasLive && syncFrame == null) {
    updateCover()
    corridor()
  }
}

function receive(rows, type, complete) {
  for (const r of rows) {
    const old = local.get(r.id)
    // 重开页面时上位机会重发已收炉的快照，不能用接收时间覆盖平板上的新手记。
    if (complete && old && JSON.stringify({...r,updatedAt:old.updatedAt}) === JSON.stringify(old)) r.updatedAt = old.updatedAt
    if (!old || complete) github.clearDelete(r.id)
    refreshList ||= !old || old.batchNo !== r.batchNo || type !== 'frame'
    setLocal(r)
    if (r.id === current?.id) {
      current = r
      refreshCurrent = r.id
    }
  }
  if (!current) merge(rows[0]?.id)
  else {
    listRecords()
    pair = pair.map(r => local.get(r?.id) ?? r)
    if (!pair[1]) pair[1] = records.find(r => r !== current)
  }
  syncFrame ??= requestAnimationFrame(refreshSync)
  if (complete) github.scheduleSync()
}

function refreshSync() {
  syncFrame = null
  if (drawer.open || !current) return
  if (view === 'cover' && !chart) return render()
  if (view === 'data' && refreshList) refreshRecordPanel()
  if (view === 'compare' && refreshList) {
    for (const select of document.querySelectorAll('#a,#b')) {
      select.innerHTML = options(records, records.find(r => r.id === select.value))
    }
  }
  if (view === 'cover' && refreshList) corridor()
  else if (view === 'cover' && next.status.active) {
    const canvas = $(`[data-select="${next.status.active}"] canvas`)
    if (canvas) drawRow(canvas,local.get(next.status.active))
  }
  if (refreshCurrent === current.id) {
    duration = metrics(current).duration ?? 0
    second = duration
    if (view === 'cover') {
      stop()
      chart.refresh(current)
      const now = performance.now()
      showPosition(duration, now - lastPaint)
      lastPaint = now
      updateCover()
    } else if (view === 'data' && !refreshList) {
      $('#preview').textContent = toMarkdown(current, getLang())
      $('#record-info').textContent = `${tr('本机浏览器')}　/　${current.source}　/　${tr('{count} 个采样点', {count:current.samples.length})}`
    }
  } else if (view === 'cover' && $('.specimen').classList.contains('live') !== (current.id === next.status.active)) updateCover()
  refreshList = refreshCurrent = false
}

function currentLabel() {
  return current ? sourceLabel(current, local.has(current.id), archive.get(current.id)) : ''
}

function updateCover() {
  const live = current.id === next.status.active
  $('.specimen').classList.toggle('live', live)
  for (const [selector, html] of [
    ['.issue', issue(current,currentLabel())], ['.kpi-strip', coverMetrics(current,live)], ['#profile', roastProfile(current)]
  ]) {
    const el = $(selector)
    if (el.innerHTML !== html) el.innerHTML = html
  }
  const note = $('#note-view')
  if (note.textContent !== current.cupping.notes) note.textContent = current.cupping.notes
  const play = duration > 0 && current.samples.length > 0
  for (const b of document.querySelectorAll('#play,[data-speed]')) b.disabled = !play
  $('#jump').disabled = !(play && current.events.fc && current.events.fc <= duration)
}

function stop() {
  if (frame != null) {
    cancelAnimationFrame(frame)
    frame = null
    $('#play')?.setAttribute('aria-label', tr('播放'))
    $('#play')?.removeAttribute('data-playing')
  }
}

function showPosition(t, dt = 0) {
  second = Math.max(0, Math.min(duration, t))
  chart.update(second)
  const value = sampleAt(current, second).agtron
  $('#color-value').textContent = value == null ? '—' : value.toFixed(1)
  paint(value, dt)
}

function seek(t) {
  stop()
  showPosition(t)
}

function tick(now) {
  const dt = Math.max(0, now - last)
  last = now
  const next = advance(second, dt / 1000, speed, duration, current.events.fc, fired)
  showPosition(next.second, dt)
  if (next.pulse) {
    chart.pulse()
    fired = true
  }
  if (second < duration) frame = requestAnimationFrame(tick)
  else seek(duration)
}

function play() {
  if (frame != null) return stop()
  if ($('#play').disabled) return
  if (second >= duration) {
    fired = false
    seek(0)
  }
  $('#play').setAttribute('aria-label',tr('暂停'))
  $('#play').dataset.playing = 'true'
  last = performance.now()
  frame = requestAnimationFrame(tick)
}

function drawRow(canvas,r) {
  if (desktop.matches) {
    canvas.nextElementSibling.style.backgroundImage = ribbon(r)
    drawMini(canvas,r)
  }
  if (r.id === next.status.active) {
    canvas.closest('button').querySelector('.issue-no b').innerHTML = rowColor(r.samples.at(-1)?.agtron,r)
  }
}

function corridor() {
  const list = searchRecords(records, $('#filter').value)
  const host = $('#corridor')
  $('#count').textContent = list.length < records.length
    ? tr('{shown} / {count} 锅', {shown:list.length, count:records.length})
    : tr('共 {count} 锅', {count:records.length})
  host.innerHTML = records.length ? corridorPage(list,current,next.status.active) : ''
  host.querySelectorAll('canvas').forEach((canvas,i) => drawRow(canvas,list[i]))
}

desktop.addEventListener('change', () => {
  if (desktop.matches && $('#corridor')) corridor()
})

function bindNotes() {
  const form = $('#note-form')
  function show(editing) {
    $('#note-view').hidden = editing
    $('#quick-note').hidden = editing
    form.hidden = !editing
    if (editing) {
      const text = form.elements.notes
      stop()
      text.defaultValue = current.cupping.notes
      form.reset()
      text.focus()
      text.setSelectionRange(text.value.length,text.value.length)
    } else {
      $('#quick-note').focus()
      resumeSync?.()
    }
  }
  $('#quick-note').onclick = () => show(true)
  $('#cancel-note').onclick = () => show(false)
  form.onsubmit = async e => {
    e.preventDefault()
    const text = form.elements.notes
    // 编辑中若收到停炉快照，保留新生成的推断依据。
    const inferred = current.nextInferred?.note
    let notes = text.value
    if (inferred && !text.defaultValue.includes(inferred) && !notes.includes(inferred)) notes += '\n' + inferred
    const r = normalizeRecord({...current,cupping:{...current.cupping,notes},updatedAt:new Date().toISOString()})
    if (await persist([r],'inline')) show(false)
  }
}

function canLeaveSheet() {
  if (view !== 'cover') return true
  const dirty = [...main.querySelectorAll('form:not([hidden]) :is(input,textarea)')]
    .some(field => field.value !== field.defaultValue)
  return !dirty || confirm(tr('还有未保存的手记或冲煮记录，确定放弃修改？'))
}

function render(switching = false) {
  if (!switching) pendingImport = null
  refreshList = refreshCurrent = false
  if (view === 'compare' && !pair[1]) view = 'cover'
  const state = switching ? chart?.snapshot() : null
  resumeSync?.()
  stop()
  chart?.destroy()
  chart = null
  for (const b of document.querySelectorAll('nav button')) {
    if (b.dataset.view === view) b.setAttribute('aria-current', 'page')
    else b.removeAttribute('aria-current')
  }
  const label = currentLabel()
  updateTitle()
  if (view === 'cover') {
    const filter = $('#filter')?.value ?? '', scroll = $('#corridor')?.scrollTop ?? 0
    const live = current?.id === next.status.active
    main.innerHTML = coverPage(current,label,speed,live,hidden.size)
    $('#filter').value = filter
    $('#filter').oninput = corridor
    corridor()
    $('#corridor').scrollTop = scroll
    if (!current) return enter()
    chart = mountChart($('#instrument'), current, {second,onSeek:seek,state})
    paint = specimenMotion($('.specimen'))
    showPosition(second)
    $('.specimen').classList.toggle('live',live)
    $('#play').onclick = play
    $('#jump').onclick = () => seek(current.events.fc)
    bindNotes()
    $('#append-brew').onclick = () => {
      stop()
      $('#append-brew').hidden = true
      $('#brew').hidden = false
      $('#brew input').focus()
    }
    $('#cancel-brew').onclick = () => {
      $('#brew').reset()
      $('#brew').hidden = true
      $('#append-brew').hidden = false
      $('#append-brew').focus()
      resumeSync?.()
    }
    $('#brew').onsubmit = async e => {
      e.preventDefault()
      const brew = Object.fromEntries(new FormData(e.target))
      if (!brew.method.trim()) return notify(tr('请填写冲煮方式'))
      const r = normalizeRecord({...current,brews:[...current.brews,brew],updatedAt:new Date().toISOString()})
      if (await persist([r],'inline')) {
        $('.brews ol').innerHTML = brewList(current.brews)
        $('#cancel-brew').click()
      }
    }
  } else if (view === 'compare') {
    const [a,b] = pair
    if (!a.events.fc || !b.events.fc) aligned = false
    main.innerHTML = comparison(records,a,b,aligned)
    chart = mountChart($('#instrument'),a,{compare:b, alignFC:aligned,second:aligned?a.events.fc:0,state})
    for (const [i,selector] of ['#a','#b'].entries()) {
      $(selector).onchange = e => {
        const next = records.find(r=>r.id===e.target.value)
        if (pair[1-i] === next) pair[1-i] = pair[i]
        pair[i] = next
        change('compare')
      }
    }
  } else {
    main.innerHTML = dataPage(records,current,label,local.has(current?.id),archive.has(current?.id),hidden.size)
    bindRecordPanel()
    next.bindPanel()
    bindGitHubPanel(github, notify)
    setupImport()
  }
  enter()
}

function bindRecordPanel() {
  if ($('#overlay')) $('#overlay').hidden = !current
  if (!current) return
  $('#preview').textContent = toMarkdown(current, getLang())
  $('#record').onchange = e => change('data',e.target.value)
}

function refreshRecordPanel() {
  $('#record-panel').innerHTML = recordPanel(records,current,currentLabel(),local.has(current?.id),archive.has(current?.id),hidden.size)
  bindRecordPanel()
  updateTitle()
}

async function applySync(result, before, signal) {
  // 撤销或恢复后忽略同一次删除，其他设备后续的新删除仍生效。
  const deletions = Object.entries(result.mergedDeleted).filter(([id,at]) =>
    archive.has(id) && Date.parse(at) >= Date.parse(archive.get(id).updatedAt) &&
    hidden.get(id) !== at && preference('restored.' + id) !== at)
  if (!result.pulled.length && !result.deletedLocal.length && !deletions.length) return
  // 只在本机事务期间暂停 NEXT。网络等待和用户编辑期间，实时采样照常接收。
  while (writing || drawer.open || $('#note-form:not([hidden]), #brew:not([hidden])')) {
    if (signal.aborted) return
    await new Promise(resolve => {
      resumeSync = resolve
      signal.addEventListener('abort',resolve,{ once:true })
    })
    signal.removeEventListener('abort',resumeSync)
    resumeSync = null
  }
  if (signal.aborted) return
  // 等待期间已保存的修改、删除和仍在采样的炉次优先，下一轮按新时间重新合并。
  const unchanged = id => id !== next.status.active && local.get(id) === before.get(id) &&
    hidden.get(id) === hiddenBeforeSync.get(id)
  const rows = result.pulled = result.pulled.filter(r => unchanged(r.id))
  const removed = result.deletedLocal = result.deletedLocal.filter(unchanged)
  const hides = deletions.filter(([id]) => unchanged(id) && (!local.has(id) || removed.includes(id)))
  if (!rows.length && !removed.length && !hides.length) return
  writing = true
  next.pause()
  let saved = []
  try {
    if (rows.length || removed.length) await saveLocal(rows,removed)
    saved = [...rows,...removed.map(id => local.get(id))]
    for (const id of removed) local.delete(id)
    for (const r of rows) setLocal(r)
    for (const [id,at] of hides) hidden.set(id,at)
    if (hides.length) saveHidden(hidden)
    const previous = pair
    merge(current?.id)
    if (view === 'compare') {
      const updated = previous.map(old => records.find(r => r.id === old.id))
      if (updated.every(Boolean)) pair = updated
    }
    if (view === 'data') refreshRecordPanel()
    else render()
  } finally {
    writing = false
    next.resume(saved)
  }
}

function change(nextView, id) {
  if (writing || !canLeaveSheet()) return
  if (nextView === 'compare' && !pair[1]) return notify(tr('请先添加第二炉数据'))
  if (id) merge(id)
  view = nextView
  render()
  window.scrollTo(0,0)
}

async function persist(rows, target = view) {
  if (writing) return false
  writing = true
  next.pause()
  let saved = []
  try {
    await saveLocal(rows)
    saved = rows
    for (const r of rows) {
      setLocal(r)
      github.clearDelete(r.id)
    }
    github.scheduleSync()
    if (target === 'inline') {
      current = rows[0]
      listRecords()
      pair = pair.map(r => r?.id === current.id ? current : r)
      updateCover()
      corridor()
    } else {
      drawer.close()
      view = target
      merge(rows[0].id)
      render()
    }
    notify(tr('{count} 炉已保存到本机浏览器', {count:rows.length}))
    return true
  } catch (error) {
    const message = tr('保存失败，请检查浏览器的存储权限和空间。') + ' ' + errorText(error.message)
    if (drawer.open) $('#form-error').textContent = message
    else notify(message)
    return false
  } finally {
    writing = false
    next.resume(saved)
    resumeSync?.()
  }
}

function openEditor(action, previous) {
  if (!previous && !canLeaveSheet()) return
  stop()
  const create = action === 'new'
  const base = previous ?? (create ? normalizeRecord({roast:{date:new Date().toLocaleDateString('sv-SE'),machine:'Tough PH 600pro'}}) : current)
  editAgain = () => openEditor(action, base)
  if (create && !previous) {
    base.bean.name = ''
    base.batchNo = 'RL-' + String(1 + Math.max(0,...records.map(r=>+(/^RL-(\d+)$/.exec(r.batchNo)?.[1] ?? 0)))).padStart(3,'0')
  }
  drawer.innerHTML = `<div class="drawer-header"><h2 id="drawer-title">${create?tr('新建炉次'):tr('编辑炉次')}</h2>
    <button type="button" class="lang-toggle" lang="${$('#lang-toggle').lang}">${$('#lang-toggle').textContent}</button>
    <button type="button" aria-label="${tr('关闭')}" data-close>${icon('M5 5l14 14M19 5L5 19')}</button></div>
    ${editForm(base,{canDelete:!create})}<div id="form-error" role="alert"></div>`
  if (!previous) drawer.showModal()
  drawer.scrollTop = 0
  const preview = $('#preview')
  function edited(form) {
    const data = new FormData(form)
    // 编辑期间采样和节点仍会到达，未改动的字段沿用最新值。
    if (!create && base !== current) {
      for (const field of form.elements) {
        if (field.name && !field.name.startsWith('ratings.') && field.defaultValue === field.value) data.delete(field.name)
      }
    }
    return editedRecord(create ? base : current, data)
  }
  if (preview) {
    $('#editor').oninput = e => {
      try {
        preview.textContent = toMarkdown(edited(e.currentTarget), getLang())
      } catch (error) {
        preview.textContent = errorText(error.message)
      }
    }
    drawer.onclose = () => {
      if (preview.isConnected && current) preview.textContent = toMarkdown(current, getLang())
      drawer.onclose = null
    }
  }
  if (!previous && action === 'cupping') $('#editor [name="cupping.score"]').focus()
  else if (!previous && create) $('#editor [name="bean.name"]').focus()
  $('#editor').onsubmit = async e => {
    e.preventDefault()
    try {
      const updated = edited(e.target)
      if (await persist([updated],create?'cover':view)) {
        if (create) window.scrollTo(0,0)
      }
    } catch (error) {
      $('#form-error').textContent = errorText(error.message)
      $('#form-error').scrollIntoView({block:'nearest'})
    }
  }
  return edited
}

function setupImport() {
  const zone = $('#dropzone'), target = $('#pending')
  async function read(file, pending) {
    if (!file) return
    const job = pendingImport = pending ?? { file, text:file.text() }
    target.textContent = tr('正在解析…')
    try {
      const list = job.list ??= parseRoasts(await job.text,file.name)
      if (pendingImport !== job || !target.isConnected) return
      const artisan = list.length === 1 && list[0].source === 'Artisan'
      target.innerHTML = `<strong>${esc(file.name)} · ${tr('{count} 炉', {count:list.length})}</strong>
        <select id="selection" aria-label="${tr('选择要导入的炉次')}">
        ${list.map((r,i)=>`<option value="${i}">${esc(r.batchNo)}　${esc(r.bean.name)}　${tr('{count} 个采样点', {count:r.samples.length})}</option>`).join('')}
        ${list.length>1?`<option value="all">${tr('全部导入')}</option>`:''}</select>
        <div class="actions"><button class="outline" id="ingest">${artisan?tr('独立建炉'):tr('确认导入')}</button>
        ${artisan?`<button class="outline" id="overlay" ${current?'':'hidden'}>${tr('叠加到当前炉次')}</button>`:''}</div>`
      $('#ingest').onclick = async () => {
        const selected = $('#selection').value
        const rows = selected === 'all' ? list : [list[+selected]]
        if (new Set(rows.map(r=>r.id.toLowerCase())).size !== rows.length) return notify(tr('文件中有重复 ID，请分炉导入'))
        const changes = rows.filter(r=>hidden.has(r.id) || JSON.stringify(r)!==JSON.stringify(local.get(r.id)??archive.get(r.id)))
        const conflicts = changes.filter(r => local.has(r.id) || (archive.has(r.id) && !hidden.has(r.id)))
        if (conflicts.length && !confirm(tr('将替换 {count} 份同 ID 炉次的浏览器记录。确认已备份？',{count:conflicts.length}))) return
        if (!changes.length) return notify(tr('相同内容已在档案中'))
        await persist(github.prepareImport(changes),'data')
      }
      if (artisan) $('#overlay').onclick = async () => {
        if (!current) return
        if (current.samples.some(hasRoasterData) && !confirm(tr('当前炉次已有烘豆机数据，确定要合并并更新同秒数据吗？'))) return
        try { await persist([overlayArtisan(current,list[0])],'data') }
        catch (error) { notify(errorText(error.message)) }
      }
    } catch (error) {
      if (pendingImport === job) target.textContent = tr('导入失败') + ' · ' + errorText(error.message)
    }
  }
  if (pendingImport) read(pendingImport.file, pendingImport)
  $('#file').onchange = e => {
    read(e.target.files[0])
    e.target.value = ''
  }
  zone.ondragover = e => { e.preventDefault(); zone.classList.add('drag') }
  zone.ondragleave = () => zone.classList.remove('drag')
  zone.ondrop = e => {
    e.preventDefault()
    zone.classList.remove('drag')
    if (e.dataTransfer.files.length !== 1) return notify(tr('请每次拖入一个文件，单文件内可包含多炉'))
    read(e.dataTransfer.files[0])
  }
}

function download(name, content) {
  const a = document.createElement('a')
  a.download = name
  a.href = URL.createObjectURL(new Blob([content],{type:name.endsWith('.md')?'text/markdown;charset=utf-8':'application/json'}))
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}

document.addEventListener('click', async e => {
  const btn = e.target.closest('button')
  if (btn?.classList.contains('lang-toggle')) return toggleLang()
  if (!btn || !next || writing) return
  const {view:target,select,pair:id,action,speed:rate,align} = btn.dataset
  if (btn.hasAttribute('data-close')) return drawer.close()
  if (btn.id === 'cloud-sync') github.syncNow()
  else if (btn.id === 'next-link') {
    const live = next.status.active
    if (live) change('cover',live)
    else if (view !== 'data') change('data')
    else $('#next-panel').scrollIntoView({block:'center'})
  } else if (target) {
    if (target === view) window.scrollTo(0,0)
    else change(target)
  } else if (action === 'new') openEditor(action)
  else if (action === 'backup') download('RoastLoch-backup.json',JSON.stringify({records},null,2))
  else if (action === 'restore-archive') {
    for (const [id,at] of hidden) {
      preference('restored.' + id,at)
      github.clearDelete(id)
    }
    hidden.clear()
    saveHidden(hidden)
    merge(current?.id)
    render()
    notify(tr('已恢复内置档案'))
  } else if (!current) return
  else if (select) change('cover',select)
  else if (id) {
    const other = records.find(r=>r.id===id)
    pair = [current,other===current?records.find(r=>r!==current):other]
    change('compare')
  } else if (align) {
    aligned = align==='fc'
    change('compare')
  } else if (rate) {
    speed = Number(rate)
    preference('speed',speed)
    document.querySelectorAll('[data-speed]').forEach(b=>b.setAttribute('aria-pressed',b===btn))
  } else if (action === 'edit' || action === 'cupping') openEditor(action)
  else if (action === 'copy') {
    try {
      await navigator.clipboard.writeText(toMarkdown(current, getLang()))
      notify(tr('已复制 Markdown'))
    } catch { notify(tr('剪贴板不可用，请从预览区复制或下载 .md')) }
  } else if (action === 'md') download(current.id+'.md',toMarkdown(current, getLang()))
  else if (action === 'json') download(current.id+'.roast-record.json',JSON.stringify(current,null,2))
  else if (action === 'delete' || action === 'revert') {
    const revert = action === 'revert', original = archive.has(current.id)
    if (revert && !(original && local.has(current.id))) return
    if (current.id === next.status.active) {
      const message = tr('请等本炉同步结束后再删除')
      if (drawer.open) {
        $('#form-error').textContent = message
        $('#form-error').scrollIntoView({block:'nearest'})
      } else notify(message)
      return
    }
    const roast = {batch:current.batchNo, name:current.bean.name}
    const message = revert ? tr('将丢弃「{batch} · {name}」的本机修改，还原静态档案。',roast)
      : tr('将删除「{batch} · {name}」及其所有笔记。',roast)
    const cloud = github.status.configured ? tr('同步时也会移除云端和其他设备上的副本。') : ''
    const restore = original && !revert ? tr('内置档案之后仍可在「连接与导入」恢复。') : ''
    if (!confirm([message,cloud,restore,tr('确定继续？')].filter(Boolean).join(' '))) return
    if (drawer.open) drawer.close()
    writing = true
    next.pause()
    const removed = current
    const index = records.indexOf(removed)
    const adjacent = records[index+1] ?? records[index-1]
    try {
      await deleteLocal(removed.id)
      local.delete(removed.id)
      const at = new Date().toISOString()
      if (revert) preference('restored.' + removed.id,at)
      else if (original) {
        hidden.set(removed.id,at)
        saveHidden(hidden)
      }
      github.recordDelete(removed.id,at)
      github.scheduleSync()
      merge(revert ? removed.id : adjacent?.id)
      render()
      notify(revert ? tr('已还原为静态档案') : tr('已删除炉次'))
    } catch (error) { notify(tr('删除失败') + ' · ' + errorText(error.message)) }
    finally {
      writing = false
      next.resume(local.has(removed.id) ? [] : [removed])
      resumeSync?.()
    }
  }
})

document.addEventListener('keydown',e=>{
  if (drawer.open || !chart || e.altKey || e.ctrlKey || e.metaKey) return
  if (e.key === 'Escape') return chart.resetZoom()
  if (view !== 'cover' || e.target.matches('input,textarea,select,[contenteditable]')) return
  if (e.code === 'Space') {
    if (e.target.matches('button')) return
    e.preventDefault()
    if (!e.repeat) play()
  } else if (['ArrowLeft','ArrowRight'].includes(e.key)) {
    e.preventDefault()
    seek(second+(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?10:1))
  }
})

document.addEventListener('visibilitychange',()=>{ if (document.hidden) stop() })
drawer.addEventListener('close', refreshSync)
drawer.addEventListener('close', () => { editAgain = null; resumeSync?.() })

async function init() {
  const [bundled, saved] = await Promise.allSettled([loadArchive(),loadLocal()])
  for (const r of bundled.value ?? []) archive.set(r.id,r)
  for (const r of saved.value ?? []) setLocal(r)
  merge(preference('current'))
  github = connectGitHubSync({
    getLocal() {
      if (saved.reason) throw Error('本机档案未能完整读取，请重新打开页面')
      hiddenBeforeSync = new Map(hidden)
      if (!next.status.active) return local
      const savedRows = new Map(local)
      savedRows.delete(next.status.active)
      return savedRows
    },
    applySync, onStatus:updateGitHubStatus, notify
  })
  next = connectNext({getRecords: () => records, receive, onStatus, notify})
  render()
  if (saved.reason || bundled.reason) notify(tr('部分档案读取失败') + ' · ' + errorText((saved.reason??bundled.reason).message))
}

setLang(resolveLang(location.search, preference('lang')))
localizeHeader()
init().catch(error=>{
  loadError = error.message
  main.textContent = tr('记录本加载失败') + ' · ' + errorText(loadError)
})
