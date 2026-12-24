// 자료: 폴더 열기, 검사, 충돌 해결, 이력과 휴지통 복원. 복원 전에 본문과 사진을 보여 준다.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Check, GitCompareArrows, HardDriveDownload, History, RotateCcw, ScanSearch, Trash2, TriangleAlert } from 'lucide-react'
import type { ArchiveIssue, CheckReport, Conflict, Documents, Hash, ID, Kind, MessageRef, RecoveryIssue, Snapshot, Stored, TrashItem, Trip } from '../../../shared/index.ts'
import type { Live } from '../../app/source.ts'
import { getState, load, sourceOf, useApp, useLive } from '../../app/state.ts'
import { serverText, useLocale } from '../../i18n/index.ts'
import { Pill } from '../../ui/index.ts'
import { saveDoc, say, textOf, versionOf, warn, type Fail } from '../plan/data.ts'
import { Busy, Failure, Fold, mix, Nothing, Say, stamp } from '../plan/kit.tsx'
import { describe, diffLines, hiddenDiff, type Line } from '../plan/logic.ts'
import { Folder } from './Folder.tsx'
import { t } from './i18n/index.ts'

const kindName = (kind:Kind) => t(`care.${kind}`)
type AnyDoc = Documents[Kind]
type CollectionApi = {history(id:ID):Promise<{ok:true,data:Snapshot[],issues?:RecoveryIssue[]}|{ok:false,error:Fail}>,snapshot(id:ID,s:string):Promise<{ok:true,data:Stored<AnyDoc>}|{ok:false,error:Fail}>
  conflicts(id:ID):Promise<{ok:true,data:Conflict<AnyDoc>[]}|{ok:false,error:Fail}>,resolve(id:ID,v:{chosenCopyId:ID,copies:{copyId:ID,version:{rev:number,hash:Hash}}[]}):Promise<{ok:true,data:Stored<AnyDoc>,warning?:string,warningDetail?:MessageRef}|{ok:false,error:Fail}>}
const door = (live:Live,kind:Kind) => live.api[kind] as unknown as CollectionApi

function Shot({hash,name}:{hash:Hash,name:string}) {
  const source = useApp(sourceOf), [got,setGot] = useState<{url?:string,failed?:Fail}>({})
  useEffect(()=>{
    let on = true, release = () => {}
    void source.photo(hash,'thumb').then(r=>{
      if (!r.ok) { if (on) setGot({failed:r.error}); return }
      if (on) { release = r.data.release; setGot({url:r.data.url}) } else r.data.release()
    })
    return () => { on = false; release() }
  },[source,hash])
  return <figure title={got.failed ? textOf(got.failed) : name} data-failed={!!got.failed || undefined}>{got.url ? <img src={got.url} alt={name}/> : got.failed ? <span>{t('care.photoFailed')}</span> : null}</figure>
}
const Lines = ({lines}:{lines:Line[]}) => <dl className="k-lines">{lines.map((l,i)=><div key={i}><dt>{l.label}</dt><dd>{l.value}</dd></div>)}</dl>
/** 복원하기 전에 확인하는 본문과 사진 */
function Preview({kind,data}:{kind:Kind,data:AnyDoc}) {
  const photos = kind === 'trips' ? [...new Map((data as Trip).entries.flatMap(e=>e.photos).map(p=>[p.hash,p])).values()] : []
  return <div className="s-preview"><Lines lines={describe(kind,data)}/>
    {photos.length > 0 && <div className="s-shots">{photos.slice(0,12).map(p=><Shot key={p.hash} hash={p.hash} name={p.originalName}/>)}{photos.length > 12 && <small>{mix(h=>t('care.morePhotos',{at:h[0]}),photos.length-12)}</small>}</div>}</div>
}

