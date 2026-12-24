import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, MapPin, MapPinPlus, Pencil, Plus, Trash2 } from 'lucide-react'
import type { ID, Wish } from '../../../shared/index.ts'
import { atlas } from '../../app/atlas.ts'
import { localDay, wishKeyOf } from '../../app/derive.ts'
import { setStage } from '../../app/stage.ts'
import { amend, getState, open, pickPoint, selectPin, set as setApp, useApp, useLive } from '../../app/state.ts'
import { getLocale, useLanguage } from '../../i18n/index.ts'
import { Pill } from '../../ui/index.ts'
import { motion } from '../../ui/motion.ts'
import { Clash } from './Clash.tsx'
import { goSee, putInPlan, removeDoc, say, useCatalog, useDraft } from './data.ts'
import { t } from './i18n/index.ts'
import { Chips, Field, Form, MonthDial, MoneyInput, Nothing, cx, mix } from './kit.tsx'
import { comma, moneyText, monthOf, monthShort, priorityName, regionText, readMoney, wishStates, type MoneyDraft, type WishState } from './logic.ts'
import { AirportPicker, NearAirports, PlacePicker, Tag, airportText } from './pickers.tsx'

const stateName = (s:WishState) => s === 'open' ? '' : t(`wish.${s}`)
/** spot은 찾아 고른 이름, mapped는 지도에서 고른 자리. 둘 다 없으면 저장된 자리를 읽어 보인다. */
type Draft = Omit<Wish,'budget'> & {budget:MoneyDraft,spot:string,mapped?:boolean}
const spotOf = (d:Draft) => d.mapped ? d.region ? t('wish.fromMapIn',{region:regionText(d.region)}) : t('wish.fromMap') : d.spot || (d.position ? `${d.position.lat.toFixed(2)}, ${d.position.lng.toFixed(2)}` : d.region ? regionText(d.region) : '')
const draftOf = (w:Wish|undefined,currency:string):Draft => ({...(w ?? {id:crypto.randomUUID(),title:'',months:[],reason:'',priority:'normal',airports:[]}),budget:w?.budget ?? {amount:'',currency},spot:''})

