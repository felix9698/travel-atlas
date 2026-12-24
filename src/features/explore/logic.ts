// 탐색의 계산. 브라우저 API 없이 순수 함수만 둔다(tests/ui/explore.test.ts).
import type { Day, FareBase, FareDay, FareQuery, Holiday, HolidayWindow, Money, Offer, Point, Position, Region, SourceMeta, Language} from '../../../shared/index.ts'
import { identifyHoliday } from '../../../shared/index.ts'
import { holidayText } from '../../api/i18n/index.ts'
import { formatDate, getLanguage, getLocale, weekStart } from '../../i18n/index.ts'
import { t } from './i18n/index.ts'
import { comma, addDays, dayLabel, daysBetween, fromMinor, minor } from '../plan/logic.ts'

export type Target = {name:string,region?:Region,point?:Point,zone?:string,airport:string,
  /** 외부 문서를 찾을 때 쓸 공개 지명. 사용자가 지은 이름은 넣지 않는다. */
  page?:string
  /** page가 적힌 말. 그 말의 위키에만 이 이름으로 묻는다. */
  tongue?:Language
  /** 희망에서 온 곳이면 그 희망 */
  wishId?:string}
export type Cond = {origin:string,to:Target,tripType:FareBase['tripType'],outbound:Day,back:Day,adults:number,cabin:FareBase['cabin'],directOnly:boolean}
export const cabins:readonly FareBase['cabin'][] = ['economy','premium','business','first']
export const cabinName = (cabin:FareBase['cabin']) => t(`cabin.${cabin}`)
/** 이름이 적힌 말. 번들 지명에는 로마자뿐인 것이 섞여 있어 그것은 영어로 본다. */
export const tongueOf = (name:string,language:Language):Language => ['ko','ja','zh'].includes(language) && !/[^\u0000-\u024f]/.test(name) ? 'en' : language
/** 3주 뒤의 금요일 */
export const nextFriday = (today:Day) => { const d = addDays(today,21); return addDays(d,(5-new Date(d).getUTCDay()+7)%7) }
export const baseOf = (c:Cond,currency:string,destination = c.to.airport):FareBase => ({origin:c.origin,destination,tripType:c.tripType,adults:c.adults,cabin:c.cabin,directOnly:c.directOnly,currency})
export const queryOf = (c:Cond,currency:string,destination = c.to.airport):FareQuery => ({...baseOf(c,currency,destination),outbound:c.outbound,...(c.tripType === 'roundTrip' && {returnDate:c.back})})
/** 조회 전에 막을 것. 문제가 없으면 undefined */
export function faultOf(c:Cond,today:Day,dates = true) {
  if (!/^[A-Z]{3}$/.test(c.origin)) return t('fault.origin')
  if (!/^[A-Z]{3}$/.test(c.to.airport)) return t('fault.arrival')
  if (c.origin === c.to.airport) return t('fault.same')
  if (!dates) return
  if (!c.outbound || (c.tripType === 'roundTrip' && !c.back)) return t('fault.dates')
  if (c.outbound < today) return t('fault.past')
  if (c.tripType === 'roundTrip' && c.back < c.outbound) return t('fault.order')
}
/** 조건 글 속의 날짜. 한국어는 숫자 표기를 그대로 둔다. */
const plainDay = (day:Day) => getLanguage() === 'ko' ? day : formatDate({precision:'day',value:day})
export const fareText = (q:Pick<FareQuery,'origin'|'destination'|'tripType'|'adults'|'cabin'|'directOnly'> & {outbound?:Day,returnDate?:Day,start?:Day,end?:Day,roundTripDays?:number}) => [`${q.origin} → ${q.destination}`,
  q.outbound && (q.returnDate ? t('fare.between',{from:plainDay(q.outbound),to:plainDay(q.returnDate)}) : plainDay(q.outbound)),q.start && t('fare.leaving',{from:plainDay(q.start),to:plainDay(q.end!)}),q.roundTripDays && t('fare.nights',{n:q.roundTripDays}),t(q.tripType === 'roundTrip' ? 'pass.round' : 'pass.oneWay'),t('pass.adults',{n:q.adults}),cabinName(q.cabin),t(q.directOnly ? 'pass.direct' : 'pass.anyStops')].filter(Boolean).join(comma())
type Sent = {origin:string,destination:string,tripType:FareQuery['tripType'],outbound?:Day,returnDate?:Day,currency:string}
/** 외부 검색에 싣는 것. 공항, 언어, 통화는 늘 싣고, 날짜와 편도 표시는 조건이 다 찼을 때만 싣는다. 왕복에 날짜가 하나뿐이면 둘 다 뺀다.
    링크와 안내가 이 하나로 갈라진다. 나머지 조건은 복사로 옮긴다. */
