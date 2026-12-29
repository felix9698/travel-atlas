import { spawn, execFile } from 'node:child_process'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { z } from 'zod'
import {
  draftSchema, hashSchema, idSchema, localeSchema, saveSchema, settingsSchema, versionSchema
} from '../shared/model.ts'
import type { Kind, MessageRef, RecoveryIssue, Result, Runtime } from '../shared/api.ts'
import { Archive, schemas } from './archive.ts'
import { Fault, invalid, missing, storage, type Roots } from './io.ts'
import { getMedia, receiveMedia } from './media.ts'
import { Keys, settings } from './settings.ts'
import { externalApi } from './external.ts'

const jsonLimit=16*1024*1024
export async function body(req:IncomingMessage,limit=jsonLimit) {
  const chunks:Buffer[] = []
  let n = 0
  for await (const chunk of req.iterator({destroyOnReturn:false})) {
    n += chunk.length
    if (n>limit) throw new Fault(413,'TOO_LARGE','본문이 너무 큽니다.','request.tooLarge')
    chunks.push(chunk)
  }
  try { return JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(Buffer.concat(chunks))) as unknown }
  catch { throw new Fault(400,'BAD_REQUEST','JSON을 확인해 주세요.','request.invalidJson') }
}
export function parse<T extends z.ZodType>(schema:T,value:unknown):z.output<T> {
  const parsed = schema.safeParse(value)
  if (!parsed.success) {
    const fields = Object.fromEntries(parsed.error.issues.slice(0,30).map(i=>[i.path.join('.'),'입력값을 확인해 주세요.']))
    const fieldDetails=Object.fromEntries(Object.keys(fields).map(k=>[k,{messageId:'request.invalidInput'} as const]))
    throw new Fault(422,'VALIDATION_FAILED','입력값을 확인해 주세요.','request.invalidInput',{fields,fieldDetails})
  }
  return parsed.data
}
const conflictInput = z.strictObject({
  chosenCopyId:idSchema, copies:z.array(z.strictObject({copyId:idSchema,version:versionSchema})).min(1)
})
const keyInput = z.strictObject({key:z.string().trim().min(1).max(8192),remember:z.boolean().default(true)})
const kindSchema = z.enum(['trips','wishes','goals'])
export function openFolder(path:string,mac=process.platform!=='win32',run=execFile) {
  if(mac) return new Promise<void>((done,reject)=>{
    run('/usr/bin/open',[path],{encoding:'utf8'},error=>error?reject(error):done())
  })
  return new Promise<void>((done,reject)=>{
    const child = spawn(join(process.env.SystemRoot!,'explorer.exe'),[path],{windowsHide:true,stdio:'ignore'})
    child.on('error',reject)
    child.on('spawn',()=>{child.unref();done()})
  })
}
export function localApi(roots:Roots,keys:Keys,platform:Runtime['platform']) {
  const open = storage(roots)
  const store = new Archive(roots.archive)
  const external = externalApi(roots.local,keys,platform)
  return async function request(req:IncomingMessage,res:ServerResponse,path:string) {
    const method = req.method
    const parts = path.slice(5).split('/')
    const [area,a,b,c] = parts
    const n = parts.length
    const query = new URLSearchParams(req.url?.split('?')[1])
    function only(...methods:string[]) {
      if (!methods.includes(method!)) throw new Fault(405,'METHOD_NOT_ALLOWED','지원하지 않는 요청입니다.','request.method')
    }
    function result<T>(payload:{data:T,issues?:RecoveryIssue[],warning?:string,warningDetail?:MessageRef},status=200) {
      const response:Result<T> = {ok:true,status:'ok',...payload}
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'})
      res.end(JSON.stringify(response))
    }
    const ok=<T>(data:T,status=200)=>result({data},status)
    if (area==='maintenance' && n===2 && a==='init-archive') {
      only('POST')
      if (req.headers['transfer-encoding'] || Number(req.headers['content-length'] ?? 0)) invalid()
      await open('init')
      return ok({created:true},201)
    }
    const remote=['flights','geo','weather','fx','holidays','wiki','alerts'].includes(area)
    await open(remote || area==='settings' || area==='keys'?'local':'archive')
    if (remote) {
      only('POST')
      const query=area==='flights' && a==='quota' && !Number(req.headers['content-length']) && !req.headers['transfer-encoding']
        ? {} : await body(req,65536)
      const value=await external.run(parts.join('/'),query)
      res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'})
      res.end(JSON.stringify(value))
      return
    }
    if (area === 'index' && n === 1) {
      only('GET')
      return ok(await store.index())
    }
    if (n === 2 && kindSchema.safeParse(area).success) {
      const kind = area as Kind, id = parse(idSchema,a)
      only('GET','PUT','DELETE')
      if (method === 'GET') return ok(await store.get(kind,id))
      const input = await body(req)
      if (method === 'DELETE') return ok(await store.remove(kind,id,parse(z.strictObject({base:versionSchema}),input).base))
      const save = parse(saveSchema(schemas[kind]),input)
      if (save.data.id !== id) invalid()
      return ok(await store.save(kind,id,save),save.base ? 200 : 201)
    }
    if (area === 'history' && (n === 3 || n === 4)) {
      only('GET')
      const kind = parse(kindSchema,a), id = parse(idSchema,b)
      if(n===4) return ok(await store.snapshot(kind,id,c))
      return result(await store.history(kind,id))
    }
    if (area === 'conflicts' && (n === 3 || (n === 4 && c === 'resolve'))) {
      const kind = parse(kindSchema,a), id = parse(idSchema,b)
      if (n === 3) {
        only('GET')
        return ok(await store.conflicts(kind,id))
      }
      only('POST')
      return result(await store.resolve(kind,id,parse(conflictInput,await body(req))))
    }
    if (area === 'trash') {
      if (n === 3 && b === 'restore') {
        only('POST')
        return result(await store.restore(parse(idSchema,a),parse(z.strictObject({base:versionSchema.nullable()}),await body(req)).base))
      }
      only('GET')
      if (n === 1) return result(await store.trashList())
      if (n === 2) return ok((await store.trashGet(parse(idSchema,a))).doc)
    }
    if (area === 'drafts') {
      if (n === 1) { only('GET'); return result(await store.drafts()) }
      if (n !== 3) missing()
      const windowId = parse(idSchema,a), tripId = parse(idSchema,b)
      only('GET','PUT','DELETE')
      if (method === 'GET') return ok(await store.draft(windowId,tripId) ?? missing())
      if (method === 'DELETE') {
        const {sequence} = parse(z.strictObject({sequence:z.int().nonnegative()}),await body(req))
        return ok(await store.updateDraft(windowId,tripId,sequence))
      }
      const draft = parse(draftSchema,await body(req,2*jsonLimit))
      return ok(await store.updateDraft(windowId,tripId,draft.sequence,draft))
    }
    if (area === 'media') {
      if (n === 1) {
        only('POST')
        const photo = await receiveMedia(roots,req)
        return ok(photo,'reused' in photo && photo.reused ? 200 : 201)
      }
      if (n !== 3) missing()
      const hash = parse(hashSchema,a), variant = parse(z.enum(['original','view','thumb']),b)
      only('GET','PUT')
      if (method === 'PUT') {
        if (variant === 'original' || query.get('version') !== '1') invalid()
        return ok(await receiveMedia(roots,req,{hash,variant}))
      }
      const {mime,bytes} = await getMedia(roots,hash,variant)
      res.writeHead(200,{'Content-Type':mime,'Content-Length':bytes.length})
      return res.end(bytes)
    }
    if (area === 'settings' && n === 1) {
      only('GET','PUT')
      if (method === 'PUT') return ok(await settings(keys,false,parse(saveSchema(settingsSchema),await body(req))))
      const locales = query.getAll('locale')
      const locale = locales.length === 1 ? localeSchema.safeParse(locales[0]).data : undefined
      return ok(await settings(keys,query.get('reduceMotion') === '1',undefined,locale))
    }
    if (area === 'keys') {
      if (n === 1) { only('GET'); return ok(await keys.list()) }
      if (n !== 2) missing()
      only('PUT','DELETE')
      const provider = parse(z.enum(['serpapi','travelAlarm']),a)
      const state=await keys.update(provider,method === 'PUT' ? parse(keyInput,await body(req,65536)) : undefined)
      external.invalidate(provider)
      return ok(state)
    }
    if (area === 'maintenance' && n === 2) {
      only('POST')
      if (a === 'check') {
        const {scope} = parse(z.strictObject({scope:z.enum(['index','originals'])}),await body(req))
        return ok(await store.check(scope==='originals'))
      }
      if (a === 'open-archive') {
        if (req.headers['transfer-encoding'] || Number(req.headers['content-length'] ?? 0)) invalid()
        await openFolder(roots.archive,platform==='macos')
        return ok({opened:true})
      }
    }
    missing()
  }
}
