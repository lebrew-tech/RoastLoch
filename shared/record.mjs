import { t, ratingLabel, roastLevel } from './i18n.mjs'

export const ratingKeys = ['香气', '酸质', '甜感', '醇厚度', '余韵', '平衡感']
const text = value => ['string', 'number'].includes(typeof value) ? String(value).trim() : ''

function number(value, min = -Infinity, max = Infinity) {
  const raw = text(value)
  if (!raw) return null
  const n = Number(raw)
  return Number.isFinite(n) && n >= min && n <= max ? n : null
}

const positive = value => number(value, 0) || null
// NEXT-HISTORY-2 把 32767 用作缺测占位，色值有效上限为 300。
const agtronValue = value => number(value, 0, 300) || null

export const hasRoasterData = s => s.bt != null || s.et != null || s.bt_ror != null || s.power != null
export const roasterSample = ({ second, bt, et, bt_ror, power }) => ({ second, bt, et, bt_ror, power })

function normalizeSamples(rows, source) {
  const byTime = new Map()
  for (const row of rows) {
    const second = number(row?.second, 0)
    if (second === null) continue
    const point = byTime.get(second) ?? { second }
    // NEXT 和温度计可在同一时刻各报一次，缺测的通道不能擦掉已有值。
    for (const key of ['agtron', 'stable_agtron', 'agtron_variation', 'ror', 'crack', 'bt', 'et']) {
      const value = (key === 'agtron' || key === 'stable_agtron') ? agtronValue(row[key])
        : key === 'crack' ? number(row[key], 0, source === 'NEXT History' ? 63 : Infinity)
          : number(row[key])
      point[key] = value ?? point[key] ?? null
    }
    const btRor = number(row.bt_ror), power = number(row.power, 0, 100)
    if (btRor != null) point.bt_ror = btRor
    if (power != null) point.power = power
    byTime.set(second, point)
  }
  return [...byTime.values()].sort((a, b) => a.second - b.second)
}

export function normalizeRecord(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('炉次应为 JSON 对象')
  if (input.schemaVersion != null && input.schemaVersion !== 'roast-record.v1') {
    throw Error('不支持此炉次版本，请使用 roast-record.v1')
  }
  const id = text(input.id) || 'rl-' + Array.from(crypto.getRandomValues(new Uint8Array(10)),
    byte => byte.toString(16).padStart(2, '0')).join('')
  if (!/^[a-z0-9_-]{1,120}$/i.test(id) || /^(index|roast_index|con|prn|aux|nul|com\d|lpt\d)$/i.test(id)) {
    throw Error('炉次 ID 不能使用保留名，只能含英文字母、数字、短横线和下划线')
  }
  const { bean = {}, roast = {}, events = {}, cupping = {}, brews = [], samples = [] } = input
  if (!Array.isArray(samples) || !Array.isArray(brews)) throw Error('样本和冲煮记录应为数组')
  if ([bean, roast, events, cupping, ...brews].some(v => !v || typeof v !== 'object' || Array.isArray(v))) {
    throw Error('豆种、参数、节点、杯测和单条冲煮记录应为对象')
  }
  const source = text(input.source) || '手动录入'
  const tp = positive(events.tp)
  const date = text(roast.date)
  if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date)) throw Error('烘焙日期应为有效的 YYYY-MM-DD 日期')
  const flavors = Array.isArray(cupping.flavors) ? cupping.flavors : text(cupping.flavors).split(/[,，、]/)
  // 仅桥接估算保留上次自动写入的值。下次同步时，已被手工改过的字段不再视为估算。
  const auto = input.nextInferred
  return {
    schemaVersion: 'roast-record.v1', id, batchNo: text(input.batchNo) || id,
    demo: input.demo === true, source,
    ...(source === 'NEXT Live' && auto && typeof auto === 'object' && !Array.isArray(auto) ? {
      nextInferred: {
        yellow: positive(auto.yellow), fc: positive(auto.fc), drop: positive(auto.drop),
        dropAgtron: agtronValue(auto.dropAgtron),
        level: ['浅烘', '浅中烘', '中烘', '中深烘'].includes(auto.level) ? auto.level : '',
        note: /^【自动推断补全】[^\r\n]+。$/.test(text(auto.note)) ? text(auto.note) : ''
      }
    } : {}),
    bean: {
      name: text(bean.name) || '未命名咖啡豆', english: text(bean.english),
      origin: text(bean.origin), estate: text(bean.estate), variety: text(bean.variety),
      process: text(bean.process), altitude: text(bean.altitude)
    },
    roast: {
      date, level: text(roast.level), greenWeight: positive(roast.greenWeight),
      roastedWeight: positive(roast.roastedWeight), machine: text(roast.machine),
      chargeTemp: number(roast.chargeTemp), dropAgtron: agtronValue(roast.dropAgtron),
      audioUnit: ['level', 'density'].includes(roast.audioUnit) ? roast.audioUnit : ''
    },
    samples: normalizeSamples(samples, source),
    events: {
      ...(tp != null ? { tp } : {}),
      yellow: positive(events.yellow), fc: positive(events.fc),
      sc: positive(events.sc), drop: positive(events.drop)
    },
    cupping: {
      score: number(cupping.score, 0, 100),
      flavors: flavors.map(text).filter(Boolean), notes: text(cupping.notes),
      ratings: Object.fromEntries(ratingKeys.map(k => [k, number(cupping.ratings?.[k], 0, 10)]))
    },
    brews: brews.map(b => ({
      day: number(b.day, 0), method: text(b.method), ratio: text(b.ratio),
      temp: number(b.temp), tds: number(b.tds, 0, 100), ey: number(b.ey, 0, 100),
      notes: text(b.notes)
    })).sort((a, b) => (a.day ?? Infinity) - (b.day ?? Infinity)),
    updatedAt: Number.isFinite(Date.parse(input.updatedAt)) ? new Date(input.updatedAt).toISOString() : new Date().toISOString()
  }
}

