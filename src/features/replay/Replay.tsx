import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw, X } from 'lucide-react'
import { summarize } from '../../../shared/index.ts'
import { atlas } from '../../app/atlas.ts'
import { dateText, firstSentence, rangeText, transitPins, visitPins } from '../../app/derive.ts'
import { useLayout } from '../../app/layout.ts'
import { stats } from '../../app/model.ts'
import { setStage, type Stage } from '../../app/stage.ts'
import { back, getState, projectionOf, sourceOf, useApp, type Params } from '../../app/state.ts'
import { useShown } from '../../app/usePhoto.ts'
import { useYearColors } from '../../app/useYearColors.ts'
import type { MapEvent } from '../../map/index.ts'
import { formatNumber } from '../../i18n/index.ts'
import { Glass, Pill, Sheet } from '../../ui/index.ts'
import { loop, lerp, motion, smootherstep, springQuint, tween } from '../../ui/motion.ts'
import { Nothing } from '../plan/kit.tsx'
import { comma, kmText, regionText } from '../plan/logic.ts'
import { t } from './i18n/index.ts'
import { cameraAt, courseOf, dwellOf, overview, type Course, type Stop } from './logic.ts'
import './replay.css'

const speeds = [1,1.5,2,.5], opening = 2300, ending = 6000, leg = 1000
/** 장면 번호: 0은 여는 장면, 1~n은 방문, n+1은 닫는 장면. 방문은 번호가 아니라 id(여행 ID/기록 ID)로 붙잡는다. */
type Now = {at:number,id?:string,end?:boolean,playing:boolean}
/** 자료가 바뀐 뒤 같은 장면의 번호. 보던 기록이 지워졌으면 그 자리에 온 장면이다. */
const sceneAt = (stops:readonly Stop[],{at,id,end}:Pick<Now,'at'|'id'|'end'>) => { if (!at) return 0; if (end) return stops.length+1; const i = stops.findIndex(s=>s.moment.id === id); return i < 0 ? Math.min(at,stops.length) : i+1 }

/** 사진 또는 첫 문장. 지도 쪽에서 물방울이 번지듯 들어온다. */
function Picture({url,alt,id,failed}:{url?:string,alt:string,id:string,failed:boolean}) {
  const root = useRef<HTMLElement>(null)
  useEffect(()=>{
    // 새 사진을 기다리는 동안만 앞 사진을 잠깐 남긴다. 못 읽었거나 늦어지면 남의 사진을 이 장면에 두지 않는다.
    if (!url) { const timer = setTimeout(()=>root.current?.replaceChildren(),failed ? 0 : 500); return () => clearTimeout(timer) }
    const image = new Image(), host = root.current!, old = [...host.children]
    image.src = url; image.alt = alt; image.draggable = false
    host.append(image)
    const run = tween(), clean = () => old.forEach(n=>n.remove())
    run.run(620,p=>{ const s = springQuint(p); image.style.clipPath = p < 1 ? `circle(${s*135}% at 0% 46%)` : ''; image.style.transform = p < 1 ? `scale(${lerp(1.18,1,s)})` : '' },clean)
    return () => { run.stop(); image.style.clipPath = image.style.transform = ''; clean() }
  },[url,id,failed])
  return <figure ref={root}/>
}
function Card({stop,title,color}:{stop:Stop,title:string,color?:string}) {
  // 색인을 다시 읽어 객체만 바뀐 같은 기록이면 사진을 다시 읽지 않는다
  const {moment:m} = stop, held = useRef(m)
  if (held.current.id !== m.id || held.current.cover !== m.cover) held.current = m
  const shown = useShown(held.current), card = useRef<HTMLElement>(null), svg = useRef<SVGSVGElement>(null), line = firstSentence(m.entry.text), url = shown?.moment.id === m.id ? shown.url : undefined
  // 핀에서 카드까지 실 한 가닥. 좌표는 지도가 그릴 때마다 온다.
  useEffect(()=>atlas.onAnchor(a=>{
    const box = card.current, root = svg.current
    if (!box || !root) return
    const seen = !!a?.visible && a.pinKey === m.pinKey && a.x < box.offsetLeft-30
    root.dataset.on = String(seen)
    if (!seen) return
    const x = a.x+(a.clustered ? a.radius ?? 16 : 14), y = a.y-(a.radius === 24 && !a.clustered ? 30 : 0), tx = box.offsetLeft+1, ty = box.offsetTop+Math.min(170,box.offsetHeight*.4), bend = Math.max(36,(tx-x)*.5)
    root.querySelector('path')!.setAttribute('d',`M${x} ${y}C${x+bend} ${y} ${tx-bend} ${ty} ${tx} ${ty}`)
  }),[m.pinKey])
  return <><svg ref={svg} className="rp-thread" aria-hidden style={{'--y':color} as CSSProperties}><path/></svg>
    <Glass as="article" className="rp-card text" ref={card} style={{'--y':color} as CSSProperties} data-photo={!!m.cover} aria-live="polite">
      {m.cover && <Picture url={url} id={m.id} failed={!!shown?.failed && shown.moment.id === m.id} alt={m.entry.photos.find(p=>p.hash === m.cover)?.caption ?? t('rp.photoOf',{name:m.place?.name ?? m.tripTitle})}/>}
      <div key={m.id}><small><i/>{dateText(m.entry.when.date)}{m.entry.when.time && ` ${m.entry.when.time}`}{m.entry.kind === 'transit' && t('rp.passed')}</small><h2>{m.place?.name ?? m.entry.title ?? m.tripTitle}</h2>
        {line && <p>{line}</p>}{shown?.failed && shown.moment.id === m.id && <p className="dim">{t('rp.photoFailed')}</p>}<small>{[title !== m.tripTitle && m.tripTitle,m.place?.region && regionText(m.place.region),m.place && !m.point && t('rp.noPosition')].filter(Boolean).join(comma())}</small></div>
    </Glass></>
}

