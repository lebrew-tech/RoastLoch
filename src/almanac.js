import { metrics, time } from '../shared/record.mjs'
import { checkEvents as validateEvents } from '../shared/almanac.mjs'
import { markerLabels, t } from '../shared/i18n.mjs'
import { getLang } from './lang.js'

export { phases, searchRecords } from '../shared/almanac.mjs'

export function clock(t) {
  if (t == null) return '—'
  const n = Math.floor(Math.abs(t))
  return [Math.floor(n / 60), n % 60].map(v => String(v).padStart(2, '0')).join(':')
}

export function checkEvents(events, lang = getLang()) {
  validateEvents(events, lang)
}

export function compareRows(a, b, lang = getLang()) {
  const m = [a,b].map(metrics)
  const points = t(lang, '分')
  return [
    ...Object.entries(markerLabels(lang, a.events.tp != null || b.events.tp != null))
      .map(([key, label]) => [label, a.events[key], b.events[key], 's']),
    [t(lang, '下豆 Agtron'), m[0].dropAgtron, m[1].dropAgtron, ''],
    [t(lang, '发展率 DTR'), m[0].dtr, m[1].dtr, '%'],
    [t(lang, '失重率'), m[0].loss, m[1].loss, '%'],
    [t(lang, '杯测总分'), a.cupping.score, b.cupping.score, points]
  ].map(([label, x, y, unit]) => {
    const digits = unit === 's' ? 3 : unit === points ? 2 : 1
    const format = v => v == null ? '—' : unit === 's' ? time(v) : v.toFixed(digits) + unit
    const delta = x == null || y == null ? null : +(y-x).toFixed(digits)
    return [label, format(x), format(y), delta == null ? '—'
      : (delta > 0 ? '+' : '') + delta + (unit === '%' ? t(lang, ' 个百分点') : unit)]
  })
}

export function sourceLabel(record, local, archived, lang = getLang()) {
  if (local && (!archived || JSON.stringify(record) !== JSON.stringify(archived))) {
    return (record.demo ? 'DEMO · ' : '') + t(lang, '已保存到本机浏览器')
  }
  return record.demo ? t(lang, '演示样本 · DEMO') : t(lang, '静态档案')
}

export function advance(time, elapsed, speed, duration, fc, fired) {
  const second = Math.min(duration, time + elapsed * speed)
  return { second, pulse: !fired && fc != null && time < fc && second >= fc }
}

export function smooth(current, target, dt, tau) {
  if (!dt || current == null || target == null) return target
  return current + (target - current) * (1 - Math.exp(-dt / tau))
}
