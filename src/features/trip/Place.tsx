import { useMemo } from 'react'
import { CalendarPlus, Columns2, Route } from 'lucide-react'
import { dateKey, momentKey } from '../../app/derive.ts'
import { allEntries, allMoments } from '../../app/model.ts'
import { back, open, selectRegion, useApp } from '../../app/state.ts'
import { useYearColors } from '../../app/useYearColors.ts'
import { cut, regionText, t } from '../../app/i18n/index.ts'
import { Pill, Sheet } from '../../ui/index.ts'
import { Nothing } from '../plan/kit.tsx'
import { EntryCard } from './EntryCard.tsx'
import { pairAt } from './pair.ts'

/** 핀 하나에 겹친 날들. 최근 것부터 읽는다. */
export function PlaceScreen() {
  const {tripId,placeId} = useApp(s=>s.view.params), at = useApp(s=>s.view.momentId), data = useApp(s=>s.data), {colorOf} = useYearColors()
  const trip = data?.trips.find(x=>x.id === tripId), place = trip?.places.find(p=>p.id === placeId)
  const rows = useMemo(()=>{
    const order = allMoments(data).filter(m=>m.tripId === tripId && m.place?.id === placeId)
    return [...order.reverse(),...trip?.entries.filter(e=>e.placeId === placeId && e.kind === 'transit').map(entry=>({id:momentKey(trip.id,entry.id),entry,year:+dateKey(entry.when.date).slice(0,4) || undefined})) ?? []]
  },[data,trip,tripId,placeId])
  const ids = rows.map(r=>r.id)
  const pair = useMemo(()=>pairAt(allEntries(data),tripId,placeId),[data,tripId,placeId])
  return <Sheet title={place?.name ?? t('place.records')} onClose={back} scrollKey="place"
    footer={place && <div className="k-row" style={{display:'flex',gap:8}}><Pill tone="fill" icon={<CalendarPlus/>} onClick={()=>open({screen:'add',params:{tripId,placeId}})}>{t('place.otherDay')}</Pill>
      <Pill tone="plain" icon={<Route/>} onClick={()=>open({screen:'trip',params:{tripId}})}>{t('place.trip')}</Pill></div>}>
    <div className="k">{place && <p className="dim">{place.region && <button type="button" style={{fontWeight:700,textDecoration:'underline',textUnderlineOffset:4}} onClick={()=>selectRegion(place.region!)}>{regionText(place.region)}</button>} {cut(t('place.tripEntries',{title:trip!.title,n:rows.length}),trip!.title,', 기록 ',rows.length)}</p>}
      {pair && <div><Pill tone="fill" icon={<Columns2/>} onClick={()=>open({screen:'compare',params:{a:pair[0].id,b:pair[1].id}})}>{t('screen.compare')}</Pill></div>}
      {trip && rows.length ? <div>{rows.map(r=><EntryCard key={r.id} trip={trip} entry={r.entry} place={place} ids={ids} color={colorOf(r.year)} show="date" lit={r.id === at}/>)}</div>
        : <Nothing title={t('place.empty')} meta={t('common.changedElsewhere')}/>}</div>
  </Sheet>
}
