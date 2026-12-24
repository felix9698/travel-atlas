import { useMemo, useState } from 'react'
import { ArrowRight, Check, Pencil, Plus, Trash2 } from 'lucide-react'
import { goalProgress, type Goal, type ID } from '../../../shared/index.ts'
import { dateText } from '../../app/derive.ts'
import { timelineOf } from '../../app/model.ts'
import { open, themeOf, useApp, useLive } from '../../app/state.ts'
import { yearColors } from '../../app/theme.ts'
import { useLocale } from '../../i18n/index.ts'
import { Pill } from '../../ui/index.ts'
import { Clash } from './Clash.tsx'
import { removeDoc, saveDoc, say, textOf, useDraft, warn } from './data.ts'
import { t } from './i18n/index.ts'
import { Chips, Field, Form, Nothing, Ring, Stepper } from './kit.tsx'
import { comma, goalEvidence } from './logic.ts'

const metrics = [{id:'regions',label:'goal.regions',unit:'goal.unitRegions'},{id:'recordedDays',label:'goal.days',unit:'goal.unitDays'},{id:'wishes',label:'goal.wishes',unit:'goal.unitPlaces'},{id:'manual',label:'goal.manual'}] as const
type Draft = {id:ID,title:string,metric:Goal['metric'],target:string,start:string,end:string,wishIds:ID[],done:boolean}
const draftOf = (g?:Goal):Draft => ({id:g?.id ?? crypto.randomUUID(),title:g?.title ?? '',metric:g?.metric ?? 'regions',target:g && g.metric !== 'manual' ? String(g.target) : '10',start:g?.start ?? '',end:g?.end ?? '',
  wishIds:g?.metric === 'wishes' ? g.wishIds : [],done:g?.metric === 'manual' ? g.done : false})
