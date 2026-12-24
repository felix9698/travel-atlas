// 편집과 저장. 화면(React) 밖에 두어 다른 화면에 다녀와도 쓰던 글이 남는다.
// 편집 한 건은 Work 하나다. 비동기 작업은 시작할 때의 Work와 기록 ID를 쥐고, 결과도 거기에만 쓴다.
// 화면에 보이는 편집이 그 사이 바뀌었어도 앞 편집의 결과는 앞 편집(과 그 초안)으로 간다.
import { useSyncExternalStore } from 'react'
import type { DraftSummary, Entry, ID, LocalWhen, Point, Position, Result, Stored, Trip, Version } from '../../../shared/index.ts'
import type { ImportProgress } from '../../api/photos.ts'
import { atlas } from '../../app/atlas.ts'
import { dateKey, momentKey, pinKeyOf } from '../../app/derive.ts'
import { stats } from '../../app/model.ts'
import { agreed, atRisk } from '../../app/renew.ts'
import type { Live, Mode } from '../../app/source.ts'
import { amend, back, getState, load, open, set, versionOf, type Params } from '../../app/state.ts'
import { regionText, t } from '../../app/i18n/index.ts'
import { messageOf, read, type Wording } from '../../i18n/index.ts'
import { say, warn } from '../plan/data.ts'
import { STALE, closing, equal, erase, newPage, write, type Page, type Sheet } from './drafts.ts'
import { assignTrips, changed, dateOf, dirty, docOf, entryOf, finish, flaw, groupDay, groupPosition, groupShots, insertEntry, lost, moveItem, newEntry, newTrip, pinned, placeOf, problem, removeEntry, same, touched, withEntry, withPlace, withTrip, type Doc, type Flaw, type Group, type Item, type Session, type Shot } from './form.ts'
import { apart, pick, rebase } from './merge.ts'

export type Job = {id:ID,/** 넣기 시작한 기록 */to:ID,file:File,stage:'wait'|ImportProgress['stage'],error?:()=>string,shot?:Shot}
/** 겹침. next는 화면에 보이는 그대로 보낼 내용이고, 비어 있으면 여행째 지운다. choose가 있으면 기준판이 없어 사용자가 덩어리마다 고른다. */
export type Clash = {tripId:ID,now:Stored<Trip>|null,next:Trip|null,remove?:ID,choose?:{ids:ID[],mine:ReadonlySet<ID>}}
export type Suggest = {hash:string,when?:LocalWhen,position?:Position}
export type Desk = {
  session:Session|null, jobs:Job[], groups:Group[]|null
  /** 양식을 열지 못한 까닭: 자료를 아직 읽는 중, 여행이나 기록이 없음 */
  missing?:'wait'|'trip'|'entry'
  /** 사진에서 읽은 날짜·위치 제안(기록마다). 받아들이거나 무시하면 사라진다. */
  suggest:Record<ID,Suggest>
  draft:'none'|'saving'|'saved'|'failed', draftAt:number
  /** removing: 지우는 중. 답이 오면 이 기록의 입력을 버리므로 그동안 양식을 잠근다. */
  saving:boolean, removing:boolean, failed:{message:Wording,copies?:boolean,flaw?:Flaw}|null, clash:Clash|null
  /** 저장소에 남아 있는 다른 초안과, 이 창에서 초안으로 다 남기지 못하고 떠난 편집 */
  drafts:DraftSummary[]
}
type Done = {trip:Trip,ids:ID[],fresh:boolean,ask:ReadonlySet<ID>}
type Work = {
  key:ID,opened:string,mode:Mode,to:Live|null,desk:Desk,pages:Map<ID,Page>,timer:number,attempt:number
  closed:boolean,loading:boolean,halted:boolean
  /** 화면에 보여 주고 허락받은 내용. 다듬지 않고 그대로 보낸다. */
  agreed?:Trip
  /** 사용자가 날씨를 뺀 기록 */
  dry:Set<ID>,done:Map<ID,Done>
  /** 저장을 누른 때의 atlas.hand */
  hand:number
}
const blank:Desk = {session:null,jobs:[],groups:null,suggest:{},draft:'none',draftAt:0,saving:false,removing:false,failed:null,clash:null,drafts:[]}
// 개인과 데모의 편집은 따로 산다
const shown:Partial<Record<Mode,Work>> = {}
/** 떠났지만 아직 초안으로 다 남지 않은 편집(초안 실패, 올리는 중인 사진, 확인하지 않은 묶음) */
const left = new Set<Work>()
/** 닫은 편집의 초안. 지우는 동안 "쓰다 만 기록"에 다시 보이지 않게 한다. */
const gone = new Set<ID>()
const here = () => shown[getState().view.mode]
const works = () => [...new Set([...Object.values(shown),...left])]
const watchers = new Set<()=>void>(), tellAll = () => watchers.forEach(fn=>fn())
const put = (w:Work,patch:Partial<Desk>) => { w.desk = {...w.desk,...patch}; tellAll() }
export const getDesk = () => here()?.desk ?? blank
export const useDesk = <T,>(pick:(d:Desk)=>T) => useSyncExternalStore(fn=>{ watchers.add(fn); return () => { watchers.delete(fn) } },()=>pick(getDesk()))
const geo = () => import('./geo.ts')
/** 까닭은 그릴 때 그 언어로 푼다 */
const because = (e:Parameters<typeof messageOf>[0]) => () => messageOf(e)
const make = (opened:string,to:Live|null,session:Session|null,more:Partial<Desk> = {}):Work => ({key:session?.key ?? crypto.randomUUID(),opened,mode:to ? 'personal' : 'demo',to,desk:{...blank,...more,session},pages:new Map(),timer:0,attempt:0,closed:false,loading:false,halted:false,dry:new Set(),done:new Map(),hand:0})
/** 편집을 끝낸다. 뒤늦은 결과는 버려진다. 초안은 부르는 쪽이 정한다. */
function end(w:Work) { w.closed = true; clearTimeout(w.timer); left.delete(w); if (shown[w.mode] === w) delete shown[w.mode]; tellAll(); warnText() }

// ── 시작
function build(params:Params,keep?:ID):Session|NonNullable<Desk['missing']> {
  const {data} = getState(), key = crypto.randomUUID(), at = 0
  // 자료를 읽기 전에 임시 여행을 만들면 그것이 원래 대상 대신 저장된다
  if (params.tripId && !data) return 'wait'
  const trip = params.tripId ? data!.trips.find(x=>x.id === params.tripId) : undefined
  if (params.tripId && !trip) return 'trip'
  const doc:Doc = trip ? docOf(trip,versionOf('trips',trip.id)) : docOf(newTrip(),null)
  const start = (id:ID,fresh:boolean):Session => ({key,docs:{[doc.trip.id]:doc},items:[{entryId:id,tripId:doc.trip.id,fresh}],at})
  if (trip && params.tab === 'trip') return {key,docs:{[trip.id]:doc},items:[],at}
  const plan = trip?.plan.find(p=>p.id === params.planItemId)
  const old = trip?.entries.find(e=>e.id === params.entryId || (plan && e.planItemId === plan.id))
  if (old) return start(old.id,false)
  if (params.entryId) return 'entry'
  const placeId = trip && [params.placeId,plan?.placeId].find(id=>id && trip.places.some(p=>p.id === id))
  const {time,zone,offsetMinutes} = plan?.when ?? {}
  const date = params.date ? dateOf(params.date) : plan?.when.date ?? {precision:'unknown' as const}
  const entry = newEntry({...(keep && {id:keep}),...(placeId && {placeId}),...(plan && {planItemId:plan.id,title:plan.title}),
    when:{date,...(!params.date && plan && {...(time && {time}),...(zone && {zone}),...(offsetMinutes !== undefined && {offsetMinutes})})}})
  doc.trip = insertEntry(doc.trip,entry)
  if (!placeId && (params.point || params.region || params.name)) doc.trip = withPlace(doc.trip,entry.id,{
    name:params.name ?? (params.region && !params.point ? regionText(params.region) : ''),...(params.region && {region:params.region}),
    ...(params.point && {position:{...params.point,precision:params.name ? 'city' as const : 'exact' as const,source:params.name ? 'search' as const : 'pin' as const}})})
  doc.seed = doc.trip
  return start(entry.id,true)
}
/** 데모에서 연 그대로의 여행. 손대지 않았으면 언어를 바꿀 때 새 말의 자료로 다시 연다. 손댄 것은 사용자의 글이라 그대로 둔다.
 *  기록 ID를 이어 써서, 아직 넣지 않은 장소 검색어와 꼬리표도 칸에 그대로 남는다. */
