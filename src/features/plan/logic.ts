// 계획·탐색·설정이 함께 쓰는 계산. 브라우저 API 없이 순수 함수만 둔다(tests/ui/plan.test.ts).
import { summarize } from '../../../shared/stats.ts'
import type { Documents, Kind } from '../../../shared/api.ts'
import type { DateValue, Day, Entry, Goal, ID, Money, PlanItem, Point, TravelMode, Trip, Wish } from '../../../shared/model.ts'
import { dateKey, dateText, rangeText } from '../../app/derive.ts'
import { formatDate, formatNumber, getLanguage, getLocale, type Locale } from '../../i18n/index.ts'
import { regionName } from '../../map/names.ts'
import { t } from './i18n/index.ts'

/** 지금 화면 언어의 나라 이름 */
/** 이름과 짧은 말을 나란히 이을 때의 쉼표 */
export const comma = () => ({ja:'、',zh:'，'} as Partial<Record<string,string>>)[getLanguage()] ?? ', '
export const regionText = (code:string) => regionName(code,getLanguage())
/** 여러 언어가 함께 쓰는 소수 표기. 한국어에서는 toFixed와 같다. */
export const fixed = (n:number,digits:number) => formatNumber(n,{minimumFractionDigits:digits,maximumFractionDigits:digits,useGrouping:false})

