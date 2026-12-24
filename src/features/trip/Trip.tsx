import { useEffect, useMemo, type CSSProperties } from 'react'
import { ListOrdered, Pencil, Play, Plus, Route, Trash2 } from 'lucide-react'
import { summarize } from '../../../shared/index.ts'
import { Pic } from '../../app/Pic.tsx'
import { atlas } from '../../app/atlas.ts'
import { dateKey, dateText, momentKey, rangeText, tripRoute } from '../../app/derive.ts'
import { back, open, useApp, useLive } from '../../app/state.ts'
import { useYearColors } from '../../app/useYearColors.ts'
import { cut, listed, regionText, t } from '../../app/i18n/index.ts'
import { useLocale } from '../../i18n/index.ts'
import { Pill, Sheet } from '../../ui/index.ts'
import { removeDoc } from '../plan/data.ts'
import { Nothing } from '../plan/kit.tsx'
import { courseOf } from '../replay/logic.ts'
import { EntryCard } from './EntryCard.tsx'

const phases = {planning:()=>t('phase.planning'),active:()=>t('phase.active'),finished:()=>t('trip.finished'),cancelled:()=>t('trip.cancelled')}
export function TripScreen() {
  const {tripId,entryId} = useApp(s=>s.view.params), trip = useApp(s=>s.data?.trips.find(x=>x.id === tripId)), live = useLive(), {colorOf} = useYearColors()
  const facts = useMemo(()=>trip && summarize([trip]),[trip]), route = useMemo(()=>trip ? tripRoute(trip,trip.phase === 'planning' ? 'planned' : 'actual') : [],[trip])
  const locale = useLocale()
  // 사용자가 정한 순서를 지키며 같은 날이 이어지는 만큼 묶는다
  const days = useMemo(()=>{
    const out:{key:string,label:string,rows:NonNullable<typeof trip>['entries']}[] = []
    for (const e of trip?.entries ?? []) { const key = dateKey(e.when.date), last = out.at(-1); if (last && last.key === key) last.rows.push(e); else out.push({key,label:dateText(e.when.date),rows:[e]}) }
    return out
  },[trip,locale])
  useEffect(()=>{ if (entryId) requestAnimationFrame(()=>document.querySelector(`[data-entry="${entryId}"]`)?.scrollIntoView({block:'start'})) },[entryId])
  if (!trip) return <Sheet title={t('screen.trip')} onClose={back} scrollKey="trip"><div className="k"><Nothing title={t('trip.notFound')} meta={t('trip.notFoundMeta')}/></div></Sheet>
  const lead = trip.entries.find(e=>e.id === trip.coverEntryId && e.photos.length) ?? trip.entries.find(e=>e.favorite && e.photos.length) ?? trip.entries.find(e=>e.photos.length), cover = lead && (lead.coverHash ?? lead.photos[0].hash)
  const ids = trip.entries.map(e=>momentKey(trip.id,e.id)), year = +(dateKey(trip.start) || dateKey(trip.entries[0]?.when.date ?? {precision:'unknown'})).slice(0,4) || undefined, photos = trip.entries.reduce((n,e)=>n+e.photos.length,0)
  return <Sheet title={phases[trip.phase]()} onClose={back} scrollKey="trip" footer={<div style={{display:'flex',flexWrap:'wrap',gap:'6px 0'}}>
      {route.length > 0 && <Pill tone="fill" icon={<Route/>} onClick={()=>atlas.fit([route[0].from,...route.map(p=>p.to)])}>{t('trip.route')}</Pill>}
      {courseOf([trip],{tripId}).stops.length > 0 && <Pill tone="plain" icon={<Play/>} onClick={()=>open({screen:'replay',params:{tripId}})}>{t('screen.replay')}</Pill>}
      <Pill tone="plain" icon={<Plus/>} onClick={()=>open({screen:'add',params:{tripId}})}>{t('trip.addEntry')}</Pill>
      {trip.plan.length > 0 && <Pill tone="plain" icon={<ListOrdered/>} onClick={()=>open({screen:'plan',params:{tripId}})}>{t('word.itinerary')}</Pill>}</div>}>
    <div className="k" style={{'--y':colorOf(year)} as CSSProperties}>
      <div className="t-hero">{cover && <button type="button" aria-label={t('trip.coverLarge')} onClick={()=>open({viewer:{ids,id:momentKey(trip.id,lead!.id),hash:cover}})}><Pic hash={cover} variant="view" alt={t('trip.cover',{title:trip.title})}/></button>}
        <div><h3>{trip.title}</h3><small>{rangeText(trip.start,trip.end)}</small></div></div>
      {trip.tags.length > 0 && <div className="t-tags">{trip.tags.map(tag=><span key={tag}>#{tag}</span>)}</div>}
      <dl className="t-facts">{[[facts!.days.size,t('trip.days')],[trip.places.length,t('word.places')],[facts!.regions.size,t('word.regions')],[photos,t('word.photos')]].map(([n,l])=><div key={l}><dd><b>{n}</b></dd><dt>{l}</dt></div>)}</dl>
      {facts!.regions.size > 0 && <p className="dim">{listed(...[...facts!.regions].map(regionText))}</p>}
      {live && <div className="k-row"><Pill tone="plain" icon={<Pencil/>} onClick={()=>open({screen:'add',params:{tripId:trip.id,tab:'trip'}})}>{t('form.editTrip')}</Pill>
        <Pill tone="plain" icon={<Trash2/>} onClick={()=>void removeDoc(live,'trips',trip.id,trip.title).then(ok=>{ if (ok) back() })}>{t('trip.delete')}</Pill></div>}
      {days.length ? days.map((d,i)=><section key={d.key+i} className="t-day"><h4>{d.label}{d.key.length === 10 && <small>{cut(t('week.full',{day:new Date(d.key+'T00:00').getDay()}),t(`week.${new Date(d.key+'T00:00').getDay() as 0}`))}</small>}</h4>
        {d.rows.map(e=><EntryCard key={e.id} trip={trip} entry={e} place={trip.places.find(p=>p.id === e.placeId)} ids={ids} color={colorOf(+d.key.slice(0,4) || year)} lit={e.id === entryId}/>)}</section>)
        : <Nothing title={t('trip.empty')} meta={trip.phase === 'planning' ? t('trip.emptyMeta') : undefined}/>}
    </div>
  </Sheet>
}