const sent = (q:Sent) => !q.outbound || q.tripType === 'roundTrip' && !q.returnDate ? 'Ports' as const : q.tripType === 'roundTrip' ? 'All' as const : 'OneWay' as const
export const outsideText = (q:Sent) => t(`gate.outside${sent(q)}`)
export const googleUrl = (q:Sent) => 'https://www.google.com/travel/flights?'+new URLSearchParams({
  q:`Flights from ${q.origin} to ${q.destination}${{Ports:'',All:` on ${q.outbound} through ${q.returnDate}`,OneWay:` on ${q.outbound} one way`}[sent(q)]}`,hl:getLanguage() === 'zh' ? 'zh-CN' : getLanguage(),curr:q.currency})
export const basisName = (basis:Offer['basis']) => t(`basis.${basis}`)
export const hoursText = (min:number) => min < 60 ? t('time.minutes',{n:Math.round(min)}) : t('time.hours',{n:Math.floor(min/60)})+(Math.round(min%60) ? (getLanguage() === 'ja' ? '' : ' ')+t('time.minutes',{n:Math.round(min%60)}) : '')
/** 비교할 수 있는 것을 싼 순서로 먼저, 나머지는 뒤에 */
export const offerOrder = (rows:readonly Offer[]) => [...rows].sort((a,b)=>+b.comparable-+a.comparable || Number(a.price?.amount ?? Infinity)-Number(b.price?.amount ?? Infinity))

// ── 달력
export type Cell = {day:Day,fare?:FareDay,level?:number,lowest?:boolean}
/** 달마다 앞을 비운 칸 줄. 첫 칸의 요일은 지역을 따른다. level은 0(가장 쌈)~1(가장 비쌈). 자료가 없는 날은 비운다. */
export function fareMonths(rows:readonly FareDay[],start:Day,end:Day) {
  const by = new Map(rows.map(r=>[r.outbound,r])), prices = rows.map(r=>r.price), min = Math.min(...prices), max = Math.max(...prices)
  const months:{month:string,lead:number,cells:Cell[]}[] = []
  for (let d = start; d <= end; d = addDays(d,1)) {
    const month = d.slice(0,7), fare = by.get(d)
    if (months.at(-1)?.month !== month) months.push({month,lead:(new Date(d).getUTCDay()-weekStart()+7)%7,cells:[]})
    months.at(-1)!.cells.push({day:d,...(fare && {fare,level:max > min ? (fare.price-min)/(max-min) : 0,lowest:fare.price === min})})
  }
  return months
}
const lastDay = (month:string) => new Date(Date.UTC(+month.slice(0,4),+month.slice(5),0)).toISOString().slice(0,10)
/** 고른 달부터 n달. 지난 날은 빼고 공급자 한도인 200일 안으로 자른다. */
export function monthRange(month:string,n:number,today:Day) {
  const start = month+'-01' < today ? today : month+'-01', to = new Date(Date.UTC(+month.slice(0,4),+month.slice(5)-1+n-1,1)).toISOString().slice(0,7), end = lastDay(to), cap = addDays(start,199)
  return {start,end:end < cap ? end : cap}
}

// ── 연휴
/** 같은 연차로 더 길게 쉬는 구간이 감싸고 있으면 뺀다. */
export const bestWindows = (rows:readonly HolidayWindow[],from:Day) => rows.filter(w=>w.start >= from && !rows.some(o=>o !== w && o.start <= w.start && o.end >= w.end && o.days > w.days && o.leaveDays <= w.leaveDays))
export const windowDays = (w:HolidayWindow) => Array.from({length:w.days},(_,i)=>{
  const day = addDays(w.start,i), holiday = w.holidays.find(h=>h.date === day)
  return {day,holiday,kind:w.leaveDates.includes(day) ? 'leave' as const : holiday ? holiday.computed ? 'computed' as const : 'holiday' as const : 'rest' as const}
})
const holidayName:[RegExp,string][] = [[/lunar new year|seollal/i,'설날'],[/chuseok/i,'추석'],[/^new year/i,'새해 첫날'],[/independence movement/i,'삼일절'],[/children/i,'어린이날'],[/buddha/i,'부처님 오신 날'],[/memorial/i,'현충일'],[/constitution/i,'제헌절'],[/liberation/i,'광복절'],[/national foundation/i,'개천절'],[/hang/i,'한글날'],[/christmas/i,'성탄절'],[/labou?r/i,'노동절']]
export const koHoliday = (name:string) => holidayName.find(([re])=>re.test(name))?.[1] ?? name.replace(' (규칙 계산)','')
/** 공휴일의 이름. 한국 것은 지금 언어로, 다른 나라 것은 자료의 이름 그대로. short면 대체공휴일이라는 말을 뺀다(한국어는 그대로). */
export const holidayLabel = (h:Holiday,region:string,short = false) => region === 'KR' ? holidayText(identifyHoliday(h,'KR'),koHoliday(h.name),short) : h.name
export const windowTitle = (w:HolidayWindow) => [...new Set(w.holidays.map(h=>holidayLabel(h,'KR',true).replace(/ ?대체공휴일/,'')))].join(comma())

