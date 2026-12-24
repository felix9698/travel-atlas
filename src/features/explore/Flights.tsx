import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { ArrowRight, CalendarSearch } from 'lucide-react'
import type { Day, Destination, FareDay, Flights as Found, Offer, Point, Segment, SourceMeta } from '../../../shared/index.ts'
import { localDay } from '../../app/derive.ts'
import { useApp } from '../../app/state.ts'
import { formatDate, useLanguage, useLocale, weekStart } from '../../i18n/index.ts'
import { Pill } from '../../ui/index.ts'
import { useCatalog, useKept } from '../plan/data.ts'
import { Chips, cx, Field, mix, Nothing, Source, Stepper } from '../plan/kit.tsx'
import { comma, addDays, dayLabel, daysBetween, distanceKm, kmText, moneyText, monthOf, shortMoney, weekday } from '../plan/logic.ts'
import { FareGate, Left, Outside, useFares, type Ask, type Fares } from './fares.tsx'
import { OnMap, TargetMap, useOver, type Spot } from './OnMap.tsx'
import { t } from './i18n/index.ts'
import { baseOf, basisName, capIn, faultOf, fareMonths, fareText, hoursText, monthRange, nightsOf, offerOrder, queryOf, spanText, tongueOf, type Cond, type Target } from './logic.ts'

