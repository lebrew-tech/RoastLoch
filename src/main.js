import '@fontsource/noto-serif-sc/600.css'
import '@fontsource/newsreader/latin-500-italic.css'
import '@fontsource/newsreader/latin-500.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import './style.css'
import { normalizeRecord, metrics, toMarkdown } from '../shared/record.mjs'
import { parseRoasts, overlayArtisan } from '../shared/import.mjs'
import { mountChart, sampleAt, ribbon, drawMini } from './chart.js'
import { advance, clock, sourceLabel, searchRecords } from './almanac.js'
import { loadLocal, loadArchive, saveLocal, deleteLocal, preference } from './storage.js'
import { enter, specimenMotion } from './motion.js'
import { coverPage, coverMetrics, issue, roastProfile, brewList, corridorPage, rowColor, dataPage, comparison,
  options, icon, recordPanel, bindGitHubPanel, updateGitHubStatus } from './pages.js'
import { editForm, editedRecord, esc } from './forms.js'
import { connectNext } from './next-bridge.js'
import { connectGitHubSync } from './github-sync.js'

const $ = selector => document.querySelector(selector)
const main = $('#main'), drawer = $('#drawer'), status = $('#status')
const archive = new Map(), local = new Map()
const desktop = matchMedia('(min-width: 960px)')
let records, current, view = 'cover', chart, pair = [], aligned = false
let speed = Number(preference('speed'))
if (![1,4,12].includes(speed)) speed = 4
let second = 0, duration = 0, fired = false, frame, last, paint
let timer, writing = false
let next, syncFrame, lastPaint = 0, refreshList = false, refreshCurrent = false
let github, resumeSync

function notify(message) {
  clearTimeout(timer)
  status.textContent = message
  timer = setTimeout(() => status.textContent = '', 4200)
}

function listRecords() {
  records = [...new Map([...archive, ...local]).values()].sort((a,b) =>
    b.roast.date.localeCompare(a.roast.date) || b.batchNo.localeCompare(a.batchNo, 'zh', { numeric: true }))
}

function merge(id) {
  listRecords()
  current = records.find(r => r.id === id) ?? records[0]
  if (!current) throw Error('没有可用炉次，请检查静态索引和本机存储。')
  preference('current', current.id)
  pair = [current, records.find(r => r !== current)]
  fired = false
  duration = metrics(current).duration ?? 0
  second = current.demo && current.events.fc ? Math.min(duration, Math.max(0, current.events.fc - 52))
    : duration
  if (current.id === next?.status.active) second = duration
}

function onStatus({ active, online, elapsed, broadcast, count, lastSync }) {
  const link = $('#next-link')
  const wasLive = link.dataset.state === 'live'
  link.dataset.state = active ? 'live' : online ? 'online' : 'offline'
  link.textContent = active ? '实时烘焙中 · ' + clock(elapsed) : online ? '上位机已连' : 'NEXT 待连接'
  link.title = active ? '查看实时炉次' : '连接与导入'
  if ($('#next-panel')) {
    $('#next-state').textContent = link.textContent
    $('#next-transport').textContent = broadcast ? 'BroadcastChannel + postMessage' : 'postMessage（广播不可用）'
    $('#next-time').textContent = lastSync?.toLocaleTimeString('zh-CN', {hour12:false}) ?? '尚未同步'
    $('#next-count').textContent = count + ' 个采样点'
  }
  if (view === 'cover' && !active && wasLive && syncFrame == null) {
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
    local.set(r.id, r)
    if (r.id === current.id) {
      current = r
      refreshCurrent = r.id
    }
  }
  listRecords()
  pair = pair.map(r => local.get(r?.id) ?? r)
  if (!pair[1]) pair[1] = records.find(r => r !== current)
  syncFrame ??= requestAnimationFrame(refreshSync)
  if (complete) github.scheduleSync()
}

