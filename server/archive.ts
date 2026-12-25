import fs from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import {
  documentSchema, idSchema, tripSchema, goalSchema, wishSchema, draftSchema, type Stored,
  type Draft, type Version, type Trip, type Save
} from '../shared/model.ts'
import type {
  ArchiveIndex, ArchiveIssue, CheckReport, Conflict, Documents, DraftSummary, Kind, MessageRef,
  RecoveryIssue, ResolveConflict, Snapshot, TrashItem
} from '../shared/api.ts'
import {
  Fault, asFault, atomic, checkBase, digest, dir, directory, invalid, missing, names, parseJson, read, regular,
  retry, same, serial, temporary, unavailable, version, writeNew, type StaticId
} from './io.ts'
import { checkPhoto, checkReferences } from './media.ts'
import { dataVersion } from '../shared/version.ts'
import { finderMetadata } from './paths.ts'

export const schemas = {trips:tripSchema,wishes:wishSchema,goals:goalSchema}
const documents = {trips:documentSchema(tripSchema),wishes:documentSchema(wishSchema),goals:documentSchema(goalSchema)}
const kinds = Object.keys(documents) as Kind[]
type RecordData = Documents[Kind]
type File = { path:string, copyId:string, raw:Buffer, doc:Stored<RecordData>, modifiedAt:string }
type Group = { files: File[], current?: File, issues: ArchiveIssue[] }
const now = () => new Date().toISOString()
const snapshotPattern = /^(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.\d{3}Z)-([0-9a-f-]{36})\.json$/
const idOf = (name:string) => name.endsWith('.json') && idSchema.safeParse(name.slice(0,-5)).success ? name.slice(0,-5) : undefined
function token(name:string) {
  const h = digest(name)
  return [h.slice(0,8),h.slice(8,12),'4'+h.slice(13,16),'a'+h.slice(17,20),h.slice(20,32)].join('-')
}
function readDoc(raw:Buffer,kind:Kind,id:string) {
  const value = documents[kind].safeParse(parseJson(raw))
  if (!value.success || value.data.data.id !== id) invalid('기록의 버전 또는 내용을 확인해 주세요.','archive.invalidRecord')
  return {...value.data, hash:digest(raw)}
}
function readIssue(error:unknown):{code:string,message:string,detail:MessageRef} {
  if (asFault(error).detail.code==='FILE_LOCKED')
    return {code:'FILE_LOCKED',message:'잠긴 파일입니다. 잠시 후 다시 확인해 주세요.',detail:{messageId:'archive.locked'}}
  return {code:'DAMAGED',message:'파일을 읽을 수 없습니다. 원본과 동기화 상태를 확인해 주세요.',detail:{messageId:'archive.unreadable'}}
}
function conflict(): never {
  throw new Fault(409,'COPY_CONFLICT','동기화 사본이 있습니다. 양쪽 내용을 다시 확인해 주세요.','archive.copiesChanged')
}
function validateGroup(group:Group, base:Version|null) {
  if (group.issues.length) invalid('해당 문서는 읽기 전용입니다. 자료 상태를 확인해 주세요.','archive.readOnly')
  if (group.files.length !== Number(!!group.current)) conflict()
  checkBase(group.current?.doc ?? null,base)
}
function validateCopies(group:Group,input:ResolveConflict) {
  const ids = new Map(input.copies.map(c => [c.copyId,c.version]))
  if (group.issues.length || ids.size !== input.copies.length || group.files.length !== ids.size ||
      group.files.some(f => !same(f.doc,ids.get(f.copyId) ?? null))) conflict()
  return group.files.find(f => f.copyId === input.chosenCopyId) ?? conflict()
}

export class Archive {
  root: string
  private deletedDrafts = new Map<string,number>()
  constructor(root:string) { this.root = root }

