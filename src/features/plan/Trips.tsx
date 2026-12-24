import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, BedDouble, Car, Check, CircleEllipsis, Footprints, GitCompareArrows, GripVertical, ListTodo, MapPin, Pencil, Plane, Plus, Ship, Stamp, TrainFront, Trash2, TriangleAlert } from 'lucide-react'
import type { DateValue, Day, ID, PlanItem, Place, Rate, TravelMode, Trip } from '../../../shared/index.ts'
import { atlas } from '../../app/atlas.ts'
import { localDay, pinKeyOf, rangeText } from '../../app/derive.ts'
import { amend, getState, useApp, useLive } from '../../app/state.ts'
import { read, type Wording } from '../../i18n/index.ts'
import { Pill } from '../../ui/index.ts'
import { clamp, dampFactor, lerp, loop, motion } from '../../ui/motion.ts'
import { Clash } from './Clash.tsx'
import { editTrip, follow, goSee, keep, newTrip, openAdd, removeDoc, retry, say, showTrip, textOf, undoMove, useAsk, useDraft, useKept, versionOf, type Unsaved } from './data.ts'
import { t } from './i18n/index.ts'
import { Chips, Field, Form, MoneyInput, Nothing, Say, cx, mix, useFlip } from './kit.tsx'
import { backward, comma, convertAll, daysBetween, dayLabel, dayMonth, dday, describe, diffLines, fromMinor, itemName, itemsOn, kmText, minor, modeName, moneyText, moveItem, nudgeTo, phaseName, planKm, rateDates, readMoney, sameData, subtotals, touched, travelModes, tripDays, valueOf, weekday, type MoneyDraft } from './logic.ts'
import { sameVersion } from './line.ts'
import { PlacePicker } from './pickers.tsx'

const modeIcon:Record<TravelMode,ReactNode> = {flight:<Plane/>,rail:<TrainFront/>,road:<Car/>,walk:<Footprints/>,ship:<Ship/>,other:<CircleEllipsis/>}
const iconOf = (p:PlanItem) => p.kind === 'transport' ? modeIcon[p.mode ?? 'other'] : p.kind === 'stay' ? <BedDouble/> : p.kind === 'task' ? <ListTodo/> : <MapPin/>
const pointsOf = (trip:Trip) => { const used = new Set(trip.plan.map(p=>p.placeId)); return trip.places.filter(p=>p.position && used.has(p.id)) }
const frame = (trip:Trip) => { const pts = pointsOf(trip).map(p=>({lng:p.position!.lng,lat:p.position!.lat})); if (pts.length > 1) atlas.fit(pts); else if (pts.length) atlas.place(pts[0],5) }

/** 여행의 모양: 일정 순서대로 이은 점선 한 줄 */
function Sketch({trip}:{trip:Trip}) {
  const at = new Map(trip.places.map(p=>[p.id,p.position])), pts = trip.plan.flatMap(p=>(p.placeId && at.get(p.placeId)) || [])
  if (!pts.length) return null
  const xs = pts.map(p=>p.lng), ys = pts.map(p=>p.lat), w = Math.max(...xs)-Math.min(...xs), h = Math.max(...ys)-Math.min(...ys), s = Math.min(76/(w || 1),40/(h || 1))
  const xy = pts.map(p=>[48+(p.lng-(Math.max(...xs)+Math.min(...xs))/2)*(w ? s : 0),28-(p.lat-(Math.max(...ys)+Math.min(...ys))/2)*(h ? s : 0)])
  return <svg className="p-sketch" viewBox="0 0 96 56" aria-hidden><polyline points={xy.map(p=>p.join()).join(' ')}/>{xy.map(([x,y],i)=><circle key={i} cx={x} cy={y} r={i ? 3 : 4.2}/>)}</svg>
}

