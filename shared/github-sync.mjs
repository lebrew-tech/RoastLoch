import { normalizeRecord } from './record.mjs'

export const SYNC_MANIFEST_PATH = 'roastlab-sync/manifest.json'
const schemaVersion = 'roastlab-sync.v1'
const encoder = new TextEncoder()
const validId = id => typeof id === 'string' && /^[a-z0-9_-]{1,120}$/i.test(id)
const filePath = id => 'roastlab-sync/roasts/' + id + '.json'
const object = v => v && typeof v === 'object' && !Array.isArray(v)

export function encodeBase64Utf8(text) {
  const bytes = encoder.encode(text)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

export function decodeBase64Utf8(b64) {
  const binary = atob(b64.replace(/\s/g, ''))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i)
  return new TextDecoder('utf-8', { fatal:true }).decode(bytes)
}

const trim = value => typeof value === 'string' ? value.trim() : ''

function validateConfig({ repo, branch = 'main', token = '' } = {}, readOnly = false) {
  repo = trim(repo)
  branch = trim(branch)
  if (!/^[a-z0-9_.-]+\/[a-z0-9_.-]+$/i.test(repo) ||
      repo.split('/').some(part => part.startsWith('.') || part.endsWith('.') || part.includes('..'))) {
    throw Error('仓库名应为 owner/repo，不能以点开头、结尾或含连续的点')
  }
  if (!/^[a-z0-9._/-]+$/i.test(branch) || branch.includes('..') || branch.startsWith('/') || branch.endsWith('/')) {
    throw Error('分支名无效，请检查空格、斜杠和连续的点')
  }
  if ((!readOnly && !trim(token)) || /\s/.test(trim(token)) || /[\x00-\x1f\x7f-\x9f]/.test(token)) {
    throw Error('请填写 GitHub Token，不能含空格、换行或控制字符')
  }
  const [owner, name] = repo.split('/')
  return { owner, name, repo, branch, token:trim(token) }
}

export function validateSyncConfig(config) {
  return validateConfig(config)
}

// SHA-256（FIPS 180-4）。局域网 HTTP 页面可能没有 crypto.subtle，摘要仍须与 HTTPS 一致。
const k = [
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
]
const rotate = (x, n) => (x >>> n) | (x << (32 - n))

function sha256(bytes) {
  const block = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64)
  block.set(bytes)
  block[bytes.length] = 0x80
  const view = new DataView(block.buffer)
  view.setBigUint64(block.length - 8, BigInt(bytes.length) * 8n)
  const words = new Uint32Array(64)
  const hash = new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19])
  for (let i = 0; i < block.length; i += 64) {
    let [a,b,c,d,e,f,g,h] = hash
    for (let j = 0; j < 64; j++) {
      if (j < 16) words[j] = view.getUint32(i + j * 4)
      else {
        const x = words[j-15], y = words[j-2]
        words[j] = words[j-16] + (rotate(x,7) ^ rotate(x,18) ^ (x >>> 3)) +
          words[j-7] + (rotate(y,17) ^ rotate(y,19) ^ (y >>> 10))
      }
      const t1 = h + (rotate(e,6) ^ rotate(e,11) ^ rotate(e,25)) + ((e & f) ^ (~e & g)) + k[j] + words[j]
      const t2 = (rotate(a,2) ^ rotate(a,13) ^ rotate(a,22)) + ((a & b) ^ (a & c) ^ (b & c))
      h = g; g = f; f = e; e = (d + t1) | 0
      d = c; c = b; b = a; a = (t1 + t2) | 0
    }
    const chunk = [a,b,c,d,e,f,g,h]
    for (let j = 0; j < 8; j++) hash[j] += chunk[j]
  }
  return Array.from(hash, n => n.toString(16).padStart(8,'0')).join('')
}

export function hashRecord(record) {
  return sha256(encoder.encode(JSON.stringify(normalizeRecord(record))))
}

function timestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value)) return -Infinity
  const ms = Date.parse(value)
  const date = value.slice(0,10)
  return Number.isFinite(ms) && new Date(date).toISOString().startsWith(date) ? ms : -Infinity
}

