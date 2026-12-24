// 기록 편집의 순수 계산. 브라우저·서버 없이 돈다(tests/ui/record.test.ts).
// 편집 중인 값은 곧 여행 문서다. 새 기록, 사진 묶음, 초안 복구, "다녀왔어요"가 모두 같은 모양과 같은 저장 길을 쓴다.
import { tripSchema, type DateValue, type Entry, type ID, type LocalWhen, type Photo, type Place, type Point, type Position, type Trip, type Version } from '../../../shared/index.ts'
import { dateKey, dateText } from '../../app/derive.ts'
import { listed, t as word } from '../../app/i18n/index.ts'

/** was: 편집을 시작할 때의 저장본. base는 그때의 버전이며 저장할 때 다시 읽지 않는다.
 *  seed: 손대기 전의 양식(이어받은 값만 있다). base가 있는데 was가 없으면 기준판을 잃은 초안이다. */
export type Doc = {seed?:Trip,trip:Trip,was:Trip|null,base:Version|null}
export type Item = {entryId:ID,tripId:ID,fresh:boolean}
/** key: 초안의 창 ID 자리. 편집마다 새로 만들어, 현재본을 다시 열어도 앞의 초안을 덮지 않는다. */
export type Session = {key:ID,docs:Record<ID,Doc>,items:Item[],at:number}

const uuid = () => crypto.randomUUID()
export const dateOf = (text?:string):DateValue => !text ? {precision:'unknown'}
  : /^\d{4}-\d\d-\d\d$/.test(text) ? {precision:'day',value:text} : /^\d{4}-\d\d$/.test(text) ? {precision:'month',value:text} : /^\d{4}$/.test(text) ? {precision:'year',value:text} : {precision:'unknown'}
export const newTrip = ():Trip => ({id:uuid(),title:'',phase:'finished',start:{precision:'unknown'},end:{precision:'unknown'},tags:[],places:[],entries:[],plan:[]})
export const newEntry = (more:Partial<Entry> = {}):Entry => ({id:uuid(),kind:'visit',when:{date:{precision:'unknown'}},text:'',photos:[],favorite:false,...more})
export const docOf = (trip:Trip,base:Version|null):Doc => ({trip,was:base ? trip : null,base})

/** 값이 undefined인 키는 없는 것으로 보고 비교한다 */
export function same(a:unknown,b:unknown):boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  const x = a as Record<string,unknown>, y = b as Record<string,unknown>
  return [...new Set([...Object.keys(x),...Object.keys(y)])].every(k=>same(x[k],y[k]))
}

