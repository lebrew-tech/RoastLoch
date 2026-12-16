import { lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { parseRoasts, overlayArtisan } from '../shared/import.mjs'
import { extractPacketMilestones, inferMissing } from '../shared/infer.mjs'
import { frontmatter, mdText, metrics, normalizeRecord, time, toMarkdown } from '../shared/record.mjs'

const usage = `node tools/ingest_roast.mjs <数据文件> [--bean 豆名] [--meta 参数.json] [--roast 炉号或ID] [--artisan 温度.csv] [--packets packets.csv] [--infer] [--markdown-dir 目录] [--replace]
node tools/ingest_roast.mjs --refresh [--markdown-dir 目录]
多炉文件默认全部入库。--meta 可含 id、batchNo、bean、roast、events、cupping、brews。
--packets 从 NEXT packets CSV 提取官方里程碑；--infer 在缺失直接数据时按测距/色值/音频推断补全并写入备注。
卡片默认写入 markdown/。可用 --markdown-dir 或 ROASTLOCH_MARKDOWN_DIR 指定额外的镜像目录。
同 ID 默认拒绝写入。仅在确认更新同一炉次时使用 --replace。
--refresh 以 public/data/roasts 下的炉次 JSON 重建索引和 Markdown 卡片。`
const read = path => readFileSync(path, 'utf8').replace(/^\uFEFF/, '')

function prepare(input, opts) {
  const rawText = read(input)
  let records = parseRoasts(rawText, input)
  if (opts.roast) records = records.filter(r => r.id === opts.roast || r.batchNo === opts.roast)
  if (!records.length) throw Error('未找到指定炉次')
  if (records.length > 1 && (opts.roast || opts.artisan || opts.packets)) throw Error('请用 --roast 指定唯一炉次')
  if (opts.artisan) {
    const files = parseRoasts(read(opts.artisan), opts.artisan)
    if (files.length !== 1 || files[0].source !== 'Artisan') throw Error('叠加文件应为单炉 Artisan CSV')
    records = [overlayArtisan(records[0], files[0])]
  }
  const packetMilestones = opts.packets ? extractPacketMilestones(read(opts.packets)) : null
  if (!opts.meta && !opts.bean && !opts.infer && !packetMilestones) return records
  const meta = opts.meta ? JSON.parse(read(opts.meta)) : {}
  if (!meta || typeof meta !== 'object' || Array.isArray(meta) ||
    ['bean', 'roast', 'events', 'cupping'].some(k => k in meta && (!meta[k] || typeof meta[k] !== 'object' || Array.isArray(meta[k]))) ||
    Object.keys(meta).some(k => !['id', 'batchNo', 'bean', 'roast', 'events', 'cupping', 'brews'].includes(k))) {
    throw Error('元数据字段无效，请用 --help 查看可选字段')
  }
  return records.map(r => {
    const merged = normalizeRecord({
      ...r, ...meta, batchNo: meta.batchNo ?? (r.batchNo === r.id ? meta.id ?? r.id : r.batchNo),
      updatedAt: new Date().toISOString(),
      bean: { ...r.bean, ...meta.bean, name: opts.bean ?? meta.bean?.name ?? r.bean.name },
      roast: { ...r.roast, ...meta.roast }, events: { ...r.events, ...meta.events },
      cupping: { ...r.cupping, ...meta.cupping, ratings: { ...r.cupping.ratings, ...meta.cupping?.ratings } }
    })
    if (!opts.infer && !packetMilestones) return merged
    const inferred = opts.infer
      ? inferMissing(merged, { liveText: rawText, packetMilestones, explicit: meta })
      : inferMissing(merged, { packetMilestones, explicit: { ...meta, events: { yellow: 1, fc: 1, sc: 1, drop: 1, ...meta.events }, roast: { level: 1, ...meta.roast } } })
    return normalizeRecord(inferred)
  })
}

function write(path, content, replace = true) {
  if (!replace) return writeFileSync(path, content, { flag: 'wx' })
  const temp = path + '.' + crypto.randomUUID() + '.tmp'
  writeFileSync(temp, content, { flag: 'wx' })
  try {
    renameSync(temp, path)
  } catch (err) {
    unlinkSync(temp)
    throw err
  }
}

function formatWeightCell(roast, loss) {
  const { greenWeight, roastedWeight } = roast
  if (greenWeight != null && roastedWeight != null) {
    return `${greenWeight}g / ${roastedWeight}g (${loss == null ? '—' : loss.toFixed(1) + '%'})`
  }
  if (greenWeight != null || roastedWeight != null) {
    return `${greenWeight ?? '—'}g / ${roastedWeight ?? '—'}g`
  }
  return '—'
}

function indexMarkdown(records) {
  const updatedAt = records.map(r => r.updatedAt).filter(Boolean).sort().at(-1) || ''
  const meta = frontmatter({
    title: 'RoastLoch 烘焙年鉴', tags: ['RoastLoch'], recordCount: records.length,
    demoCount: records.filter(r => r.demo).length, updatedAt,
    ids: records.map(r => r.id), files: records.map(r => r.id + '.md')
  })
  const rows = records.map(r => {
    const m = metrics(r)
    const events = [r.events.yellow, r.events.fc, r.events.drop].map(time).join(' / ')
    const agtronDtr = `${mdText(m.dropAgtron)} / ${m.dtr == null ? '—' : m.dtr.toFixed(1) + '%'}`
    return `| ${r.roast.date || '—'} | ${mdText(r.batchNo)} | [${mdText(r.bean.name)}](./${r.id}.md) | ${mdText(r.roast.machine)} | ${formatWeightCell(r.roast, m.loss)} | ${events} | ${agtronDtr} | ${mdText(r.roast.level)} | ${r.demo ? '演示样本 DEMO' : mdText(r.source)} |`
  })
  return [
    meta,
    '# RoastLoch · 烘焙年鉴',
    '',
    '> RoastLoch 根据炉次 JSON 生成本页和各炉次卡片。`index.md` 与 `ROAST_INDEX.md` 内容相同，文件列表见页首的 `files`。',
    '',
    '| 烘焙日期 | 炉号 | 烘焙档案 | 烘豆机 | 生/熟重 (失重率) | 黄点 / 一爆 / 下豆 | 下豆 Agtron / DTR | 烘焙度 | 来源 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
    ''
  ].join('\n')
}

function generatedMarkdown(path, file) {
  const content = read(path).replaceAll('\r\n', '\n')
  if (['ROAST_INDEX.md', 'index.md'].includes(file)) {
    return /^---\ntitle: "Roast(?:Loch|Lab) 烘焙年鉴"\n/.test(content)
  }
  return content.startsWith(`---\nschemaVersion: "roast-record.v1"\nid: "${file.slice(0, -3)}"\n`)
}

function syncMarkdownDir(dir, sorted, mirror = false) {
  const stat = lstatSync(dir, { throwIfNoEntry: false })
  if (!stat) mkdirSync(dir, { recursive: true })
  else if (!stat.isDirectory()) throw Error('无效输出目录 ' + dir)
  const keep = new Set([...sorted.map(r => r.id + '.md'), 'ROAST_INDEX.md', 'index.md'])
  if (mirror) {
    for (const file of keep) {
      const path = join(dir, file)
      const existing = lstatSync(path, { throwIfNoEntry: false })
      if (existing && (!existing.isFile() || !generatedMarkdown(path, file))) {
        throw Error('镜像目录存在同名文件，未覆盖 ' + path)
      }
    }
  }
  for (const r of sorted) write(join(dir, r.id + '.md'), toMarkdown(r))
  const indexMd = indexMarkdown(sorted)
  write(join(dir, 'ROAST_INDEX.md'), indexMd)
  write(join(dir, 'index.md'), indexMd)
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.md') || keep.has(file)) continue
    const full = join(dir, file)
    // 镜像目录可能已有用户笔记，只清理匹配文件名的旧炉次卡片。
    if (lstatSync(full, { throwIfNoEntry: false })?.isFile() && generatedMarkdown(full, file)) unlinkSync(full)
  }
}