function Conflicts({live,issues}:{live:Live,issues:ArchiveIssue[]}) {
  return <>{issues.map(i=><ConflictCard key={i.kind+i.id} live={live} issue={i}/>)}</>
}
/** 두 판에서 다른 줄만 나란히 보여 주고, 고른 쪽을 남긴다. 양쪽 모두 이력에 보존된다. */
function ConflictCard({live,issue}:{live:Live,issue:ArchiveIssue}) {
  const {kind,id} = issue, locale = useLocale()
  const [rows,setRows] = useState<Conflict<AnyDoc>[]|null>(null), [error,setError] = useState<Fail|null>(null), [undone,setUndone] = useState<Fail|null>(null), [pick,setPick] = useState<ID>(), [busy,setBusy] = useState(false)
  const read = useCallback(()=>{ setError(null); setPick(undefined); void door(live,kind).conflicts(id).then(r=>r.ok ? setRows(r.data) : setError(r.error)) },[live,kind,id])
  useEffect(read,[read])
  const views = useMemo(()=>rows?.map((r,i)=>{
    const mine = describe(kind,r.data), rest = rows.filter((_,k)=>k !== i).map(x=>describe(kind,x.data))
    const seen = new Set(rest.flatMap(other=>diffLines(mine,other).onlyA))
    return {row:r,only:mine.filter(l=>seen.has(l)),hidden:rows.flatMap((x,k)=>k !== i && hiddenDiff(kind,r.data,x.data) || [])[0]}
  }),[rows,kind,locale])
  async function resolve() {
    setBusy(true); setUndone(null)
    const result = await door(live,kind).resolve(id,{chosenCopyId:pick!,copies:rows!.map(({copyId,version})=>({copyId,version}))})
    setBusy(false)
    if (!result.ok) { setUndone(result.error); read(); return }
    await load(true)
    const {warning,warningDetail} = result
    if (warning) warn('conflict',()=>t('care.resolved'),()=>serverText(warning,warningDetail))
    else say('conflict',()=>t('care.merged'),()=>t('care.mergedMeta'))
  }
  return <section className="k-tile s-conflict" data-conflict={id}><header><GitCompareArrows/><div><b>{rows?.[0]?.data.title ?? kindName(kind)}</b><small>{mix(h=>t('care.twoPcs',{kind:h[0]}),kindName(kind))}</small></div></header>
    {undone && <div role="alert"><Say tone="warn" icon={<TriangleAlert/>} title={t('care.notMerged')} meta={t('care.notMergedMeta',{why:textOf(undone)})}/></div>}
    {error && <Failure error={error} onRetry={read}/>}
    {!rows && !error && <Busy what={t('care.readingBoth')}/>}
    {views && <div className="s-versions" role="radiogroup" aria-label={t('care.which')}>{views.map(({row,only,hidden})=><button key={row.copyId} type="button" role="radio" aria-checked={pick === row.copyId} data-copy={row.copyId} onClick={()=>setPick(row.copyId)}>
      <span><b>{stamp(row.modifiedAt)}</b><small>{mix(h=>t('care.nth',{at:h[0]}),row.version.rev)}</small></span>{only.length ? <Lines lines={only}/> : <small>{hidden ? t('care.differs',{what:hidden}) : t('care.lacks')}</small>}</button>)}</div>}
    <div className="k-row end"><Pill tone="fill" icon={<Check/>} disabled={!pick} state={busy ? 'busy' : 'idle'} onClick={()=>void resolve()}>{t('care.useChosen')}</Pill></div></section>
}

