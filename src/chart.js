import { gsap } from 'gsap'
import { markerLabels } from '../shared/i18n.mjs'
import { clock } from './almanac.js'
import { getLang, tr } from './lang.js'
import { placeLabels, ribbon, sampleAt, scaleFor, series, stepped, timeDomain, timeTicks, trackBands, zoomDomain } from './telemetry.js'

export { ribbon, sampleAt }

const copper = '#B85A26', teal = '#2A6F68', muted = '#5E6762'
const gridLine = 'rgba(21,25,23,.055)', divider = 'rgba(21,25,23,.12)'
const clamp = (n, min, max) => Math.max(min, Math.min(n, max))
const fixed = (n, digits = 1) => n == null ? '—' : n.toFixed(digits).replace('-', '−')

function surface(canvas) {
  const { clientWidth: width, clientHeight: height } = canvas
  const scale = globalThis.devicePixelRatio || 1
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const ctx = canvas.getContext('2d')
  ctx.scale(scale, scale)
  return { ctx, width, height }
}

function trace(ctx, stream, key, x, y, color, weight, dash = []) {
  ctx.save()
  ctx.strokeStyle = color
  ctx.lineWidth = weight
  ctx.lineJoin = ctx.lineCap = 'round'
  ctx.setLineDash(dash)
  if (key === 'power') ctx.fillStyle = 'rgba(123,78,163,0.08)'
  ctx.beginPath()
  let prev
  for (let i = 0; i < stream.points.length; i++) {
    const p = stream.points[i]
    if (p[key] == null) {
      prev = null
      continue
    }
    const px = x(p.second), py = y(p[key])
    if (!prev || !stream.links[i - 1]) {
      ctx.moveTo(px, py)
      ctx.lineTo(px, py)
    } else {
      if (stepped.has(key)) ctx.lineTo(px, y(prev[key]))
      if (key === 'power') {
        const left = x(prev.second), level = y(prev.power)
        ctx.fillRect(left, level, px - left, y(0) - level)
      }
      ctx.lineTo(px, py)
    }
    prev = p
  }
  ctx.stroke()
  ctx.restore()
}

export function drawMini(canvas, record) {
  const { ctx, width, height } = surface(canvas)
  const data = series(record)
  const agtron = scaleFor(data.samples, ['agtron'], 5)
  const scale = agtron ?? scaleFor(data.samples, ['bt'], 5)
  if (!scale) return
  trace(ctx, agtron ? data.next : data.temp, agtron ? 'agtron' : 'bt', t => t * width / (data.duration || 1),
    v => 2 + (height - 4) * (scale.max - v) / (scale.max - scale.min), copper, 1.35)
}

