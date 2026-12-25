import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import type { TestContext } from 'node:test'
import { createHandler, archiveIdentity } from '../../server/api.ts'
import { isolated } from './isolation.ts'
import type { Trip, Photo, Version } from '../../shared/model.ts'

export const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
export const version = ({hash,rev}:Version)=>({hash,rev})
export const uuid = () => randomUUID() as string
export function trip(photo?:Photo):Trip {
  return {id:uuid(),title:'개인 여행',phase:'finished',start:{precision:'unknown'},end:{precision:'unknown'},
    tags:[],places:[],plan:[],entries:[{id:uuid(),kind:'note',text:'메모',when:{date:{precision:'unknown'}},
      photos:photo?[photo]:[],favorite:false}]}
}
export async function temporary() {
  const path = join(process.env.LOCALAPPDATA!,'TravelAtlas/dev/app')
  await fs.mkdir(path,{recursive:true})
  const root=await fs.mkdtemp(join(path,'m1-core-'))
  isolated(root)
  return root
}

export async function launch(root:string) {
  const archive = join(root,'archive'),local=join(root,'local')
  const server = createServer()
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const addr = server.address()
  assert.ok(addr && typeof addr !== 'string')
  const port = addr.port, origin = 'http://127.0.0.1:'+port
  const handle = createHandler({archive,local,archiveId:archiveIdentity(archive),port,buildId:'test',
    shutdown:()=>{server.close()}})
  server.on('request',(req,res)=>handle(req,res,()=>res.writeHead(404).end()))
  const close = async()=>{
    if (!server.listening) return
    const end = once(server,'close')
    server.close()
    server.closeAllConnections()
    await end
  }
  const headers = {'Sec-Fetch-Site':'same-origin','X-Travel-Client':'test',Origin:origin}
  async function http(path:string,method='GET',body?:unknown,contentType='application/json') {
    return fetch(origin+'/api/'+path,{
      method,headers:{...headers,'Content-Type':contentType},
      body:Buffer.isBuffer(body) ? new Uint8Array(body) : JSON.stringify(body)
    })
  }
  async function call(path:string,method='GET',body?:unknown,status=200,contentType='application/json') {
    const response = await http(path,method,body,contentType)
    const result = await response.json()
    assert.equal(response.status,status,method+' '+path+' '+response.status+' '+result.error?.code)
    assert.equal(result.ok,status<300)
    return result.ok ? result.data : result.error
  }
  return {root,archive,local,origin,http,call,headers,close}
}
export async function fixture(t:TestContext,root?:string) {
  const api=await launch(root ?? await temporary())
  t.after(()=>api.close())
  if (!root) await api.call('maintenance/init-archive','POST',undefined,201)
  return api
}
