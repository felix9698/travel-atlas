import type { IncomingMessage, ServerResponse } from 'node:http'
import { z } from 'zod'
import type { ErrorCode, Ping, Result, Runtime, WindowState } from '../shared/api.ts'
import { runtimeInfo } from './runtime.ts'
import { asFault, invalid, missing, type Roots, type StaticId } from './io.ts'
import { localApi, body, parse } from './local.ts'
import { Keys } from './settings.ts'
import { busy, candidatePath, changed, chooseFolder, switchInput, type Locations } from './location.ts'
export { archiveIdentity } from './io.ts'

type Options = Roots & { port: number, archiveId: string, buildId: string, shutdown(): void,
  isCurrent?:()=>boolean, idleShutdown?:boolean, locations?:Locations, runtime?:Runtime,
  onHeartbeat?:()=>void, onStorage?:(error?:unknown)=>void }
const lifecycleSchema = z.strictObject({ action: z.enum(['heartbeat','close','shutdown']), windowId:z.uuid() })

function send(res: ServerResponse, status: number, payload: Ping | Result<unknown>) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(payload))
}
function error(res: ServerResponse, status: number, code: ErrorCode, message: string, messageId: StaticId) {
  send(res, status, { ok: false, status:'error', error: {code,message,detail:{messageId}} })
}

