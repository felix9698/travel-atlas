import { createServer } from 'node:http'
import { existsSync, readFileSync, realpathSync, statSync, createReadStream } from 'node:fs'
import { extname, resolve, sep } from 'node:path'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { spawn } from 'node:child_process'
import { createHandler } from './api.ts'
import { digest, fsCode, Fault } from './io.ts'
import { Locations } from './location.ts'
import { openEdge } from './edge.ts'
import type { MessageRef } from '../shared/api.ts'

declare const __TRAVEL_BUILD_ID__:string
const buildId=__TRAVEL_BUILD_ID__
const dist=realpathSync(import.meta.dirname)
const web=resolve(dist,'web')
const locations=new Locations(resolve(dist,'..'),resolve(process.env.LOCALAPPDATA!,'TravelAtlas'))
const host='127.0.0.1'
const ports=[43170,43171,43172,43173,43174]
const origin=(port:number)=>'http://'+host+':'+port
const incomplete='배포 파일 동기화를 확인한 뒤 다시 실행해 주세요.'
const occupied='여행 기록의 포트 43170~43174가 모두 사용 중입니다. 다른 프로그램을 확인해 주세요.'
const uncertain='기존 서버의 기동 상태를 확인할 수 없습니다. 잠시 후 다시 실행해 주세요.'
const mismatch='실행 중인 앱과 배포 버전이 다릅니다. 작성 중인 내용을 보존하고 기존 앱을 종료한 뒤 다시 실행해 주세요.'
class Notice extends Error {
  detail:MessageRef
  constructor(message:string,detail:MessageRef) { super(message); this.detail=detail }
}
type Manifest={buildId:string,entry:string,files:Record<string,string>}
const manifestPath=resolve(dist,'manifest.json')
let manifest:Manifest
let expectedManifest:string
function asset(name:string) {
  if (!Object.hasOwn(manifest.files,name) || name.includes('\\') || name.includes(':')) throw new Notice(incomplete,{messageId:'launcher.incomplete'})
  const path=realpathSync(resolve(web,name))
  if (!path.startsWith(web+sep) || !statSync(path).isFile()) throw new Notice(incomplete,{messageId:'launcher.incomplete'})
  return path
}
function verify() {
  try {
    expectedManifest=readFileSync(manifestPath,'utf8')
    manifest=JSON.parse(expectedManifest)
    if (manifest.buildId!==buildId || !readFileSync(asset(manifest.entry),'utf8').includes('content="'+buildId+'"')) throw new Notice(incomplete,{messageId:'launcher.incomplete'})
    for(const [name,hash] of Object.entries(manifest.files))
      if(digest(readFileSync(asset(name)))!==hash) throw new Notice(incomplete,{messageId:'launcher.incomplete'})
  } catch {throw new Notice(incomplete,{messageId:'launcher.incomplete'})}
}
function current() {
  try {
    return readFileSync(manifestPath,'utf8')===expectedManifest &&
      digest(readFileSync(asset(manifest.entry)))===manifest.files[manifest.entry] &&
      Object.keys(manifest.files).every(name=>existsSync(resolve(web,name)))
  } catch { return false }
}

