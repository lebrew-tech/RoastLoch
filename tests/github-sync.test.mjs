import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { normalizeRecord } from '../shared/record.mjs'
import { connectGitHubSync } from '../src/github-sync.js'
import { loadHidden, preference, saveHidden } from '../src/storage.js'
import { SYNC_MANIFEST_PATH, encodeBase64Utf8, decodeBase64Utf8, validateSyncConfig,
  hashRecord, planSync, testGitHubConnection, syncWithGitHub } from '../shared/github-sync.mjs'

const config = { repo: 'coffee/journal', branch: 'data/main', token: 'mock-only-credential' }
const early = '2026-01-01T00:00:00.000Z'
const middle = '2026-01-02T00:00:00.000Z'
const late = '2026-01-03T00:00:00.000Z'
const roast = (id, updatedAt = early, notes = '') => normalizeRecord({ id, updatedAt, cupping: { notes } })

test('中文手记和超过 200 KiB 的完整曲线可往返 GitHub 换行 Base64', () => {
  const record = normalizeRecord({
    bean: { name: '耶加雪菲 ☕' }, cupping: { notes: '🍒 莓果、焦糖\n干净清甜'.repeat(4000) },
    samples: Array.from({ length: 900 }, (_, second) => ({
      second, agtron: 120 - second / 15, stable_agtron: 123 - second / 15,
      agtron_variation: 0.35, bt: 188, et: 200, crack: 1, ror: -1
    }))
  })
  const json = JSON.stringify(record)
  assert.ok(Buffer.byteLength(json) > 200 * 1024)
  assert.equal(hashRecord(record), createHash('sha256').update(json).digest('hex'))
  const encoded = encodeBase64Utf8(json)
  assert.equal(encoded, Buffer.from(json).toString('base64'))
  assert.equal(decodeBase64Utf8(encoded.replace(/.{60}/g, '$&\r\n')), json)
})

test('仓库、分支、Token 去除首尾空白并拒绝路径穿越、空值和控制字符', () => {
  assert.deepEqual(validateSyncConfig({ repo: ' A-1/my.repo_2 ', token: ' abc ' }),
    { owner: 'A-1', name: 'my.repo_2', repo: 'A-1/my.repo_2', branch: 'main', token: 'abc' })
  assert.equal(validateSyncConfig({ ...config, branch: ' data/main ' }).branch, 'data/main')
  for (const repo of ['', 'a', '/b', 'a/', 'a/b/c', '.a/b', 'a./b', 'a/.b', 'a/b.', 'a/b..c', 'a/b?x', 'a/b c']) {
    assert.throws(() => validateSyncConfig({ ...config, repo }), /仓库/)
  }
  for (const branch of ['../main', 'a..b', '/main', 'main/', 'a b', 'main?ref=x', 'a\\b']) {
    assert.throws(() => validateSyncConfig({ ...config, branch }), /分支/)
  }
  for (const token of ['', '  ', 'a b', 'a\nb', 'a\tb', 'a\0b', 'a\x7fb']) {
    assert.throws(() => validateSyncConfig({ ...config, token }), /Token|令牌/i)
  }
})

test('摘要以规范化记录为准，键顺序与额外字段不影响结果，修改冲煮可检测', async () => {
  const r = roast('a', early, '橘皮')
  const hash = await hashRecord(r)
  assert.equal(hash, await hashRecord({ updatedAt: early, id: 'a', extra: true, cupping: { notes: ' 橘皮 ' } }))
  assert.notEqual(hash, await hashRecord({ ...r, brews: [{ method: 'V60', tds: 1.24 }] }))
})

async function manifest(rows, deleted = {}) {
  const roasts = {}
  for (const r of rows) {
    roasts[r.id] = { updatedAt: r.updatedAt, hash: await hashRecord(r), sha: 'sha-' + r.id }
  }
  return { schemaVersion: 'roastlab-sync.v1', updatedAt: early, roasts, deleted }
}

test('只推本机保存的炉次，未改动的静态档案不上传，新设备全拉', async () => {
  const local = new Map()
  const plan = async (remote = []) => planSync({
    localRecords: [...local.values()], remoteManifest: await manifest(remote)
  })
  assert.deepEqual((await plan()).toPush, [])
  const rows = [roast('my-batch'), roast('roast-2026-12-15-01', late, '本机覆盖')]
  const ids = rows.map(r => r.id)
  assert.deepEqual((await plan(rows)).toPull.sort(), ids)
  for (const r of rows) local.set(r.id, r)
  assert.deepEqual((await plan()).toPush.sort(), ids)
})