// ── 여행 정보
type When = 'day'|'month'|'unknown'
type TripDraft = {id:ID,title:string,when:When,start:string,end:string,budget:MoneyDraft}
function TripForm({trip,onDone}:{trip?:Trip,onDone:(id?:ID)=>void}) {
  const currency = useApp(s=>s.settings?.data.currency ?? 'KRW'), [tried,setTried] = useState(false)
  const draft = useDraft('trips',trip,(t):TripDraft=>({id:t?.id ?? crypto.randomUUID(),title:t?.title ?? '',when:t?.start.precision === 'day' || t?.start.precision === 'month' ? t.start.precision : t ? 'unknown' : 'day',
    start:t ? valueOf(t.start) : '',end:t ? valueOf(t.end) : '',budget:t?.budget ?? {amount:'',currency}}),(d,from):Trip=>{
    const {budget:_,...rest} = from ?? {...newTrip(''),id:d.id}, date = (v:string):DateValue => d.when === 'unknown' || !v ? {precision:'unknown'} : {precision:d.when,value:v}, {money} = readMoney(d.budget)
    // 새 여행은 끝나는 날을 비우면 하루짜리로 본다. 이미 있는 여행의 빈 칸은 모르는 채로 둔다.
    return {...rest,title:d.title.trim() || t('trip.newName'),start:date(d.start),end:date(d.end || (from ? '' : d.start)),...(money && {budget:money})}
  },(saved,made)=>{ say('trip'+saved.id,()=>t(made ? 'trip.made' : 'save.edited'),saved.title); onDone(saved.id) })
  const {d,put,busy} = draft, money = readMoney(d.budget), bad = d.when !== 'unknown' && backward(d.start,d.end)
  const save = () => { setTried(true); if (!bad && !money.error) void draft.save() }, cancel = () => { draft.forget(); onDone() }
  return <Form label={t(trip ? 'trip.edit' : 'trip.newName')} onSubmit={save} onCancel={cancel}><h3>{t(trip ? 'trip.edit' : 'trip.ask')}</h3>
    <Field label={t('common.name')}><input className="k-input" name="trip" value={d.title} onChange={e=>put({title:e.target.value})} placeholder={t('trip.newName')}/></Field>
    <Field label={t('trip.when')} group error={bad ? t('trip.badRange') : undefined}><Chips label={t('trip.precision')} items={[{id:'day' as When,label:t('trip.byDay')},{id:'month' as When,label:t('trip.byMonth')},{id:'unknown' as When,label:t('trip.notYet')}]} value={[d.when]} onPick={when=>when !== d.when && put({when,start:when === 'month' ? d.start.slice(0,7) : '',end:when === 'month' ? d.end.slice(0,7) : ''})}/>
      {d.when !== 'unknown' && <div className="k-pair"><input className="k-input" type={d.when === 'day' ? 'date' : 'month'} aria-label={t('trip.leave')} value={d.start} onChange={e=>put({start:e.target.value})}/><input className="k-input" type={d.when === 'day' ? 'date' : 'month'} aria-label={t('trip.return')} min={d.start} value={d.end} onChange={e=>put({end:e.target.value})}/></div>}</Field>
    <Field label={t('wish.budget')} group error={tried || d.budget.amount ? money.error : undefined}><MoneyInput label={t('wish.budget')} value={d.budget} onChange={budget=>put({budget})}/></Field>
    <Clash kind="trips" of={draft}/>
    <div className="k-row end p-save"><Pill tone="plain" onClick={cancel}>{t('common.cancel')}</Pill><Pill tone="fill" type="submit" state={busy ? 'busy' : 'idle'}>{t(trip ? 'common.save' : 'trip.create')}</Pill></div></Form>
}

export function Trips() {
  const all = useApp(s=>s.data!.trips), live = useLive(), [making,make] = useState(false), today = localDay()
  const trips = useMemo(()=>all.filter(t=>t.phase === 'planning' || t.phase === 'active').sort((a,b)=>(valueOf(a.start) || '9') < (valueOf(b.start) || '9') ? -1 : 1),[all])
  const show = (id:ID) => amend({params:{tab:'trips',tripId:id},selection:{}})
  if (making) return <TripForm onDone={id=>{ make(false); if (id) show(id) }}/>
  if (!trips.length) return <Nothing title={t('trip.none')} meta={t('trip.noneMeta')}><Pill tone="fill" icon={<Plus/>} disabled={!live} onClick={()=>make(true)}>{t('trip.newName')}</Pill></Nothing>
  return <><div className="k-row"><h3 className="grow">{t('trip.preparing')}</h3><Pill tone="fill" icon={<Plus/>} disabled={!live} onClick={()=>make(true)}>{t('trip.newName')}</Pill></div>
    {trips.map(trip=>{ const d = dday(trip,today), done = trip.plan.filter(p=>p.checked).length
      return <button key={trip.id} type="button" className="p-ticket" data-trip={trip.id} onClick={()=>show(trip.id)}><span className="p-ticket-day"><b>{d?.text ?? t('date.someday')}</b><small>{phaseName(trip.phase)}</small></span>
        <span className="p-ticket-body"><strong>{trip.title}</strong><small>{rangeText(trip.start,trip.end)}</small><small>{trip.plan.length ? t('trip.counts',{n:trip.plan.length,done}) : t('trip.fill')}</small></span><Sketch trip={trip}/></button> })}</>
}

