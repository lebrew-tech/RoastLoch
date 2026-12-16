import Papa from 'papaparse'
import { inferMissing as inferSamples } from './infer-samples.mjs'

const num = v => {
  if (v == null || v === '') return null
  const n = Number(String(v).trim())
  return Number.isFinite(n) ? n : null
}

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

export function inferMissing(record, { liveText, liveSamples, ...options } = {}) {
  if (!liveSamples && liveText?.trim()) liveSamples = Papa.parse(liveText.replace(/^\uFEFF/, ''), { header: true, skipEmptyLines: true }).data
  return inferSamples(record, { ...options, liveSamples })
}