const codeKey = {DAMAGED:'code.damaged',UNSUPPORTED_SCHEMA:'code.unsupported',ID_MISMATCH:'code.mismatch',FILE_LOCKED:'code.locked',COPY_CONFLICT:'code.copy',MEDIA_PENDING:'code.pending',MEDIA_CORRUPT:'code.corrupt'} as const
const codeName = (code:string) => code in codeKey ? t(codeKey[code as keyof typeof codeKey]) : code
function Issues({rows}:{rows:{code:string,id:string,message:string,kind?:Kind,detail?:MessageRef}[]}) {
  const data = useApp(s=>s.data)
  const name = (r:{id:string,kind?:Kind}) => {
    if (!data) return r.id.slice(0,8)
    const doc = [...data.trips,...data.wishes,...data.goals].find(d=>d.id === r.id), owner = data.trips.find(t=>t.entries.some(e=>e.photos.some(p=>p.hash === r.id)))
    return doc?.title ?? (owner ? t('care.photoOf',{title:owner.title,name:owner.entries.flatMap(e=>e.photos).find(p=>p.hash === r.id)!.originalName}) : r.kind ? t('care.unnamed',{kind:kindName(r.kind),id:r.id.slice(0,8)}) : r.id.slice(0,8))
  }
  return <ul className="s-issues">{rows.map((r,i)=><li key={i} data-code={r.code}><TriangleAlert/><div><b>{name(r)}</b><small>{mix(h=>t('care.issue',{what:h[0],why:h[1]}),codeName(r.code),serverText(r.message,r.detail,r.code))}</small></div></li>)}</ul>
}
function Checkup({live}:{live:Live}) {
  const [busy,setBusy] = useState<'index'|'originals'|null>(null), [report,setReport] = useState<{scope:string,data:CheckReport}|null>(null), [error,setError] = useState<Fail|null>(null)
  async function run(scope:'index'|'originals') {
    setBusy(scope); setError(null); setReport(null)
    const result = await live.api.maintenance.check({scope})
    setBusy(null)
    if (result.ok) setReport({scope,data:result.data}); else setError(result.error)
  }
  return <><p>{t('care.readOnly')}</p>
    <div className="k-row"><Pill tone="fill" icon={<ScanSearch/>} disabled={!!busy} state={busy === 'index' ? 'busy' : 'idle'} onClick={()=>void run('index')}>{t('care.checkEntries')}</Pill>
      <Pill tone="plain" disabled={!!busy} state={busy === 'originals' ? 'busy' : 'idle'} onClick={()=>void run('originals')}>{t('care.checkPhotos')}</Pill></div>
    {error && <Failure error={error}/>}
    {report && (report.data.issues.length ? <><Say tone="warn" icon={<TriangleAlert/>} title={t('care.found',{checked:report.data.checked,n:report.data.issues.length})}/><Issues rows={report.data.issues}/></>
      : <Say icon={<Check/>} title={t('care.allGood',{n:report.data.checked})} meta={report.scope === 'originals' ? t('care.photosGood') : t('care.photosSkipped')}/>)}</>
}

