import { useEffect, useState } from 'react'
import { ArrowLeftRight, CalendarPlus, Heart, MapPinned, PlaneTakeoff, SlidersHorizontal } from 'lucide-react'
import { atlas } from '../../app/atlas.ts'
import { localDay } from '../../app/derive.ts'
import { amend, back, getState, useApp, useLive } from '../../app/state.ts'
import { getLanguage } from '../../i18n/index.ts'
import { Pill, Segmented, Sheet } from '../../ui/index.ts'
import { putInPlan, putInWishes, useCatalog, useKept } from '../plan/data.ts'
import { Chips, Field, Nothing, Stepper } from '../plan/kit.tsx'
import { comma, addDays, distanceKm, regionText } from '../plan/logic.ts'
import { AirportPicker, airportText, NearAirports, PlacePicker } from '../plan/pickers.tsx'
import { TripPick } from '../plan/Wishes.tsx'
import { readKeys, useKeys } from '../settings/Connections.tsx'
import { Breaks } from './Breaks.tsx'
import { Compare } from './Compare.tsx'
import { Flights } from './Flights.tsx'
import { Local } from './Local.tsx'
import { forgetFrame, TargetMap } from './OnMap.tsx'
import { t } from './i18n/index.ts'
import { cabinName, cabins, cityPosition, nearbyKm, nextFriday, nightsOf, spanText, tongueOf, type Cond, type Target } from './logic.ts'
import './explore.css'

type Tab = 'fares'|'cities'|'breaks'|'local'
const tabs:Tab[] = ['fares','cities','breaks','local']