  private async scan(kind:Kind, only?:string) {
    const groups = new Map<string,Group>()
    function group(id:string) {
      if (!groups.has(id)) groups.set(id,{files:[],issues:[]})
      return groups.get(id)!
    }
    const folder=await directory(this.root,[kind]) ?? unavailable()
    for (const name of await retry(()=>fs.readdir(folder))) {
      if (name.endsWith('.tmp') || name.startsWith('.dropbox')) continue
      const expected = idOf(name)
      const path = join(this.root,kind,name)
      const issue = (id:string,code:string,message:string,messageId:StaticId) =>
        group(id).issues.push({kind,id,code,message,detail:{messageId}})
      if (only && name.toLowerCase() === only.toLowerCase()+'.json' && name !== only+'.json') {
        issue(only,'ID_MISMATCH','대소문자만 다른 파일이 이미 있습니다.','archive.caseCollision')
        continue
      }
      try {
        if(await finderMetadata(path,name)) continue
        const raw = await read(path)
        if (!raw) continue
        const value = parseJson(raw) as {schemaVersion?:unknown,data?:{id?:unknown}} | null
        const parsedId = idSchema.safeParse(value?.data?.id)
        const id = parsedId.success ? parsedId.data : expected ?? token(name)
        if (expected && expected !== id) issue(expected,'ID_MISMATCH','파일명과 내부 ID가 다릅니다.','archive.idMismatch')
        if (only && only !== id) continue
        if (value?.schemaVersion !== dataVersion) {
          issue(id,value?.schemaVersion === undefined ? 'DAMAGED' : 'UNSUPPORTED_SCHEMA','자료 형식 또는 버전을 확인해 주세요.','archive.unsupportedFormat')
          continue
        }
        const parsed = documents[kind].safeParse(value)
        if (!parsed.success) {
          issue(id,'DAMAGED','자료의 값과 참조를 확인해 주세요.','archive.invalidReferences')
          continue
        }
        const stat = await regular(path)
        if (!stat) continue
        const file:File = {path,copyId:token(name),raw,doc:{...parsed.data,hash:digest(raw)},modifiedAt:stat.mtime.toISOString()}
        const entry = group(id)
        entry.files.push(file)
        if (expected === id) entry.current = file
      } catch (e) {
        // Keep an unreadable file in place. Its own current document cannot be changed.
        if (only && expected===only && !(e instanceof Fault)) throw e
        const id=expected ?? token(name)
        group(id).issues.push({kind,id,...readIssue(e)})
      }
    }
    return groups
  }
  private async group(kind:Kind,id:string): Promise<Group> {
    return (await this.scan(kind,id)).get(id) ?? {files:[],issues:[]}
  }
  async index() {
    const out:ArchiveIndex = {trips:[],wishes:[],goals:[],issues:[]}
    for (const kind of kinds) {
      for (const [id,g] of await this.scan(kind)) {
        out.issues.push(...g.issues)
        if (g.current) (out[kind] as Stored<RecordData>[]).push(g.current.doc)
        if (g.files.length > Number(!!g.current))
          out.issues.push({kind,id,code:'COPY_CONFLICT',message:'동기화 사본을 확인해 주세요.',
            detail:{messageId:'archive.reviewCopies'},copyIds:g.files.map(f=>f.copyId)})
      }
    }
    return out
  }
  async check(originals:boolean) {
    const index = await this.index()
    const report:CheckReport = {checked:kinds.reduce((n,k)=>n+index[k].length,0),issues:index.issues}
    if (originals) {
      const seen = new Set<string>()
      for (const {data} of index.trips) for (const e of data.entries) for (const photo of e.photos) {
        if (seen.has(photo.hash)) continue
        seen.add(photo.hash)
        report.checked++
        try { await checkPhoto(this.root,photo) }
        catch (error) {
          const missing = error instanceof Fault && error.detail.code === 'MEDIA_PENDING'
          report.issues.push({id:photo.hash,code:missing?'MEDIA_PENDING':'MEDIA_CORRUPT',
            message:missing?'원본 동기화를 확인해 주세요.':'원본 크기·해시·형식을 확인해 주세요.',
            detail:{messageId:missing?'check.originalPending':'check.originalDamaged'}})
        }
      }
    }
    return report
  }
  async get(kind:Kind,id:string) {
    const g = await this.group(kind,id)
    if (g.issues.length && !g.current) invalid('현재본을 읽을 수 없습니다.','archive.currentUnreadable')
    return g.current?.doc ?? missing()
  }