let intact:Trip|undefined
const firstTrip = (s:Session|null) => s ? Object.values(s.docs)[0]?.trip : undefined
/** 화면이 열릴 때와 자료가 올 때. 같은 값으로 다시 열리면(뒤로 가기) 쓰던 것을 잇는다. */
export function begin(params:Params,to:Live|null) {
  const mode:Mode = to ? 'personal' : 'demo', key = JSON.stringify(params), was = shown[mode]
  const renew = mode === 'demo' && !!params.tripId && was?.opened === key && !!intact && firstTrip(was.desk.session) === intact
  if (was?.opened === key && was.desk.session && !renew) return
  const kept = [...left].find(w=>w.mode === mode && w.opened === key), got = kept ? null : build(params,renew ? was!.desk.session!.items[0]?.entryId : undefined)
  if (typeof got === 'string' && was?.opened === key && was.desk.missing === got) return
  if (was && renew) was.closed = true
  else if (was) part(was)
  shown[mode] = kept ?? (typeof got === 'string' ? make(key,to,null,{missing:got}) : make(key,to,got))
  if (kept) left.delete(kept)
  if (mode === 'demo') intact = kept ? undefined : firstTrip(shown[mode]!.desk.session)
  tellAll()
  void listDrafts()
}
const waiting = (w:Work) => w.desk.jobs.some(j=>j.stage !== 'failed' && j.stage !== 'done')
/** 다른 편집에 자리를 내준다. 초안으로 다 남을 때까지는 들고 있는다. */
function part(w:Work) { if (!w.desk.session || w.closed) return; left.add(w); void flush(w) }
/** 쓴 것이 모두 초안에 닿았다: 가는 중인 쓰기가 없고 마지막 순번이 확인됐다 */
const safe = (w:Work) => [...w.pages.values()].every(p=>!p.flying.size && !p.trouble) && Object.entries(w.desk.session?.docs ?? {}).every(([id,d])=>!dirty(d) || equal(w.pages.get(id)?.kept,sheetOf(d)))
const rest = (w:Work) => { if (left.has(w) && shown[w.mode] !== w && !w.desk.saving && !w.desk.groups && !w.desk.clash && !waiting(w) && safe(w)) end(w) }
/** 화면이 닫힐 때. 쓰던 것은 초안으로 남기고 되찾는 길을 알린다. */
export function leave() {
  const w = shown.personal, s = w?.desk.session
  if (!w || !s || w.desk.saving) return
  const photos = (w.desk.groups?.length ?? 0) > 0 || waiting(w)
  if (!photos && !Object.values(s.docs).some(dirty)) { void flush(w); return }
  void flush(w).then(()=>{
    const {view,notice} = getState()
    if (w.closed || shown.personal !== w || view.screen === 'add' || view.mode !== 'personal') return
    const action = {label:()=>t('draft.resume'),run:()=>{ set({notice:null}); open({screen:'add',params:JSON.parse(w.opened) as Params}) }}
    if (w.desk.draft === 'failed') warn('draft',()=>t('draft.notKept'),()=>t('draft.onlyHere'),action)
    else if (photos) say('draft',()=>t('draft.photosWaiting'),undefined,action)
    else if (w.desk.draft === 'saved' && notice?.tone !== 'warn') say('draft',()=>t('draft.kept'),undefined,action)
  })
}

// ── 고치기와 초안(입력이 800ms 멈추면)
/** by: 뒤늦게 끝난 작업이 자기 편집에 쓸 때. 없으면 지금 화면의 손길이고, 지우는 동안에는 받지 않는다. */
export function edit(change:(s:Session)=>Session,by?:Work) {
  const w = by ?? here()
  if (!w?.desk.session || w.closed || (!by && w.desk.removing)) return
  put(w,{session:change(w.desk.session),failed:null})
  clearTimeout(w.timer)
  w.timer = window.setTimeout(()=>void flush(w),800)
  warnText()
}
export const current = (s:Session):Item|undefined => s.items[s.at]
/** 그 기록이 아직 이 편집에 있을 때만 고친다. 다른 여행으로 옮겼어도 기록을 따라간다. */
const editAt = (w:Work,id:ID,change:(t:Trip)=>Trip) => { const i = w.desk.session?.items.find(x=>x.entryId === id); if (i) edit(s=>withTrip(s,i.tripId,change),w); return !!i }
export const editEntry = (patch:Partial<Entry>) => {
  const w = here(), i = w?.desk.session && current(w.desk.session)
  if (!w || !i || w.desk.removing) return
  if ('weather' in patch) { if (patch.weather) w.dry.delete(i.entryId); else w.dry.add(i.entryId) }
  editAt(w,i.entryId,t=>withEntry(t,i.entryId,patch))
}
export const editPlace = (patch:Parameters<typeof withPlace>[2]) => { const w = here(), i = w?.desk.session && current(w.desk.session); if (w && i && !w.desk.removing) editAt(w,i.entryId,t=>withPlace(t,i.entryId,patch)) }

