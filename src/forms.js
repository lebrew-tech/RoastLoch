import { tr, getLang } from './lang.js'
import { ratingLabel } from '../shared/i18n.mjs'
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

export function editForm(r, { canDelete = false } = {}) {
  const {bean:b,roast:p,events:e,cupping:c} = r
  const remove = canDelete ? `<button class="link danger push-end" type="button" data-action="delete">${tr('删除炉次')}</button>` : ''
  return `<form id="editor">
    <h3>${tr('豆种与批次')}</h3>
    <div class="fields">
      ${field('batchNo',tr('炉号'),r.batchNo,'text','required')}
      ${field('roast.date',tr('烘焙日期'),p.date,'date')}
      ${field('bean.name',tr('豆名'),b.name,'text','required')}
      ${field('bean.english',tr('英文产区 / 庄园'),b.english)}
      ${field('bean.origin',tr('产地'),b.origin)}
      ${field('bean.estate',tr('庄园'),b.estate)}
      ${field('bean.variety',tr('品种'),b.variety)}
      ${field('bean.process',tr('处理法'),b.process)}
      ${field('bean.altitude',tr('海拔 (m)'),b.altitude)}
      ${field('roast.level',tr('烘焙度'),p.level)}
    </div>
    <h3>${tr('烘焙参数')}</h3>
    <div class="fields">
      ${field('roast.machine',tr('烘豆机'),p.machine)}
      ${number('roast.chargeTemp',tr('入豆温 (°C)'),p.chargeTemp)}
      ${number('roast.greenWeight',tr('生重 (g)'),p.greenWeight,'min="0.001"')}
      ${number('roast.roastedWeight',tr('熟重 (g)'),p.roastedWeight,'min="0.001"')}
      ${number('events.tp',tr('回温 (秒)'),e.tp,'min="0.001"')}
      ${number('events.yellow',tr('黄点 (秒)'),e.yellow,'min="0.001"')}
      ${number('events.fc',tr('一爆 (秒)'),e.fc,'min="0.001"')}
      ${number('events.sc',tr('二爆 (秒)'),e.sc,'min="0.001"')}
      ${number('events.drop',tr('下豆 (秒)'),e.drop,'min="0.001"')}
      ${number('roast.dropAgtron',tr('下豆 Agtron'),p.dropAgtron,`min="0.001" max="300" placeholder="${tr('默认取下豆时的采样值')}"`)}
    </div>
    <h3 id="cupping-title">${tr('风味手记')}</h3>
    <div class="fields">
      ${number('cupping.score',tr('杯测总分 / 100'),c.score,'min="0" max="100"')}
      ${field('cupping.flavors',tr('风味词（用逗号隔开）'),c.flavors.join(getLang() === 'en' ? ', ' : '，'))}
      ${ratingKeys.map(k=>number('ratings.'+k,ratingLabel(getLang(), k)+' / 10',c.ratings[k],'min="0" max="10"')).join('')}
      ${notes('cupping.notes',tr('杯测手记'),c.notes)}
    </div>
    <div class="actions sticky"><button class="primary" type="submit">${tr('保存到本机浏览器')}</button>
      <button class="outline" type="button" data-close>${tr('取消')}</button>${remove}</div>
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
  if (!r.bean.name.trim() || !r.batchNo) throw Error(tr('请填写豆名和炉号'))
  r.cupping.ratings = ratings
  const record = normalizeRecord(r)
  checkEvents(record.events)
  return record
}

export function brewForm() {
  return `<form id="brew" hidden>
    <div class="fields">
      ${field('day',tr('养豆天数'),'','number','required min="0" step="1"')}
      ${field('method',tr('冲煮方式'),'','text',`required placeholder="${tr('V60 手冲')}"`)}
      ${field('ratio',tr('粉水比'),'','text','placeholder="1:16"')}
      ${number('temp',tr('水温 (°C)'),'','min="0" max="110"')}
      ${number('tds',tr('浓度 TDS (%)'),'','min="0" max="100"')}
      ${number('ey',tr('萃取率 EY (%)'),'','min="0" max="100"')}
      ${notes('notes',tr('冲煮评价'),'')}
    </div>
    <div class="actions"><button type="submit" class="primary">${tr('保存冲煮记录')}</button>
    <button type="button" class="link" id="cancel-brew">${tr('取消')}</button></div>
  </form>`
}