test('不同炉次双向合并，同 ID 取新值，同毫秒优先本机，摘要相同不动', async () => {
  const localRecords = [roast('a'), roast('b'), roast('c', late), roast('d', early, '刚输入'), roast('e')]
  const remoteManifest = await manifest([roast('b', late), roast('c'), roast('d'), roast('e'), roast('f')])
  const plan = await planSync({ localRecords, remoteManifest })
  assert.deepEqual(plan.toPush.sort(), ['a', 'c', 'd'])
  assert.deepEqual(plan.toPull.sort(), ['b', 'f'])
})

test('双向删除取最新时间，同毫秒删除优先，较新重建恢复且移除旧墓碑', async () => {
  const plan = await planSync({
    localRecords: [roast('a', middle), roast('b'), roast('c', late), roast('d')],
    localDeleted: { b: late, c: middle, d: middle, e: early },
    remoteManifest: await manifest([roast('b'), roast('c'), roast('d', late)], { a: middle, b: middle, e: late })
  })
  assert.deepEqual(plan.toDeleteLocal.sort(), ['a', 'b'])
  assert.deepEqual(plan.toDeleteRemote, ['b'])
  assert.deepEqual(plan.toPush, ['c'])
  assert.deepEqual(plan.toPull, ['d'])
  assert.deepEqual({ ...plan.mergedDeleted }, { a: middle, b: late, e: late })
})

test('无效的删除时间不能删除有效炉次', async () => {
  const plan = await planSync({
    localRecords: [roast('a')], localDeleted: { a: 'not-a-time' },
    remoteManifest: await manifest([], { a: '2099' })
  })
  assert.deepEqual(plan.toPush, ['a'])
  assert.deepEqual(Object.keys(plan.mergedDeleted), [])
})

const root = 'https://api.github.com/repos/' + config.repo
const file = id => 'roastlab-sync/roasts/' + id + '.json'
const metadata = { private: true, default_branch: 'main', full_name: config.repo, permissions: { push: true } }

// 独立模拟 Contents API 的版本检查，让过期 SHA 和缺失的文件真实走 409 / 404 分支。
function repository() {
  const files = new Map(), calls = []
  const fetchImpl = async (url, init) => {
    const method = init.method || 'GET'
    const { pathname, searchParams } = new URL(url)
    const path = pathname.split('/contents/')[1]
    const body = init.body && JSON.parse(init.body)
    calls.push({ method, path, body, searchParams, url, init })
    if (url === root) return Response.json(metadata)
    const current = files.get(path)
    if (method !== 'PUT' && !current) return Response.json({}, { status: 404 })
    if (method === 'GET') return Response.json(current)
    if (body.sha !== current?.sha) return Response.json({}, { status: 409 })
    if (method === 'DELETE') {
      files.delete(path)
      return Response.json({ content: null })
    }
    const sha = 'rev-' + calls.length
    files.set(path, { sha, content: body.content, encoding: 'base64' })
    return Response.json({ content: { sha } }, { status: current ? 200 : 201 })
  }
  const sync = (localRecords, localDeleted) => syncWithGitHub({ config, localRecords, localDeleted, fetchImpl })
  const read = path => JSON.parse(decodeBase64Utf8(files.get(path).content))
  return { files, calls, fetchImpl, sync, read }
}

test('连接检查使用 Bearer 头和禁用缓存，拒绝无写权限并允许公开数据仓库', async () => {
  const { calls, fetchImpl } = repository()
  assert.deepEqual(await testGitHubConnection({ config, fetchImpl }),
    { fullName: config.repo, private: true, defaultBranch: 'main' })
  const [{ method, url, init }] = calls
  assert.equal(method, 'GET')
  assert.equal(url, root)
  assert.equal(init.cache, 'no-store')
  const headers = new Headers(init.headers)
  assert.equal(headers.get('Authorization'), 'Bearer ' + config.token)
  assert.equal(headers.get('Accept'), 'application/vnd.github+json')
  assert.equal(headers.get('X-GitHub-Api-Version'), '2022-11-28')
  await assert.rejects(testGitHubConnection({ config,
    fetchImpl: async () => Response.json({ ...metadata, permissions: { push: false } })
  }), /Contents: Read and write/)
  const pub = await syncWithGitHub({ config, localRecords: [roast('a')], fetchImpl: async (url, init) => {
    return url === root ? Response.json({ ...metadata, private: false }) : fetchImpl(url, init)
  } })
  assert.deepEqual(pub.pushed, ['a'])
})

