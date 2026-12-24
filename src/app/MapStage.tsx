import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AtlasMap, type AtlasMapHandle, type Camera, type MapEvent, type MapPin, type RouteProgress } from '../map/index.ts'
import { Magnifier, type LensItem } from '../ui/index.ts'
import { motion, tween } from '../ui/motion.ts'
import { atlas, atlasFeed } from './atlas.ts'
import { dateText, planPins, regionYears, transitPins, tripRoute, visitPins, type Moment } from './derive.ts'
import { useLanguage } from '../i18n/index.ts'
import { t as say } from './i18n/index.ts'
import { insetsFor, useLayout } from './layout.ts'
import { allMoments, isEmpty, momentOf, stats, timelineOf } from './model.ts'
import { clearSelection, getState, givePoint, offlineOf, open, openPlace, projectionOf, selectPin, selectRegion, set, sourceOf, themeOf, useApp } from './state.ts'
import { dropStage, useStage } from './stage.ts'
import { setPoint } from '../features/record/session.ts'
import type { Source } from './source.ts'
import { mapTokens, yearColors } from './theme.ts'

type Lens = {handle:string,x:number,y:number,title:string,items:LensItem[],more:number,list:boolean}
/** 핀을 눌렀을 때 카드가 보여 줄 기록: 사진 있는 것 가운데 가장 최근 */
function momentAt(rows:readonly Moment[],pinKey:string) {
  const here = rows.filter(m=>m.pinKey === pinKey)
  return here.findLast(m=>m.cover) ?? here.at(-1)
}

const none:never[] = [], nobody = {}

// 이동 중 프레임이 계속 늦으면 이 창에서는 이동하는 동안 굴절만 끈다. 멈춰 있을 때는 돌지 않는다.
function guardFrames() {
  const root = document.documentElement
  let id = 0, last = 0, n = 0, slow = 0
  const tick = (now:number) => {
    if (last) { n++; if (now-last > 30) slow++ }
    last = now
    if (n >= 40 && slow/n > .25) { root.classList.add('refract-adaptive'); return }
    id = requestAnimationFrame(tick)
  }
  const off = atlas.onMoving(yes=>{
    root.classList.toggle('map-moving',yes)
    cancelAnimationFrame(id)
    if (yes && !root.classList.contains('refract-adaptive')) { last = n = slow = 0; id = requestAnimationFrame(tick) }
  })
  return () => { off(); cancelAnimationFrame(id); root.classList.remove('map-moving') }
}

// 핀 그림이 빠졌으면(다른 PC의 표시본이 아직 없음) 원본에서 다시 만들게 하고 지도에 알린다. 한 번에 둘까지, 주소마다 한 번. 데모에는 없다.
const lost = new Map<string,boolean>(), queue:(()=>Promise<void>)[] = []
let mending = 0
function mend(source:Source,url:string) {
  const hash = /^\/api\/media\/([0-9a-f]{64})\//.exec(url)?.[1]
  if (!source.live || !hash || lost.has(url)) return
  lost.set(url,false)
  queue.push(async()=>{
    const got = await source.photo(hash,'thumb')
    if (got.ok) { got.data.release(); lost.set(url,true); atlas.mend(url) }
  })
  const next = () => { while (mending < 2 && queue.length) { mending++; void queue.shift()!().finally(()=>{ mending--; next() }) } }
  next()
}

