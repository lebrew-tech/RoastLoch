import { t } from '../shared/i18n.mjs'

let lang = 'zh'
export const setLang = value => { lang = value }
export const getLang = () => lang
export const tr = (key, vars) => t(lang, key, vars)

export function errorText(message) {
  const row = /^第 (\d+) 行采样与表头列数不符$/.exec(message)
  return row ? tr('第 {row} 行采样与表头列数不符', {row:row[1]}) : tr(message)
}
