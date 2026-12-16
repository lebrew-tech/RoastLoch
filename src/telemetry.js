import { beanColor, metrics } from '../shared/record.mjs'

const channels = ['agtron', 'stable_agtron', 'ror', 'crack', 'agtron_variation']
const temperatures = ['bt', 'et', 'bt_ror', 'power']
export const stepped = new Set(['ror', 'crack', 'bt_ror', 'power'])
const cache = new WeakMap()

// Artisan 和 NEXT 的时钟可交错。仅另一台仪器采样的行不构成本轨缺口。
function stream(rows, keys, other) {
  const points = rows.filter(s => keys.some(k => s[k] != null) || other.every(k => s[k] == null))
  const dts = points.slice(1).map((p, i) => p.second - points[i].second)
  const gaps = [...dts].sort((a,b) => a-b)
  const cadence = gaps[Math.floor((gaps.length - 1) / 2)] ?? 1
  const gap = (gaps.length < 2 ? Math.min(cadence, 1) : cadence) * 1.6
  // 区分孤立丢帧与持续降频（如固件掉速到 3–5 秒一帧）：仅与邻域步长一致且 ≤10s 时保持连通。
  const links = dts.map((dt, i) => {
    if (dt <= gap) return true
    if (dt > 10) return false
    const near = []
    for (let j = Math.max(0, i - 2); j <= Math.min(dts.length - 1, i + 2); j++) if (j !== i) near.push(dts[j])
    if (near.length < 2) return false
    near.sort((a, b) => a - b)
    const mid = near.length >> 1
    const local = near.length % 2 ? near[mid] : (near[mid - 1] + near[mid]) / 2
    return dt <= local * 1.8
  })
  return { points, keys, gap, links }
}

export function series(record) {
  if (!cache.has(record)) {
    const { duration } = metrics(record)
    const samples = record.samples.at(-1)?.second > duration
      ? record.samples.filter(s => s.second <= duration) : record.samples
    const paired = samples.filter(s => s.agtron > 0 && s.stable_agtron > 0)
    const comparable = paired.filter(s => s.stable_agtron >= s.agtron / 4 && s.stable_agtron <= s.agtron * 4)
    const stable = paired.length > 0 && comparable.length / paired.length >= 0.5
      && comparable.some(s => s.stable_agtron !== s.agtron)
    cache.set(record, {
      next: stream(samples, channels, temperatures), temp: stream(samples, temperatures, channels),
      samples, stable, duration: duration ?? 0,
    })
  }
  return cache.get(record)
}

export function sampleAt(record, second) {
  const { next, temp } = series(record)
  const value = { second }
  for (const { points, keys, links } of [next, temp]) {
    let lo = 0, hi = points.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (points[mid].second <= second) lo = mid + 1
      else hi = mid
    }
    const a = points[lo - 1], b = points[lo]
    for (const key of keys) {
      value[key] = null
      if (a?.[key] == null) continue
      if (a.second === second) value[key] = a[key]
      else if (b?.[key] != null && links[lo - 1]) {
        value[key] = stepped.has(key) ? a[key]
          : a[key] + (b[key] - a[key]) * (second - a.second) / (b.second - a.second)
      }
    }
  }
  if (second === record.events.drop) value.agtron ??= record.roast.dropAgtron
  return value
}

export function timeDomain(records, alignFC) {
  const align = alignFC && records.every(r => r.events.fc != null)
  const offsets = records.map(r => align ? r.events.fc : 0)
  const start = -Math.max(...offsets) || 0
  const end = Math.max(...records.map((r, i) => series(r).duration - offsets[i]))
  return { start, end: Math.max(start + 1, end), offsets }
}

export function zoomDomain({ start, end }, t) {
  return { start: Math.max(start, t - 30), end: Math.min(end, t + 30) }
}