/** 한 줄을 누르면 내용이 펼쳐지고, 그 안에서만 복원할 수 있다. */
function Version({title,meta,open,onToggle,children}:{title:string,meta:string,open:boolean,onToggle:()=>void,children:ReactNode}) {
  return <li data-open={open}><button type="button" aria-expanded={open} onClick={onToggle}><b>{title}</b><small>{meta}</small></button>{open && <div>{children}</div>}</li>
}
/** 펼친 판 하나. 읽은 본문과 복원할 본문이 같은 줄 안에 있어 다른 줄의 늦은 답이 섞이지 않는다. */
function PastBody({live,kind,row,now,onDone}:{live:Live,kind:Kind,row:Snapshot,now:AnyDoc,onDone:()=>void}) {
  const [snap,setSnap] = useState<Stored<AnyDoc>|null>(null), [error,setError] = useState<Fail|null>(null), [busy,setBusy] = useState(false), [turn,again] = useState(0)
  useEffect(()=>{
    let on = true
    setError(null)
    void door(live,kind).snapshot(now.id,row.snapshotId).then(r=>{
      if (!on) return
      if (!r.ok) setError(r.error)
      else if (r.data.data.id !== now.id || r.data.rev !== row.rev) setError({code:'BAD_RESPONSE',message:'',own:()=>t('care.otherVersion')})
      else setSnap(r.data)
    })
    return () => { on = false }
  },[live,kind,now.id,row.snapshotId,turn])
  async function restore() {
    setBusy(true); setError(null)
    const result = await saveDoc(live,kind,snap!.data as never)
    setBusy(false)
    if (!result.ok) { setError(result.error); return }
    say('restore'+now.id,()=>t('care.restored'),()=>t('care.restoredMeta')); onDone()
  }
  return <>{error && <Failure error={error} onRetry={snap ? ()=>void restore() : ()=>again(turn+1)}/>}{snap ? <><Compare kind={kind} data={snap.data} now={now}/><Preview kind={kind} data={snap.data}/><div className="k-row end"><Pill tone="fill" icon={<RotateCcw/>} state={busy ? 'busy' : 'idle'} onClick={()=>void restore()}>{t('care.restoreThis')}</Pill></div></> : !error && <Busy what={t('care.reading')}/>}</>
}
function Past({live}:{live:Live}) {
  const data = useApp(s=>s.data)
  const docs = useMemo(()=>data ? (['trips','wishes','goals'] as Kind[]).flatMap(kind=>data[kind].map(d=>({kind,d:d as AnyDoc,key:kind+'/'+d.id}))) : [],[data])
  const [key,setKey] = useState(''), [rows,setRows] = useState<Snapshot[]|null>(null), [issues,setIssues] = useState<RecoveryIssue[]>([]), [error,setError] = useState<Fail|null>(null), [open,setOpen] = useState<string>(), [turn,again] = useState(0)
  const chosen = docs.find(x=>x.key === key), kind = chosen?.kind, id = chosen?.d.id
  useEffect(()=>{
    let on = true
    setRows(null); setIssues([]); setOpen(undefined); setError(null)
    if (kind && id) void door(live,kind).history(id).then(r=>{ if (!on) return; if (r.ok) { setRows(r.data); setIssues(r.issues ?? []) } else setError(r.error) })
    return () => { on = false }
  },[live,kind,id,turn])
  if (!docs.length) return <Nothing title={t('care.noDocs')}/>
  return <><select className="k-input" value={key} aria-label={t('care.historyOf')} onChange={e=>setKey(e.target.value)}><option value="">{t('care.historyAsk')}</option>
    {(['trips','wishes','goals'] as Kind[]).map(k=><optgroup key={k} label={kindName(k)}>{docs.filter(x=>x.kind === k).map(x=><option key={x.key} value={x.key}>{x.d.title}</option>)}</optgroup>)}</select>
    {error && <Failure error={error} onRetry={()=>again(turn+1)}/>}
    {chosen && !rows && !error && <Busy what={t('care.readingHistory')}/>}
    {rows && !rows.length && <Nothing title={t('care.neverEdited')} meta={t('care.neverEditedMeta')}/>}
    {!!rows?.length && <ul className="s-list" data-list="history">{rows.map(r=><Version key={r.snapshotId} title={stamp(r.savedAt)} meta={t('care.versionMeta',{title:r.title,n:r.rev})} open={open === r.snapshotId} onToggle={()=>setOpen(open === r.snapshotId ? undefined : r.snapshotId)}><PastBody live={live} kind={kind!} row={r} now={chosen!.d} onDone={()=>again(turn+1)}/></Version>)}</ul>}
    {issues.length > 0 && <Issues rows={issues}/>}</>
}
function Compare({kind,data,now}:{kind:Kind,data:AnyDoc,now:AnyDoc}) {
  const {onlyA,onlyB} = diffLines(describe(kind,data),describe(kind,now))
  const hidden = !onlyA.length && !onlyB.length && hiddenDiff(kind,data,now)
  if (!onlyA.length && !onlyB.length) return <p>{hidden ? t('care.onlyHidden',{what:hidden}) : t('care.sameAsNow')}</p>
  return <div className="s-diff"><div><h4>{t('care.appears')}</h4>{onlyA.length ? <Lines lines={onlyA}/> : <small>{t('care.nothing')}</small>}</div><div><h4>{t('care.disappears')}</h4>{onlyB.length ? <Lines lines={onlyB}/> : <small>{t('care.nothing')}</small>}</div></div>
}
function TrashBody({live,item,onDone}:{live:Live,item:TrashItem,onDone:()=>void}) {
  const [doc,setDoc] = useState<Stored<AnyDoc>|null>(null), [error,setError] = useState<Fail|null>(null), [busy,setBusy] = useState(false), [turn,again] = useState(0)
  // 같은 기록이 이미 있으면 한 번 더 확인한 뒤에만 바꾼다
  const [exists,setExists] = useState(false)
  useEffect(()=>{
    let on = true
    setError(null)
    void live.api.trash.get(item.trashId).then(r=>{
      if (!on) return
      if (!r.ok) setError(r.error)
      else if (r.data.data.id !== item.id) setError({code:'BAD_RESPONSE',message:'',own:()=>t('care.otherEntry')})
      else setDoc(r.data)
    })
    return () => { on = false }
  },[live,item.trashId,item.id,turn])
  async function restore(over:boolean) {
    setBusy(true); setError(null)
    const result = await live.api.trash.restore(item.trashId,over ? versionOf(item.kind,item.id) : null)
    if (!result.ok && ['EXISTS','REV_CONFLICT'].includes(result.error.code)) { await load(true); setExists(!!versionOf(item.kind,item.id)); setBusy(false); return }
    setBusy(false)
    if (!result.ok) { setError(result.error); return }
    await load(true)
    const {warning,warningDetail} = result
    if (warning) warn('trash',()=>t('care.revived'),()=>serverText(warning,warningDetail)); else say('trash',()=>t('care.revived'),item.title)
    onDone()
  }
  return <>{error && <Failure error={error} onRetry={doc ? ()=>void restore(exists) : ()=>again(turn+1)}/>}{doc ? <><Preview kind={item.kind} data={doc.data}/>{exists && <Say tone="warn" icon={<TriangleAlert/>} title={t('care.existsNow')} meta={t('care.existsMeta')}/>}
    <div className="k-row end"><Pill tone="fill" icon={<RotateCcw/>} state={busy ? 'busy' : 'idle'} onClick={()=>void restore(exists)}>{exists ? t('care.replace') : t('care.revive')}</Pill></div></> : !error && <Busy what={t('care.reading')}/>}</>
}
function Trash({live}:{live:Live}) {
  const [rows,setRows] = useState<TrashItem[]|null>(null), [issues,setIssues] = useState<RecoveryIssue[]>([]), [error,setError] = useState<Fail|null>(null), [open,setOpen] = useState<ID>()
  const read = useCallback(()=>{ setError(null); setOpen(undefined); void live.api.trash.list().then(r=>{ if (r.ok) { setRows(r.data); setIssues(r.issues ?? []) } else setError(r.error) }) },[live])
  useEffect(read,[read])
  return <>{error && <Failure error={error} onRetry={read}/>}
    {!rows && !error && <Busy what={t('care.readingTrash')}/>}
    {rows && !rows.length && <Nothing title={t('care.emptyTrash')}/>}
    {!!rows?.length && <ul className="s-list" data-list="trash">{rows.map(item=><Version key={item.trashId} title={item.title} meta={t('care.deletedAt',{kind:kindName(item.kind),time:stamp(item.deletedAt)})} open={open === item.trashId} onToggle={()=>setOpen(open === item.trashId ? undefined : item.trashId)}><TrashBody live={live} item={item} onDone={read}/></Version>)}</ul>}
    {issues.length > 0 && <Issues rows={issues}/>}</>
}

