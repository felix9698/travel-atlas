import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import type { ErrorCode, MessageRef, Result } from '../shared/api.ts'
import type { Version } from '../shared/model.ts'
import { pathKey, samePath } from './paths.ts'

type Failure = Extract<Result<never>, {ok:false}>['error']
export type StaticId = Extract<MessageRef,{params?:never}>['messageId']
export class Fault extends Error {
  status: number
  detail: Failure
  constructor(status: number, code: ErrorCode, message: string, messageId: StaticId, extra: Partial<Failure> = {}) {
    super(message)
    this.status = status
    this.detail = { code, message, detail:{messageId}, ...extra }
  }
}
export function invalid(message = '입력값을 확인해 주세요.',messageId:StaticId='request.invalidInput'): never {
  throw new Fault(422,'VALIDATION_FAILED',message,messageId)
}
export function missing(): never {
  throw new Fault(404,'NOT_FOUND','요청한 자료를 찾을 수 없습니다.','request.notFound')
}
export function unavailable(): never {
  throw new Fault(503,'ARCHIVE_UNAVAILABLE','자료 폴더와 접근 권한, 동기화 상태를 확인해 주세요.','archive.checkSync')
}
export function fsCode(e: unknown) { return (e as NodeJS.ErrnoException)?.code }
export function asFault(e: unknown) {
  if (e instanceof Fault) return e
  if (fsCode(e) === 'ENOSPC') return new Fault(507,'NO_SPACE','저장 공간을 확인해 주세요.','file.noSpace')
  if (locked(e)) return new Fault(503,'FILE_LOCKED','파일 사용 중입니다. 다시 저장해 주세요.','file.inUse')
  if (fsCode(e) === 'ENOENT') return new Fault(503,'ARCHIVE_UNAVAILABLE','자료 폴더를 확인해 주세요.','archive.checkFolder')
  return new Fault(500,'WRITE_FAILED','자료를 처리하지 못했습니다. 내용을 유지하고 다시 시도해 주세요.','file.writeFailed')
}
export function digest(bytes: Uint8Array | string) {
  return createHash('sha256').update(bytes).digest('hex')
}
export function version({rev,hash}: Version) { return {rev,hash} }
export function same(a: Version | null, b: Version | null) {
  return a?.rev === b?.rev && a?.hash === b?.hash
}
export function checkBase(current: Version | null, base: Version | null) {
  if (current && !base)
    throw new Fault(409,'EXISTS','같은 ID의 자료가 이미 있습니다.','archive.idExists',{current:version(current)})
  if (!same(current,base))
    throw new Fault(409,'REV_CONFLICT','자료가 변경되었습니다. 현재본을 확인해 주세요.','archive.revisionConflict',
      current ? {current:version(current)} : {})
}

const queues = new Map<string,Promise<void>>()
export async function serial<T>(key: string, run: () => Promise<T>): Promise<T> {
  key = pathKey(key)
  const prev = queues.get(key)
  let release!: () => void
  const next = new Promise<void>(done => { release = done })
  queues.set(key, next)
  await prev
  try { return await run() }
  finally {
    release()
    if (queues.get(key) === next) queues.delete(key)
  }
}
const locked = (e: unknown) => ['EBUSY','EPERM','EACCES','ETXTBSY'].includes(fsCode(e) ?? '')
export async function retry<T>(run: () => Promise<T>): Promise<T> {
  for (const ms of [100,250,500]) {
    try { return await run() } catch (e) {
      if (!locked(e)) throw e
      await delay(ms)
    }
  }
  return run()
}

export async function info(path: string) {
  try { return await retry(() => fs.lstat(path)) }
  catch (e) { if (fsCode(e) !== 'ENOENT') throw e }
}
export async function regular(path: string) {
  const stat = await info(path)
  if (stat && (!stat.isFile() || stat.isSymbolicLink())) invalid('허용되지 않은 파일입니다.','file.invalid')
  return stat
}
// All supplied segments are validated IDs, fixed folder names or directory entries.
// Walk each level before creating its child, so a junction cannot redirect writes.
export async function directory(root: string, parts: string[], create = false) {
  let path = root
  for (const part of ['',...parts]) {
    path = join(path,part)
    let stat = await info(path)
    if (!stat && create && part) {
      try { await retry(() => fs.mkdir(path)) } catch (e) { if (fsCode(e) !== 'EEXIST') throw e }
      stat = await info(path)
    }
    if (!stat && part && !create) return undefined
    if (!stat?.isDirectory() || stat.isSymbolicLink()) unavailable()
  }
  return path
}
export async function dir(root: string,...parts: string[]) {
  return (await directory(root,parts,true))!
}
export async function names(root: string,...parts: string[]) {
  const path = await directory(root,parts)
  return path ? retry(() => fs.readdir(path)) : []
}

