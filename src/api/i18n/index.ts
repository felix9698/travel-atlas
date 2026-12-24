import type { Holiday } from '../../../shared/api.ts'
import { getLanguage, registerServerWords, serverText } from '../../i18n/index.ts'
import { labels } from './defaults.ts'

registerServerWords({
  en:()=>import('./en.ts'),
  ja:()=>import('./ja.ts'),
  zh:()=>import('./zh.ts'),
  fr:()=>import('./fr.ts'),
  es:()=>import('./es.ts')
})

// Pass the previous Korean rendering (if different from the source) in koText.
// Unknown names always remain provider text. Only IDs assigned by our rules select terms.
export function holidayText(h:Holiday,koText=h.name,short=false):string {
  const language=getLanguage()
  if (language==='ko') return koText
  const names=labels.get(language)
  if (!names || !h.holidayId) return h.name
  const ids=h.holidayIds??[h.holidayId]
  if (!ids.length || !ids.every(id=>Object.hasOwn(names,id))) return h.name
  const label=ids.map(id=>names[id]).join(language==='ja'?'・':language==='zh'?'、':' / ')
  return h.computed && !short ? serverText(h.name,{messageId:'holidays.substitute',params:{label}}) : label
}