function byId(records) {
  const map = new Map()
  for (const r of records.values()) {
    if (!validId(r?.id) || !Number.isFinite(timestamp(r.updatedAt))) throw Error('本机炉次 ID 或更新时间无效')
    map.set(r.id, r)
  }
  return map
}

export function planSync({ localRecords, localDeleted = {}, remoteManifest }) {
  const local = byId(localRecords)
  const { roasts = {}, deleted = {} } = remoteManifest ?? {}
  const toPush = [], toPull = [], toDeleteLocal = [], toDeleteRemote = [], tombstones = []
  const ids = new Set([...local.keys(), ...Object.keys(roasts), ...Object.keys(localDeleted), ...Object.keys(deleted)])
  for (const id of ids) {
    if (!validId(id)) throw Error('同步清单中有非法炉次 ID')
    const here = local.get(id), there = Object.hasOwn(roasts,id) ? roasts[id] : null
    const tLocal = timestamp(here?.updatedAt), tRemote = timestamp(there?.updatedAt)
    const deletedAt = timestamp(localDeleted[id]) > timestamp(deleted[id]) ? localDeleted[id] : deleted[id]
    const tDel = timestamp(deletedAt)
    if (Number.isFinite(tDel) && Math.max(tLocal,tRemote) <= tDel) {
      if (here) toDeleteLocal.push(id)
      if (there) toDeleteRemote.push(id)
      tombstones.push([id,deletedAt])
    } else if (!there && here) toPush.push(id)
    else if (there && !here) toPull.push(id)
    else if (here && there && hashRecord(here) !== there.hash) {
      if (tRemote > tLocal) toPull.push(id)
      else toPush.push(id)
    }
  }
  return { toPush, toPull, toDeleteLocal, toDeleteRemote, mergedDeleted:Object.fromEntries(tombstones) }
}

const errors = {
  401: 'GitHub Token 无效或已过期',
  403: 'GitHub 权限不足或触发 API 限流，请检查 Contents: Read and write 或稍后重试',
  404: '仓库不存在、分支不存在或该 Token 无权访问该仓库',
  409: '另一台设备正在写入，请稍后再次同步',
  422: '写入失败，请检查仓库是否已初始化、分支是否存在且可写'
}

function github({ repo, token, branch }, fetchImpl, readOnly = false) {
  return async (path, { method = 'GET', body, allow = [], raw = false } = {}) => {
    const url = 'https://api.github.com/repos/' + repo + (path ? '/contents/' + path : '') +
      (path && method === 'GET' ? '?ref=' + encodeURIComponent(branch) : '')
    let response
    // 不转发 fetch 的异常、响应正文或解析器的原文片段，避免泄漏请求头和私有数据。
    try {
      response = await fetchImpl(url, {
        method, cache:'no-store', redirect:'error',
        headers: {
          ...(token && { Authorization:'Bearer ' + token }), 'X-GitHub-Api-Version':'2022-11-28',
          Accept:raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
          ...(body && { 'Content-Type':'application/json' })
        },
        ...(body && { body:JSON.stringify({ ...body, branch }) })
      })
    } catch { throw Error('无法连接 GitHub，请检查网络后重试') }
    if (allow.includes(response.status)) return response.status
    if (readOnly && [401,403].includes(response.status)) {
      throw Error('GitHub HTTP ' + response.status + '. Set ROASTLOCH_GITHUB_TOKEN with Contents read access or retry after rate limiting.')
    }
    if (!response.ok) throw Error(errors[response.status] ?? 'GitHub 请求失败，请稍后重试')
    if (method === 'DELETE') return
    try { return await response.json() }
    catch { throw Error('GitHub 返回的数据格式无效') }
  }
}

export async function testGitHubConnection({ config, fetchImpl = fetch }) {
  const valid = validateSyncConfig(config)
  const data = await github(valid, fetchImpl)('')
  if (!object(data)) throw Error('GitHub 仓库信息无效')
  if (data.permissions?.push === false) throw Error('该 Token 没有写入权限（需 Contents: Read and write）')
  return { fullName:data.full_name || valid.repo, private:Boolean(data.private), defaultBranch:data.default_branch || 'main' }
}