const pageOf = (w:Work,id:ID) => { if (!w.pages.has(id)) w.pages.set(id,newPage(w.key,id)); return w.pages.get(id)! }
const sheetOf = ({trip,was,base}:Doc):Sheet => ({trip,was,base})
/** 복사해 둘 글. 이 편집에서 쓸 수 있는 글은 모두 넣는다. */
const textOf = (d:Doc,items:readonly Item[]) => { const own = d.trip.entries.filter(e=>items.some(i=>i.entryId === e.id)).map(e=>[d.trip.title,placeOf(d.trip,e)?.name,dateKey(e.when.date),e.title,e.text,...e.photos.map(p=>p.caption)].filter(Boolean).join('\n')); return [...own.length ? own : [d.trip.title],d.trip.tags.map(x=>'#'+x).join(' ')].filter(Boolean).join('\n\n') }
const textsOf = (list:readonly Work[]) => list.flatMap(w=>Object.values(w.desk.session?.docs ?? {}).filter(dirty).map(d=>textOf(d,w.desk.session!.items))).join('\n\n')
/** 초안에 남지 못한 글. 편집마다 여행마다 따로 세므로 다른 초안의 성공이 지우지 않는다. */
function warnText() {
  const text = works().flatMap(w=>Object.entries(w.desk.session?.docs ?? {}).filter(([id,d])=>w.pages.get(id)?.trouble && dirty(d)).map(([,d])=>textOf(d,w.desk.session!.items))).join('\n\n') || undefined
  // 닿았다고 확인된 것만 남았다고 말한다. 보내기 전과 보내는 중도 아직이다.
  const late = works().filter(w=>w.to && !safe(w)), unsure = late.length ? textsOf(late) : undefined
  if (text !== getState().unsafe || unsure !== getState().unsure) set({unsafe:text,unsure})
}
function showDraft(w:Work) {
  const docs = Object.entries(w.desk.session?.docs ?? {}).filter(([,d])=>dirty(d)).map(([id,d])=>({page:w.pages.get(id),sheet:sheetOf(d)}))
  const draft = !docs.length ? 'none' : docs.some(x=>x.page?.trouble) ? 'failed' : docs.every(x=>equal(x.page?.kept,x.sheet)) ? 'saved' : 'saving'
  if (!w.closed && draft !== w.desk.draft) put(w,{draft,...(draft === 'saved' && {draftAt:Date.now()})})
  warnText()
}
/** 손댄 여행마다 초안을 쓰고, 되돌렸거나 이 편집에서 빠진 여행의 초안은 지운다. 앞의 쓰기를 기다리지 않는다. */
export async function flush(w = here(),room?:{left:number}):Promise<void> {
  const s = w?.desk.session
  if (!w || !w.to || !s || w.closed) return
  const {to} = w
  clearTimeout(w.timer)
  const mine = (id:ID) => !!s.docs[id] && dirty(s.docs[id])
  const all:Promise<unknown>[] = Object.keys(s.docs).filter(mine).map(id=>write(to,pageOf(w,id),sheetOf(s.docs[id]),room))
  for (const [id,p] of w.pages) if (p.there && !mine(id) && !room) all.push(erase(to,p))
  showDraft(w)
  await Promise.all(all)
  showDraft(w)
  // 잠깐 막힌 것이면 저절로 풀린다. 판이 어긋났거나 폴더가 바뀐 것은 창을 다시 열어야 풀리므로 되풀이하지 않는다.
  if (!w.closed && [...w.pages.values()].some(p=>p.trouble && !['BUILD_MISMATCH','LOCATION_CHANGED'].includes(p.trouble.code))) { clearTimeout(w.timer); w.timer = window.setTimeout(()=>void flush(w),5000) }
  rest(w)
}
// 창을 새로 읽으면 잃는 것. 지금 편집뿐 아니라 이 창에서 앞서 하던 편집(left)도 센다.
atRisk(()=>{
  const own = works().filter(w=>w.to && !w.closed), late = own.filter(w=>!safe(w) && Object.values(w.desk.session?.docs ?? {}).some(dirty))
  const n = own.reduce((sum,{desk:{jobs,groups}})=>sum+jobs.length+(groups?.reduce((k,g)=>k+g.shots.length,0) ?? 0),0), text = textsOf(late)
  return [...late.length ? [{kind:'text' as const,...text && {text}}] : [],...n ? [{kind:'photos' as const,n}] : []]
})
const flushAll = () => { for (const w of works()) void flush(w) }
addEventListener('travel:leave',flushAll)
document.addEventListener('visibilitychange',()=>{ if (document.hidden) flushAll() })
addEventListener('pagehide',()=>{ const room = closing(); if (getState().view.mode === 'personal') for (const w of works()) void flush(w,room) })
addEventListener('beforeunload',e=>{ if (!agreed() && works().some(w=>w.desk.draft === 'failed')) e.preventDefault() })

/** 초안들을 지운다. 지우지 못하면 알리고 다시 할 수 있게 한다. 그 창이 더 써서 남긴 것은 다시 지우지 않는다(quiet면 말없이). */
async function sweep(to:Live,key:ID,pages:readonly Page[],title:Wording,quiet = false) {
  gone.add(key)
  const bad = (await Promise.all(pages.map(async p=>[p,await erase(to,p)] as const))).filter(([,e])=>e)
  if (!bad.length) return true
  gone.delete(key)
  void listDrafts()
  const again = bad.filter(([,e])=>e!.code !== STALE)
  if (again.length || !quiet) warn('draft-clean',title,because((again[0] ?? bad[0])[1]!),again.length ? {label:()=>t('draft.cleanAgain'),run:()=>{ set({notice:null}); void sweep(to,key,again.map(([p])=>p),()=>t('draft.notCleanedYet')).then(yes=>{ if (yes) say('draft-clean',()=>t('draft.cleaned')) }) }} : undefined)
  return false
}
export async function listDrafts() {
  const w = here(), result = await w?.to?.api.drafts.list()
  if (!w || !result?.ok) return
  const rows = result.data.filter(d=>d.windowId !== w.key && !gone.has(d.windowId))
  // 초안으로 남기지 못하고 떠난 편집은 서버 목록에 없다. 이 창이 들고 있는 것을 함께 보인다.
  for (const x of left) if (x !== w && !rows.some(d=>d.windowId === x.key)) for (const d of Object.values(x.desk.session?.docs ?? {})) if (dirty(d) || x.desk.groups) rows.push({windowId:x.key,tripId:d.trip.id,base:d.base,sequence:0,updatedAt:new Date().toISOString(),title:d.trip.title})
  put(w,{drafts:rows.sort((a,b)=>a.updatedAt < b.updatedAt ? 1 : -1)})
}
export async function dropDraft(windowId:ID) {
  const w = here(), rows = w?.desk.drafts.filter(d=>d.windowId === windowId) ?? []
  if (!w?.to) return
  put(w,{drafts:w.desk.drafts.filter(d=>d.windowId !== windowId)})
  // 이 창에서 떠난 편집이면 그 편집도 끝낸다
  const own = [...left].find(x=>x.key === windowId)
  if (own) { end(own); await sweep(w.to,own.key,[...own.pages.values()],()=>t('draft.notDropped')); return }
  await sweep(w.to,windowId,rows.map(d=>theirs(windowId,d.tripId,d.sequence)),()=>t('draft.notDropped'))
}
const theirs = (key:ID,tripId:ID,sequence:number):Page => ({...newPage(key,tripId),sent:sequence,sure:sequence,there:true,theirs:true})
/** 초안 되찾기. 편집을 시작한 판은 초안에 들어 있다. 옛 초안이면 판 번호와 해시가 맞는 현재본·이력에서만 찾고, 없으면 잃은 채로 둔다. */
export async function recover(windowId:ID) {
  const w = here(), to = w?.to, rows = w?.desk.drafts.filter(d=>d.windowId === windowId) ?? [], own = [...left].find(x=>x.key === windowId)
  if (!w || !to) return
  const take = (next:Work) => { part(w); left.delete(next); shown[w.mode] = next; tellAll(); void listDrafts() }
  if (own) { own.opened = w.opened; take(own); return }
  if (!rows.length) return
  const docs:Record<ID,Doc> = {}, items:Item[] = [], read:Page[] = [], hit = (base:Version,v?:Version) => !!v && v.hash === base.hash && v.rev === base.rev
  for (const row of rows) {
    const got = await to.api.drafts.get(row.windowId,row.tripId)
    if (!got.ok) { put(w,{failed:{message:because(got.error)}}); return }
    const {data,base} = got.data, trip = data as Trip
    read.push(theirs(windowId,row.tripId,got.data.sequence))
    let was = (got.data.was ?? null) as Trip|null, now:Trip|undefined
    if (base && !was) {
      const live = await to.api.trips.get(row.tripId)
      if (live.ok) now = live.data.data
      if (live.ok && hit(base,live.data)) was = live.data.data
      else {
        const past = await to.api.trips.history(row.tripId), found = past.ok && past.data.find(h=>hit(base,h))
        const old = found && await to.api.trips.snapshot(row.tripId,found.snapshotId)
        if (old && old.ok && hit(base,old.data)) was = old.data.data
      }
    }
    docs[row.tripId] = {trip,was,base}
    items.push(...touched(trip,was ?? now ?? null))
  }
  if (w.closed || !visible(w)) return
  const drafts = w.desk.drafts, next = make(w.opened,to,{key:crypto.randomUUID(),docs,items,at:0},{drafts})
  take(next)
  // 이 창의 초안으로 옮겨 적은 것이 확인된 뒤에만 앞의 초안을 지운다. 목록이 아니라 실제로 읽은 순번만 지운다.
  await flush(next)
  if (next.desk.draft !== 'saved' && !next.closed) return
  if (await sweep(to,windowId,read,()=>t('draft.notDropped'),true)) void listDrafts()
}

