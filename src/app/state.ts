// 앱 상태의 한 곳. 화면은 useApp(선택 함수)으로 읽고 아래 동작 함수로 바꾼다.
import { useSyncExternalStore } from 'react'
import type { Runtime } from '../../shared/api.ts'
import type { ErrorCode, Hash, ID, Kind, MessageRef, Point, Result, Settings, Stored, Version } from '../../shared/index.ts'
import type { Projection, Selection } from '../map/index.ts'
import { api } from '../api/index.ts'
import { messageOf, showPlatform, type Wording } from '../i18n/index.ts'
import { t } from './i18n/index.ts'
import { setReduced } from '../ui/motion.ts'
import { atlas } from './atlas.ts'
import { demoArchive } from './demo.ts'
import { calendarDay, dayMoment, localDay, moments, type Moment } from './derive.ts'
import { gate, settled, sources, type Archive, type Mode } from './source.ts'
import type { Theme } from './theme.ts'
import type { ScreenId } from './screens.tsx'

declare const __TRAVEL_BUILD_ID__:string

/** 화면 사이에 넘기는 값. 주소가 아니라 history.state에 저장되므로 복제 가능한 값만 둔다. */
export type Params = {tripId?:ID,entryId?:ID,planItemId?:ID,placeId?:ID,wishId?:ID,date?:string,point?:Point,region?:string,name?:string,from?:'photos'|'map',tab?:string,
  /** compare: 두 기록(Moment.id) */
  a?:string,b?:string
  /** replay: 한 해의 여행들 */
  year?:number}
/** 뒤로 가기가 되돌리는 모든 것 */
export type View = {
  mode:Mode, screen:ScreenId, params:Params, lens:'record'|'plan', selection:Selection
  /** 카드가 보여 주는 기록(Moment.id, '여행ID/기록ID'). 없으면 오늘의 한 장 */
  momentId?:string
  year?:number
  /** 경유지도 지도에 표시 */
  transit?:boolean
  /** 전체 화면 사진. ids 순서로 넘긴다 */
  viewer?:{ids:string[],id:string,hash:Hash}
}
/** 아직 기록이 아닌 자리. 찾은 곳이나 지도에서 고른 곳에 유령 핀을 세운다. */
export type Spot = {point:Point,name?:string,region?:string}
/** 문구는 그릴 때 푼다. 알림이 떠 있는 동안 언어를 바꿔도 함께 바뀌도록 ()=>t(…)로 넣는다. */
export type Notice = {id:string,title:Wording,meta?:Wording,tone?:'warn',action?:{label:Wording,run:()=>void}}
export type AppError = {code:ErrorCode,message:string,detail?:MessageRef,own?:()=>string}
export type State = {
  view:View, data:Archive|null, loading:boolean, error:AppError|null
  settings:Stored<Settings>|null
  /** 서버가 알려 준 운영체제·실행 형태·버전. 읽지 못했으면 null이고 일반 문구를 쓴다. */
  runtime:Runtime|null
  /** 데모 동안만 쓰는 값. 저장하지 않고 나갈 때 버린다. */
  demo:{theme?:Theme,projection?:Projection,locale?:Settings['locale'],glassTransparency?:number}
  /** 자료 폴더가 바뀌었다. 이 창은 다시 열어야 읽고 쓸 수 있다. */
  moved:boolean
  /** 폴더와 상관없이 창을 다시 열려다 잃을 것이 있어 멈췄다(renew.ts) */
  risky:boolean
  online:boolean, outdated:boolean, notice:Notice|null, picking:boolean, command:boolean
  /** 시간 눈금을 끄는 동안의 기록. 놓으면 view로 확정된다. */
  preview?:string
  detail:{state:string,message?:string}|null
  spot:Spot|null
  /** 지도에 지금의 낮밤 경계를 그린다. 이 창에서만 켜진다. */
  night:boolean
  /** 오늘(현지 날짜). 자정과 창 복귀 때 바뀐다. */
  day:string
  /** 자료를 다시 읽은 횟수. 늦게 도착한 사진이 이것을 보고 다시 읽는다. */
  turn:number
  /** 추가 시트가 가져갈 때까지 들고 있는, 창에 놓은 사진 */
  files:File[]|null
  /** 초안에도 남기지 못한 글. 프로그램을 다시 열라고 할 때 복사를 권한다. */
  unsafe?:string
  /** 초안에 닿았는지 아직 모르는 글. 빈 글이면 글 아닌 것만 그렇다. */
  unsure?:string
  /** 이 창에서 닫아 둔 확인 필요 안내 */
  hushed:boolean
}
const home:View = {mode:'personal',screen:'atlas',params:{},lens:'record',selection:{}}
let state:State = {
  view:home,data:null,loading:true,error:null,settings:null,runtime:null,demo:{},online:navigator.onLine,outdated:false,moved:false,risky:false,
  notice:null,picking:false,command:false,detail:null,day:localDay(),turn:0,night:false,spot:null,files:null,hushed:false
}
const listeners = new Set<()=>void>()
export const getState = () => state
export function set(patch:Partial<State>) {
  state = {...state,...patch}
  listeners.forEach(fn=>fn())
}
export const subscribe = (fn:()=>void) => { listeners.add(fn); return () => { listeners.delete(fn) } }
/** pick은 상태에 이미 있는 값이나 원시값을 돌려줘야 한다(새 객체를 만들면 계속 다시 그린다). */
export const useApp = <T,>(pick:(s:State)=>T) => useSyncExternalStore(subscribe,()=>pick(state))