function checkManifest(data) {
  if (data?.schemaVersion !== schemaVersion || !object(data.roasts) || !object(data.deleted) ||
      Object.values(data.roasts).some(r => !Number.isFinite(timestamp(r?.updatedAt)) ||
        !trim(r.hash) || !trim(r.sha))) throw Error('远端同步清单无效，已停止同步以保护原记录')
  return data
}

function checkRecord(data, id) {
  if (data?.id !== id || !Number.isFinite(timestamp(data.updatedAt))) throw Error('远端炉次 ID 不匹配或更新时间无效')
  const r = normalizeRecord(data)
  if (r.id !== id) throw Error('远端炉次 ID 不匹配')
  return r
}

function reader(request) {
  return async function read(path) {
    const file = await request(path, { allow:[404] })
    if (file === 404) return null
    if (!trim(file?.sha)) throw Error('GitHub 文件缺少版本信息')
    // Contents API 对超过 1 MB 的文件不内嵌 Base64。
    if (file.encoding === 'none') return { sha:file.sha, data:await request(path, { raw:true }) }
    try { return { sha:file.sha, data:JSON.parse(decodeBase64Utf8(file.content)) } }
    catch { throw Error('远端文件不是有效的 UTF-8 JSON') }
  }
}

// Query the manifest directly. Public reads never need the write-access preflight.
export async function openGitHubArchive({ config, fetchImpl = fetch }) {
  const read = reader(github(validateConfig(config, true), fetchImpl, true))
  const file = await read(SYNC_MANIFEST_PATH)
  const remoteManifest = file && checkManifest(file.data)
  const { toPull: ids } = planSync({ localRecords:[], remoteManifest })
  return {
    ids,
    async read(id) {
      if (!ids.includes(id)) throw Error('Roast not found')
      const source = await read(filePath(id))
      if (!source) throw Error('Missing roast file. Retry after syncing the archive.')
      const meta = remoteManifest.roasts[id]
      const record = checkRecord(source.data, id)
      if (source.sha !== meta.sha || hashRecord(record) !== meta.hash || timestamp(record.updatedAt) !== timestamp(meta.updatedAt)) {
        throw Error('The roast and manifest disagree. Retry after syncing the archive.')
      }
      return source.data
    }
  }
}

