import { tr, getLang, errorText } from './lang.js'
import { ratingLabel, phaseLabels, roastLevel } from '../shared/i18n.mjs'
import { beanColor, metrics, ratingKeys, time } from '../shared/record.mjs'
import { esc, brewForm } from './forms.js'
import { clock, phases, compareRows } from './almanac.js'

export const icon = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`
const edit = icon('M4 20l4-1 12-12-3-3L5 16zM14 7l3 3')
const trash = icon('M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7')
const missing = () => `<span class="missing">${tr('缺失')}</span>`
const value = (v, unit='') => v == null || v === '' ? missing() : esc(v) + unit
const num = (v, unit='', n=1) => v == null ? missing() : v.toFixed(n) + unit
const kpi = text => text === missing() ? `<b class="missing-kpi">${tr('缺失')}</b>` : `<b>${text}</b>`
const section = (title, english, button='') => `<div class="section-head"><h2>${title}${getLang() === 'zh' ? `<small>${english}</small>` : ''}</h2>${button}</div>`
const settings = () => `<button class="link" data-action="edit">${edit}${tr('编辑参数')}</button>`
const restoreArchive = count => count > 0
  ? `<button class="outline" data-action="restore-archive">${tr('恢复内置档案 ({count})', {count})}</button>` : ''

export function coverMetrics(r, live) {
  const m = metrics(r), {greenWeight, roastedWeight} = r.roast
  const elapsed = live ? m.duration : r.events.drop
  const weights = greenWeight == null && roastedWeight == null ? missing()
    : value(greenWeight,'g') + ' / ' + value(roastedWeight,'g')
  const events = [r.events.yellow, r.events.fc, r.events.drop]
  const nodes = events.every(t => t == null) ? missing() : events.map(t => t == null ? missing() : `<time>${time(t)}</time>`).join(' · ')
  return `<div>${tr('下豆 Agtron')}${kpi(num(m.dropAgtron))}</div>
    <div>${tr('发展率 DTR')}${kpi(num(m.dtr,'%'))}</div>
    <div>${live ? tr('已烘焙') : tr('总时长')}${kpi(elapsed == null ? missing() : clock(elapsed))}</div>
    <div>${tr('生 / 熟重')}${kpi(weights)}</div>
    <div>${tr('失重率')}${kpi(num(m.loss,'%'))}</div>
    <div>${tr('黄点 · 一爆 · 下豆')}${kpi(nodes)}</div>`
}

export function issue(r, status) {
  return `<span>${esc(r.batchNo)}</span> · <time>${value(r.roast.date.replaceAll('-','.'))}</time> · ${value(r.roast.machine)} · ${value(roastLevel(getLang(),r.roast.level))}
    <span class="badge">${esc(status)}</span>`
}

function playback(r, speed) {
  const {duration} = metrics(r)
  const play = duration > 0 && r.samples.length > 0
  return `<div class="controls">
    <button id="play" aria-label="${tr('播放')}" title="${tr('播放 / 暂停 · 空格键')}" ${play?'':'disabled'}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4Q6 2 8 3L21 11Q22.5 12 21 13L8 21Q6 22 6 20Z"/><path d="M5 4h5v16H5zM14 4h5v16h-5z"/></svg>
    </button>
    <div class="speeds" role="group" aria-label="${tr('回放倍速')}">${[1,4,12].map(x=>`<button data-speed="${x}" aria-pressed="${x===speed}" ${play?'':'disabled'}>${x}×</button>`).join('')}</div>
    <button id="jump" ${r.events.fc && r.events.fc<=duration && play?'':'disabled'}>${icon('M5 5l11 7-11 7zM19 5v14')}${tr('跳至一爆')}</button>
  </div>`
}

export function coverPage(r, status, speed, live, hiddenCount = 0) {
  return `<div class="logbook">
    <aside class="log-sidebar" aria-label="${tr('炉次索引')}">
      <div class="log-tools">
        <h2>${tr('炉次索引')}</h2><span id="count" role="status"></span>
        <button class="link" data-action="new">${tr('+ 记一锅')}</button>
        <label class="search">${icon('M17 10a7 7 0 1 0 -14 0a7 7 0 1 0 14 0M15 15l6 6')}<input type="search" id="filter" placeholder="${tr('搜索豆名、炉号、产地、风味')}" aria-label="${tr('搜索豆名、炉号、产地、风味')}"></label>
      </div>
      <div id="corridor"></div>
    </aside>
    <div class="log-sheet">${r ? roastSheet(r,status,speed,live) : `
      <section class="empty-sheet">
        <h1>${tr('暂无烘焙记录')}</h1>
        <p>${tr('你可以手动新建一锅、连接 NEXT 上位机，或在连接与导入恢复内置样例')}</p>
        <div class="actions">
          <button class="primary" data-action="new">${tr('＋ 记一锅')}</button>
          <button class="outline" data-view="data">${tr('连接与导入')}</button>
          ${restoreArchive(hiddenCount)}
        </div>
      </section>`}</div>
  </div>`
}

function roastSheet(r, status, speed, live) {
  const { name, english } = r.bean
  return `<div class="sheet-head">
        <div class="intro">
          <div class="issue">${issue(r,status)}</div>
          <h1>${esc(name)}${english ? ` <span class="origin" lang="en">${esc(english)}</span>` : ''}</h1>
        </div>
        <div class="specimen">
          <div class="dial" aria-hidden="true"><div class="orb"></div><div class="ripple"></div></div>
          <div class="swatch">${tr('豆色')}<strong><span class="standby">${tr('待机')}</span><span id="color-value"></span></strong></div>
        </div>
        <div class="actions">
          <button class="outline" data-action="edit">${edit}${tr('编辑')}</button>
          <button class="outline" data-pair="${r.id}">${tr('对比')}</button>
          <button class="outline" data-action="json">${tr('导出 JSON')}</button>
          <button class="outline danger" data-action="delete">${trash}${tr('删除')}</button>
        </div>
      </div>
      <div class="kpi-strip">${coverMetrics(r,live)}</div>
      <div id="instrument">${playback(r,speed)}</div>
      ${detailPage(r)}`
}

export function roastProfile(r) {
  const {bean:b,roast:p,events:e} = r
  const table = [
    [tr('产地'), value(b.origin)], [tr('庄园'), value(b.estate)], [tr('品种'), value(b.variety)], [tr('处理法'), value(b.process)],
    [tr('海拔'), value(b.altitude,' m')], [tr('烘豆机'), value(p.machine)], [tr('入豆温'), value(p.chargeTemp,' °C')],
    ...(e.tp != null ? [[tr('回温点'), time(e.tp)]] : []),
    [tr('二爆'), e.sc == null ? missing() : time(e.sc)]
  ]
  const stages = phases(e)
  return `<dl>${table.map(([k,v])=>`<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
    ${stages.length ? `<div class="phases">${stages.map(x=>`<div style="flex:${x}"></div>`).join('')}</div>
      <div class="phase-values">${stages.map((x,i)=>`<span>${phaseLabels(getLang())[i]} ${num(x,'%')}</span>`).join('')}</div>`
      : `<span class="missing">${tr('阶段比例缺失（需黄点、一爆与下豆节点）')}</span>`}`
}

export function brewList(brews) {
  return brews.map(v=>`<li><b>${tr('第 {day} 天', {day:value(v.day)})}</b><strong>${value(v.method)}</strong>
    <div>${tr('粉水比')} ${value(v.ratio)} · ${tr('水温')} ${value(v.temp,' °C')} · TDS ${num(v.tds,'%',2)} · EY ${num(v.ey,'%',2)}</div>
    ${v.notes ? `<p class="notes">${esc(v.notes)}</p>` : ''}</li>`).join('') || `<li class="empty">${tr('暂无冲煮记录')}</li>`
}

function detailPage(r) {
  const {cupping:c} = r
  return `<div class="log-cards">
    <section class="cupping">
      ${section(tr('烘焙手记与风味'),'Cupping & Notes',`<button class="link" data-action="cupping">${tr('完整评分')}</button>`)}
      <div class="flavors"><div>${c.score == null ? `<span class="missing" aria-label="${tr('评分缺失')}">—</span>` : num(c.score,'',2)}<small> / 100</small></div>
        ${c.flavors.map(f=>`<span>${esc(f)}</span>`).join('') || `<span class="missing">${tr('风味缺失')}</span>`}
        <button class="link" id="quick-note">${edit}${tr('快速记一笔')}</button>
      </div>
      <div class="ratings">${ratingKeys.map(k=>`<div>${ratingLabel(getLang(), k)}<span><i style="width:${c.ratings[k]*10}%"></i></span><b>${num(c.ratings[k])}</b></div>`).join('')}</div>
      <p id="note-view" class="notes">${esc(c.notes)}</p>
      <form id="note-form" hidden>
        <textarea name="notes" rows="5" aria-label="${tr('烘焙手记')}"></textarea>
        <div class="actions"><button type="submit" class="primary">${tr('保存笔记')}</button><button class="link" type="button" id="cancel-note">${tr('取消')}</button></div>
      </form>
    </section>
    <section class="brews">
      ${section(tr('养豆与冲煮记录'),'Brew Log')}
      <ol>${brewList(r.brews)}</ol>
      <button class="link" id="append-brew">${tr('＋ 记一杯冲煮')}</button>
      ${brewForm()}
    </section>
    <section class="ledger">
      ${section(tr('豆种与阶段参数'),'Roast Ledger',settings())}
      <div id="profile">${roastProfile(r)}</div>
    </section>
  </div>`
}

export function rowColor(agtron, r) {
  if (agtron != null) return `<i style="background:${beanColor(agtron)}"></i>${num(agtron)} Agtron`
  const lastBT = r?.samples.findLast(p => p.bt != null && (r.events.drop == null || p.second <= r.events.drop))
  return num(lastBT?.bt, '°C BT')
}

export function corridorPage(list, current, active) {
  return list.map(r=>{
    const m = metrics(r), {greenWeight, roastedWeight, level} = r.roast
    const live = active === r.id
    const agtron = live ? r.samples.at(-1)?.agtron : m.dropAgtron
    const weights = greenWeight == null && roastedWeight == null ? missing() : value(greenWeight)+'→'+value(roastedWeight,'g')
    return `<div class="archive-row ${r===current?'current':''}">
      <button data-select="${r.id}" aria-current="${r===current}">
        <span class="issue-no"><span>${value(r.roast.date)} · ${esc(r.batchNo)}</span>
          <b>${rowColor(agtron,r)}</b></span>
        <span class="archive-name">${esc(r.bean.name)}</span>
        <span class="summary">${weights} · ${num(m.loss,'%')} · DTR ${num(m.dtr,'%')} · ${live?tr('实时'):value(roastLevel(getLang(),level))}</span>
        <span class="fingerprint"><canvas aria-hidden="true"></canvas><i></i></span>
      </button>
      <button class="link" data-pair="${r.id}" aria-label="${tr('对比')} ${esc(r.batchNo)}">${tr('对比')}</button>
    </div>`
  }).join('') || `<p>${tr('没有匹配的炉次')}</p>`
}

export function options(list, selected) {
  return list.map(r=>`<option value="${r.id}" ${r===selected?'selected':''}>${esc(r.batchNo)}　${esc(r.bean.name)}</option>`).join('')
}

export function comparison(list, a, b, aligned) {
  if (!a || !b) return `<p class="inner">${tr('请先添加第二炉数据')}</p>`
  return `<section class="inner">
    ${section(tr('双炉对比'),'Compare')}
    <div class="compare-tools">
      <label>A<select id="a">${options(list,a)}</select></label>
      <label>B<select id="b">${options(list,b)}</select></label>
      <div class="align">
        <button aria-pressed="${!aligned}" data-align="start">${tr('开炉对齐')}</button>
        <button aria-pressed="${aligned}" data-align="fc" ${a.events.fc&&b.events.fc?'':`disabled title="${tr('两炉均需有一爆节点')}"`}>${tr('一爆对齐')}</button>
      </div>
    </div>
    <div id="instrument"></div>
    <div class="delta"><table><caption>${tr('节点与指标差值')}</caption>
      <thead><tr><th>${tr('项目')}</th><th>${tr('A 炉')}</th><th>${tr('B 炉')}</th><th>B − A</th></tr></thead>
      <tbody>${compareRows(a,b).map(row=>`<tr>${row.map(col=>`<td>${col}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>
  </section>`
}

export function updateGitHubStatus({ configured, syncing, repo, branch, lastSync, lastResult, error }) {
  const button = document.querySelector('#cloud-sync')
  button.hidden = !configured
  button.dataset.state = syncing ? 'syncing' : error ? 'error' : 'ready'
  button.textContent = syncing ? tr('同步中…') : error ? tr('同步失败') : tr('云同步')
  button.title = error ? errorText(error) + ' · ' + tr('点击重试') : tr('立即同步到 GitHub 仓库')
  if (!document.querySelector('#gh-panel')) return
  document.querySelector('#gh-state').textContent = !configured ? tr('未配置 · 仅本机') : syncing ? tr('同步中…') : errorText(error) || lastResult || tr('已配置')
  document.querySelector('#gh-target').textContent = configured ? repo + ' · ' + branch : tr('未设置')
  document.querySelector('#gh-time').textContent = lastSync ? new Date(lastSync).toLocaleString(getLang(), {hour12:false}) : tr('尚未同步')
  document.querySelector('#gh-token').placeholder = configured ? tr('已保存 Token，留空则沿用原 Token') : 'Fine-grained personal access token'
  document.querySelector('#gh-disconnect').hidden = !configured
}

export function mcpConfig(repo, branch) {
  const server = { command:'roastloch-mcp' }
  if (repo.trim()) server.env = {
    ROASTLOCH_GITHUB_TOKEN:'<Optional for public read; required for write>',
    ROASTLOCH_GITHUB_REPO:repo.trim(),
    ROASTLOCH_GITHUB_BRANCH:branch.trim() || 'main'
  }
  return JSON.stringify({ mcpServers:{ roastloch:server } }, null, 2)
}

export function bindGitHubPanel(github, notify) {
  const form = document.querySelector('#gh-form')
  const fields = form.querySelector('fieldset')
  fields.disabled = !!github.status.submitting
  const repo = form.querySelector('#gh-repo'), branch = form.querySelector('#gh-branch')
  const token = form.querySelector('#gh-token'), auto = form.querySelector('#gh-auto')
  function guide() {
    document.querySelector('#mcp-config').textContent = mcpConfig(repo.value, branch.value)
    document.querySelector('#mcp-hint').textContent = repo.value.trim()
      ? tr('公开仓库只读时请删除 Token 行。私有仓库读取需要 Token，写入还需授予 Contents: Read and write。')
      : tr('默认只读本地静态档案。填写上方 GitHub 仓库和分支即可生成云端配置。')
  }
  repo.oninput = branch.oninput = guide
  function fill() {
    const state = github.status
    repo.value = state.repo || ''
    branch.value = state.branch || 'main'
    auto.checked = !state.configured || state.auto
    token.value = ''
    guide()
    updateGitHubStatus(state)
  }
  fill()
  form.onsubmit = async event => {
    event.preventDefault()
    const values = { repo:repo.value, branch:branch.value, token:token.value, auto:auto.checked }
    fields.disabled = github.status.submitting = true
    try {
      if (event.submitter?.id === 'gh-test') {
        const result = await github.testConfig(values)
        notify((result.private ? tr('已连接私有仓库') : tr('已连接公开仓库')) + ' · ' + result.fullName)
      } else {
        await github.saveConfig(values)
        if (form.isConnected) fill()
        else if (document.querySelector('#gh-form')) bindGitHubPanel(github, notify)
      }
    } catch (error) { notify(errorText(error.message)) }
    finally {
      github.status.submitting = false
      const active = document.querySelector('#gh-form fieldset')
      if (active) active.disabled = false
    }
  }
  form.querySelector('#gh-disconnect').onclick = async () => {
    try {
      await github.disconnect()
      fill()
    } catch (error) { notify(errorText(error.message)) }
  }
}

export function dataPage(list, r, status, local, original, hiddenCount = 0) {
  return `<section class="inner">
    ${section(tr('连接与导入'),'NEXT & Import',`<button class="outline" data-action="backup">${tr('导出全部备份 JSON')}</button>`)}
    <div class="data-grid">
      <div>
        <section id="next-panel" aria-labelledby="next-heading">
          <h3 id="next-heading">${tr('连接 NEXT 网页上位机')}</h3>
          <p>${tr('在同一浏览器中打开 RoastSee NEXT 网页上位机和 RoastLoch，实时曲线、里程碑与上位机读取的设备历史会自动保存到本机浏览器。')}</p>
          <p>${tr('Android 平板可用支持网页蓝牙的 Chrome / Edge 在上位机直连 NEXT。建议分屏打开两个页面，或收炉后点一次「同步到 RoastLoch」。')}</p>
          <dl>
            <div><dt>${tr('上位机')}</dt><dd id="next-state"></dd></div>
            <div><dt>${tr('同步通道')}</dt><dd id="next-transport"></dd></div>
            <div><dt>${tr('最近同步')}</dt><dd id="next-time"></dd></div>
            <div><dt>${tr('当前炉次')}</dt><dd id="next-count"></dd></div>
          </dl>
          <div class="actions">
            <button type="button" class="primary" id="next-open">${tr('打开 NEXT 上位机')}</button>
            <button type="button" class="outline" id="next-pull">${tr('立即拉取当前炉次')}</button>
          </div>
          <details>
            <summary>${tr('上位机地址')}</summary>
            <label for="console-url">${tr('本地调试时，请填写完整地址并用上方按钮打开。')}</label>
            <input id="console-url" type="url" autocomplete="url" spellcheck="false" aria-label="${tr('上位机地址')}" placeholder="http://127.0.0.1:8000/next_upper_computer.html">
          </details>
        </section>
        <section id="gh-panel" aria-labelledby="gh-heading">
          <h3 id="gh-heading">${tr('跨设备同步（GitHub 仓库）')}</h3>
          <dl>
            <div><dt>${tr('同步状态')}</dt><dd id="gh-state" role="status"></dd></div>
            <div><dt>${tr('目标仓库')}</dt><dd id="gh-target"></dd></div>
            <div><dt>${tr('最近同步')}</dt><dd id="gh-time"></dd></div>
          </dl>
          <form id="gh-form" autocomplete="off">
            <fieldset>
              <div class="fields">
                <label>${tr('GitHub 仓库')}<input id="gh-repo" placeholder="${tr('例如 yourname/roastlab-data')}" spellcheck="false" autocapitalize="none" required></label>
                <label>${tr('分支')}<input id="gh-branch" value="main" spellcheck="false" autocapitalize="none"></label>
                <label class="wide">GitHub Token<input id="gh-token" type="password" autocomplete="off" aria-describedby="gh-privacy"></label>
                <label class="wide"><input id="gh-auto" type="checkbox" checked>${tr('保存或收炉后自动同步')}</label>
              </div>
              <div class="actions">
                <button class="primary" type="submit" id="gh-save">${tr('保存并同步')}</button>
                <button class="outline" type="submit" id="gh-test">${tr('测试连接')}</button>
                <button class="link danger push-end" type="button" id="gh-disconnect" hidden>${tr('断开同步（清除 Token）')}</button>
              </div>
            </fieldset>
          </form>
          <p id="gh-privacy">${tr('Token 仅保存在当前浏览器的本地存储中，不随备份导出。请只在可信设备上使用。')}</p>
          <details>
            <summary>${tr('如何在电脑和平板上同步？')}</summary>
            <ol>
              <li>${tr('在 GitHub 新建专用仓库（私有或公开均可），勾选添加 README，记下仓库名和分支。')}</li>
              <li>${tr('创建 Fine-grained personal access token，仅授权这个仓库，仓库权限只需设置 Contents: Read and write。')}</li>
              <li>${tr('电脑和 Android 平板分别打开 RoastLoch，填写同一仓库、分支和 Token，点「保存并同步」。')}</li>
            </ol>
          </details>
        </section>
        <h3>${tr('导入烘焙数据')}</h3>
        <label id="dropzone">
          ${icon('M12 16V3m5 5-5-5-5 5M4 15v5h16v-5')}
          <strong>${tr('拖拽文件到这里，或点击选择')}</strong>
          <span>JSON　/　CSV　/　TSV</span>
          <input type="file" id="file" accept=".csv,.json,.tsv,.txt" aria-label="${tr('选择烘焙数据文件')}">
        </label>
        <p>${tr('NEXT Curve / Live、设备历史、简易 CSV、Artisan 温度曲线或 RoastLoch 备份。多炉文件可选炉导入。')}</p>
        <div id="pending"></div>
        <button data-action="new" class="primary">${tr('＋ 手动新建炉次')}</button>
      </div>
      <div>
        <div id="record-panel">${recordPanel(list,r,status,local,original,hiddenCount)}</div>
        <details class="mcp-guide">
          <summary>${tr('AI / MCP 接入')}</summary>
          <p>${tr('将 RoastLoch 烘焙库接入 Claude Desktop、Cursor、Antigravity 或 Codex，让 AI 帮你复盘曲线、对比两锅、整理杯测或写入冲煮记录。')}</p>
          <p>${tr('在源码目录运行 npm link 后，将以下配置加入支持 JSON 的 MCP 客户端。')}</p>
          <p id="mcp-hint"></p>
          <pre id="mcp-config" tabindex="0"></pre>
        </details>
      </div>
    </div>
  </section>`
}

export function recordPanel(list, r, status, local, original, hiddenCount = 0) {
  if (!r) return `<h3>${tr('当前炉次')}</h3><p>${tr('暂无选中炉次')}</p>${restoreArchive(hiddenCount)}`
  return `<h3>${tr('当前炉次')}</h3>
        <select id="record" aria-label="${tr('当前炉次')}">${options(list,r)}</select>
        <p id="record-info">${esc(status)}　/　${r.source === '手动录入' ? tr('手动录入') : esc(r.source)}　/　${tr('{count} 个采样点', {count:r.samples.length})}</p>
        <div class="actions">
          ${settings()}
          ${local && original ? `<button class="link" data-action="revert">${tr('撤销本机修改')}</button>` : ''}
          ${restoreArchive(hiddenCount)}
          <button class="link danger push-end" data-action="delete">${tr('删除炉次')}</button>
        </div>
        <h3>${tr('Markdown / JSON 导出')}</h3>
        <div class="actions">
          <button class="outline" data-action="copy">${tr('复制 Markdown')}</button>
          <button class="outline" data-action="md">${tr('下载 .md')}</button>
          <button class="outline" data-action="json">${tr('下载 roast-record.json')}</button>
        </div>
        <pre id="preview" tabindex="0" aria-label="${tr('Markdown 预览')}"></pre>
        <details class="cli">
          <summary>${tr('用命令行更新静态档案')}</summary>
          <p>${tr('下载当前 JSON，在源码目录运行下方命令，将文件名换成实际路径。')}${original?tr('--replace 会替换同 ID 的静态档案，请先备份。'):''}</p>
          <code>node tools/ingest_roast.mjs "${r.id}.roast-record.json"${original?' --replace':''}</code>
          <p>${tr('命令会更新静态档案和 markdown/ 下的卡片与索引。网页同步不会改写内置静态档案。')}</p>
        </details>`
}
