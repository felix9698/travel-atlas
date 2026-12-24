// 두 판을 합치고 견주는 순수 계산. 합치기는 기준판이 있을 때만 필드마다 하고, 견주기는 실제로 달라질 필드를 빠짐없이 낸다.
// 화면은 changes(현재본, 보낼 것)를 보이고 바로 그 "보낼 것"을 저장한다. 그래서 보이지 않은 것은 바뀌지 않는다.
import { moneySchema, type Entry, type ID, type LocalWhen, type Money, type Photo, type Place, type Trip } from '../../../shared/index.ts'
import { dateText, firstSentence, rangeText } from '../../app/derive.ts'
import { listed, regionText, t as word } from '../../app/i18n/index.ts'
import { formatMoney } from '../../i18n/index.ts'
import { placeOf, same, tidy } from './form.ts'

type Mix<T> = {[K in keyof T]?:(now:NonNullable<T[K]>,was:NonNullable<T[K]>,mine:NonNullable<T[K]>)=>T[K]}
/** 내가 바꾼 필드만 현재본에 얹는다 */
function lay<T extends object>(now:T,was:T,mine:T,mix:Mix<T> = {}):T {
  const out = {...now}
  for (const k of new Set([...Object.keys(was),...Object.keys(mine)]) as Set<keyof T>) {
    if (same(mine[k],was[k])) continue
    const f = mix[k], v = f && now[k] && was[k] && mine[k] ? f(now[k]!,was[k]!,mine[k]!) : mine[k]
    if (v === undefined) delete out[k]; else out[k] = v
  }
  return out
}
/** 차례표(order)에서의 이웃을 따라 끼운다 */
function slot<T>(list:readonly T[],row:T,order:readonly T[],key:(r:T)=>string):T[] {
  const at = order.findIndex(r=>key(r) === key(row)), where = (r:T) => list.findIndex(x=>key(x) === key(r))
  for (let i=at-1;i>=0;i--) { const n = where(order[i]); if (n >= 0) return [...list.slice(0,n+1),row,...list.slice(n+1)] }
  for (let i=at+1;i<order.length;i++) { const n = where(order[i]); if (n >= 0) return [...list.slice(0,n),row,...list.slice(n)] }
  return [...list,row]
}
/** 목록 합치기: 내가 뺀 것은 빼고, 더한 것은 내 차례대로 끼우고, 고친 줄은 필드마다 얹는다. 내가 차례를 바꿨으면 그 차례를 따른다. */
function blend<T>(now:readonly T[],was:readonly T[],mine:readonly T[],key:(r:T)=>string,row:(now:T,was:T,mine:T)=>T):T[] {
  const old = new Map(was.map(r=>[key(r),r])), own = new Map(mine.map(r=>[key(r),r]))
  let list = now.filter(r=>own.has(key(r)) || !old.has(key(r)))
  for (const r of mine) {
    const k = key(r), before = old.get(k), at = list.findIndex(x=>key(x) === k)
    if (before && same(r,before)) continue
    list = at < 0 ? slot(list,r,mine,key) : list.map((x,i)=>i === at ? before ? row(x,before,r) : r : x)
  }
  const both = (a:readonly T[],b:Map<string,T>) => a.map(key).filter(k=>b.has(k)).join()
  if (both(was,own) !== both(mine,old)) {
    const turn = mine.map(key), rows = list.filter(r=>own.has(key(r))).sort((a,b)=>turn.indexOf(key(a))-turn.indexOf(key(b)))
    list = list.map(r=>own.has(key(r)) ? rows.shift()! : r)
  }
  return list
}
const byId = (r:{id:ID}) => r.id, byHash = (p:Photo) => p.hash, itself = (x:string) => x
const photos:Mix<Entry> = {photos:(n,w,m)=>blend(n,w,m,byHash,lay)}

/** 내가 고친 것만 현재본 위에 얹는다. 같은 필드를 둘 다 고쳤으면 내 것을 쓴다. 다른 창이 고친 나머지는 남는다. */
export function rebase(now:Trip,was:Trip,mine:Trip):Trip {
  const t = lay(now,was,mine,{
    tags:(n,w,m)=>blend(n,w,m,itself,(_,__,x)=>x), places:(n,w,m)=>blend(n,w,m,byId,lay), plan:(n,w,m)=>blend(n,w,m,byId,lay),
    entries:(n,w,m)=>blend(n,w,m,byId,(a,b,c)=>lay(a,b,c,photos))
  })
  // 내가 쓰는 장소·일정이 현재본에서 사라졌다면 장소는 되살리고 일정 연결은 푼다
  const back = [...new Set([...t.entries,...t.plan].flatMap(r=>r.placeId ?? []))].filter(id=>!t.places.some(p=>p.id === id)).flatMap(id=>[mine,was].flatMap(x=>x.places.filter(p=>p.id === id)).slice(0,1))
  t.places = [...t.places,...back]
  t.entries = t.entries.map(e=>{ const {planItemId,...rest} = e; return planItemId && !t.plan.some(p=>p.id === planItemId) ? rest : e })
  return tidy(t,now)
}