// ── 예산
function Budget({trip}:{trip:Trip}) {
  const live = useLive(), home = useApp(s=>s.settings?.data.currency ?? 'KRW'), base = trip.budget?.currency ?? home
  const sums = useMemo(()=>subtotals(trip.plan.map(p=>p.estimate)),[trip.plan])
  const foreign = [...new Set([...sums.map(m=>m.currency),home])].filter(c=>c !== base).sort(), need = sums.some(m=>m.currency !== base)
  const asked = useAsk<Rate[]>(need && `fx:${base}:${foreign.join()}`,live && (signal=>live.api.fx.rates({base,quotes:foreign},signal)))
  if (!sums.length && !trip.budget) return null
  if (!sums.length) return <section className="k-tile p-budget" aria-label={t('wish.budget')}><div className="p-budget-top"><h4>{t('wish.budget')}</h4><b>{moneyText(trip.budget!)}</b></div><small>{t('budget.only')}</small></section>
  const {total,missing} = convertAll(sums,base,asked.data ?? []), part = trip.budget && total && minor(trip.budget) > 0n ? Number(minor(total)*1000n/minor(trip.budget))/1000 : undefined
  // 넘었는지는 표시용 비율이 아니라 최소 단위의 차로 정한다
  const gap = trip.budget && total ? minor(trip.budget)-minor(total) : 0n, over = gap < 0n, left = fromMinor(over ? -gap : gap,base)
  return <section className="k-tile p-budget" aria-label={t('budget.cost')}><div className="p-budget-top"><h4>{t('budget.cost')}</h4>{total ? <b>{need && t('budget.about')}{moneyText(total)}</b> : <b>{sums.map(moneyText).join(' + ')}</b>}</div>
    {part !== undefined && <><i className="p-meter" role="img" aria-label={t('budget.share',{n:Math.round(part*100)})} data-over={over || undefined}><u style={{transform:`scaleX(${Math.min(1,part)})`}}/></i><small>{t(over ? 'budget.over' : 'budget.left',{budget:moneyText(trip.budget!),gap:moneyText(left)})}</small></>}
    {part === undefined && trip.budget && <small>{mix(h=>t('wish.budgetOf',{money:h[0]}),moneyText(trip.budget))}</small>}
    {need && <><ul>{sums.map(m=><li key={m.currency}><span>{m.currency}</span><b>{moneyText(m)}</b></li>)}</ul>
      <small>{!live && asked.phase !== 'done' ? t('budget.demo') : asked.phase === 'busy' ? t('budget.loading') : asked.phase === 'fail' ? mix(h=>t('budget.failed',{why:h[0],at:h[1]}),textOf(asked.error!),<button type="button" onClick={asked.retry}>{t('common.retry')}</button>)
        : missing.length ? t('budget.missing',{codes:missing.join(comma())}) : t('budget.rates',{dates:rateDates(asked.data ?? [],sums.map(m=>m.currency)),source:asked.meta?.source ?? ''})+(asked.meta?.cached ? t('budget.before') : '')}</small></>}</section>
}