// ── 문서 고치기
export const entryOf = (s:Session,item:Item) => s.docs[item.tripId].trip.entries.find(e=>e.id === item.entryId)!
export const placeOf = (trip:Trip,entry:Entry) => trip.places.find(p=>p.id === entry.placeId)
export const withTrip = (s:Session,id:ID,change:(t:Trip)=>Trip):Session => ({...s,docs:{...s.docs,[id]:{...s.docs[id],trip:change(s.docs[id].trip)}}})
export const withEntry = (t:Trip,id:ID,patch:Partial<Entry>):Trip => ({...t,entries:t.entries.map(e=>e.id === id ? {...e,...patch} : e)})
/** 장소 값을 바꾼다. 아직 장소가 없으면 만들어 잇는다. */
export function withPlace(t:Trip,entryId:ID,patch:Partial<Place>):Trip {
  const entry = t.entries.find(e=>e.id === entryId)!, place = placeOf(t,entry)
  if (place) return {...t,places:t.places.map(p=>p.id === place.id ? {...p,...patch} : p)}
  const made = {id:uuid(),name:'',...patch}
  return withEntry({...t,places:[...t.places,made]},entryId,{placeId:made.id})
}
const sortKey = (e:Entry) => { const k = dateKey(e.when.date); return k && k+(e.when.time ? 'T'+e.when.time : '') }
/** 날짜가 있으면 날짜 차례에(날짜 미정 기록보다 앞), 없으면 맨 뒤에 둔다. 다른 기록의 순서는 건드리지 않는다. */
export function insertEntry(t:Trip,entry:Entry):Trip {
  const rest = t.entries.filter(e=>e.id !== entry.id), key = sortKey(entry)
  const next = rest.findIndex(e=>sortKey(e) > key), at = !key ? rest.length : next >= 0 ? next : rest.findLastIndex(e=>sortKey(e))+1
  return {...t,entries:[...rest.slice(0,at),entry,...rest.slice(at)]}
}
export function removeEntry(t:Trip,id:ID):Trip {
  return tidy({...t,entries:t.entries.filter(e=>e.id !== id)},t)
}
/** 이 편집으로 쓰이지 않게 된 장소만 거둔다. 원래 비어 있던 장소는 사용자의 것이라 남긴다. */
export function tidy(t:Trip,was:Trip|null):Trip {
  const used = (x:Trip) => new Set([...x.entries,...x.plan].flatMap(r=>r.placeId ?? []))
  const now = used(t), before = was && used(was)
  const places = t.places.filter(p=>now.has(p.id) || (!!was?.places.some(w=>w.id === p.id) && !before!.has(p.id)))
  const cover = t.entries.some(e=>e.id === t.coverEntryId)
  const {coverEntryId,...rest} = t
  return {...rest,places,...(cover && {coverEntryId})}
}
/** 기록을 다른 여행으로. 장소도 함께 데려간다. 그 여행에 같은 기록이 이미 있으면(같은 초안을 다른 창이 먼저 저장) 새 기록이 아니다. 기준판을 비워 저장할 때 견주게 한다. */
export function moveItem(s:Session,item:Item,to:Doc):Session {
  if (item.tripId === to.trip.id) return s
  const from = s.docs[item.tripId], entry = entryOf(s,item), place = placeOf(from.trip,entry)
  const target = (s.docs[to.trip.id] ?? to), there = target.trip.entries.some(e=>e.id === entry.id)
  const {planItemId,...plain} = entry
  const twin = place && target.trip.places.find(p=>p.id === place.id || (p.name === place.name && same(p.position,place.position) && p.region === place.region))
  const own = place && !twin ? {...place,id:from.trip.entries.some(e=>e.id !== entry.id && e.placeId === place.id) ? uuid() : place.id} : undefined
  const next = insertEntry({...target.trip,places:own ? [...target.trip.places,own] : target.trip.places},{...plain,...(place && {placeId:(twin ?? own)!.id})})
  const docs = {...s.docs,[to.trip.id]:{...target,trip:next,...(there && {was:null})},[from.trip.id]:{...from,trip:removeEntry(from.trip,entry.id)}}
  // 비어 버린 새 여행은 남기지 않는다
  if (!from.base && !docs[from.trip.id].trip.entries.length) delete docs[from.trip.id]
  return {...s,docs,items:s.items.map(i=>i.entryId === item.entryId ? {...i,tripId:to.trip.id,fresh:i.fresh && !there} : i)}
}