// ── 돈: 통화별 최소 단위 정수로만 더한다
export const digitsOf = (currency:string) => {
  try { return new Intl.NumberFormat('ko',{style:'currency',currency}).resolvedOptions().maximumFractionDigits ?? 2 } catch { return 2 }
}
export function minor({amount,currency}:Money) {
  const digits = digitsOf(currency), [whole,part = ''] = amount.split('.')
  const cut = part.padEnd(digits+1,'0')
  return BigInt(whole+cut.slice(0,digits))+(+cut[digits] >= 5 ? 1n : 0n)
}
export function fromMinor(value:bigint,currency:string):Money {
  const digits = digitsOf(currency), s = value.toString().padStart(digits+1,'0')
  return {amount:digits ? s.slice(0,-digits)+'.'+s.slice(-digits) : s,currency}
}
/** 통화별 소계. 처음 나온 통화 순서를 지킨다. */
export function subtotals(list:readonly (Money|undefined)[]):Money[] {
  const sums = new Map<string,bigint>()
  for (const m of list) if (m) sums.set(m.currency,(sums.get(m.currency) ?? 0n)+minor(m))
  return [...sums].map(([currency,v])=>fromMinor(v,currency))
}
export type RateRow = {base:string,quote:string,rate:number,date:Day}
/** rates는 base 1단위당 quote다. quote 통화의 금액을 base로 바꾸려면 나눈다. 환율이 없으면 undefined. */
export function convert(m:Money,to:string,rates:readonly RateRow[]):Money|undefined {
  if (m.currency === to) return m
  const row = rates.find(r=>r.base === to && r.quote === m.currency)
  if (!row || !(row.rate > 0)) return
  const [a,x] = exact(m.amount), [b,y] = exact(row.rate), up = a*10n**BigInt(y+digitsOf(to)), down = b*10n**BigInt(x)
  return down > 0n ? fromMinor((up*2n+down)/(down*2n),to) : undefined
}
/** 소수를 정수와 자릿수로. 반올림 경계에서 이진 소수 오차가 나지 않는다. */
function exact(v:string|number):[bigint,number] {
  const [head,e = '0'] = String(v).split('e'), [whole,part = ''] = head.split('.'), digits = part.length-Number(e)
  return digits < 0 ? [BigInt(whole+part)*10n**BigInt(-digits),0] : [BigInt(whole+part),digits]
}
/** 쓴 환율마다의 기준일. 날짜가 모두 같으면 하나로, 다르면 통화별로 적는다. */
export function rateDates(rates:readonly RateRow[],used:readonly string[]) {
  const rows = rates.filter(r=>used.includes(r.quote)), days = [...new Set(rows.map(r=>r.date))], text = (day:Day) => korean() ? day : formatDate({precision:'day',value:day})
  return days.length < 2 ? days[0] ? text(days[0]) : '' : rows.map(r=>`${r.quote} ${text(r.date)}`).join(comma())
}
/** 모두 바꿀 수 있을 때만 합계를 만든다. 하나라도 빠지면 missing에 남기고 합치지 않는다. */
export function convertAll(list:readonly Money[],to:string,rates:readonly RateRow[]) {
  const rows = list.map(m=>convert(m,to,rates)), missing = list.filter((_,i)=>!rows[i]).map(m=>m.currency)
  return {total:missing.length ? undefined : subtotals(rows)[0] ?? {amount:'0',currency:to},missing}
}
export function moneyText({amount,currency}:Money) {
  const huge = amount.length > 300, digits = !huge && /\.\d*[1-9]/.test(amount) ? digitsOf(currency) : 0
  try { return new Intl.NumberFormat(getLocale(),{style:'currency',currency,minimumFractionDigits:digits,maximumFractionDigits:digits}).format(huge ? BigInt(amount.split('.')[0]) : amount as unknown as number) } // 문자열은 308자리를 넘으면 ∞가 된다. 그만큼 큰 금액은 소수를 버린다
  catch { return `${amount} ${currency}` }
}
/** 달력 칸처럼 좁은 곳: 312,400원 → 31.2만. 다른 언어는 그 언어의 줄임(312K)을 쓴다. */
export function shortMoney(value:number,currency:string) {
  const big = ['KRW','JPY','VND','IDR'].includes(currency) && value >= 10000
  if (big && getLanguage() === 'ko') return formatNumber(value/10000,{maximumFractionDigits:value < 1e6 ? 1 : 0})+'만'
  return formatNumber(value,big ? {notation:'compact',maximumSignificantDigits:3} : {maximumFractionDigits:0})
}
/** 정수부에 받을 자릿수 */
export const moneyDigits = 15
/** 쓰는 중인 금액. locale은 글자를 치기 시작한 지역이다. 없으면 저장된 십진 문자열이다. */
export type MoneyDraft = {amount:string,currency:string,locale?:Locale}
/** 그 지역의 자릿수 구분과 소수점. 프랑스어의 좁은 공백은 보통 공백으로 모은다. */
const marks = (locale:Locale) => {
  const parts = new Intl.NumberFormat(locale).formatToParts(1234567.5), of = (type:string) => parts.find(p=>p.type === type)!.value.normalize('NFKC')
  return {group:of('group'),point:of('decimal')}
}
/** 전각 숫자와 갖가지 공백을 보통 글자로 */
const plain = (amount:string) => amount.normalize('NFKC').trim()
const localeOf = (d:MoneyDraft):Locale => d.locale ?? 'en-US'
/** 입력한 글자를 십진 문자열로. 구분 문자는 세 자리마다 있거나 아예 없어야 한다. '12,50'을 1250으로 읽지 않는다. */
function decimalOf(d:MoneyDraft) {
  const {group,point} = marks(localeOf(d)), [whole,part,...more] = plain(d.amount).split(point), ok = /^\d+$/
  const bare = [group,' '].map(g=>whole.split(g)).find(w=>w.length === 1 ? ok.test(w[0]) : /^\d{1,3}$/.test(w[0]) && w.slice(1).every(x=>/^\d{3}$/.test(x)))
  return bare && !more.length && (part === undefined || ok.test(part)) ? bare.join('')+(part === undefined ? '' : '.'+part) : undefined
}
/** 소수점 앞에 적은 숫자의 수. 자릿수를 넘는 입력을 막는 데 쓴다. */
export const wholeDigits = (d:MoneyDraft) => plain(d.amount).split(marks(localeOf(d)).point)[0].replace(/\D/g,'').length
/** 입력칸에 보일 글자. 저장된 값은 소수점만 지금 지역의 것으로 바꾼다. */
export const draftText = (d:MoneyDraft) => d.locale ? d.amount : d.amount.replace('.',marks(getLocale()).point)
/** 입력칸을 떠날 때 자릿수를 끊어 적는다. 읽을 수 없으면 쓴 그대로 둔다. */
export function tidyMoney(d:MoneyDraft):MoneyDraft {
  const text = decimalOf(d), locale = d.locale ?? getLocale()
  if (!text) return d
  const [a,b] = text.split('.')
  return {...d,locale,amount:BigInt(a).toLocaleString(locale)+(b ? marks(locale).point+b : '')}
}
/** 입력값 → 저장값. 빈 칸은 값 없음, 잘못된 값은 설명을 돌려준다. */
export function readMoney(d:MoneyDraft):{money?:Money,error?:string} {
  const {currency} = d
  if (!plain(d.amount)) return {}
  const text = decimalOf(d), digits = digitsOf(currency)
  if (!text) return {error:t('money.notNumber',{example:new Intl.NumberFormat(localeOf(d),{minimumFractionDigits:digits,maximumFractionDigits:digits}).format(12345.5)})}
  const [whole,part] = text.split('.')
  if (whole.replace(/^0+/,'').length > moneyDigits) return {error:t('money.tooLong',{n:moneyDigits})}
  if (part && part.replace(/0+$/,'').length > digits) return {error:digits ? t('money.tooFine',{n:digits}) : t('money.noFraction')}
  return {money:{amount:text.replace(/^0+(?=\d)/,''),currency}}
}