function WishForm({wish,onDone}:{wish?:Wish,onDone:(id?:ID)=>void}) {
  const currency = useApp(s=>s.settings?.data.currency ?? 'KRW'), picked = useApp(s=>s.view.selection.region), catalog = useCatalog(), [tried,setTried] = useState(false)
  const form = useDraft('wishes',wish,w=>draftOf(w,currency),({spot:_,mapped:__,budget,...rest}):Wish=>{ const {money} = readMoney(budget); return {...rest,title:rest.title.trim(),reason:rest.reason.trim(),...(money && {budget:money})} },(saved,made)=>{
    say('wish'+saved.id,()=>t(made ? 'wish.saved' : 'save.edited'),saved.title)
    onDone(saved.id)
    if (saved.position) { atlas.reveal(saved.position); requestAnimationFrame(()=>atlas.ripple(wishKeyOf(saved.id))) }
  })
  const language = useLanguage(), {d:draft,put,busy} = form, money = readMoney(draft.budget), title = draft.title.trim(), save = () => { setTried(true); if (title && !money.error) void form.save() }
  // 고치는 동안의 자리를 유령 핀으로 보여 준다. 이미 저장된 희망의 핀은 그대로 둔다.
  const p = draft.position, moved = p && (p.lng !== wish?.position?.lng || p.lat !== wish.position.lat), picking = useApp(s=>s.picking), mapless = useApp(s=>s.detail?.state === 'noWebGL')
  useEffect(()=>{ setStage(moved ? {mode:'add',pins:[{key:'draft',entryIds:[],point:{lng:p.lng,lat:p.lat},kind:'wish',label:title || t('wish.here')}],onEvent:e=>e.type === 'pin' && e.pinKey === 'draft'} : null) },[moved,p?.lng,p?.lat,language])
  useEffect(()=>()=>{ setStage(null); if (getState().picking) setApp({picking:false}) },[])
  const onMap = () => picking ? setApp({picking:false}) : pickPoint(({point,region})=>put({position:{lng:+point.lng.toFixed(5),lat:+point.lat.toFixed(5),precision:'exact',source:'pin'},region,spot:'',mapped:true}))
  const toggle = (iata:string) => put({airports:draft.airports.includes(iata) ? draft.airports.filter(a=>a !== iata) : [...draft.airports,iata]})
  const cancel = () => { if (getState().picking) { setApp({picking:false}); return } form.forget(); onDone() }
  return <Form label={t(wish ? 'wish.edit' : 'wish.new')} onSubmit={save} onCancel={cancel}><h3>{t(wish ? 'common.edit' : 'wish.ask')}</h3>
    <Field label={t('wish.where')} group hint={t(draft.region && !draft.position ? 'wish.onlyCountry' : draft.position ? draft.position.source === 'pin' ? 'wish.pinExact' : 'wish.pinCity' : 'wish.whereHint')}>
      <PlacePicker label={t('wish.where')} value={spotOf(draft)} onPick={s=>{ put({spot:s.name,mapped:undefined,region:s.region,position:s.point && {...s.point,precision:'city',source:'search'},...(!title && {title:s.name})}); if (s.point) atlas.reveal(s.point) }}/>
      <div className="k-row">{!mapless && <Pill tone="plain" icon={<MapPinPlus/>} aria-pressed={picking} onClick={onMap}>{t(picking ? 'wish.picking' : 'wish.pickOnMap')}</Pill>}{(draft.region || draft.position) && <Tag label={t('wish.position')} onRemove={()=>put({spot:'',mapped:undefined,region:undefined,position:undefined})}>{draft.position?.source === 'pin' || !draft.region ? spotOf(draft) : regionText(draft.region)}</Tag>}</div>
      {picked && picked !== draft.region && <Pill tone="plain" icon={<MapPin/>} onClick={()=>put({region:picked,position:undefined,spot:'',mapped:undefined,...(!title && {title:regionText(picked)})})}>{mix(h=>t('wish.pressed',{at:h[0]}),regionText(picked))}</Pill>}</Field>
    <Field label={t('common.name')} error={tried && !title ? t('common.unnamed') : undefined}><input className="k-input" name="title" value={draft.title} onChange={e=>put({title:e.target.value})} placeholder={t('wish.example')}/></Field>
    <Field label={t('wish.why')}><textarea className="k-input" name="reason" value={draft.reason} onChange={e=>put({reason:e.target.value})}/></Field>
    <Field label={t('wish.when')} group hint={t('wish.whenHint')}><MonthDial label={t('wish.months')} value={draft.months} onChange={months=>put({months})}><b>{draft.months.length ? t('unit.months',{n:draft.months.length}) : t('wish.anytime')}</b></MonthDial></Field>
    <Field label={t('wish.heart')} group><Chips label={t('wish.priority')} items={(['high','normal','low'] as const).map(id=>({id,label:priorityName(id)}))} value={[draft.priority]} onPick={priority=>put({priority})}/></Field>
    <Field label={t('wish.airports')} group>{draft.airports.length > 0 && <div className="k-row">{draft.airports.map(a=><Tag key={a} label={a} onRemove={()=>toggle(a)}>{airportText(catalog,a)}</Tag>)}</div>}
      <AirportPicker label={t('wish.findAirport')} value="" onPick={a=>{ if (!draft.airports.includes(a)) toggle(a) }}/><NearAirports point={draft.position} value={draft.airports} onToggle={toggle}/></Field>
    <Field label={t('wish.budget')} group error={money.error}><MoneyInput label={t('wish.budget')} value={draft.budget} onChange={budget=>put({budget})}/></Field>
    <Clash kind="wishes" of={form}/>
    <div className="k-row end p-save"><Pill tone="plain" onClick={cancel}>{t('common.cancel')}</Pill><Pill tone="fill" type="submit" state={busy ? 'busy' : 'idle'}>{t(wish ? 'common.save' : 'wish.add')}</Pill></div></Form>
}

