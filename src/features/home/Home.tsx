import { useEffect, useReducer, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, FolderOpen, FolderPlus, FolderSearch, Heart, ImagePlus, Luggage, MapPinPlus, RefreshCw, Route, X } from 'lucide-react'
import type { ArchiveLocation, Result } from '../../../shared/api.ts'
import { Glass, Island, Pill, PhotoCard, Vernier } from '../../ui/index.ts'
import { atlas } from '../../app/atlas.ts'
import { agoText, dateText, firstSentence, monthIndex, nearest, rangeText, tripRoute, yearText } from '../../app/derive.ts'
import { cut, listed, t } from '../../app/i18n/index.ts'
import { getLanguage, messageOf } from '../../i18n/index.ts'
import { useLayout } from '../../app/layout.ts'
import { renew } from '../../app/renew.ts'
import { allMoments, isEmpty, momentOf, stats, timelineOf } from '../../app/model.ts'
import { amend, back, enterDemo, getState, load, offlineOf, open, pickPoint, placeNow, selectPin, set, themeOf, useApp, useLive, useNotice } from '../../app/state.ts'
import { mapTokens } from '../../app/theme.ts'
import { useShown } from '../../app/usePhoto.ts'
import { useYearColors } from '../../app/useYearColors.ts'
import { mapMessages } from '../../map/messages.ts'
import './home.css'

/** 왼쪽 위 제목과 필터 집계. 읽는 중에는 집계를 비운다. */
function Head() {
  const data = useApp(s=>s.data), view = useApp(s=>s.view), detail = useApp(s=>s.detail), live = useLive()
  const offline = useApp(s=>!!s.settings && offlineOf(s)), empty = useApp(isEmpty)
  const {regions,tripIds,days} = stats(data,view.year)
  const plans = data?.trips.filter(x=>x.phase === 'planning').length ?? 0
  // error는 연결만이 아니라 그리기 실패로도 온다. 그 안내는 연결이나 데모 여부와 상관없이 보이고, 연결 실패는 개인 화면에서만 알린다.
  const fault = detail?.state === 'error' ? detail.message && detail.message !== mapMessages(getLanguage()).detailError ? detail.message : live && !offline && t('home.mapFailed') : undefined
  return <header className="head">
    <h1>{t('app.title')}</h1>
    <p>{data && !empty && (view.lens === 'record'
      ? <>{view.year && <b>{cut(yearText(view.year)+' ',view.year)}</b>}<button type="button" onClick={()=>open({screen:'passport',params:{}})} title={t('home.openPassport')}>{cut(t('home.regions',{n:regions.size}),regions.size)}</button>{t('list.sep')}<span>{cut(t('home.trips',{n:tripIds.size}),tripIds.size)}</span>{/^(ja|zh)/.test(getLanguage()) ? '' : ' '}<span>{cut(t('home.days',{n:days.size}),days.size)}</span></>
      : <><span>{cut(t('home.wishes',{n:data.wishes.length}),data.wishes.length)}</span> <span>{cut(t('home.planning',{n:plans}),plans)}</span></>)}</p>
    {!!data?.issues.length && <p className="line"><button type="button" onClick={()=>open({screen:'settings',params:{tab:'archive'}})}>{cut(t('home.issues',{n:data.issues.length}),data.issues.length)}</button></p>}
    {/* 지도 그림 자체를 못 읽은 것은 연결과 무관하다. 무엇이 문제인지는 지도가 직접 알린다. */}
    {detail?.state === 'localError' ? <p className="line"><button type="button" onClick={()=>renew({folder:false})}>{t('home.reopenMap')}</button></p>
      : fault ? <p className="line">{fault} <button type="button" onClick={atlas.retryDetail}>{t('common.retry')}</button></p>
      : offline ? <p className="line">{t('home.offline')}</p>
      : detail?.state === 'noWebGL' ? <p className="line">{t('home.noWebgl')}</p> : null}
  </header>
}

