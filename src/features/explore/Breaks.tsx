import { useMemo, useState } from 'react'
import { CalendarPlus, Check } from 'lucide-react'
import { daylightMinutes, holidayWindows, type Climate, type Flights, type Holiday, type HolidayWindow, type Rate, type SourceMeta, type Weather, type Wish } from '../../../shared/index.ts'
import { localDay } from '../../app/derive.ts'
import { useApp, useLive } from '../../app/state.ts'
import { getLanguage, serverText } from '../../i18n/index.ts'
import { Pill } from '../../ui/index.ts'
import { putInPlan, useAsk, useCatalog, useKept } from '../plan/data.ts'
import { Busy, cx, DemoOnly, Failure, Field, mix, Nothing, Source, Stepper } from '../plan/kit.tsx'
import { comma, addDays, dayLabel, digitsOf, distanceKm, fixed, kmText, moneyText, monthOf, rateDates, weekday } from '../plan/logic.ts'
import { airportText, NearAirports } from '../plan/pickers.tsx'
import { FareGate, useFares } from './fares.tsx'
import { OnMap, TargetMap, type Spot } from './OnMap.tsx'
import { t } from './i18n/index.ts'
import { acrossYears, baseOf, bestWindows, current, fareText, faultOf, holidayLabel, hoursText, spanText, windowDays, windowTitle, type Cond, type Target } from './logic.ts'

const kindText = (k:'rest'|'holiday'|'computed'|'leave') => t(`break.${k}`)
/** 하루가 한 칸. 연차는 빈 칸, 규칙으로 계산한 날은 점선이다. */
const Strip = ({w}:{w:HolidayWindow}) => <span className="x-strip" role="img" aria-label={windowDays(w).map(d=>`${dayLabel(d.day)} ${kindText(d.kind)}`).join(comma())}>{windowDays(w).map(d=><i key={d.day} data-kind={d.kind} title={`${dayLabel(d.day)} ${d.holiday ? holidayLabel(d.holiday,'KR',true)+', ' : ''}${kindText(d.kind)}`}><b>{+d.day.slice(8)}</b><small>{weekday(d.day)}</small></i>)}</span>
const useYear = (region:string|undefined,year:number,on = true) => { const live = useLive(); return useAsk<Holiday[]>(on && region && `holidays:${region}:${year}`,live && (signal=>live.api.holidays({region:region!,year},signal))) }

