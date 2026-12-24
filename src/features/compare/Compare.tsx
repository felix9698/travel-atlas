import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { ArrowRight, ChevronsLeftRight, X } from 'lucide-react'
import type { Hash } from '../../../shared/index.ts'
import { atlas } from '../../app/atlas.ts'
import { dateText, firstSentence, visitPins, type Moment } from '../../app/derive.ts'
import { allEntries, allMoments } from '../../app/model.ts'
import { Pic } from '../../app/Pic.tsx'
import { setStage } from '../../app/stage.ts'
import { back, open, sourceOf, useApp, type Params } from '../../app/state.ts'
import { useYearColors } from '../../app/useYearColors.ts'
import type { MapEvent } from '../../map/index.ts'
import { Glass, Pill, Sheet } from '../../ui/index.ts'
import { clamp, dampFactor, lerp, loop, motion } from '../../ui/motion.ts'
import { Nothing } from '../plan/kit.tsx'
import { regionText } from '../plan/logic.ts'
import { t } from './i18n/index.ts'
import { apart, pairsOf, samePlace } from './logic.ts'
import './compare.css'

type Pair = Params&{a?:string,b?:string}
const nameOf = (m:Moment) => m.place?.name ?? m.entry.title ?? m.tripTitle
function Side({m,hash}:{m:Moment,hash?:Hash}) {
  return hash ? <><Pic hash={hash} alt=""/><Pic key={hash} hash={hash} variant="view" alt={`${dateText(m.entry.when.date)} ${nameOf(m)}`} retry/></> : <blockquote>{firstSentence(m.entry.text) || nameOf(m)}</blockquote>
}
/** 두 사진 사이의 막을 민다. 끌기, 누르기, ←/→, Home/End. */
function Split({a,b,ha,hb}:{a:Moment,b:Moment,ha?:Hash,hb?:Hash}) {
  const root = useRef<HTMLDivElement>(null), [value,setValue] = useState(50), at = useRef({x:50,to:50,drag:false})
  const run = useMemo(()=>loop(dt=>{
    const s = at.current
    s.x = motion.reduced ? s.to : lerp(s.x,s.to,dampFactor(s.drag ? 34 : 13,dt))
    const still = Math.abs(s.x-s.to) < .05
    if (still) s.x = s.to
    root.current?.style.setProperty('--x',s.x+'%')
    return !still
  }),[])
  useEffect(()=>run.stop,[run])
  const put = (x:number) => { at.current.to = clamp(x,0,100); setValue(Math.round(at.current.to)); run.wake() }
  const follow = (e:PointerEvent) => { const r = root.current!.getBoundingClientRect(); put((e.clientX-r.left)/r.width*100) }
  const key = (e:KeyboardEvent) => { const to = {ArrowLeft:value-4,ArrowRight:value+4,ArrowDown:value-4,ArrowUp:value+4,Home:0,End:100}[e.key]; if (to === undefined) return; e.preventDefault(); put(to) }
  return <div className="cmp-split" ref={root} onPointerDown={e=>{ if (e.button || (e.target as Element).closest('.pic-lost button')) return; at.current.drag = true; e.currentTarget.setPointerCapture(e.pointerId); follow(e); root.current!.querySelector<HTMLElement>('[role=slider]')!.focus({preventScroll:true}); e.preventDefault() }}
    onPointerMove={e=>{ if (at.current.drag) follow(e) }} onPointerUp={()=>{ at.current.drag = false }} onPointerCancel={()=>{ at.current.drag = false }}>
    <figure><Side m={b} hash={hb}/></figure><figure className="cmp-old"><Side m={a} hash={ha}/></figure>
    <i className="cmp-line"/><button type="button" className="cmp-grip" role="slider" aria-label={t('cmp.width')} aria-orientation="horizontal" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-valuetext={t('cmp.shown',{date:dateText(a.entry.when.date),n:value})} onKeyDown={key}><ChevronsLeftRight/></button></div>
}
function Two({a,b}:{a:Moment,b:Moment}) {
  const source = useApp(sourceOf), {colorOf} = useYearColors(), [wantA,setA] = useState<Hash>(), [wantB,setB] = useState<Hash>(), card = useRef<HTMLElement>(null), svg = useRef<SVGSVGElement>(null), same = samePlace(a,b), years = a.year !== b.year
  // 고른 사진이 지금 기록에 남아 있을 때만 쓴다. 지워졌으면 그 기록의 대표 사진으로, 사진이 없으면 글로 돌아간다.
  const photo = (m:Moment,want:Hash|undefined,other:Hash|undefined) => m.entry.photos.some(p=>p.hash === want) ? want : m.cover === other ? m.entry.photos.find(p=>p.hash !== other)?.hash ?? m.cover : m.cover
  const ha = photo(a,wantA,b.entry.photos.length < 2 ? b.cover : undefined), hb = photo(b,wantB,a.cover)
  const pins = useMemo(()=>visitPins([a,b],{color:colorOf,thumb:source.thumb}),[a,b,colorOf,source])
  useEffect(()=>{
    // 두 핀에서 각자의 날짜로 실을 잇는다. 좌표는 지도가 그릴 때마다 온다.
    const wire = (i:number,e:Extract<MapEvent,{type:'anchor'|'compareAnchor'}>) => {
      const box = card.current, path = svg.current?.querySelectorAll('path')[i], tag = box?.querySelectorAll<HTMLElement>('.cmp-dates > div')[i]
      if (!box || !path || !tag) return
      const x = e.x+(e.clustered ? e.radius ?? 16 : 6), y = e.y-(e.radius === 24 && !e.clustered ? 30 : 0), tx = box.offsetLeft+2, ty = box.offsetTop+(i ? .62 : .3)*box.offsetHeight, bend = Math.max(30,(tx-x)*.5)
      path.style.visibility = e.visible && x < tx-20 ? 'visible' : 'hidden'
      path.setAttribute('d',`M${x} ${y}C${x+bend} ${y} ${tx-bend} ${ty} ${tx} ${ty}`)
    }
    setStage({pins,selected:a.pinKey ? {pinKey:a.pinKey} : {},comparePinKey:b.pinKey,chrome:'minimal',onEvent:e=>{ if (e.type === 'anchor') wire(0,e); else if (e.type === 'compareAnchor') wire(1,e); return ['pin','region','point','pinHover'].includes(e.type) }})
  },[pins,a,b])
  // 올린 무대는 이 비교가 사라질 때 내린다. 짝 목록도 같은 화면 이름이라 저절로 내려가지 않는다.
  useEffect(()=>()=>setStage(null),[])
  useEffect(()=>{ const points = [a.point,b.point].filter(p=>!!p); if (points.length === 2 && !same) atlas.fit(points); else if (points[0]) atlas.place(points[0],11) },[JSON.stringify([a.point,b.point]),same])
  const kind = t(!same ? 'cmp.two' : years ? 'cmp.title' : 'cmp.same')
  const side = (m:Moment,hash:Hash|undefined,pick:(h:Hash)=>void) => <div style={{'--y':colorOf(m.year)} as CSSProperties}><b><i/>{dateText(m.entry.when.date)}</b><button type="button" onClick={()=>{ open({screen:'trip',params:{tripId:m.tripId,entryId:m.entry.id},selection:m.pinKey ? {pinKey:m.pinKey} : {},momentId:m.id}) }}>{m.tripTitle}</button>{hash && firstSentence(m.entry.text) && <p>{firstSentence(m.entry.text)}</p>}
    {m.entry.photos.length > 1 && <nav aria-label={t('cmp.photosOf',{date:dateText(m.entry.when.date)})}>{m.entry.photos.map((p,i)=><button key={p.hash} type="button" aria-pressed={p.hash === hash} aria-label={t('cmp.nth',{n:i+1})} onClick={()=>pick(p.hash)}><Pic hash={p.hash} alt=""/></button>)}</nav>}</div>
  return <><svg className="cmp-wires" ref={svg} aria-hidden><path style={{'--y':colorOf(a.year)} as CSSProperties}/><path style={{'--y':colorOf(b.year)} as CSSProperties}/></svg>
    <Glass as="aside" className="cmp-card text" ref={card} aria-label={kind}><header><div><small>{kind}</small><h2>{same || nameOf(a) === nameOf(b) ? nameOf(a) : `${nameOf(a)} / ${nameOf(b)}`}</h2></div><strong>{apart(a,b)}</strong><button type="button" className="icon" aria-label={t('cmp.close')} onClick={back}><X/></button></header>
      <Split a={a} b={b} ha={ha} hb={hb}/><div className="cmp-dates">{side(a,ha,setA)}{side(b,hb,setB)}</div></Glass></>
}
/** a와 b가 없으면 견줄 수 있는 짝을 보여 준다 */
function Pairs({lost}:{lost:boolean}) {
  const data = useApp(s=>s.data), pairs = useMemo(()=>pairsOf(allMoments(data)),[data]), {colorOf} = useYearColors()
  return <Sheet title={t('cmp.title')} onClose={back} scrollKey="compare"><div className="k">{lost && <Nothing title={t('cmp.lost')} meta={t('cmp.lostMeta')}/>}
    {pairs.length ? <div className="cmp-pairs">{pairs.map(([a,b])=><button key={a.id+b.id} type="button" onClick={()=>open({screen:'compare',params:{a:a.id,b:b.id} as Params})}><span><Pic hash={a.cover!} alt=""/><Pic hash={b.cover!} alt=""/></span><b>{nameOf(b)}</b><small>{b.place?.region && regionText(b.place.region)}</small><em><i style={{background:colorOf(a.year)}}/>{a.year}<ArrowRight/><i style={{background:colorOf(b.year)}}/>{b.year}</em></button>)}</div>
      : !lost && <Nothing title={t('cmp.none')} meta={t('cmp.noneMeta')}/>}
    {lost && <Pill tone="plain" onClick={back}>{t('cmp.back')}</Pill>}</div></Sheet>
}
export function CompareYears() {
  const {a,b} = useApp(s=>s.view.params) as Pair, data = useApp(s=>s.data), rows = allEntries(data), found = [a,b].map(id=>id && rows.find(m=>m.id === id))
  if (!data) return null
  const [x,y] = found
  if (!x || !y || x === y) return <Pairs lost={!!(a || b)}/>
  // 언제나 앞선 기록이 왼쪽이다
  const [old,late] = x.key <= y.key ? [x,y] : [y,x]
  return <Two key={old.id+late.id} a={old} b={late}/>
}
