import { test } from 'node:test'
import assert from 'node:assert/strict'
import cp from 'node:child_process'
import { EventEmitter,once } from 'node:events'
import { createServer } from 'node:net'
import { writeFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { archiveIdentity,createHandler } from '../../server/api.ts'
import { digest } from '../../server/io.ts'
import { launch,uuid } from './http.ts'
import { join } from 'node:path'
import { copyFile, mkdir } from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { temporary } from './http.ts'
import { openEdge } from '../../server/edge.ts'
import { isolated } from './isolation.ts'

test('앱 모드 거부 시 같은 URL을 일반 Edge 창으로 다시 연다',async t=>{
  const calls:string[][]=[]
  const stub=t.mock.method(cp,'spawn',(_exe:string,args:string[])=>{
    calls.push(args)
    const child=Object.assign(new EventEmitter(),{unref(){},exitCode:null})
    if (calls.length===1) queueMicrotask(()=>child.emit('error',new Error('blocked')))
    else queueMicrotask(()=>child.emit('spawn'))
    return child
  })
  syncBuiltinESMExports()
  try {
    const url='http://127.0.0.1:43170/'
    assert.equal(await openEdge('msedge.exe',await temporary(),url),true)
    assert.equal(calls.length,2)
    assert.equal(calls[0].at(-1),'--app='+url)
    assert.deepEqual(calls[1].slice(-2),['--new-window',url])
  } finally {stub.mock.restore();syncBuiltinESMExports()}
})

test('Edge 앱 창과 일반 창 모두 숨김 없이 실행하고 자동 로그인 억제 인수를 전달한다',async t=>{
  const calls:{args:string[],options:cp.SpawnOptions}[]=[]
  const stub=t.mock.method(cp,'spawn',(_exe:string,args:string[],options:cp.SpawnOptions)=>{
    calls.push({args,options})
    const child=new EventEmitter()
    // Exercise both launch paths without opening a browser.
    queueMicrotask(()=>child.emit('error',new Error('blocked')))
    return child
  })
  syncBuiltinESMExports()
  try {
    assert.equal(await openEdge('msedge.exe',await temporary(),'http://127.0.0.1:45440/'),false)
    assert.equal(calls.length,2)
    for(const {args,options} of calls) {
      assert.equal(Object.hasOwn(options,'windowsHide'),false)
      assert.ok(args.includes('--disable-features=msImplicitSignin'))
      assert.ok(args.includes('--window-size=1366,768'))
    }
  } finally {stub.mock.restore();syncBuiltinESMExports()}
})

test('구 빌드도 창 신호와 종료는 허용하고 쓰기는 차단한다',async t=>{
  const api=await launch(await temporary())
  t.after(api.close)
  const headers={...api.headers,'X-Travel-Client':'old'}
  const windowId=uuid()
  const send=(action:string,h:Record<string,string>=headers)=>fetch(api.origin+'/api/lifecycle',{
    method:'POST',headers:h,body:JSON.stringify({action,windowId})
  })
  assert.equal((await send('heartbeat',{...headers,Origin:'null'})).status,403)
  assert.equal((await send('heartbeat',{...headers,'X-Travel-Client':''})).status,403)
  assert.equal((await send('heartbeat',{...headers,'Sec-Fetch-Site':'same-site'})).status,403)
  const beat=await send('heartbeat')
  assert.equal(beat.status,200)
  assert.deepEqual((await beat.json()).data,{activeWindows:1,busy:false,buildMismatch:true})
  assert.equal((await fetch(api.origin+'/api/maintenance/check',{method:'POST',headers,body:'{}'})).status,409)
  assert.equal((await (await send('close')).json()).data.activeWindows,0)
  assert.equal((await send('shutdown')).status,200)
})

test('절전 복귀 후 첫 타이머에서 새 120초 유예 후 종료',async t=>{
  const root=await temporary()
  t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()})
  let stopped=false
  createHandler({archive:join(root,'archive'),local:join(root,'local'),archiveId:'test',buildId:'test',port:0,
    idleShutdown:true,shutdown:()=>{stopped=true}})
  t.mock.timers.tick(60*60*1000)
  assert.equal(stopped,false)
  t.mock.timers.tick(119999)
  assert.equal(stopped,false)
  t.mock.timers.tick(1)
  assert.equal(stopped,true)
})