const goalOf = (d:Draft):Goal => {
  const base = {id:d.id,title:d.title.trim(),...(d.start && {start:d.start}),...(d.end && {end:d.end})}
  return d.metric === 'manual' ? {...base,metric:'manual',done:d.done} : d.metric === 'wishes' ? {...base,metric:'wishes',wishIds:d.wishIds,target:Number(d.target)} : {...base,metric:d.metric,target:Number(d.target)}
}
function GoalForm({goal,onDone}:{goal?:Goal,onDone:()=>void}) {
  const wishes = useApp(s=>s.data!.wishes), [tried,setTried] = useState(false)
  const form = useDraft('goals',goal,draftOf,goalOf,(saved,made)=>{ say('goal'+saved.id,()=>t(made ? 'goal.made' : 'save.edited'),saved.title); onDone() }), {d:draft,put,busy} = form
  // 지워진 희망도 참조가 남아 있으면 보이고 뺄 수 있다. 모두 이루기가 목표였으면 고른 수를 따라간다.
  const lost = draft.wishIds.filter(id=>!wishes.some(w=>w.id === id)), toggle = (id:ID) => { const {wishIds,target} = draft, next = wishIds.includes(id) ? wishIds.filter(x=>x !== id) : [...wishIds,id]; put({wishIds:next,target:String(Number(target) === wishIds.length ? next.length : Math.max(1,Math.min(Number(target),next.length)))}) }
  const n = Number(draft.target), wrong = {title:!draft.title.trim() && t('common.unnamed'),target:['regions','recordedDays'].includes(draft.metric) && !(Number.isInteger(n) && n > 0) && t('goal.needNumber'),
    wishes:draft.metric === 'wishes' && !draft.wishIds.length && t('goal.needWish'),range:!!draft.start && !!draft.end && draft.start > draft.end && t('goal.badRange')}
  const save = () => { setTried(true); if (!Object.values(wrong).some(Boolean)) void form.save() }
  const cancel = () => { form.forget(); onDone() }, err = (v:string|false) => tried && v ? v : undefined
  return <Form label={t(goal ? 'goal.edit' : 'goal.new')} onSubmit={save} onCancel={cancel}><h3>{t(goal ? 'goal.edit' : 'goal.ask')}</h3>
    <Field label={t('common.name')} error={err(wrong.title)}><input className="k-input" name="goal" value={draft.title} onChange={e=>put({title:e.target.value})} placeholder={t('goal.example')}/></Field>
    <Field label={t('goal.countBy')} group><Chips label={t('goal.basis')} items={metrics.map(m=>({id:m.id as Goal['metric'],label:t(m.label)}))} value={[draft.metric]} onPick={metric=>put({metric,...(metric === 'wishes' ? {target:String(draft.wishIds.length)} : draft.metric === 'wishes' && {target:'10'})})}/></Field>
    {['regions','recordedDays'].includes(draft.metric) && <Field label={t('goal.target')} error={err(wrong.target)}><input className="k-input" name="target" type="number" min={1} step={1} value={draft.target} onChange={e=>put({target:e.target.value})}/></Field>}
    {draft.metric === 'wishes' && <Field label={t('goal.whichWishes')} group error={err(wrong.wishes)} hint={t('goal.wishesHint')}><Chips multi label={t('goal.whichWishes')} items={[...wishes.map(w=>({id:w.id,label:w.title})),...lost.map((id,i)=>({id,label:lost.length > 1 ? t('goal.lostWishN',{n:i+1}) : t('goal.lostWish'),title:t('goal.lostWishTitle')}))]} value={draft.wishIds} onPick={toggle}/></Field>}
    {draft.metric === 'wishes' && draft.wishIds.length > 1 && <Field label={t('goal.howMany')} group><Stepper label={t('goal.target')} value={n} min={1} max={draft.wishIds.length} unit={t('goal.ofPlaces',{n:draft.wishIds.length})} onChange={v=>put({target:String(v)})}/></Field>}
    <Field label={t('goal.period')} group error={err(wrong.range)} hint={t('goal.periodHint')}><div className="k-pair"><input className="k-input" type="date" aria-label={t('goal.start')} value={draft.start} onChange={e=>put({start:e.target.value})}/><input className="k-input" type="date" aria-label={t('goal.end')} value={draft.end} onChange={e=>put({end:e.target.value})}/></div></Field>
    <Clash kind="goals" of={form}/>
    <div className="k-row end p-save"><Pill tone="plain" onClick={cancel}>{t('common.cancel')}</Pill><Pill tone="fill" type="submit" state={busy ? 'busy' : 'idle'}>{t(goal ? 'common.save' : 'goal.set')}</Pill></div></Form>
}
function GoalCard({goal,onEdit}:{goal:Goal,onEdit:()=>void}) {
  const data = useApp(s=>s.data)!, live = useLive(), locale = useLocale(), theme = useApp(themeOf), time = useApp(timelineOf), [shown,show] = useState(false), [busy,setBusy] = useState(false)
  const {value,target,done} = useMemo(()=>goalProgress(goal,data.trips),[goal,data.trips]), proof = useMemo(()=>goalEvidence(goal,data.trips,data.wishes),[goal,data,locale])
  const colors = useMemo(()=>yearColors(theme,time.first,time.last),[theme,time]), manual = goal.metric === 'manual', metric = metrics.find(m=>m.id === goal.metric)!
  const colorOf = (year?:number) => year ? colors[year-time.first] : 'var(--ink-2)'
  async function flip() {
    if (goal.metric !== 'manual') return
    setBusy(true)
    const result = await saveDoc(live!,'goals',{...goal,done:!goal.done})
    setBusy(false)
    if (!result.ok) warn('goal',()=>t('save.notSaved'),()=>textOf(result.error))
  }
  return <article className="k-tile p-goal" data-goal={goal.id} data-done={done}>
    <div className="p-goal-top"><Ring parts={manual ? done ? ['var(--plan)'] : [] : proof.map(p=>colorOf(p.year))} target={target}>{manual ? done && <Check/> : <b>{Math.min(100,Math.floor(value/target*100))}<small>%</small></b>}</Ring>
      <div><h3>{goal.title}</h3>{manual ? <Pill tone={done ? 'plain' : 'fill'} disabled={!live} state={busy ? 'busy' : 'idle'} onClick={()=>void flip()}>{t(done ? 'goal.reopen' : 'goal.finish')}</Pill>
        : <button type="button" className="p-count" aria-expanded={shown} disabled={!value} onClick={()=>show(!shown)} title={t('goal.showProof')}><b>{value}</b> / {target}{'unit' in metric && t(metric.unit,{n:target})}{value > 0 && <small>{t(shown ? 'goal.hideProof' : 'goal.showProof')}</small>}</button>}
        <small>{done && !manual ? t('goal.achieved') : ''}{goal.start || goal.end ? t('goal.between',{from:goal.start ? dateText({precision:'day',value:goal.start}) : t('goal.fromFirst'),to:goal.end ? dateText({precision:'day',value:goal.end}) : t('goal.untilNow')}) : t('goal.allEntries')}</small></div>
      {live && <nav><button type="button" className="icon p-small" onClick={onEdit} aria-label={t('common.edit')} title={t('common.edit')}><Pencil/></button><button type="button" className="icon p-small" onClick={()=>void removeDoc(live,'goals',goal.id,goal.title)} aria-label={t('common.delete')} title={t('common.delete')}><Trash2/></button></nav>}</div>
    {shown && <ol className="p-proof" aria-label={t('goal.proofLabel')}>{proof.map(p=><li key={p.key}><button type="button" onClick={()=>open({screen:'dates',params:{date:p.date.precision === 'unknown' ? undefined : p.date.value,tripId:p.trip.id,entryId:p.entry.id}})}>
      <i style={{background:colorOf(p.year)}}/><span><b>{p.label}</b><small>{[goal.metric !== 'recordedDays' && dateText(p.date),p.trip.title,p.count > 1 && t('goal.entries',{n:p.count})].filter(Boolean).join(comma())}</small></span><ArrowRight/></button></li>)}</ol>}
  </article>
}
export function Goals() {
  const goals = useApp(s=>s.data!.goals), live = useLive(), [editing,edit] = useState<ID|'new'|null>(null)
  if (editing) return <GoalForm key={editing} goal={goals.find(g=>g.id === editing)} onDone={()=>edit(null)}/>
  return <>{goals.length ? <><div className="k-row"><h3 className="grow">{t('plan.goals')}</h3><Pill tone="fill" icon={<Plus/>} disabled={!live} onClick={()=>edit('new')}>{t('goal.set')}</Pill></div><p className="dim">{t('goal.ringHint')}</p>{goals.map(g=><GoalCard key={g.id} goal={g} onEdit={()=>edit(g.id)}/>)}</>
    : <Nothing title={t('goal.none')} meta={t('goal.noneMeta')}><Pill tone="fill" icon={<Plus/>} disabled={!live} onClick={()=>edit('new')}>{t('goal.first')}</Pill></Nothing>}</>
}
