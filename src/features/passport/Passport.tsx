import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { CalendarPlus, Play } from 'lucide-react'
import { atlas } from '../../app/atlas.ts'
import { dateText } from '../../app/derive.ts'
import { allEntries } from '../../app/model.ts'
import { Pic } from '../../app/Pic.tsx'
import { amend, back, getState, open, useApp, type Params } from '../../app/state.ts'
import { useYearColors } from '../../app/useYearColors.ts'
import { Pill, Segmented, Sheet } from '../../ui/index.ts'
import { motion } from '../../ui/motion.ts'
import { useCatalog, useKept } from '../plan/data.ts'
import { Chips, mix, Nothing } from '../plan/kit.tsx'
import { comma, kmNumber, monthShort, regionText } from '../plan/logic.ts'
import { courseOf } from '../replay/logic.ts'
import { t } from './i18n/index.ts'
import { continentOf, continents, lookOf, marksOf, recapOf, sizeOf, type Mark } from './logic.ts'
import { Inks, Stamp } from './Stamp.tsx'
import type { Moment } from '../../app/derive.ts'
import './passport.css'

/** 기록 하나로: 여행 화면에서 그 기록을 펴고 지도도 그 자리로 간다 */
function visit(m:Moment) {
  open({screen:'trip',params:{tripId:m.tripId,entryId:m.entry.id},selection:m.pinKey ? {pinKey:m.pinKey} : {},momentId:m.id,year:undefined})
  if (m.point) atlas.place(m.point,9); else if (m.place?.region) atlas.country(m.place.region)
}
// 이미 찍힌 것을 본 스탬프. 이 브라우저의 편의일 뿐이라 자료에는 넣지 않는다.
const memory = 'travel-stamps-seen'
function unseen(marks:readonly Mark[],demo:boolean) {
  const dated = marks.filter(m=>m.year), latest = (dated.at(-1) ?? marks.at(-1))?.region
  if (demo) return latest
  let seen:unknown = null
  try { seen = JSON.parse(localStorage.getItem(memory) ?? 'null') } catch { /* 깨진 값은 없는 것으로 본다 */ }
  try { localStorage.setItem(memory,JSON.stringify(marks.map(m=>m.region))) } catch { /* 저장을 막은 창에서는 가장 최근 것만 다시 찍는다 */ }
  return Array.isArray(seen) ? marks.findLast(m=>!(seen as unknown[]).includes(m.region))?.region : latest
}
const pressed = new Set<string>()
/** 새 스탬프를 한 번 찍는다. 도장이 내려와 닿는 순간 잉크가 남고 지도에서도 그 나라가 차오른다. */
function press(node:HTMLElement,region:string) {
  const ink = node.querySelector<SVGElement>('.ps-ink')!, tool = node.querySelector<HTMLElement>('.ps-tool')!, wave = node.querySelector<HTMLElement>('.ps-wave')!, hit = .46
  const runs = [
    tool.animate([{transform:'translateY(-190px) rotate(-16deg)',opacity:0,easing:'cubic-bezier(.3,0,.9,.5)'},{transform:'translateY(-60px) rotate(-6deg)',opacity:1,offset:.26,easing:'cubic-bezier(.5,0,1,.6)'},{transform:'translateY(0) rotate(0) scale(1.03,.94)',opacity:1,offset:hit},{transform:'translateY(0) scale(1)',opacity:1,offset:.6,easing:'cubic-bezier(.3,0,.4,1)'},{transform:'translateY(-210px) rotate(10deg)',opacity:0}],{duration:1150}),
    ink.animate([{opacity:0},{opacity:0,offset:hit-.01},{opacity:1,offset:hit},{opacity:1}],{duration:1150}),
    wave.animate([{transform:'scale(.6)',opacity:0,offset:0},{transform:'scale(.6)',opacity:.75,offset:hit},{transform:'scale(1.7)',opacity:0,offset:.9},{opacity:0}],{duration:1150}),
    node.animate([{transform:'none',offset:hit},{transform:'translateY(3px) scale(.965)',offset:hit+.05},{transform:'none',offset:hit+.2}],{duration:1150})]
  const spark = setTimeout(()=>atlas.celebrate(region),1150*hit)
  return () => { clearTimeout(spark); runs.forEach(r=>r.cancel()) }
}
function Cell({mark,color,fresh}:{mark:Mark,color?:string,fresh:boolean}) {
  const node = useRef<HTMLButtonElement>(null), english = useCatalog()?.country(mark.region)?.english, name = regionText(mark.region), {dx,dy} = lookOf(mark.region)
  useEffect(()=>{
    if (!fresh || motion.reduced || pressed.has(getState().view.mode+mark.region)) return
    node.current!.scrollIntoView({block:'nearest'})
    let stop = () => {}
    // 패널이 자리를 잡은 뒤에 찍는다
    const timer = setTimeout(()=>{ pressed.add(getState().view.mode+mark.region); node.current?.removeAttribute('data-wait'); stop = press(node.current!,mark.region) },520)
    node.current!.setAttribute('data-wait','')
    return () => { clearTimeout(timer); stop() }
  },[fresh])
  return <button ref={node} type="button" className="ps-cell" data-region={mark.region} data-fresh={fresh || undefined} style={{'--dx':dx+'px','--dy':dy+'px'} as CSSProperties} onClick={()=>visit(mark.first)} aria-label={`${name}, ${t(mark.uncertain ? 'stamp.earliest' : 'stamp.first')} ${dateText(mark.date)}${mark.undated && mark.year ? t('stamp.moreUndated') : ''}`}
    title={`${mark.first.place?.name ?? name}, ${mark.uncertain && mark.year ? t('stamp.earliest')+' ' : ''}${dateText(mark.date)}`}><Stamp mark={mark} name={name} english={english} color={color}/>{mark.uncertain && mark.year && <small className="ps-maybe">{t('stamp.earliest')}</small>}{fresh && <><i className="ps-wave" style={{'--y':color} as CSSProperties}/><i className="ps-tool"/></>}</button>
}
// 대륙은 셈의 열쇠라 그대로 두고 보이는 이름만 옮긴다
const landKey = {아시아:'asia',유럽:'europe',아프리카:'africa',북아메리카:'northAmerica',남아메리카:'southAmerica',오세아니아:'oceania',남극:'antarctica'} as const
function Stamps() {
  const data = useApp(s=>s.data)!, demo = useApp(s=>s.view.mode === 'demo'), {colorOf} = useYearColors(), [by,setBy] = useKept<'year'|'land'>('stamp-by','year')
  const marks = useMemo(()=>marksOf(data.trips),[data.trips]), [fresh] = useState(()=>unseen(marks,demo))
  const groups = useMemo(()=>by === 'year' ? [...new Set(marks.map(m=>m.year))].sort((a,b)=>(b ?? 0)-(a ?? 0)).map(year=>({id:String(year),year,land:undefined,list:marks.filter(m=>m.year === year)})) : continents.map(land=>({id:land,year:undefined,land,list:marks.filter(m=>continentOf(m.region) === land)})).filter(g=>g.list.length || g.land !== '남극'),[marks,by])
  if (!marks.length) return <Nothing title={t('stamp.none')} meta={t('stamp.noneMeta')}><Pill tone="fill" icon={<CalendarPlus/>} disabled={demo} onClick={()=>open({screen:'add',params:{}})}>{t('pp.addEntry')}</Pill></Nothing>
  return <><Inks/><div className="k-row"><p className="grow">{mix(h=>t('stamp.count',{n:marks.length,count:h[0]}),<b className="ps-count">{marks.length}</b>)}</p><Chips label={t('stamp.group')} items={[{id:'year',label:t('stamp.byYear')},{id:'land',label:t('stamp.byLand')}]} value={[by]} onPick={setBy}/></div>
    {groups.map(({id,year,land,list})=>{ const all = land ? sizeOf(land) : 0, title = land ? t(`land.${landKey[land]}`) : year ? t('stamp.year',{year}) : t('stamp.noYear')
      return <section key={id} className="ps-page"><h4>{title}{all > 0 && <small>{list.length} / {all}</small>}</h4><div>{list.map(m=><Cell key={m.region} mark={m} color={colorOf(m.year)} fresh={m.region === fresh}/>)}{all > list.length && <span className="ps-blank" data-wide={list.length % 2 === 0 || undefined}><i/>{mix(h=>t('stamp.left',{n:all-list.length,at:h[0]}),all-list.length)}</span>}</div></section> })}</>
}