// ── 날짜
export const dayMs = 86400000
export const addDays = (day:Day,n:number) => new Date(Date.parse(day)+n*dayMs).toISOString().slice(0,10)
export const daysBetween = (a:Day,b:Day) => Math.round((Date.parse(b)-Date.parse(a))/dayMs)
const inWords = (day:Day,options:Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(getLocale(),{...options,timeZone:'UTC'}).format(new Date(day)), korean = () => getLanguage() === 'ko'
const week = ['일','월','화','수','목','금','토']
/** 요일 한 마디. fr·es의 약어 마침표는 뗀다. */
export const weekday = (day:Day) => korean() ? week[new Date(day).getUTCDay()] : inWords(day,{weekday:'short'}).replace('.','')
export const dayMonth = (day:Day) => korean() ? `${+day.slice(5,7)}. ${+day.slice(8)}.` : inWords(day,{month:'short',day:'numeric'})
export const dayLabel = (day:Day) => korean() ? `${dayMonth(day)} ${weekday(day)}` : inWords(day,{month:'short',day:'numeric',weekday:'short'})
/** 달을 문장에 넣는 인수. 한국어 사전은 n을, 다른 언어는 이름을 쓴다. */
export const monthOf = (n:number) => ({n,month:inWords(`2024-${String(n).padStart(2,'0')}-01`,{month:'long'})})
/** 달을 짧게 늘어놓을 때 */
export const monthShort = (n:number) => korean() ? t('unit.month',monthOf(n)) : inWords(`2024-${String(n).padStart(2,'0')}-01`,{month:'short'})
const dayOf = (d?:DateValue) => d?.precision === 'day' ? d.value : undefined
export const valueOf = (d:DateValue) => d.precision === 'unknown' ? '' : d.value
/** 끝이 시작보다 이른지. 한쪽이 달이나 해까지만 알면 둘 다 아는 데까지만 견주고, 모르면 막지 않는다. */
export const backward = (start:string,end:string) => { const n = Math.min(start.length,end.length); return start.slice(0,n) > end.slice(0,n) }
/** 출발일이 하루까지 정해졌을 때만 센다. */
export function dday(trip:Pick<Trip,'start'|'end'>,today:Day) {
  const start = dayOf(trip.start), end = dayOf(trip.end)
  if (!start) return
  const n = daysBetween(today,start)
  if (n > 0) return {text:t('dday.before',{n}),days:n}
  if (n === 0) return {text:t('dday.today'),days:0}
  if (end && today <= end) return {text:t('dday.during',{n:1-n}),days:n}
  return {text:t('dday.past'),days:n}
}

// ── 일정
/** 여행 기간과 일정의 날짜를 합친 날들. 기간이 길면 항목이 있는 날만 보인다. */
export function tripDays(trip:Trip):Day[] {
  const days = new Set(trip.plan.flatMap(p=>dayOf(p.when.date) ?? [])), a = dayOf(trip.start), b = dayOf(trip.end)
  if (a) days.add(a)
  if (b) days.add(b)
  if (a && b && a <= b && daysBetween(a,b) < 45) for (let d = a;d <= b;d = addDays(d,1)) days.add(d)
  return [...days].sort()
}
export const itemsOn = (plan:readonly PlanItem[],day:Day|null) => plan.filter(p=>(dayOf(p.when.date) ?? null) === day)
/** 일정을 그 날의 before 앞(없으면 그 날의 끝)으로 옮긴다. 배열 순서가 곧 일정 순서다. day가 null이면 미정. */
export function moveItem(plan:readonly PlanItem[],id:ID,day:Day|null,before?:ID|null):PlanItem[] {
  const item = plan.find(p=>p.id === id)
  if (!item || before === id) return [...plan]
  const was = dayOf(item.when.date)
  let next:PlanItem = item
  if ((was ?? null) !== day) {
    const {time,...when} = item.when
    // 미정으로 보내면 시각도 비운다. 끝나는 날은 같은 간격으로 따라간다.
    next = {...item,when:day ? {...when,date:{precision:'day',value:day},...(time && {time})} : {...when,date:{precision:'unknown'}}}
    const end = dayOf(item.end?.date)
    if (item.end && day && was && end) next.end = {...item.end,date:{precision:'day',value:addDays(day,daysBetween(was,end))}}
    else if (!day) delete next.end
  }
  const rest = plan.filter(p=>p.id !== id)
  let at = before ? rest.findIndex(p=>p.id === before) : -1
  if (at < 0) {
    // 그 날의 마지막 다음, 그 날이 비었으면 더 이른 날들의 다음. 미정은 맨 뒤.
    at = day ? rest.findLastIndex(p=>{ const d = dayOf(p.when.date); return !!d && d <= day })+1 : rest.length
  }
  return [...rest.slice(0,at),next,...rest.slice(at)]
}
/** 같은 날 안에서 한 칸 위·아래로 갈 때 바로 뒤에 올 일정. 더 갈 곳이 없으면 undefined, 맨 끝이면 null. */
export function nudgeTo(plan:readonly PlanItem[],id:ID,by:-1|1):ID|null|undefined {
  const day = dayOf(plan.find(p=>p.id === id)?.when.date) ?? null, row = itemsOn(plan,day), at = row.findIndex(p=>p.id === id)
  return at < 0 || at+by < 0 || at+by >= row.length ? undefined : by < 0 ? row[at-1].id : row[at+2]?.id ?? null
}
/** 일정 하나를 was에 있던 날짜와 자리로. 지워졌으면 되살린다. 다른 일정과 그 뒤에 바뀐 필드는 그대로 둔다. */
export function putBack(plan:readonly PlanItem[],was:readonly PlanItem[],id:ID):PlanItem[] {
  const old = was.find(p=>p.id === id), now = plan.find(p=>p.id === id)
  if (!old) return plan.filter(p=>p.id !== id)
  const {end:_,...rest} = now ?? old, next:PlanItem = {...rest,when:old.when,...(old.end && {end:old.end})}
  const others = plan.filter(p=>p.id !== id), after = was.slice(was.indexOf(old)+1).find(p=>others.some(o=>o.id === p.id)), at = after ? others.findIndex(p=>p.id === after.id) : others.length
  return [...others.slice(0,at),next,...others.slice(at)]
}
/** first에서 mine으로 바뀐 필드만 now에 옮긴다. 손대지 않은 필드는 now의 것을 지킨다. */
export function touched<T extends object>(now:T,first:T,mine:T):T {
  const out = {...now} as Record<string,unknown>, a = first as Record<string,unknown>, b = mine as Record<string,unknown>
  for (const k of new Set([...Object.keys(a),...Object.keys(b)])) if (a[k] !== b[k] && !sameData(a[k],b[k])) { if (b[k] === undefined) delete out[k]; else out[k] = b[k] }
  return out as T
}
const rad = Math.PI/180
export function distanceKm(a:Point,b:Point) {
  const h = Math.sin((b.lat-a.lat)*rad/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lng-a.lng)*rad/2)**2
  return 12742*Math.asin(Math.sqrt(Math.min(1,h)))
}
/** 날짜가 정해진 장소를 순서대로 이은 직선거리 */
export function planKm(trip:Trip) {
  const at = new Map(trip.places.map(p=>[p.id,p.position]))
  let from:Point|undefined, km = 0
  for (const p of trip.plan) {
    if (!p.placeId || p.when.date.precision !== 'day') continue
    const to = at.get(p.placeId)
    if (from && to) km += distanceKm(from,to)
    from = to
  }
  return km
}
export const kmNumber = (km:number) => km < 10 ? fixed(km,1) : formatNumber(Math.round(km))
export const kmText = (km:number) => t('unit.km',{n:kmNumber(km)})