export const archiveIdentity = (canonicalPath: string) => digest(pathKey(canonicalPath))
export const incompleteArchive = '.travel-incomplete'
export type Roots = { archive: string, local: string, profile?:string, configured?:boolean, disabled?:boolean, completionToken?:string }
export function storage(roots: Roots) {
  const {archive,local} = roots
  const marker = join(local,'archive-initialized')
  const kinds=['trips','wishes','goals']
  async function initialize() {
    // Never populate an existing Dropbox directory, even if it looks empty.
    await fs.mkdir(dirname(archive),{recursive:true})
    try { await fs.mkdir(archive) }
    catch(e) { if(fsCode(e)==='EEXIST') unavailable(); throw e }
    const created=[archive]
    try {
      for (const kind of kinds) {
        await dir(archive)
        const folder=join(archive,kind)
        await fs.mkdir(folder)
        created.push(folder)
      }
    } catch(e) {
      // Only undo empty directories made by this request.
      for(const folder of created.reverse()) await fs.rmdir(folder).catch(()=>{})
      throw e
    }
  }
  return async (mode:'local'|'archive'|'init'|'stage'='archive') => {
    await fs.mkdir(local,{recursive:true})
    await dir(local)
    if (roots.profile && roots.profile!==local) {
      await fs.mkdir(roots.profile,{recursive:true})
      await dir(roots.profile)
    }
    if(mode==='local') return
    if(roots.disabled) unavailable()
    await serial(archive,async()=>{
      const initialized=!!await regular(marker)
      const exists=!!await info(archive)
      if (!exists) {
        if (initialized || roots.configured) unavailable()
        if (mode!=='init') throw new Fault(503,'ARCHIVE_MISSING','보관소가 없습니다. 동기화를 확인하거나 새 보관소를 만들어 주세요.','archive.missing')
        await initialize()
      }
      await dir(archive)
      if (!samePath(await fs.realpath(archive),resolve(archive))) unavailable()
      for (const kind of kinds) if (!await directory(archive,[kind])) unavailable()
      // A crash after publishing the PC pointer must be recoverable. Only that
      // pointer knows the token and may finish the transfer on a later open.
      const pending=join(archive,incompleteArchive)
      if (mode==='stage' || await info(pending)) {
        await retry(async()=>{
          if (!roots.completionToken || (await read(pending))?.toString()!==roots.completionToken) unavailable()
          if(mode!=='stage') await fs.unlink(pending)
        })
      }
      if (exists && mode==='init') throw new Fault(409,'EXISTS','이미 보관소가 있습니다. 다시 불러와 주세요.','archive.alreadyCreated')
      if (!initialized) await atomic(marker,'1')
    }).catch(e=>{
      if(e instanceof Fault || fsCode(e)==='ENOSPC') throw e
      unavailable()
    })
  }
}
export const temporary = (folder: string) => join(folder,'.' + randomUUID() + '.tmp')
export async function writeNew(path: string, data: Uint8Array | string) {
  const handle = await retry(() => fs.open(path,'wx'))
  try {
    try { await handle.writeFile(data); await handle.sync() } finally { await handle.close() }
  } catch (e) {
    await fs.unlink(path).catch(() => {})
    throw e
  }
}
export async function atomic(path: string, data: Uint8Array | string, before?: () => Promise<void>) {
  const tmp = temporary(dirname(path))
  await writeNew(tmp,data)
  try {
    await retry(async () => {
      await regular(path)
      await before?.()
      await fs.rename(tmp,path)
    })
  } finally { await fs.unlink(tmp).catch(() => {}) }
}
export async function read(path: string) {
  if (!await regular(path)) return undefined
  return retry(() => fs.readFile(path))
}
export function parseJson(raw: Uint8Array) {
  try { return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw)) as unknown }
  catch { invalid('손상된 JSON 파일입니다.','file.invalidJson') }
}