export function drawTracks(ctx, rows, data, layout, fields) {
  const { left, right, top, bottom, x, domain, offsets } = layout
  const dual = data.length > 1
  ctx.font = '500 11px "IBM Plex Mono", monospace'
  ctx.textBaseline = 'middle'
  const grid = (x1, y1, x2, y2, color) => {
    ctx.strokeStyle = color
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
    ctx.stroke()
  }
  const ticks = timeTicks(domain, right - left)
  for (const time of ticks) {
    const px = x(time)
    grid(px, top, px, bottom, gridLine)
    grid(px, bottom, px, bottom + 5, '#8D9691')
    ctx.fillStyle = muted
    ctx.textAlign = 'center'
    ctx.fillText((time < 0 ? '−' : '') + clock(time), px, bottom + 14, 44)
  }
  if (ticks.length > 1) {
    const step = (ticks[1] - ticks[0]) / 4
    for (let i = -3; i < ticks.length * 4; i++) {
      const px = x(ticks[0] + i * step)
      if (i % 4 && px >= left && px <= right) grid(px, bottom, px, bottom + 3, divider)
    }
  }
  const tracks = trackBands(fields, top, bottom)
  let lastLabelY = -Infinity
  const maps = {}
  for (let bandIndex = 0; bandIndex < tracks.length; bandIndex++) {
    const { key, divisions, start, end, pad } = tracks[bandIndex]
    const bandHeight = end - start
    const isAg = key === 'agtron', isBT = key === 'bt'
    const keys = isBT ? ['bt', 'et'] : isAg && fields.stable ? ['agtron', 'stable_agtron'] : [key]
    const scale = scaleFor(rows, keys, divisions)
    const y = v => end - pad - (v - scale.min) / (scale.max - scale.min) * (bandHeight - 2 * pad)
    if (bandIndex > 0) {
      const line = (tracks[bandIndex - 1].end + start) / 2
      grid(left, line, right, line, divider)
    }
    if (bandIndex === tracks.length - 1) grid(left, bottom, right, bottom, divider)
    ctx.fillStyle = muted
    if (left > 50 && bandHeight >= 20) {
      ctx.save()
      ctx.translate(13, (start + end) / 2)
      ctx.rotate(-Math.PI/2)
      ctx.font = '500 10px "IBM Plex Mono", monospace'
      ctx.textAlign = 'center'
      ctx.fillText(fields.labels[key], 0, 0, bandHeight - 2)
      ctx.restore()
    }
    if (!scale) {
      ctx.textAlign = 'center'
      ctx.fillText(tr('无{channel}数据', { channel: fields.labels[key] }), (left+right)/2, (start+end)/2)
      continue
    }
    maps[key] = y
    ctx.textAlign = 'right'
    const orderedTicks = [...scale.ticks].sort((a, b) => b - a)
    for (const tick of orderedTicks) {
      const py = y(tick)
      if (py - lastLabelY >= 12 && (tick === scale.min || tick === scale.max || end - pad - py >= 12)) {
        ctx.fillText(String(tick), left - 10, py, left > 50 ? left - 32 : left - 12)
        lastLabelY = py
      }
      grid(left, py, right, py, gridLine)
    }
    ctx.save()
    ctx.beginPath()
    ctx.rect(left - 1, start, right - left + 2, end - start)
    ctx.clip()
    data.forEach((s, i) => {
      const px = second => x(second - offsets[i])
      const ink = i ? teal : copper
      if (isAg) {
        if (fields.stable) trace(ctx, s.next, 'stable_agtron', px, y, muted, 1.5, [5, 5])
        trace(ctx, s.next, key, px, y, ink, 2.3)
      } else if (key === 'crack') {
        for (const p of s.next.points) {
          if (p.crack == null || p.second < offsets[i] + domain.start || p.second > offsets[i] + domain.end) continue
          const peak = p.crack >= scale.max * .65
          ctx.fillStyle = dual || peak ? ink : '#8C9791'
          ctx.globalAlpha = peak ? .85 : .55
          const bar = Math.max(.7, y(0) - y(p.crack))
          ctx.fillRect(px(p.second) - 1, y(0) - bar, 2, bar)
        }
        ctx.globalAlpha = 1
      } else if (isBT) {
        trace(ctx, s.temp, 'bt', px, y, dual ? ink : '#2D3632', 1.5)
        trace(ctx, s.temp, 'et', px, y, dual ? ink : '#6D7772', 1.5, [4, 4])
      } else if (key === 'bt_ror' || key === 'power') {
        trace(ctx, s.temp, key, px, y, dual ? ink : key === 'power' ? '#7B4EA3' : teal, 1.5)
      } else {
        trace(ctx, s.next, key, px, y, dual ? ink : key === 'ror' ? teal : '#6E7D76', 1.5)
      }
    })
    ctx.restore()
  }
  return maps
}

const curve = '<path d="M0 10Q4 2 9 7T16 9"/>'
const steps = '<path d="M0 12h5V8h6V4h5"/>'
const icons = {
  time: '<circle cx="8" cy="8" r="6"/><path d="M8 4v4l3 2"/>',
  agtron: curve, bt: curve, et: '<path stroke-dasharray="3 2" d="M0 10Q4 2 9 7T16 9"/>',
  ror: steps, bt_ror: steps, power: steps,
  crack: '<path d="M2 12V8m4 4V3m4 9V5m4 7V9"/>',
}

function readout(records, { density, readings, labels }) {
  const titles = { ...labels, time: tr('时间'), bt: 'BT °C', et: 'ET °C', bt_ror: tr('BT ROR'),
    crack: labels.crack + (density ? ' /s' : '') }
  const units = { density: tr('次/s'), level: tr('音量档位'), '': tr('音频值') }
  const mixed = records.some(r => r.roast.audioUnit !== records[0].roast.audioUnit)
  return ['time', ...readings].map(key => `<div class="meter-read" data-key="${key}">
    <div class="meter-title"><svg viewBox="0 0 16 16" aria-hidden="true">${icons[key]}</svg>${titles[key]}</div>
    ${records.map((r, j) => `<div class="meter-value">${key === 'time' && records.length > 1 ? '<small>' + 'AB'[j] + '</small>' : ''}<span></span>${key === 'crack' && mixed ? '<small>' + units[r.roast.audioUnit] + '</small>' : ''}</div>`).join('')}
  </div>`).join('')
}