  private async preserve(kind:Kind,id:string,files:File[]) {
    if (!files.length) return
    try {
      const folder = await dir(this.root,'.history',kind,id)
      // A failed replacement can leave a complete snapshot. Reuse it on retry.
      const saved=new Set<string>()
      for (const {name} of (await this.snapshots(kind,id)).slice(0,files.length)) {
        const raw=await read(join(folder,name)).catch(()=>undefined)
        if (raw) saved.add(digest(raw))
      }
      for (const file of files) {
        if (saved.has(file.doc.hash)) continue
        const name = now().replaceAll(':','-') + '-' + randomUUID() + '.json'
        const tmp=temporary(folder)
        await writeNew(tmp,file.raw)
        try {
          // rename() can overwrite. Publish the flushed file with exclusive link + unlink.
          await retry(()=>fs.link(tmp,join(folder,name)))
        } finally { await fs.unlink(tmp).catch(()=>{}) }
        saved.add(file.doc.hash)
      }
    } catch (e) {
      if (asFault(e).detail.code==='NO_SPACE') throw e
      throw new Fault(500,'HISTORY_FAILED','이력 저장에 실패해 현재본을 교체하지 않았습니다.','history.writeFailed')
    }
  }
  private async snapshots(kind:Kind,id:string) {
    const rows:{name:string,savedAt:string,mtime:number}[] = []
    for (const name of await names(this.root,'.history',kind,id)) {
      const match = snapshotPattern.exec(name)
      if (!match) continue
      // A failed stat must not hide every other row. The item reader reports it.
      const stat = await regular(join(this.root,'.history',kind,id,name)).catch(()=>undefined)
      const savedAt = match[1].replace(/T(\d\d)-(\d\d)-/,'T$1:$2:')
      if (Number.isFinite(Date.parse(savedAt))) rows.push({name,savedAt,mtime:stat?.mtimeMs??0})
    }
    return rows.sort((a,b) => b.savedAt.localeCompare(a.savedAt) || b.mtime-a.mtime)
  }
  private async prune(kind:Kind,id:string) {
    const days = new Set<string>(), hashes=new Set<string>()
    const rows = await this.snapshots(kind,id)
    for (const row of rows) {
      let hash:string
      try { hash=(await this.snapshot(kind,id,row.name)).hash }
      catch { continue } // Never count or delete unreadable versions.
      const day = new Date(Date.parse(row.savedAt) + 9*3600000).toISOString().slice(0,10)
      if (hashes.has(hash) || (hashes.size>=30 && days.has(day))) {
        const path=join(this.root,'.history',kind,id,row.name)
        const raw=await read(path)
        if (raw && digest(raw)===hash) await fs.unlink(path)
      } else {
        hashes.add(hash)
        days.add(day)
      }
    }
  }
  async snapshot(kind:Kind,id:string,snapshotId:string) {
    if (!snapshotPattern.test(snapshotId) || !await directory(this.root,['.history',kind,id])) missing()
    return readDoc(await read(join(this.root,'.history',kind,id,snapshotId)) ?? missing(),kind,id)
  }
  async history(kind:Kind,id:string) {
    const data:Snapshot[] = [], issues:RecoveryIssue[]=[]
    for (const {name,savedAt} of await this.snapshots(kind,id)) {
      try {
        const doc = await this.snapshot(kind,id,name)
        data.push({snapshotId:name,savedAt,title:doc.data.title,...version(doc)})
      } catch(e) { issues.push({kind,id,snapshotId:name,...readIssue(e)}) }
    }
    return {data,issues}
  }
  private async commit(kind:Kind,id:string,g:Group,data:RecordData, verify:()=>Promise<void>, restored?: Stored<RecordData>) {
    if (data.id !== id) invalid()
    const files = g.files
    if (kind === 'trips') await checkReferences(this.root,data as Trip,[
      ...files.map(f=>f.doc.data as Trip),...(restored?[restored.data as Trip]:[])
    ])
    await this.preserve(kind,id,files)
    const updatedAt = now()
    const createdAt = g.current?.doc.createdAt ?? restored?.createdAt ?? files[0]?.doc.createdAt ?? updatedAt
    const rev = 1 + Math.max(restored?.rev ?? 0,...files.map(f=>f.doc.rev))
    const raw = JSON.stringify({schemaVersion:dataVersion,createdAt,updatedAt,rev,data},null,2)+'\n'
    const path = join(await directory(this.root,[kind]) ?? unavailable(),id+'.json')
    await atomic(path,raw,async () => {
      await verify()
      // A Windows alias or a concurrently synchronized file must not turn creation into replacement.
      const current = await read(path)
      if (g.current ? !current || digest(current) !== g.current.doc.hash : !!current) conflict()
    })
    const bytes = await read(path)
    if (!bytes || digest(bytes) !== digest(raw)) conflict()
    const saved = readDoc(bytes,kind,id)
    await this.prune(kind,id).catch(() => {})
    return saved
  }
  save(kind:Kind,id:string,input:Save<RecordData>) {
    return serial(join(this.root,kind,id),async () => {
      const g = await this.group(kind,id)
      validateGroup(g,input.base)
      return this.commit(kind,id,g,input.data,async()=>validateGroup(await this.group(kind,id),input.base))
    })
  }
  async conflicts(kind:Kind,id:string) {
    const g = await this.group(kind,id)
    if (g.files.length === Number(!!g.current)) return []
    return g.files.map(({copyId,doc,modifiedAt}):Conflict<RecordData> => ({
      copyId,data:doc.data,modifiedAt,version:version(doc)
    }))
  }
  resolve(kind:Kind,id:string,input:ResolveConflict) {
    return serial(join(this.root,kind,id),async () => {
      const g = await this.group(kind,id)
      if (g.files.length === Number(!!g.current)) conflict()
      const chosen = validateCopies(g,input)
      const saved = await this.commit(kind,id,g,chosen.doc.data,async()=>{
        validateCopies(await this.group(kind,id),input)
      })
      let warning:string|undefined
      for (const f of g.files) if (f !== g.current) {
        try {
          await retry(async () => {
            const bytes = await read(f.path)
            if (bytes && digest(bytes) !== f.doc.hash) conflict()
            if (bytes) await fs.unlink(f.path)
          })
        } catch { warning='선택한 내용은 저장했습니다. 정리하지 못한 충돌 사본을 다시 확인해 주세요.' }
      }
      return {data:saved,warning,warningDetail:warning?{messageId:'archive.copyCleanupFailed' as const}:undefined}
    })
  }
  remove(kind:Kind,id:string,base:Version) {
    return serial(join(this.root,kind,id),async () => {
      const trashId = randomUUID()
      const dest = join(await dir(this.root,'.trash',kind,id),trashId+'.json')
      await retry(async () => {
        const g = await this.group(kind,id)
        validateGroup(g,base)
        await fs.rename(g.current!.path,dest)
      })
      const time = new Date()
      await fs.utimes(dest,time,time).catch(()=>{})
      return {trashId,id}
    })
  }
  async *trashItems() {
    for (const kind of kinds) for (const id of await names(this.root,'.trash',kind)) {
      if (!idSchema.safeParse(id).success) continue
      for (const name of await names(this.root,'.trash',kind,id)) {
        const trashId = idOf(name)
        if (trashId) yield {kind,id,trashId,path:join(this.root,'.trash',kind,id,name)}
      }
    }
  }
  async trashList() {
    const data:TrashItem[] = [],issues:RecoveryIssue[]=[]
    for await (const {kind,id,trashId,path} of this.trashItems()) {
      try {
        const stat = await regular(path)
        const raw = await read(path)
        if (!stat || !raw) continue
        const doc = readDoc(raw,kind,id)
        data.push({kind,id,trashId,deletedAt:stat.mtime.toISOString(),title:doc.data.title})
      } catch(e) {issues.push({kind,id,trashId,...readIssue(e)})}
    }
    return {data:data.sort((a,b)=>b.deletedAt.localeCompare(a.deletedAt)),issues}
  }
  async trashGet(trashId:string) {
    for await (const item of this.trashItems()) if (item.trashId === trashId) {
      const doc = readDoc(await read(item.path) ?? missing(),item.kind,item.id)
      return {...item,doc}
    }
    missing()
  }
  async restore(trashId:string,base:Version|null) {
    const {kind,id,path,doc} = await this.trashGet(trashId)
    return serial(join(this.root,kind,id),async () => {
      const verify = async () => {
        const trash = await read(path)
        if (!trash || digest(trash)!==doc.hash) conflict()
        const group = await this.group(kind,id)
        validateGroup(group,base)
        return group
      }
      const saved = await this.commit(kind,id,await verify(),doc.data,async()=>{await verify()},doc)
      try {
        await retry(async()=>{
          const trash = await read(path)
          if (trash && digest(trash)!==doc.hash) conflict()
          if (trash) await fs.unlink(path)
        })
        return {data:saved}
      } catch { return {data:saved,warning:'복원한 내용은 저장했습니다. 휴지통 사본을 정리하지 못했습니다.',
        warningDetail:{messageId:'trash.cleanupFailed' as const}} }
    })
  }

