import { useEffect, useState } from 'react'
import { CalendarDays, Combine, MapPin, Scissors, X } from 'lucide-react'
import { Pic } from '../../app/Pic.tsx'
import { dateKey, dateText } from '../../app/derive.ts'
import { cut, listed, t } from '../../app/i18n/index.ts'
import { useApp } from '../../app/state.ts'
import { Pill } from '../../ui/index.ts'
import { useFlip } from '../plan/kit.tsx'
import { groupDay, groupPosition, mergeGroup, splitGroup, type Group } from './form.ts'
import { nameless, setGroups, takeGroups, useDesk } from './session.ts'

/** 여러 사진의 임시 묶음. 여행 배정·나누기·합치기를 사용자가 확인해야 기록이 된다. */
export function Groups() {
  const groups = useDesk(d=>d.groups)!, trips = useApp(s=>s.data?.trips)
  const [picked,pick] = useState<ReadonlySet<string>>(new Set()), [names,setNames] = useState<Record<string,string>>({})
  const flip = useFlip(groups.map(g=>g.id+g.shots.length).join())
  useEffect(()=>{ let on = true; void nameless().then(f=>{ if (on) setNames(Object.fromEntries(groups.map(g=>{ const at = groupPosition(g); return [g.id,at ? f({position:at}) : '']}))) }); return () => { on = false } },[groups])
  const patch = (id:string,p:Partial<Group>) => setGroups(gs=>gs.map(g=>g.id === id ? {...g,...p} : g))
  const fresh = [...new Set(groups.map(g=>g.trip).filter(id=>id.startsWith('new:')))]
  const newName = (id:string) => {
    const days = groups.filter(g=>g.trip === id).map(groupDay).filter(Boolean).sort(), [from,to] = [days[0],days.at(-1)].map(d=>d && dateText({precision:'day',value:d}))
    return listed(fresh.length > 1 ? t('record.newTripN',{n:fresh.indexOf(id)+1}) : t('record.newTrip'),from && (from === to ? from : t('date.range',{from,to:to!})))
  }
  const total = groups.reduce((n,g)=>n+g.shots.length,0)
  return <section className="r-groups" aria-label={t('groups.label')}><p>{cut(t('groups.intro',{n:total}),total)}</p>
    <div ref={flip}>{groups.map((g,i)=>{
      const day = groupDay(g), at = groupPosition(g), here = g.shots.filter(s=>picked.has(s.photo.hash)).length
      return <article key={g.id} data-flip={g.id} data-group={i}><header><h4>{day ? dateText({precision:'day',value:day}) : t('groups.noDay')}</h4><small>{names[g.id] || (at ? '' : t('groups.noPlace'))}{t('list.sep')}{cut(t('groups.count',{n:g.shots.length}),g.shots.length)}</small>
        <button type="button" className="icon r-tiny" aria-label={t('groups.remove')} title={t('groups.remove')} onClick={()=>setGroups(gs=>gs.filter(x=>x.id !== g.id))}><X/></button></header>
        <div className="r-shots">{g.shots.map(s=><button key={s.photo.hash} type="button" aria-pressed={picked.has(s.photo.hash)} aria-label={listed(s.photo.originalName,s.when?.time)} onClick={()=>pick(old=>{ const n = new Set(old); if (!n.delete(s.photo.hash)) n.add(s.photo.hash); return n })}><Pic hash={s.photo.hash} alt=""/>{s.when?.time && <time>{s.when.time}</time>}</button>)}</div>
        <div className="k-chips"><button type="button" disabled={!day} aria-pressed={g.useDate} onClick={()=>patch(g.id,{useDate:!g.useDate})}><CalendarDays/>{t('groups.useDate')}</button><button type="button" disabled={!at} aria-pressed={g.usePlace} onClick={()=>patch(g.id,{usePlace:!g.usePlace})}><MapPin/>{t('groups.usePlace')}</button></div>
        <select className="k-input" aria-label={t('groups.trip',{n:i+1})} value={g.trip} onChange={e=>patch(g.id,{trip:e.target.value === 'new' ? 'new:'+crypto.randomUUID() : e.target.value})}>
          {fresh.map(id=><option key={id} value={id}>{newName(id)}</option>)}<option value="new">{t('groups.separate')}</option>
          {[...trips ?? []].sort((a,b)=>dateKey(a.start) < dateKey(b.start) ? 1 : -1).map(p=><option key={p.id} value={p.id}>{listed(p.title,dateText(p.start))}</option>)}</select>
        <div className="k-row">{here > 0 && here < g.shots.length && <Pill tone="fill" icon={<Scissors/>} onClick={()=>{ setGroups(gs=>splitGroup(gs,g.id,picked)); pick(new Set()) }}>{cut(t('groups.split',{n:here}),here)}</Pill>}
          {i > 0 && <Pill tone="plain" icon={<Combine/>} onClick={()=>setGroups(gs=>mergeGroup(gs,g.id,gs[i-1].id))}>{t('groups.merge')}</Pill>}</div>
      </article>})}</div>
  </section>
}
/** 묶음을 확인하는 단추. 시트 아래에 늘 보인다. */
export function Take() {
  const n = useDesk(d=>d.groups?.length ?? 0), busy = useDesk(d=>d.jobs.some(j=>j.stage !== 'failed')), [going,go] = useState(false)
  return <Pill tone="fill" className="r-take" state={going ? 'busy' : 'idle'} disabled={busy || !n} onClick={()=>{ go(true); void takeGroups().finally(()=>go(false)) }}>{cut(t('groups.make',{n}),n)}</Pill>
}
