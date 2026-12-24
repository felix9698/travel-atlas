import { useEffect, useMemo, useRef, type CSSProperties } from 'react'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { Pic } from '../../app/Pic.tsx'
import { byTime, calendarDay, dateKey, dateText, firstSentence, localDay, yearText, type Moment } from '../../app/derive.ts'
import { cut, t } from '../../app/i18n/index.ts'
import { allEntries } from '../../app/model.ts'
import { back, goScreen, open, showDay, useApp } from '../../app/state.ts'
import { useYearColors } from '../../app/useYearColors.ts'
import { formatDate, weekStart } from '../../i18n/index.ts'
import { Pill, Sheet } from '../../ui/index.ts'
import { Nothing } from '../plan/kit.tsx'
import { EntryCard } from '../trip/EntryCard.tsx'
import './dates.css'

const two = (n:number) => String(n).padStart(2,'0'), iso = (d:Date) => [d.getFullYear(),two(d.getMonth()+1),two(d.getDate())].join('-')
const shift = (day:string,n:number) => { const [y,m,d] = day.split('-').map(Number); return iso(new Date(y,m-1,d+n)) }
const week = () => ([0,1,2,3,4,5,6] as const).map(i=>(i+weekStart())%7 as typeof i)
/** 일을 모르는 기록 한 줄. 달력의 특정 날에 넣지 않는다. */
function Loose({title,rows}:{title:string,rows:Moment[]}) {
  if (!rows.length) return null
  return <section className="d-loose"><h4>{title}<small>{cut(t('dates.items',{n:rows.length}),rows.length)}</small></h4>{rows.map(m=><button key={m.id} type="button" data-loose={m.id} onClick={()=>open({screen:'trip',params:{tripId:m.tripId,entryId:m.entry.id}})}>
    <span className="r-mini">{m.cover && <Pic hash={m.cover} alt=""/>}</span><span><b>{m.place?.name ?? m.tripTitle}</b><small>{firstSentence(m.entry.text) || dateText(m.entry.when.date)}</small></span></button>)}</section>
}
export function Dates() {
  const params = useApp(s=>s.view.params), data = useApp(s=>s.data), {time,colors,colorOf} = useYearColors(), rows = allEntries(data), today = localDay()
  const {month,day} = calendarDay(rows,params,today)
  const go = (date:string) => showDay(date)
  const [y,mo] = month.split('-').map(Number), lead = (new Date(y,mo-1,1).getDay()-weekStart()+7)%7, head = formatDate({precision:'month',value:month}), count = new Date(y,mo,0).getDate()
  const byDay = useMemo(()=>{ const map = new Map<string,Moment[]>(); for (const m of rows) if (m.key.length === 10) map.set(m.key,[...map.get(m.key) ?? [],m]); return map },[rows])
  const list = useMemo(()=>[...day && byDay.get(day) || []].sort(byTime),[byDay,day]), ids = list.map(m=>m.id)
  const near = !!day && !list.length && [...byDay.keys()].reduce<string|undefined>((best,k)=>!best || Math.abs(Date.parse(k)-Date.parse(day)) < Math.abs(Date.parse(best)-Date.parse(day)) ? k : best,undefined)
  const years = Array.from({length:Math.max(time.last,y)-Math.min(time.first,y)+1},(_,i)=>Math.min(time.first,y)+i), most = Math.max(1,...years.map(v=>rows.filter(m=>m.year === v).length))
  const step = (n:number) => { const d = new Date(y,mo-1+n,1); go(iso(d).slice(0,7)) }
  const scale = useRef<HTMLDivElement>(null), grid = useRef<HTMLDivElement>(null)
  useEffect(()=>{ const on = scale.current?.querySelector<HTMLElement>('[aria-pressed=true]'); if (on) scale.current!.scrollLeft = on.offsetLeft-scale.current!.offsetWidth/2+on.offsetWidth/2 },[y])
  const trip = (id:string) => data!.trips.find(x=>x.id === id)!
  return <Sheet title={t('screen.dates')} onClose={back} scrollKey="dates" footer={<div style={{display:'flex'}}><Pill tone="fill" icon={<Plus/>} onClick={()=>goScreen('add')}>{day ? t('dates.write',{date:dateText({precision:'day',value:day})}) : t('dates.writeMonth')}</Pill></div>}>
    <div className="k d" style={{'--y':colorOf(y)} as CSSProperties}>
      <div ref={scale} className="d-years" role="group" aria-label={t('dates.year')}>{years.map(v=>{ const n = rows.filter(m=>m.year === v).length
        return <button key={v} type="button" aria-pressed={v === y} aria-label={t('dates.yearCount',{year:v,n})} style={{'--c':colors[v-time.first],'--h':n/most} as CSSProperties} onClick={()=>go(String(v))}><i data-none={!n || undefined}/><span>{v}</span></button> })}</div>
      <div className="d-month"><button type="button" className="icon" aria-label={t('dates.prevMonth')} onClick={()=>step(-1)}><ChevronLeft/></button><h3>{cut(head,y,'년 ',mo)}</h3><button type="button" className="icon" aria-label={t('dates.nextMonth')} onClick={()=>step(1)}><ChevronRight/></button></div>
      <div ref={grid} key={month} className="d-grid" role="grid" aria-label={head} onKeyDown={e=>{
        const n = {ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[e.key]
        if (!n) return
        e.preventDefault()
        const to = shift((e.target as HTMLElement).dataset.day ?? month+'-01',n)
        go(to)
        requestAnimationFrame(()=>requestAnimationFrame(()=>document.querySelector<HTMLElement>(`[data-day="${to}"]`)?.focus()))
      }}>{week().map(w=><span key={w} role="columnheader">{t(`week.${w}`)}</span>)}
        {Array.from({length:count},(_,i)=>{
          const key = `${month}-${two(i+1)}`, here = byDay.get(key) ?? [], cover = here.find(m=>m.cover && m.entry.favorite)?.cover ?? here.find(m=>m.cover)?.cover
          return <button key={key} type="button" role="gridcell" data-day={key} aria-selected={key === day} tabIndex={key === (day?.startsWith(month) ? day : month+'-01') ? 0 : -1} data-n={Math.min(here.length,4) || undefined} data-photo={!!cover || undefined} data-today={key === today || undefined}
            aria-label={here.length ? t('dates.cellCount',{day:i+1,n:here.length}) : t('dates.cell',{day:i+1})} style={i ? undefined : {gridColumnStart:lead+1}} onClick={()=>go(key)}>{cover && <Pic hash={cover} alt=""/>}<b>{i+1}</b>{here.length > 1 && <em>{here.length}</em>}</button>
        })}</div>
      <Loose title={t('dates.noDay',{month:mo})} rows={rows.filter(m=>m.key === month)}/>
      <section className="d-day" aria-label={t('dates.chosen')}><header><button type="button" className="icon r-tiny" aria-label={t('dates.prevDay')} disabled={!day} onClick={()=>go(shift(day!,-1))}><ChevronLeft/></button>
        <input className="k-input" type="date" aria-label={t('dates.goto')} value={day ?? ''} onChange={e=>{ if (/^(19|20|21)\d\d-\d\d-\d\d$/.test(e.target.value)) go(e.target.value) }}/>
        <button type="button" className="icon r-tiny" aria-label={t('dates.nextDay')} disabled={!day} onClick={()=>go(shift(day!,1))}><ChevronRight/></button></header>
        {list.length ? <div key={day}>{list.map(m=><EntryCard key={m.id} trip={trip(m.tripId)} entry={m.entry} place={m.place} ids={ids} color={colorOf(m.year)} lit={m === list.find(x=>x.entry.id === params.entryId && (!params.tripId || x.tripId === params.tripId))}/>)}
          {[...new Set(list.map(m=>m.tripId))].map(id=><Pill key={id} tone="plain" onClick={()=>open({screen:'trip',params:{tripId:id}})}>{cut(t('dates.wholeTrip',{title:trip(id).title}),trip(id).title)}</Pill>)}</div>
          : (day || !rows.some(m=>m.key === month)) && <Nothing title={day ? t('dates.emptyDay') : t('dates.emptyMonth')}>{near && <Pill tone="plain" onClick={()=>go(near)}>{cut(t('dates.near',{date:dateText({precision:'day',value:near})}),dateText({precision:'day',value:near}))}</Pill>}</Nothing>}</section>
      <Loose title={t('dates.noMonth',{year:y})} rows={rows.filter(m=>m.key === String(y))}/>
      <Loose title={t('dates.undated')} rows={rows.filter(m=>!dateKey(m.entry.when.date))}/>
    </div>
  </Sheet>
}