export function Care() {
  const live = useLive(), data = useApp(s=>s.data), issues = data?.issues ?? []
  const conflicts = issues.filter(i=>i.code === 'COPY_CONFLICT'), rest = issues.filter(i=>i.code !== 'COPY_CONFLICT')
  const count = data ? t('care.counts',{trips:data.trips.length,wishes:data.wishes.length,goals:data.goals.length}) : undefined
  if (!live) return <section className="k-tile s-group"><h3>{t('care.demo')}</h3><p>{count}</p><p className="dim">{t('care.demoMeta')}</p></section>
  return <>
    {conflicts.length > 0 && <Conflicts live={live} issues={conflicts}/>}
    {rest.length > 0 && <section className="k-tile s-group"><h3>{t('care.needsCheck')}</h3><p className="dim">{t('care.needsCheckMeta')}</p><Issues rows={rest}/></section>}
    <Folder live={live}/>
    {data && <><section className="k-tile s-group"><h3>{t('care.mine')}</h3>{count && <p>{count}</p>}
      <div className="k-row"><Pill tone="plain" onClick={()=>void load(true).then(()=>{ if (!getState().error) say('reload',()=>t('care.reloaded')) })}>{t('care.reload')}</Pill></div></section>
    <Fold id="check" title={t('care.check')} icon={<ScanSearch/>}><Checkup live={live}/></Fold>
    <Fold id="history" title={t('care.past')} icon={<History/>}><Past live={live}/></Fold>
    <Fold id="trash" title={t('care.trash')} icon={<Trash2/>}><Trash live={live}/></Fold></>}
    <Fold id="backup" title={t('care.backup')} icon={<HardDriveDownload/>}><ol className="s-steps"><li>{t('care.backup1')}</li><li>{t('care.backup2')}</li><li>{t('care.backup3')}</li></ol>
      <p className="dim">{t('care.backupMeta')}</p></Fold>
  </>
}
