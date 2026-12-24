import { useMemo, useState } from 'react'
import { BookOpen, CalendarX, CloudSun, Coins, ExternalLink, Flag, Landmark, MapPin, ShieldAlert, Stamp, Thermometer } from 'lucide-react'
import type { Climate, Holiday, Language, Rate, TravelAlert, Weather, WikiPlace, WikiSummary } from '../../../shared/index.ts'
import { atlas } from '../../app/atlas.ts'
import { localDay } from '../../app/derive.ts'
import { useApp, useLive } from '../../app/state.ts'
import { formatDate, formatNumber, getLanguage, getLocale, serverText, useLanguage } from '../../i18n/index.ts'
import { Pill } from '../../ui/index.ts'
import { useAsk, useCatalog } from '../plan/data.ts'
import { Answer, Busy, Chips, DemoOnly, Failure, Fold, mix, MoneyInput, Nothing, Source } from '../plan/kit.tsx'
import { comma, addDays, convert, dayLabel, daysBetween, fixed, kmText, moneyText, monthOf, rateDates, readMoney, regionText, weekday, type MoneyDraft } from '../plan/logic.ts'
import { useKeys } from '../settings/Connections.tsx'
import { t } from './i18n/index.ts'
import { holidayLabel, languageName, tongueOf, visaText, type Cond, type Target } from './logic.ts'

