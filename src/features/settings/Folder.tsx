// 자료 폴더: 지금 어디에 있는지 보이고 다른 폴더로 바꾼다. 판정은 모두 서버가 하고(tools/README.md 15.3), 화면은 허락된 것만 내놓는다.
// 기록을 열지 못한 때에도 쓴다. 자료 목록(state.data)에 기대지 않는다.
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import { FolderCheck, FolderOpen, FolderSearch, FolderSync, FolderX, RefreshCw, TriangleAlert } from 'lucide-react'
import type { ArchiveLocation, LocationCandidate, LocationSwitch } from '../../../shared/api.ts'
import { t as word } from '../../app/i18n/index.ts'
import { losses, renew } from '../../app/renew.ts'
import { settled, type Live } from '../../app/source.ts'
import { load } from '../../app/state.ts'
import { formatTime } from '../../i18n/index.ts'
import { Pill } from '../../ui/index.ts'
import { textOf, warn, type Fail } from '../plan/data.ts'
import { Busy, Field, Say } from '../plan/kit.tsx'
import { getDesk } from '../record/session.ts'
import { t } from './i18n/index.ts'

type Mode = LocationSwitch['mode']
type Found = Extract<LocationCandidate,{status:'archive'}>
type Step = {mode:Mode,path:string,from:string,/** 열 기록 */about?:Found,running?:boolean}

/** 기록 수와 마지막 수정. 덜 동기화됐거나 낡은 기록을 여기서 알아본다. */
const About = ({of:{counts,latestUpdatedAt}}:{of:Found}) => <>{t('care.counts',counts)}{latestUpdatedAt && <><br/>{t('folder.latest',{date:formatTime(latestUpdatedAt,{year:'numeric',month:'numeric',day:'numeric'})})}</>}{counts.issues > 0 && <><br/>{t('folder.issues',{n:counts.issues})}</>}</>

/** 뒤 화면이 눌리지 않는 확인 창. 옮기는 동안에는 닫히지 않는다. */
function Confirm({step,onRun,onClose}:{step:Step,onRun:()=>void,onClose:()=>void}) {
  const node = useRef<HTMLDialogElement>(null), {mode,running} = step
  useLayoutEffect(()=>{ const d = node.current!, before = document.activeElement as HTMLElement|null; d.showModal(); return () => { d.close(); if (before?.isConnected) before.focus({preventScroll:true}) } },[])
  // 묻는 동안에도 잃을 것이 생긴다(실패한 저장이 뒤늦게 드러남, 늦게 끝난 초안). 세는 곳이 여럿이라 알림을 받지 않고 다시 센다.
  const [,recount] = useReducer((n:number)=>n+1,0), risk = losses().length > 0, left = risk ? 'unsaved' : mode !== 'copy' && getDesk().draft !== 'none' ? 'draft' : undefined
  useEffect(()=>{ const id = setInterval(recount,300); return () => clearInterval(id) },[])
  // 누른 단추가 사라지면 초점이 창 밖으로 빠져 Esc가 뒤 화면을 닫는다
  useLayoutEffect(()=>{ if (running) node.current!.focus() },[running])
  return <dialog ref={node} tabIndex={-1} className="s-ask" aria-labelledby="s-ask" onCancel={e=>e.preventDefault()} onKeyDown={e=>{ e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); if (!running) onClose() } }}>
    <h3 id="s-ask">{t(`folder.${mode}`)}</h3><p className="s-path" translate="no">{step.path}</p>
    {running ? <><Busy what={t(mode === 'copy' ? 'folder.copying' : 'folder.switching')}/><p>{t('folder.dontClose')}</p></> : <>
      {step.about && <p><About of={step.about}/></p>}<p>{t(`folder.${mode}Meta`)}</p>{mode === 'open' && <p>{t('folder.openCheck')}</p>}<p>{t('folder.kept')}</p>{mode === 'copy' && <p>{t('folder.elsewhere')}</p>}
      {left && <Say tone="warn" icon={<TriangleAlert/>} title={t(`folder.${left}`)} meta={t(`folder.${left}Meta`)}/>}
      <div className="k-row end"><Pill tone="plain" onClick={onClose}>{word('common.cancel')}</Pill><Pill tone="fill" onClick={()=>losses().length && !risk ? recount() : onRun()}>{t(`folder.${mode}Do`)}</Pill></div></>}
  </dialog>
}