export async function syncWithGitHub({ config, localRecords, localDeleted = {}, fetchImpl = fetch, expectedRecord }) {
  const valid = validateSyncConfig(config)
  await testGitHubConnection({ config:valid, fetchImpl })
  const request = github(valid, fetchImpl)
  const read = reader(request)
  const local = byId(localRecords)

  async function write(path, sha, value, retry) {
    const method = value ? 'PUT' : 'DELETE'
    const body = { message:'RoastLoch ' + method + ' ' + path, ...(sha && { sha }) }
    if (value) body.content = encodeBase64Utf8(JSON.stringify(value))
    const allow = value ? [] : [404]
    if (retry) {
      allow.push(409)
      // 新文件写完、清单写入前断网，重连时 GitHub 可能要求补充已有文件的 SHA。
      if (!sha) allow.push(422)
    }
    const response = await request(path, { method, body, allow })
    if (response === 409 || response === 422) return false
    if (!value) return true
    if (!trim(response?.content?.sha)) throw Error('GitHub 未返回写入后的版本信息')
    return response.content.sha
  }

  let file = await read(SYNC_MANIFEST_PATH)
  let remote = file ? checkManifest(file.data) : { roasts:{}, deleted:{} }
  const pushed = new Set(), deletedRemote = new Set()
  function manifestError(error) {
    return expectedRecord && pushed.size
      ? Error('Roast file saved, but the sync manifest is unconfirmed. Check GitHub before repeating the edit.')
      : error
  }
  for (let attempt = 0; ; attempt++) {
    const { toPush, toPull, toDeleteLocal, toDeleteRemote, mergedDeleted } =
      planSync({ localRecords:local, localDeleted, remoteManifest:remote })
    const roasts = new Map(Object.entries(remote.roasts))
    // A targeted edit must not overwrite a newer revision or modify unrelated files.
    if (expectedRecord) {
      const { id } = expectedRecord
      const expected = pushed.has(id) ? local.get(id) : expectedRecord
      if (roasts.get(id)?.hash !== hashRecord(expected) || toDeleteRemote.length || toPull.includes(id)) throw manifestError(Error(errors[409]))
      toPull.length = 0
    }
    const pulled = []
    for (const id of toPull) {
      const source = await read(filePath(id))
      if (!source) throw Error('清单对应的炉次不存在，请先在上次写入或删除的设备重试同步')
      const r = checkRecord(source.data, id)
      const meta = roasts.get(id), hash = hashRecord(r)
      const delta = timestamp(r.updatedAt) - timestamp(meta.updatedAt)
      if (delta < 0 || (delta === 0 && hash !== meta.hash)) throw Error('远端炉次与清单不一致，已停止同步以保护本机数据')
      pulled.push(r)
      roasts.set(id, { updatedAt:r.updatedAt, hash, sha:source.sha })
    }
    for (const id of [...toPush, ...toDeleteRemote]) {
      const path = filePath(id)
      const r = Object.hasOwn(mergedDeleted,id) ? null : normalizeRecord(local.get(id))
      let sha = await write(path, roasts.get(id)?.sha, r, !expectedRecord)
      if (!sha) {
        const latest = await read(path)
        if (latest) {
          const other = checkRecord(latest.data, id)
          if (timestamp(other.updatedAt) > timestamp(r?.updatedAt ?? mergedDeleted[id])) {
            // 另一端刚重建或改过同一锅，不能拿新的 SHA 强行覆盖。
            pulled.push(other)
            roasts.set(id, { updatedAt:other.updatedAt, hash:hashRecord(other), sha:latest.sha })
            delete mergedDeleted[id]
            if (!r && toDeleteLocal.includes(id)) toDeleteLocal.splice(toDeleteLocal.indexOf(id),1)
            continue
          }
        }
        if (r || latest) sha = await write(path, latest?.sha, r, false)
      }
      if (r) {
        roasts.set(id, { updatedAt:r.updatedAt, hash:hashRecord(r), sha })
        pushed.add(id)
      } else {
        roasts.delete(id)
        deletedRemote.add(id)
      }
    }
    const changed = !file || !!(attempt || pulled.length || pushed.size || toDeleteLocal.length || deletedRemote.size) ||
      Object.keys(mergedDeleted).length !== Object.keys(remote.deleted).length ||
      Object.entries(mergedDeleted).some(([id,date]) => remote.deleted[id] !== date)
    const manifest = changed ? { schemaVersion, updatedAt:new Date().toISOString(), roasts:Object.fromEntries(roasts), deleted:mergedDeleted } : remote
    let saved = !changed
    if (changed) {
      try { saved = await write(SYNC_MANIFEST_PATH, file?.sha, manifest, !attempt) }
      catch (error) {
        // The record PUT already succeeded. Re-read the manifest and retry once without replaying the edit.
        if (!expectedRecord || attempt || !pushed.size) throw manifestError(error)
      }
    }
    if (saved) {
      return { pulled, pushed:[...pushed], deletedLocal:toDeleteLocal, deletedRemote:[...deletedRemote], mergedDeleted, manifest, changed }
    }

    // 清单冲突时保留另一端新增的炉次和墓碑，只沿用本轮已完成且未被对方改动的文件。
    let latest
    try {
      file = await read(SYNC_MANIFEST_PATH)
      if (!file) throw Error(errors[409])
      latest = checkManifest(file.data)
    } catch (error) { throw manifestError(error) }
    const merged = new Map(Object.entries(latest.roasts))
    for (const id of [...toPush, ...toDeleteRemote]) {
      if (merged.get(id)?.sha !== remote.roasts[id]?.sha) continue
      if (roasts.has(id)) merged.set(id,roasts.get(id))
      else merged.delete(id)
    }
    remote = { ...latest, roasts:Object.fromEntries(merged) }
  }
}