// ── 장소
/** 위치를 정한다. 나라는 도형으로 가려 채우되 그 사이 위치나 나라를 다시 정했으면 덮지 않는다. */
export async function setPoint(point:Point,more:{region?:string,name?:string,source:'pin'|'exif'|'search'}) {
  const {name,region,source} = more, w = here(), id = w?.desk.session && current(w.desk.session)?.entryId
  if (!w || !id || w.desk.removing) return
  const placeNow = () => { const s = w.desk.session, i = s?.items.find(x=>x.entryId === id); return s && i && placeOf(s.docs[i.tripId].trip,entryOf(s,i)) }
  editAt(w,id,t=>withPlace(t,id,{position:{lng:point.lng,lat:point.lat,precision:source === 'search' ? 'city' : 'exact',source},...(region && {region}),...(name && {name})}))
  if (region) return
  const before = placeNow(), found = await (await geo()).regionAt(point), after = placeNow()
  if (found && before && after?.id === before.id && same(after.position,before.position) && after.region === before.region) editAt(w,id,t=>withPlace(t,id,{region:found}))
}
export async function nameless() {
  const {nearCity,cityName} = await geo()
  return (p:{position?:Point,region?:string}) => { const city = p.position && nearCity(p.position); return city ? cityName(city) : p.region ? regionText(p.region) : t('record.mapSpot') }
}

// ── 사진: 한 장씩 원본부터 올린다. 실패한 파일만 다시 할 수 있다.
export function addFiles(files:Iterable<File>) {
  const w = here(), s = w?.desk.session, to = s && current(s)?.entryId, list = [...files]
  if (!w || !s || !list.length) return
  if (!to) { warn('no-photo',()=>t('photo.notHere'),()=>t('photo.tripOnly')); return }
  if (w.desk.removing) { warn('no-photo',()=>t('photo.notHere'),()=>t('photo.deleting')); return }
  put(w,{jobs:[...w.desk.jobs,...list.map(file=>({id:crypto.randomUUID(),to,file,stage:'wait' as const}))]})
  void work(w)
}
const job = (w:Work,id:ID,patch:Partial<Job>) => put(w,{jobs:w.desk.jobs.map(j=>j.id === id ? {...j,...patch} : j)})
export const retryJob = (id:ID) => { const w = here(); if (w) { job(w,id,{stage:'wait',error:undefined}); void work(w) } }
export const dropJob = (id:ID) => { const w = here(); if (w) put(w,{jobs:w.desk.jobs.filter(j=>j.id !== id)}) }
/** 지금 올리는 한 장까지만 끝내고 멈춘다. 끝난 사진은 남는다. */
export function haltJobs() { const w = here(); if (w) { w.halted = true; put(w,{jobs:w.desk.jobs.filter(j=>j.stage !== 'wait')}) } }
async function work(w:Work) {
  if (w.loading || !w.to) return
  w.loading = true; w.halted = false
  try {
    for (let next; (next = w.desk.jobs.find(j=>j.stage === 'wait')) && !w.halted && !w.closed;) {
      const {id,file} = next
      const result = await w.to.importPhoto(file,p=>{ if (p.stage !== 'done' && p.stage !== 'failed') job(w,id,{stage:p.stage}) })
      if (result.ok) job(w,id,{stage:'done',shot:{photo:result.data.photo,...result.data.suggestion}})
      else job(w,id,{stage:'failed',error:because(result.error)})
    }
  } finally {
    w.loading = false
    if (!w.closed) { for (const to of new Set(w.desk.jobs.flatMap(j=>j.shot ? j.to : []))) settle(w,to); if (shown[w.mode] !== w) void flush(w) }
  }
}
/** 올린 사진을 넣기 시작한 기록에 붙인다 */
function settle(w:Work,to:ID) {
  const s = w.desk.session!, item = s.items.find(i=>i.entryId === to), mine = w.desk.jobs.filter(j=>j.shot && j.to === to), shots = mine.map(j=>j.shot!)
  put(w,{jobs:w.desk.jobs.filter(j=>!mine.includes(j))})
  if (!item) { warn('no-photo',()=>t('photo.notAdded',{n:shots.length}),()=>t('photo.entryGone')); return }
  const entry = entryOf(s,item), have = new Set([...entry.photos,...w.desk.groups?.flatMap(g=>g.shots.map(x=>x.photo)) ?? []].map(p=>p.hash))
  const fresh = shots.filter((x,i)=>!have.has(x.photo.hash) && shots.findIndex(y=>y.photo.hash === x.photo.hash) === i), again = shots.length-fresh.length
  if (again) say('again',()=>t('photo.already',{n:again}))
  if (!fresh.length) return
  const groups = groupShots(fresh), doc = s.docs[item.tripId], trips = getState().data?.trips ?? []
  if (w.desk.groups) { put(w,{groups:[...w.desk.groups,...assignTrips(groups,trips)]}); return }
  if (item.fresh && s.items.length === 1 && !entry.photos.length && groups.length > 1) {
    // 먼저 손으로 적은 날짜와 위치는 사진이 덮지 않는다. 첫 묶음의 제안을 꺼 둔다.
    const seed = doc.seed?.entries.find(e=>e.id === entry.id), typed = !same(entry.when,seed?.when ?? {date:{precision:'unknown'}}), set = !same(placeOf(doc.trip,entry),doc.seed && seed && placeOf(doc.seed,seed))
    if (typed) groups[0].useDate = false
    if (set) groups[0].usePlace = false
    put(w,{groups:assignTrips(groups,trips,doc.base ? item.tripId : undefined)})
    return
  }
  editAt(w,to,t=>withEntry(t,to,{photos:[...entry.photos,...fresh.map(x=>x.photo)]}))
  const place = placeOf(doc.trip,entry), dated = fresh.find(x=>x.when), sited = fresh.find(x=>x.position), when = dated?.when, position = sited?.position
  const next:Suggest = {hash:(dated ?? sited)?.photo.hash ?? '',
    ...(when && !same({...entry.when,...when},entry.when) && {when}),
    ...(position && (!place?.position || Math.abs(place.position.lng-position.lng)+Math.abs(place.position.lat-position.lat) > .0005) && {position})}
  if (next.when || next.position) put(w,{suggest:{...w.desk.suggest,[to]:next}})
}
/** 지금 기록의 제안. 그 사진을 뺐으면 제안도 없다. */
export const suggestFor = (d:Desk,e:Entry) => { const s = d.suggest[e.id]; return s && e.photos.some(p=>p.hash === s.hash) ? s : undefined }
export const answer = (what:'when'|'position',yes:boolean) => {
  const w = here(), id = w?.desk.session && current(w.desk.session)?.entryId, held = id && w.desk.suggest[id]
  if (!w || !id || !held) return
  const {[what]:value,...others} = held
  put(w,{suggest:{...w.desk.suggest,[id]:others as Suggest}})
  if (!yes || !value) return
  if (what === 'when') editEntry({when:value as LocalWhen})
  else { void setPoint(value as Position,{source:'exif'}); atlas.reveal(value as Position) }
}
export const setGroups = (change:(g:Group[])=>Group[]) => { const w = here(); if (w?.desk.groups) { const groups = change(w.desk.groups); put(w,{groups:groups.length ? groups : null}) } }
/** 사용자가 확인한 묶음을 기록으로 만든다. 먼저 써 둔 기록은 통째로 첫 묶음이 된다. */
export async function takeGroups() {
  const w = here(), groups = w?.desk.groups
  if (!w || !groups?.length) return
  const {regionAt} = await geo()
  const regions = await Promise.all(groups.map(g=>{ const at = g.usePlace && groupPosition(g); return at ? regionAt(at) : undefined }))
  // 기다리는 사이 묶음을 고쳤으면 확인받은 것이 아니다
  if (w.closed || w.desk.groups !== groups || w.desk.saving) return
  const {data} = getState(), was = w.desk.session!, item = current(was)!, home = was.docs[item.tripId], ids = new Map<string,ID>(), shell = {...home.trip,entries:[],places:[]}
  const target = (key:string):Doc => { const old = data?.trips.find(t=>t.id === key); return old ? docOf(old,versionOf('trips',old.id)) : docOf(newTrip(),null) }
  let s = was
  groups.forEach((g,i)=>{
    const day = groupDay(g), when = g.shots.find(x=>x.when)?.when, at = g.usePlace && groupPosition(g), photos = g.shots.map(x=>x.photo), stay = g.trip === item.tripId || (!home.base && !data?.trips.some(t=>t.id === g.trip))
    let id = item.entryId
    if (!i) {
      if (!stay) s = moveItem(s,item,target(g.trip))
      ids.set(g.trip,s.items[0].tripId)
    } else {
      if (!ids.has(g.trip)) {
        // 새 여행에 먼저 적어 둔 이름과 태그는 처음 만드는 새 여행이 받는다
        const doc = !home.base && !s.docs[home.trip.id] && !data?.trips.some(t=>t.id === g.trip) ? docOf(shell,null) : target(g.trip)
        ids.set(g.trip,doc.trip.id); if (!s.docs[doc.trip.id]) s = {...s,docs:{...s.docs,[doc.trip.id]:doc}}
      }
      const entry = newEntry(), tripId = ids.get(g.trip)!
      id = entry.id
      s = {...withTrip(s,tripId,t=>insertEntry(t,entry)),items:[...s.items,{entryId:id,tripId,fresh:true}]}
    }
    s = withTrip(s,ids.get(g.trip)!,t=>{
      const old = t.entries.find(e=>e.id === id)!
      let next = insertEntry(t,{...old,photos:[...old.photos,...photos],when:g.useDate && day ? when! : old.when})
      if (at) next = withPlace(withEntry(next,id,{placeId:undefined}),id,{name:'',position:at,...(regions[i] && {region:regions[i]})})
      return next
    })
  })
  // 묶음에서 바뀐 장소로 갈아 낀 빈 장소는 저장할 때 거둔다
  put(w,{groups:null})
  edit(()=>({...s,at:0}),w)
}
/** 기록의 여행을 바꾼다. id가 없으면 새 여행. */
export function setTrip(id?:ID) {
  const old = id && getState().data?.trips.find(t=>t.id === id)
  if (!getDesk().saving) edit(s=>moveItem(s,current(s)!,old ? docOf(old,versionOf('trips',old.id)) : id && s.docs[id] ? s.docs[id] : docOf(newTrip(),null)))
}