export function metrics({ samples, events: { fc, drop }, roast }) {
  const { greenWeight, roastedWeight } = roast
  return {
    duration: drop ?? samples.at(-1)?.second ?? null,
    dtr: fc > 0 && drop > fc ? (drop - fc) * 100 / drop : null,
    loss: greenWeight && roastedWeight ? (greenWeight - roastedWeight) * 100 / greenWeight : null,
    dropAgtron: roast.dropAgtron ?? samples.find(s => s.second === drop)?.agtron ?? null
  }
}

// 视觉模拟锚点 [Agtron, L, a, b]。相邻锚点在 OKLab 空间插值，最后才转 sRGB。
const colors = [
  [15, .205, .013, .013], [45, .34, .048, .049], [65, .465, .068, .078],
  [85, .60, .065, .098], [105, .725, .035, .112], [120, .82, .008, .108],
  [150, .90, -.002, .071]
]

function srgb(c) {
  const v = c <= .0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - .055
  return Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')
}

export function beanColor(agtron) {
  if (!Number.isFinite(agtron) || agtron <= 0) return '#39332d'
  const n = Math.max(15, Math.min(150, agtron))
  const i = colors.findIndex((row, j) => j && row[0] >= n)
  const low = colors[i - 1], high = colors[i]
  const t = (n - low[0]) / (high[0] - low[0])
  const [, L, a, b] = low.map((v, j) => v + (high[j] - v) * t)
  const l = (L + .3963377774 * a + .2158037573 * b) ** 3
  const m = (L - .1055613458 * a - .0638541728 * b) ** 3
  const s = (L - .0894841775 * a - 1.291485548 * b) ** 3
  return '#' + srgb(4.0767416621 * l - 3.3077115913 * m + .2309699292 * s)
    + srgb(-1.2684380046 * l + 2.6097574011 * m - .3413193965 * s)
    + srgb(-.0041960863 * l - .7034186147 * m + 1.707614701 * s)
}