const clock = (s?:string) => s?.slice(11,16) ?? '—', share = (s?:string) => s ? (+s.slice(11,13)*60+ +s.slice(14,16))/1440 : undefined
/** 해가 지나는 길. 밑줄이 하루, 호가 낮이다. */
function Sun({day}:{day:Weather['days'][number]}) {
  const a = share(day.sunriseLocal), b = share(day.sunsetLocal)
  if (a === undefined || b === undefined) return null
  const x1 = 20+a*260, x2 = 20+b*260
  return <svg className="x-sun" viewBox="0 0 300 96" role="img" aria-label={t('sun.label',{rise:clock(day.sunriseLocal),set:clock(day.sunsetLocal)})}><line x1={20} x2={280} y1={70} y2={70}/><path d={`M${x1} 70Q${(x1+x2)/2} -34 ${x2} 70Z`}/><circle cx={(x1+x2)/2} cy={18} r={7}/><text x={x1} y={88}>{clock(day.sunriseLocal)}</text><text x={x2} y={88}>{clock(day.sunsetLocal)}</text></svg>
}
function Forecast({to,cond}:{to:Target,cond:Cond}) {
  const live = useLive(), today = localDay(), p = to.point!, asked = useAsk<Weather>(`forecast:${p.lng},${p.lat}:${today}`,live && (signal=>live.api.weather.forecast({point:p,start:addDays(today,-1),end:addDays(today,16)},signal)))
  const [picked,pick] = useState<string>()
  return <Answer of={asked} what={t('sky.object')} name={t('sky.name')} busy={t('sky.reading')} demo={!live} empty={t('sky.none')}>{data=>{
    const lo = Math.min(...data.days.map(d=>d.minC ?? 99)), hi = Math.max(...data.days.map(d=>d.maxC ?? -99)), span = hi-lo || 1, trip = data.days.find(d=>d.day === cond.outbound), at = data.days.find(d=>d.day === picked) ?? trip ?? data.days[0]
    return <>{cond.outbound && !trip && daysBetween(today,cond.outbound) > 0 && <p><b>{mix(h=>t('sky.notYet',{day:h[0]}),dayLabel(cond.outbound))}</b>{mix(h=>t('sky.until',{day:h[0]}),dayLabel(data.days.at(-1)!.day))}</p>}
      <div className="x-days" role="group" aria-label={t('sky.byDay')}>{data.days.map(d=><button key={d.day} type="button" aria-pressed={d === at} data-trip={d.day >= cond.outbound && d.day <= cond.back || undefined} onClick={()=>pick(d.day)} aria-label={`${dayLabel(d.day)} ${d.minC === undefined ? t('sky.noMin') : t('sky.min',{n:fixed(d.minC,0)})} ${d.maxC === undefined ? t('sky.noMax') : t('sky.max',{n:fixed(d.maxC,0)})}${d.rainChancePct !== undefined ? ' '+t('sky.rainChance',{n:d.rainChancePct}) : ''}`}><small>{weekday(d.day)}</small><b>{+d.day.slice(8)}</b><em>{d.maxC === undefined ? '—' : fixed(d.maxC,0)+'°'}</em><span>{d.minC !== undefined && d.maxC !== undefined && <i style={{top:`${(hi-(d.maxC ?? hi))/span*100}%`,bottom:`${((d.minC ?? lo)-lo)/span*100}%`}}/>}</span><em>{d.minC === undefined ? '—' : fixed(d.minC,0)+'°'}</em><small data-rain={(d.rainChancePct ?? 0) >= 50 || undefined}>{d.rainChancePct !== undefined ? d.rainChancePct+'%' : ''}</small></button>)}</div>
      <p role="status"><b>{dayLabel(at.day)}</b> {[at.minC !== undefined && at.maxC !== undefined && t('fare.between',{from:fixed(at.minC,0)+'°',to:fixed(at.maxC,0)+'°'}),at.rainMm !== undefined && t('sky.rain',{n:formatNumber(at.rainMm,{useGrouping:false})}),at.rainChancePct !== undefined && t('sky.chance',{n:at.rainChancePct})].filter(Boolean).join(comma())}</p><Sun day={at}/><small>{mix(h=>t('sky.local',{zone:h[0]}),data.zone)}</small></>
  }}</Answer>
}
/** 기온과 비는 단위가 달라 두 그림으로 나누고 같은 달 축을 쓴다. */
function ClimateChart({data,month}:{data:Climate,month:number}) {
  const [over,setOver] = useState<number>(), at = data.months.find(m=>m.month === (over ?? month)) ?? data.months[0]
  const temps = data.months.flatMap(m=>m.meanC ?? []), lo = Math.min(...temps,0), hi = Math.max(...temps,0)+1, y = (c:number) => 8+(hi-c)/(hi-lo)*78, x = (m:number) => 12.5+(m-1)*25, wet = Math.max(1,...data.months.map(m=>m.meanMonthlyRainMm ?? 0))
  const line = data.months.filter(m=>m.meanC !== undefined).map(m=>`${x(m.month)} ${y(m.meanC!)}`)
  return <div className="x-climate" onPointerLeave={()=>setOver(undefined)}><p role="status"><b>{mix(h=>t('clim.month',{...monthOf(at.month),at:h[0]}),at.month)}</b> <i className="t"/>{t('clim.mean')}{at.meanC === undefined ? t('local.noData') : fixed(at.meanC,1)+'°'} <i className="r"/>{t('clim.rain')}{at.meanMonthlyRainMm === undefined ? t('local.noData') : Math.round(at.meanMonthlyRainMm)+'mm'}</p>
    <div><svg viewBox="0 0 300 190" aria-hidden><rect className="c" x={x(at.month)-12.5} width={25} height={190} rx={8}/>{lo < 0 && <line className="z" x2={300} y1={y(0)} y2={y(0)}/>}<path className="t" d={'M'+line.join('L')}/><circle className="t" cx={x(at.month)} cy={y(at.meanC ?? 0)} r={at.meanC === undefined ? 0 : 5}/>
      {data.months.map(m=>m.meanMonthlyRainMm === undefined ? null : <rect key={m.month} className="r" data-on={m === at || undefined} x={x(m.month)-6} width={12} y={168-m.meanMonthlyRainMm/wet*62} height={m.meanMonthlyRainMm/wet*62+2} rx={3.5}/>)}{data.months.map(m=><text key={m.month} x={x(m.month)} y={186}>{m.month}</text>)}</svg>
      <div role="group" aria-label={t('clim.byMonth')}>{data.months.map(m=><button key={m.month} type="button" aria-label={t('clim.value',{...monthOf(m.month),mean:m.meanC === undefined ? t('local.noData') : fixed(m.meanC,1)+(getLanguage() === 'ko' ? '' : '°'),rain:m.meanMonthlyRainMm === undefined ? t('local.noData') : t('clim.mm',{n:Math.round(m.meanMonthlyRainMm)})})} onPointerEnter={()=>setOver(m.month)} onFocus={()=>setOver(m.month)} onBlur={()=>setOver(undefined)}/>)}</div></div>
    <small>{mix(h=>t('climate.years',{from:h[0],to:h[1]}),data.firstYear,data.lastYear)}{t('climate.used',{...monthOf(at.month),years:at.yearsUsed})}</small></div>
}
function ClimateBox({to,cond}:{to:Target,cond:Cond}) {
  const live = useLive(), p = to.point!, asked = useAsk<Climate>(`climate:${p.lng},${p.lat}`,live && (signal=>live.api.weather.climate({point:p},signal)))
  return <Answer of={asked} what={t('clim.object')} name={t('clim.name')} busy={t('clim.reading')} demo={!live} empty={t('clim.none')}>{data=><ClimateChart data={data} month={+cond.outbound.slice(5,7) || 1}/>}</Answer>
}
function Fx({codes}:{codes:string[]}) {
  const live = useLive(), home = useApp(s=>s.settings?.data.currency ?? 'KRW'), foreign = codes.filter(c=>c !== home), [money,setMoney] = useState<MoneyDraft>({amount:'100',currency:foreign[0] ?? home})
  const quote = money.currency, asked = useAsk<Rate[]>(quote !== home && `fx:${home}:${quote}`,live && (signal=>live.api.fx.rates({base:home,quotes:[quote]},signal))), read = readMoney(money)
  if (!foreign.length) return <p>{mix(h=>t('rate.same',{code:h[0]}),home)}</p>
  return <><MoneyInput label={t('rate.amount')} value={money} onChange={setMoney}/>{read.error && <small role="alert">{read.error}</small>}<Answer of={asked} what={t('rate.object')} name={t('local.fx')} busy={t('rate.reading')} demo={!live} empty={t('rate.none')}>{(data,meta)=>{ const v = read.money && convert(read.money,home,data), rate = data.find(r=>r.quote === quote)?.rate; return v ? <p className="x-fx"><b>{mix(h=>t('rate.about',{money:h[0]}),moneyText(v))}</b><small>{rate ? `1 ${quote} = ${formatNumber(1/rate,{maximumSignificantDigits:5})} ${home}, ` : ''}{mix(h=>t('rate.date',{date:h[0]}),rateDates(data,[quote]))}{meta?.cached && t('two.before')}</small></p> : null }}</Answer></>
}
function Days({region,cond}:{region:string,cond:Cond}) {
  const live = useLive(), from = cond.outbound || localDay(), year = +from.slice(0,4), until = +addDays(cond.back || from,14).slice(0,4), ask = (y:number) => live && ((signal:AbortSignal)=>live.api.holidays({region,year:y},signal))
  // 해를 넘기거나 연말이면 이듬해도 함께 본다
  const asked = useAsk<Holiday[]>(`holidays:${region}:${year}`,ask(year)), next = useAsk<Holiday[]>(until > year && `holidays:${region}:${until}`,ask(until)), [all,setAll] = useState(false)
  // 물어본 해를 모두 읽었을 때만 겹치는 날이 없다고 말한다
  const parts = [{y:year,a:asked},...(until > year ? [{y:until,a:next}] : [])], failed = parts.filter(p=>p.a.phase === 'fail'), none = parts.filter(p=>p.a.phase === 'done' && p.a.empty).map(p=>p.y), rows = parts.flatMap(p=>p.a.data ?? [])
  if (!live && asked.phase !== 'done') return <DemoOnly what={t('holi.object')}/>
  if (parts.some(p=>p.a.phase === 'busy')) return <Busy what={t('holi.reading')}/>
  if (failed.length === parts.length) return <Failure error={asked.error!} onRetry={()=>failed.forEach(p=>p.a.retry())} what={t('holi.name')}/>
  if (none.length === parts.length) return <Nothing title={t('holi.none',{years:none.join(comma())})}/>
  const near = rows.filter(h=>h.date >= addDays(from,-7)), hit = (h:Holiday) => h.date >= cond.outbound && h.date <= cond.back, list = all ? rows : near.slice(0,5), gaps = [...failed.map(p=>t('holi.unread',{year:p.y})),...none.map(y=>t('holi.empty',{year:y}))], whole = parts.every(p=>(p.a.phase === 'done' && !p.a.empty) || !cond.outbound || +cond.outbound.slice(0,4) > p.y || +(cond.back || cond.outbound).slice(0,4) < p.y)
  return <><p>{!cond.outbound ? t('holi.needDates') : rows.some(hit) ? <b>{t('holi.overlap')}</b> : whole ? t('holi.clear') : t('holi.unsure')}{gaps.length > 0 && gaps.map(text=>t('holi.stop',{text})).join('')}{t('holi.note')}</p>
    {failed.length > 0 && <div><Pill tone="plain" onClick={()=>failed.forEach(p=>p.a.retry())}>{mix(h=>t('holi.again',{years:h[0]}),failed.map(p=>t('holi.year',{year:p.y})).join(comma()))}</Pill></div>}
    <ul className="x-holi">{list.map(h=><li key={h.date+h.name} data-hit={hit(h) || undefined}><b>{dayLabel(h.date)}</b><span>{holidayLabel(h,region)}{h.computed && t('holi.computed')}{!h.national && <small>{mix(hole=>t('holi.partly',{where:hole[0]}),h.subdivisions.join(comma()) || t('break.somewhere'))}</small>}</span></li>)}</ul>{!all && rows.length > list.length && <Pill tone="plain" onClick={()=>setAll(true)}>{t('holi.all')}</Pill>}{region !== 'KR' && <small>{t('holi.english')}</small>}
    <Source meta={(asked.meta ?? next.meta)}/></>
}
function Page({title,language}:{title:string,language:Language}) {
  const live = useLive(), asked = useAsk<WikiSummary>(`wiki:${language}:${title}`,live && (signal=>live.api.wiki.summary({title,language},signal)))
  return <Answer of={asked} what={t('wiki.object')} name={t('wiki.name')} busy={t('wiki.reading')} demo={!live}>{d=><div className="x-wiki"><p>{d.extract ?? t('wiki.none')}</p><small><a href={d.url} target="_blank" rel="noreferrer">{mix(h=>t('wiki.open',{title:h[0]}),d.title)}</a>, {serverText(d.attribution,d.detail)}</small></div>}</Answer>
}
const languageLabel = (l:Language) => l === 'ko' ? t('wiki.ko') : l === 'en' ? t('wiki.en') : new Intl.DisplayNames(getLocale(),{type:'language'}).of(l)!
/** 여는 순간의 화면 언어로 묻는다. 그 뒤에 화면 언어를 바꿔도 다시 묻지 않고, 여기서 읽을 말을 고를 때만 바뀐다. */
function Wiki({to}:{to:Target}) {
  const live = useLive(), catalog = useCatalog(), ui = useLanguage(), p = to.point!, [language,setLanguage] = useState<Language>(getLanguage), [open,setOpen] = useState<number>(), asked = useAsk<WikiPlace[]>(`near:${language}:${p.lng},${p.lat}`,live && (signal=>live.api.wiki.nearby({point:p,radiusM:10000,language},signal)))
  // 소개는 공개 지명으로만 묻는다. 이름이 적힌 말의 위키에 쓰고, 영어판에는 가까운 공항의 도시 이름도 쓴다.
  const near = catalog?.nearestAirports(p,1)[0], city = near?.city.split(/[(,]/)[0].trim(), latin = near && near.distanceKm < 60 && city && /^[A-Za-z .'-]+$/.test(city) ? city : undefined, tongue = to.page ? to.tongue ?? tongueOf(to.page,'ko') : undefined, page = tongue === language ? to.page : language === 'en' && to.page ? latin : undefined, tongues = [...new Set([ui,...(language === 'en' ? [] : [language]),'en' as const])]
  return <>{live && tongues.length > 1 && <Chips label={t('wiki.readIn')} items={tongues.map(id=>({id,label:languageLabel(id)}))} value={[language]} onPick={setLanguage}/>}{live && (page ? <Page title={page} language={language}/> : <small>{mix(h=>t('wiki.noName',{language:h[0]}),language === 'en' ? t('wiki.enEdition') : language === 'ko' ? t('wiki.koEdition') : languageLabel(language))}</small>)}
    <Answer of={asked} what={t('wiki.nearObject')} name={t('wiki.nearName')} busy={t('wiki.nearReading')} demo={!live} empty={t('wiki.nearNone')}>{rows=><ul className="x-near">{rows.slice(0,12).map(r=><li key={r.pageId}><button type="button" aria-expanded={open === r.pageId} onClick={()=>{ setOpen(open === r.pageId ? undefined : r.pageId); if (open !== r.pageId) atlas.place(r.point,13) }}><MapPin/><b>{r.title}</b><small>{kmText(r.distanceM/1000)}</small></button>{open === r.pageId && <Page title={r.title} language={language}/>}</li>)}</ul>}</Answer></>
}
function Alerts({region}:{region:string}) {
  const live = useLive(), [keys] = useKeys(), has = !!keys?.travelAlarm.registered, asked = useAsk<TravelAlert[]>(has && `alert:${region}`,live && (signal=>live.api.alerts({region},signal)))
  const link = <a className="pill plain x-out" href="https://www.0404.go.kr/" target="_blank" rel="noreferrer"><ExternalLink/><span>{t('alert.mofa')}</span></a>
  if (!has) return <><p>{t('alert.noKey')}</p><div>{link}</div></>
  return <><Answer of={asked} what={t('alert.object')} name={t('local.alerts')} busy={t('alert.reading')} empty={t('alert.none')}>{rows=><ul className="x-holi">{rows.map((a,i)=><li key={i}><b>{a.level ?? t('alert.noLevel')}</b><span>{serverText(a.notice,a.detail)}<small>{[a.area,a.effectiveDate && formatDate({precision:'day',value:a.effectiveDate})].filter(Boolean).join(comma())} <a href={a.officialUrl} target="_blank" rel="noreferrer">{t('alert.source')}</a></small></span></li>)}</ul>}</Answer><div>{link}</div></>
}
export function Local({cond}:{cond:Cond}) {
  const catalog = useCatalog(), passport = useApp(s=>s.settings?.data.passportCountry ?? 'KR'), {to} = cond, info = to.region ? catalog?.country(to.region) : undefined, language = useLanguage(), shown = to.region ? catalog?.countryDisplay(to.region,language) : undefined, visa = useMemo(()=>to.region && to.region !== passport ? catalog?.visaReference(passport,to.region) : undefined,[catalog,passport,to.region])
  if (!to.name) return <Nothing title={t('local.ask')} meta={t('local.askMeta')}/>
  const key = to.name+to.point?.lng, v = visa && visaText(visa.value)
  return <div className="x-local" key={key}>
    {to.point ? <><Fold id="forecast" icon={<CloudSun/>} title={t('local.forecast')} open><Forecast to={to} cond={cond}/></Fold><Fold id="climate" icon={<Thermometer/>} title={t('local.climate')}><ClimateBox to={to} cond={cond}/></Fold></> : <Nothing title={t('local.needCity')} meta={t('local.needCityMeta')}/>}
    {info && <Fold id="fx" icon={<Coins/>} title={t('local.fx')} meta={info.currencies.join(comma())}><Fx codes={info.currencies}/></Fold>}
    {to.region && <Fold id="holidays" icon={<CalendarX/>} title={t('local.holidays')}><Days region={to.region} cond={cond}/></Fold>}
    {to.point && <Fold id="wiki" icon={<BookOpen/>} title={t('local.sights')}><Wiki to={to}/></Fold>}
    {info && <Fold id="country" icon={<Flag/>} title={t('local.country')} meta={shown?.name}><dl className="k-lines"><div><dt>{t('local.capital')}</dt><dd>{shown?.capitals.join(comma()) || t('local.noData')}</dd></div><div><dt>{t('local.language')}</dt><dd>{info.languages.map(languageName).join(comma())}</dd></div><div><dt>{t('local.money')}</dt><dd>{info.currencies.join(comma())}</dd></div></dl></Fold>}
    {to.region && to.region !== 'KR' && <Fold id="alerts" icon={<ShieldAlert/>} title={t('local.alerts')}><Alerts region={to.region}/></Fold>}
    {visa && v && <Fold id="visa" icon={<Stamp/>} title={t('local.visa')} meta={t('local.reference')}><p><b>{v.title}</b><br/>{v.meta}</p><small>{mix(h=>t('local.visaMeta',{passport:h[0],date:h[1],source:h[2]}),passport === 'KR' ? t('local.korea') : regionText(passport),formatDate({precision:'day',value:visa.asOf}),visa.source)}</small><div><a className="pill plain x-out" href={visa.officialUrl} target="_blank" rel="noreferrer"><Landmark/><span>{t('local.official')}</span></a></div></Fold>}
  </div>
}