test('首次 404 初始化清单，后续无变化时不写，增量双向同步保留曲线和 SHA', async () => {
  assert.equal(SYNC_MANIFEST_PATH, 'roastlab-sync/manifest.json')
  const { sync, files, calls, read } = repository()
  const a = normalizeRecord({ ...roast('a'), samples: [{ second: 1, bt: 160 }], brews: [{ method: '手冲' }] })
  const b = roast('b'), c = roast('c')
  const first = await sync([a, b])
  assert.equal(first.changed, true)
  assert.deepEqual(first.pushed.sort(), ['a', 'b'])
  assert.deepEqual(read(file('a')), a)
  assert.deepEqual(first.manifest, read(SYNC_MANIFEST_PATH))
  assert.equal(first.manifest.schemaVersion, 'roastlab-sync.v1')
  assert.equal(first.manifest.roasts.a.sha, files.get(file('a')).sha)
  assert.equal(first.manifest.roasts.a.hash, await hashRecord(a))
  const before = calls.length
  assert.equal((await sync([a, b])).changed, false)
  assert.ok(calls.slice(before).every(call => call.method === 'GET' && (!call.path || call.path === SYNC_MANIFEST_PATH)))
  const mixed = await sync([c], { b: late })
  assert.deepEqual(mixed.pulled, [a])
  assert.deepEqual(mixed.pushed, ['c'])
  assert.deepEqual(mixed.deletedRemote, ['b'])
  assert.equal(files.has(file('b')), false)
  assert.deepEqual({ ...mixed.mergedDeleted }, { b: late })
  assert.deepEqual(Object.keys(read(SYNC_MANIFEST_PATH).roasts).sort(), ['a', 'c'])
  assert.deepEqual((await sync([a, b, c])).deletedLocal, ['b'])
  for (const { method, path, body, searchParams, url } of calls) {
    assert.ok(!url.includes(config.token))
    if (!path) continue
    if (method === 'GET') assert.equal(searchParams.get('ref'), config.branch)
    else {
      assert.equal(body.branch, config.branch)
      assert.equal(body.message, 'RoastLoch ' + method + ' ' + path)
    }
  }
})

test('更新和删除遇 409 时获取新 SHA 重试，删除时 404 视为已删', async () => {
  const { sync, files, calls, read } = repository()
  await sync([roast('a'), roast('b'), roast('c')])
  files.delete(file('c'))
  files.get(file('a')).sha = 'new-a'
  files.get(file('b')).sha = 'new-b'
  calls.length = 0
  const edited = roast('a', late, '新手记')
  await sync([edited], { b: late, c: late })
  for (const id of ['a', 'b']) {
    const writes = calls.filter(c => c.path === file(id) && c.method !== 'GET')
    assert.equal(writes.length, 2)
    assert.equal(writes[1].body.sha, 'new-' + id)
  }
  assert.deepEqual(read(file('a')), edited)
  assert.deepEqual(read(SYNC_MANIFEST_PATH).deleted, { b: late, c: late })
})

test('清单 SHA 冲突只重试一次，持续冲突时明确失败', async () => {
  for (const persistent of [false, true]) {
    const repo = repository()
    await repo.sync([])
    let attempts = 0
    const fetchImpl = async (url, init) => {
      if (init.method === 'PUT' && url.endsWith(SYNC_MANIFEST_PATH)) {
        attempts++
        if (persistent || attempts === 1) repo.files.get(SYNC_MANIFEST_PATH).sha = 'other-' + attempts
      }
      return repo.fetchImpl(url, init)
    }
    const syncing = syncWithGitHub({ config, fetchImpl, localRecords: [roast('a')] })
    if (persistent) await assert.rejects(syncing)
    else assert.ok((await syncing).manifest.roasts.a)
    assert.equal(attempts, 2)
  }
})

test('清单竞争时重新合并，保留另一台刚上传的记录及其删除标记', async () => {
  const repo = repository()
  await repo.sync([])
  let raced = false
  const fetchImpl = async (url, init) => {
    if (!raced && init.method === 'PUT' && url.endsWith(SYNC_MANIFEST_PATH)) {
      raced = true
      await repo.sync([roast('b')], { c:middle })
    }
    return repo.fetchImpl(url, init)
  }
  const result = await syncWithGitHub({ config, localRecords:[roast('a'),roast('c')], fetchImpl })
  assert.deepEqual(result.pulled, [roast('b')])
  assert.deepEqual(result.deletedLocal, ['c'])
  assert.deepEqual(Object.keys(repo.read(SYNC_MANIFEST_PATH).roasts).sort(), ['a','b'])
  assert.deepEqual(repo.read(SYNC_MANIFEST_PATH).deleted, { c:middle })
  assert.equal(repo.files.has(file('c')),false)
})