export const themeOf = (s:State):Theme => (s.view.mode === 'demo' ? s.demo.theme : undefined) ?? s.settings?.data.theme ?? 'dark'
export const projectionOf = (s:State):Projection => (s.view.mode === 'demo' ? s.demo.projection : undefined) ?? s.settings?.data.projection ?? 'mercator'
/** 오프라인으로 다룰지. 설정을 아직 모르면 밖으로 묻지 않는다. */
export const offlineOf = (s:State) => !s.online || !s.settings || s.settings.data.offline
/** 저장할 때 보낼 base */
export function versionOf(kind:Kind,id:ID):Version|null { const v = state.data?.versions; return v?.get(id) ?? v?.get(kind+'/'+id) ?? null }
export const sourceOf = (s:State) => sources[s.view.mode]
/** 쓰기·외부 조회 창구. 데모에서는 null. */
export const useLive = () => useApp(s=>sourceOf(s).live)

/** 앱 전체의 알림. 고른 장소 요약은 홈이 띄우고, 알림이 있으면 알림이 먼저다. */
export function useNotice() {
  return useApp(s=>s.moved || s.risky ? 'moved' : s.outdated ? 'outdated' : s.notice ? 'notice' : s.error && s.data ? 'stale' : s.picking ? 'picking' : s.loading && !s.data && !s.error ? 'loading'
    : s.data?.issues.length && !s.hushed && s.view.screen !== 'settings' ? 'issues' : null)
}