// ── 두 도시
export type Costs = {fare?:Money,lodging?:Money,daily?:Money}
/** 숙박은 박 수, 일비는 날 수와 사람 수를 곱한다. 정수 최소 단위로만 곱한다. */
export function cityCosts(c:Costs,nights:number|undefined,days:number|undefined,adults:number):{key:keyof Costs,label:string,money?:Money}[] {
  const times = (m:Money|undefined,n?:number) => m && n !== undefined && Number.isInteger(n) ? fromMinor(minor(m)*BigInt(n),m.currency) : undefined
  return [{key:'fare',label:t('city.fare'),money:c.fare},{key:'lodging',label:nights === undefined ? t('city.lodging') : t('city.lodgingFor',{n:nights}),money:times(c.lodging,nights)},{key:'daily',label:days === undefined ? t('city.daily',{adults}) : t('city.dailyFor',{n:days,adults}),money:times(c.daily,days && days*adults)}]
}
/** 두 날짜가 다 있을 때만 센다. 하나라도 비면 0 */
export const nightsOf = (c:Pick<Cond,'outbound'|'back'>) => c.outbound && c.back ? Math.max(0,daysBetween(c.outbound,c.back)) : 0
/** 해를 넘기는 기간은 양 끝에 해를 적는다. 앞에 해를 붙이는 한국어는 그대로 읽히므로 두고, 같은 해면 undefined */
export const acrossYears = (a:Day,b:Day) => a.slice(0,4) !== b.slice(0,4) && getLanguage() !== 'ko' ? t('fare.between',{from:plainDay(a),to:plainDay(b)}) : undefined
export const spanText = (a:Day,b?:Day) => b && b !== a ? t('fare.between',{from:dayLabel(a),to:dayLabel(b)}) : dayLabel(a)

// ── 비자 참고값
export function visaText(value:string) {
  if (/^\d+$/.test(value)) return {title:t('visa.days',{n:+value}),meta:t('visa.daysMeta')}
  return {'visa free':{title:t('visa.free'),meta:t('visa.freeMeta')},'eta':{title:t('visa.eta'),meta:t('visa.online')},'e-visa':{title:t('visa.evisa'),meta:t('visa.online')},'visa on arrival':{title:t('visa.arrival'),meta:t('visa.arrivalMeta')},'visa required':{title:t('visa.required'),meta:t('visa.requiredMeta')},'no admission':{title:t('visa.no'),meta:t('visa.noMeta')}}[value] ?? {title:value,meta:t('visa.raw')}
}
// ── 언어의 이름. 자료에는 영어로 적혀 있어 한국어와 영어 화면에서는 그대로 쓴다.
let spoken:Map<string,string>|undefined
/** ponytail: 두 글자 코드의 언어만 옮긴다. 나머지는 자료의 영어 이름이 남는다. 자료에 코드가 실리면 그것으로 바꾼다. */
export function languageName(english:string) {
  if (['ko','en'].includes(getLanguage())) return english
  if (!spoken) {
    const name = new Intl.DisplayNames('en',{type:'language'}), abc = [...'abcdefghijklmnopqrstuvwxyz']
    spoken = new Map(abc.flatMap(a=>abc.map(b=>[name.of(a+b)!,a+b])))
  }
  const code = spoken.get(english)
  return code ? new Intl.DisplayNames(getLocale(),{type:'language'}).of(code)! : english
}

/** 가까운 공항을 고른 것인지, 다른 도시로 바꾼 것인지 */
export const nearbyKm = 200
export const cityPosition = (point:Point):Position => ({...point,precision:'city',source:'search'})

// ── 지금 보여도 되는 가격인지는 여기 한 곳에서 정한다. 목록 행과 지도 핀이 같은 결과를 받는다.
/** now: 지금 조회, kept: 받아 둔 답을 다시 씀, before: 새 답을 받지 못했거나 키가 없음, expired: 유효 시간이 지남 */
export type PriceState = 'now'|'kept'|'before'|'expired'|'none'
export type Price = {state:PriceState,money?:Money,basis?:string,at?:string}
/** usable은 키와 실제 기록 모드가 있는지, stale은 다시 물었으나 새 답이 없는 값인지 */
export const priceState = (meta:SourceMeta|undefined,usable:boolean,stale:boolean,now = Date.now()):PriceState =>
  meta?.expiresAt && Date.parse(meta.expiresAt) <= now ? 'expired' : stale || !usable ? 'before' : meta?.cached ? 'kept' : 'now'
/** 비교와 지도에 쓸 수 있는 값인가 */
export const current = (p?:{state:PriceState}) => p?.state === 'now' || p?.state === 'kept'
/** 추천 예산은 지금 받은 값들의 범위 안에 있을 때만 거른다 */
export const capIn = (cap:number|undefined,min:number,max:number) => cap !== undefined && cap >= min && cap < max ? cap : undefined