/** 카드에서 핀까지 실 한 가닥. 지도가 매 프레임 알려 주는 좌표를 React를 거치지 않고 바로 그린다. */
function Thread({pinKey,card,hidden,color}:{pinKey?:string,card:RefObject<HTMLElement|null>,hidden:boolean,color:string}) {
  const svg = useRef<SVGSVGElement>(null)
  useEffect(()=>{
    const root = svg.current!, [under,line] = root.querySelectorAll('path'), [from,to] = root.querySelectorAll('circle')
    return atlas.onAnchor(a=>{
      const box = card.current
      const seen = !hidden && !!box && !!a?.visible && a.pinKey === pinKey && a.x > box.offsetLeft+box.offsetWidth+24
      root.classList.toggle('seen',seen)
      if (!seen) return
      // 핀 테두리 바로 앞에서 멈춰 묶음의 숫자를 가리지 않는다
      const tx = a!.x-15, ty = a!.y+3
      const x = box!.offsetLeft+box!.offsetWidth-1, y = box!.offsetTop+Math.min(150,box!.offsetHeight*.36), dx = Math.max(40,(a!.x-x)*.5)
      const d = `M${x} ${y}C${x+dx} ${y} ${tx-dx*.6} ${ty+42} ${tx} ${ty}`
      under.setAttribute('d',d); line.setAttribute('d',d)
      from.setAttribute('cx',String(x)); from.setAttribute('cy',String(y))
      to.setAttribute('cx',String(tx)); to.setAttribute('cy',String(ty))
    })
  },[pinKey,hidden,card])
  return <svg ref={svg} className="thread" aria-hidden style={{'--y':color} as CSSProperties}><path pathLength={1}/><path pathLength={1}/><circle r={5}/><circle r={3.5}/></svg>
}

function Memory() {
  const moment = useApp(momentOf), rows = allMoments(useApp(s=>s.data))
  const theme = useApp(themeOf)
  const {colors,time} = useYearColors()
  const shown = useShown(moment), day = useApp(s=>s.day), ref = useRef<HTMLElement>(null), flown = useRef('')
  const away = () => atlas.moving && !atlas.following
  const [tucked,setTucked] = useState(away)
  useEffect(()=>{
    let timer = 0
    setTucked(away())
    const off = atlas.onMoving(yes=>{
      // 카드를 넘겨 지도가 따라가는 동안에는 비켜서지 않는다. 잇달아 누를 수 있어야 한다.
      if (yes && atlas.following) return
      clearTimeout(timer)
      if (yes) setTucked(true)
      else timer = window.setTimeout(()=>setTucked(false),180)
    })
    return () => { off(); clearTimeout(timer) }
  },[])
  // 사진으로 날아간 자리의 표식. 어느 길로든 돌아갔으면 지운다.
  useEffect(()=>{ const clear = () => { flown.current = '' }; addEventListener('popstate',clear); return () => removeEventListener('popstate',clear) },[])
  if (!shown || !moment) return null
  const {entry,place,point,pinKey,year} = shown.moment, first = firstSentence(entry.text)
  const color = year ? colors[year-time.first] : mapTokens.mercator[theme].pin
  const at = rows.findIndex(m=>m.id === shown.moment.id)
  // 연도로 거른 채 그 해를 벗어나면 필터도 카드를 따라간다. 눈금·집계·핀이 늘 같은 해를 가리킨다.
  const step = (d:number) => {
    const m = rows[at+d]
    if (!m) return
    flown.current = ''
    if (m.pinKey) selectPin(m.pinKey,m.id)
    const {year:only} = getState().view
    amend({...(!m.pinKey && {momentId:m.id,selection:{}}),...(only && {year:m.year})})
    if (m.point) atlas.reveal(m.point)
  }
  const read = () => open({screen:'trip',params:{tripId:shown.moment.tripId,entryId:entry.id}})
  const dates = () => open({screen:'dates',params:{date:shown.moment.key || undefined,tripId:shown.moment.tripId,entryId:entry.id}})
  // 사진 → 핀으로 날아가고, 그 자리에서 다시 누르면 들어오기 전 화면으로 돌아온다. 카드를 넘겼으면 새 기록의 자리로 간다.
  const fly = () => {
    if (!point) return dates()
    if ((atlas.camera?.zoom ?? 0) > 9 && getState().view.selection.pinKey === pinKey && flown.current === placeNow()) return back()
    open({selection:{pinKey},momentId:shown.moment.id})
    flown.current = placeNow()
    atlas.place(point)
  }
  return <>
    <Thread pinKey={pinKey} card={ref} hidden={tucked} color={color}/>
    <PhotoCard ref={ref} id={shown.moment.id} src={shown.url} alt={(entry.photos.find(p=>p.hash === shown.moment.cover)?.caption) ?? t('photo.of',{name:place?.name ?? shown.moment.tripTitle})}
      quote={first || place?.name || shown.moment.tripTitle} color={color} tucked={tucked}
      eyebrow={agoText(shown.moment,day)} date={dateText(entry.when.date)} title={entry.title ?? place?.name ?? shown.moment.tripTitle}
      text={shown.failed?.() ?? (shown.url ? entry.text : shown.moment.tripTitle)} onOpen={fly} openLabel={point ? t('home.fly') : t('home.openDate')}
      onRead={read}
      onHover={yes=>{ if (yes && pinKey && !atlas.moving) atlas.ripple(pinKey) }}
      footer={<nav aria-label={t('home.flip')}><button type="button" className="icon" disabled={at <= 0} onClick={()=>step(-1)} aria-label={t('home.prev')}><ChevronLeft/></button>
        {shown.retry ? <Pill tone="plain" icon={<RefreshCw/>} onClick={shown.retry}>{t('home.reloadPhoto')}</Pill> : point ? entry.favorite && <Heart className="love" aria-label={t('word.favorite')}/> : <Pill tone="plain" icon={<CalendarDays/>} onClick={dates}>{t('home.byDate')}</Pill>}
        <button type="button" className="icon" disabled={at < 0 || at >= rows.length-1} onClick={()=>step(1)} aria-label={t('home.next')}><ChevronRight/></button></nav>}/>
  </>
}