// ── 이동과 뒤로 가기: 기록 항목마다 화면·카메라·필터·선택·패널 스크롤을 넣는다
type Entry = {n:number,demoAt:number,view:View,camera:typeof atlas.camera,world:boolean,scroll:Record<string,number>}
let index = 0, demoAt = 0
const scrolls = () => Object.fromEntries([...document.querySelectorAll<HTMLElement>('[data-scroll]')].map(n=>[n.dataset.scroll!,n.scrollTop]))
const entry = (view:View):Entry => ({n:index,demoAt,view,camera:atlas.camera,world:atlas.isWorld,scroll:scrolls()})
/** 지금 항목의 표식. 오래 걸리는 조작이 끝났을 때 아직 같은 자리인지 본다. */
export const placeNow = () => index+state.view.screen
/** 카드와 지도의 강조가 이 기록을 가리키게 하는 값. 고른 핀이 없었으면 강조는 카드의 기록을 따르므로 새로 고르지 않는다. */
export function pointAt(m:Moment):Partial<View> {
  const {selection,year} = state.view, transit = m.entry.kind === 'transit'
  return {lens:'record',selection:m.pinKey ? transit || selection.pinKey ? {pinKey:m.pinKey} : {} : selection.region ? selection : {},
    ...(!transit && {momentId:m.id}),...(year && m.year && {year:m.year})}
}
/** 새 화면이나 선택을 연다. 뒤로 가면 지금 모습으로 돌아온다. 기록 하나를 여는 것이면(entryId) 지도도 그 자리를 따라간다. */
export function open(patch:Partial<View>) {
  history.replaceState(entry(state.view),'')
  const {tripId,entryId} = patch.params ?? {}, shown = entryId ? moments(state.data?.trips ?? [],true).find(m=>m.entry.id === entryId && m.tripId === tripId) : undefined
  const view = {...state.view,...shown && pointAt(shown),...patch}
  index++
  history.pushState(entry(view),'')
  set({view,preview:undefined,picking:false,command:false,...(view.screen !== 'add' && {spot:null})})
  if (shown?.point) atlas.reveal(shown.point)
}
/** 현재 항목을 바꾼다(필터, 핀에서 다른 핀으로). 뒤로 가기가 늘지 않는다. */
export function amend(patch:Partial<View>) {
  const view = {...state.view,...patch}
  history.replaceState(entry(view),'')
  set({view,preview:undefined})
}
/** 달력의 날짜를 고른다. 그날의 기록으로 카드와 강조 핀을 옮기고 따라간다. 기록이 없는 날이면 보던 것을 그대로 둔다. */
export function showDay(date:string,go:typeof open|typeof amend = amend) {
  const m = dayMoment(moments(state.data?.trips ?? [],true),date)
  go({screen:'dates',params:{date},...m && pointAt(m)})
  if (m?.point) atlas.reveal(m.point)
}
export function back() {
  if (index > 0) history.back()
  else { amend({screen:'atlas',params:{},selection:{},momentId:undefined}); atlas.restore(true,null) }
}
addEventListener('popstate',e=>{
  const saved = e.state as Entry|null
  if (!saved?.view) return
  index = saved.n
  demoAt = saved.demoAt
  const {view,camera,world,scroll} = saved, changed = view.mode !== state.view.mode
  const frame = () => atlas.restore(world,camera)
  // 개인·데모가 바뀌면 자료가 온 뒤에야 카드 자리가 정해진다
  if (changed) void switchMode(view).then(()=>{ if (index === saved.n) frame() })
  else { set({view,preview:undefined,picking:false,command:false,spot:null}); frame() }
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
    for (const node of document.querySelectorAll<HTMLElement>('[data-scroll]')) node.scrollTop = scroll[node.dataset.scroll!] ?? 0
  }))
})

// ── 지도에서 자리 고르기
let receiver:((at:{point:Point,region?:string})=>void)|undefined
/** 지도에서 한 곳을 고르게 한다. 받는 쪽이 없으면 기록 추가로 간다. 취소하거나 화면을 떠나면 부르지 않는다. */
export function pickPoint(to?:typeof receiver) { receiver = to; set({picking:true}) }
/** 고른 자리를 받는 쪽에 넘긴다. 받는 쪽이 없으면 false */
export function givePoint(at:{point:Point,region?:string}) {
  const to = receiver
  receiver = undefined
  if (!to) return false
  set({picking:false}); to(at)
  return true
}