// ── 일정 항목 양식
type ItemDraft = {id:ID,kind:PlanItem['kind'],title:string,day:string,time:string,end:string,mode:TravelMode,note:string,cost:MoneyDraft,spot:string,placeId?:ID,place?:Place}
function ItemForm({trip,item:given,day,onDone}:{trip:Trip,item?:PlanItem,day:Day|null,onDone:()=>void}) {
  const live = useLive()!, currency = useApp(s=>s.settings?.data.currency ?? 'KRW')
  const draftOf = (item?:PlanItem):ItemDraft => ({id:item?.id ?? crypto.randomUUID(),kind:item?.kind ?? 'place',title:item?.title ?? '',day:item ? item.when.date.precision === 'day' ? item.when.date.value : '' : day ?? '',time:item?.when.time ?? '',
    end:item?.end?.date.precision === 'day' ? item.end.date.value : '',mode:item?.mode ?? 'flight',note:item?.note ?? '',cost:item?.estimate ?? {amount:'',currency},spot:trip.places.find(p=>p.id === item?.placeId)?.name ?? '',placeId:item?.placeId})
  // 편집을 시작한 카드와 판을 붙잡는다. 그 뒤에 읽은 다른 창의 판을 내가 본 것으로 치지 않는다.
  const [held,hold] = useState(()=>({item:given,first:draftOf(given),version:versionOf('trips',trip.id)})), {item,first} = held, [d,set] = useState(first), [clash,setClash] = useState(false), cur = item && trip.plan.find(p=>p.id === item.id)
  // 이 양식은 화면을 떠나면 사라진다. 열려 있는 동안만 저장하지 않은 것으로 센다.
  useEffect(()=>{ const key = 'personal:item-draft:'+trip.id; keep(key,sameData(d,first) ? undefined : d); return () => keep(key,undefined) },[d,first,trip.id])
  const reopen = () => { const first = draftOf(cur); hold({item:cur,first,version:versionOf('trips',trip.id)}); set(first); setClash(false) }
  const changed = (a:PlanItem,b:PlanItem) => { const of = (p:PlanItem) => describe('trips',{...trip,plan:[p]}); return diffLines(of(a),of(b)).onlyB.map(l=>`${l.label} ${l.value}`).join(comma()) || t('common.detail') }
  const [tried,setTried] = useState(false), put = (patch:Partial<ItemDraft>) => set(o=>({...o,...patch})), money = readMoney(d.cost), title = d.title.trim(), bad = d.kind === 'stay' && !!d.end && !!d.day && d.end < d.day
  /** force: 바뀐 내용을 보고도 저장한다. fresh: 지워진 카드를 새 카드로 넣는다. */
  function save(force?:boolean,fresh?:boolean) {
    setTried(true)
    if (!title || money.error || bad) return
    // 같은 여행의 다른 곳만 바뀌었으면 묻지 않는다
    if (item && !force && !sameVersion(follow(held.version),versionOf('trips',trip.id)) && !sameData(cur,item)) { setClash(true); return }
    const itemOf = (d:ItemDraft):PlanItem => { const {money} = readMoney(d.cost); return {id:d.id,kind:d.kind,title:d.title.trim(),checked:item?.checked ?? false,note:d.note.trim(),
      when:d.day ? {...(item?.when.zone && {zone:item.when.zone}),date:{precision:'day',value:d.day},...(d.time && {time:d.time})} : item && item.when.date.precision !== 'day' ? item.when : {date:{precision:'unknown'}},
      ...(d.kind === 'stay' && d.day && d.end && {end:{...item?.end,date:{precision:'day' as const,value:d.end}}}),...(d.placeId && {placeId:d.placeId}),...((d.kind === 'transport' || item?.mode) && {mode:d.mode}),
      ...(money && {estimate:money}),...(item?.wishId && {wishId:item.wishId})} }
    // 고칠 때는 손댄 필드만 바꾼다. 양식에 없는 종료 시각과 시간대는 그대로 남는다.
    const make = {...itemOf(d),id:item ? crypto.randomUUID() : d.id}, next = cur && !fresh ? touched(cur,itemOf(first),itemOf(d)) : make, move = !cur || first.day !== d.day, place = d.place
    const add = (next:PlanItem) => (t:Trip):Trip => t.plan.some(p=>p.id === next.id) ? t : {...t,places:place && !t.places.some(p=>p.id === place.id) ? [...t.places,place] : t.places,plan:moveItem([...t.plan,next],next.id,d.day || null)}
    const change = (t:Trip):Trip => {
      if (!cur) return add(next)(t)
      // 그사이 지워진 카드는 되살리지 않는다
      if (!t.plan.some(p=>p.id === next.id)) return t
      const plan = t.plan.map(p=>p.id === next.id ? touched(p,cur,next) : p)
      return {...t,places:place && !t.places.some(p=>p.id === place.id) ? [...t.places,place] : t.places,plan:move ? moveItem(plan,next.id,d.day || null) : plan}
    }
    const undo = (t:Trip):Trip => { const plan = cur ? undoMove(trip,cur.id)({...t,plan:t.plan.map(p=>p.id === cur.id ? touched(p,next,cur) : p)}).plan : t.plan.filter(p=>p.id !== next.id), used = (id:ID) => plan.some(p=>p.placeId === id) || t.entries.some(e=>e.placeId === id)
      return {...t,plan,places:place && !used(place.id) ? t.places.filter(p=>p.id !== place.id) : t.places} }
    void editTrip(live,trip.id,change,{name:()=>t(cur ? 'item.nameEdit' : 'item.namePut',{title}),title:()=>t(cur ? 'save.edited' : 'pick.done'),meta:title,undo,...(cur && {gone:{label:()=>t('item.asNew'),run:()=>void editTrip(live,trip.id,add(make),{name:()=>t('item.namePut',{title}),title:()=>t('pick.done'),meta:title})}})})
    onDone()
  }
  return <Form label={t(item ? 'item.edit' : 'item.new')} onSubmit={()=>save()} onCancel={onDone}>
    <Chips label={t('item.kind')} items={(['place','transport','stay','task'] as const).map(id=>({id,label:itemName(id)}))} value={[d.kind]} onPick={kind=>put({kind})}/>
    {d.kind === 'transport' && <Chips label={t('item.vehicle')} items={travelModes.map(id=>({id,label:<>{modeIcon[id]}{modeName(id)}</>}))} value={[d.mode]} onPick={mode=>put({mode})}/>}
    {d.kind !== 'task' && <Field label={t(d.kind === 'transport' ? 'item.arriveAt' : 'item.place')} group>
      {trip.places.length > 0 && <Chips label={t('item.tripPlaces')} items={trip.places.map(p=>({id:p.id,label:p.name}))} value={d.placeId ? [d.placeId] : []} onPick={id=>{ const p = trip.places.find(x=>x.id === id)!; put(d.placeId === id ? {placeId:undefined,place:undefined,spot:''} : {placeId:id,place:undefined,spot:p.name,...(!title && {title:p.name})}) }}/>}
      <PlacePicker label={t('item.place')} value={d.spot} placeholder={t('item.otherPlace')} onPick={s=>{ const place:Place = {id:crypto.randomUUID(),name:s.name,...(s.region && {region:s.region}),...(s.point && {position:{...s.point,precision:'city',source:'search'}}),...(s.zone && {zone:s.zone})}; put({place,placeId:place.id,spot:s.name,...(!title && {title:s.name})}) }}/></Field>}
    <Field label={t('common.name')} error={tried && !title ? t('common.unnamed') : undefined}><input className="k-input" name="item" value={d.title} onChange={e=>put({title:e.target.value})}/></Field>
    <Field label={t('trip.when')} group hint={d.day ? undefined : t('item.whenHint')} error={bad ? t('item.badStay') : undefined}><div className="k-pair"><input className="k-input" type="date" aria-label={t(d.kind === 'stay' ? 'item.checkIn' : 'item.date')} value={d.day} onChange={e=>put({day:e.target.value,...(!e.target.value && {time:''})})}/>
      {d.kind === 'stay' ? <input className="k-input" type="date" aria-label={t('item.checkOut')} min={d.day} disabled={!d.day} value={d.end} onChange={e=>put({end:e.target.value})}/> : <input className="k-input" type="time" aria-label={t('item.time')} disabled={!d.day} value={d.time} onChange={e=>put({time:e.target.value})}/>}</div></Field>
    <Field label={t('budget.cost')} group error={money.error}><MoneyInput label={t('budget.cost')} value={d.cost} onChange={cost=>put({cost})}/></Field>
    <Field label={t('item.note')}><textarea className="k-input" name="note" value={d.note} onChange={e=>put({note:e.target.value})}/></Field>
    {clash && item && (cur ? <Say tone="warn" icon={<GitCompareArrows/>} title={t('save.elsewhere')} meta={t('item.clashMeta',{what:changed(item,cur)})}><Pill tone="fill" onClick={()=>save(true)}>{t('clash.saveMine')}</Pill><Pill tone="plain" onClick={reopen}>{t('clash.openTheirs')}</Pill></Say>
      : <Say tone="warn" icon={<GitCompareArrows/>} title={t('item.gone')} meta={t('item.goneMeta')}><Pill tone="fill" onClick={()=>save(true,true)}>{t('item.asNew')}</Pill></Say>)}
    <div className="k-row end"><Pill tone="plain" onClick={onDone}>{t('common.cancel')}</Pill><Pill tone="fill" type="submit">{t(item ? 'common.save' : 'item.put')}</Pill></div></Form>
}