function refreshSync() {
  syncFrame = null
  if (drawer.open) return
  if (refreshList) {
    for (const select of document.querySelectorAll('#record,#a,#b')) {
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
    } else if (view === 'data') {
      $('#preview').textContent = toMarkdown(current)
      $('#record-info').textContent = `本机浏览器　/　${current.source}　/　${current.samples.length} 个采样点`
    }
  } else if (view === 'cover' && $('.specimen').classList.contains('live') !== (current.id === next.status.active)) updateCover()
  refreshList = refreshCurrent = false
}

function currentLabel() {
  return sourceLabel(current, local.has(current.id), archive.get(current.id))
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
    $('#play')?.setAttribute('aria-label', '播放')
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
  $('#play').setAttribute('aria-label','暂停')
  last = performance.now()
  frame = requestAnimationFrame(tick)
}

function drawRow(canvas,r) {
  if (desktop.matches) {
    canvas.nextElementSibling.style.backgroundImage = ribbon(r)
    drawMini(canvas,r)
  }
  if (r.id === next.status.active) {
    canvas.closest('button').querySelector('.issue-no b').innerHTML = rowColor(r.samples.at(-1)?.agtron)
  }
}

function corridor() {
  const list = searchRecords(records, $('#filter').value)
  const host = $('#corridor')
  $('#count').textContent = (list.length < records.length ? list.length+' / ' : '共 ') + records.length + ' 锅'
  host.innerHTML = corridorPage(list,current,next.status.active)
  host.querySelectorAll('canvas').forEach((canvas,i) => drawRow(canvas,list[i]))
}

desktop.addEventListener('change', () => {
  if (desktop.matches && $('#corridor')) corridor()
})