// ── 저장할 모양으로 다듬기
export const pinned = (e:Entry,p?:Place) => e.when.date.precision === 'day' && p?.position ? {day:e.when.date.value,point:{lng:p.position.lng,lat:p.position.lat}} : undefined
/** 이름도 위치도 나라도 없다 */
const bare = (p?:Place) => !p || (!p.name.trim() && !p.position && !p.region)
/** 아는 날짜로 여행 기간을 넓힌다. 좁히지는 않는다. */
export function spanOf(t:Trip):{start:DateValue,end:DateValue} {
  const dates = t.entries.map(e=>e.when.date).filter(d=>d.precision !== 'unknown').sort((a,b)=>dateKey(a) < dateKey(b) ? -1 : 1)
  let {start,end} = t
  for (const d of dates) {
    const k = dateKey(d), n = (o:DateValue) => Math.min(k.length,dateKey(o).length)
    if (start.precision === 'unknown' || k.slice(0,n(start)) < dateKey(start).slice(0,n(start))) start = d
    if (end.precision === 'unknown' || k.slice(0,n(end)) > dateKey(end).slice(0,n(end))) end = d
  }
  return {start,end}
}
/** 저절로 붙는 이름은 확정하는 순간의 언어로 적고, 저장한 뒤에는 사용자의 글이다. 다시 옮기지 않는다. */
export function titleOf(t:Trip) {
  const place = t.entries.map(e=>placeOf(t,e)?.name.trim()).find(Boolean), d = t.entries.map(e=>e.when.date).find(x=>x.precision !== 'unknown')
  const when = d ? dateText(dateOf(dateKey(d).slice(0,7))) : ''
  return listed(place,when) || word('record.newTrip')
}
/** nameless: 이름을 붙이지 않은 핀에 쓸 이름 */
export function finish(doc:Doc,ids:readonly ID[],nameless:(p:Place)=>string = ()=>word('record.mapSpot')):Trip {
  let t = doc.trip
  for (const id of ids) {
    const raw = t.entries.find(e=>e.id === id)
    if (!raw) continue
    const place = placeOf(t,raw), {placeId,title,coverHash,weather,...rest} = raw, none = bare(place)
    if (place && !none) t = {...t,places:t.places.map(p=>p.id === place.id ? {...p,name:p.name.trim() || nameless(p)} : p)}
    const day = rest.when.date.precision === 'day', {time,...when} = rest.when
    const entry:Entry = {...rest,kind:none ? 'note' : raw.kind,when:{...when,...(day && time && {time})}}
    if (!none) entry.placeId = placeId
    if (title?.trim()) entry.title = title.trim()
    if (coverHash && raw.photos.some(p=>p.hash === coverHash)) entry.coverHash = coverHash
    // 날짜나 위치가 바뀌면 그날의 날씨는 더 이상 그날 그곳의 것이 아니다
    const pin = pinned(entry,place)
    if (weather && pin && pin.day === weather.day.day && same(pin.point,weather.point)) entry.weather = weather
    const old = doc.was?.entries.find(e=>e.id === id)
    t = !lost(doc) && (!old || !same(old.when,entry.when)) ? insertEntry(t,entry) : {...t,entries:t.entries.map(e=>e.id === id ? entry : e)}
  }
  // 함께 쓰는 장소를 옮겼으면 그 장소를 쓰는 다른 기록의 날씨도 옛 자리의 것이다
  const fits = (x:Trip,e:Entry) => { const pin = pinned(e,placeOf(x,e)); return !!e.weather && !!pin && pin.day === e.weather.day.day && same(pin.point,e.weather.point) }
  t = {...t,entries:t.entries.map(e=>{ const old = doc.was?.entries.find(x=>x.id === e.id); if (!old || !fits(doc.was!,old) || fits(t,e)) return e; const {weather,...rest} = e; return rest })}
  if (!lost(doc)) t = tidy(t,doc.was)
  if (ids.length) t = {...t,...spanOf(t)}
  return {...t,title:t.title.trim() || titleOf(t),tags:[...new Set(t.tags.map(x=>x.trim()).filter(Boolean))]}
}
/** shared/model.ts의 검증 문장 → 사전의 키. 빠진 문장이 없는지 tests/ui/flaw.test.ts가 본다. */
export const rules = {
  '시간대를 확인해 주세요.':'rule.zone','일자를 정한 후 시간을 입력하세요.':'rule.dayFirst','내용을 입력해 주세요.':'rule.required','방문·경유 장소가 필요합니다.':'rule.needPlace','글이나 사진이 필요합니다.':'rule.needText',
  '표지 사진을 찾을 수 없습니다.':'rule.coverPhoto','중복 ID입니다.':'rule.sameId','여행에 없는 장소입니다.':'rule.noPlace','여행에 없는 일정입니다.':'rule.noPlan','표지 기록을 찾을 수 없습니다.':'rule.coverEntry'
} as const
/** 끝이 시작보다 이르다. 일부만 아는 날짜는 둘 다 아는 자리까지만 견준다(2025-01과 2025는 어긋나지 않는다). */
export function backward({start,end}:Pick<Trip,'start'|'end'>) {
  const a = dateKey(start), b = dateKey(end), n = Math.min(a.length,b.length)
  return b.slice(0,n) < a.slice(0,n)
}
/** 저장할 수 없으면 사람이 읽을 이유 */
export function problem(t:Trip,ids:readonly ID[]):string|undefined {
  for (const id of ids) {
    const e = t.entries.find(x=>x.id === id)
    if (e && e.kind === 'note' && !e.text.trim() && !e.title && !e.photos.length) return word('record.needOne')
  }
  const r = tripSchema.safeParse(t)
  if (r.success) return backward(t) ? word('rule.backward') : undefined
  // 검증 규칙은 까닭을 한국어 문장으로만 준다. 아는 문장은 사전에서 찾고, 라이브러리가 만든 문장은 두루 맞는 말로 바꾼다.
  const why = r.error.issues[0].message
  return word(why in rules ? rules[why as keyof typeof rules] : 'record.checkInput')
}
/** 저장하지 못한 까닭이 있는 칸. 이름은 양식 칸의 name이고, place는 장소 찾기다. */
export type Flaw = {entryId?:ID,fields:string[]}
export function flaw(t:Trip,ids:readonly ID[]):Flaw|undefined {
  const empty = ids.find(id=>{ const e = t.entries.find(x=>x.id === id); return e?.kind === 'note' && !e.text.trim() && !e.title && !e.photos.length })
  if (empty) return {entryId:empty,fields:['text','place']}
  const all = (tripSchema.safeParse(t).error?.issues ?? []).map(({path:[a,i,b,c]})=>{
    if (a === 'places') { const e = t.entries.find(e=>e.placeId === t.places[i as number]?.id && ids.includes(e.id)); return {entryId:e?.id,field:'place'} }
    if (a !== 'entries') return {entryId:undefined,field:a === 'title' ? 'trip' : String(a)}
    return {entryId:t.entries[i as number]?.id,field:b === 'placeId' ? 'place' : b === 'when' ? c === 'date' ? 'when' : 'time' : String(b ?? 'text')}
  })
  if (!all.length && backward(t)) return {fields:['start','end']}
  const first = all.find(x=>x.entryId && ids.includes(x.entryId)) ?? all[0]
  return first && {entryId:first.entryId,fields:[...new Set(all.filter(x=>x.entryId === first.entryId).map(x=>x.field))]}
}
/** 기준판을 잃은 초안: 어느 판에서 시작했는지만 알고 그 내용은 모른다. 저절로 합치지 않는다. */
export const lost = (d:Doc) => !!d.base && !d.was
/** 저장된 것과 다른가. 저장할지 정한다. */
export const changed = (d:Doc) => !d.was || !same(d.trip,d.was)
/** 사용자가 손댄 것이 있는가. 초안으로 남길지 정한다. 이어받은 값(핀 위치, 날짜)만 있는 양식은 아직 아니다. */
export const dirty = (d:Doc) => changed(d) && !(d.seed && same(d.trip,d.seed))