type Put = (patch:Partial<Cond>) => void
const clock = (s:string) => s.slice(11,16), later = (a:string,b:string) => { const n = daysBetween(a.slice(0,10),b.slice(0,10)); return n ? t('leg.later',{n:(n > 0 ? '+' : '')+n}) : '' }
/** 한 편의 시간 줄. 경유지는 줄 위의 점이다. */
function Leg({leg,name}:{leg:Segment[],name:string}) {
  const a = leg[0], z = leg.at(-1)!, air = leg.reduce((n,s)=>n+(s.durationMinutes ?? NaN),0)
  return <div className="x-leg"><small>{mix(h=>t('leg.name',{name:h[0],day:h[1]}),name,dayLabel(a.departLocal.slice(0,10)))}</small><div><b>{clock(a.departLocal)}</b><i>{leg.slice(1).map((s,i)=><u key={i} style={{left:`${(i+1)/leg.length*100}%`}} title={s.from}/>)}</i><b>{clock(z.arriveLocal)}<sup>{later(a.departLocal,z.arriveLocal)}</sup></b></div>
    <small>{[`${a.from} → ${z.to}`,leg.length > 1 ? t('leg.stopsAt',{at:leg.slice(1).map(s=>s.from).join(comma())}) : t('leg.direct'),[...new Set(leg.map(s=>s.carrier).filter(Boolean))].join(comma()),!Number.isNaN(air) && t('leg.flying',{time:hoursText(air)})].filter(Boolean).join(comma())}</small></div>
}
function OfferCard({offer,low,children}:{offer:Offer,low:boolean,children?:React.ReactNode}) {
  return <article className="k-tile x-offer" data-low={low || undefined} data-basis={offer.basis}>
    {offer.legs.map((l,i)=><Leg key={i} leg={l} name={t(i ? 'leg.back' : 'leg.go')}/>)}
    <footer><div><b>{offer.price ? moneyText(offer.price) : t('offer.noPrice')}</b><small>{[basisName(offer.basis),offer.basis !== 'unknown' && !offer.comparable && t('offer.apart'),offer.taxesIncluded ? t('offer.taxes') : t('offer.taxesUnknown'),offer.baggage ?? t('offer.noBags')].filter(Boolean).join(comma())}</small></div>{low && <em>{t('offer.low')}</em>}{children}</footer></article>
}
/** 결과 머리: 출처, 조건, 원조회 시각, 비교 범위 */
function Head({found,meta,text}:{found:Found,meta?:SourceMeta,text:string}) {
  return <header className="x-head">{found.lowest ? <p>{mix(h=>t('head.lowest',{n:found.comparableCount,at:h[0],money:h[1]}),found.comparableCount,<b>{moneyText(found.lowest)}</b>)}</p> : <p>{t('head.none')}</p>}<small>{text}</small><Source meta={meta}/></header>
}
/** 새로 받지 못한 조건의 이전 결과. 최저가로 치지 않는다. */
function Before({found,meta,text}:{found:Found,meta?:SourceMeta,text:string}) {
  return <section className="x-before"><h4>{t('before.title')}</h4><small>{t('before.meta')}{text}</small><Source meta={meta}/>{offerOrder(found.offers).slice(0,3).map(o=><OfferCard key={o.id} offer={o} low={false}/>)}</section>
}
function Returns({body,fares,offer,meta,onBack}:{body:ReturnType<typeof queryOf>,fares:Fares<'search'>,offer:Offer,meta?:SourceMeta,onBack:()=>void}) {
  const got = fares.got.get('back'), old = fares.old.get('back')
  return <><div className="k-row"><Pill tone="plain" onClick={onBack}>{t('search.otherGo')}</Pill></div><OfferCard offer={offer} low={false}/><Source meta={meta}/>
    <FareGate fares={fares} label={t('search.findBack')} outside={<Outside query={body}/>}>{!got && old && <Before found={old.data} meta={old.meta} text={fareText(body)}/>}{got && (got.status === 'empty' ? <><Nothing title={t('search.noBack')} meta={t('search.noBackMeta')}/><Source meta={got.meta}/></>
      : <><Head found={got.data} meta={got.meta} text={fareText(body)}/>{offerOrder(got.data.offers).map(o=><OfferCard key={o.id} offer={o} low={o.comparable && o.price?.amount === got.data.lowest?.amount}/>)}</>)}</FareGate></>
}
function Search({cond,onTo}:{cond:Cond,onTo:(t:Target)=>void}) {
  const currency = useApp(s=>s.settings?.data.currency ?? 'KRW'), body = queryOf(cond,currency), fault = faultOf(cond,localDay())
  const fares = useFares<'search'>(fault ? [] : [{id:'go',engine:'search',label:t('leg.go'),body}]), got = fares.got.get('go'), old = fares.old.get('go'), [chosen,choose] = useState<{of:Found,offer:Offer}|null>(null), [all,setAll] = useState(false)
  const first = got ?? old, picked = chosen && chosen.of === first?.data ? chosen.offer : undefined, ask:Ask<'search'>[] = picked ? [{id:'back',engine:'search',label:t('leg.back'),body:{...body,choiceId:picked.choiceId}}] : [], back = useFares(ask)
  // 지도는 본문이 지금 말하는 값을 따른다: 오는 편까지 찾았으면 왕복 총액, 가는 편을 골랐으면 그 편, 아니면 최저
  const price = !picked ? fares.lowest('go') : back.got.has('back') || back.old.has('back') ? back.lowest('back') : fares.price('go',picked.price,basisName(picked.basis))
  const onMap = <TargetMap cond={cond} price={price} onTo={onTo}/>
  if (picked) return <>{onMap}<Returns body={body} fares={back} offer={picked} meta={first!.meta} onBack={()=>choose(null)}/></>
  const rows = got ? offerOrder(got.data.offers) : []
  return <>{onMap}<FareGate fares={fares} fault={fault} outside={cond.origin && cond.to.airport ? <Outside query={body}/> : undefined}>{!got && old && <Before found={old.data} meta={old.meta} text={fareText(body)}/>}{got && (got.status === 'empty' ? <><Nothing title={t('search.none')} meta={t('search.noneMeta')}/><Source meta={got.meta}/></>
    : <><Head found={got.data} meta={got.meta} text={fareText(body)}/>{(all ? rows : rows.slice(0,5)).map(o=><OfferCard key={o.id} offer={o} low={o.comparable && o.price?.amount === got.data.lowest?.amount}>{o.choiceId && <Pill tone="plain" onClick={()=>choose({of:got.data,offer:o})}>{t('search.pickBack')}</Pill>}</OfferCard>)}
      {!all && rows.length > 5 && <Pill tone="plain" onClick={()=>setAll(true)}>{mix(h=>t('search.more',{n:rows.length-5,at:h[0]}),rows.length-5)}</Pill>}</>)}</FareGate></>
}