export function mountChart(host, record, { second = 0, onSeek, compare, alignFC, state } = {}) {
  const markers = markerLabels(getLang(), true)
  const records = compare ? [record, compare] : [record]
  const data = records.map(series)
  let rows = data.flatMap(s => s.samples)
  const full = timeDomain(records, alignFC)
  const { offsets } = full
  const hasTemp = rows.some(p => p.bt != null || p.et != null)
  const btRor = rows.some(p => p.bt_ror != null)
  const hasPower = rows.some(p => p.power != null)
  const hasVariation = rows.some(p => p.agtron_variation != null)
  const hasNext = rows.some(s => s.agtron != null || s.ror != null || s.crack != null)
  const hasRoaster = hasTemp || btRor || hasPower
  const hasBoth = hasNext && hasRoaster
  let mode = hasBoth && ['all', 'next', 'roaster'].includes(state?.mode) ? state.mode
    : hasBoth ? 'all' : hasRoaster && !hasNext ? 'roaster' : 'next'
  let prefTemp = state?.temp ?? (hasTemp || btRor), prefPower = state?.power ?? true, prefVariation = state?.variation ?? false
  const density = records.every(r => r.roast.audioUnit === 'density')
  const tempTip = btRor ? tr('实线 BT，虚线 ET · 豆温 ROR') : tr('实线 BT，虚线 ET')
  const roasterReadings = ['bt', 'et', ...(btRor ? ['bt_ror'] : []), ...(hasPower ? ['power'] : [])]
  let roasterTip = tempTip
  if (hasPower) {
    if (btRor) roasterTip = tr('实线 BT，虚线 ET · 豆温 ROR · 火力 %')
    else roasterTip = compare ? tempTip + ' · ' + tr('火力 %') : tr('实线 BT，虚线 ET · 紫线火力 %')
  }
  const fields = {
    artisan: mode === 'roaster', density, readings: mode === 'roaster' ? roasterReadings : ['agtron', 'ror', 'crack'],
    btRor, power: hasPower && (mode === 'roaster' || (mode === 'all' && prefPower)),
    temp: mode === 'roaster' ? (hasTemp || btRor) : mode === 'all' ? prefTemp : false,
    variation: mode !== 'roaster' && prefVariation, stable: !compare && data[0].stable,
    labels: { agtron: 'AGTRON', ror: 'ROR', crack: density ? tr('爆裂声') : tr('音频'), bt: '°C',
      bt_ror: tr('豆温 ROR'), power: tr('火力 %'), agtron_variation: 'Δ AG' },
  }
  const tipFor = m => m === 'roaster' ? roasterTip : tr('豆色模拟')
  let time = state?.time ?? second - offsets[0], domain = state?.zoom ?? full, layout
  const meter = document.createElement('section')
  meter.className = 'roast-meter' + (compare ? ' meter-dual' : '')
  meter.dataset.mode = mode
  meter.setAttribute('aria-label', compare ? tr('双炉叠加仪表') : tr('烘焙回放仪表'))
  meter.innerHTML = `${hasBoth ? `<div class="meter-modebar"><span class="meter-mode-label">${tr('曲线视图')}</span>
      <div class="meter-modes" role="group" aria-label="${tr('曲线视图')}">
        <button type="button" data-mode="all" aria-pressed="${mode === 'all'}">${tr('全部')}</button>
        <button type="button" data-mode="next" aria-pressed="${mode === 'next'}">${tr('仅 NEXT')}</button>
        <button type="button" data-mode="roaster" aria-pressed="${mode === 'roaster'}">${tr('仅烘豆机')}</button>
      </div></div>` : ''}
    <div class="meter-reads">${readout(records, fields)}</div>
    <div class="plot">
      <canvas role="slider" tabindex="0" aria-label="${tr('烘焙时间轴，方向键逐秒移动')}"></canvas>
      <div class="meter-bands">${records.map((_,i) => `<div>${compare ? '<b>' + 'AB'[i] + '</b>' : ''}</div>`).join('')}</div>
      <svg class="meter-marks" aria-hidden="true"></svg>
      <div class="meter-events"></div>
      <svg class="meter-cursor" aria-hidden="true"><path/><g/>${records.map(() => '<circle r="4"/>').join('')}</svg>
    </div>
    <div class="meter-controls">
      <span class="meter-tip"><span class="meter-tip-main">${tipFor(mode)}</span><span>　·　${tr('拖动定位，双击节点放大')}</span></span>
      <span class="meter-stable" ${fields.stable && mode !== 'roaster' ? '' : 'hidden'}>${tr('稳定色值')}</span>
      ${hasRoaster ? `<button type="button" data-track="temp" title="${tempTip}" ${mode === 'all' && (hasTemp || btRor) ? '' : 'hidden'}>BT / ET${btRor ? ' · ' + tr('BT ROR') : ''} <span></span></button>` : ''}
      ${hasPower ? `<button type="button" data-track="power" ${mode === 'all' ? '' : 'hidden'}>${tr('火力')} <span></span></button>` : ''}
      <button type="button" data-track="variation" ${hasVariation && mode !== 'roaster' ? '' : 'hidden'}>${tr('色值波动')} <span></span></button>
      <button type="button" class="meter-reset" hidden>${tr('复位缩放')}</button>
    </div>`
  const controls = host.querySelector('.controls')
  if (controls) meter.querySelector('.meter-controls').prepend(controls)
  host.replaceChildren(meter)
  const plot = meter.querySelector('.plot')
  const canvas = plot.querySelector('canvas')
  const cursor = plot.querySelector('.meter-cursor')
  const dots = cursor.querySelectorAll('circle')
  const reads = meter.querySelector('.meter-reads')
  let values = reads.querySelectorAll('.meter-value span')
  const buttons = meter.querySelectorAll('button[data-track]')
  const modeButtons = meter.querySelectorAll('button[data-mode]')
  const tipMain = meter.querySelector('.meter-tip-main')
  const stableBadge = meter.querySelector('.meter-stable')
  const marks = plot.querySelector('.meter-marks')
  const labels = plot.querySelector('.meter-events')
  const reset = meter.querySelector('.meter-reset')
  const bands = plot.querySelector('.meter-bands')
  const ripple = host.closest('.log-sheet')?.querySelector('.ripple')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  bands.hidden = fields.artisan

  function stopPulse() {
    for (const ring of [ripple, ...marks.querySelectorAll('.meter-ring')]) {
      if (!ring) continue
      gsap.killTweensOf(ring)
      ring.style.opacity = 0
    }
  }
  reduced.addEventListener('change', stopPulse)

  function showTime() {
    if (!layout) return
    const { x, maps } = layout
    cursor.style.transform = 'translateX(' + x(time) + 'px)'
    const times = []
    records.forEach((r, i) => {
      const t = time + offsets[i]
      const valid = t >= 0 && t <= data[i].duration && (data[i].duration || r.samples.length)
      const p = sampleAt(r, valid ? t : -1)
      const digits = [valid ? clock(t) : '—']
      for (const key of fields.readings) {
        const integer = (key === 'crack' || key === 'power') && Number.isInteger(p[key])
        digits.push(fixed(p[key], integer ? 0 : 1))
      }
      digits.forEach((v,j) => {
        const cell = values[j * records.length + i]
        if (cell && cell.textContent !== v) cell.textContent = v
      })
      times.push(digits[0])
      const value = fields.artisan ? p.bt ?? p.et : p.agtron
      const axis = fields.artisan ? maps.bt : maps.agtron
      dots[i].style.display = value == null || !axis ? 'none' : ''
      if (value != null && axis) dots[i].setAttribute('cy', axis(value))
      for (const btn of buttons) {
        const key = btn.dataset.track
        if (!fields[key]) continue
        const reading = key === 'temp' ? fixed(p.bt) + ' / ' + fixed(p.et) + ' °C' + (btRor ? ' · ' + fixed(p.bt_ror) + ' °C/min' : '')
          : key === 'power' ? fixed(p.power) + '%' : fixed(p.agtron_variation, 3)
        const span = btn.firstElementChild
        if (i === 0) span.textContent = reading
        else span.textContent += ' · ' + reading
      }
    })
    canvas.setAttribute('aria-valuenow', time.toFixed(1))
    canvas.setAttribute('aria-valuetext', times.join(' / '))
  }

  function drawNodes(nodes) {
    const { top, bottom, left, right, maps, stacked } = layout
    const labelWidth = compare ? 104 : 92
    const detailed = right - left >= nodes.length * labelWidth
    const size = detailed ? labelWidth : 44
    const positions = placeLabels(nodes.map(n => n.x - left), right - left, stacked ? size / 2 : size)
    let svg = '', html = ''
    nodes.forEach((n, j) => {
      const p = sampleAt(records[n.i], n.t)
      const temp = p.bt ?? p.et
      const useTemp = maps.bt && temp != null && (n.key === 'tp' || p.agtron == null || fields.artisan)
      const y = useTemp ? maps.bt(temp) : p.agtron != null && maps.agtron ? maps.agtron(p.agtron) : top
      const lx = left + positions[j]
      const color = compare ? (n.i ? teal : copper) : n.key === 'fc' ? copper : muted
      const name = (compare ? 'AB'[n.i] + ' ' : '') + n.label
      const title = name + ' ' + clock(n.t)
      const text = compare && !detailed ? `<small>${'AB'[n.i]}</small>${n.label}` : name
      const anchor = clamp(n.x, lx - size * .36, lx + size * .36)
      svg += `<path d="M${anchor} ${top-8} L${n.x} ${top} V${bottom}" stroke="rgba(21,25,23,.22)" stroke-dasharray="3 5" fill="none"/>
        <circle cx="${n.x}" cy="${y}" r="4" fill="#fff" stroke="${compare ? color : copper}" stroke-width="1.6"/>
        <circle cx="${n.x}" cy="${y}" r="12" data-time="${n.position}" fill="transparent"/>`
      if (n.key === 'fc' && !n.i) svg += `<g transform="translate(${n.x},${y})" fill="none" stroke="${copper}">
        <circle class="meter-ring" opacity="0"/><circle class="meter-ring" opacity="0"/></g>`
      html += `<button type="button" style="left:${lx}px;top:${stacked && j % 2 ? 26 : 0}px;color:${color}" data-time="${n.position}" aria-label="${title}" title="${tr('{event}，双击放大', { event: title })}">${text}${detailed ? '<span>' + clock(n.t) + '</span>' : ''}</button>`
    })
    stopPulse()
    marks.innerHTML = svg
    labels.innerHTML = html
  }

  function draw() {
    const { ctx, width, height } = surface(canvas)
    if (!width || !height) return
    const left = width < 490 ? 41 : 55, right = width - (width < 490 ? 22 : 30)
    const x = t => left + (t - domain.start) * (right - left) / (domain.end - domain.start)
    const nodes = records.flatMap((r, i) => Object.entries(markers).flatMap(([key, label]) => {
      const t = r.events[key], position = t - offsets[i]
      if (t == null || position < domain.start || position > domain.end) return []
      return [{ key, label, t, i, position, x: x(position) }]
    })).sort((a, b) => a.position - b.position)
    const stacked = right - left < nodes.length * 44
    const top = stacked ? 60 : 34, bottom = height - (fields.artisan ? 25 : compare ? 54 : 39)
    layout = { left, right, top, bottom, x, domain, offsets, stacked }
    layout.maps = drawTracks(ctx, rows, data, layout, fields)
    bands.style.left = left + 'px'
    bands.style.width = right - left + 'px'
    records.forEach((r, i) => {
      bands.children[i].style.backgroundImage = fields.artisan ? 'none'
        : ribbon(r, domain.start + offsets[i], domain.end + offsets[i])
    })
    canvas.setAttribute('aria-valuemin', domain.start)
    canvas.setAttribute('aria-valuemax', domain.end)
    cursor.querySelector('path').setAttribute('d', `M0 ${top-1}V${bottom} M-4 ${top-2}h8l-4 5z`)
    cursor.querySelector('g').innerHTML = fields.artisan ? ''
      : `<rect x="-2" y="${bottom+24}" width="4" height="${height-bottom-25}" rx="1"/>`
    for (const btn of buttons) {
      btn.setAttribute('aria-pressed', fields[btn.dataset.track])
      if (!fields[btn.dataset.track]) btn.firstElementChild.textContent = ''
    }
    reset.hidden = domain === full
    drawNodes(nodes)
    showTime()
  }

  function update(t) {
    time = clamp(t - offsets[0], full.start, full.end)
    if (time < domain.start || time > domain.end) resetZoom()
    else showTime()
  }

  // 保留同一个画布、事件监听与缩放状态，仅替换单炉的曲线数据。
  function refresh(next) {
    records[0] = next
    data[0] = series(next)
    rows = data[0].samples
    full.end = Math.max(1, data[0].duration)
    fields.stable = data[0].stable
    meter.querySelector('.meter-stable').hidden = !fields.stable
    const variation = rows.some(p => p.agtron_variation != null)
    meter.querySelector('[data-track="variation"]').hidden = !variation
    if (!variation) fields.variation = false
    draw()
  }

  function resetZoom() {
    if (domain === full) return
    domain = full
    draw()
  }

  function seek(t) {
    const second = clamp(t, domain.start, domain.end) + offsets[0]
    if (compare || !onSeek) update(second)
    else onSeek(second)
  }

  function drag(event) {
    const { left, right } = layout
    const x = event.clientX - plot.getBoundingClientRect().left
    seek(domain.start + (x - left) / (right - left) * (domain.end - domain.start))
  }
  plot.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0 || e.target.closest('[data-time]')) return
    plot.setPointerCapture(e.pointerId)
    drag(e)
  }
  plot.onpointermove = e => {
    if (plot.hasPointerCapture(e.pointerId) && !e.target.closest('[data-time]')) drag(e)
  }
  plot.onclick = e => {
    const target = e.target.closest('[data-time]')
    if (target) seek(+target.dataset.time)
  }
  plot.ondblclick = e => {
    const target = e.target.closest('[data-time]')
    if (!target) return
    domain = zoomDomain(full, +target.dataset.time)
    draw()
  }
  canvas.onkeydown = e => {
    const step = e.shiftKey ? 10 : 1
    const t = { ArrowLeft: time - step, ArrowRight: time + step, Home: domain.start, End: domain.end }[e.key]
    if (t == null) return
    e.preventDefault()
    e.stopPropagation()
    seek(t)
  }
  for (const btn of buttons) btn.onclick = () => {
    const key = btn.dataset.track
    fields[key] = !fields[key]
    if (mode === 'all') {
      if (key === 'temp') prefTemp = fields.temp
      else if (key === 'power') prefPower = fields.power
    }
    if (key === 'variation') prefVariation = fields.variation
    draw()
  }
  function applyMode(nextMode) {
    if (!hasBoth || mode === nextMode) return
    mode = nextMode
    meter.dataset.mode = mode
    fields.artisan = mode === 'roaster'
    fields.readings = fields.artisan ? roasterReadings : ['agtron', 'ror', 'crack']
    fields.temp = fields.artisan ? (hasTemp || btRor) : mode === 'all' ? prefTemp : false
    fields.power = hasPower && (fields.artisan || (mode === 'all' && prefPower))
    fields.variation = !fields.artisan && prefVariation
    bands.hidden = fields.artisan
    tipMain.textContent = tipFor(mode)
    if (stableBadge) stableBadge.hidden = !(fields.stable && !fields.artisan)
    for (const btn of buttons) {
      const key = btn.dataset.track
      btn.hidden = key === 'variation' ? !hasVariation || fields.artisan
        : mode !== 'all' || (key === 'temp' && !hasTemp && !btRor)
    }
    for (const btn of modeButtons) btn.setAttribute('aria-pressed', btn.dataset.mode === mode)
    reads.innerHTML = readout(records, fields)
    values = reads.querySelectorAll('.meter-value span')
    draw()
  }
  for (const btn of modeButtons) btn.onclick = () => applyMode(btn.dataset.mode)
  reset.onclick = resetZoom
  const observer = new ResizeObserver(draw)
  observer.observe(canvas)
  draw()

  function pulse() {
    if (reduced.matches || compare || records[0].events.fc == null) return
    if (ripple) gsap.fromTo(ripple, { scale: 1, opacity: .55 }, {
      scale: 1.32, duration: .95, opacity: 0, ease: 'expo.out', overwrite: true,
    })
    marks.querySelectorAll('.meter-ring').forEach((el, i) => gsap.fromTo(el, { attr: { r: 4 }, opacity: .55 }, {
      attr: { r: i ? 54 : 34 }, duration: i ? .88 : .62, delay: i ? .11 : 0,
      opacity: 0, ease: 'expo.out', overwrite: true, immediateRender: false,
    }))
  }
  function destroy() {
    observer.disconnect()
    reduced.removeEventListener('change', stopPulse)
    stopPulse()
  }
  function snapshot() {
    return { mode, time, zoom:domain === full ? null : domain, temp:prefTemp, power:prefPower, variation:prefVariation }
  }
  return { update, refresh, resetZoom, pulse, destroy, snapshot }
}