// ── 저장
type Fault = NonNullable<Desk['failed']>
type Sent = {ok:true,stored:Stored<Trip>}|{ok:false,now:Stored<Trip>|null}|{ok:false,failed:Fault}
/** 여행 한 건을 보낸다. 응답을 잃었거나 판이 어긋나면 서버의 현재본을 읽어, 보낸 것과 같으면 저장된 것으로 본다. */
async function store(to:Live,base:Version|null,data:Trip):Promise<Sent> {
  const saved = await to.api.trips.save({base,data})
  if (saved.ok) return {ok:true,stored:saved.data}
  const {code} = saved.error, message = because(saved.error)
  if (code === 'BUILD_MISMATCH') { set({outdated:true}); return {ok:false,failed:{message:()=>t('save.afterRestart')}} }
  if (code === 'COPY_CONFLICT') return {ok:false,failed:{message,copies:true}}
  if (['REV_CONFLICT','EXISTS','NOT_FOUND','NETWORK','BAD_RESPONSE','TIMEOUT'].includes(code)) {
    const now:Result<Stored<Trip>> = await to.api.trips.get(data.id)
    if (now.ok && same(now.data.data,data)) return {ok:true,stored:now.data}
    if (now.ok && !(base && now.data.rev === base.rev && now.data.hash === base.hash)) return {ok:false,now:now.data}
    if (!now.ok && now.error.code === 'NOT_FOUND' && base) return {ok:false,now:null}
  }
  return {ok:false,failed:{message}}
}
/** 기준판이 없는 편집은 판 번호가 맞아도 바로 보내지 않는다. 현재본과 다른 것이 있으면 사용자가 고른다. */
async function meet(to:Live,data:Trip):Promise<Sent> {
  const now = await to.api.trips.get(data.id)
  if (now.ok) return apart(now.data.data,data).length ? {ok:false,now:now.data} : {ok:true,stored:now.data}
  return now.error.code === 'NOT_FOUND' ? {ok:false,now:null} : {ok:false,failed:{message:because(now.error)}}
}
type Namer = Awaited<ReturnType<typeof nameless>>
/** 겹침 화면이 보여 줄, 그리고 그대로 보낼 내용 */
function clashOf(w:Work,tripId:ID,now:Stored<Trip>|null,name:Namer,mine?:ReadonlySet<ID>):Clash {
  const s = w.desk.session!, doc = s.docs[tripId], ids = s.items.filter(i=>i.tripId === tripId).map(i=>i.entryId), base = now && {rev:now.rev,hash:now.hash}
  if (!now) return {tripId,now,next:finish({trip:doc.trip,was:null,base:null},ids,name)}
  if (doc.was) return {tripId,now,next:finish({trip:rebase(now.data,doc.was,doc.trip),was:now.data,base},ids,name)}
  const own = finish(doc,ids,name), list = apart(now.data,own), chosen = mine ?? new Set<ID>()
  return {tripId,now,next:pick(now.data,own,chosen),choose:{ids:list,mine:chosen}}
}
/** 기준판이 없는 초안에서 이 덩어리를 내 것으로 할지 고른다 */
export async function chooseMine(id:ID) {
  const w = here(), seen = w?.desk.clash?.now, name = await nameless(), c = w?.desk.clash
  // 기다리는 사이 다른 겹침으로 바뀌었으면 그 화면에서 고른 것이 아니다
  if (!w || w.closed || w.desk.saving || !c?.choose || c.now !== seen) return
  const mine = new Set(c.choose.mine)
  if (!mine.delete(id)) mine.add(id)
  put(w,{clash:clashOf(w,c.tripId,c.now,name,mine)})
}
const visible = (w:Work) => { const {view} = getState(); return shown[w.mode] === w && view.mode === w.mode && view.screen === 'add' }
export async function save(w = here()) {
  const to = w?.to
  if (!w || !to || w.desk.saving || w.desk.clash || !w.desk.session) return
  if (waiting(w)) { put(w,{failed:{message:()=>t('save.photosBusy')}}); return }
  if (w.desk.groups) { put(w,{failed:{message:()=>t('save.groupsFirst')}}); return }
  put(w,{saving:true,failed:null})
  w.attempt++
  w.hand = atlas.hand
  const stop = (patch:Partial<Desk>) => { put(w,{saving:false,...patch}); void flush(w) }
  try {
    const name = await nameless(), before = stats(getState().data).regions, s = w.desk.session!
    const plans = Object.entries(s.docs).filter(([,d])=>changed(d)).map(([id,doc])=>{
      const ids = s.items.filter(i=>i.tripId === id).map(i=>i.entryId)
      return {id,doc,ids,data:doc.trip === w.agreed ? doc.trip : finish(doc,ids,name)}
    })
    for (const {data,ids} of plans) {
      const wrong = problem(data,ids) && flaw(data,ids)
      if (wrong) return stop({failed:{message:()=>problem(data,ids)!,flaw:wrong},session:{...w.desk.session!,at:Math.max(0,s.items.findIndex(i=>i.entryId === (ids.includes(wrong.entryId!) ? wrong.entryId : ids[0])))}})
    }
    for (const {id,doc,ids,data} of plans) {
      const sent = await (lost(doc) ? meet(to,data) : store(to,doc.base,data))
      if (!sent.ok) return stop('now' in sent ? {clash:clashOf(w,id,sent.now,name)} : {failed:sent.failed})
      const {rev,hash,data:trip} = sent.stored, old = w.done.get(id)
      // 보낸 것만 확정한다. 그 사이 이어 쓴 것은 새 판 위에 다시 초안이 된다.
      const now = w.desk.session!, live = now.docs[id].trip, mine = live === doc.trip ? trip : rebase(trip,doc.trip,live)
      put(w,{session:{...now,docs:{...now.docs,[id]:{trip:mine,was:trip,base:{rev,hash}}},items:now.items.map(i=>i.tripId === id ? {...i,fresh:false} : i)}})
      const ask = ids.filter(e=>!w.dry.has(e) && !same(pinOf(doc.was,e),pinOf(trip,e)))
      w.done.set(id,{trip,ids:[...new Set([...old?.ids ?? [],...ids])],fresh:!!old?.fresh || s.items.some(i=>i.tripId === id && i.fresh),ask:new Set([...old?.ask ?? [],...ask])})
    }
    w.agreed = undefined
    if (Object.values(w.desk.session!.docs).some(changed) || waiting(w) || w.desk.groups) {
      stop({})
      say('saved',()=>t('save.saved'),()=>t('save.restDraft'))
      void load(true)
      rest(w)
      return
    }
    await finishWork(w,to,before)
  } catch (error) { stop({failed:{message:()=>t('save.failedKept',{why:error instanceof Error ? error.message : ''})}}) }
}
const pinOf = (t:Trip|null,id:ID) => { const e = t?.entries.find(x=>x.id === id); return e && pinned(e,placeOf(t!,e)) }
/** 모두 저장했다: 초안을 지우고, 아직 이 편집을 보고 있으면 시트를 닫는다 */
async function finishWork(w:Work,to:Live,before:ReadonlySet<string>) {
  const done = [...w.done.values()], seen = visible(w), first = w.attempt === 1, still = () => atlas.hand === w.hand
  end(w)
  const fresh = getState().view.mode === 'personal' ? load(true) : undefined
  const n = done.reduce((k,d)=>k+d.ids.length,0)
  if (done.length) say('saved',()=>t('save.saved'),n > 1 ? done.length > 1 ? ()=>t('save.manyTrips',{trips:done.length,n}) : ()=>t('save.oneTrip',{title:done[0].trip.title,n}) : done[0].trip.title)
  if (seen) back()
  void sweep(to,w.key,[...w.pages.values()],done.length ? ()=>t('save.savedDirty') : ()=>t('draft.notCleaned'))
  await fresh
  if (seen) celebrate(done,before,first,still)
  void weatherAfter(to,done)
}
/** 지도 화면이면 그 핀을 골라 한 번만 물결을 보낸다. 처음 가 본 나라면 면이 차오른다. */
function celebrate(done:readonly Done[],before:ReadonlySet<string>,first:boolean,still:()=>boolean) {
  const rows = done.flatMap(({trip,ids})=>ids.flatMap(id=>{ const e = trip.entries.find(x=>x.id === id); return e ? {trip,e,p:placeOf(trip,e)} : [] })), row = rows.find(r=>r.p?.position && r.e.kind !== 'note') ?? rows[0]
  if (!row) return
  setTimeout(()=>{
    if (getState().view.mode !== 'personal') return
    const {view} = getState(), region = rows.find(r=>r.e.kind === 'visit' && r.p?.region && !before.has(r.p.region))?.p?.region, key = row.p?.position && pinKeyOf(row.trip.id,row.p.id)
    if (view.screen === 'atlas' && done.some(d=>d.fresh)) {
      const year = +dateKey(row.e.when.date).slice(0,4) || undefined
      amend({lens:'record',momentId:row.e.kind === 'transit' ? undefined : momentKey(row.trip.id,row.e.id),selection:key && row.e.kind !== 'transit' ? {pinKey:key} : {},year:view.year === year ? year : undefined})
      // 답을 기다리는 사이 사용자가 지도를 옮겼으면 그 자리에 둔다
      const points = !still() ? [] : rows.flatMap(r=>r.p?.position ?? [])
      if (points.length > 1) atlas.fit(points)
      else if (points[0]) atlas.reveal(points[0])
    }
    if (!first) return
    const play = () => { if (region) atlas.celebrate(region); else if (key) atlas.ripple(key) }
    const wait = (n:number) => { if (atlas.busy && n) setTimeout(()=>wait(n-1),120); else setTimeout(play,140) }
    // 위의 이동은 다음 프레임에 시작한다
    requestAnimationFrame(()=>wait(25))
  },80)
}
/** 겹침 화면에서 본 그대로 저장한다(지우던 중이었으면 지운다). 그 사이 또 바뀌면 다시 묻는다. */
export async function keepMine() {
  const w = here(), {clash,session} = getDesk()
  if (!w || !clash || !session || w.desk.saving) return
  if (clash.remove) { await removeHere(clash); return }
  const {now,next,tripId} = clash
  w.agreed = next!
  put(w,{session:{...session,docs:{...session.docs,[tripId]:{trip:next!,was:now?.data ?? null,base:now && {rev:now.rev,hash:now.hash}}}},clash:null})
  await save(w)
}
/** 지우지 않고 쓰던 양식으로 돌아간다 */
export const unclash = () => { const w = here(); if (w) put(w,{clash:null}) }
/** 현재본에 지금 고치던 기록이 남아 있어 다시 열 수 있다. 아니면 닫는 것밖에 없다. */
export const reopens = ({now}:Clash,s:Session) => { const item = current(s); return !!now && (!item || now.data.entries.some(e=>e.id === item.entryId)) }
/** 현재본 다시 열기. 내가 쓰던 것이 초안에 남은 것을 확인한 뒤에만 연다. */
export async function reopen() {
  const w = here(), {clash,session} = getDesk()
  if (!w?.to || !clash || !session) return
  put(w,{failed:null})
  await flush(w)
  if (w.closed || w.desk.saving || w.desk.clash !== clash) return
  // 기다리는 사이 다른 편집으로 갔으면 그 화면을 바꾸지 않는다. 쓰던 것은 초안(또는 떠난 편집)에 있다.
  if (!visible(w)) { put(w,{clash:null}); rest(w); return }
  if (!safe(w)) { put(w,{failed:{message:()=>t('clash.notClosed')}}); return }
  const {now} = clash, item = current(session)
  // 여기부터는 기다리지 않는다. 자료는 연 뒤에 새로 읽는다.
  end(w)
  void load(true)
  if (!now || !reopens(clash,session)) { back(); say('draft',()=>t('draft.mineKept'),()=>t('draft.whereKept')); return }
  shown[w.mode] = make(w.opened,w.to,{key:crypto.randomUUID(),docs:{[now.data.id]:docOf(now.data,{rev:now.rev,hash:now.hash})},items:item ? [{...item,fresh:false}] : [],at:0})
  tellAll()
  void listDrafts()
}
/** 쓰던 것을 버린다. 가는 중인 초안까지 지운 뒤에 끝난다. */
export async function discard() {
  const w = here()
  if (!w || w.desk.saving) return
  end(w)
  if (w.to) await sweep(w.to,w.key,[...w.pages.values()],()=>t('draft.ownNotDropped'))
}