// ── 기준판이 없을 때: 사용자가 고른 것만 옮긴다
const outer = ({entries,places,plan,id,...rest}:Trip) => rest
export const TRIP = 'trip'
/** 현재본과 내 초안이 다른 덩어리. 현재본에만 있는 기록은 손대지 않으므로 넣지 않는다. */
export const apart = (now:Trip,mine:Trip):ID[] => [
  ...mine.entries.filter(e=>{ const o = now.entries.find(x=>x.id === e.id); return !o || !same(o,e) || !same(placeOf(now,o),placeOf(mine,e)) }).map(byId),
  ...same(outer(now),outer(mine)) ? [] : [TRIP]]
/** 고르지 않은 기록이나 일정이 함께 쓰는 장소를 내가 고쳤으면, 고른 기록에만 새 장소로 떼어 준다. 그래야 고르지 않은 것이 정말 그대로다.
 *  apiece가 false면 떼지 않는다(다음 화면에서 다시 고르게 할 때). */
export function pick(now:Trip,mine:Trip,ids:ReadonlySet<ID>,apiece = true):Trip {
  let t = {...now}
  const own = new Map<ID,Place>(), home = (p:Place) => {
    const old = now.places.find(x=>x.id === p.id)
    if (!apiece || !old || same(old,p) || ![...now.entries.filter(e=>!ids.has(e.id)),...now.plan].some(r=>r.placeId === p.id)) return p
    if (!own.has(p.id)) own.set(p.id,{...p,id:crypto.randomUUID()})
    return own.get(p.id)!
  }
  if (ids.has(TRIP)) t = {...outer(mine),id:now.id,entries:now.entries,places:now.places,plan:now.plan}
  for (const e of mine.entries) if (ids.has(e.id)) {
    const was = placeOf(mine,e), p = was && home(was), put = p && p !== was ? {...e,placeId:p.id} : e, {planItemId,...rest} = put, row = planItemId && !t.plan.some(x=>x.id === planItemId) ? rest : put
    if (p) t.places = t.places.some(x=>x.id === p.id) ? t.places.map(x=>x.id === p.id ? p : x) : [...t.places,p]
    t.entries = t.entries.some(x=>x.id === e.id) ? t.entries.map(x=>x.id === e.id ? row : x) : slot(t.entries,row,mine.entries,byId)
  }
  return tidy(t,now)
}

// ── 견주기
export type Side = {text:string,photos?:readonly Photo[]}
export type Change = {id:string,who:string,label:string,now:Side,next:Side}

export const offset = (n?:number) => n === undefined ? '' : `UTC${n < 0 ? '-' : '+'}${Math.floor(Math.abs(n)/60)}${n%60 ? ':'+String(Math.abs(n)%60).padStart(2,'0') : ''}`
export const whenText = (w:LocalWhen) => [dateText(w.date),w.time,w.zone,offset(w.offsetMinutes)].filter(Boolean).join(' ')
const spot = (p?:Place) => p?.position ? `${p.position.lat.toFixed(4)}, ${p.position.lng.toFixed(4)}${p.position.precision === 'exact' ? '' : p.position.precision === 'city' ? word('diff.cityOnly') : word('diff.approx')}` : word('diff.noPin')
const show = (v:unknown) => v === undefined || v === '' ? word('common.none') : typeof v === 'string' ? v : JSON.stringify(v)
/** 저장된 자릿수를 버리지 않는다. 모르는 통화면 적힌 그대로 보인다. */
const money = ({amount,currency}:Money) => { try { if (!moneySchema.safeParse({amount,currency}).success) throw 0; return formatMoney(amount,currency,{maximumFractionDigits:20,...(!/\.\d*[1-9]/.test(amount) && {minimumFractionDigits:0})}) } catch { return `${amount} ${currency}` } }
export const nameOf = (t:Trip,e:Entry) => listed(placeOf(t,e)?.name,dateText(e.when.date))
type Words<T> = {[K in keyof T]-?:[label:string,(v:T[K],row:T)=>string]}
const entryWords = (t:Trip):Partial<Words<Entry>> => ({
  kind:[word('diff.kind'),v=>word(`kind.${v}`)], text:[word('word.text'),v=>v || word('common.none')], title:[word('diff.title'),show], favorite:[word('word.favorite'),v=>v ? word('diff.on') : word('diff.off')], when:[word('word.date'),whenText],
  placeId:[word('word.place'),v=>t.places.find(p=>p.id === v)?.name || (v ? word('diff.unnamed') : word('common.none'))], inboundMode:[word('diff.mode'),v=>v ? word(`mode.${v}`) : word('common.none')],
  weather:[word('diff.weather'),v=>v ? `${v.day.day}, ${[v.day.minC,v.day.maxC].filter(x=>x !== undefined).join('~')}° (${v.source})` : word('common.none')],
  coverHash:[word('diff.cover'),(v,e)=>e.photos.find(p=>p.hash === v)?.originalName ?? word('diff.firstPhoto')], planItemId:[word('diff.plan'),v=>t.plan.find(p=>p.id === v)?.title ?? word('common.none')],
  photos:[word('word.photos'),v=>v.length ? v.map((p,i)=>`${i+1}. ${p.caption || p.originalName}`).join('\n') : word('common.none')]})