test('删除时遇到另一端更晚的重建，保留新记录并清除墓碑', async () => {
  const { sync, files, read } = repository()
  await sync([roast('a')])
  const restored = roast('a', late, '平板重建')
  files.set(file('a'), { sha:'new', content:encodeBase64Utf8(JSON.stringify(restored)) })
  const result = await sync([roast('a')], { a:middle })
  assert.deepEqual(result.pulled,[restored])
  assert.deepEqual(result.deletedLocal,[])
  assert.deepEqual(read(SYNC_MANIFEST_PATH).deleted,{})
  assert.deepEqual(read(file('a')),restored)
})

test('清单中的非法 ID 不得用于拼接网络路径', async () => {
  const { sync, files, calls, read } = repository()
  await sync([roast('a')])
  const data = read(SYNC_MANIFEST_PATH)
  for (const id of ['../outside', 'a/b', 'x'.repeat(121)]) data.roasts[id] = data.roasts.a
  delete data.roasts.a
  files.get(SYNC_MANIFEST_PATH).content = encodeBase64Utf8(JSON.stringify(data))
  calls.length = 0
  // 允许拒绝整份清单或跳过非法条目，两种方式都不能请求任何炉次。
  await sync([]).catch(() => {})
  assert.ok(calls.every(c => !c.path || c.path === SYNC_MANIFEST_PATH))
})

test('远端记录 ID 与路径不一致或不符合档案格式时中止，不写入其他炉次', async () => {
  const { sync, files, calls } = repository()
  await sync([roast('a')])
  for (const bad of [roast('other'), { ...roast('a'), samples: {} }, roast('a', early, '与清单摘要不符')]) {
    files.get(file('a')).content = encodeBase64Utf8(JSON.stringify(bad))
    calls.length = 0
    await assert.rejects(sync([roast('b')]))
    assert.ok(calls.every(c => c.method === 'GET'))
  }
})

test('401 / 403 / 404 与网络异常不回显响应正文或 Token', async () => {
  for (const [status, message] of [[401, /Token|令牌/i], [403, /权限|限流/], [404, /仓库|无权/], [0, /./]]) {
    const fetchImpl = async () => {
      if (!status) throw Error(config.token)
      return Response.json({ message: config.token }, { status })
    }
    for (const run of [testGitHubConnection, syncWithGitHub]) {
      await assert.rejects(run({ config, localRecords: [roast('a')], fetchImpl }), error => {
        assert.ok(!String(error).includes(config.token))
        assert.match(error.message, message)
        return true
      })
    }
  }
})

function controller(t) {
  const repo = repository(), local = new Map(), storage = new Map(), events = {}, timers = new Map()
  for (const [name, value] of Object.entries({
    window: { addEventListener: (key, fn) => { events[key] = fn } },
    localStorage: {
      getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key)
    }
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { configurable: true, value })
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous)
      else delete globalThis[name]
    })
  }
  t.mock.method(globalThis, 'fetch', repo.fetchImpl)
  t.mock.method(globalThis, 'setTimeout', (fn, ms) => { timers.set(fn, ms); return fn })
  t.mock.method(globalThis, 'clearTimeout', fn => timers.delete(fn))
  const appliedDeletes = []
  const sync = connectGitHubSync({
    getLocal: () => local, onStatus() {}, notify() {},
    applySync({ pulled, deletedLocal, mergedDeleted }) {
      appliedDeletes.push(mergedDeleted)
      for (const r of pulled) local.set(r.id, r)
      for (const id of deletedLocal) local.delete(id)
    }
  })
  return { sync, repo, local, storage, events, timers, appliedDeletes }
}

test('内置档案隐藏清单按 ID 保存时间，禁用存储时可安全读写', t => {
  const { storage } = controller(t)
  const hidden = new Map([['a', early], ['b', late]])
  assert.deepEqual(loadHidden(), new Map())
  saveHidden(hidden)
  assert.deepEqual(JSON.parse(storage.get('roastlab.hidden')), { a: early, b: late })
  assert.deepEqual(loadHidden(), hidden)
  storage.set('roastlab.hidden', JSON.stringify({ a: early, b: null }))
  assert.deepEqual(loadHidden(), new Map([['a', early]]))
  storage.set('roastlab.hidden', '{')
  assert.deepEqual(loadHidden(), new Map())
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw Error('disabled') } })
  assert.deepEqual(loadHidden(), new Map())
  assert.doesNotThrow(() => saveHidden(hidden))
})