/** 지도는 여기서 한 번만 올라가고 화면이 바뀌어도 유지된다. */
export function MapStage({camera}:{camera:Camera|null}) {
  const map = useRef<AtlasMapHandle>(null)
  const pointer = useRef<{x:number,y:number}|null>(null), asked = useRef(0)
  const [lens,setLens] = useState<Lens|null>(null)
  const view = useApp(s=>s.view), data = useApp(s=>s.data), theme = useApp(themeOf), stage = useStage(), usual = useApp(projectionOf), projection = stage?.projection ?? usual, alone = !!stage && stage.mode !== 'add'
  const source = useApp(sourceOf), moment = useApp(momentOf), time = useApp(timelineOf), picking = useApp(s=>s.picking)
  const offline = useApp(offlineOf), reduce = useApp(s=>s.settings?.data.reduceMotion ?? motion.reduced)
  const night = useApp(s=>s.night), empty = useApp(isEmpty), layout = useLayout()
  const language = useLanguage(), tokens = mapTokens[projection][theme]
  const {year,selection} = view, record = view.lens === 'record'

  const colors = useMemo(()=>yearColors(theme,time.first,time.last),[theme,time])
  const rows = allMoments(data)
  const spot = useApp(s=>s.spot), {transit} = view
  const own = useMemo(()=>record
    ? [...visitPins(year ? rows.filter(m=>m.year === year) : rows,{color:y=>y ? colors[y-time.first] : undefined,thumb:source.thumb}),...transit ? transitPins(data?.trips ?? [],year) : []]
    : planPins(data?.trips ?? [],data?.wishes ?? []),[rows,data,record,year,colors,time,source,transit])
  // 고르는 중이거나 찾아간 자리에 세우는 유령 핀. 무대의 진행률만 바뀔 때는 배열이 그대로여서 묶음을 다시 세지 않는다.
  const staged = stage?.pins, base = useMemo(()=>alone ? staged ?? [] : staged ? [...own,...staged] : own,[own,staged,alone])
  const pins = useMemo(()=>spot ? [...base,{key:'spot',entryIds:[],point:spot.point,kind:'plan' as const,label:spot.name || say('map.here')}] : base,[base,spot,language])
  const counted = stats(data,year)
  const visited = useMemo(()=>[...counted.regions],[counted])
  const visitedColors = useMemo(()=>Object.fromEntries([...regionYears(year ? rows.filter(m=>m.year === year) : rows)]
    .map(([region,y])=>[region,y ? colors[y-time.first] : tokens.visited])),[rows,year,colors,time,tokens])

  // 이동선은 언제나 한 여행만: 고른 핀의 여행, 없으면 눈금이 가리키는 기록의 여행
  const picked = selection.pinKey && pins.find(p=>p.key === selection.pinKey)
  // 여행·장소 화면에서는 그 여행의 선을 보인다
  const shownTrip = view.screen === 'trip' || view.screen === 'place' ? view.params.tripId : undefined
  const trip = useMemo(()=>{
    const trips = data?.trips ?? [], id = shownTrip || (picked && picked.tripId) || (record ? moment?.tripId : undefined)
    if (id) return trips.find(t=>t.id === id)
    return record ? undefined : trips.filter(t=>t.phase === 'planning').sort((a,b)=>JSON.stringify(a.start) < JSON.stringify(b.start) ? -1 : 1)[0]
  },[data,picked,record,moment?.tripId,shownTrip])
  const routeYear = rows.find(m=>m.tripId === trip?.id)?.year
  const route = useMemo(()=>trip ? tripRoute(trip,record ? 'actual' : 'planned',record && routeYear ? colors[routeYear-time.first] : undefined) : [],[trip,record,routeYear,colors,time])
  const key = trip && trip.id+view.lens
  const [draw,setDraw] = useState<{key?:string,at?:RouteProgress}>({})
  const count = route.length
  useEffect(()=>{
    if (!key || !count) return
    const run = tween()
    run.run(Math.min(900,420+count*90),t=>{
      const p = t*(2-t)*count
      setDraw({key,at:t < 1 ? {index:Math.floor(p),fraction:p%1} : undefined})
    })
    return run.stop
  },[key,count])
  const routeProgress = draw.key === key ? draw.at : {index:0,fraction:0}

  const selected = useMemo(()=>selection.region ? {region:selection.region}
    : {pinKey:selection.pinKey ?? (record ? moment?.pinKey : undefined)},[selection,record,moment?.pinKey])
  const minimal = stage?.chrome === 'minimal'
  const card = !minimal && record && !!moment && !empty && !(layout.narrow && view.screen !== 'atlas')
  const usualInsets = insetsFor(layout,card,view.screen !== 'atlas'), insets = minimal ? {...usualInsets,bottom:Math.min(usualInsets.bottom,48)} : usualInsets
  useEffect(dropStage,[view.screen,view.mode])

  useEffect(guardFrames,[])
  // 원본이 나중에 도착할 수 있다. 자료를 다시 읽을 때 아직 빠진 핀 그림도 다시 본다.
  const turn = useApp(s=>s.turn)
  useEffect(()=>{ const again = [...lost].filter(([,mended])=>!mended); lost.clear(); again.forEach(([url])=>mend(source,url)) },[turn,source])
  useEffect(()=>()=>{ atlasFeed.attach(null) },[])
  useEffect(()=>{ if (!selected.pinKey) atlasFeed.dropAnchor() },[selected.pinKey])

  const describe = (list:MapPin[]):LensItem[] => list.map(pin=>{ const m = momentAt(rows,pin.key); return {key:pin.key,label:pin.label,meta:m && dateText(m.entry.when.date),color:pin.color} })
  async function openLens(e:Extract<MapEvent,{type:'cluster'}>) {
    const turn = ++asked.current, members = await atlas.members(e.handle,0,e.count > 8 ? 60 : 8)
    // 그 사이 다른 묶음을 눌렀으면 늦은 답은 버린다
    if (turn !== asked.current || !members.length) return
    const at = pointer.current ?? atlas.anchor ?? {x:innerWidth/2,y:innerHeight/2}
    setLens({handle:e.handle,x:at.x,y:at.y,items:describe(members),more:e.count-members.length,list:!!e.coincident || e.count > 8,
      title:e.coincident ? say('map.sameSpot',{name:members[0].label,n:e.count}) : say('map.nearby',{n:e.count})})
  }
  async function moreLens() {
    if (!lens) return
    const next = await atlas.members(lens.handle,lens.items.length,60)
    setLens(now=>now?.handle === lens.handle && now.items.length === lens.items.length ? {...now,items:[...now.items,...describe(next)],more:next.length ? now.more-next.length : 0} : now)
  }
  // 방문과 일정이 겹친 핀은 하나에서 양쪽을 연다
  const both = (tripId:string,placeId:string) => { const t = data?.trips.find(x=>x.id === tripId); return !!t && t.plan.some(p=>p.placeId === placeId) && t.entries.some(x=>x.placeId === placeId) }
  function onEvent(e:MapEvent) {
    atlasFeed.event(e)
    if (e.type === 'ready') {
      atlasFeed.attach(map.current)
      if (camera) atlas.move(camera,0)
    } else if (e.type === 'thumbnailError') mend(source,e.url)
    else if (stage?.onEvent?.(e)) return
    else if (e.type === 'pin') {
      const pin = pins.find(p=>p.key === e.pinKey), id = momentAt(rows,e.pinKey)?.id
      if (e.pinKey === 'spot') return
      // 여러 날이 겹친 핀은 날짜 목록을 연다. 편집 중에는 고르기만 한다.
      if (pin?.tripId && pin.placeId && (pin.entryIds.length > 1 || pin.kind === 'transit' || both(pin.tripId,pin.placeId)) && view.screen !== 'add') openPlace(pin.tripId,pin.placeId,id)
      else selectPin(e.pinKey,id)
    }
    else if (e.type === 'region') { if (view.screen !== 'add') selectRegion(e.region,e.part) }
    else if (e.type === 'point') {
      if (!getState().picking) { clearSelection(); return }
      if (givePoint({point:e.point,region:e.region})) return
      if (view.screen !== 'add') open({screen:'add',params:{from:'map',point:e.point,region:e.region}})
      else { set({picking:false}); void setPoint(e.point,{region:e.region,source:'pin'}) }
    } else if (e.type === 'cluster') {
      if (e.intent === 'list') void openLens(e)
      else atlas.expand(e.handle)
    } else if (e.type === 'status') set({detail:{state:e.state,message:e.message}})
  }
  const closeLens = useCallback(()=>{ asked.current++; setLens(null) },[])
  return <>
    <div className="map" data-picking={picking || undefined} onWheelCapture={atlasFeed.wheel} onPointerDownCapture={e=>{ pointer.current = {x:e.clientX,y:e.clientY} }}>
      <AtlasMap ref={map} pins={pins} visited={visited} visitedColors={visitedColors} route={stage?.route ?? (alone ? none : route)} routeProgress={stage?.route ? stage.routeProgress : routeProgress}
        selected={stage?.selected ?? (alone ? nobody : selected)} comparePinKey={stage?.comparePinKey} projection={projection} tokens={tokens} insets={insets} offline={offline} reduceMotion={reduce} dayNight={night} language={language}
        pickPoint={picking} breathePinKey={!alone && record && !selection.pinKey ? moment?.pinKey : undefined}
        onClusterInvalidated={closeLens} onEvent={onEvent}/>
    </div>
    {lens && <Magnifier {...lens} onMore={()=>void moreLens()} onClose={closeLens} onPick={pinKey=>{
      setLens(null)
      const pin = pins.find(p=>p.key === pinKey)
      selectPin(pinKey,momentAt(rows,pinKey)?.id)
      if (pin && !lens.list) atlas.place(pin.point,9)
    }}/>}
  </>
}