// ── 지우기: "내가 본 판의 그 기록"을 뺀다. 마지막 기록이면 여행째 휴지통으로 간다.
type Out = {ok:true,stored:Stored<Trip>|null,trashId?:ID}|{ok:false,now:Stored<Trip>|null}|{ok:false,failed:Fault}
async function takeOut(to:Live,seen:Trip,base:Version,entryId:ID):Promise<Out> {
  if (seen.entries.length > 1 || seen.plan.length) return store(to,base,removeEntry(seen,entryId))
  const got = await to.api.trips.remove(seen.id,base)
  if (got.ok) return {ok:true,stored:null,trashId:got.data.trashId}
  const now = await to.api.trips.get(seen.id)
  if (now.ok) return now.data.rev === base.rev && now.data.hash === base.hash ? {ok:false,failed:{message:because(got.error)}} : {ok:false,now:now.data}
  if (now.error.code !== 'NOT_FOUND') return {ok:false,failed:{message:because(got.error)}}
  if (!['NETWORK','BAD_RESPONSE','TIMEOUT'].includes(got.error.code)) return {ok:false,now:null}
  // 지워졌는데 응답만 잃었다. 되돌릴 표를 휴지통에서 찾는다.
  const trash = await to.api.trash.list()
  return {ok:true,stored:null,trashId:trash.ok ? trash.data.filter(t=>t.kind === 'trips' && t.id === seen.id).sort((a,b)=>a.deletedAt < b.deletedAt ? 1 : -1)[0]?.trashId : undefined}
}
/** 되돌리려는 기록이 이미 다시 있고 내용이 다르다. 어느 쪽도 덮지 않고 나란히 보인다. */
async function compare(to:Live,now:Stored<Trip>,trip:Trip,entryId:ID,base:Version) {
  const name = await nameless(), was = shown.personal, params = {tripId:trip.id,entryId}
  if (getState().view.mode !== 'personal') return
  const w = make(JSON.stringify(params),to,{key:crypto.randomUUID(),docs:{[trip.id]:{trip,was:null,base}},items:[{entryId,tripId:trip.id,fresh:false}],at:0})
  put(w,{clash:clashOf(w,trip.id,now,name)})
  if (was) part(was)
  shown.personal = w
  open({screen:'add',params})
  tellAll()
  void flush(w)
}
/** 지운 뒤의 알림. 되돌리기는 그 기록이 지금 없을 때 원래 자리에 얹는 것이다. */
function sayRemoved(to:Live,seen:Trip,base:Version,out:Extract<Out,{ok:true}>,entryId:ID) {
  const {stored,trashId} = out, without = stored?.data ?? removeEntry(seen,entryId), undo = async()=>{
    set({notice:null})
    let why:Wording|undefined
    const back = stored ? null : await to.api.trash.restore(trashId!,null)
    if (!back?.ok) for (let n=0;n<3;n++) {
      const now = await to.api.trips.get(seen.id)
      if (!now.ok) { why = because(back?.error ?? now.error); break }
      const cur = now.data.data
      if (cur.entries.some(e=>e.id === entryId)) {
        // 다른 창이 먼저 되살렸다. 같은 내용이면 할 일이 없고, 고쳤으면 견준다.
        const old = pick(cur,seen,new Set([entryId]),false)
        why = undefined
        if (apart(cur,old).includes(entryId)) await compare(to,now.data,old,entryId,base)
        break
      }
      // 지운 뒤 다른 곳을 고쳤어도 지운 기록만 되살린다. 그 장소나 표지를 그사이 다시 정했으면 그쪽을 둔다.
      const mine = {...seen,places:seen.places.map(p=>cur.places.find(x=>x.id === p.id) ?? p),...(cur.coverEntryId && {coverEntryId:cur.coverEntryId})}
      const r = await store(to,{rev:now.data.rev,hash:now.data.hash},rebase(cur,without,mine))
      why = r.ok ? undefined : 'failed' in r ? r.failed.message : ()=>t('undo.tripChanged')
      if (r.ok || 'failed' in r) break
    }
    if (why) warn('restore',()=>t('undo.failed'),why,{label:()=>t('undo.again'),run:()=>void undo()}); else await load(true)
  }
  if (stored) say('remove'+entryId,()=>t('delete.entryDone'),seen.title,{label:()=>t('common.undo'),run:()=>void undo()})
  else say('remove'+entryId,()=>t('delete.tripDone',{title:seen.title}),()=>t('delete.inTrash'),trashId ? {label:()=>t('common.undo'),run:()=>void undo()} : undefined)
}
/** 편집 중인 기록을 지운다. 지운 것이 확인된 뒤에만 그 입력을 버리고, 함께 고치던 다른 기록의 입력은 남긴다.
 *  지우는 데 동의한 것은 이 기록 하나다. 다른 기록은 편집을 시작한 판을 그대로 지녀, 저장할 때 다른 창의 변경과 견준다. */