async function probe(port:number) {
  try {
    const response=await fetch(origin(port)+'/api/ping',{redirect:'manual',signal:AbortSignal.timeout(450)})
    if (response.status!==200) return 'occupied'
    const text=await response.text()
    let value
    try {value=JSON.parse(text)} catch {return 'occupied'}
    if (value?.appId!=='TravelAtlas' || value.archiveId!==locations.binding.archiveId) return 'occupied'
    if (value.buildId!==buildId || !value.ready) return 'mismatch'
    return 'ours'
  } catch(e) {
    const cause=(e as Error).cause
    if (cause instanceof Error && cause.name==='HTTPParserError') return 'occupied'
    return fsCode(cause)==='ECONNREFUSED'?'free':'uncertain'
  }
}
async function discover() {
  const states=await Promise.all(ports.map(probe))
  if(states.includes('mismatch')) throw new Notice(mismatch,{messageId:'launcher.buildMismatch'})
  const port=ports[states.indexOf('ours')]
  if (port) return {port,available:[]}
  const available=ports.filter((_,i)=>states[i]==='free')
  if (states.includes('uncertain')) return {port:undefined,available:[]}
  if (!available.length) throw new Notice(occupied,{messageId:'launcher.portsBusy'})
  return {port:undefined,available}
}
const mime:Record<string,string>={
  '.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript',
  '.css':'text/css','.geojson':'application/geo+json','.json':'application/json',
  '.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.jpeg':'image/jpeg','.svg':'image/svg+xml',
  '.woff2':'font/woff2','.md':'text/plain; charset=utf-8','.txt':'text/plain; charset=utf-8'
}
async function serve() {
  // Reserve this archive across the entire port range, even during a bind race.
  try { await locations.acquire() } catch(e) {
    if(e instanceof Fault && ['LOCATION_BUSY','LOCATION_CHANGED'].includes(e.detail.code)) return
    throw e
  }
  let running=false
  try {
    const {port:existing,available}=await discover()
    if (existing) return
    for(const port of available) {
      const server=createServer()
      const handler=createHandler({port,buildId,...locations.binding,locations,isCurrent:current,idleShutdown:true,
        shutdown:()=>server.close(()=>locations.close())})
      server.on('request',(req,res)=>handler(req,res,()=>{
        if(req.method!=='GET' && req.method!=='HEAD') return res.writeHead(405).end()
        try {
          const pathname=decodeURIComponent(new URL(req.url!,origin(port)).pathname)
          const name=pathname==='/'?manifest.entry:pathname.slice(1)
          const path=asset(name)
          if (!current()) return res.writeHead(409,{'Content-Type':'text/plain; charset=utf-8'}).end(incomplete)
          res.setHeader('Cache-Control',name.endsWith('.html')?'no-store':'no-cache')
          res.setHeader('Content-Type',mime[extname(path)]??'application/octet-stream')
          if(req.method==='HEAD') return res.end()
          if(name===manifest.entry)
            return res.end(readFileSync(path,'utf8').replace('<head>','<head><meta name="travel-archive" content="'+locations.binding.archiveId+'">'))
          createReadStream(path).on('error',()=>res.destroy()).pipe(res)
        } catch {res.writeHead(404).end()}
      }))
      server.listen(port,host)
      try {await once(server,'listening');running=true;return}
      catch(e) {if (fsCode(e)!=='EADDRINUSE') throw e}
    }
    throw new Notice(uncertain,{messageId:'launcher.startUnknown'})
  } finally { if (!running) locations.close() }
}
async function readyPort() {
  const deadline=Date.now()+5000
  let started=false
  do {
    await locations.load()
    const {port,available}=await discover()
    if (port) return port
    if (available.length && !started) {
      started=true
      const child=spawn(process.execPath,[process.argv[1]],{windowsHide:true,detached:true,stdio:'ignore'})
      await once(child,'spawn')
      child.unref()
    }
    await delay(120)
  } while (Date.now()<deadline)
  throw new Notice(uncertain,{messageId:'launcher.startUnknown'})
}
async function openWindow(port:number) {
  const url=origin(port)+'/'
  const programs=[process.env['ProgramFiles(x86)'],process.env.ProgramFiles,process.env.LOCALAPPDATA]
  const exe=programs.filter(Boolean).map(base=>resolve(base!,'Microsoft/Edge/Application/msedge.exe')).find(existsSync)
  if (!exe) throw new Notice('Microsoft Edge 설치를 확인해 주세요. 앱 주소 '+url,{messageId:'launcher.edgeMissing',params:{url}})
  const profile=resolve(process.env.LOCALAPPDATA!,'TravelAtlas/Edge')
  if (await openEdge(exe,profile,url)) return
  throw new Notice('Edge 창을 열 수 없습니다. 브라우저에서 '+url+' 주소를 열어 주세요.',{messageId:'launcher.edgeFailed',params:{url}})
}
try {
  verify()
  await locations.load()
  if (process.argv.includes('--launch')) await openWindow(await readyPort())
  else await serve()
} catch(e) {
  const notice=e instanceof Notice?e:new Notice('여행 기록을 열 수 없습니다. 폴더 접근 권한과 Node.js 설치를 확인해 주세요.',{messageId:'launcher.startFailed'})
  console.error(notice.message)
  process.exitCode=1
}