/** 어느 여행에 넣을지 고른다. 희망과 탐색 후보가 함께 쓴다. */
export function TripPick({onPick,onClose,busy}:{onPick:(tripId?:ID)=>void,onClose:()=>void,busy:boolean}) {
  const all = useApp(s=>s.data?.trips), trips = all?.filter(t=>t.phase === 'planning' || t.phase === 'active') ?? []
  return <div className="p-pick" role="group" aria-label={t('wish.whichTrip')}><h4>{t('wish.whichTripAsk')}</h4>
    {trips.map(trip=><button key={trip.id} type="button" disabled={busy} onClick={()=>onPick(trip.id)}><b>{trip.title}</b><small>{mix(h=>t('wish.items',{at:h[0]}),trip.plan.length)}</small></button>)}
    <button type="button" disabled={busy} onClick={()=>onPick()}><b>{t('wish.newTrip')}</b><Plus/></button><Pill tone="plain" onClick={onClose}>{t('common.close')}</Pill></div>
}

function WishCard({wish,state,tripId,on,onEdit}:{wish:Wish,state:WishState,tripId?:ID,on:boolean,onEdit:()=>void}) {
  const live = useLive(), node = useRef<HTMLElement>(null), catalog = useCatalog(), [picking,setPicking] = useState(false), [busy,setBusy] = useState(false)
  useEffect(()=>{ if (on) node.current?.scrollIntoView({block:'nearest',behavior:motion.reduced ? 'auto' : 'smooth'}); else setPicking(false) },[on])
  const pin = wishKeyOf(wish.id)
  const pick = () => {
    if (on) { amend({params:{tab:'wishes'},selection:{}}); return }
    amend({params:{tab:'wishes',wishId:wish.id},selection:wish.position ? {pinKey:pin} : {}})
    if (wish.position) goSee(wish.position,4.6); else if (wish.region) atlas.country(wish.region)
  }
  async function into(trip?:ID) {
    setBusy(true)
    await putInPlan(live!,{title:wish.title,region:wish.region,position:wish.position,wishId:wish.id},trip)
    setBusy(false); setPicking(false)
  }
  return <article ref={node} className={cx('k-tile p-wish',on && 'on')} data-wish={wish.id} data-state={state} data-priority={wish.priority} data-flip={wish.id} onPointerEnter={()=>{ if (wish.position && !atlas.moving) atlas.ripple(pin) }}>
    <button type="button" className="p-wish-head" aria-expanded={on} onClick={pick}><i className="p-drop" aria-hidden>{state === 'fulfilled' && <Check/>}</i>
      <span><b>{wish.title}</b><small>{[wish.region && regionText(wish.region),wish.priority !== 'normal' && priorityName(wish.priority),stateName(state)].filter(Boolean).join(comma())}</small></span>
      <svg viewBox="0 0 74 14" className="p-months" role="img" aria-label={wish.months.length ? wish.months.map(monthShort).join(' ') : t('wish.noMonth')}>{Array.from({length:12},(_,i)=>{ const yes = wish.months.includes(i+1); return <rect key={i} data-on={yes || undefined} x={i*6.2} y={yes ? 0 : 5} width={4.2} height={yes ? 14 : 4} rx={2}/> })}</svg></button>
    {wish.reason && <p>{wish.reason}</p>}
    {on && <div className="p-more"><small>{[wish.months.length > 0 && wish.months.map(monthShort).join(' '),wish.airports.length > 0 && wish.airports.map(a=>airportText(catalog,a)).join(t('wish.or')),wish.budget && t('wish.budgetOf',{money:moneyText(wish.budget)})].filter(Boolean).join(comma())}</small>
      {picking ? <TripPick busy={busy} onPick={id=>void into(id)} onClose={()=>setPicking(false)}/> : <div className="k-row">
        {tripId ? <Pill tone="fill" onClick={()=>amend({params:{tab:'trips',tripId}})}>{t('pick.view')}</Pill> : <Pill tone="fill" disabled={!live} onClick={()=>setPicking(true)}>{t('wish.intoPlan')}</Pill>}
        <Pill tone="plain" onClick={()=>open({screen:'explore',params:{wishId:wish.id}})}>{t('wish.explore')}</Pill>
        {live && <><button type="button" className="icon p-small" onClick={onEdit} aria-label={t('common.edit')} title={t('common.edit')}><Pencil/></button><button type="button" className="icon p-small" onClick={()=>void removeDoc(live,'wishes',wish.id,wish.title)} aria-label={t('common.delete')} title={t('common.delete')}><Trash2/></button></>}</div>}</div>}
  </article>
}