test('只有远端删除标记且没有本机副本时仍通知页面隐藏内置档案', async t => {
  const { sync, repo, appliedDeletes } = controller(t)
  await repo.sync([], { a: late })
  await sync.saveConfig({ ...config, auto: false })
  assert.deepEqual(appliedDeletes.at(-1), { a: late })
})

test('RoastLoch 沿用旧语言偏好、GitHub 配置和删除标记', t => {
  const { storage, sync, events } = controller(t)
  storage.set('roastlab.lang', 'en')
  assert.equal(preference('lang'), 'en')
  preference('lang', 'zh')
  assert.equal(storage.get('roastlab.lang'), 'zh')
  storage.set('roastlab.gh.config', JSON.stringify(config))
  storage.set('roastlab.gh.deleted', JSON.stringify({ a: late }))
  events.storage({ key: 'roastlab.gh.config' })
  assert.equal(sync.status.repo, config.repo)
  sync.clearDelete('a')
  assert.deepEqual(JSON.parse(storage.get('roastlab.gh.deleted')), {})
  sync.recordDelete('a', middle)
  assert.deepEqual(JSON.parse(storage.get('roastlab.gh.deleted')), { a: middle })
})

test('未配置时不请求，自动同步防抖 2.5 秒，关闭自动后保存和网络恢复不触发', async t => {
  const { sync, repo, timers, events } = controller(t)
  await events.online()
  sync.scheduleSync()
  assert.equal(timers.size + repo.calls.length, 0)
  await sync.saveConfig({ ...config, auto: true })
  repo.calls.length = 0
  for (let i = 0; i < 5; i++) sync.scheduleSync()
  assert.deepEqual([...timers.values()], [2500])
  assert.equal(repo.calls.length, 0)
  const [fire] = timers.keys()
  timers.delete(fire)
  await fire()
  await events.online()
  assert.equal(repo.calls.filter(c => c.url === root).length, 2)
  sync.scheduleSync()
  await sync.saveConfig({ ...config, token: '', auto: false })
  repo.calls.length = 0
  sync.scheduleSync()
  await events.online()
  assert.equal(timers.size + repo.calls.length, 0)
})

test('同步中连续请求只串行补一轮，期间新增的本机删除标记随第二轮上传', async t => {
  const { sync, repo, local } = controller(t)
  local.set('a', roast('a'))
  await sync.saveConfig({ ...config, auto: false })
  repo.calls.length = 0
  const first = sync.syncNow()
  local.delete('a')
  sync.recordDelete('a')
  const pending = [first, sync.syncNow(), sync.syncNow(), sync.syncNow()]
  assert.equal(repo.calls.length, 1)
  assert.equal(sync.status.syncing, true)
  await Promise.all(pending)
  assert.equal(sync.status.error, '')
  assert.equal(repo.calls.filter(c => c.url === root).length, 2)
  assert.ok(repo.read(SYNC_MANIFEST_PATH).deleted.a)
  assert.equal(repo.files.has(file('a')), false)
})

test('断开同步取消待处理请求，清除凭据并保留本地档案', async t => {
  const { sync, storage, local, timers, repo } = controller(t)
  const r = roast('a', early, '电脑手记')
  local.set(r.id, r)
  await sync.saveConfig({ ...config, auto: true })
  assert.equal(JSON.parse(storage.get('roastlab.gh.config')).token, config.token)
  assert.ok(!JSON.stringify(sync.status).includes(config.token))
  assert.deepEqual(repo.read(file('a')), r)
  const running = sync.syncNow()
  const { signal } = repo.calls.at(-1).init
  sync.scheduleSync()
  sync.disconnect()
  await running
  assert.equal(signal.aborted, true)
  assert.equal(storage.has('roastlab.gh.config'), false)
  assert.equal(sync.status.configured, false)
  assert.equal(timers.size, 0)
  assert.deepEqual(local.get('a'), r)
})

test('恢复备份只刷新已删炉次的时间，其他炉次保留原始时间', async t => {
  const { sync, repo, local } = controller(t)
  const rows = [roast('removed'),roast('old')]
  assert.deepEqual(sync.prepareImport(rows), rows)
  await sync.saveConfig({ ...config, auto:false })
  await repo.sync([], { removed:late })
  await sync.syncNow()
  const restored = sync.prepareImport(rows)
  assert.ok(Date.parse(restored[0].updatedAt) > Date.parse(late))
  assert.equal(restored[1].updatedAt, early)
  for (const r of restored) {
    local.set(r.id,r)
    sync.clearDelete(r.id)
  }
  await sync.syncNow()
  assert.deepEqual(repo.read(SYNC_MANIFEST_PATH).deleted,{})
  assert.deepEqual(repo.read(file('removed')),restored[0])
})
