import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from 'react'
import { ArrowLeft, ArrowRight, Check, CloudSun, Heart, ImagePlus, MapPin, MapPinPlus, RotateCw, Square, Star, Trash2, TriangleAlert, X } from 'lucide-react'
import type { DateValue, Entry, GeoResult, Language, Photo, Place, Trip } from '../../../shared/index.ts'
import { Pic } from '../../app/Pic.tsx'
import { atlas } from '../../app/atlas.ts'
import { dateKey, dateText, rangeText } from '../../app/derive.ts'
import { askedIn, cut, listed, regionText, t } from '../../app/i18n/index.ts'
import { amend, back, load, open, pickPoint, set, useApp, useLive } from '../../app/state.ts'
import { getLanguage, getLocale, messageOf, read, useLanguage, useLocale } from '../../i18n/index.ts'
import { Pill, Sheet, useLayer } from '../../ui/index.ts'
import { useAsk, useCatalog } from '../plan/data.ts'
import { Busy, Chips, Combo, Field, Say, useFlip } from '../plan/kit.tsx'
import { Tag } from '../plan/pickers.tsx'
import { backward, dateOf, entryOf, pinned, placeOf, spanOf, titleOf, withEntry, withPlace, withTrip } from './form.ts'
import { changes, nameOf, offset, TRIP, type Change, type Side } from './merge.ts'
import { addFiles, answer, begin, chooseMine, current, discard, dropDraft, dropJob, edit, editEntry, editPlace, fetchWeather, flush, getDesk, haltJobs, keepMine, leave, nameless, recover, removeHere, reopen, reopens, retryJob, save, setTrip, suggestFor, unclash, useDesk, type Job } from './session.ts'
import { Groups, Take } from './Groups.tsx'
import { WeatherLine } from './Weather.tsx'
import './record.css'