// ── 핀·나라 선택과 필터
/** 핀이나 나라를 새로 고르면 앞서 찾아간 자리는 물러난다. 마지막에 고른 것이 이긴다. */
const forget = () => { if (state.spot && state.view.screen !== 'add') set({spot:null}) }
export function selectPin(pinKey:string,momentId?:ID) {
  forget()
  const patch:Partial<View> = {selection:{pinKey},momentId:momentId ?? state.view.momentId}
  // 핀 하나의 날짜 목록이나 나라 화면은 다른 핀을 고르면 물러난다. 다른 화면은 그대로 둔다.
  if (state.view.screen === 'place' || state.view.screen === 'country') Object.assign(patch,{screen:'atlas',params:{}})
  if (state.view.selection.pinKey || (state.view.selection.region && state.view.screen !== 'country')) amend(patch)
  else open(patch)
}
/** 한 장소의 날짜 목록. 여러 날이 겹친 핀을 누르면 열린다. */
export function openPlace(tripId:ID,placeId:ID,momentId?:ID) {
  forget()
  const patch:Partial<View> = {screen:'place',params:{tripId,placeId},selection:{pinKey:tripId+':'+placeId},...(momentId && {momentId})}
  if (state.view.screen === 'place') amend(patch)
  else open(patch)
}
export function selectRegion(region:string,part?:string) {
  forget()
  const patch:Partial<View> = {screen:'country',params:{region},selection:{region},momentId:undefined}
  if (state.view.screen === 'country') amend(patch)
  else open(patch)
  atlas.country(region,part)
}
export const clearSelection = () => {
  const {selection,screen} = state.view
  if (screen === 'place' || screen === 'country') { amend({screen:'atlas',params:{},selection:{}}); return }
  if (selection.pinKey || selection.region) amend({selection:{}})
}

/** 가운데 추가 버튼은 고른 여행·날짜·위치를 이어받는다. 화면은 params에서 읽는다. */
export function goScreen(id:ScreenId) {
  const {view} = state
  if (id === view.screen) return
  if (id === 'atlas') { open({screen:'atlas',params:{}}); return }
  const [tripId,placeId] = view.selection.pinKey?.startsWith('wish:') ? [] : view.selection.pinKey?.split(':') ?? []
  if (id !== 'add') { open({screen:id,params:{}}); return }
  // 보고 있던 여행·장소·날짜를 이어받는다. 이미 기록이 있는 핀이면 같은 곳의 다른 날을 적는 것이다.
  const {params} = view
  // 달력에서는 달력의 날짜를 따른다. 앞서 고른 다른 여행의 핀과 섞지 않는다.
  if (view.screen === 'dates') { const {month,day,tripId} = calendarDay(moments(state.data?.trips ?? [],true),params,localDay()); open({screen:id,params:{date:day ?? month,tripId}}); return }
  // 방금 찾아간 자리가 있으면 그곳에 적는다. 앞서 고른 핀의 여행·장소를 섞지 않는다.
  if (state.spot) { open({screen:id,params:{...state.spot}}); return }
  open({screen:id,params:{tripId:tripId ?? params.tripId,placeId:placeId ?? (tripId ? undefined : params.placeId),region:view.selection.region}})
}