// ── 날짜별 달력
/** 요일 머리글. 2023-01-01은 일요일이다. */
const week = () => Array.from({length:7},(_,i)=>weekday(addDays('2023-01-01',i+weekStart())))
function HeatMonth({month,lead,cells,active,onActive,onKey}:{month:string,lead:number,cells:ReturnType<typeof fareMonths>[number]['cells'],active?:Day,onActive:(d:Day)=>void,onKey:(e:KeyboardEvent)=>void}) {
  return <div className="x-month"><h4>{mix(h=>t('cal.month',{y:h[0],n:h[1],text:formatDate({precision:'month',value:month})}),+month.slice(0,4),+month.slice(5))}</h4><div role="group" aria-label={t('cal.fares',monthOf(+month.slice(5)))}>{week().map((w,i)=><span key={i}>{w}</span>)}{cells.map((c,i)=><button key={c.day} type="button" data-cell={c.day} disabled={!c.fare} tabIndex={c.day === active ? 0 : -1} aria-pressed={c.day === active} data-low={c.lowest || undefined}
    style={{gridColumnStart:i ? undefined : lead+1,'--v':c.level === undefined ? 0 : .12+c.level*.46} as React.CSSProperties} aria-label={`${dayLabel(c.day)} ${c.fare ? moneyText({amount:String(c.fare.price),currency:c.fare.currency}) : t('offer.noPrice')}${c.lowest ? t('cal.andLow') : ''}`}
    onClick={()=>onActive(c.day)} onPointerEnter={e=>{ if (e.pointerType === 'mouse' && c.fare) onActive(c.day) }} onKeyDown={onKey}><b>{+c.day.slice(8)}</b><small>{c.fare ? shortMoney(c.fare.price,c.fare.currency) : ''}</small></button>)}</div></div>
}
function Calendar({cond,put,onUse}:{cond:Cond,put:Put,onUse:()=>void}) {
  const today = localDay(), currency = useApp(s=>s.settings?.data.currency ?? 'KRW'), [month,setMonth] = useKept('cal-month',(cond.outbound || today).slice(0,7)), [n,setN] = useKept('cal-n',2), [stay,setStay] = useKept('cal-stay',Math.max(1,nightsOf(cond) || 3))
  const {start,end} = monthRange(month,n,today), fault = faultOf(cond,today,false) ?? (end < today ? t('fault.pastMonth') : undefined), round = cond.tripType === 'roundTrip', body = {...baseOf(cond,currency),start,end,...(round && {roundTripDays:stay})}
  const fares = useFares<'calendar'>(fault ? [] : [{id:'cal',engine:'calendar',label:t('cal.label'),body}]), got = fares.got.get('cal') ?? fares.old.get('cal'), past = !fares.got.has('cal'), locale = useLocale(), root = useRef<HTMLDivElement>(null), [picked,pick] = useState<Day>()
  const rows = got?.data ?? [], months = useMemo(()=>got ? fareMonths(got.data,start,end) : [],[got,start,end,locale]), low = rows.reduce<FareDay|undefined>((a,b)=>!a || b.price < a.price ? b : a,undefined), at = rows.find(r=>r.outbound === picked) ?? low
  const key = (e:KeyboardEvent) => {
    const step = {ArrowRight:1,ArrowLeft:-1,ArrowDown:7,ArrowUp:-7}[e.key]
    if (!step || !at) return
    e.preventDefault()
    for (let d = addDays(at.outbound,step); d >= start && d <= end; d = addDays(d,step)) if (rows.some(r=>r.outbound === d)) { pick(d); root.current?.querySelector<HTMLElement>(`[data-cell="${d}"]`)?.focus(); return }
  }
  return <><div className="k-pair"><Field label={t('cal.start')}><input className="k-input" type="month" min={today.slice(0,7)} value={month} onChange={e=>{ if (e.target.value) setMonth(e.target.value) }}/></Field>{round && <Field label={t('cal.stay')} group><Stepper label={t('cal.stay')} value={stay} min={1} max={30} unit={n=>t('cal.nights',{n})} onChange={setStay}/></Field>}</div>
    <Chips label={t('cal.span')} items={[1,2,3,6].map(k=>({id:String(k),label:t('cal.months',{n:k})}))} value={[String(n)]} onPick={k=>setN(+k)}/>
    <FareGate fares={fares} fault={fault} label={t('cal.open')} outside={cond.to.airport ? <Outside query={body}/> : undefined}>{got && (!rows.length ? <><Nothing title={t('cal.none')} meta={t('cal.noneMeta')}/><Source meta={got.meta}/></>
      : <><header className="x-head">{past ? <p>{t('cal.past')}</p> : <p>{mix(h=>t('cal.lowest',{n:rows.length,at:h[0],money:h[1]}),rows.length,<b>{moneyText({amount:String(low!.price),currency:low!.currency})}</b>)}</p>}<small>{fareText(body)}{t('cal.note')}</small><Source meta={got.meta}/></header>
        <div className="x-heat" ref={root}>{months.map(m=><HeatMonth key={m.month} {...m} active={at?.outbound} onActive={pick} onKey={key}/>)}<div className="x-scale"><small>{t('cal.cheap')}</small><i/><small>{t('cal.dear')}</small><span><i/>{t('offer.low')}</span></div></div>
        {at && <div className="k-tile x-pick" role="status"><p><b>{moneyText({amount:String(at.price),currency:at.currency})}</b><small>{at.returnDate ? t('cal.goBack',{go:dayLabel(at.outbound),back:dayLabel(at.returnDate)}) : t('cal.go',{go:dayLabel(at.outbound)})}</small></p><Pill tone="fill" onClick={()=>{ put({outbound:at.outbound,...(at.returnDate && {back:at.returnDate})}); onUse() }}>{t('cal.use')}</Pill></div>}</>)}</FareGate></>
}