function bindNotes() {
  const form = $('#note-form'), text = form.elements.notes
  function show(editing) {
    $('#note-view').hidden = editing
    $('#quick-note').hidden = editing
    form.hidden = !editing
    if (editing) {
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
  return !dirty || confirm('还有未保存的手记或冲煮记录，确定放弃修改？')
}

function render() {
  resumeSync?.()
  stop()
  chart?.destroy()
  chart = null
  for (const b of document.querySelectorAll('nav button')) {
    if (b.dataset.view === view) b.setAttribute('aria-current', 'page')
    else b.removeAttribute('aria-current')
  }
  const label = currentLabel()
  document.title = current.bean.name + ' · RoastLab'
  if (view === 'cover') {
    const filter = $('#filter')?.value ?? '', scroll = $('#corridor')?.scrollTop ?? 0
    const live = current.id === next.status.active
    main.innerHTML = coverPage(current,label,speed,live)
    chart = mountChart($('#instrument'), current, {second,onSeek:seek})
    paint = specimenMotion($('.specimen'))
    showPosition(second)
    $('.specimen').classList.toggle('live',live)
    $('#play').onclick = play
    $('#jump').onclick = () => seek(current.events.fc)
    $('#filter').value = filter
    $('#filter').oninput = corridor
    corridor()
    $('#corridor').scrollTop = scroll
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
      if (!brew.method.trim()) return notify('请填写冲煮方式')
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
    chart = mountChart($('#instrument'),a,{compare:b, alignFC:aligned,second:aligned?a.events.fc:0})
    for (const [i,selector] of ['#a','#b'].entries()) {
      $(selector).onchange = e => {
        const next = records.find(r=>r.id===e.target.value)
        if (pair[1-i] === next) pair[1-i] = pair[i]
        pair[i] = next
        change('compare')
      }
    }
  } else {
    main.innerHTML = dataPage(records,current,label,local.has(current.id),archive.has(current.id))
    bindRecordPanel()
    next.bindPanel()
    bindGitHubPanel(github, notify)
    setupImport()
  }
  enter()
}

function bindRecordPanel() {
  $('#preview').textContent = toMarkdown(current)
  $('#record').onchange = e => change('data',e.target.value)
}

async function applySync(result, before, signal) {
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
  const unchanged = id => id !== next.status.active && local.get(id) === before.get(id)
  const rows = result.pulled = result.pulled.filter(r => unchanged(r.id))
  const removed = result.deletedLocal = result.deletedLocal.filter(unchanged)
  if (!rows.length && !removed.length) return
  writing = true
  next.pause()
  let saved = []
  try {
    await saveLocal(rows,removed)
    saved = [...rows,...removed.map(id => local.get(id))]
    for (const id of removed) local.delete(id)
    for (const r of rows) local.set(r.id,r)
    const previous = pair
    merge(current.id)
    if (view === 'compare') {
      const updated = previous.map(old => records.find(r => r.id === old.id))
      if (updated.every(Boolean)) pair = updated
      if (!pair[1]) view = 'cover'
    }
    if (view === 'data') {
      $('#record-panel').innerHTML = recordPanel(records,current,currentLabel(),local.has(current.id),archive.has(current.id))
      bindRecordPanel()
      document.title = current.bean.name + ' · RoastLab'
    } else render()
  } finally {
    writing = false
    next.resume(saved)
  }
}

function change(nextView, id) {
  if (writing || !canLeaveSheet()) return
  if (nextView === 'compare' && !pair[1]) return notify('请先添加第二炉数据')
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
      local.set(r.id,r)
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
    notify(rows.length+' 炉已保存到本机浏览器')
    return true
  } catch (error) {
    const message = '保存失败，请检查浏览器的存储权限和空间。' + error.message
    if (drawer.open) $('#form-error').textContent = message
    else notify(message)
    return false
  } finally {
    writing = false
    next.resume(saved)
    resumeSync?.()
  }
}

function openEditor(action) {
  if (!canLeaveSheet()) return
  stop()
  const create = action === 'new'
  const base = create ? normalizeRecord({roast:{date:new Date().toLocaleDateString('sv-SE'),machine:'Tough PH 600pro'}}) : current
  if (create) {
    base.bean.name = ''
    base.batchNo = 'RL-' + String(1 + Math.max(0,...records.map(r=>+(/^RL-(\d+)$/.exec(r.batchNo)?.[1] ?? 0)))).padStart(3,'0')
  }
  drawer.innerHTML = `<div class="drawer-header"><h2 id="drawer-title">${create?'新建炉次':'编辑炉次'}</h2>
    <button type="button" aria-label="关闭" data-close>${icon('M5 5l14 14M19 5L5 19')}</button></div>
    ${editForm(base)}<div id="form-error" role="alert"></div>`
  drawer.showModal()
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
        preview.textContent = toMarkdown(edited(e.currentTarget))
      } catch (error) {
        preview.textContent = error.message
      }
    }
    drawer.onclose = () => {
      if (preview.isConnected) preview.textContent = toMarkdown(current)
      drawer.onclose = null
    }
  }
  if (action === 'cupping') $('#editor [name="cupping.score"]').focus()
  else if (create) $('#editor [name="bean.name"]').focus()
  $('#editor').onsubmit = async e => {
    e.preventDefault()
    try {
      const updated = edited(e.target)
      if (await persist([updated],create?'cover':view)) {
        if (create) window.scrollTo(0,0)
      }
    } catch (error) {
      $('#form-error').textContent = error.message
      $('#form-error').scrollIntoView({block:'nearest'})
    }
  }
}

