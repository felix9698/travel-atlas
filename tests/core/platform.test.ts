import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { execFile } from 'node:child_process'
import { runtimeInfo, runtimePaths, serverArgs } from '../../server/runtime.ts'
import { diagnostics } from '../../server/diagnostic.ts'
import { launchBrowser } from '../../server/edge.ts'
import { reserveLock } from '../../server/lock.ts'
import { Keys, settings } from '../../server/settings.ts'
import { openFolder } from '../../server/local.ts'
import { Locations, chooseFolder } from '../../server/location.ts'
import { finderMetadata, macPath, pathKey } from '../../server/paths.ts'
import { archiveIdentity, digest, Fault } from '../../server/io.ts'
import { assertIsolated, isolated } from './isolation.ts'
import { launch, temporary, uuid, version } from './http.ts'

const mac=runtimeInfo('test','packaged','darwin')
const macPaths=runtimePaths('/tmp/test/한 글.app/Contents/Resources/dist',mac,{HOME:'/tmp/test/home'})
function box(root:string,name='패키지',packaged=true) {
  const {paths}=isolated(root,join(root,name),packaged)
  return new Locations(paths.program,paths.stateRoot,undefined,packaged?paths.defaultPath:undefined)
}
async function acquire(t:TestContext,x:Locations,choice?:string) {
  await x.load()
  await x.acquire(choice)
  t.after(()=>x.close())
  return x
}
const busy=(e:unknown)=>e instanceof Fault && e.detail.code==='LOCATION_BUSY'

test('runtime은 자료 없이 같은 출처에만 공개하고 창마다 새 심박만 기동을 확인한다',async t=>{
  const app=await launch(await temporary())
  t.after(app.close)
  assert.equal((await fetch(app.origin+'/api/runtime')).status,403)
  assert.deepEqual(await app.call('runtime'),runtimeInfo('test','folder'))
  await assert.rejects(fs.stat(app.archive),{code:'ENOENT'})
  await fs.writeFile(app.archive,'unavailable')
  await app.call('index','GET',undefined,503)
  assert.deepEqual(await app.call('runtime'),runtimeInfo('test','folder'))
  const headers={...app.headers,'X-Travel-Launch':uuid()}
  const check=async()=> (await (await fetch(app.origin+'/api/launch',{headers})).json()).data
  const beat=async(windowId:string)=>fetch(app.origin+'/api/lifecycle',{method:'POST',headers,
    body:JSON.stringify({windowId,action:'heartbeat'})})
  const id=uuid()
  await app.call('lifecycle','POST',{windowId:id,action:'heartbeat'})
  await beat(id)
  assert.equal(await check(),false)
  await beat(uuid())
  assert.equal(await check(),true)
  headers['X-Travel-Launch']=uuid()
  assert.equal(await check(),false)
})

test('패키지와 폴더 실행의 경계·자식 인수·제안 경로 및 네 경로 격리',async()=>{
  const root=await temporary()
  const {paths}=isolated(root,join(root,'패키지'),true)
  assert.equal(paths.defaultPath,join(root,'home','TravelAtlas','Archive'))
  const folder=isolated(root)
  assert.equal(folder.paths.defaultPath,join(root,'app','archive'))
  for(const key of ['defaultPath','profile','browser','chrome','log']){
    assert.throws(()=>assertIsolated(root,{...paths,[key]:join(root,'..','outside')}))
  }
  assert.equal(macPaths.program,'/tmp/test/한 글.app')
  assert.equal(macPaths.stateRoot,'/tmp/test/home/Library/Application Support/TravelAtlas')
  assert.equal(macPaths.log,'/tmp/test/home/Library/Logs/TravelAtlas/launcher.log')
  assert.throws(()=>runtimePaths('/tmp/Contents/Resources/dist',mac,{HOME:'/tmp/test/home'}))
  assert.deepEqual(serverArgs('a b','packaged'),['a b','--packaged'])
  assert.deepEqual(serverArgs('a b','folder'),['a b'])
})