/** 고른 핀·나라 요약 */
function Summary() {
  const selection = useApp(s=>s.view.selection), momentId = useApp(s=>s.view.momentId), data = useApp(s=>s.data), rows = allMoments(data), {colors,time} = useYearColors()
  if (!data) return null
  const close = <button type="button" className="icon" onClick={back} aria-label={t('common.close')}><X/></button>
  const key = selection.pinKey
  if (!key) return null
  if (key.startsWith('wish:')) {
    const wish = data.wishes.find(w=>'wish:'+w.id === key)
    return wish ? <Island id={key} title={wish.title} meta={listed(wish.months.length && wish.months.map(month=>t('date.month',{month})).join(' '),wish.reason)}>
      <Pill tone="fill" onClick={()=>open({screen:'plan',params:{tab:'wishes',wishId:wish.id}})}>{t('wish.inPlan')}</Pill>{close}</Island> : null
  }
  const trip = data.trips.find(x=>key.startsWith(x.id))
  if (!trip) return null
  const own = rows.filter(m=>m.tripId === trip.id), year = own[0]?.year, photos = own.reduce((n,m)=>n+m.entry.photos.length,0)
  const path = tripRoute(trip,trip.phase === 'planning' ? 'planned' : 'actual')
  return <Island id={trip.id} color={year ? colors[year-time.first] : undefined} title={trip.title}
    meta={listed(t('common.placesCount',{n:trip.places.length}),photos && t('common.photosCount',{n:photos}),rangeText(trip.start,trip.end))}>
    {path.length > 0 && <Pill tone="fill" icon={<Route/>} onClick={()=>atlas.fit([path[0].from,...path.map(p=>p.to)])}>{t('trip.route')}</Pill>}
    <Pill tone="plain" icon={<CalendarDays/>} onClick={()=>open({screen:trip.phase === 'planning' ? 'plan' : 'trip',params:{tripId:trip.id,entryId:trip.phase === 'planning' ? undefined : own.find(m=>m.id === momentId)?.entry.id}})}>{trip.phase === 'planning' ? t('word.itinerary') : t('home.viewEntries')}</Pill>{close}</Island>
}

