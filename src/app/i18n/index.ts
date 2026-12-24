import { dictionary, getLanguage, getLocale } from '../../i18n/index.ts'
import type { Language } from '../../i18n/index.ts'
import { regionName } from '../../map/names.ts'
import { ko } from './ko.ts'

export const t = dictionary(ko,{en:()=>import('./en.ts'),ja:()=>import('./ja.ts'),zh:()=>import('./zh.ts'),fr:()=>import('./fr.ts'),es:()=>import('./es.ts')})
/** 나라·지역 이름을 지금 언어로 */
export const regionText = (code:string) => regionName(code,getLanguage())
/** 밖에 물은 언어의 이름. 한국어 화면에서 한국어로 물은 것은 밝히지 않는다. */
export const askedIn = (language?:Language) => language && (language !== 'ko' || getLanguage() !== 'ko') ? new Intl.DisplayNames(getLocale(),{type:'language'}).of(language)! : ''
/** 한국어 문장을 값의 앞뒤에서 글자 마디로 나눈다. 보이는 글은 같고, DOM이 사전을 두기 전과 같아 기준 화면과 그대로 견줄 수 있다. */
export function cut(text:string,...values:(string|number)[]):string[] {
  if (getLanguage() !== 'ko') return [text]
  const out:string[] = []
  for (const v of values.map(String)) { const i = text.indexOf(v); if (i >= 0 && v) { out.push(text.slice(0,i),v); text = text.slice(i+v.length) } }
  return [...out,text].filter(Boolean)
}
/** 있는 것만 그 언어의 쉼표로 잇는다 */
export const listed = (...parts:unknown[]) => parts.filter(Boolean).join(t('list.sep'))
