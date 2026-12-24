import { useState } from 'react'
import { ArrowLeftRight } from 'lucide-react'
import { compareLocalTimes, daylightMinutes, type Money, type Rate, type Weather } from '../../../shared/index.ts'
import { localDay } from '../../app/derive.ts'
import { useApp, useLive } from '../../app/state.ts'
import { Pill } from '../../ui/index.ts'
import { useAsk, useCatalog, useKept } from '../plan/data.ts'
import { DemoOnly, Failure, Field, mix, MoneyInput, Say, Source, cx } from '../plan/kit.tsx'
import { comma, convertAll, dayLabel, daysBetween, minor, moneyText, rateDates, readMoney, subtotals, type MoneyDraft } from '../plan/logic.ts'
import { NearAirports, PlacePicker } from '../plan/pickers.tsx'
import { FareGate, useFares } from './fares.tsx'
import { OnMap, TargetMap, type Spot } from './OnMap.tsx'
import { t } from './i18n/index.ts'
import { cityCosts, faultOf, hoursText, nightsOf, queryOf, spanText, tongueOf, type Cond, type Target } from './logic.ts'

type Side = {lodging:MoneyDraft,daily:MoneyDraft}
type Pair = {to:Target}&Side
const blank = (currency:string):Side => ({lodging:{amount:'',currency},daily:{amount:'',currency}})
const none:Target = {name:'',airport:''}
/** 그날의 예보. 범위 밖이면 다른 날의 날씨를 대신 쓰지 않는다. */
const useDay = (to:Target,day:string) => { const live = useLive(); return useAsk<Weather>(to.point && day && `sky:${to.point.lng},${to.point.lat}:${day}`,live && (signal=>live.api.weather.forecast({point:to.point!,start:day,end:day,...(to.zone && {zone:to.zone})},signal))) }

