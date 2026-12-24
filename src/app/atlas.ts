// 지도 명령과 움직임 상태. 매 프레임 바뀌는 값(anchor)은 React 상태에 넣지 않고 구독자에게 바로 보낸다.
import type { AtlasMapHandle, Camera, MapEvent } from '../map/index.ts'
import type { Point } from '../../shared/index.ts'

type Anchor = Extract<MapEvent,{type:'anchor'}>
let handle:AtlasMapHandle|null = null, camera:Camera|null = null, anchor:Anchor|null = null, isMoving = false, world = true, asked = false, following = false, hand = 0
/** 아직 판정하지 않은 따라갈 자리. 잇달아 부르면 마지막 것만 남는다. */
let next:Point|null = null
const anchors = new Set<(a:Anchor|null)=>void>(), movers = new Set<(moving:boolean)=>void>()

function moving(yes:boolean) {
  if (isMoving === yes) return
  isMoving = yes
  movers.forEach(fn=>fn(yes))
}
// 같은 동작에서 여백(insets)이 바뀌면 지도가 setPadding으로 진행 중인 이동을 끊는다. 화면이 반영된 다음 프레임에 명령한다.
const run = (fn:(map:AtlasMapHandle)=>void,whole = false,own = true) => {
  if (own) hand++
  if (!handle) return
  world = whole; asked = true; following = false; next = null
  requestAnimationFrame(()=>{ if (handle) fn(handle) })
}

function follow() {
  // 명령으로 날아가는 중이면(뒤로 가기, 장소로 가기) 도착한 뒤에 판정한다. cameraIdle이 다시 부른다.
  if (!handle || !next || (isMoving && !following)) return
  const point = next, before = following
  next = null
  // 동작 줄이기에서는 시작과 끝이 reveal 안에서 모두 온다. 그래서 먼저 표시하고, 움직이지 않았으면 되돌린다.
  following = true
  if (handle.reveal(point)) world = false
  else following = before && isMoving
}

export const atlas = {
  get camera() { return camera }, get anchor() { return anchor }, get moving() { return isMoving }, get ready() { return !!handle },
  /** 지금의 움직임이 따라가기인가. 이때 기록 카드는 비켜서지 않는다. */
  get following() { return following },
  /** 움직이는 중이거나 곧 따라갈 자리가 있다. 도착한 뒤에 할 연출이 기다린다. */
  get busy() { return isMoving || !!next },
  /** 지도를 손으로 움직이거나 어디로 보낼 때마다 늘어난다. 오래 걸리는 일이 끝났을 때 그사이 사용자가 지도를 옮겼는지 본다. */
  get hand() { return hand },
  /** 세계 전체를 맞춘 상태. 되돌릴 때 카메라 숫자 대신 지금 창에 다시 맞춘다. */
  get isWorld() { return world },
  world:()=>run(m=>m.world(),true),
  /** 뒤로 가기가 지도를 떠날 때 모습으로 되돌린다. 사용자가 지도를 옮긴 것으로 세지 않는다. */
  restore(whole:boolean,to:Camera|null) { if (whole) run(m=>m.world(),true,false); else if (to) run(m=>m.move(to,480),false,false) },
  move:(to:Camera,ms = 700)=>run(m=>m.move(to,ms)),
  fit:(points:Point[])=>run(m=>m.fit(points)),
  country:(region:string,part?:string)=>run(m=>m.focusCountry(region,part)),
  /** 한 장소로 날아간다. 이미 더 가까우면 배율을, 언제나 방위와 기울기를 유지한다. */
  place:(center:Point,zoom = 14.3)=>run(m=>m.focus(center,zoom)),
  /** 다음 기록·날짜로 옮길 때 그 자리를 따라간다. 이미 보이면 지도도, '세계 전체'도 그대로다.
   *  부르는 자리마다 한 번만. 여백(패널·시트)이 반영된 다음 프레임에 지도가 판정한다. */
  reveal(point:Point) { hand++; if (handle) { next = point; requestAnimationFrame(follow) } },
  expand:(id:string)=>run(m=>m.expand(id)),
  mend:(url:string)=>handle?.retryThumbnail(url),
  members:(id:string,offset:number,limit:number)=>handle?.members(id,offset,limit) ?? Promise.resolve([]),
  openCluster:(key:string)=>handle?.openCluster(key),
  ripple:(key:string)=>handle?.ripple(key),
  celebrate:(region:string)=>handle?.celebrateRegion(region),
  retryDetail:()=>handle?.retryDetail(),
  stop() { next = null; handle?.stop() },
  onAnchor(fn:(a:Anchor|null)=>void) { anchors.add(fn); fn(anchor); return () => { anchors.delete(fn) } },
  onMoving(fn:(moving:boolean)=>void) { movers.add(fn); return () => { movers.delete(fn) } }
}
/** MapStage만 부른다 */
export const atlasFeed = {
  attach(next:AtlasMapHandle|null) { handle = next },
  event(e:MapEvent) {
    // 창 크기나 패널 때문에 여백만 맞추는 이동에는 카드가 비켜서지 않는다
    if (e.type === 'cameraStart') {
      // 따라가는 도중 손으로 끌면 그때부터는 사용자의 이동이다. 카드에도 다시 알린다.
      if (e.userInitiated) { hand++; world = false; next = null; if (following) { following = false; isMoving = false } }
      if (e.userInitiated || asked || following) moving(true)
    }
    else if (e.type === 'ready' || e.type === 'cameraIdle') { camera = e.camera; asked = following = false; moving(false); if (next) requestAnimationFrame(follow) }
    else if (e.type === 'anchor') { anchor = e; anchors.forEach(fn=>fn(e)) }
  },
  /** 휠 확대는 지도가 사용자의 이동으로 알려 주지 않는다. 여기서 직접 표시해야 되돌아올 자리가 '세계 전체'로 남지 않는다. */
  wheel() { hand++; world = false; asked = true; next = null },
  dropAnchor() { anchor = null; anchors.forEach(fn=>fn(null)) }
}
