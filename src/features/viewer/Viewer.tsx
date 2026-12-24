import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, ExternalLink, ImageOff, X } from 'lucide-react'
import { Pic } from '../../app/Pic.tsx'
import { dateText } from '../../app/derive.ts'
import { cut, t } from '../../app/i18n/index.ts'
import { allEntries } from '../../app/model.ts'
import { amend, back, getState, open, sourceOf, useApp } from '../../app/state.ts'
import { useYearColors } from '../../app/useYearColors.ts'
import { messageOf } from '../../i18n/index.ts'
import { motion } from '../../ui/motion.ts'
import './viewer.css'

/** 전체 화면 사진. ←→ 넘기기, Home/End, Esc 닫기. 뒤로 가기로도 닫힌다. */
export function Viewer() {
  const {ids,id,hash} = useApp(s=>s.view.viewer)!, rows = allEntries(useApp(s=>s.data)), {colorOf} = useYearColors(), node = useRef<HTMLDialogElement>(null)
  const shots = useMemo(()=>ids.flatMap(key=>{ const m = rows.find(r=>r.id === key); return m ? m.entry.photos.map(p=>({m,p})) : [] }),[ids,rows])
  // 보던 사진이 없어지면 없다고 말한다. 다른 사진을 대신 보이면 그 사진의 원본을 열거나 저장하게 된다.
  const at = shots.findIndex(s=>s.m.id === id && s.p.hash === hash), shot = shots[at], last = useRef(0)
  if (at >= 0) last.current = at
  const [prev,next] = at < 0 ? [Math.min(last.current,shots.length)-1,last.current] : [at-1,at+1]
  const go = (i:number) => { const s = shots[i]; if (s && i !== at) amend({viewer:{ids,id:s.m.id,hash:s.p.hash}}) }
  // 지금 보고 있는 사진. 닫거나 넘기면 바뀌어 늦게 온 원본을 버린다.
  const now = useRef(''), key = id+hash, [asked,setAsked] = useState<{key:string,fault?:()=>string,save:boolean}|null>(null), mine = asked?.key === key ? asked : null
  useLayoutEffect(()=>{ now.current = key; return () => { now.current = '' } },[key])
  // 초점은 노드가 사라지기 전에 되돌린다
  useLayoutEffect(()=>{ const d = node.current!, before = document.activeElement as HTMLElement|null; d.showModal(); d.querySelector<HTMLElement>('header .icon,.v-none button')?.focus(); return () => { d.close(); if (before?.isConnected) before.focus({preventScroll:true}) } },[])
  useEffect(()=>{ node.current?.querySelector('.v-strip [aria-current]')?.scrollIntoView({block:'nearest',inline:'center',behavior:motion.reduced ? 'auto' : 'smooth'}) },[at])
  // 읽는 동안에도 단추를 끄지 않는다. 끄면 초점이 사진 화면 밖으로 빠진다.
  const busy = !!mine && !mine.fault
  async function original(save:boolean) {
    if (busy) return
    setAsked({key,save})
    const got = await sourceOf(getState()).photo(shot.p.hash,'original')
    if (now.current !== key) { if (got.ok) got.data.release(); return }
    if (!got.ok) { setAsked({key,save,fault:()=>messageOf(got.error)}); return }
    setAsked(null)
    const a = Object.assign(document.createElement('a'),{href:got.data.url,...(save ? {download:shot.p.originalName} : {target:'_blank'})})
    a.click()
    // 새 탭이 읽을 시간을 준 뒤 놓는다
    setTimeout(got.data.release,60000)
  }
  const m = shot?.m
  return <dialog ref={node} className="viewer" aria-label={t('viewer.label')} style={{'--y':colorOf(m?.year)} as never} onCancel={e=>{ e.preventDefault(); back() }} onKeyDown={e=>{
    const to = {ArrowLeft:prev,ArrowRight:next,Home:0,End:shots.length-1}[e.key]
    e.stopPropagation()
    if (to !== undefined) { e.preventDefault(); go(to) }
  }}>{shots.length ? <>
    <div className="v-stage" onClick={e=>{ if (e.target === e.currentTarget) back() }}>{shot && m ? <figure key={shot.p.hash+m.id}><Pic hash={shot.p.hash} alt=""/><Pic hash={shot.p.hash} variant="view" retry alt={shot.p.caption ?? t('photo.of',{name:m.place?.name ?? m.tripTitle})}/></figure>
      : <p className="v-none" role="status"><ImageOff/>{t('viewer.gone')}</p>}</div>
    <button type="button" className="v-go" data-to="prev" aria-label={t('viewer.prev')} disabled={!shots[prev]} onClick={()=>go(prev)}><ChevronLeft/></button>
    <button type="button" className="v-go" data-to="next" aria-label={t('viewer.next')} disabled={!shots[next]} onClick={()=>go(next)}><ChevronRight/></button>
    <header><span aria-live="polite">{shot ? `${at+1} / ${shots.length}` : t('common.photosCount',{n:shots.length})}</span>{shot && <><button type="button" aria-busy={busy} onClick={()=>void original(false)}><ExternalLink/>{t('viewer.open')}</button><button type="button" aria-busy={busy} onClick={()=>void original(true)}><Download/>{t('viewer.save')}</button></>}<button type="button" className="icon" aria-label={t('common.close')} onClick={back}><X/></button></header>
    {shot && mine?.fault && <p className="v-fault" role="alert"><b>{t('viewer.failed')}</b> {mine.fault()} <button type="button" onClick={()=>void original(mine.save)}>{t('common.retry')}</button></p>}
    <footer>{shot && m && <div><h2>{m.place?.name ?? m.tripTitle}</h2><p>{dateText(m.entry.when.date)} {m.entry.when.time}</p>{shot.p.caption && <p key={key} className="v-caption">{shot.p.caption}</p>}
      <button type="button" onClick={()=>open({viewer:undefined,screen:'trip',params:{tripId:m.tripId,entryId:m.entry.id}})}>{cut(t('viewer.readIn',{title:m.tripTitle}),m.tripTitle)}</button></div>}
      {(shots.length > 1 || !shot) && <nav className="v-strip" aria-label={t('viewer.list')}>{shots.map((s,i)=><button key={s.m.id+s.p.hash} type="button" aria-label={t('viewer.nth',{n:i+1})} aria-current={i === at || undefined} onClick={()=>go(i)}><Pic hash={s.p.hash} alt=""/></button>)}</nav>}</footer>
  </> : <p className="v-none">{t('viewer.none')} <button type="button" onClick={back}>{t('common.close')}</button></p>}</dialog>
}