export async function removeHere(agreed?:Clash) {
  const w = here(), to = w?.to, s = w?.desk.session, item = s && (agreed ? s.items.find(i=>i.entryId === agreed.remove) : current(s))
  if (!w || !to || !s || !item || item.fresh || w.desk.saving) return
  const doc = s.docs[item.tripId], {entryId,tripId} = item, idle = {saving:false,removing:false}
  put(w,{saving:true,removing:true,failed:null,clash:null})
  const seen = agreed?.now?.data ?? doc.was, base = agreed?.now ? {rev:agreed.now.rev,hash:agreed.now.hash} : doc.base!
  const now = seen ? null : await to.api.trips.get(tripId)
  const out:Out = seen ? await takeOut(to,seen,base,entryId) : now!.ok ? {ok:false,now:now!.data} : now!.error.code === 'NOT_FOUND' ? {ok:false,now:null} : {ok:false,failed:{message:because(now!.error)}}
  if (w.closed) { if (out.ok) { await load(true); sayRemoved(to,seen!,base,out,entryId) } return }
  if (!out.ok && 'failed' in out) { put(w,{...idle,failed:{...out.failed,message:()=>t('delete.failedWhy',{why:read(out.failed.message)})}}); void flush(w); return }
  // 여행이 그사이 바뀌었고 기록이 아직 있으면 무엇이 지워지는지 다시 보이고 묻는다
  if (!out.ok && out.now?.data.entries.some(e=>e.id === entryId)) {
    const trip = out.now.data
    put(w,{...idle,clash:{tripId,now:out.now,next:trip.entries.length > 1 || trip.plan.length ? removeEntry(trip,entryId) : null,remove:entryId}}); void flush(w); return
  }
  const stored = out.ok ? out.stored : out.now, live = w.desk.session!, cur = live.docs[tripId], docs = {...live.docs}
  let items = live.items.filter(i=>i.entryId !== entryId)
  const stay = items.some(i=>i.tripId === tripId)
  // 지운 기록에서 고치던 장소는 함께 버린다
  const gonePlace = placeOf(cur.trip,entryOf(live,item))?.id, before = cur.was?.places.find(p=>p.id === gonePlace), used = items.some(i=>i.tripId === tripId && entryOf(live,i).placeId === gonePlace)
  const mine = removeEntry(used || !before ? cur.trip : {...cur.trip,places:cur.trip.places.map(p=>p.id === gonePlace ? before : p)},entryId), old = cur.was && removeEntry(cur.was,entryId)
  if (out.ok && !stored) {
    // 여행째 휴지통으로 보냈다. 함께 쓰던 새 글이 있으면 새 여행으로 남긴다.
    docs[tripId] = {trip:mine,was:null,base:null}
    items = items.map(i=>i.tripId === tripId ? {...i,fresh:true} : i)
    if (!stay) delete docs[tripId]
  } else {
    // 내가 본 판에서 바로 지웠을 때만 새 판이 기준판이 된다. 아니면 다른 창의 변경이 끼었으므로 원래 기준판을 지킨다.
    const next:Doc = out.ok && !agreed && old && stored ? {trip:rebase(stored.data,old,mine),was:stored.data,base:{rev:stored.rev,hash:stored.hash}} : {trip:mine,was:old,base:cur.base}
    docs[tripId] = next
    if (!stay && !(lost(next) ? !stored || apart(stored.data,mine).length : changed(next))) delete docs[tripId]
  }
  const more = Object.values(docs).some(changed) || !!w.desk.groups || w.desk.jobs.some(j=>items.some(i=>i.entryId === j.to)), seenHere = visible(w)
  if (more) { put(w,{...idle,session:{...live,docs,items,at:Math.max(0,Math.min(live.at,items.length-1))}}); void flush(w) } else { end(w); if (seenHere) back(); void sweep(to,w.key,[...w.pages.values()],()=>t('delete.draftLeft')) }
  await load(true)
  if (out.ok) sayRemoved(to,seen!,base,out,entryId)
  else say('remove'+entryId,stored ? ()=>t('delete.entryAlready') : ()=>t('delete.tripAlready'),stored ? ()=>t('delete.elsewhereRest') : ()=>t('delete.elsewhere'))
}
/** 읽는 화면에서 지우기. 화면에 보이던 판에서 그 기록만 뺀다. */
export async function removeRecord(to:Live,tripId:ID,entryId:ID) {
  const trip = getState().data?.trips.find(x=>x.id === tripId), base = versionOf('trips',tripId)
  if (!trip?.entries.some(e=>e.id === entryId) || !base) return false
  const out = await takeOut(to,trip,base,entryId)
  if (out.ok) { await load(true); sayRemoved(to,trip,base,out,entryId); return true }
  if ('failed' in out) { warn('remove',()=>t('delete.failed'),out.failed.message); return false }
  await load(true)
  if (out.now?.data.entries.some(e=>e.id === entryId)) warn('remove',()=>t('delete.notYet'),()=>t('delete.changedMeta'))
  else say('remove'+entryId,()=>t('delete.entryAlready'))
  return false
}

