// 자료에서 화면이 쓰는 모양을 만든다. 브라우저 API 없이 순수 함수만 둔다(tests/ui/logic.test.ts).
import type { DateValue, Entry, Hash, ID, Place, Point, Trip, Wish } from '../../shared/index.ts'
import { formatDate, formatRange } from '../i18n/index.ts'
import { t } from './i18n/index.ts'
import type { MapPin, RoutePart } from '../../shared/map.ts'

/** 방문·메모 한 건. 카드와 시간 눈금의 단위 */
export type Moment = {
  /** 기록의 정체는 여행과 함께다. 기록 ID는 여행 안에서만 고유하다. 원래 ID는 entry.id */
  id:string, tripId:ID, tripTitle:string, entry:Entry, place?:Place, pinKey?:string, point?:Point
  /** 정렬용 'YYYY', 'YYYY-MM', 'YYYY-MM-DD' 또는 ''(미상). 부분 날짜에 일을 채우지 않는다. */
  key:string, year?:number, month?:number, cover?:Hash
}
export const dateKey = (d:DateValue) => d.precision === 'unknown' ? '' : d.value
export const pinKeyOf = (tripId:ID,placeId:ID) => tripId+':'+placeId
export const momentKey = (tripId:ID,entryId:ID) => tripId+'/'+entryId
export const wishKeyOf = (id:ID) => 'wish:'+id
/** 날짜는 지금 언어로 쓴다(i18n/format.ts). 미정만 여기서 다룬다. */
export const dateText = (d:DateValue) => d.precision === 'unknown' ? t('word.noDate') : formatDate(d)
export const yearText = (year:number) => formatDate({precision:'year',value:String(year)})
export const rangeText = (a:DateValue,b:DateValue) => a.precision !== 'unknown' && b.precision !== 'unknown' ? formatRange(a,b)
  : b.precision === 'unknown' ? dateText(a) : t('date.range',{from:dateText(a),to:dateText(b)})
export const firstSentence = (text:string) => /^[\s\S]*?(?:[.!?。…](?=\s|$)|\n|$)/.exec(text.trim())![0].trim()
const where = (p?:Place):Point|undefined => p?.position && {lng:p.position.lng,lat:p.position.lat}