export function createHandler({port, archiveId, buildId, shutdown, isCurrent, idleShutdown,locations,
  runtime=runtimeInfo(buildId,locations?.sandbox?'dev':'folder'),onHeartbeat,onStorage,...roots}: Options) {
  const host = '127.0.0.1:' + port
  const windows = new Map<string,number>()
  const launched = new Map<string,number>()
  let keys = new Keys(roots.profile??roots.local,runtime.keyStorage)
  let local = localApi(roots,keys,runtime.platform)
  let switching = false
  let writes = 0
  let timer:NodeJS.Timeout|undefined, stopping=false
  function stop() {
    stopping=true
    if (!writes) {
      clearTimeout(timer)
      shutdown()
    }
  }
  function touch() {
    stopping=false
    if (!idleShutdown) return
    clearTimeout(timer)
    const due=Date.now()+120000
    timer=setTimeout(()=>{
      // A suspended computer can deliver this callback ahead of the first resumed heartbeat.
      if (Math.abs(Date.now()-due)>5000) touch()
      else stop()
    },120000)
    timer.unref()
  }
  touch()
  async function location(req:IncomingMessage,res:ServerResponse,path:string) {
    if(!locations) return missing()
    const ok=(data:unknown)=>send(res,200,{ok:true,status:'ok',data})
    const attach=()=>{
      const binding=locations.binding
      archiveId=binding.archiveId
      if(keys.local!==binding.profile) keys=new Keys(binding.profile,runtime.keyStorage)
      local=localApi(binding,keys,runtime.platform)
    }
    if(path==='/api/location' && req.method==='GET') {
      const current=await locations.current()
      if(current.reload) attach()
      return ok(current)
    }
    if(req.method!=='POST') return error(res,405,'METHOD_NOT_ALLOWED','지원하지 않는 요청입니다.','request.method')
    if(path==='/api/location/choose') {
      if(req.headers['transfer-encoding']||Number(req.headers['content-length'])) invalid()
      return ok(await chooseFolder(runtime.platform==='windows'?'win32':'darwin'))
    }
    if(path==='/api/maintenance/init-archive'){
      if(req.headers['transfer-encoding']||Number(req.headers['content-length'])) invalid()
      await locations.initializeDefault()
      attach()
      return send(res,201,{ok:true,status:'ok',data:{created:true}})
    }
    if(path==='/api/location/inspect') {
      const {path:input}=parse(z.strictObject({path:candidatePath}),await body(req,256*1024))
      return ok(await locations.inspect(input))
    }
    if(path!=='/api/location/apply') return missing()
    const input=parse(switchInput,await body(req,256*1024))
    const applied=await locations.apply(input)
    attach()
    ok(applied)
  }
  async function lifecycle(req:IncomingMessage,res:ServerResponse,buildMismatch:boolean) {
    const parsed=lifecycleSchema.safeParse(await body(req,4096))
    if (!parsed.success) return error(res,422,'VALIDATION_FAILED','창 ID 또는 동작을 확인해 주세요.','request.windowAction')
    const {action,windowId}=parsed.data
    const now=Date.now()
    for (const [id,time] of windows) if (now-time>=120000) windows.delete(id)
    if (action==='heartbeat') {
      if(!buildMismatch && !windows.has(windowId)){
        onHeartbeat?.()
        const launch=req.headers['x-travel-launch']
        if(typeof launch==='string' && z.uuid().safeParse(launch).success){
          for(const [id,stamp] of launched) if(now-stamp>=30000 || launched.size>=64) launched.delete(id)
          launched.set(launch,now)
        }
      }
      windows.set(windowId,now)
      touch()
    } else windows.delete(windowId)
    const data:WindowState={activeWindows:windows.size,busy:writes>0}
    if (buildMismatch) data.buildMismatch=true
    if (action==='shutdown' && !windows.size) res.once('finish',stop)
    send(res,200,{ok:true,status:'ok',data})
  }
  return (req: IncomingMessage, res: ServerResponse, serveAsset: () => void) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Security-Policy', "frame-ancestors 'none'")
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    if (req.headers.host !== host) return error(res,403,'HOST_DENIED','올바른 로컬 주소로 열어 주세요.','request.localAddress')
    const path = (req.url ?? '').split('?')[0]
    if (path !== '/api' && !path.startsWith('/api/')) return serveAsset()
    res.setHeader('Cache-Control','no-store')
    if (path === '/api/ping' && req.method === 'GET')
      return send(res,200,{appId:'TravelAtlas', archiveId, buildId, ready:isCurrent?.()??true})
    if (req.headers['sec-fetch-site'] !== 'same-origin')
      return error(res,403,'ORIGIN_DENIED','앱 내부에서만 요청할 수 있습니다.','request.internalOnly')
    if (path === '/api/runtime' && req.method === 'GET')
      return send(res,200,{ok:true,status:'ok',data:runtime})
    if(path==='/api/launch' && req.method==='GET')
      return send(res,200,{ok:true,status:'ok',data:launched.has(String(req.headers['x-travel-launch']))})
    let buildMismatch=false
    if (req.method !== 'GET') {
      if (!['PUT','POST','DELETE'].includes(req.method ?? ''))
        return error(res,405,'METHOD_NOT_ALLOWED','지원하지 않는 요청입니다.','request.method')
      if (req.headers.origin !== 'http://' + host) return error(res,403,'ORIGIN_DENIED','출처를 확인해 주세요.','request.origin')
      if (!req.headers['x-travel-client']) return error(res,403,'HEADER_DENIED','앱 요청 헤더가 필요합니다.','request.clientHeader')
      buildMismatch=req.headers['x-travel-client']!==buildId || isCurrent?.()===false
      if (path!=='/api/lifecycle' && buildMismatch)
        return error(res,409,'BUILD_MISMATCH','앱 버전이 변경되었습니다. 새로고침해 주세요.','request.buildMismatch')
    }
    function fail(e:unknown) {
      req.resume()
      if (res.headersSent) return
      const fault = asFault(e)
      if(fault.status>=500) onStorage?.(fault.detail)
      send(res,fault.status,{ok:false,status:'error',error:fault.detail})
    }
    if (path === '/api/lifecycle') {
      if (req.method !== 'POST') return error(res,405,'METHOD_NOT_ALLOWED','POST 요청이 필요합니다.','request.postRequired')
      void lifecycle(req,res,buildMismatch).catch(fail)
      return
    }
    const recovering=!!(locations?.binding.disabled || locations?.profileError) && path==='/api/location' && req.method==='GET'
    if(locations?.profileError && !recovering) return fail(locations.profileError)
    const init=!!locations?.packaged && path==='/api/maintenance/init-archive' && req.method==='POST'
    const write = req.method !== 'GET' || recovering
    const applying=init || recovering || path==='/api/location/apply' && write
    // Enter the critical section before the first await (even reading the
    // request body). Never queue an old window's write behind the switch.
    if(locations) {
      const id=req.headers['x-travel-archive']
      try {
        if((id!==undefined || req.method!=='GET' && locations.binding.configured) && id!==archiveId) changed()
        if(switching || applying && writes) busy()
      } catch(e) { return fail(e) }
      if(applying) switching=true
    }
    if (write) writes++
    const run=init||path==='/api/location'||path.startsWith('/api/location/') ? location : local
    void run(req,res,path).then(()=>{if(path==='/api/index') onStorage?.()}).catch(fail).finally(()=>{
      if(applying) switching=false
      if (write) writes--
      if (!writes && stopping) stop()
    })
  }
}