// ── 그날의 날씨
async function askWeather(to:Live,pin:{day:string,point:Point},zone?:string):Promise<Result<NonNullable<Entry['weather']>>> {
  const result = await to.api.weather.history({point:pin.point,day:pin.day,...(zone && {zone})})
  if (!result.ok) return result
  const day = result.data.days.find(d=>d.day === pin.day)
  if (!day || (day.minC === undefined && day.maxC === undefined && day.rainMm === undefined)) { const error = {code:'NOT_FOUND' as const,message:'그날의 자료가 아직 없습니다.',own:()=>t('weather.none')}; return {ok:false,status:'error',error} }
  return {ok:true,status:'ok',data:{day,point:pin.point,source:result.meta?.source ?? 'Open-Meteo',fetchedAt:result.meta?.fetchedAt ?? new Date().toISOString()}}
}
/** 단추로 부르는 날씨. 기다리는 사이 날짜나 위치를 바꿨으면 붙이지 않는다. 오류가 있으면 그 글을 돌려준다. */
export async function fetchWeather():Promise<(()=>string)|undefined> {
  const w = here(), s = w?.desk.session, item = s && current(s)
  if (!w?.to || !s || !item) return
  const id = item.entryId, trip = s.docs[item.tripId].trip, e = entryOf(s,item), pin = pinned(e,placeOf(trip,e))
  if (!pin) return
  const got = await askWeather(w.to,pin,placeOf(trip,e)?.zone)
  if (!got.ok) return because(got.error)
  const i = w.desk.session?.items.find(x=>x.entryId === id)
  if (i && same(pinOf(w.desk.session!.docs[i.tripId].trip,id),pin)) { w.dry.delete(id); editAt(w,id,t=>withEntry(t,id,{weather:got.data})) }
}
/** 설정에서 동의한 경우에만. 저장이 끝난 뒤 따로 하며, 실패해도 저장에는 영향이 없다. 이번에 날짜나 위치가 정해진 기록만 묻는다. */
async function weatherAfter(to:Live,done:readonly Done[]) {
  // 요청 하나하나의 직전에 다시 본다. 도는 사이 동의를 거두거나 데모로 갈 수 있다.
  const may = () => { const {settings,online,view} = getState(); return !!settings?.data.autoHistoryWeather && !settings.data.offline && online && view.mode === 'personal' }
  for (const {trip,ask} of done) {
    const found = new Map<ID,NonNullable<Entry['weather']>>()
    for (const id of ask) {
      const e = trip.entries.find(x=>x.id === id), pin = pinOf(trip,id)
      if (!e || !pin || e.weather) continue
      if (!may()) return
      const got = await askWeather(to,pin,placeOf(trip,e)?.zone)
      if (got.ok) found.set(id,got.data)
    }
    if (!found.size || !may()) continue
    const now = await to.api.trips.get(trip.id)
    // 그 사이 사용자가 고쳤으면 날씨 때문에 건드리지 않는다
    if (!now.ok || !same(now.data.data,trip)) continue
    const base = {rev:now.data.rev,hash:now.data.hash}, saved = await to.api.trips.save({base,data:{...trip,entries:trip.entries.map(e=>found.has(e.id) ? {...e,weather:found.get(e.id)} : e)}})
    if (!saved.ok) continue
    absorb(base,saved.data)
    await load(true)
  }
}
/** 이 창이 날씨를 붙여 판이 올라갔다. 그 앞 판에서 시작한 편집이 자기 창과 겹쳤다고 묻지 않게 기준판을 함께 옮긴다. */
function absorb(old:Version,{data,rev,hash}:Stored<Trip>) {
  for (const w of works()) {
    const doc = w.desk.session?.docs[data.id]
    if (!doc?.was || doc.base?.hash !== old.hash || doc.base.rev !== old.rev || w.desk.saving) continue
    put(w,{session:{...w.desk.session!,docs:{...w.desk.session!.docs,[data.id]:{trip:rebase(data,doc.was,doc.trip),was:data,base:{rev,hash},...(doc.seed && {seed:rebase(data,doc.was,doc.seed)})}}}})
  }
}
