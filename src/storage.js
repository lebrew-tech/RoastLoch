import { tr } from './lang.js'
import { normalizeRecord } from '../shared/record.mjs'

let connection
function database() {
  if (!connection) connection = new Promise((resolve, reject) => {
    const req = indexedDB.open('RoastLab', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('roasts', { keyPath: 'id' })
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return connection
}

// 多炉恢复在一个事务中提交。只有事务完成后，才更新界面与来源徽标。
async function transact(mode, run) {
  const db = await database()
  return new Promise((resolve, reject) => {
    const tx = db.transaction('roasts', mode)
    tx.onabort = () => reject(tx.error ?? Error('本机保存中断'))
    let request
    try { request = run(tx.objectStore('roasts')) }
    catch (error) { tx.abort(); return reject(error) }
    tx.oncomplete = () => resolve(request?.result)
  })
}

export const loadLocal = async () => (await transact('readonly', store => store.getAll())).map(normalizeRecord)
export const saveLocal = (rows, removed = []) => transact('readwrite', store => {
  for (const r of rows) store.put(r)
  for (const id of removed) store.delete(id)
})
export const deleteLocal = id => saveLocal([], [id])

export function loadHidden() {
  try {
    const data = JSON.parse(preference('hidden'))
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      return new Map(Object.entries(data).filter(([,at]) => typeof at === 'string' && Number.isFinite(Date.parse(at))))
    }
  } catch { /* 忽略损坏的隐藏清单。 */ }
  return new Map()
}

export function saveHidden(map) {
  preference('hidden', JSON.stringify(Object.fromEntries(map)))
}

export async function loadArchive() {
  const read = async name => {
    const response = await fetch(import.meta.env.BASE_URL + 'data/roasts/' + name + '.json', { cache: 'no-cache' })
    if (!response.ok) throw Error(tr('无法读取档案 {name}', {name}))
    return response.json()
  }
  const ids = await read('index')
  return Promise.all(ids.map(async id => {
    if (!/^[a-z0-9_-]+$/i.test(id)) throw Error('静态档案索引格式错误')
    const r = normalizeRecord(await read(id))
    if (r.id !== id) throw Error('静态档案 ID 不匹配')
    return r
  }))
}

export function preference(key, value) {
  try {
    if (value === undefined) return localStorage.getItem('roastlab.' + key)
    localStorage.setItem('roastlab.' + key, value)
  } catch {
    // 浏览器禁用偏好存储时仍允许浏览与导出。
    return null
  }
}