const clock = (at:number|string) => new Date(at).toLocaleTimeString(getLocale(),{hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
const when = (at:string) => new Date(at).toLocaleString(getLocale(),{month:'long',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
type Precision = DateValue['precision']

const fine:Record<Precision,number> = {unknown:0,year:1,month:2,day:3}
/** 날짜와 정밀도. 덜 쓴 날짜는 미정으로 두고, 모르는 일·월을 채워 넣지 않는다. 더 자세히 고르기로 하면 고를 때까지 아는 만큼을 지킨다. */
export function DateField({name,value,onChange,label,none = t('form.unknown')}:{name:string,value:DateValue,onChange:(d:DateValue)=>void,label:string,none?:string}) {
  const [want,setWant] = useState<Precision>(value.precision === 'unknown' ? 'day' : value.precision), [year,setYear] = useState('')
  const key = dateKey(value), kind = value.precision === 'unknown' || fine[want] > fine[value.precision] ? want : value.precision, part = kind !== value.precision && value.precision !== 'unknown'
  const turn = (p:Precision) => { setWant(p); setYear(key.slice(0,4)); if (fine[p] <= fine[value.precision] || value.precision === 'unknown') onChange(p === 'unknown' ? {precision:p} : dateOf(p === 'year' ? key.slice(0,4) : p === 'month' ? key.slice(0,7) : key.slice(0,10))) }
  return <Field label={label} group hint={part ? t('form.onlyKnown',{date:dateText(value)}) : undefined}><Chips label={t('form.precision',{label})} items={[{id:'day',label:t('form.day')},{id:'month',label:t('form.month')},{id:'year',label:t('form.year')},{id:'unknown',label:none}]} value={[kind]} onPick={turn}/>
    {kind === 'day' && <input name={name} className="k-input" type="date" aria-label={label} min="1900-01-01" max="2199-12-31" value={value.precision === 'day' ? value.value : ''} onChange={e=>{ if (e.target.value || !part) onChange(dateOf(e.target.value)) }}/>}
    {kind === 'month' && <input name={name} className="k-input" type="month" aria-label={label} value={value.precision === 'month' ? value.value : ''} onChange={e=>{ if (e.target.value || !part) onChange(dateOf(e.target.value)) }}/>}
    {kind === 'year' && <input name={name} className="k-input" inputMode="numeric" maxLength={4} placeholder={t('form.yearExample')} aria-label={t('form.yearOf',{label})} value={value.precision === 'year' ? value.value : year}
      onChange={e=>{ const digits = e.target.value.replace(/\D/g,''); setYear(digits); onChange(dateOf(digits)) }}/>}</Field>
}

/** 장소 이름을 찾거나 적는다. 이 여행 → 다른 여행 → 내장 지명 순이고, 밖에서 찾기는 누를 때만 한다. */
function PlaceField({trip,entry,place}:{trip:Trip,entry:Entry,place?:Place}) {
  const catalog = useCatalog(), live = useLive(), trips = useApp(s=>s.data?.trips), noMap = useApp(s=>s.detail?.state === 'noWebGL' || s.detail?.state === 'dead'), language = useLanguage()
  // 밖에서 찾기는 누른 순간의 언어로 묻는다. 언어만 바꾸면 다시 묻지 않는다.
  const [query,setQuery] = useState(''), [far,setFar] = useState<{query:string,language:Language}|null>(null), [hint,setHint] = useState(''), q = query.trim()
  const asked = useAsk<GeoResult[]>(far && far.query === q && `geo:${far.language}:${far.query}`,live && (signal=>live.api.geo.search({query:far!.query,language:far!.language,count:8},signal)))
  useEffect(()=>{ let on = true; if (!place?.name && (place?.position || place?.region)) void nameless().then(f=>{ if (on) setHint(f(place)) }); else setHint(''); return () => { on = false } },[place,language])
  const rows = useMemo(()=>{
    if (!q) return []
    const has = (p:Place) => p.name.replace(/\s/g,'').includes(q.replace(/\s/g,'')), seen = new Set<string>()
    const own = trip.places.filter(p=>p.name && has(p)), others = (trips ?? []).filter(x=>x.id !== trip.id).flatMap(x=>x.places).filter(p=>has(p) && !seen.has(p.name+p.region) && seen.add(p.name+p.region)).slice(0,5)
    const geo = (r:GeoResult) => ({name:r.name,region:r.region,zone:r.zone,...(r.kind !== 'country' && {position:{...r.point,precision:'city' as const,source:'search' as const}})})
    return [
      ...own.map(p=>({id:p.id,label:p.name,meta:t('place.thisTrip'),use:()=>editEntry({placeId:p.id}),at:p.position})),
      ...others.map(p=>({id:p.id,label:p.name,meta:p.region && t('place.otherTrip',{region:regionText(p.region)}),use:()=>swap({name:p.name,region:p.region,position:p.position,zone:p.zone}),at:p.position})),
      ...[...catalog?.searchLocalPlaces(q,7,language) ?? [],...asked.data ?? []].map((r,i)=>({id:r.sourceId+i,label:r.name,meta:r.kind === 'country' ? t('word.country') : listed(r.admin,r.region && regionText(r.region)),use:()=>swap(geo(r)),at:r.kind === 'country' ? undefined : r.point})),
      {id:'typed',label:q,meta:place?.position ? t('place.nameOnly') : t('place.useName'),use:()=>editPlace({name:q}),at:undefined}
    ]
  },[q,trip,trips,catalog,asked.data,place,language])
  // 다른 곳을 고르면 새 장소로 바꾼다. 같은 장소를 쓰는 다른 기록은 건드리지 않는다.
  const swap = (p:Omit<Place,'id'>) => edit(s=>{ const i = current(s)!; return withTrip(s,i.tripId,x=>withPlace(withEntry(x,i.entryId,{placeId:undefined}),i.entryId,Object.fromEntries(Object.entries(p).filter(([,v])=>v !== undefined)))) })
  const shared = place ? trip.entries.filter(e=>e.placeId === place.id && e.id !== entry.id).length : 0
  return <Field label={t('place.where')} group hint={shared ? t('place.shared',{n:shared}) : !place || (!place.name && !place.position && !place.region) ? t('place.blank') : undefined}>
    <Combo label={t('place.find')} value={place?.name ?? ''} placeholder={hint || t('place.example')} options={rows} onQuery={text=>{ setQuery(text); if (text.trim() !== far?.query) setFar(null) }}
      onPick={id=>{ const r = rows.find(x=>x.id === id); r?.use(); if (r?.at) atlas.place(r.at,9) }}
      footer={()=>live && (asked.phase === 'done' ? <p>{asked.empty ? t('command.noOnline') : listed('Open-Meteo','GeoNames',askedIn(far?.language))}</p> : asked.phase === 'fail' ? <p>{messageOf(asked.error!)}</p>
        : <Pill tone="plain" state={asked.phase === 'busy' ? 'busy' : 'idle'} onPointerDown={e=>e.preventDefault()} onClick={()=>setFar({query:q,language:getLanguage()})}>{t('place.online')}</Pill>)}/>
    {(place?.position || place?.name || place?.region) && <div className="r-where">
      <select className="k-input" aria-label={t('word.regions')} value={place.region ?? ''} onChange={e=>editPlace({region:e.target.value || undefined})}><option value="">{t('place.noCountry')}</option>
        {place.region && !catalog && <option value={place.region}>{regionText(place.region)}</option>}
        {catalog && [...catalog.countries].map(c=>[c.cca2,regionText(c.cca2)]).sort((a,b)=>language === 'ko' ? a[1] < b[1] ? -1 : 1 : a[1].localeCompare(b[1],getLocale())).map(([c,n])=><option key={c} value={c}>{n}</option>)}</select>
      {place.position && <select className="k-input" aria-label={t('place.precision')} value={place.position.precision} onChange={e=>editPlace({position:{...place.position!,precision:e.target.value as 'exact'}})}>
        <option value="exact">{t('place.exact')}</option><option value="approximate">{t('place.approx')}</option><option value="city">{t('place.city')}</option></select>}</div>}
    <div className="k-row">{!noMap && <Pill tone="plain" icon={<MapPinPlus/>} onClick={()=>pickPoint()}>{place?.position ? t('place.repin') : t('place.pin')}</Pill>}
      {place?.position ? <><small><MapPin/>{place.position.lat.toFixed(4)}, {place.position.lng.toFixed(4)}</small><button type="button" className="icon r-tiny" aria-label={t('place.unpin')} title={t('place.unpin')} onClick={()=>editPlace({position:undefined})}><X/></button></>
        : place?.region && <small>{t('place.regionOnly',{region:regionText(place.region)})}</small>}</div>
  </Field>
}

const stageText = (stage:Job['stage']) => stage === 'failed' ? '' : t(`job.${stage}`)
function Preview({file}:{file:File}) {
  const [url,setUrl] = useState('')
  useEffect(()=>{ const u = URL.createObjectURL(file); setUrl(u); return () => URL.revokeObjectURL(u) },[file])
  return url ? <img src={url} alt="" onError={e=>{ e.currentTarget.style.visibility = 'hidden' }}/> : null
}
export function Jobs() {
  const jobs = useDesk(d=>d.jobs)
  if (!jobs.length) return null
  const done = jobs.filter(j=>j.stage === 'done').length, failed = jobs.filter(j=>j.stage === 'failed').length, left = jobs.length-done-failed
  return <section className="r-jobs" aria-label={t('job.label')} aria-live="polite"><header><b>{left ? t('job.progress',{n:jobs.length,done}) : t('job.failed',{n:failed})}</b>
    {left > 1 && <Pill tone="plain" icon={<Square/>} onClick={haltJobs}>{t('job.stop')}</Pill>}</header>
    <i className="r-bar"><i style={{transform:`scaleX(${jobs.length ? done/jobs.length : 0})`}}/></i>
    <ul>{jobs.filter(j=>j.stage !== 'done').slice(0,6).map(j=><li key={j.id} data-stage={j.stage}><span className="r-mini">{j.stage !== 'wait' && <Preview file={j.file}/>}</span><span><b>{j.file.name}</b><small>{j.error?.() ?? stageText(j.stage)}</small></span>
      {j.stage === 'failed' && <><Pill tone="plain" icon={<RotateCw/>} onClick={()=>retryJob(j.id)}>{t('job.again')}</Pill><button type="button" className="icon r-tiny" aria-label={t('job.drop',{name:j.file.name})} onClick={()=>dropJob(j.id)}><X/></button></>}</li>)}</ul>
    {left > 6 && <small>{t('job.more',{n:jobs.length-done-6})}</small>}</section>
}
const GPS = 'travel:gps-notice'
function Photos({entry}:{entry:Entry}) {
  const live = useLive(), from = useApp(s=>s.view.params.from), input = useRef<HTMLInputElement>(null), [at,setAt] = useState<string>(), [drag,setDrag] = useState<string>()
  const suggest = useDesk(d=>suggestFor(d,entry)), jobs = useDesk(d=>d.jobs.length), {photos} = entry, chosen = photos.find(p=>p.hash === at), cover = entry.coverHash ?? photos[0]?.hash
  const [told,setTold] = useState(()=>!!localStorage.getItem(GPS))
  const flip = useFlip(photos.map(p=>p.hash).join())
  // "사진으로 시작"을 누른 손길이 아직 살아 있을 때만 파일 창이 열린다. 막히면 버튼이 남는다.
  useEffect(()=>{ if (from === 'photos' && live && !photos.length && navigator.userActivation?.isActive && !getDesk().jobs.length) input.current?.click() },[])
  const move = (hash:string,to:number) => { const rest = photos.filter(p=>p.hash !== hash); rest.splice(Math.max(0,Math.min(rest.length,to)),0,photos.find(p=>p.hash === hash)!); editEntry({photos:rest}) }
  const over = (e:DragEvent,hash:string) => { if (!drag) return; e.preventDefault(); e.stopPropagation(); if (drag !== hash) move(drag,photos.findIndex(p=>p.hash === hash)) }
  return <section className="r-photos" aria-label={t('word.photos')}>
    <div ref={flip} className="r-grid" data-n={Math.min(photos.length,5)}>
      {photos.map((p,i)=><button key={p.hash} type="button" data-flip={p.hash} data-hash={p.hash} aria-pressed={p.hash === at} aria-label={t(p.hash === cover ? 'pics.nthCover' : 'pics.nth',{n:i+1,name:p.caption ?? p.originalName})} draggable
        onDragStart={e=>{ setDrag(p.hash); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-photo',p.hash) }} onDragOver={e=>over(e,p.hash)} onDrop={e=>e.preventDefault()} onDragEnd={()=>setDrag(undefined)} data-drag={drag === p.hash || undefined}
        onClick={()=>setAt(at === p.hash ? undefined : p.hash)} onKeyDown={e=>{ const d = e.altKey && {ArrowLeft:-1,ArrowRight:1}[e.key]; if (d) { e.preventDefault(); move(p.hash,i+d) } }}>
        <Pic hash={p.hash} variant={i ? 'thumb' : 'view'} alt={p.caption ?? p.originalName}/>{p.hash === cover && photos.length > 1 && <Star className="r-cover" aria-hidden/>}</button>)}
      <button type="button" className="r-drop" onClick={()=>input.current?.click()} disabled={!live}><ImagePlus/><span>{photos.length ? t('pics.more') : t('pics.add')}</span>{!photos.length && <small>{t('pics.drag')}</small>}</button>
    </div>
    <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,.heic" multiple hidden onChange={e=>{ addFiles([...e.target.files ?? []]); e.target.value = '' }}/>
    {chosen && <div className="r-photo-edit"><input className="k-input" aria-label={t('pics.caption')} placeholder={t('pics.caption')} value={chosen.caption ?? ''} onChange={e=>editEntry({photos:photos.map(p=>p.hash === at ? {...p,caption:e.target.value || undefined} as Photo : p)})}/>
      <div className="k-row"><button type="button" className="icon r-tiny" aria-label={t('pics.forward')} disabled={photos[0] === chosen} onClick={()=>move(at!,photos.indexOf(chosen)-1)}><ArrowLeft/></button>
        <button type="button" className="icon r-tiny" aria-label={t('pics.backward')} disabled={photos.at(-1) === chosen} onClick={()=>move(at!,photos.indexOf(chosen)+1)}><ArrowRight/></button>
        <Pill tone="plain" icon={<Star/>} disabled={at === cover} onClick={()=>editEntry({coverHash:at})}>{at === cover ? t('pics.isCover') : t('pics.toCover')}</Pill>
        <Pill tone="plain" icon={<Trash2/>} onClick={()=>{ editEntry({photos:photos.filter(p=>p.hash !== at),...(entry.coverHash === at && {coverHash:undefined})}); setAt(undefined) }}>{t('pics.remove')}</Pill></div></div>}
    <Jobs/>
    {live && !told && (jobs > 0 || photos.length > 0) && <Say title={t('pics.gps')} meta={t('pics.gpsMeta')}><Pill tone="plain" onClick={()=>{ localStorage.setItem(GPS,'1'); setTold(true) }}>{t('pics.ok')}</Pill></Say>}
    {suggest?.when && <div className="r-suggest"><span>{t('pics.takenAt')}<b>{dateText(suggest.when.date)} {suggest.when.time} <small>{offset(suggest.when.offsetMinutes)}</small></b></span><Pill tone="fill" onClick={()=>answer('when',true)}>{t('pics.useDate')}</Pill><Pill tone="plain" onClick={()=>answer('when',false)}>{t('pics.ignore')}</Pill></div>}
    {suggest?.position && <div className="r-suggest"><span>{t('pics.takenWhere')}<b>{suggest.position.lat.toFixed(4)}, {suggest.position.lng.toFixed(4)}</b></span><Pill tone="fill" onClick={()=>answer('position',true)}>{t('pics.usePlace')}</Pill><Pill tone="plain" onClick={()=>answer('position',false)}>{t('pics.ignore')}</Pill></div>}
  </section>
}

function Tags({trip}:{trip:Trip}) {
  const [text,setText] = useState('')
  const add = () => { const tag = text.replace(/[#,]/g,'').trim(); setText(''); if (tag && !trip.tags.includes(tag)) edit(s=>withTrip(s,trip.id,x=>({...x,tags:[...x.tags,tag]}))) }
  return <Field label={t('form.tags')} group><div className="r-tags">{trip.tags.map(tag=><Tag key={tag} label={tag} onRemove={()=>edit(s=>withTrip(s,trip.id,x=>({...x,tags:x.tags.filter(y=>y !== tag)})))}>{tag}</Tag>)}
    <input className="k-input" aria-label={t('form.addTag')} placeholder={t('form.tagHint')} value={text} onChange={e=>setText(e.target.value)} onBlur={add}
      onKeyDown={e=>{ if (!e.nativeEvent.isComposing && e.keyCode !== 229 && (e.key === 'Enter' || e.key === ',')) { e.preventDefault(); add() } }}/></div></Field>
}
function TripField({trip,entry}:{trip:Trip,entry:Entry}) {
  const trips = useApp(s=>s.data?.trips), docs = useDesk(d=>d.session!.docs), item = useDesk(d=>current(d.session!)!), saving = useDesk(d=>d.saving), doc = docs[trip.id], drafts = Object.values(docs).filter(d=>!d.base)
  const list = useMemo(()=>[...trips ?? []].sort((a,b)=>dateKey(a.start) < dateKey(b.start) ? 1 : -1),[trips]), span = spanOf(trip)
  const grows = doc.base && (dateKey(span.start) !== dateKey(trip.start) || dateKey(span.end) !== dateKey(trip.end))
  // 전에 끝이 시작보다 이르게 저장된 여행은 여기서 바로 고친다. 날짜를 치는 중에 칸이 사라지지 않게 한 번 보이면 둔다.
  const twisted = useRef(false); if (backward(span)) twisted.current = true
  return <><Field label={t('form.whichTrip')} group hint={grows ? t('form.grows',{range:rangeText(span.start,span.end)}) : undefined}>
    {item.fresh ? <select className="k-input" aria-label={t('form.pickTrip')} disabled={saving} value={doc.base ? trip.id : drafts.length > 1 ? trip.id : 'new'} onChange={e=>setTrip(e.target.value === 'new' ? undefined : e.target.value)}>
      {drafts.length > 1 ? drafts.map((d,i)=><option key={d.trip.id} value={d.trip.id}>{d.trip.title ? t('record.newTripNamed',{n:i+1,title:d.trip.title}) : t('record.newTripN',{n:i+1})}</option>) : <option value="new">{t('record.newTrip')}</option>}
      {list.map(p=><option key={p.id} value={p.id}>{listed(p.title,dateText(p.start))}</option>)}</select>
      : <div className="k-row"><b className="grow">{trip.title}</b><Pill tone="plain" onClick={()=>{ void flush(); open({screen:'add',params:{tripId:trip.id,tab:'trip'}}) }}>{t('form.editTrip')}</Pill></div>}
    {!doc.base && <input className="k-input" aria-label={t('word.tripName')} placeholder={entry && titleOf(trip)} value={trip.title} onChange={e=>edit(s=>withTrip(s,trip.id,x=>({...x,title:e.target.value})))}/>}
  </Field>{twisted.current && <TripDates trip={trip}/>}</>
}
const TripDates = ({trip}:{trip:Trip}) => { const put = (patch:Partial<Trip>) => edit(s=>withTrip(s,trip.id,x=>({...x,...patch}))); return <><DateField name="start" label={t('form.start')} value={trip.start} onChange={start=>put({start})}/><DateField name="end" label={t('form.end')} value={trip.end} onChange={end=>put({end})}/></> }
const modes = () => (['flight','rail','road','walk','ship','other'] as const).map(id=>({id,label:t(`mode.${id}`)}))

function Weather({entry,place}:{entry:Entry,place?:Place}) {
  const live = useLive(), pin = pinned(entry,place), [state,setState] = useState<'idle'|'busy'>('idle'), [error,setError] = useState<(()=>string)|undefined>()
  const past = pin && pin.day < new Date().toLocaleDateString('sv')
  if (!pin || !past) return null
  const w = entry.weather, fits = w && w.day.day === pin.day && w.point.lng === pin.point.lng && w.point.lat === pin.point.lat
  if (fits) return <div className="k-row"><WeatherLine weather={w}/><button type="button" className="icon r-tiny" aria-label={t('weather.remove')} onClick={()=>editEntry({weather:undefined})}><X/></button></div>
  return <div className="k-row"><Pill tone="plain" icon={<CloudSun/>} state={state} disabled={!live} onClick={async()=>{
    setState('busy'); setError(undefined)
    const why = await fetchWeather()
    setError(()=>why); setState('idle')
  }}>{t('weather.get')}</Pill>{error && <small role="alert">{t('weather.noEffect',{error:error()})}</small>}</div>
}

/** 기록 하나의 양식 */
function EntryForm({trip,entry,place}:{trip:Trip,entry:Entry,place?:Place}) {
  const kind = entry.kind, visit = kind !== 'note'
  return <>
    <Photos entry={entry}/>
    <label className="r-text"><span className="k-sr">{t('word.text')}</span><textarea name="text" aria-label={t('word.text')} placeholder={t('form.textHint')} value={entry.text} onChange={e=>editEntry({text:e.target.value})}/></label>
    <PlaceField trip={trip} entry={entry} place={place}/>
    <DateField name="when" label={t('form.when')} value={entry.when.date} onChange={date=>editEntry({when:{...entry.when,date,...(date.precision !== 'day' && {time:undefined})}})}/>
    {entry.when.date.precision === 'day' && <Field label={t('form.time')}><input className="k-input" type="time" name="time" value={entry.when.time ?? ''} onChange={e=>editEntry({when:{...entry.when,time:e.target.value || undefined}})}/></Field>}
    <Weather entry={entry} place={place}/>
    <TripField trip={trip} entry={entry}/>
    <Tags trip={trip}/>
    <Field label={t('form.title')}><input name="title" className="k-input" value={entry.title ?? ''} onChange={e=>editEntry({title:e.target.value || undefined})}/></Field>
    <Field label={t('form.what')} group hint={kind === 'transit' ? t('form.transitHint') : undefined}><Chips label={t('form.kind')} items={[{id:'visit',label:t('kind.visit')},{id:'transit',label:t('kind.transit')},{id:'note',label:t('kind.note')}]} value={[kind]} onPick={k=>editEntry({kind:k})}/></Field>
    {visit && <Field label={t('form.how')} group><Chips label={t('diff.mode')} items={modes()} value={entry.inboundMode ? [entry.inboundMode] : []} onPick={m=>editEntry({inboundMode:entry.inboundMode === m ? undefined : m})}/></Field>}
  </>
}
/** 여행 정보만 고치는 양식 */
function TripForm({trip}:{trip:Trip}) {
  const put = (patch:Partial<Trip>) => edit(s=>withTrip(s,trip.id,x=>({...x,...patch}))), pics = trip.entries.filter(e=>e.photos.length)
  return <><Field label={t('word.tripName')}><input name="trip" className="k-input" value={trip.title} onChange={e=>put({title:e.target.value})}/></Field>
    <TripDates trip={trip}/>
    <Field label={t('word.status')} group><Chips label={t('form.tripStatus')} items={[{id:'planning',label:t('phase.planning')},{id:'active',label:t('phase.active')},{id:'finished',label:t('phase.finished')},{id:'cancelled',label:t('phase.cancelled')}]} value={[trip.phase]} onPick={phase=>put({phase})}/></Field>
    <Tags trip={trip}/>
    {pics.length > 0 && <Field label={t('form.tripCover')} group><div className="r-covers">{pics.map(e=><button key={e.id} type="button" aria-pressed={trip.coverEntryId === e.id} aria-label={placeOf(trip,e)?.name ?? dateText(e.when.date)} onClick={()=>put({coverEntryId:trip.coverEntryId === e.id ? undefined : e.id})}><Pic hash={e.coverHash ?? e.photos[0].hash} alt=""/></button>)}</div></Field>}
  </>
}

function SideView({side}:{side:Side}) {
  return <dd>{side.photos?.length ? <span className="r-clash-pics">{side.photos.map(p=><figure key={p.hash}><Pic hash={p.hash} alt=""/><figcaption>{p.caption || p.originalName}</figcaption></figure>)}</span> : side.text}</dd>
}
/** 두 판을 나란히. rows에 있는 것만 바뀌고, 없는 것은 바뀌지 않는다. */
function Versions({rows,time,mine = t('clash.mineSaved')}:{rows:readonly Change[],time:string,mine?:string}) {
  const groups = [...new Set(rows.map(r=>r.who))]
  const card = (name:string,small:string,of:(c:Change)=>Side,own?:boolean) => <div className="r-version" data-mine={own || undefined}><h4>{name}</h4><small>{small}</small>
    {groups.map(who=><section key={who}><h5>{who}</h5><dl>{rows.filter(r=>r.who === who).map(r=><div key={r.id} data-diff><dt>{r.label}</dt><SideView side={of(r)}/></div>)}</dl></section>)}</div>
  return <div className="r-versions">{card(t('clash.saved'),time,r=>r.now)}{card(mine,t('clash.below'),r=>r.next,true)}</div>
}
/** 다른 창과 겹쳤을 때: 실제로 바뀔 것을 모두 나란히 보고 고른다. 보이는 것이 그대로 저장된다. */
function Clash() {
  const clash = useDesk(d=>d.clash)!, session = useDesk(d=>d.session)!, saving = useDesk(d=>d.saving), failed = useDesk(d=>d.failed), root = useRef<HTMLDivElement>(null)
  useLayer(root,unclash,'[data-first]')
  // 양식에서 내려 둔 자리에 열려도 무슨 일인지부터 보이게 한다
  useLayoutEffect(()=>{ root.current!.closest('.sheet-body')!.scrollTop = 0 },[])
  const {now,next,choose,remove} = clash, mine = session.docs[clash.tripId].trip, state = saving ? 'busy' : 'idle', time = now ? when(now.updatedAt) : ''
  const locale = useLocale(), rows = useMemo(()=>now && next ? changes(now.data,next) : [],[now,next,locale])
  const title = remove ? t('clash.deleting') : now ? t('clash.savedFirst') : t('clash.tripGone')
  const own = () => session.items.filter(i=>i.tripId === clash.tripId).map(i=>mine.entries.find(e=>e.id === i.entryId)).filter(e=>!!e)
  const unit = (id:string):Change[] => { const c = now!.data, full = id === TRIP ? {...mine,entries:c.entries,places:c.places,plan:c.plan} : (() => { const e = mine.entries.find(x=>x.id === id)!, p = placeOf(mine,e); return {...c,entries:c.entries.some(x=>x.id === id) ? c.entries.map(x=>x.id === id ? e : x) : [...c.entries,e],places:p ? [...c.places.filter(x=>x.id !== p.id),p] : c.places} })(); return changes(c,full).filter(r=>!r.id.endsWith('order')) }
  return <div ref={root} className="k r-clash" role="alertdialog" aria-label={title}><Say tone="warn" icon={<TriangleAlert/>} title={title} meta={remove ? t('clash.notDeleted') : choose ? t('clash.noBase') : t('clash.untouched')}/>
    {failed && <p className="r-clash-fail" role="alert">{read(failed.message)}</p>}
    {choose && now ? <>{choose.ids.map((id,i)=>{ const on = choose.mine.has(id), e = mine.entries.find(x=>x.id === id)
        return <section key={id} className="r-unit" data-on={on || undefined}><header><b>{id === TRIP ? t('clash.tripInfo') : nameOf(mine,e!)}</b><Pill tone={on ? 'fill' : 'plain'} data-first={i ? undefined : ''} aria-pressed={on} onClick={()=>void chooseMine(id)}>{on ? t('clash.useSaved') : t('clash.useMine')}</Pill></header><Versions rows={unit(id)} time={time} mine={t('clash.myDraft')}/></section> })}
        {now.data.entries.some(e=>!mine.entries.some(x=>x.id === e.id)) && <small>{t('clash.others',{n:now.data.entries.filter(e=>!mine.entries.some(x=>x.id === e.id)).length})}</small>}</>
      : remove ? <p>{next ? t('clash.deleteOnly',{name:nameOf(now!.data,now!.data.entries.find(e=>e.id === remove)!)}) : t('clash.deleteTrip')}</p>
      : now ? rows.length ? <Versions rows={rows} time={time}/> : <p>{t('clash.nothingLeft')}</p>
      : <div className="r-version" data-mine><h4>{t('clash.mine')}</h4><small>{mine.title}</small>{own().map(e=><section key={e.id}><h5>{nameOf(mine,e)}</h5><p>{e.text}</p><small>{t('common.photosCount',{n:e.photos.length})}</small></section>)}</div>}
    <div className="r-choose"><Pill tone="fill" data-first={choose ? undefined : ''} state={state} disabled={!!choose && !choose.mine.size} onClick={()=>void keepMine()}>{remove ? t('clash.deleteEntry') : choose ? t('clash.saveChosen') : t('clash.saveMine')}</Pill>
      {!remove && <small>{!now ? t('clash.recreate') : choose ? t('clash.chosenOnly') : t('clash.shownOnly')}</small>}
      {remove ? <Pill tone="plain" onClick={unclash}>{t('clash.keep')}</Pill> : <><Pill tone="plain" onClick={()=>void reopen()}>{reopens(clash,session) ? t('clash.reopen') : t('clash.closeUnsaved')}</Pill><small>{t('clash.inDraft')}</small><Pill tone="plain" onClick={unclash}>{t('clash.continue')}</Pill></>}</div></div>
}
/** 그림만 있는 단추의 이름과 도움말 */
const named = (text:string) => ({'aria-label':text,title:text})
function Drafts() {
  const drafts = useDesk(d=>d.drafts), clean = useDesk(d=>d.draft === 'none'), [all,showAll] = useState(false)
  const sets = useMemo(()=>[...new Set(drafts.map(d=>d.windowId))].map(id=>drafts.filter(d=>d.windowId === id)),[drafts])
  if (!sets.length || !clean) return null
  return <section className="r-drafts" aria-label={t('draft.list')}><h4>{t('draft.list')}</h4>{(all ? sets : sets.slice(0,4)).map(([d,...more])=><div key={d.windowId} className="k-row"><span className="grow"><b>{more.length ? t('draft.andMore',{title:d.title || t('draft.noTitle'),n:more.length}) : d.title || t('draft.noTitle')}</b><small>{cut(t('draft.until',{time:when(d.updatedAt)}),when(d.updatedAt))}</small></span>
    <Pill tone="fill" onClick={()=>void recover(d.windowId)}>{t('draft.resume')}</Pill><button type="button" className="icon r-tiny" {...named(more.length ? t('draft.dropAll',{n:more.length+1}) : t('draft.drop'))} onClick={()=>void dropDraft(d.windowId)}><Trash2/></button></div>)}
    {sets.length > 4 && !all && <Pill tone="plain" onClick={()=>showAll(true)}>{t('draft.more',{n:sets.length-4})}</Pill>}</section>
}
/** 여러 기록을 한꺼번에 고칠 때의 넘김 띠 */
function Reel() {
  const session = useDesk(d=>d.session)!
  if (session.items.length < 2) return null
  return <div className="r-reel" role="tablist" aria-label={t('record.reel')}>{session.items.map((i,n)=>{
    const e = entryOf(session,i), p = placeOf(session.docs[i.tripId].trip,e), hash = e.coverHash ?? e.photos[0]?.hash
    return <button key={i.entryId} type="button" role="tab" aria-selected={n === session.at} onClick={()=>{ edit(s=>({...s,at:n})); if (p?.position) atlas.reveal(p.position) }}><span className="r-mini">{hash && <Pic hash={hash} alt=""/>}</span><b>{p?.name || t('record.nth',{n:n+1})}</b><small>{dateText(e.when.date)}</small></button>
  })}</div>
}

export function Record() {
  const params = useApp(s=>s.view.params), live = useLive(), files = useApp(s=>s.files), demo = !live, os = useApp(s=>s.runtime?.platform)
  const data = useApp(s=>s.data), error = useApp(s=>s.error)
  useLayoutEffect(()=>{ begin(params,live) },[params,live,data])
  useEffect(()=>leave,[])
  const session = useDesk(d=>d.session), groups = useDesk(d=>d.groups), clash = useDesk(d=>d.clash), missing = useDesk(d=>d.missing), saving = useDesk(d=>d.saving), removing = useDesk(d=>d.removing), failed = useDesk(d=>d.failed)
  const draft = useDesk(d=>d.draft), draftAt = useDesk(d=>d.draftAt), busy = useDesk(d=>d.jobs.some(j=>j.stage !== 'failed' && j.stage !== 'done'))
  useEffect(()=>{ if (files && live && session) { set({files:null}); addFiles(files) } },[files,live,!!session])
  const item = session && current(session), doc = session && (item ? session.docs[item.tripId] : Object.values(session.docs)[0]), entry = session && item && entryOf(session,item), place = doc && entry ? placeOf(doc.trip,entry) : undefined
  // 저장하지 못한 까닭이 있는 칸을 표시한다. 고치면 failed가 비면서 사라진다.
  const form = useRef<HTMLFormElement>(null), flaw = failed?.flaw, shown = entry?.id
  useEffect(()=>{
    if (!flaw || (flaw.entryId && flaw.entryId !== shown)) return
    const boxes = flaw.fields.flatMap(f=>[...form.current?.querySelectorAll<HTMLElement>(f === 'place' ? '[role=combobox]' : `[name="${f}"]`) ?? []])
    for (const n of boxes) { n.setAttribute('aria-invalid','true'); n.setAttribute('aria-errormessage','r-why') }
    boxes[0]?.scrollIntoView({block:'nearest'})
    return () => { for (const n of boxes) { n.removeAttribute('aria-invalid'); n.removeAttribute('aria-errormessage') } }
  },[flaw,shown])
  // 고르는 중인 위치를 지도에 유령 핀으로
  const at = place?.position
  useEffect(()=>{ set({spot:at ? {point:{lng:at.lng,lat:at.lat},name:place?.name,region:place?.region} : null}) },[at?.lng,at?.lat,place?.name])
  useEffect(()=>()=>set({spot:null,picking:false}),[])
  const title = missing ? t('word.entry') : !entry ? t('clash.tripInfo') : item!.fresh ? session!.items.length > 1 ? t('common.entriesCount',{n:session!.items.length}) : t('record.new') : t('record.edit'), n = session?.items.length ?? 0
  return <Sheet title={title} onClose={back} scrollKey="add" footer={groups && !clash ? <Take/> : session && !clash && <div className="r-foot">
    {failed && <p id="r-why" role="alert"><TriangleAlert/><span>{read(failed.message)}{failed.copies && <button type="button" onClick={()=>open({screen:'settings',params:{tab:'archive'}})}>{t('record.seeCopies')}</button>}</span></p>}
    <div className="k-row"><Pill tone="fill" className="r-save" icon={<Check/>} state={saving ? 'busy' : 'idle'} disabled={demo || !session || busy} title={os === 'macos' ? '⌘↩' : 'Ctrl+Enter'} onClick={()=>void save()}>{failed ? t('record.saveAgain') : n > 1 ? t('record.saveAll',{n}) : t('common.save')}</Pill>
      <small className="grow" role="status">{demo ? t('record.demo') : busy ? t('record.adding') : draft === 'saved' ? t('draft.at',{time:clock(draftAt)}) : draft === 'saving' ? t('draft.saving') : draft === 'failed' ? t('draft.failed') : ''}</small>
      {entry && <button type="button" className="icon" aria-pressed={entry.favorite} aria-label={t('word.favorite')} title={t('word.favorite')} disabled={removing} onClick={()=>editEntry({favorite:!entry.favorite})}><Heart className={entry.favorite ? 'love' : ''}/></button>}
      {entry && live && (item!.fresh ? draft !== 'none' && <button type="button" className="icon" {...named(n > 1 ? t('record.discardAll',{n}) : t('record.discard'))} disabled={saving} onClick={()=>{ void discard(); back() }}><Trash2/></button>
        : <button type="button" className="icon" aria-label={t('record.delete')} title={t('record.delete')} disabled={saving} onClick={()=>void removeHere()}><Trash2/></button>)}</div></div>}>
    {missing && <div className="k">{missing === 'wait' ? error ? <Say tone="warn" icon={<TriangleAlert/>} title={t('record.readFailed')} meta={messageOf(error)}><Pill tone="fill" onClick={()=>void load()}>{t('common.readAgain')}</Pill></Say> : <Busy what={t('record.reading')}/>
      : <Say tone="warn" icon={<TriangleAlert/>} title={missing === 'trip' ? t('record.tripGone') : t('record.entryGone')} meta={t('record.goneMeta')}><Pill tone="fill" onClick={()=>amend({params:{}})}>{t('record.writeNew')}</Pill><Pill tone="plain" onClick={back}>{t('record.goBack')}</Pill></Say>}</div>}
    {session && <form ref={form} className="k r-form" inert={removing} onSubmit={e=>e.preventDefault()} style={{'--y':'var(--ink)'} as CSSProperties} onKeyDown={e=>{ if (e.key === 'Enter' && (e.ctrlKey || e.metaKey && os === 'macos') && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); if (clash) return; const n = document.activeElement as HTMLElement|null; if (n?.matches('.r-tags input')) n.blur(); void save() } }}>
      {clash ? <Clash/> : groups ? <><Jobs/><Groups/></> : <><Drafts/><Reel/>{entry ? <EntryForm key={entry.id} trip={doc!.trip} entry={entry} place={place}/> : <TripForm key={doc!.trip.id} trip={doc!.trip}/>}</>}
    </form>}
  </Sheet>
}