// ── 희망과 목표
export type WishState = 'open'|'planned'|'fulfilled'
/** 희망 → 일정 → 연결된 방문이 있을 때만 실현이다. */
export function wishStates(wishes:readonly Wish[],trips:readonly Trip[]) {
  const done = summarize(trips).fulfilledWishIds
  const planned = new Map(trips.filter(t=>t.phase === 'planning' || t.phase === 'active').flatMap(t=>t.plan.flatMap(p=>p.wishId ? [[p.wishId,t.id] as const] : [])))
  return new Map(wishes.map(w=>[w.id,{state:(done.has(w.id) ? 'fulfilled' : planned.has(w.id) ? 'planned' : 'open') as WishState,tripId:planned.get(w.id)}]))
}
export type Evidence = {key:string,label:string,date:DateValue,year?:number,trip:Trip,entry:Entry,count:number}
/** 숫자를 만든 기록. 기록 한 건짜리 여행을 같은 집계 함수에 넣어 기여 여부를 판정하므로 규칙이 갈라지지 않는다. */
export function goalEvidence(goal:Goal,trips:readonly Trip[],wishes:readonly Wish[] = []):Evidence[] {
  if (goal.metric === 'manual') return []
  const rows = new Map<string,Evidence>(), titles = new Map(wishes.map(w=>[w.id,w.title]))
  for (const trip of trips) for (const entry of trip.entries) {
    const one = summarize([{...trip,entries:[entry]}],goal)
    const keys = goal.metric === 'wishes' ? [...one.fulfilledWishIds].filter(id=>goal.wishIds.includes(id)) : goal.metric === 'regions' ? [...one.regions] : [...one.days]
    for (const key of keys) {
      const was = rows.get(key), k = dateKey(entry.when.date), older = !was || (k && (!dateKey(was.date) || k < dateKey(was.date)))
      const label = goal.metric === 'regions' ? regionText(key) : goal.metric === 'recordedDays' ? dateText({precision:'day',value:key})
        : titles.get(key) ?? trip.plan.find(p=>p.wishId === key)?.title ?? t('line.wish')
      if (older) rows.set(key,{key,label,date:entry.when.date,year:k ? +k.slice(0,4) : undefined,trip,entry,count:(was?.count ?? 0)+1})
      else was!.count++
    }
  }
  return [...rows.values()].sort((a,b)=>(dateKey(a.date) || '9') < (dateKey(b.date) || '9') ? -1 : 1)
}

