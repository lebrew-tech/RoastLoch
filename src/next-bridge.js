import { getLang, tr, errorText } from './lang.js'
import { NEXT_BRIDGE_CHANNEL, applyBridgeMessage, isAllowedOrigin } from '../shared/next-bridge.mjs'
import { preference, saveLocal } from './storage.js'

const defaultUrl = 'https://lebrew-tech.github.io/RoastSee-NEXT-Console/'

function consoleUrl(value) {
  const url = new URL(value || defaultUrl)
  if (url.username || url.password || !['http:', 'https:'].includes(url.protocol) ||
      !isAllowedOrigin(url.origin, location.origin)) throw Error(tr('无效的上位机地址'))
  return url
}

export function connectNext({ getRecords, receive, onStatus, notify, save = saveLocal }) {
  const sessions = new Map(), pending = new Map()
  let url, child, openedUrl, bus, saveTimer, pullTimer, lastSnapshot, lastSeen = 0, pulling = false
  let paused = false
  const deferred = []
  const status = { online: false, active: null, count: 0, lastSync: null, broadcast: false }
  try { url = consoleUrl(preference('consoleUrl')) } catch { url = consoleUrl() }

  async function flush(message) {
    if (paused) return
    clearTimeout(saveTimer)
    saveTimer = null
    const rows = [...pending.values()]
    if (!rows.length) return
    try {
      await save(rows)
      // 写入期间收到的新帧仍需下次保存。
      for (const r of rows) if (pending.get(r.id) === r) pending.delete(r.id)
      if (message) notify(message)
    } catch (error) {
      notify(tr('NEXT 保存失败，请导出备份并检查浏览器存储权限') + ' · ' + errorText(error.message))
    }
  }

  function accept(msg) {
    if (msg?.channel !== NEXT_BRIDGE_CHANNEL || msg.v !== 1 || !msg.sessionId || msg.type === 'ping') return
    if (paused) return deferred.push(msg)
    if (msg.type === 'pong') {
      if (msg.app !== 'RoastSee-NEXT-Console') return
      if (!msg.sampleCount && !msg.roasting && sessions.get(msg.sessionId)?.id === status.active) {
        status.active = null
        flush()
      }
      if (!msg.sampleCount && !status.active) status.count = 0
      if (pulling && !msg.sampleCount) {
        pulling = false
        notify(tr('上位机已连，暂无实时采样'))
      }
    } else {
      let result, snapshot
      try {
        if (msg.type === 'snapshot') {
          // 空闲探测也会带回整炉。相同快照不能打断回放或恢复刚删除的档案。
          snapshot = JSON.stringify({ ...msg, ts: 0 })
          if (!pulling && !pending.size && lastSnapshot === snapshot) return
        }
        result = applyBridgeMessage(sessions, msg, getRecords())
      }
      catch (error) { return notify(tr('NEXT 同步失败') + ' · ' + errorText(error.message)) }
      if (!result) return
      const { record, state, persist } = result
      const rows = result.records ?? [record]
      let message
      if (record) {
        lastSnapshot = snapshot
        const finished = status.active === record.id && !state.roasting
        status.active = state.roasting ? record.id : null
        status.elapsed = state.samples.at(-1)?.second ?? 0
        status.count = state.samples.length
        if (msg.type === 'start') message = tr('NEXT 新炉次已保存，点击顶部状态查看实况')
        if (msg.type === 'milestones') message = tr('NEXT 里程碑已保存')
        if (msg.type === 'snapshot') {
          if (pulling || finished || !status.lastSync || !state.roasting) message = tr('NEXT 快照已保存 · {count} 个采样点', {count:status.count})
          pulling = false
        }
      } else message = tr('NEXT 设备历史已保存 · {count} 炉', {count:rows.length})
      status.lastSync = new Date()
      for (const r of rows) pending.set(r.id, r)
      const complete = msg.type === 'history' || (msg.type === 'snapshot' && !state.roasting) ||
        (msg.type === 'milestones' && msg.events?.drop > 0)
      receive(rows, msg.type, complete)
      if (persist || (msg.type === 'frame' && status.count === 1)) flush(message)
      else saveTimer ??= setTimeout(flush, 5000)
    }
    lastSeen = Date.now()
    status.online = true
    onStatus(status)
  }

  if (typeof BroadcastChannel === 'function') {
    try {
      bus = new BroadcastChannel(NEXT_BRIDGE_CHANNEL)
      bus.onmessage = event => accept(event.data)
      status.broadcast = true
    } catch { /* 受限环境继续使用窗口消息。 */ }
  }
  const opener = window.opener
  let openerOrigin
  try { openerOrigin = consoleUrl(document.referrer || url.href).origin } catch { /* 未授权来源 */ }
  window.addEventListener('message', event => {
    if (!event.source || !isAllowedOrigin(event.origin, location.origin)) return
    if ((event.source === child && event.origin === url.origin) ||
        (event.source === opener && event.origin === openerOrigin)) accept(event.data)
  })
  const sessionId = crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)
  function ping() {
    const msg = { channel: NEXT_BRIDGE_CHANNEL, v: 1, type: 'ping', ts: Date.now(), sessionId }
    bus?.postMessage(msg)
    for (const [win, origin] of [[child, url.origin], [opener, openerOrigin]]) {
      // 同源窗口只走一次广播，避免同一份快照写入两次。
      if (!win || win.closed || !origin || (bus && origin === location.origin)) continue
      try { win.postMessage(msg, origin) } catch { /* 窗口可能正在关闭。 */ }
    }
  }

  function configure(input) {
    try {
      const next = consoleUrl(input.value.trim())
      if (next.href !== url.href) child = null
      url = next
      input.value = url.href
      preference('consoleUrl', url.href)
      return true
    } catch {
      input.setCustomValidity(tr('请使用同源、LeBrew GitHub Pages 或本机 localhost / 127.0.0.1 的完整地址'))
      input.reportValidity()
      return false
    }
  }

  function bindPanel() {
    const input = document.querySelector('#console-url')
    input.value = url.href
    input.oninput = () => input.setCustomValidity('')
    input.onchange = () => configure(input)
    document.querySelector('#next-open').onclick = () => {
      if (!configure(input)) return
      const href = url.href === defaultUrl && getLang() === 'en' ? defaultUrl + '?lang=en' : url.href
      if (child && !child.closed && openedUrl === href) child.focus()
      else {
        child = window.open(href, '_blank')
        openedUrl = href
      }
      if (!child) return notify(tr('请允许弹窗后再打开上位机'))
      ping()
    }
    document.querySelector('#next-pull').onclick = () => {
      if (!configure(input)) return
      clearTimeout(pullTimer)
      pulling = true
      notify(tr('正在请求当前炉次…'))
      ping()
      pullTimer = setTimeout(() => {
        if (pulling) notify(tr('未收到快照，请用「打开 NEXT 上位机」建立连接'))
        pulling = false
      }, 4000)
    }
    onStatus(status)
  }

  // 没有新帧时才探测，避免采集中反复传输整炉快照。
  setInterval(() => {
    const quiet = Date.now() - lastSeen
    if (status.online && quiet > 30000) {
      status.online = false
      status.active = null
      lastSnapshot = null
      flush()
      onStatus(status)
      notify(tr('NEXT 连接已断开，正在重新连接'))
    }
    if (!status.online || quiet > 20000) ping()
  }, 3000)
  for (const event of ['pagehide', 'beforeunload']) window.addEventListener(event, () => flush())
  document.addEventListener('visibilitychange', () => document.hidden ? flush() : ping())
  ping()
  return {
    status, bindPanel,
    pause() { paused = true },
    resume(saved = []) {
      for (const r of saved) pending.delete(r.id)
      paused = false
      if (pending.size) flush()
      for (const msg of deferred.splice(0)) accept(msg)
    }
  }
}