type Found = {data:Flights,meta?:SourceMeta}
function Row({wish,window:w,on,airport,given,found,was,onToggle,onPort,cond}:{wish:Wish,window:HolidayWindow,on:boolean,airport?:string,given:boolean,found?:Found,was?:Found,onToggle:()=>void,onPort:(iata:string)=>void,cond:Cond}) {
  const live = useLive(), catalog = useCatalog(), month = +w.start.slice(5,7), p = wish.position
  const climate = useAsk<Climate>(on && p && `climate:${p.lng},${p.lat}`,live && (signal=>live.api.weather.climate({point:{lng:p!.lng,lat:p!.lat}},signal))), y0 = +w.start.slice(0,4), y1 = +w.end.slice(0,4), locals = [useYear(wish.region,y0,on),useYear(wish.region,y1,on && y1 !== y0)]
  const best = found?.data.offers.find(o=>o.comparable && o.price?.amount === found.data.lowest?.amount), arrival = best?.legs[0].at(-1)?.arriveLocal, port = airport && catalog?.searchAirports(airport,1)[0], away = port && port.iata === airport && p ? distanceKm(port.point,p) : undefined, [busy,setBusy] = useState(false)
  // 운임을 찾은 곳만: 최저 편의 도착에서 그날 일몰까지. 예보 밖이면 다른 날의 해를 대신 쓰지 않는다.
  const sky = useAsk<Weather>(on && p && arrival && `sky:${p.lng},${p.lat}:${arrival.slice(0,10)}`,live && (signal=>live.api.weather.forecast({point:{lng:p!.lng,lat:p!.lat},start:arrival!.slice(0,10),end:arrival!.slice(0,10)},signal))), sunset = sky.data?.days[0]?.sunsetLocal, light = arrival && sunset ? daylightMinutes(arrival,sunset,sky.data!.zone) : undefined
  const home = useApp(s=>s.settings?.data.currency ?? 'KRW'), code = wish.region && catalog?.country(wish.region)?.currencies.find(c=>c !== home), fx = useAsk<Rate[]>(on && code && `fx:${home}:${code}`,live && (signal=>live.api.fx.rates({base:home,quotes:[code!]},signal))), rate = fx.data?.find(r=>r.quote === code)?.rate, unit = ['KRW','JPY','VND','IDR'].includes(home) ? 100000 : 100
  const m = climate.data?.months.find(x=>x.month === month), shut = locals.flatMap(l=>l.data ?? []).filter(h=>h.date >= w.start && h.date <= w.end), missed = [y0,y1].filter((_,i)=>locals[i].phase === 'fail')
  return <li data-on={on} data-candidate={wish.id}><button type="button" role="checkbox" aria-checked={on} onClick={onToggle}><i>{on && <Check/>}</i><span><b>{wish.title}</b><small>{[airport ? airportText(catalog,airport)+(away !== undefined ? ', '+t(given ? 'map.straight' : 'break.nearest',{km:kmText(away)}) : '') : t('break.noAirport'),wish.months.includes(month) && t('break.chosenMonth',monthOf(month))].filter(Boolean).join(comma())}</small></span><strong>{found ? found.data.lowest ? moneyText(found.data.lowest) : t('break.noFare') : was?.data.lowest ? <s>{moneyText(was.data.lowest)}</s> : ''}{(found?.meta?.cached || (!found && was)) && <small>{t('before.title')}</small>}</strong></button>
    {on && <div>{p && <NearAirports point={p} value={airport ? [airport] : []} onToggle={onPort} limit={4}/>}
      {found && <div className="k-source">{found.data.lowest ? t('break.fareBags',{n:found.data.comparableCount,bags:best?.baggage ?? t('offer.noBags')}) : t('break.noFareSame')} <Source meta={found.meta}/></div>}
      {!found && was && <div className="k-source">{t('break.past')}<Source meta={was.meta}/></div>}
      {climate.phase === 'busy' ? <Busy what={t('break.readingClimate')}/> : climate.phase === 'fail' ? <Failure error={climate.error!} onRetry={climate.retry}/> : m?.meanC !== undefined && <p className="x-sky"><b>{fixed(m.meanC,0)}°</b><span>{mix(h=>t('break.meanTemp',{...monthOf(month),at:h[0]}),month)}</span>{m.meanMonthlyRainMm !== undefined && <><b>{Math.round(m.meanMonthlyRainMm)}<small>mm</small></b><span>{t('break.rain')}</span></>}</p>}
      {climate.data && <small>{mix(h=>t('climate.years',{from:h[0],to:h[1]}),climate.data.firstYear,climate.data.lastYear)}{m && t('climate.used',{...monthOf(month),years:m.yearsUsed})}</small>}
      {arrival && <small>{mix(h=>t('light.after',{at:h[0]}),light !== undefined ? light ? t('light.value',{at:hoursText(light)}) : t('light.dark') : t(sky.phase === 'busy' ? 'light.reading' : sky.phase === 'fail' ? 'light.failed' : 'light.none'))}</small>}
      {rate && code && <small>{mix(h=>t('fx.line',{from:h[0],to:h[1],date:h[2]}),moneyText({amount:String(unit),currency:home}),moneyText({amount:(unit*rate).toFixed(digitsOf(code)),currency:code}),rateDates(fx.data ?? [],[code]))}</small>}
      {shut.length > 0 && <small>{mix(h=>t('break.localHolidays',{list:h[0]}),shut.map(h=>`${dayLabel(h.date)} ${wish.region === 'KR' && getLanguage() !== 'ko' ? holidayLabel(h,'KR') : h.name}${h.national ? '' : t('break.partly',{where:h.subdivisions.join(comma()) || t('break.somewhere')})}`).join(comma()))}{wish.region !== 'KR' && t('break.english')}</small>}
      {missed.length > 0 && <small>{mix(h=>t('break.missed',{years:h[0]}),missed.join(comma()))}</small>}
      <div className="k-row"><Pill tone="plain" icon={<CalendarPlus/>} disabled={!live || busy} state={busy ? 'busy' : 'idle'} onClick={()=>{ setBusy(true); void putInPlan(live!,{title:wish.title,region:wish.region,position:wish.position,...(wish.id !== 'here' && {wishId:wish.id})},undefined,{precision:'day',value:w.start},{precision:'day',value:w.end}).finally(()=>setBusy(false)) }}>{t('break.make')}</Pill></div>{!cond.origin && <small>{t('break.needOrigin')}</small>}</div>}</li>
}
export function Breaks({cond,onTo}:{cond:Cond,onTo:(t:Target)=>void}) {
  const live = useLive(), today = localDay(), year = +today.slice(0,4), wishes = useApp(s=>s.data?.wishes), home = useApp(s=>s.settings?.data.currency ?? 'KRW'), catalog = useCatalog()
  const [leave,setLeave] = useKept('leave',1), [picked,pick] = useKept<string|null>('window',null), [chosen,choose] = useKept<string[]|null>('candidates',null), [more,setMore] = useKept('window-more',false), [ports,setPorts] = useKept<Record<string,string>>('candidate-ports',{})
  const [near] = useKept('x-near',false), now = useYear('KR',year), next = useYear('KR',year+1)
  const windows = useMemo(()=>now.data && next.data ? bestWindows(holidayWindows([...now.data,...next.data],leave),addDays(today,1)) : [],[now.data,next.data,leave,today])
  const w = windows.find(x=>x.start+x.end === picked), list = useMemo(()=>{
    const rows:Wish[] = (wishes ?? []).filter(x=>x.position), here = cond.to.point && !rows.some(x=>x.id === cond.to.wishId || x.airports.includes(cond.to.airport) || distanceKm(x.position!,cond.to.point!) < 1)
    return here ? [{id:'here',title:cond.to.name,region:cond.to.region,position:{...cond.to.point!,precision:'city' as const,source:'search' as const},months:[],reason:'',priority:'normal' as const,airports:cond.to.airport ? [cond.to.airport] : []},...rows] : rows
  },[wishes,cond.to])
  const month = w && +w.start.slice(5,7), sorted = useMemo(()=>[...list].sort((a,b)=>+b.months.includes(month ?? 0)-+a.months.includes(month ?? 0)),[list,month]), on = chosen ?? sorted.slice(0,2).map(x=>x.id)
  const portOf = (x:Wish) => ports[x.id+x.position?.lng] ?? x.airports[0] ?? (x.position && catalog?.nearestAirports(x.position,1)[0]?.iata), rows = w ? sorted.filter(x=>on.includes(x.id)) : []
  const asks = w ? rows.flatMap(x=>{ const airport = portOf(x); return airport && !faultOf({...cond,tripType:'roundTrip',outbound:w.start,back:w.end,to:{name:'',airport}},today) ? [{id:x.id,engine:'search' as const,label:x.title,body:{...baseOf({...cond,tripType:'roundTrip'},home,airport),outbound:w.start,returnDate:w.end}}] : [] }) : []
  const fares = useFares<'search'>(asks)
  if (!live && !(now.data && next.data)) return <DemoOnly what={t('break.demo')}/>
  if (now.phase === 'fail') return <Failure error={now.error!} onRetry={now.retry}/>
  if (next.phase === 'fail') return <Failure error={next.error!} onRetry={next.retry}/>
  if (!now.data || !next.data) return <Busy what={t('break.readingKorea')}/>
  // 예전 캐시와 데모에는 상세 없이 한국어 경고만 있을 수 있다. 그때는 같은 뜻의 화면 문구를 쓴다.
  const told = now.meta, warning = told?.warning && (told.warningDetail || getLanguage() === 'ko') ? serverText(told.warning,told.warningDetail) : t('break.warning')
  const place = (x:Wish):Spot => { const price = fares.lowest(x.id); return {key:'x:c:'+x.id,point:{lng:x.position!.lng,lat:x.position!.lat},label:x.title,price,meta:current(price) ? undefined : portOf(x)} }, from = catalog?.searchAirports(cond.origin,1)[0], spots = rows.map(place)
  return <>{spots.length && !(near && cond.to.point) ? <OnMap origin={cond.origin} spots={spots} lines={spots.map(s=>s.point)} frame={catalog ? {key:'break'+spots.map(s=>s.key),points:[...(from?.iata === cond.origin ? [from.point] : []),...spots.map(s=>s.point)]} : undefined}/> : <TargetMap cond={cond} onTo={onTo}/>}<Field label={t('break.leaveDays')} group><Stepper label={t('break.leave')} value={leave} min={0} max={5} unit={n=>t('break.days',{n})} onChange={setLeave}/></Field>
    <p className="dim">{mix(h=>t('break.rule',{warning:h[0]}),warning)}</p>
    <ul className="x-legend">{(['holiday','computed','rest','leave'] as const).map(k=><li key={k}><span className="x-strip"><i data-kind={k}/></span>{kindText(k)}</li>)}</ul>
    {!windows.length && <Nothing title={t('break.none')} meta={t('break.noneMeta')}/>}
    <ol className="x-breaks">{(more || w ? windows : windows.slice(0,6)).filter(x=>!w || x === w).map(x=>{ const id = x.start+x.end; return <li key={id}><button type="button" data-window={id} aria-pressed={x === w} className={cx('k-tile',x === w && 'on')} onClick={()=>{ pick(x === w ? null : id); choose(null) }}><span><b>{windowTitle(x)}</b><small>{acrossYears(x.start,x.end) ?? mix(h=>t('break.when',{y:h[0],span:h[1]}),x.start.slice(0,4),spanText(x.start,x.end))}</small></span><strong>{mix(h=>t('break.length',{n:x.days,at:h[0]}),x.days)}<small>{x.leaveDays ? t('break.uses',{n:x.leaveDays}) : t('break.noLeave')}</small></strong><Strip w={x}/></button></li> })}</ol>
    {w ? <Pill tone="plain" onClick={()=>pick(null)}>{t('break.others')}</Pill> : !more && windows.length > 6 && <Pill tone="plain" onClick={()=>setMore(true)}>{mix(h=>t('break.more',{n:windows.length-6,at:h[0]}),windows.length-6)}</Pill>}
    {w && <><h3>{mix(h=>t('break.whereIn',{...monthOf(month!),at:h[0]}),month)}</h3>{!sorted.length ? <Nothing title={t('break.noPlaces')} meta={t('break.noPlacesMeta')}/>
      : <><p className="dim">{t('break.upTo')}</p><ul className="x-table">{sorted.map(x=>{ const f = fares.got.get(x.id), yes = on.includes(x.id); return <Row key={x.id} wish={x} window={w} cond={cond} on={yes} airport={portOf(x)} given={!!(ports[x.id+x.position?.lng] ?? x.airports[0])} found={f} was={fares.old.get(x.id)} onPort={iata=>setPorts(o=>({...o,[x.id+x.position?.lng]:iata}))} onToggle={()=>{ if (yes) choose(on.filter(i=>i !== x.id)); else if (on.length < 4) choose([...on,x.id]) }}/> })}</ul>
        <FareGate fares={fares} fault={asks.length ? undefined : t(cond.origin ? 'fault.noneChosen' : 'fault.origin')} label={t('break.findFares',{n:asks.length})}>{fares.got.size > 0 && asks[0] && <div className="k-source">{mix(h=>t('break.fareNote',{text:h[0]}),fareText({...asks[0].body,destination:t('break.chosen')}))}</div>}</FareGate></>}</>}
    <Source meta={now.meta}/></>
}
