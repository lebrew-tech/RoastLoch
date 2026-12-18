import { tr, errorText } from './lang.js'
import { syncWithGitHub, testGitHubConnection, validateSyncConfig } from '../shared/github-sync.mjs'

const configKey = 'roastlab.gh.config'
const deletedKey = 'roastlab.gh.deleted'

function readConfig() {
  try {
    const saved = JSON.parse(localStorage.getItem(configKey))
    if (saved) return { ...validateSyncConfig(saved), auto:saved.auto === true, lastSync:saved.lastSync }
  } catch { /* 禁用 localStorage 时仍可使用本机档案。 */ }
}

function readDeleted() {
  const data = JSON.parse(localStorage.getItem(deletedKey) ?? '{}')
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('本机删除标记损坏')
  return data
}

export function connectGitHubSync({ getLocal, applySync, onStatus, notify }) {
  const status = {
    get lastResult() {
      if (!this.counts) return ''
      return this.counts.changed ? tr('上传 {up} · 拉取 {down} · 删除 {removed}', this.counts) : tr('已是最新')
    }
  }
  let config, timer, running, abort, queued = false, manual = false

  function configure(value) {
    clearTimeout(timer)
    abort?.abort()
    queued = manual = false
    config = value
    Object.assign(status, {
      configured:!!config, syncing:false, repo:config?.repo ?? '', branch:config?.branch ?? 'main',
      auto:!!config?.auto, lastSync:config?.lastSync ?? null, counts:null, error:''
    })
    onStatus(status)
  }

  function options({ repo, branch, token, auto }) {
    return { ...validateSyncConfig({ repo, branch:branch?.trim() || 'main', token:token || config?.token }), auto:!!auto }
  }

  function mark(id, at) {
    if (!config) return
    try {
      const deleted = new Map(Object.entries(readDeleted()))
      if (at) deleted.set(id, at)
      else if (!deleted.delete(id)) return
      localStorage.setItem(deletedKey, JSON.stringify(Object.fromEntries(deleted)))
    } catch {
      status.error = '无法保存删除标记，请检查浏览器存储权限'
      onStatus(status)
      notify(errorText(status.error))
    }
  }

  async function run() {
    do {
      const active = config, silent = !manual
      queued = manual = false
      abort = new AbortController()
      const { signal } = abort
      status.syncing = true
      status.error = ''
      onStatus(status)
      try {
        const before = new Map(getLocal())
        const localDeleted = readDeleted()
        const result = await syncWithGitHub({
          config:active, localRecords:before, localDeleted,
          fetchImpl:(url, init) => fetch(url, { ...init, signal })
        })
        if (signal.aborted) continue
        if (result.pulled.length || result.deletedLocal.length || Object.keys(result.mergedDeleted).length) {
          await applySync(result, before, signal)
        }
        if (signal.aborted) continue
        const { pulled, pushed, deletedLocal, deletedRemote, mergedDeleted } = result
        // 请求期间可能刚删除或重建了同一锅，保留这些本机操作。
        const now = readDeleted(), merged = new Map(Object.entries(mergedDeleted))
        for (const id of new Set([...Object.keys(localDeleted), ...Object.keys(now)])) {
          if (localDeleted[id] === now[id]) continue
          if (Object.hasOwn(now,id)) merged.set(id,now[id])
          else merged.delete(id)
        }
        localStorage.setItem(deletedKey, JSON.stringify(Object.fromEntries(merged)))
        status.lastSync = new Date().toISOString()
        status.counts = {
          changed:result.changed, up:pushed.length, down:pulled.length,
          removed:new Set([...deletedLocal,...deletedRemote]).size
        }
        localStorage.setItem(configKey, JSON.stringify({ ...active, lastSync:status.lastSync }))
        if (!silent) notify(tr('云同步完成') + ' · ' + status.lastResult)
      } catch (error) {
        if (signal.aborted) continue
        status.error = error instanceof SyntaxError ? '本机同步配置损坏' : (error.message || '请稍后重试').replaceAll(active.token,'***')
        if (!silent) notify(tr('同步失败') + ' · ' + errorText(status.error))
      } finally {
        if (!signal.aborted) {
          status.syncing = false
          onStatus(status)
        }
      }
    } while (queued && config)
  }

  function syncNow(silent = false) {
    if (!config) return
    clearTimeout(timer)
    manual ||= !silent
    if (running) queued = true
    else running = run().finally(() => { running = null })
    return running
  }

  function scheduleSync() {
    if (!config?.auto) return
    clearTimeout(timer)
    timer = setTimeout(() => syncNow(true), 2500)
  }

  function autoSync() {
    if (config?.auto) return syncNow(true)
  }

  configure(readConfig())
  window.addEventListener('online', autoSync)
  window.addEventListener('storage', e => {
    if (e.key !== configKey && e.key !== null) return
    const saved = readConfig()
    if (!saved || saved.repo !== config?.repo || saved.branch !== config?.branch ||
        saved.token !== config?.token || saved.auto !== config?.auto) configure(saved)
  })
  queueMicrotask(autoSync)

  return {
    status, syncNow, scheduleSync,
    recordDelete:(id, at = new Date().toISOString()) => mark(id,at),
    clearDelete:id => mark(id),
    prepareImport(rows) {
      if (!config) return rows
      // 仅在明确恢复已删除的 ID 时重置时间，普通备份保留原时间以免盖过新手记。
      const deleted = readDeleted(), updatedAt = new Date().toISOString()
      return rows.map(r => Object.hasOwn(deleted,r.id) ? { ...r, updatedAt } : r)
    },
    testConfig:values => testGitHubConnection({ config:options(values) }),
    async saveConfig(values) {
      const next = options(values)
      await testGitHubConnection({ config:next })
      localStorage.setItem(configKey, JSON.stringify(next))
      if (next.repo !== config?.repo || next.branch !== config?.branch) localStorage.removeItem(deletedKey)
      configure(next)
      return syncNow()
    },
    disconnect() {
      localStorage.removeItem(configKey)
      configure()
      localStorage.removeItem(deletedKey)
      notify(tr('已断开同步并清除 Token，本机档案已保留'))
    }
  }
}