/** 탑승권 모양의 조건. 네 구역이 모두 이 조건을 쓴다. */
function Pass({cond,put,onTo,open,setOpen}:{cond:Cond,put:(p:Partial<Cond>)=>void,onTo:(t:Target)=>void,open:boolean,setOpen:(v:boolean)=>void}) {
  const catalog = useCatalog(), [near,setNear] = useKept('x-near',false), nights = nightsOf(cond), round = cond.tripType === 'roundTrip', name = (code:string) => airportText(catalog,code).slice(4)
  return <section className="x-pass" aria-label={t('pass.label')} data-open={open}>
    <div className="x-pass-top"><div><b>{cond.origin || '???'}</b><small>{cond.origin ? name(cond.origin) : t('pass.from')}</small></div><i aria-hidden><PlaneTakeoff/></i><div><b>{cond.to.airport || (cond.to.name ? '···' : '???')}</b><small>{cond.to.name || t('pass.where')}</small></div></div>
    <button type="button" className="x-pass-stub" aria-expanded={open} onClick={()=>setOpen(!open)}><span><b>{cond.outbound ? spanText(cond.outbound,round ? cond.back : undefined) : t('pass.noDate')}{round && nights > 0 && t('pass.andNights',{n:nights})}</b><small>{[t(round ? 'pass.round' : 'pass.oneWay'),t('pass.adults',{n:cond.adults}),cabinName(cond.cabin),cond.directOnly && t('pass.direct')].filter(Boolean).join(comma())}</small></span><SlidersHorizontal/><em>{t(open ? 'pass.fold' : 'pass.change')}</em></button>
    {open && <div className="x-form">
      <Field label={t('pass.where')} group><PlacePicker label={t('pass.target')} value={cond.to.name} onPick={s=>onTo({name:s.name,page:s.name,tongue:s.language && tongueOf(s.name,s.language),region:s.region,point:s.point,zone:s.zone,airport:''})}/></Field>
      <NearAirports point={cond.to.point} value={[cond.to.airport]} onToggle={airport=>onTo({...cond.to,airport})}/>
      {cond.to.point && <div className="k-row x-near-map"><Pill tone="plain" icon={<MapPinned/>} aria-pressed={near} onClick={()=>setNear(!near)}>{t(near ? 'pass.pickingAirport' : 'pass.pickAirport')}</Pill></div>}
      <div className="x-ports"><Field label={t('pass.origin')} group><AirportPicker label={t('pass.origin')} value={cond.origin} onPick={origin=>put({origin})}/></Field><button type="button" className="icon p-small" aria-label={t('pass.swap')} title={t('pass.swap')} disabled={!cond.to.airport} onClick={()=>{ const a = catalog?.searchAirports(cond.origin,1)[0]; if (a?.iata === cond.origin) { put({origin:cond.to.airport}); onTo({name:name(cond.origin),page:a.city,tongue:'en',airport:cond.origin,point:a.point,region:a.region}) } }}><ArrowLeftRight/></button><Field label={t('pass.arrival')} group><AirportPicker label={t('pass.arrival')} value={cond.to.airport} onPick={iata=>{ const a = catalog?.searchAirports(iata,1)[0]; onTo(a && cond.to.point && distanceKm(a.point,cond.to.point) <= nearbyKm ? {...cond.to,airport:iata} : {name:name(iata),page:a?.city,tongue:'en',airport:iata,point:a?.point,region:a?.region}) }}/></Field></div>
      <Chips label={t('pass.tripType')} items={[{id:'roundTrip',label:t('pass.round')},{id:'oneWay',label:t('pass.oneWay')}]} value={[cond.tripType]} onPick={tripType=>put({tripType})}/>
      <Field label={t('pass.dates')} group><div className="k-pair"><input className="k-input" type="date" aria-label={t('pass.leave')} min={localDay()} value={cond.outbound} onChange={e=>{ const v = e.target.value; put({outbound:v,...(v && cond.back && cond.back < v && {back:addDays(v,Math.max(1,nights))})}) }}/>{round && <input className="k-input" type="date" aria-label={t('pass.return')} min={cond.outbound} value={cond.back} onChange={e=>put({back:e.target.value})}/>}</div></Field>
      <div className="k-row"><Field label={t('pass.adult')} group><Stepper label={t('pass.adult')} value={cond.adults} min={1} max={9} unit={t('pass.people')} onChange={adults=>put({adults})}/></Field><Field label={t('pass.stops')} group><Chips label={t('pass.stops')} items={[{id:'any',label:t('pass.anyway')},{id:'direct',label:t('pass.direct')}]} value={[cond.directOnly ? 'direct' : 'any']} onPick={id=>put({directOnly:id === 'direct'})}/></Field></div>
      <Field label={t('pass.seat')} group><Chips label={t('pass.seat')} items={cabins.map(id=>({id,label:cabinName(id)}))} value={[cond.cabin]} onPick={cabin=>put({cabin})}/></Field></div>}
  </section>
}
/** 이미 담아 둔 곳인지. 이름은 언어마다 다르므로 희망의 번호나 자리로 본다. 나라만 고른 것은 나라만 담은 희망과 견준다. */
const isWish = (w:{id:string,region?:string,position?:{lng:number,lat:number}},to:Target) => w.id === to.wishId || (w.position && to.point ? distanceKm(w.position,to.point) < 1 : !w.position && !to.point && !!to.region && w.region === to.region)
/** 후보를 희망이나 일정으로 */
function Keep({cond}:{cond:Cond}) {
  const live = useLive(), {to} = cond, [picking,setPicking] = useState(false), [busy,setBusy] = useState<'wish'|'trip'|null>(null), known = useApp(s=>s.data?.wishes.some(w=>isWish(w,to)) ?? false)
  const position = to.point && cityPosition(to.point), month = +cond.outbound.slice(5,7)
  if (picking) return <TripPick busy={busy === 'trip'} onClose={()=>setPicking(false)} onPick={async trip=>{ setBusy('trip'); await putInPlan(live!,{title:to.name,region:to.region,position,zone:to.zone},trip,cond.outbound ? {precision:'day',value:cond.outbound} : undefined,cond.outbound ? {precision:'day',value:cond.tripType === 'roundTrip' && cond.back ? cond.back : cond.outbound} : undefined); setBusy(null); setPicking(false) }}/>
  return <div className="k-row x-keep"><Pill tone="fill" icon={<Heart/>} disabled={!live || known} state={busy === 'wish' ? 'busy' : 'idle'} onClick={async()=>{ setBusy('wish'); await putInWishes(live!,{id:crypto.randomUUID(),title:to.name,...(to.region && {region:to.region}),...(position && {position}),months:month ? [month] : [],reason:'',priority:'normal',airports:to.airport ? [to.airport] : []}); setBusy(null) }}>{t(known ? 'keep.known' : 'keep.wish')}</Pill><Pill tone="plain" icon={<CalendarPlus/>} disabled={!live} onClick={()=>setPicking(true)}>{t('keep.trip')}</Pill></div>
}
export function Explore() {
  const live = useLive(), home = useApp(s=>s.settings?.data.homeAirport ?? 'ICN'), wishId = useApp(s=>s.view.params.wishId), wishes = useApp(s=>s.data?.wishes), [keys] = useKeys(), [,setNear] = useKept('x-near',false)
  const [tab,setTab] = useKept<Tab>('explore-tab','fares'), catalog = useCatalog(), start = nextFriday(localDay())
  const [cond,setCond] = useKept<Cond>('explore',{origin:home || 'ICN',to:{name:'',airport:''},tripType:'roundTrip',outbound:start,back:addDays(start,2),adults:1,cabin:'economy',directOnly:false}), [open,setOpen] = useKept('explore-open',!cond.to.name && !wishId)
  const put = (p:Partial<Cond>) => setCond(c=>({...c,...p}))
  const onTo = (to:Target) => { put({to}); setNear(false); if (!to.point && !to.airport && to.region) atlas.country(to.region) }
  useEffect(()=>{ if (live && !keys) void readKeys(live) },[live])
  useEffect(()=>forgetFrame,[])
  // 희망에서 '알아보기'로 들어오면 그곳을 조건에 채운다. 채운 뒤 표시를 거두므로 뒤로 왔을 때 고친 조건을 덮지 않고, 새로 들어오면 다시 채운다.
  useEffect(()=>{
    const w = getState().data?.wishes.find(x=>x.id === wishId)
    if (!w || !catalog) return
    setTab('local'); setOpen(false)
    // 희망의 제목은 내가 지은 이름일 수 있다. 번들 지명과 같은 곳일 때만, 내 글자가 아니라 번들의 이름으로 밖에서 찾는다.
    const bare = (n:string) => n.trim().replace(/(특별시|광역시|시)$/,''), language = getLanguage()
    // 제목은 다른 언어로 화면을 볼 때 담은 것일 수 있다. 세 말에서 같은 곳을 찾고, 밖에는 지금 언어의 이름으로 묻는다.
    const match = w.position && [language,'ko' as const,'en' as const].flatMap(l=>catalog.searchLocalPlaces(w.title,5,l).filter(p=>bare(p.name) === bare(w.title) && distanceKm(p.point,w.position!) < 60).map(p=>({name:p.name,l,id:p.sourceId})))[0]
    const mine = match && catalog.searchLocalPlaces(w.title,20,language).find(p=>p.sourceId === match.id)?.name, known = mine ?? match?.name, only = w.region && !w.position ? regionText(w.region) : undefined, page = only ?? known
    put({to:{name:only ?? w.title,page,tongue:page ? tongueOf(page,only || mine ? language : match!.l) : undefined,wishId:w.id,region:w.region,...(w.position && {point:{lng:w.position.lng,lat:w.position.lat}}),airport:w.airports[0] ?? ''}})
    if (!w.position && w.region) atlas.country(w.region)
    amend({params:{...getState().view.params,wishId:undefined}})
  },[wishId,wishes,catalog])
  return <Sheet title={t('x.title')} onClose={back} scrollKey={'explore-'+tab}><div className="k x">
    <Pass cond={cond} put={put} onTo={onTo} open={open} setOpen={setOpen}/>
    {cond.to.name && <Keep key={cond.to.name} cond={cond}/>}
    <Segmented items={tabs.map(id=>({id,label:t(`x.${id}`)}))} value={tab} label={t('x.area')} onChange={setTab}/>
    {tab === 'fares' ? <Flights cond={cond} put={put} onTarget={onTo}/> : tab === 'cities' ? <Compare cond={cond} put={put} onTo={onTo}/> : tab === 'breaks' ? <Breaks cond={cond} onTo={onTo}/> : <><TargetMap cond={cond} onTo={onTo}/><Local cond={cond}/></>}
    {!live && !cond.to.name && tab !== 'local' && <Nothing title={t('x.demo')}/>}
  </div></Sheet>
}