const placeWords = ():Partial<Words<Place>> => ({name:[word('diff.placeName'),v=>v || word('common.none')],region:[word('word.country'),v=>v ? regionText(v) : word('common.none')],position:[word('word.location'),(_,p)=>spot(p)],zone:[word('diff.zone'),show]})
/** now를 next로 바꿀 때 달라지는 모든 것. 아는 이름이 없는 필드도 빠뜨리지 않는다. */
export function changes(now:Trip,next:Trip):Change[] {
  const out:Change[] = [], tripWord = word('word.trip'), none = word('common.none')
  const row = <T extends object>(id:string,who:string,a:T,b:T,left:Partial<Words<T>>,right = left) => {
    for (const k of new Set([...Object.keys(a),...Object.keys(b)]) as Set<keyof T & string>) if (!same(a[k],b[k])) {
      const say = (x:T,w:Partial<Words<T>>):Side => ({text:w[k] ? w[k]![1](x[k],x) : show(x[k]),...(k === 'photos' && {photos:x[k] as unknown as Photo[]})})
      out.push({id:id+k,who,label:left[k]?.[0] ?? word('diff.other',{key:k}),now:say(a,left),next:say(b,right)})
    }
  }
  const list = <T extends {id:ID}>(a:readonly T[],b:readonly T[],label:string,order:string,name:(t:Trip,r:T)=>string,each:(x:T,y:T)=>void) => {
    for (const x of a) { const y = b.find(r=>r.id === x.id); if (y) each(x,y); else out.push({id:x.id,who:name(now,x),label,now:{text:word('diff.exists')},next:{text:word('diff.deleted')}}) }
    for (const y of b) if (!a.some(r=>r.id === y.id)) out.push({id:y.id,who:name(next,y),label,now:{text:none},next:{text:word('diff.added')}})
    const kept = (p:readonly T[],q:readonly T[]) => p.filter(r=>q.some(s=>s.id === r.id)), l = kept(a,b), r = kept(b,a)
    if (l.map(byId).join() !== r.map(byId).join()) out.push({id:order+'order',who:tripWord,label:order,now:{text:l.map(x=>name(now,x)).join('\n')},next:{text:r.map(x=>name(next,x)).join('\n')}})
  }
  list(now.entries,next.entries,word('word.entry'),word('diff.entryOrder'),(t,e)=>[nameOf(t,e),firstSentence(e.text)].filter(Boolean).join(': '),(a,b)=>row(a.id,nameOf(now,a),a,b,entryWords(now),entryWords(next)))
  // 기록이 새로 쓰거나 더는 쓰지 않아 함께 오가는 장소는 그 기록의 '장소' 줄에 이미 보인다
  const linked = (t:Trip,id:ID) => t.entries.some(e=>e.placeId === id), all = list as (...a:unknown[])=>void
  all(now.places.filter(p=>next.places.some(x=>x.id === p.id) || !linked(now,p.id)),next.places.filter(p=>now.places.some(x=>x.id === p.id) || !linked(next,p.id)),word('word.place'),word('diff.placeOrder'),(_:Trip,p:Place)=>p.name || word('diff.unnamed'),(a:Place,b:Place)=>row(a.id,a.name || word('diff.unnamed'),a,b,placeWords()))
  list(now.plan,next.plan,word('word.itinerary'),word('diff.planOrder'),(_,p)=>p.title,(a,b)=>row(a.id,word('diff.planItem',{title:a.title}),a,b,{}))
  const {start,end,...a} = outer(now), {start:from,end:to,...b} = outer(next)
  row('trip',tripWord,a,b,{title:[word('word.tripName'),v=>v || none],phase:[word('word.status'),v=>word(`phase.${v}`)],tags:[word('diff.tags'),v=>v.map(x=>'#'+x).join(' ') || none],coverEntryId:[word('diff.tripCover'),v=>{ const e = [...now.entries,...next.entries].find(x=>x.id === v); return e ? nameOf(now.entries.includes(e) ? now : next,e) : none }],budget:[word('diff.budget'),v=>v ? money(v) : none]})
  if (!same(start,from) || !same(end,to)) out.push({id:'span',who:tripWord,label:word('diff.span'),now:{text:rangeText(start,end)},next:{text:rangeText(from,to)}})
  return out
}
