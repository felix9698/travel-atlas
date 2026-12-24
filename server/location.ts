import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import fs from 'node:fs/promises'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { execFile } from 'node:child_process'
import { basename, dirname, join, parse as parsePath, relative, resolve, sep } from 'node:path'
import { z } from 'zod'
import type { ArchiveLocation, LocationApplied, LocationCandidate, LocationSwitch } from '../shared/api.ts'
import { Archive } from './archive.ts'
import { archiveIdentity, atomic, dir, Fault, fsCode, incompleteArchive, info, read, storage,
  unavailable, writeNew, type Roots } from './io.ts'

export const candidatePath=z.string().max(32767).nullable()
export const switchInput=z.strictObject({path:candidatePath,mode:z.enum(['open','copy','empty']),from:z.hash('sha256')})
const record=z.strictObject({version:z.literal(1),path:z.string(),profileId:z.hash('sha256'),completionToken:z.uuid().optional()})
type Binding=Roots & {archiveId:string,profile:string}
const kinds=['trips','wishes','goals']

export function busy():never {
  throw new Fault(409,'LOCATION_BUSY','자료를 사용 중입니다. 저장을 마치고 대상 폴더를 연 다른 앱을 닫은 뒤 다시 시도해 주세요.','location.busy')
}
export function changed():never {
  throw new Fault(409,'LOCATION_CHANGED','자료 폴더가 바뀌었습니다. 작성 중인 내용을 복사한 뒤 창을 다시 열어 주세요.','location.changed')
}
function reject():never {
  throw new Fault(422,'LOCATION_INVALID','대상 폴더의 위치와 내용을 다시 확인해 주세요.','location.invalid')
}
function copyFailed():never {
  throw new Fault(500,'LOCATION_COPY_FAILED','복사 또는 검증을 마치지 못했습니다. 이전 폴더를 유지합니다. 대상에 일부 파일이 남아 있을 수 있습니다.','location.copyFailed')
}
function sourceFailed():never {
  throw new Fault(409,'LOCATION_SOURCE_FAILED','원본을 읽을 수 없거나 복사 중 원본이 바뀌었습니다. 원본과 동기화 상태를 확인하고 다른 빈 폴더에 다시 복사해 주세요.','location.sourceFailed')
}
function commitFailed():never {
  throw new Fault(503,'LOCATION_COMMIT_FAILED','복사는 끝났지만 이 PC에 새 위치를 저장하지 못했습니다. 이전 폴더를 계속 사용합니다. 대상에 남은 사본은 열 수 없습니다. 저장 공간과 권한을 확인하고 다른 빈 폴더에 다시 복사해 주세요.','location.commitFailed')
}

export function chooseFolder():Promise<{path:string|null}> {
  const exe=join(process.env.SystemRoot!,'System32','WindowsPowerShell','v1.0','powershell.exe')
  // Only the bundled script is executed. No user text is interpolated into it.
  const script=[
    "$ErrorActionPreference='Stop'",
    '[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)',
    'Add-Type -AssemblyName System.Windows.Forms',
    '$d=New-Object System.Windows.Forms.FolderBrowserDialog',
    '$owner=New-Object System.Windows.Forms.Form',
    'try { $owner.ShowInTaskbar=$false; $owner.StartPosition="CenterScreen"; $owner.Opacity=0; $null=$owner.Handle; $owner.TopMost=$true',
    '$d.ShowNewFolderButton=$true',
    'if ($d.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Write($d.SelectedPath) } } finally { $d.Dispose(); $owner.Dispose() }'
  ].join(';')
  return new Promise((accept,fail)=>{
    execFile(exe,['-NoProfile','-NonInteractive','-STA','-Command',script],{windowsHide:true,encoding:'utf8'},(error,text)=>{
      if(error) fail(new Fault(500,'PICKER_FAILED','폴더 선택 창을 열지 못했습니다. 전체 경로를 직접 입력해 주세요.','location.pickerFailed'))
      else accept({path:text||null})
    })
  })
}