const whereFrom = (at:string) => at ? t('any.from',{at}) : t('any.fromHere')
// ── ICN에서 어디로: 후보와 가격은 지도 위에, 여기에는 순서대로
function Anywhere({cond,onPick}:{cond:Cond,onPick:(t:Target)=>void}) {
  const currency = useApp(s=>s.settings?.data.currency ?? 'KRW'), wishes = useApp(s=>s.data?.wishes), catalog = useCatalog(), from = catalog?.searchAirports(cond.origin,1)[0], ok = /^[A-Z]{3}$/.test(cond.origin)
  const fares = useFares<'explore'>(ok ? [{id:'any',engine:'explore',label:t('pass.where'),body:{origin:cond.origin,currency}}] : []), got = fares.got.get('any') ?? fares.old.get('any'), past = !fares.got.has('any'), [over,setOver] = useOver(), [near] = useKept('x-near',false), [asked,setCap] = useState<number>(), list = useRef<HTMLOListElement>(null)
  const language = useLanguage(), portOf = (d:Destination) => { const a = d.airport ? catalog?.searchAirports(d.airport,1)[0] : undefined; return a && a.iata === d.airport ? a : undefined }
  // 공급자는 목적지 이름을 한국어로만 준다. 다른 언어에서는 공항의 도시 이름을 쓰고, 공항을 모르면 받은 이름을 둔다.
  const nameOf = (d:Destination) => { const a = language === 'ko' ? undefined : portOf(d); return a ? catalog!.cityOf(a,language) : d.name }
  const go = (d:Destination) => { const a = portOf(d), name = nameOf(d); onPick({name,page:name,tongue:tongueOf(name,name === d.name ? 'ko' : language),point:d.point,airport:d.airport ?? '',region:a?.region}) }
  const km = (p?:Point) => from && p ? distanceKm(from.point,p) : undefined
  const rows = useMemo(()=>(got?.data ?? []).map(d=>({key:'x:d:'+d.destinationId,d,km:km(d.point),price:d.flightPrice ? Number(d.flightPrice.amount) : undefined})).sort((a,b)=>(a.price ?? Infinity)-(b.price ?? Infinity)),[got,from])
  const prices = rows.flatMap(r=>r.price ?? []), min = prices[0] ?? 0, max = prices.at(-1) ?? 0, cap = capIn(asked,min,max), limit = cap ?? max, inside = (c:number|undefined,p?:number) => c === undefined || (p !== undefined && p <= c), shown = rows.filter(r=>inside(cap,r.price))
  // 막대를 끄는 동안에는 목록만 따라오고, 멈추면 지도의 핀을 거른다
  const [still,settle] = useState<number>()
  useEffect(()=>{ const timer = setTimeout(()=>settle(cap),160); return () => clearTimeout(timer) },[cap])
  // 받은 결과가 없으면 담아 둔 희망을 가격 없이 놓는다
  const own = useMemo(()=>(wishes ?? []).flatMap(w=>w.position ? [{key:'x:w:'+w.id,w,point:{lng:w.position.lng,lat:w.position.lat}}] : []),[wishes])
  const spots:Spot[] = got ? rows.filter(r=>r.d.point && inside(capIn(still,min,max),r.price)).map(r=>({key:r.key,point:r.d.point!,label:nameOf(r.d),meta:r.km && kmText(r.km) || undefined,price:fares.price('any',r.d.flightPrice,t('any.suggested')),low:!past && r.price === min,onPick:()=>go(r.d)}))
    : own.map(({key,w,point})=>({key,point,label:w.title,meta:km(point) ? kmText(km(point)!) : undefined,kind:'wish',onPick:()=>onPick({name:w.title,wishId:w.id,region:w.region,point,airport:w.airports[0] ?? ''})}))
  const at = spots.find(s=>s.key === over)
  // 지도에서 가리킨 핀의 줄을 보이는 곳으로 데려온다
  useEffect(()=>{ if (over && !list.current?.matches(':hover,:focus-within')) list.current?.querySelector(`[data-key="${CSS.escape(over)}"]`)?.scrollIntoView({block:'nearest'}) },[over])
  const row = (key:string,name:string,meta:string,price:string|undefined,pick:()=>void) => <li key={key}><button type="button" data-key={key} data-on={over === key || undefined} onPointerEnter={()=>setOver(key)} onPointerLeave={()=>setOver(undefined)} onFocus={e=>{ if (e.target.matches(':focus-visible')) setOver(key) }} onBlur={()=>setOver(undefined)} onClick={pick}><span><b>{name}</b><small>{meta}</small></span>{price && <strong>{price}</strong>}<ArrowRight/></button></li>
  return <>{near && cond.to.point ? <TargetMap cond={cond} onTo={onPick}/> : <OnMap origin={cond.origin} spots={spots} lines={at ? [at.point] : []} frame={from && spots.length ? {key:cond.origin+(got ? got.meta?.fetchedAt ?? 'got' : 'own'),points:[from.point,...spots.map(s=>s.point)]} : undefined}/>}
    <FareGate fares={fares} label={whereFrom(cond.origin)} fault={ok ? undefined : t('fault.origin')}>{got && (!rows.length ? <><Nothing title={t('any.none')}/><Source meta={got.meta}/></>
    : <><header className="x-head"><p>{past ? t('any.past',{n:rows.length}) : !prices.length ? t('any.noPrices',{n:rows.length}) : cap === undefined ? mix(h=>t('any.lowest',{n:prices.length,at:h[0],money:h[1]}),prices.length,<b>{moneyText({amount:String(min),currency})}</b>) : mix(h=>t('any.within',{n:shown.length,money:h[0],at:h[1]}),<b>{moneyText({amount:String(Math.round(limit)),currency})}</b>,shown.length)}</p><small>{mix(h=>t('any.note',{at:h[0]}),cond.origin)}</small><Source meta={got.meta}/></header>
      {max > min && <label className="x-cap"><span>{t('any.budget')}</span><input type="range" min={min} max={max} step={(max-min)/60} value={limit} aria-valuetext={moneyText({amount:String(Math.round(limit)),currency})} onChange={e=>setCap(+e.target.value)}/></label>}
      <ol className="x-dest" ref={list}>{shown.map(({key,d,km})=>row(key,nameOf(d),[d.airport,d.start && spanText(d.start,d.end),d.stops === 0 ? t('leg.direct') : d.stops && t('any.stops',{n:d.stops}),km && kmText(km)].filter(Boolean).join(comma()),d.flightPrice ? moneyText(d.flightPrice) : t('offer.noPrice'),()=>go(d)))}</ol></>)}</FareGate>
    {!got && own.length > 0 && <><h4>{t('any.wishes')}</h4><ol className="x-dest" ref={list}>{own.map(({key,w,point})=>row(key,w.title,[w.airports[0],km(point) && t('map.straight',{km:kmText(km(point)!)})].filter(Boolean).join(comma()),undefined,()=>onPick({name:w.title,wishId:w.id,region:w.region,point,airport:w.airports[0] ?? ''})))}</ol></>}</>
}

type Kind = 'search'|'calendar'|'explore'
export function Flights({cond,put,onTarget}:{cond:Cond,put:Put,onTarget:(t:Target)=>void}) {
  const [kind,setKind] = useKept<Kind>('fare-kind','search')
  return <><Chips label={t('find.how')} items={[{id:'search',label:t('find.search')},{id:'calendar',label:<><CalendarSearch/>{t('find.calendar')}</>},{id:'explore',label:whereFrom(cond.origin)}]} value={[kind]} onPick={setKind}/>
    {kind === 'search' ? <Search cond={cond} onTo={onTarget}/> : kind === 'calendar' ? <><TargetMap cond={cond} onTo={onTarget}/><Calendar cond={cond} put={put} onUse={()=>setKind('search')}/></> : <Anywhere cond={cond} onPick={to=>{ onTarget(to); setKind('search') }}/>}</>
}