/** 지도 위를 비워 두고 흐르는 막. 장면은 시계 하나가 넘기고, 매 프레임 바뀌는 값은 React를 거치지 않는다. */
function Player({course,title,sub,facts}:{course:Course,title:string,sub:string,facts:string}) {
  const {stops} = course, last = stops.length+1, source = useApp(sourceOf), {colorOf} = useYearColors(), {narrow} = useLayout()
  const reduce = useApp(s=>s.settings?.data.reduceMotion ?? motion.reduced), command = useApp(s=>s.command), mapless = useApp(s=>s.detail?.state === 'noWebGL')
  const [now,setNow] = useState<Now>({at:0,playing:true}), [speed,setSpeed] = useState(1), bar = useRef<HTMLOListElement>(null), main = useRef<HTMLButtonElement>(null)
  // 화면 밖에서 올라오는 단추라 그냥 초점을 주면 문서가 밀린다
  useEffect(()=>main.current?.focus({preventScroll:true}),[])
  // 재생 중 지도에 있는 것은 이 여행의 핀뿐이다. 배열은 처음 만든 것을 끝까지 쓴다.
  const pins = useMemo(()=>{
    const rows = stops.map(s=>s.moment), seen = visitPins(rows,{color:colorOf,thumb:source.thumb}), keys = new Set(seen.map(p=>p.key)), passed = new Set(rows.map(m=>m.pinKey))
    return [...seen,...transitPins(course.trips).filter(p=>passed.has(p.key) && !keys.has(p.key))]
  },[course,colorOf,source])
  const px = narrow ? innerWidth-48 : innerWidth-470, stage = useRef<Stage>({}), clock = useRef({at:0,ms:0,playing:true,speed:1,held:false}), ready = useRef(false), gone = useRef(0), [leaving,setLeaving] = useState(false)
  // 장면을 만드는 쪽은 언제나 지금 자료와 지금 창을 본다. 자료가 바뀌어도 시계는 새로 만들지 않는다.
  const live = useRef({course,px}); live.current = {course,px}
  // 조작부와 카드가 비켜서는 동안 지도가 펴지기 시작한다. 카메라는 화면이 내려갈 때 되돌린다.
  const leave = useRef(()=>{})
  leave.current = () => {
    if (gone.current) return
    act.play(false); act.stop(); setLeaving(true)
    gone.current = window.setTimeout(back,motion.reduced ? 0 : 320)
    setStage(stage.current = {...stage.current,projection:undefined,route:[],routeProgress:undefined,selected:{}})
  }
  const act = useMemo(()=>{
    const c = clock.current as typeof clock.current&Partial<Now>&{seen?:string}, stopsOf = () => live.current.course.stops, lastOf = () => stopsOf().length+1
    const camera = (at:number) => { const {course,px} = live.current, {stops} = course, last = lastOf(); return at < 1 || at >= last ? overview(stops.flatMap(s=>s.moment.point ?? []),px,at < 1 ? 3.4 : 7) : cameraAt(course,at-1,px) }
    const flying = (at:number) => at >= 1 && at < lastOf() && !motion.reduced && stopsOf()[at-1].leg !== undefined ? leg : 0
    const length = (at:number) => { const m = stopsOf()[at-1]?.moment; return at === 0 ? opening : !m ? ending : flying(at)+dwellOf(m,firstSentence(m.entry.text)) }
    /** 이 장면까지 그려진 이동선. t는 지금 구간의 진행 0~1 */
    const progress = (at:number,t:number) => {
      const stops = stopsOf()
      if (at >= lastOf()) return undefined
      const done = stops.slice(0,Math.max(0,at)).findLast(s=>s.leg !== undefined)?.leg
      if (done === undefined) return {index:0,fraction:0}
      return stops[at-1].leg === undefined ? {index:done,fraction:1} : {index:done,fraction:t}
    }
    const paint = (at:number,t:number) => {
      const p = progress(at,t), {route} = live.current.course, key = stopsOf()[at-1]?.moment.pinKey
      // 동작 줄이기에서는 지도가 진행률을 보지 않으므로 그려진 만큼의 선만 넘긴다
      stage.current = {...stage.current,...(motion.reduced ? {route:p ? route.slice(0,p.fraction ? p.index+1 : p.index) : route,routeProgress:undefined} : {route,routeProgress:p}),...(stage.current.selected?.pinKey !== key && {selected:key ? {pinKey:key} : {}})}
      setStage(stage.current)
    }
    const fill = () => { bar.current?.children[c.at]?.firstElementChild?.setAttribute('style',`transform:scaleX(${motion.reduced ? 1 : Math.min(1,c.ms/length(c.at))})`) }
    const fly = (ms:number) => { const to = camera(c.at); c.seen = JSON.stringify(to); if (to && ready.current) atlas.move(to,Math.min(900,ms/c.speed)) }
    /** 이 순간의 이동선. 멈춰 있어도 흐르는 중이어도 같은 식으로 그린다. */
    const drawn = () => { const air = flying(c.at); return air && c.ms < air ? smootherstep(c.ms/air) : 1 }
    const run = loop(dt=>{
      if (!c.playing || c.held) return false
      c.ms += dt*1000*c.speed
      const air = flying(c.at)
      if (air && c.ms < air+60) paint(c.at,drawn())
      fill()
      if (c.ms >= length(c.at)) {
        if (c.at === lastOf()) { c.playing = false; leave.current(); return false }
        go(c.at+1,true)
      }
      return true
    })
    const tell = () => { c.id = stopsOf()[c.at-1]?.moment.id; c.end = c.at === lastOf(); setNow({at:c.at,id:c.id,end:c.end,playing:c.playing}) }
    /** draw: 이동선을 그리며 간다. 되돌아가거나 건너뛸 때, 멈춘 채 넘길 때는 다 그린 모습으로 바로 간다. */
    function go(at:number,draw = false) {
      const was = c.at, last = lastOf()
      c.at = Math.max(0,Math.min(last,at))
      // 되돌아가면 지나온 칸의 채움을 지운다
      for (let i=c.at; i<=was && i<=last; i++) bar.current?.children[i]?.firstElementChild?.setAttribute('style','transform:scaleX(0)')
      c.ms = draw && c.playing ? 0 : flying(c.at)
      paint(c.at,drawn()); fill(); fly(900); tell()
      if (c.playing) run.wake()
    }
    function play(yes:boolean) {
      if (c.playing === yes) return
      c.playing = yes; tell()
      // 멈춘 사이 지도를 옮겼을 수 있다. 가던 구간은 처음부터 다시 간다.
      if (yes) { const air = flying(c.at); if (c.ms < air) c.ms = 0; fly(700); run.wake() }
      else { run.stop(); if (c.ms < flying(c.at)) atlas.stop() }
    }
    /** 자료나 창이 바뀐 뒤: 같은 기록의 장면에 머물고 시간도 이어 간다. 카메라는 갈 곳이 달라졌을 때만 옮긴다. */
    function sync() {
      const id = c.id, at = sceneAt(stopsOf(),c as Now), same = !at || at === lastOf() || stopsOf()[at-1].moment.id === id
      if (!same) { go(at); return }
      c.at = at; paint(at,drawn()); fill(); tell()
      if (JSON.stringify(camera(at)) !== c.seen) fly(900)
    }
    /** 동작 줄이기를 켜고 끌 때: 날아가는 시간만큼 시계를 맞추고 선은 완성해 둔다 */
    function ease(still:boolean) { if (stopsOf()[c.at-1]?.leg !== undefined) c.ms = Math.max(0,c.ms+(still ? -leg : leg)); paint(c.at,drawn()); fill() }
    return {go,play,sync,ease,wake:run.wake,stop:run.stop,start() { ready.current = true; fly(900) },hold(yes:boolean) { c.held = yes; if (!yes && c.playing) run.wake() }}
  },[])

  useEffect(()=>{
    if (gone.current) return
    const globe = projectionOf(getState()) === 'globe'
    let timer = 0
    // 지구본으로 바뀌는 동안 카메라를 움직이면 전환이 끊긴다
    const begin = () => { clearTimeout(timer); if (!gone.current && !ready.current) act.start() }
    const onEvent = (e:MapEvent) => {
      if (e.type === 'projectionEnd') begin()
      if (e.type === 'cameraStart' && e.userInitiated) act.play(false)
      if (e.type === 'pin') { const at = stops.findIndex(s=>s.moment.pinKey === e.pinKey); if (at >= 0) act.go(at+1); return true }
      return e.type === 'region' || e.type === 'point' || e.type === 'pinHover'
    }
    stage.current = {pins,mode:'replace',projection:'globe',chrome:'minimal',selected:{},onEvent}
    act.sync()
    if (globe || mapless || ready.current) begin(); else timer = window.setTimeout(begin,1500)
    // 지도를 만지면 멈춘다. 누르기만 해도 지도가 이동을 끊으므로 이벤트보다 먼저 듣는다.
    const map = document.querySelector('.map'), touch = () => act.play(false)
    map?.addEventListener('pointerdown',touch,true); map?.addEventListener('wheel',touch,{capture:true,passive:true})
    return () => { clearTimeout(timer); map?.removeEventListener('pointerdown',touch,true); map?.removeEventListener('wheel',touch,true) }
  },[act,course,pins])
  useEffect(()=>{ if (!gone.current) act.sync() },[act,px])
  const still = useRef(reduce)
  useEffect(()=>{ if (still.current !== reduce) { still.current = reduce; act.ease(reduce) } },[act,reduce])
  useEffect(()=>{ clock.current.speed = speed },[speed])
  // 어떻게 끝나든(나가기, 다른 화면, 뒤로 가기, 볼 것이 사라짐) 올린 무대를 내리고 재생 전 카메라로 돌아간다.
  // 떠나면서 새로 고른 곳이 있으면 그쪽이 카메라를 옮긴다. 투영이 바뀌는 중이면 지도가 끝난 뒤에 옮긴다.
  useEffect(()=>{
    const was = {camera:atlas.camera,world:atlas.isWorld,selection:getState().view.selection}
    return () => {
      clearTimeout(gone.current); act.stop(); setStage(null)
      const {view,spot} = getState()
      if (spot || view.selection !== was.selection) return
      if (was.world) atlas.world(); else if (was.camera) atlas.move(was.camera,480)
    }
  },[act])
  // 찾기 창이나 다른 탭을 보는 동안에는 시계만 쉰다
  useEffect(()=>{ const hide = () => act.hold(command || document.hidden); hide(); document.addEventListener('visibilitychange',hide); return () => document.removeEventListener('visibilitychange',hide) },[act,command])
  useEffect(()=>{
    const key = (e:KeyboardEvent) => {
      if (getState().command || e.ctrlKey || e.metaKey || e.altKey) return
      const node = e.target as HTMLElement, c = clock.current
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); leave.current(); return }
      if (e.key === ' ') { if (node.closest('button,a,input')) return; e.preventDefault(); act.play(!c.playing) }
      else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { if (node.closest('input,[role=radiogroup],[role=tablist]')) return; e.preventDefault(); e.stopPropagation(); if (e.key === 'ArrowLeft' || c.at <= live.current.course.stops.length) act.go(c.at+(e.key === 'ArrowRight' ? 1 : -1),e.key === 'ArrowRight') }
    }
    addEventListener('keydown',key,true)
    return () => removeEventListener('keydown',key,true)
  },[act])

  const {playing} = now, at = sceneAt(stops,now), stop = stops[at-1]
  // 칸이 넘치면 줄이 옆으로 굴러 지금 칸을 보인다
  useEffect(()=>{ const ol = bar.current, li = ol?.children[at] as HTMLElement|undefined; if (ol && li && ol.scrollWidth > ol.clientWidth) ol.scrollTo({left:li.offsetLeft-ol.clientWidth/2,behavior:motion.reduced ? 'auto' : 'smooth'}) },[at])
  return <section className="replay" role="region" aria-label={t('rp.playerOf',{title})} data-reduce={reduce || undefined} data-leaving={leaving || undefined}>
    {at === 0 && <header className="rp-title" key="open"><small>{sub}</small><h1>{title}</h1></header>}
    {stop && <Card stop={stop} title={title} color={colorOf(stop.moment.year)}/>}
    {at === last && <header className="rp-title rp-end" key="end"><small>{sub}</small><h1>{title}</h1><p>{[facts,course.km >= 1 && t('rp.linked',{km:kmText(course.km)})].filter(Boolean).join(comma())}</p>{course.km >= 1 && <small>{t('rp.linkedHint')}</small>}
      <div><Pill tone="fill" icon={<RotateCcw/>} onClick={()=>{ act.go(0); act.play(true) }}>{t('rp.again')}</Pill><Pill tone="plain" onClick={()=>leave.current()}>{t('rp.back')}</Pill></div></header>}
    <Glass className="rp-bar text" role="group" aria-label={t('rp.controls')}>
      <button type="button" className="icon" aria-label={t('rp.previous')} disabled={!at} onClick={()=>act.go(at-1)}><ChevronLeft/></button>
      <button type="button" className="icon rp-play" aria-label={t(playing ? 'rp.pause' : 'rp.play')} ref={main} onClick={()=>act.play(!playing)}>{playing ? <Pause/> : <Play/>}</button>
      <button type="button" className="icon" aria-label={t('rp.next')} disabled={at === last} onClick={()=>act.go(at+1,true)}><ChevronRight/></button>
      <ol ref={bar} aria-label={t('rp.place',{n:stops.length,at:Math.min(at,stops.length)})}>{Array.from({length:last+1},(_,i)=>{ const m = stops[i-1]?.moment; return <li key={i} data-past={i < at || undefined} data-now={i === at || undefined} data-end={!m || undefined} style={{'--y':m ? colorOf(m.year) : undefined} as CSSProperties}><i style={{transform:`scaleX(${i < at ? 1 : 0})`}}/><button type="button" tabIndex={i === at ? 0 : -1} aria-current={i === at || undefined} aria-label={m ? `${dateText(m.entry.when.date)} ${m.place?.name ?? ''}` : t(i ? 'rp.end' : 'rp.start')} title={m?.place?.name} onClick={()=>act.go(i)}/></li> })}</ol>
      <button type="button" className="rp-speed" aria-label={t('rp.speed',{speed:formatNumber(speed)})} onClick={()=>setSpeed(speeds[(speeds.indexOf(speed)+1)%speeds.length])}>{formatNumber(speed)}×</button>
      <button type="button" className="icon" aria-label={t('rp.leave')} title={t('rp.leaveTitle')} onClick={()=>leave.current()}><X/></button>
    </Glass>
  </section>
}