// ── 자료
let request = 0
export async function load(quiet = false) {
  const id = ++request, mode = state.view.mode
  if (!quiet) set({loading:true,error:null})
  const result = await sources[mode].load()
  if (id !== request) return
  if (!result.ok) {
    // 이미 보고 있던 자료는 지우지 않는다
    set({loading:false,error:result.error,outdated:state.outdated || result.error.code === 'BUILD_MISMATCH',moved:state.moved || result.error.code === 'LOCATION_CHANGED'})
    return
  }
  const same = state.data && mode === 'personal' && fingerprint(state.data) === fingerprint(result.data)
  // 데모를 읽는 사이 언어가 바뀌었을 수 있다. 넣는 순간의 언어로 고른다.
  set({loading:false,error:null,data:same ? state.data : mode === 'demo' ? demoArchive()! : result.data,turn:state.turn+1})
}
const fingerprint = (a:Archive) => [...a.versions].map(([id,v])=>id+v.hash).join()+JSON.stringify(a.issues)
// 데모에 있는 동안 직전의 개인 자료를 들고 있다가, 돌아올 때 목록을 못 읽어도 그대로 보인다
let kept:Archive|null = null
async function switchMode(view:View) {
  if (state.view.mode === 'personal') kept = state.data
  const data = view.mode === 'personal' ? kept : null
  gate.open = view.mode === 'personal'
  set({view,data,demo:{},preview:undefined,picking:false,command:false,notice:null,spot:null,files:null,error:null,loading:!data})
  await load(!!data)
}
/** 데모는 새 기록 항목으로 들어가고, 나가면 들어오기 직전 항목(개인 화면의 카메라·필터·선택)으로 돌아간다. */
let entering = false
export async function enterDemo() {
  if (state.view.mode === 'demo' || entering) return
  // 개인 화면에서 누른 저장은 끝내고 들어간다. 쓰던 글도 초안으로 남긴다.
  entering = true
  dispatchEvent(new Event('travel:leave'))
  await saving
  await settled()
  entering = false
  history.replaceState(entry(state.view),'')
  demoAt = ++index
  const view:View = {...home,mode:'demo'}
  history.pushState(entry(view),'')
  await switchMode(view)
  if (getState().view === view) atlas.world()
}
export const exitDemo = () => { if (state.view.mode === 'demo') history.go(demoAt-1-index) }

// ── 설정. 데모에서는 테마·투영·언어·유리 투명도만, 이 창에서만 바뀐다.
// 화면에는 저장된 값(solid) 위에 아직 보내는 중인 변경만 얹어 보인다. 실패한 변경은 걷어 내므로 확정값처럼 남지 않는다.
let saving:Promise<unknown> = Promise.resolve(), solid:Stored<Settings>|null = null
const sending:Partial<Settings>[] = []
const showSettings = () => { if (solid) set({settings:{...solid,data:Object.assign({},solid.data,...sending)}}) }
/** 디스크에 있다고 확인된 설정. 보내는 중인 변경은 들어 있지 않다. */
export const savedSettings = () => solid?.data
/** 저장됐으면(데모에서는 이 창에 적용했으면) true. 바꾼 필드만 저장한다. 다른 창이 먼저 바꿨으면 그 값 위에 내가 바꾼 필드만 얹는다(필드끼리 독립). */
export function saveSettings(patch:Partial<Settings>):Promise<boolean> {
  if (state.view.mode === 'demo') {
    const {theme,projection,locale,glassTransparency} = {...state.demo,...patch}
    set({demo:{theme,projection,locale,glassTransparency}})
    return Promise.resolve(true)
  }
  if (!solid) return Promise.resolve(false)
  sending.push(patch)
  showSettings()
  const done = saving.then(async()=>{
    const to = sources.personal.live!.api.settings
    let result = await to.save({base:{rev:solid!.rev,hash:solid!.hash},data:{...solid!.data,...patch}})
    for (let n=0; n<3 && !result.ok && result.error.code === 'REV_CONFLICT'; n++) {
      const fresh = await to.get()
      if (!fresh.ok) { result = fresh; break }
      solid = fresh.data
      result = await to.save({base:{rev:solid.rev,hash:solid.hash},data:{...solid.data,...patch}})
    }
    sending.splice(sending.indexOf(patch),1)
    if (result.ok) solid = result.data
    showSettings()
    if (result.ok) { if (state.notice?.id === 'settings') set({notice:null}); return true }
    const {error} = result
    if (error.code === 'BUILD_MISMATCH') set({outdated:true})
    else if (error.code === 'LOCATION_CHANGED') set({moved:true})
    else if (error.code !== 'ABORTED') set({notice:{id:'settings',tone:'warn',title:()=>t('settings.saveFailed'),meta:()=>messageOf(error),
      action:{label:()=>t('settings.saveAgain'),run:()=>{ set({notice:null}); void saveSettings(patch) }}}})
    return false
  })
  saving = done
  return done
}
export async function loadSettings() {
  const result:Result<Stored<Settings>> = await api.settings.get()
  if (result.ok) { if (!sending.length && result.data.hash !== solid?.hash) { solid = result.data; showSettings() } }
  else if (!solid) set({notice:{id:'settings',tone:'warn',title:()=>t('settings.readFailed'),meta:()=>messageOf(result.error),action:{label:()=>t('settings.readAgain'),run:()=>{ set({notice:null}); void loadSettings() }}}})
}