function main() {
  const { values: opts, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      bean: { type: 'string' }, meta: { type: 'string' }, artisan: { type: 'string' },
      packets: { type: 'string' }, infer: { type: 'boolean' },
      'markdown-dir': { type: 'string' },
      roast: { type: 'string' }, root: { type: 'string' }, replace: { type: 'boolean' },
      refresh: { type: 'boolean' }, help: { type: 'boolean' }
    }
  })
  if (opts.help) return console.log(usage)
  if (positionals.length !== (opts.refresh ? 0 : 1)) throw Error(usage)

  const source = realpathSync(fileURLToPath(new URL('../', import.meta.url)))
  const root = opts.root ? realpathSync(resolve(opts.root)) : source
  if (root !== source && !root.startsWith(source + sep)) throw Error('输出目录必须在 RoastLoch 源码目录内')
  const data = join(root, 'public', 'data', 'roasts')
  const markdown = join(root, 'markdown')
  const mirror = opts['markdown-dir'] ?? process.env.ROASTLOCH_MARKDOWN_DIR ?? process.env.ROASTLAB_MARKDOWN_DIR
  const incoming = opts.refresh ? [] : prepare(positionals[0], opts)
  for (const dir of [join(root, 'public'), join(root, 'public', 'data'), data, markdown]) {
    const stat = lstatSync(dir, { throwIfNoEntry: false })
    if (!stat) mkdirSync(dir)
    else if (!stat.isDirectory()) throw Error('无效输出目录 ' + relative(root, dir))
  }
  const records = new Map()
  for (const file of readdirSync(data)) {
    if (file === 'index.json' || !file.endsWith('.json')) continue
    const raw = JSON.parse(read(join(data, file)))
    const r = normalizeRecord(raw)
    if (raw.schemaVersion !== r.schemaVersion || file !== r.id + '.json') throw Error('档案版本或文件名不符 ' + file)
    records.set(r.id.toLowerCase(), r)
  }
  // 先核对所有 ID，避免多炉文件在中途碰撞时只写入前几炉。
  const seen = new Set()
  for (const r of incoming) {
    const key = r.id.toLowerCase()
    const existing = records.get(key)
    if (seen.has(key) || (existing && (!opts.replace || existing.id !== r.id))) {
      throw Error('炉次 ID 重复，未写入 ' + r.id)
    }
    records.set(key, r)
    seen.add(key)
  }
  const sorted = [...records.values()].sort((a, b) => b.roast.date.localeCompare(a.roast.date)
    || b.batchNo.localeCompare(a.batchNo, 'zh', { numeric: true }))
  for (const r of incoming) write(join(data, r.id + '.json'), JSON.stringify(r) + '\n', !!opts.replace)
  syncMarkdownDir(markdown, sorted)
  const indexPath = join(data, 'index.json')
  const index = JSON.stringify(sorted.map(r => r.id), null, 2) + '\n'
  if (!lstatSync(indexPath, { throwIfNoEntry: false })?.isFile() || read(indexPath) !== index) write(indexPath, index)
  console.log(`入库 ${incoming.length} 炉，共 ${sorted.length} 炉\n${data}\n${markdown}`)
  if (mirror && resolve(mirror) !== markdown) {
    syncMarkdownDir(resolve(mirror), sorted, true)
    console.log('Markdown 镜像 ' + resolve(mirror))
  }
}

try {
  main()
} catch (err) {
  console.error('RoastLoch · ' + err.message)
  process.exitCode = 1
}