test('비 HTTP 포트는 건너뛰고 임시 배포 서버가 manifest 정적 파일만 제공한다',async t=>{
  const root=await temporary(),dist=join(root,'dist'),buildId=uuid()
  // Keep every probe, including the deliberately occupied port, off production.
  const ports=[45380,45381,45382,45383,45384]
  const {env}=isolated(root,root)
  const {build}=await import('vite')
  await build({configFile:false,publicDir:false,logLevel:'error',cacheDir:join(root,'vite'),
    define:{__TRAVEL_BUILD_ID__:JSON.stringify(buildId),__TRAVEL_TEST_PORTS__:JSON.stringify(ports)},ssr:{noExternal:true},
    build:{ssr:'server/index.ts',target:'node24',outDir:dist,emptyOutDir:false,
      rolldownOptions:{output:{entryFileNames:'server.mjs'}}}})
  const html='<meta name="travel-build" content="'+buildId+'">'
  await mkdir(join(dist,'web'))
  await writeFile(join(dist,'web','index.html'),html)
  await writeFile(join(dist,'web','private.txt'),'not public')
  await writeFile(join(dist,'manifest.json'),JSON.stringify({buildId,entry:'index.html',files:{'index.html':digest(html)}}))
  const dummy=createServer(socket=>socket.once('data',()=>socket.end('220 example.test ESMTP\r\n')))
  dummy.listen(ports[0],'127.0.0.1')
  try {await once(dummy,'listening')} catch(e) {
    if((e as NodeJS.ErrnoException).code==='EADDRINUSE')return t.skip('test port already occupied')
    throw e
  }
  t.after(()=>{dummy.close()})
  const child=cp.spawn(process.execPath,['dist/server.mjs'],{cwd:root,windowsHide:true,env})
  const exited=once(child,'exit')
  t.after(async()=>{if(child.exitCode===null)child.kill();await exited})
  let origin=''
  for(let n=0;n<45 && child.exitCode===null && !origin;n++) {
    await sleep(100)
    for (const port of ports.slice(1)){
      const url='http://127.0.0.1:'+port
      const ping=await fetch(url+'/api/ping',{redirect:'error',signal:AbortSignal.timeout(500)}).then(r=>r.json()).catch(()=>null)
      if(ping?.archiveId===archiveIdentity(join(root,'archive')) && ping.buildId===buildId) {origin=url;break}
    }
  }
  assert.ok(origin,'temporary server failed to skip non-HTTP port')
  assert.equal(await (await fetch(origin)).text(),html)
  for (const path of ['private.txt','server.mjs','archive/','_private/','keys/secret.dpapi'])
    assert.equal((await fetch(origin+'/'+path)).status,404)
  await writeFile(join(dist,'manifest.json'),'{}')
  assert.equal((await fetch(origin)).status,409)
  const headers={Origin:origin,'Sec-Fetch-Site':'same-origin','X-Travel-Client':buildId}
  assert.equal((await fetch(origin+'/api/maintenance/check',{method:'POST',headers,body:'{}'})).status,409)
  const shutdown=await fetch(origin+'/api/lifecycle',{method:'POST',headers,body:JSON.stringify({windowId:uuid(),action:'shutdown'})})
  assert.equal(shutdown.status,200)
  assert.equal((await shutdown.json()).data.buildMismatch,true)
})

test('CMD는 배포 파일이 없으면 안내 후 서버를 시작하지 않는다',async()=>{
  const cwd=await temporary()
  const script=join(cwd,'Travel Atlas.cmd')
  await copyFile('Travel Atlas.cmd',script)
  const run=cp.spawnSync(process.env.ComSpec!,['/d','/s','/c','""'+script+'""'],{
    cwd,windowsHide:true,windowsVerbatimArguments:true,input:'x\r\n',encoding:'utf8',timeout:6000,
    env:isolated(cwd,cwd).env
  })
  assert.equal(run.status,1,run.stderr)
  assert.match(run.stdout,/배포 파일/)
})