function setupImport() {
  const zone = $('#dropzone'), target = $('#pending')
  let generation = 0
  async function read(file) {
    if (!file) return
    const token = ++generation
    target.textContent = '正在解析…'
    try {
      const list = parseRoasts(await file.text(),file.name)
      if (generation !== token || !target.isConnected) return
      const artisan = list.length === 1 && list[0].source === 'Artisan'
      target.innerHTML = `<strong>${esc(file.name)} · ${list.length} 炉</strong>
        <select id="selection" aria-label="选择要导入的炉次">
        ${list.map((r,i)=>`<option value="${i}">${esc(r.batchNo)}　${esc(r.bean.name)}　${r.samples.length} 点</option>`).join('')}
        ${list.length>1?'<option value="all">全部导入</option>':''}</select>
        <div class="actions"><button class="outline" id="ingest">${artisan?'独立建炉':'确认导入'}</button>
        ${artisan?'<button class="outline" id="overlay">叠加到当前炉次</button>':''}</div>`
      $('#ingest').onclick = async () => {
        const selected = $('#selection').value
        const rows = selected === 'all' ? list : [list[+selected]]
        if (new Set(rows.map(r=>r.id.toLowerCase())).size !== rows.length) return notify('文件中有重复 ID，请分炉导入')
        const changes = rows.filter(r=>JSON.stringify(r)!==JSON.stringify(local.get(r.id)??archive.get(r.id)))
        const conflicts = changes.filter(r => local.has(r.id) || archive.has(r.id))
        if (conflicts.length && !confirm('将替换 '+conflicts.length+' 份同 ID 炉次的浏览器记录。确认已备份？')) return
        if (!changes.length) return notify('相同内容已在档案中')
        await persist(github.prepareImport(changes),'data')
      }
      if (artisan) $('#overlay').onclick = async () => {
        if (current.samples.some(s=>s.bt!=null||s.et!=null) && !confirm('当前炉次已有温度，确定要合并并更新同秒数据吗？')) return
        try { await persist([overlayArtisan(current,list[0])],'data') }
        catch (error) { notify(error.message) }
      }
    } catch (error) {
      if (generation === token) target.textContent = '导入失败 · '+error.message
    }
  }
  $('#file').onchange = e => {
    read(e.target.files[0])
    e.target.value = ''
  }
  zone.ondragover = e => { e.preventDefault(); zone.classList.add('drag') }
  zone.ondragleave = () => zone.classList.remove('drag')
  zone.ondrop = e => {
    e.preventDefault()
    zone.classList.remove('drag')
    if (e.dataTransfer.files.length !== 1) return notify('请每次拖入一个文件，单文件内可包含多炉')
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
  if (!btn || !current || writing) return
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
  } else if (select) change('cover',select)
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
  } else if (['new','edit','cupping'].includes(action)) openEditor(action)
  else if (action === 'copy') {
    try {
      await navigator.clipboard.writeText(toMarkdown(current))
      notify('已复制 Markdown')
    } catch { notify('剪贴板不可用，请从预览区复制或下载 .md') }
  } else if (action === 'md') download(current.id+'.md',toMarkdown(current))
  else if (action === 'json') download(current.id+'.roast-record.json',JSON.stringify(current,null,2))
  else if (action === 'backup') download('RoastLab-backup.json',JSON.stringify({records},null,2))
  else if (action === 'delete' && local.has(current.id)) {
    if (current.id === next.status.active) return notify('请等本炉同步结束后再删除')
    const message = archive.has(current.id)?'将丢弃本机修改，恢复静态档案。':'将从本机浏览器删除此炉和所有笔记。'
    const cloud = github.status.configured ? '同步时也会移除其他设备上的该炉本机副本。' : ''
    if (!confirm(message+cloud+'确定继续？')) return
    writing = true
    next.pause()
    const removed = current
    try {
      await deleteLocal(current.id)
      local.delete(current.id)
      github.recordDelete(current.id)
      github.scheduleSync()
      merge(current.id)
      render()
      notify('本机记录已移除')
    } catch (error) { notify('删除失败 · '+error.message) }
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
drawer.addEventListener('close', () => resumeSync?.())

async function init() {
  const [bundled, saved] = await Promise.allSettled([loadArchive(),loadLocal()])
  for (const r of bundled.value ?? []) archive.set(r.id,r)
  for (const r of saved.value ?? []) local.set(r.id,r)
  merge(preference('current'))
  github = connectGitHubSync({
    getLocal() {
      if (saved.reason) throw Error('本机档案未能完整读取，请重新打开页面')
      if (!next.status.active) return local
      const savedRows = new Map(local)
      savedRows.delete(next.status.active)
      return savedRows
    },
    applySync, onStatus:updateGitHubStatus, notify
  })
  next = connectNext({getRecords: () => records, receive, onStatus, notify})
  render()
  if (saved.reason || bundled.reason) notify('部分档案读取失败 · '+(saved.reason??bundled.reason).message)
}

init().catch(error=>{ main.textContent = '记录本加载失败 · '+error.message })
