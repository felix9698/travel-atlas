import type { CSSProperties } from 'react'
import { CalendarDays, Heart, MapPin, Pencil, Trash2 } from 'lucide-react'
import type { Entry, Place, Trip } from '../../../shared/index.ts'
import { Pic } from '../../app/Pic.tsx'
import { atlas } from '../../app/atlas.ts'
import { dateText, momentKey, pinKeyOf } from '../../app/derive.ts'
import { amend, open, useApp, useLive } from '../../app/state.ts'
import { listed, regionText, t } from '../../app/i18n/index.ts'
import { removeRecord } from '../record/session.ts'
import { WeatherLine } from '../record/Weather.tsx'
import '../plan/kit.css'
import '../record/record.css'
import './entry.css'

const kindText = (kind:Entry['kind']) => kind === 'transit' ? t('kind.transit') : kind === 'note' ? t('kind.note') : ''
/** 기록 하나를 읽는 카드. 날짜·장소·여행 화면이 함께 쓴다. ids는 사진을 넘길 순서다. */
export function EntryCard({trip,entry,place,ids,color,show = 'place',lit}:{trip:Trip,entry:Entry,place?:Place,ids:string[],color?:string,show?:'place'|'date',lit?:boolean}) {
  const live = useLive(), key = place?.position && pinKeyOf(trip.id,place.id), at = useApp(s=>s.view.selection.pinKey) === key && !!key
  const view = (hash:string) => open({viewer:{ids,id:momentKey(trip.id,entry.id),hash}})
  const photos = [...entry.photos].sort((a,b)=>+(b.hash === entry.coverHash)-+(a.hash === entry.coverHash)), name = place?.name ?? t('entry.noPlace')
  return <article className="entry" data-entry={entry.id} data-lit={lit || undefined} data-kind={entry.kind} style={{'--y':color} as CSSProperties}>
    {photos.length > 0 && <div className="entry-photos" data-n={Math.min(photos.length,4)}>{photos.slice(0,4).map((p,i)=><button key={p.hash} type="button" onClick={()=>view(p.hash)} aria-label={t('entry.enlarge',{name:p.caption ?? name})}>
      <Pic hash={p.hash} variant={i ? 'thumb' : 'view'} alt={p.caption ?? t('photo.of',{name})}/>{i === 3 && photos.length > 4 && <b>+{photos.length-4}</b>}</button>)}</div>}
    <header><i/><h4>{show === 'date' ? dateText(entry.when.date) : name}</h4>{entry.favorite && <Heart className="love" aria-label={t('word.favorite')}/>}
      <small>{listed(entry.when.time,show === 'date' ? trip.title : place?.region && regionText(place.region),kindText(entry.kind))}</small></header>
    {entry.title && entry.title !== name && <h5>{entry.title}</h5>}
    {entry.text && <p>{entry.text}</p>}
    {entry.weather && <WeatherLine weather={entry.weather}/>}
    <nav>{key && <button type="button" aria-pressed={at} onClick={()=>{ amend({selection:{pinKey:key},...(entry.kind !== 'transit' && {momentId:momentKey(trip.id,entry.id)})}); atlas.place(place!.position!,11) }}><MapPin/>{t('entry.onMap')}</button>}
      {show === 'date' && entry.when.date.precision !== 'unknown' && <button type="button" onClick={()=>open({screen:'dates',params:{date:(entry.when.date as {value:string}).value,tripId:trip.id,entryId:entry.id}})}><CalendarDays/>{t('entry.thisDay')}</button>}
      <button type="button" disabled={!live} onClick={()=>open({screen:'add',params:{tripId:trip.id,entryId:entry.id}})}><Pencil/>{t('entry.edit')}</button>
      <button type="button" disabled={!live} className="icon-only" aria-label={t('record.delete')} title={t('record.delete')} onClick={()=>void removeRecord(live!,trip.id,entry.id)}><Trash2/></button></nav>
  </article>
}
