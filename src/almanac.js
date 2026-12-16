import { metrics, time } from '../shared/record.mjs'

export function clock(t) {
  if (t == null) return '—'
  const n = Math.floor(Math.abs(t))
  return [Math.floor(n / 60), n % 60].map(v => String(v).padStart(2, '0')).join(':')
}

export function phases({ yellow, fc, drop }) {
  if (!(yellow > 0 && fc > yellow && drop > fc)) return []
  return [yellow, fc - yellow, drop - fc].map(t => t / drop * 100)
}

export function checkEvents(events) {
  const times = ['yellow', 'fc', 'sc', 'drop'].map(key => events[key]).filter(t => t != null)
  if (times.some((t, i) => i && t <= times[i - 1])) throw Error('请按黄点、一爆、二爆、下豆的先后顺序填写时间')
}

export function compareRows(a, b) {
  const m = [a,b].map(metrics)
  return [
    ['黄点', a.events.yellow, b.events.yellow, 's'],
    ['一爆', a.events.fc, b.events.fc, 's'],
    ['二爆', a.events.sc, b.events.sc, 's'],
    ['下豆', a.events.drop, b.events.drop, 's'],
    ['下豆 Agtron', m[0].dropAgtron, m[1].dropAgtron, ''],
    ['发展率 DTR', m[0].dtr, m[1].dtr, '%'],
    ['失重率', m[0].loss, m[1].loss, '%'],
    ['杯测总分', a.cupping.score, b.cupping.score, '分']
  ].map(([label, x, y, unit]) => {
    const digits = unit === 's' ? 3 : unit === '分' ? 2 : 1
    const format = v => v == null ? '—' : unit === 's' ? time(v) : v.toFixed(digits) + unit
    const delta = x == null || y == null ? null : +(y-x).toFixed(digits)
    return [label, format(x), format(y), delta == null ? '—'
      : (delta > 0 ? '+' : '') + delta + (unit === '%' ? ' 个百分点' : unit)]
  })
}

export function sourceLabel(record, local, archived) {
  if (local && (!archived || JSON.stringify(record) !== JSON.stringify(archived))) {
    return (record.demo ? 'DEMO · ' : '') + '已保存到本机浏览器'
  }
  return record.demo ? '演示样本 · DEMO' : '静态档案'
}

export function searchRecords(records, query) {
  const words = query.toLowerCase().trim().split(/\s+/)
  return records.filter(r => {
    const line = [r.batchNo, ...Object.values(r.bean), r.roast.date, r.roast.level,
      r.roast.machine, ...r.cupping.flavors, r.cupping.notes].join(' ').toLowerCase()
    return words.every(w => line.includes(w))
  })
}

export function advance(time, elapsed, speed, duration, fc, fired) {
  const second = Math.min(duration, time + elapsed * speed)
  return { second, pulse: !fired && fc != null && time < fc && second >= fc }
}

export function smooth(current, target, dt, tau) {
  if (!dt || current == null || target == null) return target
  return current + (target - current) * (1 - Math.exp(-dt / tau))
}