  async draft(windowId:string,tripId:string) {
    if (!await directory(this.root,['drafts',windowId])) return
    const raw = await read(join(this.root,'drafts',windowId,tripId+'.json'))
    if (!raw) return
    const parsed = draftSchema.safeParse(parseJson(raw))
    if (!parsed.success || parsed.data.windowId !== windowId || parsed.data.tripId !== tripId) invalid('손상된 초안입니다.','draft.damaged')
    return parsed.data
  }
  async drafts() {
    const data:DraftSummary[] = [],issues:RecoveryIssue[]=[]
    for (const windowId of await names(this.root,'drafts')) {
      if (!idSchema.safeParse(windowId).success) continue
      for (const name of await names(this.root,'drafts',windowId)) {
        const tripId = idOf(name)
        if (!tripId) continue
        try {
          const draft = await this.draft(windowId,tripId)
          if (draft) {
            const {data:trip,was:_was,...meta} = draft
            data.push({...meta,title:trip.title})
          }
        } catch(e) {issues.push({kind:'trips',id:tripId,windowId,...readIssue(e)})}
      }
    }
    return {data:data.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)),issues}
  }
  updateDraft(windowId:string,tripId:string,sequence:number,draft?:Draft) {
    const path = join(this.root,'drafts',windowId,tripId+'.json')
    return serial(path,async () => {
      const verify = async () => {
        const current = await this.draft(windowId,tripId)
        const last = current?.sequence ?? this.deletedDrafts.get(path) ?? -1
        if (draft ? sequence <= last : !current || sequence !== last)
          throw new Fault(409,'STALE_DRAFT','초안이 변경되었습니다. 최신 초안을 유지합니다.','draft.stale')
      }
      await verify()
      if (!draft) {
        await retry(async () => { await verify(); await fs.unlink(path) })
        this.deletedDrafts.set(path,sequence)
        return {tripId}
      }
      if (draft.windowId !== windowId || draft.tripId !== tripId) invalid()
      await dir(this.root,'drafts',windowId)
      const saved = {...draft,updatedAt:now()}
      await atomic(path,JSON.stringify(saved),verify)
      return saved
    })
  }
}