function Time() {
  const moment = useApp(momentOf), year = useApp(s=>s.view.year), rows = allMoments(useApp(s=>s.data)), {colors,time} = useYearColors()
  // 확정한 달을 기억한다. 가까운 기록의 달로 되돌리면 화살표로 한 달씩 움직일 수 없다.
  const [stop,setStop] = useState<{id?:string,month:number}|null>(null)
  const value = stop && stop.id === moment?.id ? stop.month : Math.floor((moment && monthIndex(moment,time.first)) ?? time.counts.length-1)
  // 끄는 사이 다른 화면으로 갔다면 늦게 안착한 눈금이 그 화면의 필터를 바꾸지 않는다
  const began = useRef(''), [fresh,again] = useReducer((n:number)=>n+1,0), start = () => { began.current = placeNow() }
  return <div className="time" onPointerDownCapture={start} onKeyDownCapture={start}>
    <Vernier key={fresh} label={t('home.when')} startYear={time.first} counts={time.counts} yearCounts={time.yearCounts} colors={colors} value={value}
      onPreview={month=>{ if (began.current === placeNow()) set({preview:nearest(rows,month,time.first)?.id}) }}
      onCommit={month=>{
        if (began.current !== placeNow()) { set({preview:undefined}); again(); return }
        const m = nearest(rows,month,time.first), at = m && monthIndex(m,time.first)
        // 기록이 없는 해에 멈추면 가장 가까운 기록의 달로 눈금을 옮긴다
        setStop({id:m?.id,month:at !== undefined && m!.year !== time.first+Math.floor(month/12) ? Math.floor(at) : month})
        amend({momentId:m?.id,year:m?.year,selection:{}})
        if (m?.point) atlas.reveal(m.point)
      }}/>
    {year && <Pill tone="fill" className="all" onClick={()=>amend({year:undefined,momentId:undefined,selection:{}})}>{t('home.all')}</Pill>}
  </div>
}