test('Mac 브라우저 순서·전용 프로필·새 심박과 기본 창 재시도',async()=>{
  const url='http://127.0.0.1:45381/?launch='+uuid()
  const calls:string[][]=[],reported:string[]=[]
  let count=0
  const opened=await launchBrowser('macos',macPaths,url,async()=>++count===3,b=>reported.push(b),
    exe=>exe.includes('home/Applications')||exe.includes('Microsoft Edge'),async(exe,args)=>{
      calls.push([exe,...args]);return true
    },async destination=>{calls.push([destination]);return true})
  assert.equal(opened,'opened')
  assert.deepEqual(reported,['chrome','edge','default'])
  assert.equal(calls[0][0],'/tmp/test/home/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
  assert.equal(calls[0][1],'--user-data-dir='+macPaths.chrome)
  assert.equal(calls[0].at(-1),'--app='+url)
  assert.equal(calls[1][1],'--user-data-dir='+macPaths.browser)
  assert.equal(calls[2][0],url+'&browser=default')
  assert.equal(await launchBrowser('macos',macPaths,url,async()=>false,()=>{},()=>false,
    async()=>assert.fail(),async()=>true),'missing')
})

test('Mac 선택 창 취소와 실패 구분, POSIX 전체 경로와 NFC 비교, open 인수',async()=>{
  const path="/tmp/한 글 & ' $ 해".normalize('NFD')
  assert.equal(pathKey(path,'darwin'),path.normalize('NFC'))
  assert.notEqual(pathKey('/A','darwin'),pathKey('/a','darwin'))
  for(const invalid of ['/','~/Dropbox','//server','x/y','/a/../b','/a/./b','/x\nx','/a.app/y','/x\u0000'])
    assert.equal(macPath(invalid),undefined)
  assert.equal(macPath(path+'/'),path)
  const cmd=(text:string,error?:Error)=>((file:string,args:string[],_:unknown,done:(e:Error|undefined,text:string)=>void)=>{
    assert.equal(file,'/usr/bin/osascript')
    assert.match(args[1],/on error number -128\nreturn ""/)
    assert.ok(!args[1].includes(path))
    done(error,text)
  }) as unknown as typeof execFile
  assert.deepEqual(await chooseFolder('darwin',cmd('\n')),{path:null})
  assert.deepEqual(await chooseFolder('darwin',cmd(path+'/\n')),{path})
  await assert.rejects(chooseFolder('darwin',cmd('',new Error('denied'))),
    (e:unknown)=>e instanceof Fault && e.detail.code==='PICKER_FAILED')
  await openFolder(path,true,((file:string,args:string[],_:unknown,done:()=>void)=>{
    assert.equal(file,'/usr/bin/open')
    assert.deepEqual(args,[path])
    done()
  }) as unknown as typeof execFile)
})

test('세션 키는 기억 요청도 메모리만 사용하며 기존 암호문을 읽거나 지우지 않는다',async()=>{
  const root=await temporary(),keys=new Keys(root,mac.keyStorage)
  const initial=await settings(keys,false,undefined,'ja-JP')
  assert.equal(initial.data.locale,'ja-JP')
  assert.equal(initial.hash,digest(await fs.readFile(join(root,'settings.json'))))
  assert.deepEqual(await settings(keys,true,undefined,'en-US'),initial)
  assert.equal(initial.data.rememberKeys,false)
  const changed=await settings(keys,false,{base:version(initial),data:{...initial.data,rememberKeys:true}})
  assert.equal((await settings(keys,false,undefined,'en-US')).data.locale,'ja-JP')
  assert.equal(changed.data.rememberKeys,false)
  const secret=uuid()
  assert.deepEqual(await keys.update('serpapi',{key:secret,remember:true}),{registered:true,storage:'memory',validation:'unchecked'})
  assert.equal(await keys.value('serpapi'),secret)
  assert.deepEqual(await fs.readdir(root),['settings.json'])
  assert.equal((await fs.readFile(join(root,'settings.json'),'utf8')).includes(secret),false)
  await fs.mkdir(join(root,'keys'))
  await fs.writeFile(join(root,'keys','serpapi.dpapi'),'untouched')
  const restarted=new Keys(root,'session')
  assert.equal(await restarted.value('serpapi'),undefined)
  assert.equal((await keys.update('serpapi')).storage,'none')
  assert.equal(await fs.readFile(join(root,'keys','serpapi.dpapi'),'utf8'),'untouched')
})

test('프로필 고정·잠금·첫 생성·전환·패키지 이동·폴더판 공존과 없는 위치의 runtime',async t=>{
  const root=await temporary(),a=await acquire(t,box(root)),id=basename(a.binding.profile)
  assert.match(id,/^[a-f0-9]{64}$/)
  assert.equal((await a.current()).status,'missing')
  for(const path of [a.file,a.defaultPath]) await assert.rejects(fs.stat(path),{code:'ENOENT'})
  const b=box(root,'다른 패키지'),folder=box(root,'폴더 실행',false)
  await assert.rejects(b.acquire(),busy)
  await assert.rejects(folder.acquire(),busy)
  assert.equal((await a.inspect(join(a.program,'안쪽'))).status,'rejected')
  await a.initializeDefault()
  assert.equal(JSON.parse(await fs.readFile(a.file,'utf8')).path,a.defaultPath)
  const dest=join(root,'복사')
  await a.apply({path:dest,mode:'copy',from:a.binding.archiveId})
  await assert.rejects(reserveLock('profile-'+archiveIdentity(a.stateRoot),false,()=>{throw Error('locked')}),/locked/)
  await folder.load()
  await assert.rejects(folder.acquire(),busy)
  a.close()
  await acquire(t,b)
  assert.equal(b.binding.archive,dest)
  assert.equal(b.binding.profile,a.binding.profile)
  b.close()
  await fs.rename(dest,dest+'-누락')
  await acquire(t,folder)
  assert.equal((await folder.current()).status,'unavailable')
  assert.equal(folder.binding.profile,a.binding.profile)
  await assert.rejects(fs.stat(dest),{code:'ENOENT'})
  await fs.rename(dest+'-누락',dest)
  assert.equal((await folder.current()).status,'ready')
})

test('모호한 프로필과 손상된 표식은 덮지 않고, 명시한 기존 후보만 고정한다',async t=>{
  const root=await temporary(),a=box(root),ids=[digest('one'),digest('two')]
  for(const id of ids) {
    await fs.mkdir(join(a.stateRoot,id,'keys'),{recursive:true})
    await fs.writeFile(join(a.stateRoot,id,'keys','serpapi.dpapi'),'opaque')
  }
  await acquire(t,a)
  assert.equal(a.profileError?.detail.detail?.messageId,'location.profileRequired')
  const file=join(a.stateRoot,'profile.json')
  await assert.rejects(fs.stat(file),{code:'ENOENT'})
  a.close()
  const picked=await acquire(t,box(root),ids[1])
  assert.equal(basename(picked.binding.profile),ids[1])
  picked.close()
  await fs.writeFile(file,'{')
  const damaged=await acquire(t,box(root))
  assert.ok(damaged.profileError)
  assert.equal(await fs.readFile(file,'utf8'),'{')
})

test('이전 폴더판 프로필 ID와 위치 파일 우선, 캐시와 이행 프로필을 구별한다',async t=>{
  const root=await temporary(),old=await acquire(t,box(root,'폴더 실행',false))
  assert.equal(basename(old.binding.profile),archiveIdentity(old.defaultPath))
  await old.apply({path:join(root,'기존 자료'),mode:'empty',from:old.binding.archiveId})
  old.close()
  await fs.unlink(join(old.stateRoot,'profile.json'))
  const current=await acquire(t,box(root))
  assert.equal(current.binding.profile,old.binding.profile)
  assert.equal(current.binding.archive,old.binding.archive)
  current.close()
  await fs.writeFile(join(old.stateRoot,'profile.json'),JSON.stringify({version:1,profileId:digest('conflict')}))
  const conflict=await acquire(t,box(root))
  assert.ok(conflict.profileError)
})

test('Finder 메타데이터만 든 대상과 일반 ._ 파일을 구별하고 사본에 사용자 파일을 보존한다',async t=>{
  const root=await temporary(),a=await acquire(t,box(root)),dest=join(root,'target')
  await a.initializeDefault()
  const meta=Buffer.alloc(40)
  meta.writeUInt32BE(0x00051607);meta.writeUInt32BE(0x00020000,4);meta.writeUInt16BE(1,24)
  meta.writeUInt32BE(9,26);meta.writeUInt32BE(38,30);meta.writeUInt32BE(2,34)
  await fs.mkdir(dest)
  await fs.writeFile(join(dest,'.DS_Store'),'do not overwrite')
  await fs.writeFile(join(dest,'._test'),meta)
  assert.equal(await finderMetadata(join(dest,'._test'),'._test'),true)
  assert.equal((await a.inspect(dest)).status,'empty')
  await fs.writeFile(join(dest,'._user'),'notes')
  assert.equal((await a.inspect(dest)).status,'foreign')
  await fs.rename(join(dest,'._user'),join(a.defaultPath,'._user'))
  await fs.writeFile(join(a.defaultPath,'trips','._test'),meta)
  const fork=Buffer.from(meta)
  fork.writeUInt32BE(2,26)
  await fs.writeFile(join(a.defaultPath,'._fork'),fork)
  await fs.writeFile(join(a.defaultPath,'trips','.DS_Store'),'finder')
  await a.apply({path:dest,mode:'copy',from:a.binding.archiveId})
  assert.equal(await fs.readFile(join(dest,'._user'),'utf8'),'notes')
  assert.deepEqual(await fs.readFile(join(dest,'._fork')),fork)
  assert.equal(await fs.readFile(join(dest,'.DS_Store'),'utf8'),'do not overwrite')
  assert.deepEqual(await fs.readFile(join(dest,'._test')),meta)
  await a.apply({path:a.defaultPath,mode:'open',from:a.binding.archiveId})
  assert.equal((await a.inspect(dest)).status,'archive')
})

test('로그는 허용된 필드만 256KiB에 한 번 회전하고 경로·키·임의 오류를 남기지 않는다',async()=>{
  const root=await temporary(),{paths}=isolated(root)
  const secret=uuid(),write=diagnostics(paths.log,runtimeInfo(uuid(),'folder'))
  write('runtime',{error:Object.assign(new Error(root),{code:secret}),port:45383})
  const line=await fs.readFile(paths.log,'utf8')
  assert.ok(!line.includes(secret)&&!line.includes(root))
  assert.equal(JSON.parse(line).error,'FAILED')
  await fs.writeFile(paths.log,Buffer.alloc(256*1024))
  write('bind',{error:{code:'EACCES',message:secret}})
  assert.equal((await fs.stat(paths.log+'.1')).size,256*1024)
  assert.equal(JSON.parse(await fs.readFile(paths.log,'utf8')).error,'EACCES')
})