// ── 자료를 사람이 읽는 줄로. 이력 미리보기와 충돌 비교가 함께 쓴다.
export type Line = {label:string,value:string}
export const travelModes:readonly TravelMode[] = ['flight','rail','road','walk','ship','other']
export const modeName = (v:TravelMode) => t(`mode.${v}`)
export const itemName = (v:PlanItem['kind']) => t(`kind.${v}`)
export const phaseName = (v:Trip['phase']) => t(`phase.${v}`)
export const priorityName = (v:Wish['priority']) => t(`priority.${v}`)
const line = (label:string,value?:string|false|null):Line[] => value ? [{label,value}] : []
const pos = (p?:Point) => p && `${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}`
export function describe<K extends Kind>(kind:K,data:Documents[K]):Line[] {
  if (kind === 'wishes') {
    const w = data as Wish
    return [...line(t('line.title'),w.title),...line(t('line.region'),w.region && regionText(w.region)),...line(t('line.position'),pos(w.position)),...line(t('line.months'),w.months.map(monthShort).join(' ')),
      ...line(t('line.reason'),w.reason),...line(t('wish.priority'),priorityName(w.priority)),...line(t('line.airports'),w.airports.join(' ')),...line(t('wish.budget'),w.budget && moneyText(w.budget))]
  }
  if (kind === 'goals') {
    const g = data as Goal
    return [...line(t('line.title'),g.title),...line(t('goal.basis'),t(({regions:'line.regions',recordedDays:'goal.days',wishes:'goal.wishes',manual:'goal.manual'} as const)[g.metric])),
      ...line(t('line.target'),g.metric === 'manual' ? t(g.done ? 'line.done' : 'line.notDone') : String(g.target)),...line(t('goal.wishes'),g.metric === 'wishes' && t('unit.places',{n:g.wishIds.length})),...line(t('line.period'),(g.start || g.end) && `${g.start ?? ''} ~ ${g.end ?? ''}`)]
  }
  const trip = data as Trip, places = new Map(trip.places.map(p=>[p.id,p.name]))
  return [...line(t('line.title'),trip.title),...line(t('line.phase'),phaseName(trip.phase)),...line(t('line.period'),rangeText(trip.start,trip.end)),...line(t('line.tags'),trip.tags.join(' ')),...line(t('wish.budget'),trip.budget && moneyText(trip.budget)),
    ...trip.places.flatMap(p=>line(t('kind.place'),[p.name,p.region && regionText(p.region),pos(p.position)].filter(Boolean).join(comma()))),
    ...trip.entries.flatMap(e=>line(t('line.entry',{date:dateText(e.when.date)}),[e.placeId && places.get(e.placeId),e.title,e.text,e.photos.length && t('line.photos',{n:e.photos.length})].filter(Boolean).join(' · ') || t('line.emptyEntry'))),
    ...trip.plan.flatMap(p=>line(t('line.item',{date:dateText(p.when.date)}),[itemName(p.kind),p.title,p.when.time,p.end && t('line.until',{when:[dateText(p.end.date),p.end.time,p.end.zone].filter(Boolean).join(' ')}),p.estimate && moneyText(p.estimate),p.checked && t('line.checked'),p.note].filter(Boolean).join(' · ')))]
}
/** 줄로는 같아 보이지만 본문이 다를 때 무엇이 다른지. 같으면 undefined. */
export function hiddenDiff(kind:Kind,a:Documents[Kind],b:Documents[Kind]) {
  if (sameData(a,b)) return
  const why:string[] = []
  if (kind === 'trips') {
    const x = a as Trip, y = b as Trip, order = (l:readonly {id:ID}[]) => l.map(v=>v.id).join(), set = (l:readonly {id:ID}[]) => l.map(v=>v.id).sort().join(), photos = (t:Trip) => t.entries.map(e=>e.id+e.photos.map(p=>p.hash)).sort().join()
    for (const [name,k] of [['line.itemOrder','plan'],['line.entryOrder','entries'],['line.placeOrder','places']] as const) if (order(x[k]) !== order(y[k]) && set(x[k]) === set(y[k])) why.push(t(name))
    if (photos(x) !== photos(y)) why.push(t('line.photo'))
  } else if (kind === 'goals' && 'wishIds' in a && 'wishIds' in b && !sameData(a.wishIds,b.wishIds)) why.push(t('goal.wishes'))
  return why.join(comma()) || t('common.detail')
}
/** 두 판에서 서로 다른 줄만 */
export function diffLines(a:readonly Line[],b:readonly Line[]) {
  const id = (l:Line) => l.label+'\u0000'+l.value
  const take = (from:readonly Line[],other:readonly Line[]) => {
    const left = new Map<string,number>()
    for (const l of other) left.set(id(l),(left.get(id(l)) ?? 0)+1)
    return from.filter(l=>{ const n = left.get(id(l)) ?? 0; if (n) left.set(id(l),n-1); return !n })
  }
  return {onlyA:take(a,b),onlyB:take(b,a)}
}
/** 키 순서와 무관한 같음 비교. 응답을 잃은 저장이 실제로 됐는지 확인할 때 쓴다. */
export function sameData(a:unknown,b:unknown):boolean {
  const flat = (v:unknown):unknown => Array.isArray(v) ? v.map(flat) : v && typeof v === 'object'
    ? Object.fromEntries(Object.entries(v).filter(([,x])=>x !== undefined).sort(([x],[y])=>x < y ? -1 : 1).map(([k,x])=>[k,flat(x)])) : v
  return JSON.stringify(flat(a)) === JSON.stringify(flat(b))
}