// ── 끌어 옮기기
type Drop = {id:ID,day:Day|null,before:ID|null}
/** 카드를 들면 복제본이 손을 따라오고, 놓을 자리가 벌어진다. 지도에는 옮긴 뒤의 예정선이 미리 그려진다. 놓기 전에는 저장하지 않는다. */
function useDrag(trip:Trip,root:{current:HTMLDivElement|null},enabled:boolean,onDrop:(d:Drop)=>void) {
  const [drop,setDrop] = useState<Drop|null>(null), now = useRef({trip,onDrop,drop})
  // 끄는 동안 trip은 미리보기로 바뀌므로 들기 전 모습을 따로 쥔다
  const frozen = useRef<Trip|null>(null), rev = useRef<ReturnType<typeof versionOf>>(null), stop = useRef<((commit:boolean)=>void)|null>(null)
  now.current.onDrop = onDrop
  if (!frozen.current) now.current.trip = trip
  useEffect(()=>()=>stop.current?.(false),[])
  function start(e:PointerEvent,id:ID,grip:boolean) {
    if (!enabled || e.button || stop.current || (!grip && e.pointerType !== 'mouse')) return
    const card = (e.currentTarget as HTMLElement).closest<HTMLElement>('[data-item]')!, from = {x:e.clientX,y:e.clientY}, pointer = e.pointerId
    let ghost:HTMLElement|null = null, air:HTMLElement|null = null, box:DOMRect, tx = 0, ty = 0, x = 0, y = 0, tilt = 0, at = from, last:Drop|null = null, landing = false
    const body = card.closest<HTMLElement>('.sheet-body')!
    const seek = () => {
      const days = [...root.current!.querySelectorAll<HTMLElement>('[data-day]')]
      let best = days[0], far = Infinity
      for (const d of days) { const r = d.getBoundingClientRect(), gap = at.y < r.top ? r.top-at.y : at.y > r.bottom ? at.y-r.bottom : 0; if (gap < far) { best = d; far = gap } }
      if (!best) return
      const rows = [...best.querySelectorAll<HTMLElement>('[data-item]')].filter(n=>n.dataset.item !== id), next = rows.find(n=>{ const r = n.getBoundingClientRect(); return at.y < r.top+r.height/2 })
      const d:Drop = {id,day:best.dataset.day || null,before:next?.dataset.item ?? null}
      if (last && last.day === d.day && last.before === d.before) return
      last = d
      now.current.drop = d
      setDrop(d)
      showTrip({...frozen.current!,plan:moveItem(frozen.current!.plan,id,d.day,d.before)},rev.current)
    }
    const run = loop(dt=>{
      if (!ghost) return false
      const k = motion.reduced ? 1 : dampFactor(landing ? 20 : 26,dt), was = x
      x = lerp(x,tx,k); y = lerp(y,ty,k)
      tilt = motion.reduced ? 0 : lerp(tilt,clamp((x-was)/Math.max(dt,.004)/90,-5,5),dampFactor(10,dt))
      ghost.style.transform = `translate(${x}px,${y}px) rotate(${tilt}deg) scale(${landing || motion.reduced ? 1 : 1.03})`
      let scrolled = false
      if (!landing) {
        const r = body.getBoundingClientRect(), d = at.y < r.top+50 ? at.y-r.top-50 : at.y > r.bottom-50 ? at.y-r.bottom+50 : 0
        if (d) { const top = body.scrollTop; body.scrollTop += clamp(d,-50,50)*dt*12; scrolled = body.scrollTop !== top; if (scrolled) seek() }
      }
      const busy = scrolled || Math.abs(x-tx) > .4 || Math.abs(y-ty) > .4 || Math.abs(tilt) > .05
      if (!busy && landing) { end(true); return false }
      return busy
    })
    const lift = () => {
      box = card.getBoundingClientRect()
      frozen.current = now.current.trip; rev.current = versionOf('trips',frozen.current.id)
      ghost = card.cloneNode(true) as HTMLElement
      ghost.classList.add('p-ghost'); ghost.removeAttribute('data-item'); ghost.removeAttribute('data-flip'); ghost.inert = true
      Object.assign(ghost.style,{left:box.left+'px',top:box.top+'px',width:box.width+'px'})
      // 유리 패널은 고정 위치의 기준이 되고 넘친 것을 자르므로, 복제본은 문서 맨 위 층에 띄운다
      air = document.createElement('div'); air.className = 'k p p-air'; air.setAttribute('aria-hidden','true'); air.append(ghost)
      document.body.append(air)
      root.current!.style.setProperty('--gap',box.height+'px')
      document.documentElement.classList.add('p-dragging')
    }
    const move = (ev:globalThis.PointerEvent) => {
      if (ev.pointerId !== pointer) return
      at = {x:ev.clientX,y:ev.clientY}
      if (!ghost) { if (Math.hypot(at.x-from.x,at.y-from.y) < 6) return; lift() }
      tx = at.x-from.x; ty = at.y-from.y
      seek(); run.wake()
    }
    const end = (commit:boolean) => {
      const moved = !!frozen.current, base = frozen.current
      off(); run.stop(); air?.remove(); ghost = null; stop.current = null
      document.documentElement.classList.remove('p-dragging')
      if (!moved) return
      showTrip(base!,rev.current); frozen.current = null; now.current.trip = base!; now.current.drop = null
      setDrop(null)
      if (commit && last) now.current.onDrop(last)
    }
    const up = (ev:globalThis.PointerEvent) => {
      if (ev.pointerId !== pointer) return
      off()
      if (!ghost) { stop.current = null; return }
      // 누른 것으로 세지 않도록 뒤따르는 click을 삼킨다
      const eat = (c:MouseEvent) => { c.stopPropagation(); c.preventDefault() }
      addEventListener('click',eat,{capture:true,once:true}); setTimeout(()=>removeEventListener('click',eat,true))
      const gap = root.current?.querySelector('.p-gap')?.getBoundingClientRect()
      if (!gap) { end(true); return }
      landing = true; tx = gap.left-box.left; ty = gap.top-box.top; run.wake()
    }
    const cancel = (ev:Event) => { if (ev instanceof globalThis.KeyboardEvent && ev.key !== 'Escape') return; if (ghost) { ev.preventDefault(); ev.stopImmediatePropagation() } end(false) }
    const off = () => { removeEventListener('pointermove',move); removeEventListener('pointerup',up); removeEventListener('pointercancel',cancel); removeEventListener('keydown',cancel,true) }
    addEventListener('pointermove',move); addEventListener('pointerup',up); addEventListener('pointercancel',cancel); addEventListener('keydown',cancel,true)
    stop.current = commit => end(commit)
  }
  return {drop,start,shown:frozen.current ?? trip}
}