// 以实测采样点为色标，在断线处使用同位置的透明色标，避免渐变跨过空洞。
export function ribbon(record, start = 0, end = series(record).duration) {
  const { next, duration } = series(record)
  if (end <= start) return 'none'
  const stops = []
  let last = null
  function stop(t, color) {
    stops.push(color + ' ' + (100 * (t - start) / (end - start)).toFixed(4) + '%')
  }
  for (let i = 0; i < next.points.length; i++) {
    const { second, agtron } = next.points[i]
    if (second > duration) break
    if (agtron == null) {
      if (last != null) stop(last, 'transparent')
      last = null
      continue
    }
    if (last == null || !next.links[i - 1]) {
      if (last != null) stop(last, 'transparent')
      stop(second, 'transparent')
    }
    stop(second, beanColor(agtron))
    last = second
  }
  if (!stops.length) return 'none'
  if (last != null) stop(last, 'transparent')
  return 'linear-gradient(90deg in oklab,' + stops.join(',') + ')'
}

export function scaleFor(rows, keys, count) {
  let min = Infinity, max = -Infinity
  for (const s of rows) for (const k of keys) {
    if (s[k] == null) continue
    min = Math.min(min, s[k])
    max = Math.max(max, s[k])
  }
  if (min === Infinity) return null
  if (keys[0] === 'power') return { min: 0, max: 100, ticks: [0, 25, 50, 75, 100] }
  if (keys[0] === 'ror' || keys[0] === 'bt_ror' || keys[0] === 'crack') {
    min = Math.min(0, min)
    max = Math.max(0, max)
  }
  if (min === max) {
    if (keys[0] !== 'crack') min--
    max++
  }
  const raw = (max - min) / count
  const unit = 10 ** Math.floor(Math.log10(raw))
  const step = ([1, 2, 2.5, 5].find(n => n * unit >= raw) ?? 10) * unit
  if (!(step > 0 && Number.isFinite(step))) return null
  const low = Math.floor(min / step), high = Math.ceil(max / step)
  const ticks = Array.from({ length: high - low + 1 }, (_, i) => +((low + i) * step).toPrecision(8))
  return { min: ticks[0], max: ticks.at(-1), ticks }
}

// 多轨并排回放时，先给每轨留出读数空间，再按权重分配剩余高度。
export function trackBands({ artisan, temp, btRor, power, variation }, top, bottom) {
  const tracks = artisan ? [btRor || power ? ['bt', 52, 4] : ['bt', 100, 5]]
    : [['agtron', 62, 5], ['ror', 22, 3], ['crack', 16, 2]]
  if (temp && !artisan) tracks.push(['bt', 28, 2])
  if (btRor && (artisan || temp)) tracks.push(['bt_ror', 26, 3])
  if (power) tracks.push(['power', 22, 2])
  if (variation && !artisan) tracks.push(['agtron_variation', 20, 2])
  const gap = Math.min(4, (bottom - top) / (4 * tracks.length))
  const usable = bottom - top - gap * (tracks.length - 1)
  const base = Math.min(12, usable / tracks.length)
  const unit = (usable - base * tracks.length) / tracks.reduce((sum, [, weight]) => sum + weight, 0)
  let start = top
  return tracks.map(([key, weight, divisions]) => {
    const height = base + weight * unit
    const band = { key, divisions, start, end: start + height, pad: Math.min(12, height * .15) }
    start = band.end + gap
    return band
  })
}

export function timeTicks({ start, end }, width) {
  const span = end - start
  const step = [1, 2, 5, 10, 15, 30, 60, 120, 180, 240, 300, 600, 900, 1800, 3600]
    .find(n => n * width >= span * 62) || Math.ceil(span / 3600) * 3600
  const first = Math.ceil(start / step)
  return Array.from({ length: Math.max(0, Math.floor(end / step) - first + 1) }, (_, i) => (first + i) * step)
}

// 节点时间不动，只让顶栏的文字避让相邻标签。
export function placeLabels(positions, width, size) {
  const labels = []
  const gap = Math.min(size, width / positions.length)
  positions.forEach((x, i) => {
    const min = i ? labels[i - 1] + gap : gap / 2
    const max = width - (positions.length - i - .5) * gap
    labels.push(Math.min(max, Math.max(min, x)))
  })
  return labels
}