export function Folder({live}:{live:Live}) {
  const door = live.api.location
  const [where,setWhere] = useState<ArchiveLocation|null>(null), [path,setPath] = useState(''), [found,setFound] = useState<LocationCandidate|null>(null)
  const [busy,setBusy] = useState<'choose'|'inspect'|'settle'|null>(null), [fault,setFault] = useState<{error:Fail,again?:()=>void,moved?:true}|null>(null), [step,setStep] = useState<Step|null>(null)
  // 입력이나 화면이 바뀌면 앞 검사의 늦은 답을 버린다
  const turn = useRef(0), here = useRef(true), next = () => { setFound(null); setFault(null); setBusy(null); return ++turn.current }
  async function read(after?:()=>void) {
    const mine = next(), r = await door.current()
    if (mine !== turn.current) return
    // 서버가 새 식별값으로 되찾았다. 이 문서로는 더 묻지 않는다.
    if (r.ok && r.data.reload) return void renew()
    after?.()
    if (r.ok) setWhere(r.data); else setFault({error:r.error,again:()=>void read()})
  }
  useEffect(()=>{ here.current = true; void read(); return () => { here.current = false; turn.current++ } },[live])
  async function inspect(target:string|null) {
    const mine = next()
    setBusy('inspect')
    // 지금 위치를 읽지 못한 채면 무엇을 내놓을지 정할 수 없다. 함께 다시 읽는다.
    const now = where ? null : await door.current()
    if (mine !== turn.current) return
    if (now?.ok && now.data.reload) { setBusy(null); renew(); return }
    const r = now && !now.ok ? now : await door.inspect(target)
    if (mine !== turn.current) return
    setBusy(null)
    if (now?.ok) setWhere(now.data)
    if (r.ok) setFound(r.data); else setFault({error:r.error,again:()=>void inspect(target)})
  }
  async function choose() {
    const mine = next()
    setBusy('choose')
    const r = await door.choose()
    if (mine !== turn.current) return
    setBusy(null)
    if (!r.ok) setFault({error:r.error}); else if (r.data.path !== null) { setPath(r.data.path); void inspect(r.data.path) }
  }
  /** 하던 저장과 초안을 끝내고 나서 묻는다 */
  async function ask(mode:Mode,to:string,about?:Found) {
    const mine = ++turn.current
    setFault(null); setBusy('settle')
    dispatchEvent(new Event('travel:leave'))
    await settled()
    if (mine !== turn.current) return
    setBusy(null); setStep({mode,path:to,about,from:where!.archiveId})
  }
  async function run({mode,path:to,from,about}:Step) {
    setStep(s=>s && {...s,running:true})
    const r = await door.apply({path:to,mode,from})
    // 답이 왔으면 진행 창부터 닫는다. 새로 읽지 못하면 셸의 안내와 글 복사를 쓸 수 있어야 한다. 화면을 떠났으면 그 자리를 잇지 않는다.
    const reopen = () => { setStep(null); setFound(null); renew({home:!here.current}) }
    if (r.ok) return reopen()
    let {error}:{error:Fail} = r
    // 답을 잃었으면 다시 시키지 않고 지금 위치를 읽는다. 이미 바뀌었으면 이 창의 식별값이 맞지 않는다.
    if (error.code === 'NETWORK' || error.code === 'BAD_RESPONSE') {
      const now = await door.current()
      if (now.ok ? now.data.archiveId !== from : now.error.code === 'LOCATION_CHANGED') return reopen()
      if (!now.ok) error = now.error
      else error = {...error,own:()=>t('folder.unanswered')}
    }
    if (!here.current) { warn('folder',()=>t('folder.notMoved'),()=>textOf(error)); return }
    setStep(null)
    const lostAnswer = error !== r.error
    if (error.code !== 'LOCATION_BUSY' || lostAnswer) setFound(null)
    setFault({error,moved:true,again:lostAnswer ? ()=>void check(from) : error.code === 'LOCATION_BUSY' ? ()=>void ask(mode,to,about) : error.code === 'LOCATION_SOURCE_FAILED' || error.code === 'LOCATION_COMMIT_FAILED' ? undefined : ()=>void inspect(to)})
  }
  /** 답을 잃은 뒤의 '다시 시도'는 위치만 다시 읽는다 */
  async function check(from:string) {
    const now = await door.current()
    if (now.ok ? now.data.archiveId !== from : now.error.code === 'LOCATION_CHANGED') return void renew()
    if (now.ok) void read(); else setFault({error:now.error,moved:true,again:()=>void check(from)})
  }
  const status = where && (where.path === null ? 'damaged' : where.status), stuck = status !== 'ready' && status !== null
  return <section className="k-tile s-group" data-part="folder"><h3>{t('folder.title')}</h3>
    {where && <div className="s-where">{where.path !== null && <p className="s-path" translate="no">{where.path}</p>}{!stuck && <small>{t(where.isDefault ? 'folder.default' : 'folder.chosen')}</small>}</div>}
    {status === 'ready' && <div className="k-row"><Pill tone="plain" icon={<FolderOpen/>} onClick={()=>void live.api.maintenance.openArchive().then(r=>{ if (!r.ok) { const {error} = r; warn('open',()=>t('care.notOpened'),()=>textOf(error)) } })}>{t('care.openFolder')}</Pill></div>}
    {stuck && <Say tone="warn" icon={<FolderX/>} title={t(`folder.${status}`)} meta={t(`folder.${status}Meta`)}><Pill tone="fill" icon={<RefreshCw/>} disabled={busy === 'choose' || busy === 'settle'} onClick={()=>void read(()=>void load())}>{word('common.checkAgain')}</Pill></Say>}
    <p className="dim">{t('folder.guide')}</p>
    <form className="s-group" onSubmit={e=>{ e.preventDefault(); if (path.trim() && !busy) void inspect(path.trim()) }}>
      <Field label={t('folder.path')} hint={t('folder.pathHint')}><input className="k-input" value={path} disabled={busy === 'choose' || busy === 'settle'} spellCheck={false} autoComplete="off" onChange={e=>{ next(); setPath(e.target.value) }}/></Field>
      <div className="k-row"><Pill tone="fill" type="submit" disabled={!path.trim() || !!busy}>{t('folder.look')}</Pill>
        <Pill tone="plain" icon={<FolderSearch/>} disabled={!!busy} onClick={()=>void choose()}>{t('folder.pick')}</Pill>
        {where && !where.isDefault && <Pill tone="plain" disabled={!!busy} onClick={()=>void inspect(null)}>{t('folder.toDefault')}</Pill>}</div></form>
    {busy && <Busy what={t(`folder.busy.${busy}`)}/>}
    {fault && <div data-code={fault.error.code}><Say tone="warn" icon={<TriangleAlert/>} title={t(fault.moved ? 'folder.notMoved' : 'folder.notRead')} meta={textOf(fault.error)}>
      {fault.error.code === 'LOCATION_CHANGED' ? <Pill tone="fill" icon={<RefreshCw/>} onClick={()=>renew()}>{t('folder.reopen')}</Pill> : fault.again && <Pill tone="plain" icon={<RefreshCw/>} onClick={fault.again}>{word('common.retry')}</Pill>}</Say></div>}
    {found && where && <div className="s-found" data-status={found.status}><Say tone={found.status === 'archive' || found.status === 'empty' || found.status === 'absent' ? 'quiet' : 'warn'} icon={found.status === 'archive' ? <FolderCheck/> : found.status === 'empty' || found.status === 'absent' ? <FolderSync/> : <FolderX/>}
      title={t(`folder.is.${found.status}`)} meta={<><span className="s-path" translate="no">{found.path}</span>{found.status === 'archive' ? <><About of={found}/></> : t(status !== 'ready' && (found.status === 'empty' || found.status === 'absent') ? `folder.is.${found.status}Only` : `folder.is.${found.status}Meta`)}</>}>
      {found.status === 'archive' ? <Pill tone="fill" disabled={!!busy} onClick={()=>void ask('open',found.path,found)}>{t('folder.open')}</Pill>
        : (found.status === 'empty' || found.status === 'absent') && <>{status === 'ready' && <Pill tone="fill" disabled={!!busy} onClick={()=>void ask('copy',found.path)}>{t('folder.copy')}</Pill>}
          <Pill tone={status === 'ready' ? 'plain' : 'fill'} disabled={!!busy} onClick={()=>void ask('empty',found.path)}>{t('folder.empty')}</Pill></>}</Say></div>}
    {step && <Confirm step={step} onRun={()=>void run(step)} onClose={()=>setStep(null)}/>}
  </section>
}