const starts = () => [
  {id:'photo',label:t('home.startPhoto'),icon:<ImagePlus/>,run:()=>open({screen:'add',params:{from:'photos'}})},
  {id:'pin',label:t('home.startPin'),icon:<MapPinPlus/>,run:()=>getState().detail?.state === 'noWebGL' ? open({screen:'add',params:{from:'map'}}) : pickPoint()},
  {id:'wish',label:t('home.startWish'),icon:<Heart/>,run:()=>open({screen:'plan',params:{tab:'wishes'}})},
  {id:'demo',label:t('demo.look'),icon:<Luggage/>,run:()=>void enterDemo()}
]
/** 빈 지도의 네 입구. 물방울 렌즈가 해안선을 굴절시킨다. */
function Empty() {
  return <section className="empty" aria-label={t('home.start')}><h2>{t('home.startTitle')}</h2>
    <div>{starts().map(s=><Glass as="button" type="button" key={s.id} data-start={s.id} refract={{bezel:44,amp:15}} onClick={s.run}><span>{s.icon}{s.label}</span></Glass>)}</div></section>
}
/** 서버가 잠겼던 위치 기록을 되찾아 식별값이 바뀌었다. 이 문서로는 더 묻지 않고 창을 다시 연다(renew). */
const renewed = (got:Result<ArchiveLocation>) => got.ok && !!got.data.reload
/** 기록 폴더가 없거나 닿지 않을 때. 무엇을 할 수 있는지는 서버가 말하는 지금 위치로 정한다. */
function Unreachable() {
  const error = useApp(s=>s.error)!, live = useLive()
  const [busy,setBusy] = useState<'make'|'look'|null>(null), [failed,setFailed] = useState<(()=>string)|null>(null)
  // undefined: 아직 묻는 중. null: 위치를 읽지 못함
  // 패키지판의 기본 위치는 제안일 뿐이다. 동기화하는 폴더를 고를 사람이 많으므로 두 길을 같은 무게로 놓는다.
  const pair = useApp(s=>s.runtime?.distribution === 'packaged' || s.runtime?.platform === 'macos')
  // blocked: 서버가 프로그램 설정을 확인하지 못해 위치를 정하지 않은 상태. 다른 폴더도 확인할 수 없으므로 권하지 않는다
  const [where,setWhere] = useState<ArchiveLocation|null>(), [blocked,setBlocked] = useState<Parameters<typeof messageOf>[0]|null>(null), folder = !!live && (error.code === 'ARCHIVE_MISSING' || error.code === 'ARCHIVE_UNAVAILABLE')
  useEffect(()=>{
    if (!folder) return
    let on = true
    // 되찾았다는 답은 한 번만 온다. 그사이 화면이 바뀌었어도 버리지 않는다.
    void live.api.location.current().then(got=>{ if (renewed(got)) renew(); else if (on) { setWhere(got.ok ? got.data : null); setBlocked(!got.ok && got.error.detail?.messageId === 'location.profileRequired' ? got.error : null) } })
    return () => { on = false }
  },[error,folder,live])
  if (folder) {
    if (where === undefined) return null
    // 위치를 읽지 못했으면 만들 자리를 보일 수 없으므로 새로 만들기를 주지 않는다
    const kind = blocked ? 'blocked' : where?.path === null ? 'lost' : where?.status === 'missing' ? 'missing' : 'away', first = kind === 'missing'
    const link = () => open({screen:'settings',params:{tab:'archive'}}), make = async() => {
      setBusy('make'); setFailed(null)
      const result = await live.api.maintenance.initArchive()
      setBusy(null)
      if (result.ok || result.error.code === 'EXISTS') void load()
      else setFailed(()=>()=>messageOf(result.error))
    }
    const point = <Pill tone="plain" icon={<FolderSearch/>} onClick={link}>{t(first ? 'home.connect' : 'home.otherFolder')}</Pill>
    return <Glass as="section" className="unreachable text" role="alert" data-kind={kind}><h2>{t(first ? 'home.noFolder' : blocked ? 'home.blocked' : kind === 'lost' ? 'home.lost' : 'home.cantOpen')}</h2>
      {first && pair ? <p>{t('home.twoWays')}</p> : <>{where?.path && <p className="where">{first && <small>{t('home.makeAt')}</small>}<span translate="no">{where.path}</span></p>}
      <p>{blocked ? messageOf(blocked) : t(first ? 'home.noFolderText' : kind === 'lost' ? 'home.lostText' : 'home.awayText')}</p></>}{failed && <p>{failed()}</p>}
      {first && pair && <div className="ways">
        <button type="button" disabled={!!busy} aria-busy={busy === 'make'} onClick={()=>void make()}><FolderPlus/><b>{t('home.create')}</b><small translate="no">{where!.path}</small></button>
        <button type="button" disabled={!!busy} onClick={link}><FolderSearch/><b>{t('home.connect')}</b><small>{t('home.connectMeta')}</small></button></div>}
      <div>{first && !pair && <Pill tone="fill" icon={<FolderPlus/>} state={busy === 'make' ? 'busy' : 'idle'} disabled={!!busy} onClick={()=>void make()}>{t('home.create')}</Pill>}
        <Pill tone={first ? 'plain' : 'fill'} icon={<RefreshCw/>} state={busy === 'look' ? 'busy' : 'idle'} disabled={!!busy} onClick={async()=>{
          setBusy('look')
          await (renewed(await live.api.location.current()) ? renew() : load(true))
          setBusy(null)
        }}>{t('common.checkAgain')}</Pill>
        {!(first && pair) && !blocked && point}
        <Pill tone="plain" icon={<Luggage/>} onClick={()=>void enterDemo()}>{t('demo.look')}</Pill></div></Glass>
  }
  return <Glass as="section" className="unreachable text" role="alert"><h2>{t('home.cantOpen')}</h2><p>{messageOf(error)}</p><p>{t('home.notDeleted')}</p>
    <div><Pill tone="fill" icon={<RefreshCw/>} onClick={()=>void load()}>{t('common.checkAgain')}</Pill>
      {live && <Pill tone="plain" icon={<FolderOpen/>} onClick={async()=>{ const got = await live.api.maintenance.openArchive(); if (!got.ok) set({notice:{id:'open',tone:'warn',title:()=>t('home.folderFailed'),meta:()=>messageOf(got.error)}}) }}>{t('home.openFolder')}</Pill>}</div></Glass>
}

export function Home() {
  const data = useApp(s=>s.data), failed = useApp(s=>!s.data && !!s.error), empty = useApp(isEmpty), picking = useApp(s=>s.picking)
  const record = useApp(s=>s.view.lens === 'record'), screen = useApp(s=>s.view.screen), {narrow} = useLayout(), notice = useNotice(), spot = useApp(s=>!!s.spot)
  const has = !!data && allMoments(data).length > 0, clear = !narrow || screen === 'atlas'
  return <>
    <Head/>
    {has && record && clear && <><Memory/><Time/></>}
    {empty && !picking && screen === 'atlas' && <Empty/>}
    {failed && <Unreachable/>}
    {!notice && screen === 'atlas' && !spot && <div className="island-host"><Summary/></div>}
  </>
}