// ── 시작. 창 신호(heartbeat·close)는 배포 HTML에 들어가는 src/api/lifetime.ts가 보낸다
let checked = 0, first:Promise<void> = Promise.resolve()
/** start()가 시작한 설정 읽기. 실패해도 끝난다. */
export const settingsRead = () => first
/** 날짜가 바뀌었으면 알리고 다음 자정에 다시 본다 */
let midnight = 0
function today() {
  const day = localDay(), now = new Date()
  if (day !== state.day) set({day})
  clearTimeout(midnight)
  midnight = window.setTimeout(today,new Date(now.getFullYear(),now.getMonth(),now.getDate()+1).getTime()-now.getTime()+500)
}
/** 서버가 도는 동안 바뀌지 않으므로 한 번만 읽는다. 읽지 못했으면 다음 확인 때 다시 읽는다. */
let asking:Promise<void>|undefined
export const readRuntime = () => asking ??= api.runtime().then(got=>{
  if (!got.ok || !got.data?.platform) { asking = undefined; return }
  showPlatform(got.data.platform)
  set({runtime:got.data})
})
export async function check() {
  checked = Date.now()
  void readRuntime()
  today()
  if (state.view.mode === 'personal') first = loadSettings()
  const ping = await api.ping()
  // buildId는 실행 중인 서버의 값이다. 파일만 바뀐 경우는 ready가 알려 준다.
  if (ping.ok) set({outdated:ping.data.buildId !== __TRAVEL_BUILD_ID__ || !ping.data.ready})
  if (state.view.mode === 'personal') await load(true)
}
export function start() {
  const saved = history.state as Entry|null
  // 새로고침은 개인 화면의 같은 자리에서 다시 시작한다. 데모는 이어 열지 않는다.
  index = saved?.n ?? 0
  if (saved?.view && saved.view.mode === 'personal') state = {...state,view:saved.view}
  history.replaceState({...entry(state.view),camera:saved?.camera ?? null,world:saved?.world ?? true},'')
  history.scrollRestoration = 'manual'
  setReduced(matchMedia('(prefers-reduced-motion: reduce)').matches)
  const root = document.documentElement
  let last = ''
  const paint = () => {
    const theme = themeOf(state)
    if (theme !== last) root.dataset.theme = last = theme
    if (state.settings) {
      const reduce = state.settings.data.reduceMotion
      if (root.dataset.motion !== (reduce ? 'reduce' : 'full')) setReduced(reduce)
    }
  }
  listeners.add(paint)
  paint()
  void check()
  // 판이 어긋났다는 소식은 창 신호(lifetime.ts)와 모든 저장·조회 응답(source.ts)에서 온다. 안내는 셸의 하나뿐이다.
  addEventListener('travel:build-mismatch',e=>{ e.preventDefault(); document.getElementById('travel-build-warning')?.remove(); if (!state.outdated) set({outdated:true}) })
  addEventListener('travel:location-changed',()=>{ if (!state.moved) set({moved:true}) })
  const early = document.getElementById('travel-build-warning')
  if (early) { early.remove(); set({outdated:true}) }
  addEventListener('online',()=>set({online:true}))
  addEventListener('offline',()=>set({online:false}))
  addEventListener('focus',()=>{ if (Date.now()-checked > 10000) void check() })
  return saved?.world ? null : saved?.camera ?? null
}