const month = (n:number) => monthShort(n+1)
const names = (codes:readonly string[]) => codes.map(regionText).join(comma())
function Year() {
  const data = useApp(s=>s.data)!, demo = useApp(s=>s.view.mode === 'demo'), today = useApp(s=>s.day), picked = useApp(s=>s.view.year), {colorOf} = useYearColors(), rows = allEntries(data), chips = useRef<HTMLDivElement>(null)
  // 경유만 있는 해도 기록이 있는 해다. 눈금의 범위는 방문만 보므로 여기서는 모든 기록에서 다시 잡는다.
  const known = rows.flatMap(m=>m.year ?? []), last = Math.max(...known,+today.slice(0,4)), first = Math.min(...known,last), years = Array.from({length:last-first+1},(_,i)=>last-i), year = picked ?? rows.findLast(m=>m.year)?.year ?? last
  const r = useMemo(()=>recapOf(data.trips,year),[data.trips,year]), course = useMemo(()=>courseOf(data.trips,{year}),[data.trips,year]), top = Math.max(1,...r.months), undated = useMemo(()=>rows.filter(m=>!m.key).length,[rows])
  // 지도도 같은 해만 보인다. 뒤로 가면 셸이 되돌린다.
  useEffect(()=>{ if (picked !== year) amend({year,selection:{},momentId:undefined}) },[picked,year])
  useEffect(()=>{ chips.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'center'}) },[year])
  const vague = r.exact.filter(m=>m.key.length < 10).length
  return <div className="ps-year" style={{'--y':colorOf(year)} as CSSProperties}>
    <div className="ps-years" role="group" aria-label={t('stamp.byYear')} ref={chips}>{years.map(y=><button key={y} type="button" aria-pressed={y === year} data-none={!rows.some(m=>m.year === y) || undefined} style={{'--y':colorOf(y)} as CSSProperties} onClick={()=>amend({year:y,selection:{},momentId:undefined})}><i/>{y}</button>)}</div>
    {!r.rows.length ? <Nothing title={t('year.none',{year})} meta={t('year.noneMeta')}><Pill tone="fill" icon={<CalendarPlus/>} disabled={demo} onClick={()=>open({screen:'add',params:{date:String(year)}})}>{mix(h=>t('year.add',{year:h[0]}),year)}</Pill></Nothing> : <>
      <section className="ps-hero" key={year}>{r.covers.length > 0 && <div data-n={r.covers.length}>{r.covers.map(m=><button key={m.id} type="button" onClick={()=>visit(m)} aria-label={t('year.openEntry',{name:m.place?.name ?? m.tripTitle})}><Pic hash={m.cover!} variant="view" alt=""/></button>)}</div>}<h3>{year}</h3></section>
      <Pill tone="fill" icon={<Play/>} className="ps-play" disabled={!course.stops.length} onClick={()=>open({screen:'replay',params:{year} as Params})}>{mix(h=>t('year.replay',{year:h[0]}),year)}</Pill>
      <dl className="ps-facts"><div><dt>{t('year.regions')}</dt><dd><b>{r.regions.length}</b>{t('year.places')}</dd></div><div><dt>{t('year.days')}</dt><dd>{r.days ? <><b>{r.days}</b>{t('year.dayUnit')}</> : <b>—</b>}</dd></div><div><dt>{t('year.fresh')}</dt><dd>{r.fresh.length || !r.maybe.length ? <><b>{r.fresh.length}</b>{t('year.places')}</> : <b>—</b>}</dd></div><div><dt>{t('year.distance')}</dt><dd>{course.km >= 1 ? <b>{kmNumber(course.km)}<small>km</small></b> : <b>—</b>}</dd></div></dl>
      {r.regions.length > 0 && <p>{r.fresh.length === r.regions.length ? mix(h=>t('year.allFresh',{n:r.regions.length,all:h[0]}),<b>{names(r.regions)}</b>) : r.fresh.length ? mix(h=>t('year.someFresh',{all:h[0],fresh:h[1]}),names(r.regions),<b>{names(r.fresh)}</b>) : mix(h=>t('year.list',{all:h[0]}),names(r.regions))}{r.maybe.length > 0 && <> {mix(h=>t('year.maybe',{names:h[0],earliest:h[1]}),<b>{names(r.maybe)}</b>,t('stamp.earliest'))}</>}</p>}
      {r.top.length > 0 && <p className="ps-top"><i/><span>{mix(h=>t('year.most',{names:h[0]}),<b>{r.top.map(s=>s.name).join(comma())}</b>)}<small>{mix(h=>t('year.mostDays',{n:r.top[0].days,at:h[0]}),r.top[0].days)}</small></span></p>}
      {r.days > 0 && <div className="ps-months" role="img" aria-label={t('year.byMonth',{list:r.months.flatMap((n,i)=>n ? t('year.monthDays',{month:month(i),n}) : []).join(comma())})}>{r.months.map((n,i)=><span key={i} title={t('year.monthTitle',{month:month(i),n})}><b>{n || ''}</b><i style={{height:n ? 6+n/top*52 : 3}} data-on={n > 0 || undefined}/><small>{i+1}</small></span>)}</div>}
      <small>{t('year.note')}{vague ? t('year.vague',{n:vague}) : ''}{t('year.stop')}</small>
      {r.loose.length > 0 && <section className="ps-loose"><h4>{mix(h=>t('year.loose',{year:h[0]}),year)}</h4>{r.loose.map(m=><button key={m.id} type="button" onClick={()=>visit(m)}><b>{m.place?.name ?? m.entry.title ?? m.tripTitle}</b><small>{m.tripTitle}</small></button>)}</section>}</>}
    {undated > 0 && <small>{mix(h=>t('year.undated',{n:undated,at:h[0]}),undated)}</small>}
  </div>
}
export function Passport() {
  const params = useApp(s=>s.view.params), year = useApp(s=>s.view.year), ready = useApp(s=>!!s.data), tab = params.tab === 'year' || (!params.tab && year) ? 'year' : 'stamps'
  return <Sheet title={t('pp.title')} onClose={back} scrollKey={'passport-'+tab}><div className="k ps-pass">
    <Segmented items={[{id:'stamps',label:t('pp.stamps')},{id:'year',label:t('pp.yearTab')}]} value={tab} label={t('pp.area')} onChange={id=>amend({params:{...params,tab:id},...(id === 'stamps' && {year:undefined})})}/>
    {ready && (tab === 'year' ? <Year/> : <Stamps/>)}</div></Sheet>
}
