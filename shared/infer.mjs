import Papa from 'papaparse'

function median(values) {
  if (!values.length) return null
  const s = [...values].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

const num = v => {
  if (v == null || v === '') return null
  const n = Number(String(v).trim())
  return Number.isFinite(n) ? n : null
}

const clock = s => s == null ? '—' : `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/**
 * 从 NEXT 导出的 packets CSV 中提取末尾 Agtron Roast Milestones 里程碑。
 */
export function extractPacketMilestones(text) {
  if (!text || !text.trim()) return null
  const parsed = Papa.parse(text.replace(/^\uFEFF/, ''), { header: true, skipEmptyLines: true })
  const rows = parsed.data.filter(r => r.type === 'Agtron Roast Milestones' || /Y_time\s*:/.test(r.text || ''))
  const last = rows.at(-1)
  if (!last) return null
  const pos = v => { const n = num(v); return n > 0 ? n : null }
  return {
    events: {
      yellow: pos(last.Y_time),
      fc: pos(last.FC_time),
      sc: pos(last.SC_time),
      drop: pos(last.D_time),
    },
    dropAgtron: pos(last.D_agtron),
    yellowAgtron: pos(last.Y_agtron),
  }
}

/**
 * 从原始 next-live CSV 或桥接帧中提取激光测距，识别开闸出豆前的最后有效豆床帧。
 */
function detectDropByDistance(liveText, liveSamples) {
  if (!liveSamples && !liveText?.trim()) return null
  const rows = (liveSamples ?? Papa.parse(liveText.replace(/^\uFEFF/, ''), { header: true, skipEmptyLines: true }).data)
    .map(r => ({
      t: num(r.time_s ?? r.second ?? r.seconds),
      ag: num(r.curve_agtron ?? r.agtron),
      dist: num(r.distance),
    }))
    .filter(r => r.t != null && r.ag > 0 && r.dist > 0)
  if (rows.length < 20) return null
  const mid = rows.filter(r => r.t >= 60 && r.t <= rows.at(-1).t * 0.78).map(r => r.dist)
  const baseDist = median(mid.length >= 10 ? mid : rows.map(r => r.dist))
  if (baseDist == null) return null
  // 从后半程找首个相对豆床测距突变 >= 35mm 且色值明显下坠或进入尾段的时刻
  const scanStart = Math.max(120, rows.at(-1).t * 0.65)
  for (let i = 1; i < rows.length; i++) {
    if (rows[i].t < scanStart) continue
    if (Math.abs(rows[i].dist - baseDist) >= 35) {
      const prev = rows[i - 1]
      return { drop: Math.round(prev.t), dropAgtron: Math.round(prev.ag * 10) / 10, jumpAt: Math.round(rows[i].t), baseDist: Math.round(baseDist), jumpDist: Math.round(rows[i].dist) }
    }
  }
  return null
}

/**
 * 在缺少直接实测节点时，基于现有 Agtron、音频与激光测距做诚实估算，不覆盖显式直测值。
 */
export function inferMissing(record, { liveText = '', liveSamples, packetMilestones = null, explicit = {} } = {}) {
  const events = { ...record.events }
  const roast = { ...record.roast }
  const notes = []

  // 1. 先合入 packets 官方里程碑（仍低于用户显式 --meta）
  if (packetMilestones) {
    for (const k of ['yellow', 'fc', 'sc', 'drop']) {
      if (explicit.events?.[k] === undefined && packetMilestones.events[k] != null) events[k] = packetMilestones.events[k]
    }
    if (explicit.roast?.dropAgtron === undefined && packetMilestones.dropAgtron != null) roast.dropAgtron = packetMilestones.dropAgtron
  }

  // 2. 激光测距识别开闸出豆（仅用户未显式锁死 drop / dropAgtron 时启用）
  const distDrop = detectDropByDistance(liveText, liveSamples)
  if (distDrop && explicit.events?.drop === undefined && (!events.drop || distDrop.drop < events.drop)) {
    const rawDrop = events.drop
    const rawAg = roast.dropAgtron
    events.drop = distDrop.drop
    if (explicit.roast?.dropAgtron === undefined) roast.dropAgtron = distDrop.dropAgtron
    notes.push(`下豆按激光测距突变（${clock(distDrop.jumpAt)} 由 ${distDrop.baseDist}mm 跳至 ${distDrop.jumpDist}mm）前末帧估为 ${clock(distDrop.drop)} / Agtron ${distDrop.dropAgtron}${rawDrop ? `（原收炉 ${clock(rawDrop)}${rawAg ? ' / ' + rawAg : ''}）` : ''}`)
  }

  const endTime = events.drop ?? record.samples.at(-1)?.second ?? 0
  const valid = record.samples.filter(s => s.second <= endTime)

  // 3. 黄点：缺失或明显早误报（<150s 且 120s 后存在明显更高的峰顶）时按色值峰顶估算
  if (explicit.events?.yellow === undefined) {
    const post120 = valid.filter(s => s.second >= 120 && s.agtron > 0)
    if (post120.length) {
      const peak = post120.reduce((best, s) => s.agtron > best.agtron ? s : best, post120[0])
      const curAt = events.yellow ? valid.find(s => Math.abs(s.second - events.yellow) <= 2)?.agtron : null
      if (!events.yellow || (events.yellow < 150 && peak.agtron > (curAt ?? 0) + 5)) {
        const rawY = events.yellow
        events.yellow = Math.round(peak.second)
        notes.push(`黄点按 120s 后色值峰顶估为 ${clock(events.yellow)}（Agtron ${peak.agtron.toFixed(1)}${rawY ? `，原报 ${clock(rawY)}` : ''}）`)
      }
    }
  }

  // 4. 一爆：缺失时从下豆前音频/爆裂密度识别连续起爆窗（忽略其后静默 >= 25s 的孤立早声）
  if (explicit.events?.fc === undefined && events.fc == null) {
    const startSearch = Math.max((events.yellow ?? 0) + 30, 180)
    const aud = valid.filter(s => s.second >= startSearch && s.crack > 0)
    if (aud.length) {
      // 按 >=25s 静默切分成簇，取最后进入持续发展段的那一簇（若仅一簇则直接取首点）
      const clusters = [[aud[0]]]
      for (let i = 1; i < aud.length; i++) {
        if (aud[i].second - aud[i - 1].second >= 25) clusters.push([aud[i]])
        else clusters.at(-1).push(aud[i])
      }
      const mainCluster = clusters.length > 1 && clusters.at(-1).length >= 2
        ? clusters.find(c => endTime - c.at(-1).second <= 45) ?? clusters.at(-1)
        : clusters[0]
      const candidate = Math.round(mainCluster[0].second)
      if (candidate < endTime) {
        events.fc = candidate
        const early = clusters[0][0].second < candidate ? `（忽略 ${clock(clusters[0][0].second)} 孤立早声）` : ''
        notes.push(`一爆按音频连续起爆窗估为 ${clock(events.fc)}${early}`)
      }
    }
  }

  // 5. 烘焙度：有真实下豆色值且未手填时按区间标注
  const finalDropAg = roast.dropAgtron ?? valid.at(-1)?.agtron ?? null
  if (explicit.roast?.level === undefined && !roast.level && finalDropAg != null) {
    roast.level = finalDropAg >= 75 ? '浅烘' : finalDropAg >= 65 ? '浅中烘' : finalDropAg >= 55 ? '中烘' : '中深烘'
  }

  const extraNote = notes.length ? `【自动推断补全】${notes.join('；')}。` : ''
  const cuppingNotes = [record.cupping.notes, extraNote].filter(Boolean).join('\n')
  return {
    ...record,
    roast,
    events,
    cupping: { ...record.cupping, notes: cuppingNotes },
  }
}