const movedTo = (item:PlanItem,day:Day|null) => () => t('item.movedTo',{title:item.title,day:day ? dayLabel(day) : t('date.none')})
function Item({trip,item,drag,open,onOpen,onEdit,days,lifted}:{trip:Trip,item:PlanItem,drag:(e:PointerEvent,id:ID,grip:boolean)=>void,open:boolean,onOpen:()=>void,onEdit:()=>void,days:Day[],lifted:boolean}) {
  const live = useLive(), today = localDay(), place = trip.places.find(p=>p.id === item.placeId), day = item.when.date.precision === 'day' ? item.when.date.value : null
  const entry = trip.entries.find(e=>e.planItemId === item.id && e.kind === 'visit'), on = useApp(s=>!!item.placeId && s.view.selection.pinKey === pinKeyOf(trip.id,item.placeId))
  const move = (to:Day|null,before:ID|null|undefined,meta:Wording = item.title) => { if (live) void editTrip(live,trip.id,t=>({...t,plan:moveItem(t.plan,item.id,to,before)}),{name:()=>t('item.nameMove',{title:item.title}),title:()=>t('item.moved'),meta,undo:undoMove(trip,item.id)}) }
  const toDay = (to:Day|null) => { if (to !== day) move(to,null,movedTo(item,to)) }
  // 손잡이 키보드: 같은 날 안에서 한 칸, 끝에 닿으면 이웃한 날로
  const shift = (by:-1|1) => {
    const row = itemsOn(trip.plan,day), at = row.findIndex(p=>p.id === item.id)
    if (at+by >= 0 && at+by < row.length) { move(day,nudgeTo(trip.plan,item.id,by)); return }
    const list:(Day|null)[] = [null,...days], to = list[list.indexOf(day)+by]
    if (to !== undefined) move(to,by > 0 ? itemsOn(trip.plan,to)[0]?.id : null,movedTo(item,to))
  }
  const key = (e:KeyboardEvent) => { const by = {ArrowUp:-1,ArrowDown:1}[e.key] as -1|1|undefined; if (by) { e.preventDefault(); shift(by); const id = item.id; requestAnimationFrame(()=>document.querySelector<HTMLElement>(`.p-rail [data-item="${id}"] .p-grip`)?.focus()) } }
  const nights = item.kind === 'stay' && day && item.end?.date.precision === 'day' ? daysBetween(day,item.end.date.value) : 0
  return <div className={cx('p-item',on && 'on')} data-item={item.id} data-kind={item.kind} data-checked={item.checked} data-flip={item.id} hidden={lifted}>
    <div className="p-item-row">
      {live && <button type="button" className="p-grip" aria-label={t('item.grip',{title:item.title})} title={t('item.dragTitle')} onPointerDown={e=>drag(e,item.id,true)} onKeyDown={key}><GripVertical/></button>}
      <button type="button" className="p-item-main" aria-expanded={open} onClick={onOpen} onPointerDown={e=>drag(e,item.id,false)}><i>{iconOf(item)}</i>
        <span><b>{item.title}</b><small>{[item.when.time,place && place.name !== item.title && place.name,nights > 0 && t('unit.nights',{n:nights}),item.estimate && moneyText(item.estimate),entry && t('item.recorded')].filter(Boolean).join(comma())}</small></span></button>
      <button type="button" className="p-check" role="checkbox" aria-checked={item.checked} aria-label={t('item.nameReady',{title:item.title})} disabled={!live} onClick={()=>{ const checked = !item.checked; void editTrip(live!,trip.id,t=>({...t,plan:t.plan.map(p=>p.id === item.id ? {...p,checked} : p)}),{name:()=>t(checked ? 'item.nameReady' : 'item.nameNotReady',{title:item.title})}) }}><Check/></button></div>
    {open && <div className="p-item-more">{item.note && <p>{item.note}</p>}
      {live && <label className="p-move"><span>{t('item.toDay')}</span><input className="k-input" type="date" aria-label={t('item.toDay')} defaultValue={day ?? (trip.start.precision === 'day' ? trip.start.value : today)} key={day ?? 'none'} onKeyDown={e=>{ if (e.key === 'Enter') { e.preventDefault(); if (e.currentTarget.value) toDay(e.currentTarget.value) } }}/>
        <Pill tone="plain" onClick={e=>{ const v = e.currentTarget.parentElement!.querySelector('input')!.value; if (v) toDay(v) }}>{t('item.move')}</Pill>{day && <Pill tone="plain" onClick={()=>toDay(null)}>{t('item.toNone')}</Pill>}</label>}
      <div className="k-row">{item.kind !== 'task' && item.placeId && (entry ? <Pill tone="fill" icon={<Stamp/>} onClick={()=>openAdd({tripId:trip.id,entryId:entry.id})}>{t('item.seeEntry')}</Pill> : <Pill tone="fill" icon={<Stamp/>} disabled={!live} onClick={()=>openAdd({tripId:trip.id,planItemId:item.id,placeId:item.placeId})}>{t('item.wentThere')}</Pill>)}
        {live && <><button type="button" className="icon p-small" onClick={()=>shift(-1)} aria-label={t('item.up')} title={t('item.up')}><ArrowUp/></button><button type="button" className="icon p-small" onClick={()=>shift(1)} aria-label={t('item.down')} title={t('item.down')}><ArrowDown/></button>
          <button type="button" className="icon p-small" onClick={onEdit} aria-label={t('common.edit')} title={t('common.edit')}><Pencil/></button>
          <button type="button" className="icon p-small" aria-label={t('common.delete')} title={t(entry ? 'item.hasEntry' : 'common.delete')} disabled={!!entry} onClick={()=>void editTrip(live,trip.id,t=>({...t,plan:t.plan.filter(p=>p.id !== item.id)}),{name:()=>t('item.nameRemove',{title:item.title}),title:()=>t('item.removed'),meta:item.title,undo:undoMove(trip,item.id)})}><Trash2/></button></>}</div></div>}
  </div>
}