const rank = {high:0,normal:1,low:2}
export function Wishes() {
  const data = useApp(s=>s.data)!, selected = useApp(s=>s.view.selection.pinKey), wishId = useApp(s=>s.view.params.wishId), live = useLive(), language = useLanguage()
  const [editing,edit] = useState<ID|'new'|null>(null), [month,setMonth] = useState<number[]>([])
  const states = useMemo(()=>wishStates(data.wishes,data.trips),[data])
  const drops = useMemo(()=>Array.from({length:12},(_,i)=>data.wishes.filter(w=>w.months.includes(i+1)).length),[data.wishes])
  const rows = useMemo(()=>data.wishes.filter(w=>!month.length || w.months.includes(month[0]))
    .sort((a,b)=>+(states.get(a.id)!.state === 'fulfilled')-+(states.get(b.id)!.state === 'fulfilled') || rank[a.priority]-rank[b.priority] || (getLocale() === 'ko-KR' ? a.title < b.title ? -1 : 1 : a.title.localeCompare(b.title,getLocale()))),[data.wishes,states,month,language])
  const active = selected?.startsWith('wish:') ? selected.slice(5) : wishId
  // 밖에서 희망을 가리키고 들어오면 그 핀을 함께 고른다. 지도에서 핀을 바꾸면 카드도 따라온다.
  useEffect(()=>{
    const wish = data.wishes.find(w=>w.id === wishId)
    if (wish?.position && !getState().view.selection.pinKey) { selectPin(wishKeyOf(wish.id)); atlas.place(wish.position,4.6) }
  },[])
  useEffect(()=>{ if (active && month.length && !data.wishes.find(w=>w.id === active)?.months.includes(month[0])) setMonth([]) },[active])
  const now = +localDay().slice(5,7)
  if (editing) return <WishForm key={editing} wish={data.wishes.find(w=>w.id === editing)} onDone={id=>{ edit(null); if (id) amend({params:{tab:'wishes',wishId:id},selection:data.wishes.some(w=>w.id === id && w.position) || getState().data?.wishes.some(w=>w.id === id && w.position) ? {pinKey:wishKeyOf(id)} : {}}) }}/>
  return <>
    {data.wishes.length > 0 && <section className="p-dial"><MonthDial label={t('wish.byMonth')} value={month} single drops={drops} now={now} onChange={setMonth}><b>{month.length ? monthShort(month[0]) : t('unit.places',{n:data.wishes.length})}</b><span>{month.length ? t('unit.places',{n:drops[month[0]-1]}) : t('wish.whenGo')}</span></MonthDial></section>}
    {data.wishes.length > 0 && <div className="k-row"><h3 className="grow">{month.length ? t('wish.goodIn',monthOf(month[0])) : t('plan.wishes')}</h3><Pill tone="fill" icon={<Plus/>} disabled={!live} onClick={()=>edit('new')}>{t('wish.add')}</Pill></div>}
    {!data.wishes.length && <Nothing title={t('wish.none')} meta={t('wish.noneMeta')}><Pill tone="fill" icon={<Plus/>} disabled={!live} onClick={()=>edit('new')}>{t('wish.first')}</Pill></Nothing>}
    {data.wishes.length > 0 && !rows.length && <Nothing title={t('wish.noneIn',monthOf(month[0]))}/>}
    <div className="p-list">{rows.map(w=><WishCard key={w.id} wish={w} {...states.get(w.id)!} on={w.id === active} onEdit={()=>edit(w.id)}/>)}</div>
  </>
}