/** side는 스타일이 고르는 표시라 옮기지 않고, 보이는 이름만 옮긴다. */
function City({side,value,cond,onTo,onPut}:{side:'가'|'나',value:Pair,cond:Cond,onTo:(t:Target)=>void,onPut:(p:Partial<Side>)=>void}) {
  const name = {side:t(side === '가' ? 'two.a' : 'two.b')}
  return <section className="k-tile x-city" data-side={side} aria-label={t('two.city',name)}><Field label={t('two.city',name)} group><PlacePicker cityOnly label={t('two.city',name)} value={value.to.name} onPick={s=>onTo({name:s.name,page:s.name,tongue:s.language && tongueOf(s.name,s.language),region:s.region,point:s.point,zone:s.zone,airport:''})}/></Field>
    {value.to.name && <><NearAirports point={value.to.point} value={[value.to.airport]} onToggle={airport=>onTo({...value.to,airport})} limit={4}/>{!value.to.airport && <small>{t('two.needAirport')}</small>}</>}
    <Field label={t('two.night')} group error={readMoney(value.lodging).error}><MoneyInput label={t('two.nightOf',name)} value={value.lodging} onChange={lodging=>onPut({lodging})}/></Field>
    <Field label={cond.adults > 1 ? t('two.dayEach',{n:cond.adults}) : t('two.day')} group error={readMoney(value.daily).error}><MoneyInput label={t('two.dayOf',name)} value={value.daily} onChange={daily=>onPut({daily})}/></Field></section>
}
export function Compare({cond,put,onTo}:{cond:Cond,put:(p:Partial<Cond>)=>void,onTo:(t:Target)=>void}) {
  const live = useLive(), home = useApp(s=>s.settings?.data.currency ?? 'KRW'), today = localDay()
  const [sideA,setA] = useKept<Side>('city-a',blank(home)), [other,setB] = useKept<Pair>('city-b',{to:none,...blank(home)}), [over,setOver] = useState<string>(), [near] = useKept('x-near',false)
  const pair:[Pair,Pair] = [{to:cond.to,...sideA},other], round:Cond = {...cond,tripType:'roundTrip'}, dated = !!cond.outbound && !!cond.back && cond.back >= cond.outbound, nights = dated ? nightsOf(cond) : undefined, days = nights === undefined ? undefined : nights+1, oneWay = cond.tripType === 'oneWay'
  const same = !!pair[0].to.airport && pair[0].to.airport === pair[1].to.airport, fault = (oneWay ? t('fault.round') : undefined) ?? faultOf({...round,to:pair[0].to},today) ?? faultOf({...round,to:pair[1].to},today) ?? (same ? t('fault.sameCity') : undefined)
  const fares = useFares<'search'>(fault ? [] : pair.map((p,i)=>({id:'ab'[i],engine:'search' as const,label:p.to.name,body:queryOf(round,home,p.to.airport)})))
  const best = pair.map((_,i)=>{ const f = fares.got.get('ab'[i])?.data; return f?.offers.find(o=>o.comparable && o.price?.amount === f.lowest?.amount) }), arrival = best.map(o=>o?.legs[0].at(-1)?.arriveLocal)
  const skies = [useDay(pair[0].to,cond.outbound),useDay(pair[1].to,cond.outbound)]
  // 이튿날 닿는 편은 도착한 날의 해를 따로 묻는다. 같은 날이면 위의 답을 함께 쓴다.
  const lands = [useDay(pair[0].to,arrival[0]?.slice(0,10) ?? ''),useDay(pair[1].to,arrival[1]?.slice(0,10) ?? '')]
  const lines = pair.map((p,i)=>cityCosts({fare:fares.got.get('ab'[i])?.data.lowest,lodging:readMoney(p.lodging).money,daily:readMoney(p.daily).money},nights,days,cond.adults))
  const used = [...new Set(lines.flat().flatMap(l=>l.money?.currency ?? []))], foreign = used.filter(c=>c !== home).sort()
  const fx = useAsk<Rate[]>(foreign.length > 0 && `fx:${home}:${foreign.join()}`,live && (signal=>live.api.fx.rates({base:home,quotes:foreign},signal)))
  const sums = lines.map(rows=>{ const list = subtotals(rows.map(r=>r.money)), {total} = convertAll(list,home,fx.data ?? []); return {list,total,has:rows.filter(r=>r.money),no:rows.filter(r=>!r.money)} })
  const inHome = (m?:Money) => { const v = m && convertAll([m],home,fx.data ?? []).total; return v ? Number(minor(v)) : 0 }, top = Math.max(1,...lines.flat().map(l=>inHome(l.money)))
  const both = !!pair[0].to.name && !!pair[1].to.name, fair = both && sums[0].has.length === sums[1].has.length && sums[0].has.every((r,i)=>r.key === sums[1].has[i].key)
  const gap = fair && sums[0].total && sums[1].total && sums[0].has.length ? minor(sums[0].total)-minor(sums[1].total) : undefined
  const zones = skies.map((s,i)=>pair[i].to.zone ?? s.data?.zone)
  const instant = cond.outbound ? cond.outbound+'T03:00:00Z' : undefined
  const light = pair.map((_,i)=>{ const day = lands[i].data?.days[0]; return arrival[i] && day?.sunsetLocal && zones[i] ? daylightMinutes(arrival[i]!,day.sunsetLocal,zones[i]!) : undefined })
  const far = !!cond.outbound && daysBetween(today,cond.outbound) > 15, cell = (key:string,a:React.ReactNode,b:React.ReactNode,label:string,bars?:[number,number]) => <div key={key} className={cx('x-row',over === key && 'on')} role="row" onPointerEnter={()=>setOver(key)} onPointerLeave={()=>setOver(undefined)}><span role="cell">{a}{bars && <i style={{transform:`scaleX(${bars[0]})`}}/>}</span><b role="rowheader">{label}</b><span role="cell">{b}{bars && <i style={{transform:`scaleX(${bars[1]})`}}/>}</span></div>
  const sky = (i:number) => { const s = skies[i], d = s.data?.days[0]; return !pair[i].to.point || !live ? '—' : s.phase === 'busy' ? t('two.reading') : s.phase === 'fail' ? t('two.unread') : d ? [d.minC === undefined || d.maxC === undefined ? t('two.noSky') : `${Math.round(d.minC)}° / ${Math.round(d.maxC)}°`,d.rainChancePct !== undefined && t('two.rain',{n:d.rainChancePct})].filter(Boolean).join(comma()) : t('two.noForecast') }
  const zoneText = (i:number) => { if (!zones[i] || !instant) return '—'; const m = compareLocalTimes(instant,'Asia/Seoul',zones[i]!).differenceMinutes; return m ? t(m > 0 ? 'two.ahead' : 'two.behind',{time:hoursText(Math.abs(m))}) : t('two.sameTime') }
  // 두 도시와 출발지를 함께 담는다
  const catalog = useCatalog(), spots = pair.flatMap(({to},i):Spot[]=>{ const a = to.airport ? catalog?.searchAirports(to.airport,1)[0] : undefined, point = a?.iata === to.airport ? a.point : to.point; return to.name && point ? [{key:'x:'+'ab'[i],point,label:`${t(i ? 'two.b' : 'two.a')} ${to.name}`,price:fares.lowest('ab'[i])}] : [] }), from = catalog?.searchAirports(cond.origin,1)[0]
  return <>{near && cond.to.point ? <TargetMap cond={cond} onTo={onTo}/> : <OnMap origin={cond.origin} spots={spots} lines={spots.map(s=>s.point)} main={spots.at(-1)?.key} frame={catalog && spots.length ? {key:'two'+cond.origin+spots.map(s=>s.key+s.point.lng),points:[...(from?.iata === cond.origin ? [from.point] : []),...spots.map(s=>s.point)]} : undefined}/>}{oneWay ? <Say tone="warn" icon={<ArrowLeftRight/>} title={t('two.onlyRound')} meta={t('two.onlyRoundMeta')}><input className="k-input" type="date" aria-label={t('two.returnDate')} min={cond.outbound} value={cond.back} onChange={e=>put({back:e.target.value})}/><Pill tone="fill" disabled={!dated} onClick={()=>put({tripType:'roundTrip'})}>{t('two.toRound')}</Pill></Say>
    : <p className="dim">{dated ? t('two.introDated',{span:spanText(cond.outbound,cond.back)}) : t('two.introNoDates')}{t(dated ? 'two.introRest' : 'two.introNoDatesRest')}</p>}
    <div className="x-cities"><City side="가" value={pair[0]} cond={cond} onTo={onTo} onPut={p=>setA(o=>({...o,...p}))}/><City side="나" value={pair[1]} cond={cond} onTo={to=>setB(o=>({...o,to}))} onPut={p=>setB(o=>({...o,...p}))}/></div>
    {both && <section className="k-tile x-versus" role="table" aria-label={t('two.table')}><div className="x-row x-names" role="row"><span role="columnheader">{pair[0].to.name}</span><b/><span role="columnheader">{pair[1].to.name}</span></div>
      {lines[0].map((l,i)=>cell(l.key,l.money ? moneyText(l.money) : '—',lines[1][i].money ? moneyText(lines[1][i].money!) : '—',l.label,[inHome(l.money)/top,inHome(lines[1][i].money)/top]))}
      {cell('sum',...sums.map(s=>!s.list.length ? '—' : s.total ? <strong>{s.list.some(m=>m.currency !== home) && t('two.about')}{moneyText(s.total)}</strong> : <strong>{s.list.map(moneyText).join(' + ')}</strong>) as [React.ReactNode,React.ReactNode],t('two.sum'))}
      {cell('sky',sky(0),sky(1),t('two.sky'))}{cell('set',...skies.map(s=>s.data?.days[0]?.sunsetLocal?.slice(11,16) ?? '—') as [string,string],t('two.sunset'))}{cell('zone',zoneText(0),zoneText(1),t('two.zone'))}
      {cell('light',...light.map(m=>m === undefined ? '—' : m ? hoursText(m) : t('light.dark')) as [string,string],t('two.light'))}
      {gap !== undefined && <p className="x-gap">{gap === 0n ? t('two.even') : mix(h=>t('two.gap',{name:h[0],money:h[1]}),<b>{pair[gap > 0n ? 1 : 0].to.name}</b>,moneyText({amount:String(Number(gap > 0n ? gap : -gap)/Number(minor({amount:'1',currency:home}))),currency:home}))}</p>}
      <small>{mix(h=>t('two.counted',{list:h[0]}),pair.map((p,i)=>`${p.to.name} ${sums[i].has.map(r=>r.label).join(' + ') || t('two.nothing')}`).join(' / '))}{!fair && t('two.unfair')}{t('two.note')}</small>
      {far && <small>{t('two.far')}</small>}
      {fx.phase === 'done' && <small>{mix(h=>t('two.rates',{dates:h[0],source:h[1]}),rateDates(fx.data ?? [],foreign),fx.meta?.source)}{fx.meta?.cached && t('two.before')}</small>}{fx.phase === 'fail' && <Failure error={fx.error!} onRetry={fx.retry}/>}
      {skies.map((s,i)=>s.meta ? <Source key={i} meta={s.meta}>{`, ${pair[i].to.name}`}</Source> : null)}</section>}
    {live ? <FareGate fares={fares} fault={fault} label={t('two.find')}>{pair.map((p,i)=>{ const g = fares.got.get('ab'[i]), was = fares.old.get('ab'[i]); return !g && was ? <div key={i} className="k-source"><b>{p.to.name}</b>{mix(h=>t('two.past',{money:h[0]}),was.data.lowest ? moneyText(was.data.lowest) : t('two.nothing'))} <Source meta={was.meta}/></div> : g ? <div key={i} className="k-source"><b>{p.to.name}</b>{g.data.lowest ? t('two.lowest',{n:g.data.comparableCount,money:moneyText(g.data.lowest)}) : t('break.noFare')} <Source meta={g.meta}/></div> : null })}</FareGate> : <DemoOnly what={t('two.demo')}/>}</>
}