export function TripDetail({saved}:{saved:Trip}) {
  const live = useLive(), root = useRef<HTMLDivElement>(null), selected = useApp(s=>s.view.selection.pinKey), today = localDay()
  const [editing,edit] = useState<'trip'|{item?:ID,day:Day|null}|null>(null), [openId,setOpen] = useState<ID|null>(null), [unsaved,setUnsaved] = useKept<Unsaved|undefined>('unsaved:'+saved.id,undefined)
  const {drop,start,shown:trip} = useDrag(saved,root,!!live,({id,day,before})=>{
    const item = saved.plan.find(p=>p.id === id)
    if (!item || !live) return
    void editTrip(live,saved.id,t=>{ const plan = moveItem(t.plan,id,day,before); return {...t,plan} },{name:()=>t('item.nameMove',{title:item.title}),title:()=>t('item.moved'),meta:movedTo(item,day),undo:undoMove(trip,id)})
  })
  const days = useMemo(()=>tripDays(trip),[trip]), d = dday(trip,today)
  const flip = useFlip(JSON.stringify([trip.plan.map(p=>[p.id,p.when.date]),drop,openId]))
  useLayoutEffect(()=>{ root.current = flip.current })
  const seen = useRef(selected)
  // 지도에서 핀을 누르면 그 일정이 펼쳐진다
  useEffect(()=>{
    if (seen.current === selected) return
    seen.current = selected
    const item = selected?.startsWith(saved.id) && saved.plan.find(p=>p.placeId && pinKeyOf(saved.id,p.placeId) === selected)
    if (item) { setOpen(item.id); requestAnimationFrame(()=>root.current?.querySelector(`[data-item="${item.id}"]`)?.scrollIntoView({block:'nearest',behavior:motion.reduced ? 'auto' : 'smooth'})) }
  },[selected,saved])
  // 들어오면 이 여행의 예정선과 핀이 보이게 한다
  useEffect(()=>{
    const {view} = getState(), first = pointsOf(saved)[0]
    if (!view.selection.pinKey?.startsWith(saved.id) && first) { seen.current = pinKeyOf(saved.id,first.id); amend({selection:{pinKey:seen.current}}) }
    if (first) frame(saved)
  },[saved.id])
  if (editing === 'trip') return <TripForm trip={saved} onDone={()=>edit(null)}/>
  if (editing) return <ItemForm trip={saved} item={saved.plan.find(p=>p.id === editing.item)} day={editing.day} onDone={()=>edit(null)}/>
  const pick = (item:PlanItem) => {
    const to = openId === item.id ? null : item.id, place = trip.places.find(p=>p.id === item.placeId)
    setOpen(to)
    if (to && place?.position) { seen.current = pinKeyOf(trip.id,place.id); amend({selection:{pinKey:seen.current}}); goSee(place.position,6) }
  }
  const km = planKm(saved), gapText = () => {
    const next = planKm(live && getState().data!.trips.find(t=>t.id === trip.id) || trip), was = planKm(trip), diff = Math.round(next-was)
    const cost = subtotals(itemsOn(moveItem(trip.plan,drop!.id,drop!.day,drop!.before),drop!.day).map(p=>p.estimate))
    return [drop!.day ? dayLabel(drop!.day) : t('date.none'),next > 0 && t('trip.distance',{km:kmText(next)})+(diff ? t(diff > 0 ? 'trip.longer' : 'trip.shorter',{km:kmText(Math.abs(diff))}) : ''),cost.length > 0 && t('trip.thisDay',{money:cost.map(moneyText).join(' + ')})].filter(Boolean).join(comma())
  }
  const section = (day:Day|null) => {
    const rows = itemsOn(trip.plan,day), here = drop?.day === day, n = day && trip.start.precision === 'day' ? daysBetween(trip.start.value,day)+1 : 0, cost = day ? subtotals(rows.map(p=>p.estimate)) : []
    const gap = <div key="gap" className="p-gap"><span>{here && gapText()}</span></div>
    return <section key={day ?? 'none'} className="p-day" data-day={day ?? ''} data-over={here || undefined} data-today={day === today || undefined}>
      <header><b>{day ? dayMonth(day) : t('date.none')}</b>{day && <span data-rest={[0,6].includes(new Date(day).getUTCDay()) || undefined}>{weekday(day)}</span>}<small>{[n > 0 && t('trip.dayN',{n}),cost.length > 0 && cost.map(moneyText).join(' + ')].filter(Boolean).join(comma())}</small>
        {live && <button type="button" className="icon p-small" onClick={()=>edit({day})} aria-label={t('trip.addOn',{day:day ? dayLabel(day) : t('date.none')})} title={t('trip.addItem')}><Plus/></button>}</header>
      <div>{rows.map(p=><div key={p.id} className="p-slot">{here && drop!.before === p.id && gap}<Item trip={trip} item={p} drag={start} open={openId === p.id && !drop} onOpen={()=>pick(p)} onEdit={()=>edit({item:p.id,day})} days={days} lifted={drop?.id === p.id}/></div>)}
        {here && !drop!.before && gap}{!rows.length && !here && <p className="p-none">{t(day ? 'trip.empty' : 'trip.emptyNone')}</p>}</div></section>
  }
  return <>
    <header className="p-hero"><div className="p-hero-day" data-soon={d && d.days >= 0 && d.days <= 7 || undefined}><b>{d?.text ?? t('date.someday')}</b></div><div className="grow"><h3>{trip.title}</h3><small>{rangeText(trip.start,trip.end)}{km > 0 && t('trip.headKm',{km:kmText(km)})}</small></div>
      {live && <button type="button" className="icon p-small" onClick={()=>edit('trip')} aria-label={t('trip.edit')} title={t('trip.edit')}><Pencil/></button>}</header>
    {live && unsaved && <Say tone="warn" icon={<TriangleAlert/>} title={t('trip.unsaved',{n:unsaved.steps.length})} meta={t('save.rolledBackMeta',{names:unsaved.steps.map(s=>read(s.edit.name)).join(comma()),why:unsaved.clash ? t('trip.unsavedClash') : textOf(unsaved.error)})}><Pill tone="fill" onClick={()=>retry(live,saved.id)}>{t(unsaved.clash ? 'trip.applyNow' : 'trip.saveAgain')}</Pill><Pill tone="plain" onClick={()=>setUnsaved(undefined)}>{t('common.discard')}</Pill></Say>}
    <Budget trip={trip}/>
    <div className="p-rail" data-still={!live || undefined} ref={flip}>{[null,...days].map(section)}</div>
    {!trip.plan.length && <Nothing title={t('trip.firstItem')} meta={t('trip.firstItemMeta')}/>}
    {live && <div className="k-row">{(trip.phase === 'planning' || trip.phase === 'active') && <Pill tone="plain" onClick={()=>void editTrip(live,trip.id,t=>({...t,phase:trip.phase === 'planning' ? 'active' : 'finished'}),{name:()=>t(trip.phase === 'planning' ? 'trip.start' : 'trip.finish'),title:()=>t(trip.phase === 'planning' ? 'trip.started' : 'trip.finished'),meta:()=>t('trip.entriesLater'),undo:t=>({...t,phase:trip.phase})})}>{t(trip.phase === 'planning' ? 'trip.start' : 'trip.finish')}</Pill>}
      {trip.phase === 'planning' && <Pill tone="plain" onClick={()=>void editTrip(live,trip.id,t=>({...t,phase:'cancelled'}),{name:()=>t('trip.cancel'),title:()=>t('trip.cancelled'),meta:trip.title,undo:t=>({...t,phase:trip.phase})}).then(ok=>ok && amend({params:{tab:'trips'},selection:{}}))}>{t('trip.cancel')}</Pill>}
      {!trip.entries.length && <Pill tone="plain" icon={<Trash2/>} onClick={()=>void removeDoc(live,'trips',trip.id,trip.title).then(ok=>{ if (ok) amend({params:{tab:'trips'},selection:{}}) })}>{t('common.delete')}</Pill>}</div>}
  </>
}