/** 경유는 보통 빼고, 날짜 화면처럼 하루 전체를 보일 때만 넣는다. */
export function moments(trips:readonly Trip[],transit = false):Moment[] {
  const rows:Moment[] = []
  for (const trip of trips) {
    const places = new Map(trip.places.map(p=>[p.id,p]))
    for (const entry of trip.entries) {
      if (entry.kind === 'transit' && !transit) continue
      const place = entry.placeId ? places.get(entry.placeId) : undefined, key = dateKey(entry.when.date), point = where(place)
      rows.push({id:momentKey(trip.id,entry.id),tripId:trip.id,tripTitle:trip.title,entry,place,point,pinKey:place && point && pinKeyOf(trip.id,place.id),
        key,year:key ? +key.slice(0,4) : undefined,month:key.length > 4 ? +key.slice(5,7) : undefined,
        cover:entry.coverHash ?? entry.photos[0]?.hash})
    }
  }
  return rows.sort((a,b)=>a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
}

/** 시간 눈금의 범위와 개수. 첫 기록의 해 1월부터 마지막 기록의 해 12월까지. */
export function timeline(rows:readonly Moment[],today:string) {
  const years = rows.flatMap(m=>m.year ?? []), now = +today.slice(0,4)
  const first = years.length ? Math.min(...years) : now, last = years.length ? Math.max(...years) : now
  const counts = Array<number>((last-first+1)*12).fill(0), yearCounts = Array<number>(last-first+1).fill(0)
  for (const m of rows) if (m.year) {
    if (m.month) counts[(m.year-first)*12+m.month-1]++
    else yearCounts[m.year-first]++
  }
  return {first,last,counts,yearCounts}
}
/** 눈금 위치(first년 1월 = 0). 연도만 알면 그해 가운데로 보기만 한다. */
export const monthIndex = (m:Moment,first:number) => m.year === undefined ? undefined : (m.year-first)*12+(m.month ?? 6.5)-1
/** 그 시점에서 가장 가까운 기록. 같은 거리면 사진 있는 것, 그다음 앞선 것. */
export function nearest(rows:readonly Moment[],month:number,first:number) {
  let best:Moment|undefined, score = Infinity
  for (const m of rows) {
    const at = monthIndex(m,first)
    if (at === undefined) continue
    const d = Math.abs(at-month)+(m.cover ? 0 : .3)
    if (d < score) { best = m; score = d }
  }
  return best
}

// 하루 동안 같은 답이 나오도록 날짜 문자열로 고른다
function hash(text:string) {
  let h = 2166136261
  for (const c of text) h = Math.imul(h^c.codePointAt(0)!,16777619)
  return h>>>0
}
export type Today = {moment:Moment,reason:'anniversary'|'favorite'|'recent'}
/** 오늘 다시 보는 한 장: 과거 같은 월일 → 즐겨찾기 → 최근 기록. 동순위는 하루 동안 고정한다. */
export function pickToday(rows:readonly Moment[],today:string):Today|undefined {
  // 오늘 처음 쓴 기록도 보인다. 같은 월일 후보만 지난 해로 한정한다. 앞으로의 날짜는 부르지 않는다.
  const past = rows.filter(m=>m.key <= today.slice(0,m.key.length))
  const choose = (list:Moment[],reason:Today['reason']) => {
    // 같은 순위에서는 사진이 있고 즐겨찾기한 기록을 먼저 본다
    const rank = (m:Moment) => +!!m.cover*2+ +m.entry.favorite, top = Math.max(...list.map(rank)), best = list.filter(m=>rank(m) === top)
    const sorted = [...best].sort((a,b)=>a.id < b.id ? -1 : 1)
    return sorted.length ? {moment:sorted[hash(today)%sorted.length],reason} : undefined
  }
  const dated = past.filter(m=>m.key.length === 10)
  const latest = past.at(-1)?.key
  return choose(dated.filter(m=>m.key.slice(5) === today.slice(5) && m.key.slice(0,4) < today.slice(0,4)),'anniversary')
    ?? choose(past.filter(m=>m.entry.favorite),'favorite')
    ?? choose(past.filter(m=>m.key === latest),'recent')
}
export function agoText(m:Moment,today:string) {
  if (m.year === undefined) return t('ago.someday')
  const n = +today.slice(0,4)-m.year
  return n > 0 && m.key.length === 10 && m.key.slice(5) === today.slice(5) ? t('ago.todayYears',{n}) : n > 1 ? t('ago.years',{n}) : n === 1 ? t('ago.lastYear') : n === 0 ? t('ago.thisYear') : t('ago.future')
}

export type PinLook = {color(year:number|undefined):string|undefined,thumb(hash:Hash):string|undefined}
/** 여행 안의 한 장소가 핀 하나. 방문과 계획이 겹치면 방문 핀이다. 색은 그 장소의 가장 최근 방문 연도. */
export function visitPins(rows:readonly Moment[],look:PinLook):MapPin[] {
  const pins = new Map<string,MapPin>()
  for (const m of rows) {
    if (m.entry.kind !== 'visit' || !m.pinKey) continue
    const thumb = m.cover && look.thumb(m.cover), was = pins.get(m.pinKey)
    if (was) {
      was.entryIds.push(m.entry.id)
      if (m.year) was.color = look.color(m.year)
      was.thumbnailUrl ??= thumb
    } else pins.set(m.pinKey,{key:m.pinKey,tripId:m.tripId,placeId:m.place!.id,entryIds:[m.entry.id],point:m.point!,kind:'visit',
      label:m.place!.name,color:look.color(m.year),thumbnailUrl:thumb})
  }
  return [...pins.values()]
}
/** 경유지: 방문하지 않고 지나기만 한 장소 */
export function transitPins(trips:readonly Trip[],year?:number):MapPin[] {
  return trips.flatMap(trip=>trip.places.flatMap(p=>{
    const here = trip.entries.filter(e=>e.placeId === p.id), point = where(p), passed = here.filter(e=>e.kind === 'transit' && (!year || dateKey(e.when.date).startsWith(String(year))))
    return point && passed.length && !here.some(e=>e.kind === 'visit') ? [{key:pinKeyOf(trip.id,p.id),tripId:trip.id,placeId:p.id,entryIds:passed.map(e=>e.id),point,kind:'transit' as const,label:p.name}] : []
  }))
}
export function planPins(trips:readonly Trip[],wishes:readonly Wish[]):MapPin[] {
  const pins:MapPin[] = []
  for (const trip of trips) {
    if (trip.phase !== 'planning' && trip.phase !== 'active') continue
    const planned = new Set(trip.plan.map(p=>p.placeId))
    for (const p of trip.places) {
      const point = where(p)
      if (!point || !planned.has(p.id)) continue
      // 이미 다녀온 일정은 방문 핀 하나로 남고, 누르면 기록과 일정이 함께 열린다
      const here = trip.entries.filter(e=>e.placeId === p.id && e.kind === 'visit').map(e=>e.id)
      pins.push({key:pinKeyOf(trip.id,p.id),tripId:trip.id,placeId:p.id,entryIds:here,point,kind:here.length ? 'visit' : 'plan',label:p.name})
    }
  }
  for (const w of wishes) if (w.position)
    pins.push({key:wishKeyOf(w.id),wishId:w.id,entryIds:[],point:{lng:w.position.lng,lat:w.position.lat},kind:'wish',label:w.title})
  return pins
}
/** 방문 순서 연결선. 좌표를 모르는 곳에서는 잇지 않고 끊는다. */
export function tripRoute(trip:Trip,kind:'actual'|'planned',color?:string):RoutePart[] {
  const places = new Map(trip.places.map(p=>[p.id,p])), parts:RoutePart[] = []
  const stops = kind === 'actual' ? trip.entries.filter(e=>e.kind !== 'note').map(e=>({placeId:e.placeId,mode:e.inboundMode}))
    : trip.plan.filter(p=>p.placeId || p.kind === 'place' || p.kind === 'stay').map(p=>({placeId:p.placeId,mode:p.mode}))
  let from:Point|undefined
  for (const {placeId,mode} of stops) {
    const to = where(placeId ? places.get(placeId) : undefined)
    if (from && to && (from.lng !== to.lng || from.lat !== to.lat)) parts.push({from,to,kind,...(mode && {mode}),...(color && {color})})
    from = to
  }
  return parts
}
/** 지역 → 가장 최근 방문 연도 */
export function regionYears(rows:readonly Moment[]) {
  const years = new Map<string,number|undefined>()
  for (const m of rows) {
    const region = m.entry.kind === 'visit' ? m.place?.region : undefined
    if (region) years.set(region,Math.max(m.year ?? 0,years.get(region) ?? 0) || undefined)
  }
  return years
}
export function localDay(d = new Date()) {
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
}
/** 달력이 보여 주는 달과 날. 날을 고르지 않았으면 그 달에서 마지막으로 기록한 날이다. 달력과 추가 단추가 같은 답을 쓴다. */
export const byTime = (a:Moment,b:Moment) => (a.entry.when.time ?? '~') < (b.entry.when.time ?? '~') ? -1 : 1
/** 고른 날에 카드와 지도가 가리킬 기록: 위치가 있는 첫 기록. 경유지 핀은 보통 숨어 있어 다른 기록이 먼저다. 위치가 하나도 없으면 첫 기록. */
export function dayMoment(rows:readonly Moment[],day:string) {
  const here = rows.filter(m=>m.key === day).sort(byTime), own = here.filter(m=>m.entry.kind !== 'transit')
  return day.length === 10 ? own.find(m=>m.point) ?? here.find(m=>m.point) ?? own[0] : undefined
}
export function calendarDay(rows:readonly Moment[],params:{date?:string,tripId?:string},today:string) {
  const start = params.date ?? rows.findLast(m=>m.key.length > 4 && (!params.tripId || m.tripId === params.tripId))?.key ?? today
  const month = start.length >= 7 ? start.slice(0,7) : rows.findLast(m=>m.key.startsWith(start) && m.key.length > 4)?.key.slice(0,7) ?? start+'-01'
  const day = start.length === 10 ? start : rows.findLast(m=>m.key.length === 10 && m.key.startsWith(month))?.key
  const here = rows.filter(m=>!!day && m.key === day)
  return {month,day,tripId:(here.find(m=>m.tripId === params.tripId) ?? here[0])?.tripId}
}
