import { t } from './i18n.mjs'

export function phases({ yellow, fc, drop }) {
  if (!(yellow > 0 && fc > yellow && drop > fc)) return []
  return [yellow, fc - yellow, drop - fc].map(t => t / drop * 100)
}

export function checkEvents(events, lang = 'zh') {
  const times = ['tp', 'yellow', 'fc', 'sc', 'drop'].map(key => events[key]).filter(t => t != null)
  if (times.some((time, i) => i && time <= times[i - 1])) {
    throw Error(events.tp == null ? t(lang, '请按黄点、一爆、二爆、下豆的先后顺序填写时间')
      : t(lang, '请按回温点、黄点、一爆、二爆、下豆的先后顺序填写时间'))
  }
}

export function searchRecords(records, query) {
  const words = query.toLowerCase().trim().split(/\s+/)
  return records.filter(r => {
    const line = [r.id, r.batchNo, ...Object.values(r.bean), r.roast.date, r.roast.level,
      r.roast.machine, ...r.cupping.flavors, r.cupping.notes].join(' ').toLowerCase()
    return words.every(w => line.includes(w))
  })
}