// 每行一个 YAML 键，值用 JSON 流式写法，避免备注中的引号、冒号或换行改变结构。
export function frontmatter(fields) {
  const rows = Object.entries(fields).map(([key, value]) => key + ': ' + JSON.stringify(value)
    .replace(/[\u0085\u2028\u2029]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')))
  return ['---', ...rows, '---', ''].join('\n')
}

export function mdText(value) {
  if (value == null || value === '') return '—'
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replace(/[\\|[\]*_!`]/g, '\\$&').replace(/\r\n?|\n/g, '<br>')
}

const unit = (value, suffix) => value == null ? '—' : value + suffix
const percent = value => value == null ? '—' : value.toFixed(1) + '%'
export function time(s) {
  if (s == null) return '—'
  const ms = Math.round(s * 1000)
  const seconds = ms % 60000 / 1000
  return String(Math.floor(ms / 60000)).padStart(2, '0') + ':' + (seconds < 10 ? '0' : '') + seconds
}

export function toMarkdown(record, lang = 'zh') {
  const { samples, ...fields } = record
  const { batchNo, demo, bean, roast, events, cupping, brews } = fields
  const m = metrics(record)
  const meta = frontmatter({
    ...fields, sampleCount: samples.length, metrics: m, tags: demo ? ['RoastLoch', 'demo'] : ['RoastLoch']
  })
  const tp = events.tp == null ? '' : `| ${t(lang, '回温点')} / TP | ${time(events.tp)} |\n`
  const recipes = brews.map(b => '| ' + [b.day, b.method, b.ratio, b.temp, b.tds, b.ey, b.notes].map(mdText).join(' | ') + ' |')
  return `${meta}
# RoastLoch · ${mdText(bean.name)} · ${mdText(batchNo)}${demo ? ' · ' + t(lang, '演示样本 DEMO') : ''}

${mdText(bean.english)} · ${mdText(roast.date)} · ${mdText(roastLevel(lang, roast.level))}

## ${t(lang, '烘焙规格')}

| ${t(lang, '项目')} | ${t(lang, '记录')} |
| --- | --- |
| ${t(lang, '产地 / 庄园')} | ${mdText(bean.origin)} / ${mdText(bean.estate)} |
| ${t(lang, '品种 / 处理法')} | ${mdText(bean.variety)} / ${mdText(bean.process)} |
| ${t(lang, '海拔 (m)')} | ${mdText(bean.altitude)} |
| ${t(lang, '烘豆机 / 入豆温')} | ${mdText(roast.machine)} / ${unit(roast.chargeTemp, ' °C')} |
| ${t(lang, '生重 / 熟重 / 失重率')} | ${unit(roast.greenWeight, ' g')} / ${unit(roast.roastedWeight, ' g')} / ${percent(m.loss)} |
${tp}| ${t(lang, '黄点 / 一爆 / 二爆 / 下豆')} | ${[events.yellow, events.fc, events.sc, events.drop].map(time).join(' / ')} |
| ${t(lang, '下豆 Agtron / 发展率 DTR')} | ${mdText(m.dropAgtron)} / ${percent(m.dtr)} |
| ${t(lang, '数据来源 / 采样数')} | ${mdText(fields.source === '手动录入' ? t(lang, '手动录入') : fields.source)} / ${samples.length} |

## ${t(lang, '风味手记')}

${mdText(cupping.score)} / 100　${mdText(cupping.flavors.join(' · '))}

${ratingKeys.map(k => ratingLabel(lang, k) + ' ' + mdText(cupping.ratings[k])).join(' · ')}

${mdText(cupping.notes)}

## ${t(lang, '养豆与冲煮')}

${recipes.length ? [`| ${t(lang, '第几天')} | ${t(lang, '方式')} | ${t(lang, '粉水比')} | ${t(lang, '水温 (°C)')} | TDS (%) | EY (%) | ${t(lang, '评价')} |`,
    '| ---: | --- | --- | ---: | ---: | ---: | --- |', ...recipes].join('\n') : t(lang, '暂无冲煮记录')}
`
}