/** 초안에서 무엇을 쓰던 중이었는지 되찾는다 */
export const touched = (trip:Trip,was:Trip|null):Item[] => trip.entries.filter(e=>{
  const old = was?.entries.find(x=>x.id === e.id)
  return !old || !same(old,e) || !same(was!.places.find(p=>p.id === old.placeId),placeOf(trip,e))
}).map(e=>({entryId:e.id,tripId:trip.id,fresh:!was?.entries.some(x=>x.id === e.id)}))

// ── 여러 사진의 임시 묶음
export type Shot = {photo:Photo,when?:LocalWhen,position?:Position}
export type Group = {id:ID,shots:Shot[],useDate:boolean,usePlace:boolean,trip:ID}
export function km(a:Point,b:Point) {
  const r = Math.PI/180, h = Math.sin((b.lat-a.lat)*r/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin((b.lng-a.lng)*r/2)**2
  return 12742*Math.asin(Math.sqrt(Math.min(1,h)))
}
export const groupDay = (g:Pick<Group,'shots'>) => g.shots.map(s=>s.when && dateKey(s.when.date)).find(Boolean)
export const groupPosition = (g:Pick<Group,'shots'>) => g.shots.find(s=>s.position)?.position
const stamp = (s:Shot) => s.when ? dateKey(s.when.date)+'T'+(s.when.time ?? '') : '~'
const NEAR = 25
/** 같은 날, 25km 안이면 한 묶음. 위치가 없는 사진은 그날의 바로 앞 묶음에 붙는다. 날짜를 모르는 사진은 따로 모은다. */
export function groupShots(shots:readonly Shot[]):Group[] {
  const groups:Group[] = []
  for (const shot of [...shots].sort((a,b)=>stamp(a) < stamp(b) ? -1 : stamp(a) > stamp(b) ? 1 : 0)) {
    const day = shot.when && dateKey(shot.when.date)
    const fits = (g:Group) => { const at = groupPosition(g); return groupDay(g) === (day || undefined) && (!at || !shot.position || km(at,shot.position) < NEAR) }
    const home = groups.findLast(fits)
    if (home) home.shots.push(shot)
    else groups.push({id:uuid(),shots:[shot],useDate:!!day,usePlace:true,trip:''})
  }
  return groups.map(g=>({...g,usePlace:!!groupPosition(g)}))
}
const fix = (g:Group):Group => ({...g,useDate:g.useDate && !!groupDay(g),usePlace:g.usePlace && !!groupPosition(g)})
export function splitGroup(groups:readonly Group[],id:ID,hashes:ReadonlySet<string>):Group[] {
  return groups.flatMap(g=>{
    const out = g.shots.filter(s=>hashes.has(s.photo.hash)), rest = g.shots.filter(s=>!hashes.has(s.photo.hash))
    if (g.id !== id || !out.length || !rest.length) return [g]
    const part = {...g,id:uuid(),shots:out}
    return [fix({...g,shots:rest}),fix(part)]
  })
}
export function mergeGroup(groups:readonly Group[],id:ID,into:ID):Group[] {
  const from = groups.find(g=>g.id === id)!
  // 어느 한쪽에서라도 거부한 제안은 켜지 않는다. 날짜나 위치가 없어서 꺼진 것은 거부가 아니다.
  const both = (g:Group,has:(g:Group)=>unknown,on:'useDate'|'usePlace') => [g,from].filter(has).every(x=>x[on])
  return groups.flatMap(g=>g.id === id ? [] : g.id === into ? [fix({...g,shots:[...g.shots,...from.shots],useDate:both(g,groupDay,'useDate'),usePlace:both(g,groupPosition,'usePlace')})] : [g])
}
const dayNumber = (d:string) => Date.parse(d)/864e5
/** 여행 배정 제안: 이어받은 여행 → 날짜가 기간 안에 드는 여행 → 이틀 넘게 비지 않으면 같은 새 여행 */
export function assignTrips(groups:readonly Group[],trips:readonly Trip[],inherited?:ID):Group[] {
  let fresh = '', last = ''
  return groups.map(g=>{
    if (inherited) return {...g,trip:inherited}
    const day = groupDay(g)
    const known = day && trips.find(t=>t.phase !== 'cancelled' && t.start.precision === 'day' && t.end.precision === 'day' && t.start.value <= day && day <= t.end.value)
    if (known) return {...g,trip:known.id}
    if (!fresh || (day && last && dayNumber(day)-dayNumber(last) > 3)) fresh = 'new:'+uuid()
    if (day) last = day
    return {...g,trip:fresh}
  })
}
