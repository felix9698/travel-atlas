// 세 화면이 함께 쓰는 상태·저장·조회 훅
import { useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react'
import type { DateValue, Documents, ErrorCode, ID, Kind, MessageRef, Result, SourceMeta, Stored, PlanItem, Point, Position, Trip, Version, Wish } from '../../../shared/index.ts'
import type { Live } from '../../app/source.ts'
import { atlas } from '../../app/atlas.ts'
import { atRisk, type Loss } from '../../app/renew.ts'
import { getState, load, open, set, useApp, useLive, versionOf, type Params } from '../../app/state.ts'
import { messageOf, read, type Wording } from '../../i18n/index.ts'
import { t } from './i18n/index.ts'
import { makeLine, sameVersion, type Step } from './line.ts'
import { backward, comma, describe, diffLines, putBack, sameData, touched, valueOf } from './logic.ts'
export { versionOf }

// ── 화면을 떠나도 이 창에서는 남는 값(작성 중인 양식, 조회 조건). 저장소에는 쓰지 않는다.
const kept = new Map<string,unknown>(), watchers = new Set<()=>void>()
const watch = (fn:()=>void) => { watchers.add(fn); return () => { watchers.delete(fn) } }
export function keep(key:string,value:unknown) { if (value === undefined) kept.delete(key); else kept.set(key,value); watchers.forEach(fn=>fn()) }
/** 화면 밖에서 지금 값만 읽는다 */
export const peek = <T,>(name:string) => kept.get(getState().view.mode+':'+name) as T|undefined
export function useKept<T>(name:string,init:T):[T,(v:T|((old:T)=>T))=>void] {
  const key = useApp(s=>s.view.mode)+':'+name
  const first = useRef(init)
  const value = useSyncExternalStore(watch,()=>kept.has(key) ? kept.get(key) as T : first.current)
  return [value,v=>keep(key,typeof v === 'function' ? (v as (o:T)=>T)(kept.has(key) ? kept.get(key) as T : first.current) : v)]
}

/** 펼친 카드의 자리로. 멀리서 보고 있으면 알아볼 만큼 당기고, 이미 확대했으면 배율을 두고 따라간다. */
export const goSee = (point:Point,zoom:number) => (atlas.camera?.zoom ?? 0) < zoom-.01 ? atlas.place(point,zoom) : atlas.reveal(point)

// ── 번들 카탈로그(공항·국가·비자). 1MB가 넘어 필요할 때 읽는다. 외부 조회가 아니라 데모에서도 쓴다.
export type Catalog = typeof import('../../api/catalog.ts')
let catalog:Catalog|null = null
export function useCatalog() {
  const [,draw] = useReducer(n=>n+1,0)
  useEffect(()=>{
    let on = true
    if (!catalog) void import('../../api/catalog.ts').then(m=>{ catalog = m; if (on) draw() })
    return () => { on = false }
  },[])
  return catalog
}

// ── 외부 조회 한 건
/** own은 서버가 아니라 화면이 만든 이유다. 언어를 바꾸면 그 언어로 다시 읽힌다. */
export type Fail = {code:ErrorCode,message:string,retryAfterSec?:number,detail?:MessageRef,own?:()=>string}
export const textOf = (e:Fail) => e.own?.() ?? messageOf(e)
export type Asked<T> = {phase:'idle'|'busy'|'done'|'fail',data?:T,empty?:boolean,meta?:SourceMeta,error?:Fail,retry:()=>void}
const answers = new Map<string,Result<unknown>>()
// 데모에서는 묻지 않고, 받아 둔 실제 자료가 있는 것만 그 출처와 날짜로 보여 준다
let fixed:typeof import('../../../assets/demo/plan.ts')['fixed']|undefined
// 서버가 정한 만료가 지난 답은 다시 묻고, 새 답이 올 때까지와 실패했을 때는 '이전 조회'로 보인다
const fresh = (r?:Result<unknown>) => !!r?.ok && (!r.meta?.expiresAt || Date.parse(r.meta.expiresAt) > Date.now())
const aged = (r:Result<unknown>):Result<unknown> => r.ok && r.meta && !r.meta.cached && !fresh(r) ? {...r,meta:{...r.meta,cached:true}} : r
/** 키나 연결 설정이 바뀌면 받아 둔 답을 비운다 */
export const forgetAnswers = () => answers.clear()
/** key가 정해지면 묻는다. key가 바뀌거나 화면을 떠나면 취소하고 늦은 답은 버린다. 성공한 답은 만료될 때까지 이 창에서 다시 쓴다. */
export function useAsk<T>(key:string|null|false|undefined,ask:((signal:AbortSignal)=>Promise<Result<T>>)|null|undefined|false):Asked<T> {
  const [turn,again] = useReducer((n:number)=>n+1,0)
  const [got,setGot] = useState<{key:string,turn:number,result:Result<unknown>}|null>(null)
  const demo = useApp(s=>s.view.mode === 'demo'), [,draw] = useReducer((n:number)=>n+1,0)
  useEffect(()=>{ if (demo && !fixed) void import('../../../assets/demo/plan.ts').then(m=>{ fixed = m.fixed; draw() }) },[demo])
  const fn = useRef(ask)
  fn.current = ask
  const on = !!key && !!ask && !demo, still = demo && key ? fixed?.(key) : undefined
  useEffect(()=>{
    if (!on || fresh(answers.get(key as string))) return
    const stop = new AbortController()
    void (fn.current as (s:AbortSignal)=>Promise<Result<T>>)(stop.signal).then(result=>{
      if (stop.signal.aborted) return
      if (result.ok) answers.set(key as string,result)
      setGot({key:key as string,turn,result})
    })
    return () => stop.abort()
  },[key,on,turn])
  const held = answers.get(key as string), old = useMemo(()=>held && aged(held),[held,held && fresh(held)])
  const result = still ? still as Result<T> : on ? (old ?? (got?.key === key && got?.turn === turn ? got.result : undefined)) as Result<T>|undefined : undefined
  return useMemo(()=>!on && !result ? {phase:'idle' as const,retry:again} : !result ? {phase:'busy' as const,retry:again}
    : result.ok ? {phase:'done' as const,data:result.data,empty:result.status === 'empty',meta:result.meta,retry:again} : {phase:'fail' as const,error:result.error,retry:again},[on,on ? result : still && key])
}

// ── 저장
// 이 창이 확정한 쓰기의 계보. 편집을 시작한 판에서 내 쓰기만 거쳐 온 판까지만 이어받는다. 밖에서 바뀐 판은 이어지지 않아 409로 드러난다.
const heirs = new Map<string,Version>(), tag = (v:Version) => v.rev+':'+v.hash
const moved = (from:Version|null,to:Version) => { if (from && !sameVersion(from,to)) heirs.set(tag(from),to) }
export function follow(v:Version|null):Version|null { while (v && heirs.has(tag(v))) v = heirs.get(tag(v))!; return v }
type Saved<K extends Kind> = {ok:true,stored:Stored<Documents[K]>}|{ok:false,error:Fail,current?:Stored<Documents[K]>}
/** 결과를 아직 모르는 saveDoc의 본문. 응답을 잃은 뒤의 확인 조회까지 든다. */
const sending:Documents[Kind][] = []
/** 저장하고 화면 자료를 새로 읽는다. 응답을 잃었거나 버전이 어긋나면 현재본을 확인해 같은 내용이면 성공으로 본다. */
export async function saveDoc<K extends Kind>(live:Live,kind:K,data:Documents[K],base:Version|null = versionOf(kind,data.id)):Promise<Saved<K>> {
  sending.push(data)
  const got = await send(live,kind,data,base).finally(()=>sending.splice(sending.indexOf(data),1))
  if (got.ok) await load(true)
  return got
}
async function send<K extends Kind>(live:Live,kind:K,data:Documents[K],base:Version|null):Promise<Saved<K>> {
  const door = live.api[kind] as unknown as {save(v:{base:Version|null,data:Documents[K]}):Promise<Result<Stored<Documents[K]>>>,get(id:ID):Promise<Result<Stored<Documents[K]>>>}
  const result = await door.save({base,data})
  if (result.ok) { moved(base,result.data); return {ok:true,stored:result.data} }
  if (['REV_CONFLICT','EXISTS','NETWORK','BAD_RESPONSE'].includes(result.error.code)) {
    const now = await door.get(data.id)
    if (now.ok) {
      if (sameData(now.data.data,data)) { moved(base,now.data); return {ok:true,stored:now.data} }
      return {ok:false,error:result.error,current:now.data}
    }
  }
  return {ok:false,error:result.error}
}
/** 지우고 되돌리기를 띄운다. 휴지통에 남는다. */
export async function removeDoc(live:Live,kind:Kind,id:ID,title:string) {
  const base = versionOf(kind,id)
  if (!base) return false
  const result = await live.api[kind].remove(id,base)
  if (!result.ok) { warn('remove',()=>t('save.notDeleted'),()=>textOf(result.error)); return false }
  for (const [k,v] of made) if (v.trip.id === id) made.delete(k)
  await load(true)
  say('remove'+id,()=>t('save.deleted',{title}),()=>t('save.inTrash'),{label:()=>t('save.putBack'),run:async()=>{
    set({notice:null})
    const back = await live.api.trash.restore(result.data.trashId,null)
    if (back.ok) await load(true)
    else warn('restore',()=>t('save.notRestored'),()=>textOf(back.error))
  }})
  return true
}

type Action = {label:Wording,run:()=>void}
let timer = 0
// 셸은 meta도 read()로 읽는다. Notice의 유형이 Wording으로 넓어지면 아래 두 단언을 지운다.
export function say(id:string,title:Wording,meta?:Wording,action?:Action) {
  clearTimeout(timer)
  const notice = {id,title,meta:meta as string|undefined,action}
  set({notice})
  // 읽고 누를 시간을 준 뒤 물러난다. 다른 알림으로 바뀌었으면 건드리지 않는다.
  timer = window.setTimeout(()=>{ if (getState().notice === notice) set({notice:null}) },action ? 12000 : 5000)
}
export function warn(id:string,title:Wording,meta?:Wording,action?:Action) { set({notice:{id,title,meta:meta as string|undefined,action,tone:'warn'}}) }

// ── 여행 일정 고치기: 화면은 바로 바뀌고 저장은 여행마다 한 줄로 선다(line.ts)
function putTrip(trip:Trip,version:Version|null) {
  const {data,view} = getState(), key = 'trips/'+trip.id
  // 목록이 더 새 판을 이미 읽었으면 덮지 않는다
  if (!data || view.mode !== 'personal' || (version && (versionOf('trips',trip.id)?.rev ?? 0) > version.rev)) return
  const versions = version ? new Map(data.versions).set(key,version) : data.versions
  if (version && data.versions.has(trip.id)) (versions as Map<string,Version>).set(trip.id,version)
  set({data:{...data,trips:data.trips.map(t=>t.id === trip.id ? trip : t),versions}})
}
/** 끄는 동안의 미리보기. 들었을 때의 판이 아니면 옛 본문을 새 판 위에 올리지 않는다. */
export function showTrip(trip:Trip,base:Version|null) {
  const {data} = getState()
  if (data && sameVersion(versionOf('trips',trip.id),base)) set({data:{...data,trips:data.trips.map(t=>t.id === trip.id ? trip : t)}})
}
/** name은 저장하지 못했을 때 보여 줄 변경의 이름, undo는 이 변경만의 역연산 */
type Edit = {name:Wording,title?:Wording,meta?:Wording,undo?:(t:Trip)=>Trip,back?:boolean,
  /** 고칠 대상이 다른 창에서 없어졌을 때 내놓을 다음 행동 */
  gone?:Action}
export type Unsaved = {steps:Step<Edit>[],error:Fail,clash:boolean}
const lines = new Map<ID,ReturnType<typeof makeLine<Edit>>>()
const lineOf = (live:Live,id:ID) => {
  if (!lines.has(id)) lines.set(id,makeLine<Edit>({
    now:()=>{ const data = getState().data?.trips.find(t=>t.id === id); return data && {data,version:versionOf('trips',id)} },
    show:putTrip,moved,save:v=>live.api.trips.save(v),get:()=>live.api.trips.get(id),
    failed(all,fault,clash) {
      const error = fault as Fail
      const steps = all.filter(s=>!s.edit.back)
      if (!steps.length) { warn('trip',()=>t('save.notUndone'),()=>clash ? t('save.keptTheirs') : textOf(error)); return }
      const name = 'unsaved:'+id, was = kept.get('personal:'+name) as Unsaved|undefined, next = {steps:[...was?.steps ?? [],...steps],error,clash}
      keep('personal:'+name,next)
      warn('trip',()=>t(clash ? 'save.elsewhere' : 'save.rolledBack'),()=>t('save.rolledBackMeta',{names:next.steps.map(s=>read(s.edit.name)).join(comma()),why:clash ? t('save.loadedLatest') : textOf(error)}),{label:()=>t(clash ? 'save.applyAgain' : 'common.retry'),run:()=>retry(live,id)})
    }
  }))
  return lines.get(id)!
}
/** 저장하지 못한 변경을 지금 판 위에 차례로 다시 적용한다. 저마다 목표 상태라 두 번 적용해도 뒤집히지 않는다. */
export function retry(live:Live,id:ID) {
  const held = kept.get('personal:unsaved:'+id) as Unsaved|undefined
  keep('personal:unsaved:'+id,undefined)
  if (getState().notice?.id === 'trip') set({notice:null})
  held?.steps.forEach(s=>void editTrip(live,id,s.change,s.edit))
}
export const settledTrip = (id:ID) => lines.get(id)?.idle()
export async function editTrip(live:Live,id:ID,change:(t:Trip)=>Trip,edit:Edit):Promise<boolean> {
  let mine:Version|null|undefined
  const ok = await lineOf(live,id).push({change,edit},v=>{ mine = v })
  // 같은 줄의 앞 변경이 실패했다는 알림이 떠 있으면 성공 알림으로 덮지 않는다
  if (!ok || !edit.title || mine === undefined || getState().notice?.id === 'trip') return ok
  if (!mine) { say('undone',()=>t('save.elsewhere'),()=>t('save.leftAsIs',{name:read(edit.name)}),edit.gone); return ok }
  // 실행 취소는 내 쓰기의 응답 판에만 붙는다. 응답을 기다리는 사이 화면이 남의 판으로 넘어갔으면 내놓지 않는다.
  const after = mine, ours = () => sameVersion(follow(after),versionOf('trips',id))
  if (!ours()) { say('undone',()=>t('save.changedAfter'),()=>t('save.changedAfterMeta',{name:read(edit.name)})); return ok }
  say('trip'+Date.now(),edit.title,edit.meta,edit.undo && {label:()=>t('save.undo'),run:()=>{
    set({notice:null})
    if (!ours()) { say('undone',()=>t('save.notUndoneNow'),()=>t('save.notUndoneMeta')); return }
    void editTrip(live,id,edit.undo!,{name:()=>t('save.undo'),title:()=>t('save.undone'),back:true})
  }})
  return ok
}
/** 옮기거나 뺀 일정 하나만 이전 자리로. 그 뒤에 바뀐 다른 것은 건드리지 않는다. */
export const undoMove = (was:Trip,id:ID) => (t:Trip):Trip => ({...t,plan:putBack(t.plan,was.plan,id)})

// ── 여행·희망·목표 양식의 초안. 편집을 시작한 판의 본문과 버전을 함께 쥐고, 손댄 필드만 저장한다.
type Doc = Documents[Kind]
// 양식 하나에 열쇠 하나. 화면을 떠났다 오면 같은 초안을 잇고, 취소하거나 저장하면 끊는다. 취소한 양식의 늦은 응답은 다음 양식에 닿지 않는다.
const slots = new Map<string,ID>()
type Held<D,T> = {d:D,first:D,from?:T,base:Version|null,aside?:{d:D,first:D}}
export function useDraft<K extends Kind,D extends object>(kind:K,doc:Documents[K]|undefined,draftOf:(doc?:Documents[K])=>D,docOf:(d:D,from?:Documents[K])=>Documents[K],onSaved:(saved:Documents[K],made:boolean)=>void) {
  type T = Documents[K]
  const live = useLive()!, slot = `${kind}-draft:${doc?.id ?? 'new'}`, own = useMemo(()=>{ if (!slots.has(slot)) slots.set(slot,crypto.randomUUID()); return slots.get(slot)! },[]), name = slot+':'+own, key = 'personal:'+name
  const forget = () => { keep(key,undefined); if (slots.get(slot) === own) slots.delete(slot) }
  const [held] = useKept<Held<D,T>>(name,useMemo(()=>{ const d = draftOf(doc); return {d,first:d,from:doc,base:doc ? versionOf(kind,doc.id) : null} },[]))
  const [busy,setBusy] = useState(false), [clash,setClash] = useState<{error:Fail,current?:Stored<T>,mine:T}|null>(null), here = useRef(true)
  useEffect(()=>{ here.current = true; return () => { here.current = false } },[])
  const now = () => kept.get(key) as Held<D,T>|undefined ?? held
  const build = (h:Held<D,T>,onto?:T) => h.from ? touched(onto ?? h.from,docOf(h.first,h.from) as object,docOf(h.d,h.from) as object) as T : docOf(h.d)
  async function save(force?:Stored<T>) {
    if (busy) return
    setBusy(true); setClash(null)
    const h = now(), id = docOf(h.d,h.from).id
    if (kind === 'trips') await settledTrip(id)
    // 그사이 이 창이 확정한 쓰기가 있으면 그 본문 위에 손댄 필드만 얹는다. 밖에서 바뀐 판이면 옛 버전을 그대로 보내 409로 확인한다.
    const base = force ? {rev:force.rev,hash:force.hash} : follow(h.base)
    let onto = force?.data
    if (!force && !sameVersion(base,h.base) && sameVersion(base,versionOf(kind,id))) onto = (getState().data?.[kind] as Doc[]|undefined)?.find(x=>x.id === id) as T|undefined
    const body = build(h,onto)
    // 양식은 맞아도 밖에서 바뀐 날짜와 합치면 앞뒤가 뒤집힐 수 있다
    if (kind === 'trips' && upsideDown(body as Trip)) { if (here.current) { setBusy(false); setClash(clash) } warn('save',()=>t('save.notSaved'),()=>t('trip.badRange')); return }
    const result = await saveDoc(live,kind,body,!force && !sameVersion(base,h.base) && !onto ? h.base : base)
    if (here.current) setBusy(false)
    if (!result.ok) { if (here.current) setClash({error:result.error,current:result.current,mine:result.current ? build(h,result.current.data) : body}); return }
    const {data,rev,hash} = result.stored, late = kept.get(key) as Held<D,T>|undefined
    // 저장하는 동안 더 고쳤으면 닫지 않고 방금 저장한 판 위의 초안으로 이어 간다
    if (late && !sameData(late.d,h.d)) { keep(key,{...late,first:h.d,from:data,base:{rev,hash}}); say('draft',()=>t('save.saved'),()=>t('save.draftGoesOn')); return }
    forget()
    if (here.current) onSaved(data,!h.from)
  }
  /** 저장된 최신판을 양식에 올린다. 쓰던 내용은 따로 두고 다시 넣을 수 있다. */
  async function reopen() {
    const cur = clash?.current, h = now()
    if (!cur) return
    await load(true)
    const d = draftOf(cur.data)
    keep(key,{d,first:d,from:cur.data,base:{rev:cur.rev,hash:cur.hash},aside:{d:h.d,first:h.first}}); setClash(null)
  }
  const aside = held.aside && {restore:()=>{ const h = now(); keep(key,{...h,d:touched(h.d,h.aside!.first,h.aside!.d),aside:undefined}) },drop:()=>keep(key,{...now(),aside:undefined})}
  return {d:held.d,from:held.from,busy,clash,aside,save,reopen,put:(patch:Partial<D>)=>keep(key,{...now(),d:{...now().d,...patch}}),forget}
}
// ── 이 창을 새로 읽으면 잃는 것(renew.ts). 저장하지 못한 일정 변경과 저장하지 않은 양식(form), 결과를 아직 모르는 저장(save)
const wordsOf = (...forms:(object|undefined)[]) => forms.flatMap(d=>['title','spot','reason','note'].map(k=>(d as Record<string,unknown>|undefined)?.[k])).filter(v=>typeof v === 'string' && v.trim()).join('\n')
const changeOf = (from:Trip,to:Trip) => [to.title,...diffLines(describe('trips',from),describe('trips',to)).onlyB.map(l=>`${l.label} ${l.value}`)].join('\n')
const loss = (kind:Loss['kind'],text?:string):Loss => ({kind,...(text && {text})})
atRisk(()=>[
  ...[...lines.values()].flatMap(l=>{ const p = l.pending(); return p ? [loss('save',changeOf(p.from,p.to))] : [] }),
  ...sending.map(d=>loss('save',wordsOf(d))),
  ...[...kept].flatMap(([key,v])=>{
    const [,kind,id] = /^personal:(unsaved|item-draft|(?:trips|wishes|goals)-draft):([^:]+)/.exec(key) ?? []
    if (!kind) return []
    if (kind === 'item-draft') return [loss('form',wordsOf(v as object))]
    if (kind === 'unsaved') { const trip = getState().data?.trips.find(t=>t.id === id); return [loss('form',trip && changeOf(trip,(v as Unsaved).steps.reduce((t,s)=>s.change(t),trip)))] }
    const h = v as Held<object,Doc>
    return h.aside || !sameData(h.d,h.first) ? [loss('form',wordsOf(h.d,h.aside?.d))] : []
  })])
export type Draft<K extends Kind> = Omit<ReturnType<typeof useDraft<K,object>>,'d'|'put'|'from'>

/** 다녀왔어요: 방문 기록은 추가 시트가 만든다. 체크만으로 방문 처리하지 않는다. */
export const openAdd = (params:{tripId:ID,planItemId?:ID,placeId?:ID,entryId?:ID}) => open({screen:'add',params:params as Params})

// ── 담기: 희망과 탐색 후보를 일정으로. 표시 정보를 복사하므로 희망이 지워져도 여행은 남는다.
export type Pick = {title:string,region?:string,position?:Position,zone?:string,wishId?:ID,kind?:PlanItem['kind'],mode?:PlanItem['mode'],note?:string,date?:DateValue}
export function planPick(pick:Pick):(trip:Trip)=>Trip {
  const placeId = crypto.randomUUID(), known = pick.kind !== 'transport'
  const item:PlanItem = {id:crypto.randomUUID(),kind:pick.kind ?? 'place',title:pick.title,when:{date:pick.date ?? {precision:'unknown'}},checked:false,note:pick.note ?? '',
    ...(known && {placeId}),...(pick.mode && {mode:pick.mode}),...(pick.wishId && {wishId:pick.wishId})}
  const place = {id:placeId,name:pick.title,...(pick.region && {region:pick.region}),...(pick.position && {position:pick.position}),...(pick.zone && {zone:pick.zone})}
  return trip => trip.plan.some(p=>p.id === item.id) ? trip : {...trip,plan:[...trip.plan,item],places:known ? [...trip.places,place] : trip.places}
}
export const newTrip = (title:string,start:DateValue = {precision:'unknown'},end:DateValue = {precision:'unknown'}):Trip => ({id:crypto.randomUUID(),title,phase:'planning',start,end,tags:[],places:[],entries:[],plan:[]})
// 같은 담기를 겹쳐 눌러도 한 번만 하고, 실패한 뒤 다시 누르면 같은 여행 ID로 보낸다
// 만든 여행은 색인에 아직 보이지 않아도 같은 담기로 또 만들지 않는다. 보이던 것이 없어졌으면 지운 것이므로 새로 만든다.
const picking = new Map<string,Promise<ID|undefined>>(), made = new Map<string,{trip:Trip,saved?:boolean,seen?:boolean}>(), listed = (id:ID) => !!getState().data?.trips.some(t=>t.id === id)
const upsideDown = (t:{start:DateValue,end:DateValue}) => backward(valueOf(t.start),valueOf(t.end))
/** tripId가 없으면 새 여행을 만든다. 성공하면 여행 ID를 돌려준다. */
export function putInPlan(live:Live,pick:Pick,tripId?:ID,start?:DateValue,end?:DateValue):Promise<ID|undefined> {
  const key = JSON.stringify([pick,tripId,start,end]), show = (id:ID) => ({label:()=>t('pick.view'),run:()=>{ set({notice:null}); open({screen:'plan',params:{tab:'trips',tripId:id}}) }})
  const go = async() => {
    if (tripId) {
      const ok = await editTrip(live,tripId,planPick(pick),{name:()=>t('item.namePut',{title:pick.title})})
      if (ok) say('pick',()=>t('pick.done'),pick.title,show(tripId))
      return ok ? tripId : undefined
    }
    if (start && end && upsideDown({start,end})) { warn('pick',()=>t('pick.notMade'),()=>t('trip.badRange')); return }
    const was = made.get(key)
    if (was?.saved) {
      if (listed(was.trip.id) || !was.seen) {
        was.seen ||= listed(was.trip.id)
        say('pick',()=>t('pick.already'),was.trip.title,show(was.trip.id)); return was.trip.id
      }
      made.delete(key)
    }
    if (!made.has(key)) made.set(key,{trip:planPick(pick)(newTrip(t('pick.tripName',{title:pick.title}),start,end))})
    const {trip} = made.get(key)!, saved = await saveDoc(live,'trips',trip,null)
    if (saved.ok) { made.set(key,{trip,saved:true,seen:listed(trip.id)}); say('pick',()=>t('pick.made'),trip.title,show(trip.id)) }
    else warn('pick',()=>t('pick.notMade'),()=>textOf(saved.error))
    return saved.ok ? trip.id : undefined
  }
  if (!picking.has(key)) picking.set(key,go().finally(()=>picking.delete(key)))
  return picking.get(key)!
}
export async function putInWishes(live:Live,wish:Wish) {
  const saved = await saveDoc(live,'wishes',wish,null)
  if (saved.ok) say('wish',()=>t('wish.saved'),wish.title,{label:()=>t('wish.view'),run:()=>{ set({notice:null}); open({screen:'plan',params:{tab:'wishes',wishId:wish.id}}) }})
  else warn('wish',()=>t('wish.notSaved'),()=>textOf(saved.error))
  return saved.ok
}
