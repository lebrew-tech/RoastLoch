import { normalizeRecord, ratingKeys } from '../shared/record.mjs'
import { checkEvents } from './almanac.js'

export const esc = value => String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;')
  .replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')

function field(name, title, value, type='text', attrs='') {
  return `<label>${title}<input name="${name}" type="${type}" value="${esc(value)}" ${attrs}></label>`
}
function number(name, title, value='', range='') {
  return field(name, title, value, 'number', 'step="any" ' + range)
}
function notes(name, title, value) {
  return `<label class="wide">${title}<textarea rows="4" name="${name}">${esc(value)}</textarea></label>`
}

export function editForm(r) {
  const {bean:b,roast:p,events:e,cupping:c} = r
  return `<form id="editor">
    <h3>豆种与批次</h3>
    <div class="fields">
      ${field('batchNo','炉号',r.batchNo,'text','required')}
      ${field('roast.date','烘焙日期',p.date,'date')}
      ${field('bean.name','豆名',b.name,'text','required')}
      ${field('bean.english','英文产区 / 庄园',b.english)}
      ${field('bean.origin','产地',b.origin)}
      ${field('bean.estate','庄园',b.estate)}
      ${field('bean.variety','品种',b.variety)}
      ${field('bean.process','处理法',b.process)}
      ${field('bean.altitude','海拔 (m)',b.altitude)}
      ${field('roast.level','烘焙度',p.level)}
    </div>
    <h3>烘焙参数</h3>
    <div class="fields">
      ${field('roast.machine','烘豆机',p.machine)}
      ${number('roast.chargeTemp','入豆温 (°C)',p.chargeTemp)}
      ${number('roast.greenWeight','生重 (g)',p.greenWeight,'min="0.001"')}
      ${number('roast.roastedWeight','熟重 (g)',p.roastedWeight,'min="0.001"')}
      ${number('events.yellow','黄点 (秒)',e.yellow,'min="0.001"')}
      ${number('events.fc','一爆 (秒)',e.fc,'min="0.001"')}
      ${number('events.sc','二爆 (秒)',e.sc,'min="0.001"')}
      ${number('events.drop','下豆 (秒)',e.drop,'min="0.001"')}
      ${number('roast.dropAgtron','下豆 Agtron',p.dropAgtron,'min="0.001" max="300" placeholder="默认取下豆时的采样值"')}
    </div>
    <h3 id="cupping-title">风味手记</h3>
    <div class="fields">
      ${number('cupping.score','杯测总分 / 100',c.score,'min="0" max="100"')}
      ${field('cupping.flavors','风味词（用逗号隔开）',c.flavors.join('，'))}
      ${ratingKeys.map(k=>number('ratings.'+k,k+' / 10',c.ratings[k],'min="0" max="10"')).join('')}
      ${notes('cupping.notes','杯测手记',c.notes)}
    </div>
    <div class="actions sticky"><button class="primary" type="submit">保存到本机浏览器</button>
      <button class="outline" type="button" data-close>取消</button></div>
  </form>`
}

export function editedRecord(base, form) {
  const r = { ...base, bean:{...base.bean}, roast:{...base.roast}, events:{...base.events},
    cupping:{...base.cupping}, updatedAt:new Date().toISOString() }
  const ratings = {}
  for (const [key, value] of form) {
    const [group, name] = key.split('.')
    if (group === 'batchNo') r.batchNo = value.trim()
    else if (group === 'ratings') ratings[name] = value
    else r[group][name] = value
  }
  if (!r.bean.name.trim() || !r.batchNo) throw Error('请填写豆名和炉号')
  r.cupping.ratings = ratings
  const record = normalizeRecord(r)
  checkEvents(record.events)
  return record
}

export function brewForm() {
  return `<form id="brew" hidden>
    <div class="fields">
      ${field('day','养豆天数','','number','required min="0" step="1"')}
      ${field('method','冲煮方式','','text','required placeholder="V60 手冲"')}
      ${field('ratio','粉水比','','text','placeholder="1:16"')}
      ${number('temp','水温 (°C)','','min="0" max="110"')}
      ${number('tds','浓度 TDS (%)','','min="0" max="100"')}
      ${number('ey','萃取率 EY (%)','','min="0" max="100"')}
      ${notes('notes','冲煮评价','')}
    </div>
    <div class="actions"><button type="submit" class="primary">保存冲煮记录</button>
    <button type="button" class="link" id="cancel-brew">取消</button></div>
  </form>`
}