export function Replay() {
  const {tripId,year} = useApp(s=>s.view.params) as Params&{year?:number}, data = useApp(s=>s.data), {colorOf} = useYearColors()
  const course = useMemo(()=>courseOf(data?.trips ?? [],{tripId,year},colorOf),[data,tripId,year,colorOf])
  if (!data) return null
  const trip = tripId ? data.trips.find(x=>x.id === tripId) : undefined
  if (!course.stops.length) return <Sheet title={t('rp.title')} onClose={back} scrollKey="replay"><div className="k"><Nothing title={trip ? t('rp.noRoute') : year ? t('rp.noYear',{year}) : t('rp.noTrip')} meta={trip ? t('rp.noRouteMeta') : undefined}/></div></Sheet>
  // 수는 장면에서 다시 세지 않고 공통 집계를 따른다. 장소는 이름이 아니라 장소 ID로 센다.
  const {regions,tripIds,days} = year ? stats(data,year) : summarize(trip ? [trip] : []), places = new Set(course.stops.flatMap(s=>s.moment.entry.kind === 'visit' && s.moment.place ? s.moment.tripId+s.moment.place.id : []))
  return <Player key={(tripId ?? '')+year} course={course} title={trip?.title ?? t('rp.year',{year:year!})} sub={trip ? rangeText(trip.start,trip.end) : [tripIds.size && t('rp.trips',{n:tripIds.size}),regions.size && t('rp.regions',{n:regions.size})].filter(Boolean).join(comma()) || t('rp.onlyPassed')}
    facts={[places.size && t('rp.places',{n:places.size}),days.size && t('rp.days',{n:days.size})].filter(Boolean).join(comma())}/>
}
