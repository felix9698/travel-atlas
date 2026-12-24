// 날짜·숫자·통화 표기와 복수형. 인수로 받지 않으면 지금 화면의 언어를 쓴다.
import type { DateValue } from '../../shared/model.ts'
import { getLocale, type Language, type Locale } from './index.ts'

type Known = Exclude<DateValue,{precision:'unknown'}>
const parts = {year:{year:'numeric'},month:{year:'numeric',month:'long'},day:{year:'numeric',month:'short',day:'numeric'}} as const satisfies Record<Known['precision'],Intl.DateTimeFormatOptions>
// 날짜만 있는 값은 시간대와 무관하다. UTC로 읽고 UTC로 쓴다.
const format = (precision:Known['precision']) => new Intl.DateTimeFormat(getLocale(),{...parts[precision],timeZone:'UTC'})
/** 아는 만큼만 쓴다. 연도만 알면 연도만. */
export function formatDate(d:Known) {
  if (getLocale() !== 'ko-KR') return format(d.precision).format(new Date(d.value))
  const [y,m,day] = d.value.split('-').map(Number)
  return d.precision === 'year' ? `${y}년` : d.precision === 'month' ? `${y}년 ${m}월` : `${y}. ${m}. ${day}.`
}
export function formatRange(a:Known,b:Known) {
  const from = formatDate(a), to = formatDate(b)
  if (from === to) return from
  if (getLocale() !== 'ko-KR') return a.precision === b.precision && a.value < b.value ? format(a.precision).formatRange(new Date(a.value),new Date(b.value)) : `${from} – ${to}`
  if (a.precision === 'day' && b.precision === 'day' && a.value.slice(0,4) === b.value.slice(0,4)) return `${from} ~ ${to.replace(/^\d+\. /,'')}`
  return `${from} ~ ${to}`
}
/** 순간(ISO 시각). 보는 사람의 시간대로 쓴다. */
export const formatTime = (iso:string,options:Intl.DateTimeFormatOptions) => new Date(iso).toLocaleString(getLocale(),options)
export const formatNumber = (n:number|bigint,options?:Intl.NumberFormatOptions) => new Intl.NumberFormat(getLocale(),options).format(n)
/** amount는 저장 형식의 십진 문자열이어도 된다(자릿수를 잃지 않는다). 모르는 통화 코드는 RangeError다. */
export const formatMoney = (amount:string|number|bigint,currency:string,options?:Intl.NumberFormatOptions) =>
  new Intl.NumberFormat(getLocale(),{style:'currency',currency,...options}).format(amount as Intl.StringNumericLiteral)
/** 달력의 첫 칸. 0 일요일, 1 월요일 */
export const weekStart = (locale:Locale = getLocale()):0|1 => locale === 'zh-CN' || locale === 'fr-FR' || locale === 'es-ES' ? 1 : 0
/** 번역 사전 안에서 쓴다: plural('en',n,{one:'day',other:'days'}). 없는 갈래는 other로 간다. */
export const plural = (language:Language,n:number,forms:Partial<Record<Intl.LDMLPluralRule,string>>&{other:string}) => forms[new Intl.PluralRules(language).select(n)] ?? forms.other