const same=(a:string,b:string)=>a.toLowerCase()===b.toLowerCase()
const inside=(base:string,path:string)=>same(base,path)||path.toLowerCase().startsWith(base.toLowerCase().replace(/\\$/,'')+sep)
function fullPath(input:string) {
  const path=input.replaceAll('/','\\')
  // Exclude drive-relative paths, device namespaces, ADS and Win32-normalized aliases.
  if(!/^(?:[a-z]:\\|\\\\[^\\]+\\[^\\]+(?:\\|$))/i.test(path) || /^\\\\[?.]\\/i.test(path)) reject()
  const parts=path.replace(/^[a-z]:\\/i,'').split('\\').filter(Boolean)
  if(parts.some(p=>/[<>:"|?*\x00-\x1f]|[. ]$/.test(p)||/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(p))) reject()
  const result=resolve(path)
  if(!result.startsWith('\\\\') && same(parsePath(result).root,result)) reject()
  return result
}

// Verify the existing chain before making any directory. Reject junctions even
// when the final leaf is missing. Resolve subst/short-name aliases for the lock.
async function canonical(path:string,protectedPaths:string[]=[]) {
  // Local drive and \\localhost\X$ can retain different spellings even after
  // realpath. Compare existing directory IDs as well when the host supplies them.
  const protectedDirs=await Promise.all(protectedPaths.map(p=>fs.stat(p,{bigint:true}).catch(()=>undefined)))
  const pc=process.env.LOCALAPPDATA
  const dev=pc&&join(pc,'TravelAtlas','dev')
  // Do not search the machine's real PC state when walking a test sandbox.
  let parent=dev&&inside(dev,path)?dev:pc&&inside(pc,path)?pc:parsePath(path).root
  for(const item of ['',...relative(parent,path).split(sep).filter(Boolean)]) {
    const next=join(parent,item)
    const stat=await fs.lstat(next,{bigint:true}).catch(e=>{if(fsCode(e)!=='ENOENT') throw e})
    if(!stat) break
    if(stat.isSymbolicLink()) reject()
    if(stat.ino && protectedDirs.some(d=>d && d.dev===stat.dev && d.ino===stat.ino)) reject()
    if(!stat.isDirectory()) {
      if(same(next,path)) return {path,parent,file:true}
      unavailable()
    }
    if(!same(next,path)) {
      if(await info(join(next,incompleteArchive))) reject()
      if((await info(join(next,'trips')))?.isDirectory() &&
         (await info(join(next,'wishes')))?.isDirectory() &&
         (await info(join(next,'goals')))?.isDirectory()) reject()
    }
    parent=next
  }
  const real=await fs.realpath(parent)
  return {path:resolve(real,relative(parent,path)),parent:real,file:false}
}

async function reserve(id:string,dev:boolean) {
  const lock=createServer(socket=>socket.end())
  lock.listen('\\\\.\\pipe\\TravelAtlas-'+(dev?'dev-':'')+id)
  try { await once(lock,'listening') }
  catch (e) { if(fsCode(e)==='EADDRINUSE') busy(); throw e }
  lock.unref()
  return ()=>{lock.close()}
}

// Opening elsewhere follows the same structural test as storage(). Extra
// files may be Dropbox metadata, interrupted writes or user-owned content.
async function layout(root:string) {
  const entries=await fs.readdir(root,{withFileTypes:true})
  if(!entries.length) return 'empty'
  if(entries.some(e=>same(e.name,incompleteArchive)) ||
     kinds.some(k=>!entries.some(e=>same(e.name,k) && e.isDirectory() && !e.isSymbolicLink()))) return 'foreign'
  return 'archive'
}

// Include empty directories, all snapshots, deleted documents, drafts and media.
// No target entry can replace an existing entry. Keep partial work visibly
// incomplete rather than deleting a tree that may now contain someone else's files.
async function fingerprint(root:string,copyTo?:string,staged?:ReadonlyMap<string,number>) {
  const hash=createHash('sha256')
  const mtimes=new Map<string,number>()
  async function visit(folder:string) {
    await dir(folder)
    for(const name of (await fs.readdir(folder)).sort()) {
      if(staged && folder===root && name===incompleteArchive) continue
      const file=join(folder,name), rel=relative(root,file)
      const stat=await fs.lstat(file)
      if(stat.isSymbolicLink() || !stat.isDirectory()&&!stat.isFile()) {
        if(staged) copyFailed()
        sourceFailed()
      }
      const dest=copyTo && join(copyTo,rel)
      if(stat.isDirectory()) {
        hash.update(JSON.stringify([rel,'dir']))
        if(dest) await fs.mkdir(dest).catch(copyFailed)
        await visit(file)
      } else {
        // Only the destination may round timestamps (up to a two-second tick).
        // Both reads of the source still hash its own exact millisecond value.
        const actual=stat.mtime.getTime()
        const expected=staged?.get(rel)
        if(staged && (expected===undefined || !Number.isFinite(actual) || Math.abs(actual-expected)>2000)) copyFailed()
        if(dest) mtimes.set(rel,actual)
        hash.update(JSON.stringify([rel,stat.size,expected??actual]))
        const output=dest ? await fs.open(dest,'wx').catch(copyFailed) : undefined
        const content=createHash('sha256')
        try {
          for await (const bytes of createReadStream(file)) {
            content.update(bytes)
            if(output) await output.writeFile(bytes).catch(copyFailed)
          }
          if(output) await output.sync().catch(copyFailed)
        } finally { await output?.close().catch(copyFailed) }
        // Use exactly the Date values exposed as deletedAt and modifiedAt.
        if(dest) await fs.utimes(dest,stat.atime,stat.mtime).catch(copyFailed)
        hash.update(content.digest())
      }
    }
  }
  try { await visit(root) }
  catch(e) {
    if(staged || e instanceof Fault && e.detail.code==='LOCATION_COPY_FAILED') copyFailed()
    sourceFailed()
  }
  return {hash:hash.digest('hex'),mtimes}
}

async function populate(target:string,token:string,source?:string) {
  await fs.mkdir(target,{recursive:true})
  if(!same((await canonical(target)).path,target) || (await fs.readdir(target)).length) reject()
  const marker=join(target,incompleteArchive)
  await writeNew(marker,token)
  if(source) {
    const before=await fingerprint(source,target)
    if(before.hash!==(await fingerprint(target,undefined,before.mtimes)).hash) copyFailed()
    if(before.hash!==(await fingerprint(source)).hash) sourceFailed()
  } else {
    for(const k of kinds) await fs.mkdir(join(target,k))
    if((await fs.readdir(target)).length!==kinds.length+1) reject()
  }
}

export class Locations {
  readonly defaultPath:string
  readonly stateRoot:string
  readonly program:string
  readonly file:string
  readonly sandbox?:string
  binding:Binding
  private raw?:Buffer
  private release?:()=>void

  // Only the production entry point chooses the actual PC state directory.
  // Vite supplies its own per-mode state root and a strictly bounded default.
  constructor(program:string,stateRoot:string,devDefault?:string) {
    this.program=program
    this.defaultPath=devDefault??join(program,'archive')
    this.stateRoot=stateRoot
    const id=archiveIdentity(this.defaultPath)
    this.sandbox=devDefault && join(stateRoot,'locations')
    this.file=join(stateRoot,devDefault?'location-'+id+'.json':'location.json')
    this.binding=this.bind(this.defaultPath,id,false)
  }

  private bind(path:string,profileId:string,configured:boolean,disabled=false):Binding {
    const archiveId=archiveIdentity(disabled?this.file:path)
    return {archive:path,archiveId,profile:join(this.stateRoot,profileId),local:join(this.stateRoot,archiveId),configured,disabled}
  }

  private allowed(path:string,selecting:boolean) {
    if(selecting && !this.binding.disabled &&
      (inside(this.binding.archive,path)||inside(path,this.binding.archive))) reject()
    if(same(this.defaultPath,path)) return
    if(this.sandbox) {
      if(!inside(this.sandbox,path)||same(this.sandbox,path)) reject()
    } else if(inside(this.program,path)||inside(this.stateRoot,path)||
        inside(path,this.program)||inside(path,this.stateRoot)) reject()
  }

  private async pointer():Promise<{raw?:Buffer,binding:Binding}> {
    const id=archiveIdentity(this.defaultPath)
    let raw:Buffer|undefined
    try {
      raw=await read(this.file)
      if(!raw) return {binding:this.bind(this.defaultPath,id,false)}
      const saved=record.parse(JSON.parse(raw.toString('utf8')))
      const path=fullPath(saved.path)
      this.allowed(path,false)
      // Don't probe a sleeping NAS before serving the recovery UI.
      return {raw,binding:{...this.bind(path,saved.profileId,true),completionToken:saved.completionToken}}
    } catch {
      // Never open the default archive as a fallback for an unreadable pointer.
      return {raw,binding:this.bind(this.defaultPath,id,true,true)}
    }
  }
  async load() {
    const {raw,binding}=await this.pointer()
    this.raw=raw
    this.binding=binding
    return this.binding
  }

  private async checkedLock(binding:Binding,raw?:Buffer) {
    const unlock=await reserve(binding.archiveId,!!this.sandbox)
    try {
      const after=await this.pointer()
      if(after.binding.archiveId!==binding.archiveId || after.raw?.toString('hex')!==raw?.toString('hex')) changed()
      return unlock
    } catch(e) {unlock();throw e}
  }
  async acquire() {
    this.release=await this.checkedLock(this.binding,this.raw)
  }
  close() { this.release?.(); this.release=undefined }

  async current():Promise<ArchiveLocation> {
    let recovered=false
    if(this.binding.disabled) {
      // A locked file may now be readable. Missing bytes after a failed read
      // are never permission to fall back to a different archive.
      const {raw,binding}=await this.pointer()
      if(raw && !binding.disabled) {
        const unlock=await this.checkedLock(binding,raw)
        this.close()
        this.release=unlock
        this.raw=raw
        this.binding=binding
        recovered=true
      }
    }
    const b=this.binding
    let status:ArchiveLocation['status']='ready'
    try { await storage(b)() } catch(e) {
      status=e instanceof Fault && e.detail.code==='ARCHIVE_MISSING'?'missing':'unavailable'
    }
    return {status,path:b.disabled?null:b.archive,defaultPath:this.defaultPath,...(recovered?{reload:true as const}:{}),
      archiveId:b.archiveId,isDefault:!b.disabled&&same(b.archive,this.defaultPath)}
  }

  async inspect(input:string|null):Promise<LocationCandidate> {
    let path=input??this.defaultPath
    try {
      path=fullPath(path)
      this.allowed(path,true)
      const protect=this.sandbox||same(path,this.defaultPath)?[]:[this.program,this.stateRoot]
      if(!this.binding.disabled) protect.push(this.binding.archive)
      let target=await canonical(path,protect)
      if(target.file) return {path,status:'foreign'}
      this.allowed(target.path,true)
      if(!same(path,target.path)) {
        // A mapped drive may start below an archive root hidden by the alias.
        const resolved=await canonical(target.path,protect)
        if(resolved.file || !same(resolved.path,target.path)) reject()
        target=resolved
      }
      path=target.path
      // A read-only inspection never creates probes. The actual exclusive
      // writes remain authoritative, especially for Windows share ACLs.
      await fs.access(target.parent,fs.constants.W_OK)
      if(!same(target.parent,path)) return {path,status:'absent'}
      const status=await layout(path)
      if(status!=='archive') return {path,status}
      const {trips,wishes,goals,issues}=await new Archive(path).index()
      let latestUpdatedAt:string|null=null
      for(const docs of [trips,wishes,goals]) for(const {updatedAt} of docs)
        if(!latestUpdatedAt || Date.parse(updatedAt)>Date.parse(latestUpdatedAt)) latestUpdatedAt=updatedAt
      return {path,status,latestUpdatedAt,counts:{trips:trips.length,wishes:wishes.length,goals:goals.length,issues:issues.length}}
    } catch(e) {
      return {path,status:e instanceof Fault && e.detail.code==='LOCATION_INVALID'?'rejected':'unwritable'}
    }
  }

  async apply(input:LocationSwitch):Promise<LocationApplied> {
    const before=this.binding
    if(input.from!==before.archiveId) changed()
    const candidate=await this.inspect(input.path)
    const {path,status}=candidate
    if(input.mode==='open'?status!=='archive':status!=='empty'&&status!=='absent') reject()
    const next=this.bind(path,basename(before.profile),true)
    const unlock=await reserve(next.archiveId,!!this.sandbox)
    try {
      if(input.mode!=='open') {
        if(input.mode==='copy') await storage(before)().catch(sourceFailed)
        next.completionToken=randomUUID()
        try { await populate(path,next.completionToken,input.mode==='copy'?before.archive:undefined) }
        catch(e) { if(e instanceof Fault || input.mode==='empty') throw e; copyFailed() }
      }
      const value=Buffer.from(JSON.stringify({version:1,path,profileId:basename(next.profile),completionToken:next.completionToken}))
      try {
        await storage(next)(next.completionToken?'stage':'archive')
        const unlockPointer=await reserve('pointer-'+archiveIdentity(this.file),!!this.sandbox)
        try {
          await atomic(this.file,value,async()=>{
            if((await read(this.file))?.toString('hex')!==this.raw?.toString('hex')) changed()
          })
        } finally { unlockPointer() }
      } catch(e) {
        if(input.mode==='copy' && !(e instanceof Fault && e.detail.code==='LOCATION_CHANGED')) commitFailed()
        throw e
      }
      this.raw=value
      this.close()
      this.release=unlock
      this.binding=next
    } catch(e) { unlock(); throw e }
    // The PC pointer has committed. Never report a rollback after this point.
    // A locked marker is retried on the next open, including after a restart.
    if(next.completionToken) await storage(next)().catch(()=>{})
    return {path,archiveId:next.archiveId,reload:true}
  }
}
