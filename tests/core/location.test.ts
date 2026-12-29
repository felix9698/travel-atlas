import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import childProcess from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import fs from 'node:fs/promises'
import { join, relative } from 'node:path'
import { Locations } from '../../server/location.ts'
import { createHandler, archiveIdentity } from '../../server/api.ts'
import { devArchive } from '../../server/dev.ts'
import { digest, Fault, incompleteArchive } from '../../server/io.ts'
import { Keys } from '../../server/settings.ts'
import { temporary, png, trip, uuid, version } from './http.ts'
import type { LocationSwitch } from '../../shared/api.ts'

async function snapshot(folder:string) {
  const files:Record<string,string>={}
  for(const entry of await fs.readdir(folder,{recursive:true,withFileTypes:true})) {
    const path=join(entry.parentPath,entry.name)
    if(entry.isFile()) files[relative(folder,path)]=digest(await fs.readFile(path))
  }
  return files
}
async function start(t:TestContext,root:string) {
  const app=join(root,'시험 프로그램')
  await fs.mkdir(app,{recursive:true})
  const state=join(root,'로컬','TravelAtlas')
  const locations=new Locations(app,state)
  await locations.load()
  await locations.acquire()
  const server=createServer()
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const addr=server.address()
  assert.ok(addr && typeof addr!=='string')
  const port=addr.port, origin='http://127.0.0.1:'+port
  const handle=createHandler({...locations.binding,locations,port,buildId:'test',shutdown:()=>server.close()})
  server.on('request',(req,res)=>handle(req,res,()=>res.writeHead(404).end()))
  const close=async()=>{
    if(!server.listening) return
    const end=once(server,'close')
    server.close()
    server.closeAllConnections()
    await end
    locations.close()
  }
  t.after(close)
  const id=()=>locations.binding.archiveId
  async function call(path:string,method='GET',data?:unknown,status=200,tag=id()) {
    const headers:Record<string,string>={'Sec-Fetch-Site':'same-origin',Origin:origin,'X-Travel-Client':'test',
      'Content-Type':Buffer.isBuffer(data)?'image/png':'application/json'}
    if(tag) headers['X-Travel-Archive']=tag
    const r=await fetch(origin+'/api/'+path,{method,headers,
      body:Buffer.isBuffer(data)?new Uint8Array(data):JSON.stringify(data)})
    const value=await r.json()
    assert.equal(r.status,status,method+' '+path+' '+JSON.stringify(value.error))
    return path==='ping'?value:value.ok?value.data:value.error
  }
  const inspect=async(path:string|null)=>call('location/inspect','POST',{path})
  const apply=async(path:string|null,mode:LocationSwitch['mode'],status=200)=>call('location/apply','POST',{path,mode,from:id()},status)
  return {app,state,locations,id,call,close,inspect,apply}
}
async function init(path:string) {
  for(const dir of ['trips','goals','wishes']) await fs.mkdir(join(path,dir),{recursive:true})
}

test('선택 창의 취소·한글 경로·실행 실패를 구별하고 직접 입력값은 명령에 넣지 않는다',async t=>{
  const root=await temporary(),a=await start(t,root)
  const chosen=join(root,'한글과 공백')
  let calls=0
  const stub=t.mock.method(childProcess,'execFile',(file:string,args:string[],_:unknown,cb:(err:Error|null,text:string)=>void)=>{
    assert.ok(file.endsWith('powershell.exe'))
    assert.ok(args.includes('-STA'))
    assert.ok(args.at(-1)?.includes('FolderBrowserDialog'))
    assert.ok(args.at(-1)?.includes('$owner.TopMost=$true'))
    assert.ok(args.at(-1)?.includes('$owner.ShowInTaskbar=$false'))
    assert.ok(args.at(-1)?.includes('$d.ShowNewFolderButton=$true'))
    assert.ok(args.at(-1)?.includes('$d.ShowDialog($owner)'))
    assert.ok(args.at(-1)?.includes('$owner.Dispose()'))
    assert.ok(!args.join(' ').includes(chosen))
    calls++
    cb(calls===3?new Error('disabled'):null,calls===2?chosen:'')
  })
  syncBuiltinESMExports()
  try {
    assert.equal((await a.call('location/choose','POST',{path:chosen},422)).code,'VALIDATION_FAILED')
    assert.deepEqual(await a.call('location/choose','POST'),{path:null})
    assert.deepEqual(await a.call('location/choose','POST'),{path:chosen})
    const error=await a.call('location/choose','POST',undefined,500)
    assert.equal(error.detail.messageId,'location.pickerFailed')
    assert.equal((await a.inspect(chosen)).status,'absent')
    assert.equal(calls,3)
  } finally {
    stub.mock.restore()
    syncBuiltinESMExports()
  }
})

test('첫 PC에서 기존 폴더 연결, 현재 폴더·별칭·프로그램·PC별 상태·상대 경로 거절',async t=>{
  const root=await temporary()
  const {app,state,locations,call,inspect,apply}=await start(t,root)
  const dest=join(root,'동기화 자료')
  const alias=join(root,'별칭')
  await init(dest)
  await fs.symlink(app,alias,'junction')
  assert.equal((await call('location')).status,'missing')
  assert.equal((await call('index','GET',undefined,503)).code,'ARCHIVE_MISSING')
  for(const path of ['','.',null,'C:relative','\\root','../folder','\\\\?\\C:\\folder','\\\\.\\pipe\\test',
      join(root,'test:ads'),join(root,'NUL'),join(app,'private'),join(app,'archive','sub'),state,join(state,'else'),
      join(alias,'alias'),join(root,'folder.'),root]) {
    assert.equal((await inspect(path)).status,'rejected',String(path))
  }
  const unknown=join(root,'다른 자료')
  await fs.mkdir(unknown)
  await fs.writeFile(join(unknown,'file.txt'),'keep')
  assert.equal((await inspect(unknown)).status,'foreign')
  assert.equal((await inspect(join(unknown,'file.txt'))).status,'foreign')
  assert.equal((await inspect(join(unknown,'file.txt','child'))).status,'unwritable')
  assert.equal((await apply(unknown,'empty',422)).code,'LOCATION_INVALID')
  await fs.writeFile(join(dest,'trips','unrelated.json'),'{}')
  const withIssue=await inspect(dest)
  assert.equal(withIssue.status,'archive')
  assert.equal(withIssue.counts.issues,1)
  assert.equal(withIssue.latestUpdatedAt,null)
  await fs.unlink(join(dest,'trips','unrelated.json'))
  assert.equal((await apply(dest,'copy',422)).code,'LOCATION_INVALID')
  assert.equal((await apply(dest,'empty',422)).code,'LOCATION_INVALID')
  assert.equal((await inspect(dest)).status,'archive')
  assert.equal((await apply(dest,'open')).reload,true)
  assert.equal((await call('index')).trips.length,0)
  assert.equal((await inspect(join(dest,'하위'))).status,'rejected')
  await assert.rejects(fs.stat(locations.defaultPath),{code:'ENOENT'})
  assert.equal((await inspect(null)).status,'absent')
  await apply(null,'empty')
  assert.equal((await call('location')).isDefault,true)
  assert.equal(await fs.readFile(join(unknown,'file.txt'),'utf8'),'keep')
})

test('검증 복사와 빈 폴더 시작, 재기동 후 기본 위치 복귀. 예전 폴더 파일 수·해시와 PC 설정·DPAPI 유지',async t=>{
  const root=await temporary()
  const a=await start(t,root)
  const source=a.locations.defaultPath, old=a.id()
  const dest=join(root,'사본','여행 자료'), blank=join(root,'빈 자료')
  const first=await a.call('settings')
  const saved=await a.call('settings','PUT',{base:version(first),data:{...first.data,locale:'fr-FR',theme:'light',glassTransparency:51}})
  const canary=randomBytes(32).toString('hex')
  assert.equal((await a.call('keys/serpapi','PUT',{key:canary})).storage,'dpapi')
  await a.call('keys/travelAlarm','PUT',{key:'temporary',remember:false})
  await a.call('maintenance/init-archive','POST',undefined,201)
  await a.call('media','POST',png,201)
  const data=trip(), other=trip()
  const item=await a.call('trips/'+data.id,'PUT',{base:null,data},201)
  await a.call('trips/'+data.id,'PUT',{base:version(item),data:{...data,title:'바뀐 제목'}})
  const del=await a.call('trips/'+other.id,'PUT',{base:null,data:other},201)
  await a.call('trips/'+other.id,'DELETE',{base:version(del)})
  const windowId=uuid()
  await a.call('drafts/'+windowId+'/'+data.id,'PUT',{windowId,tripId:data.id,sequence:1,updatedAt:new Date().toISOString(),base:null,data})
  const wish={id:uuid(),title:'갈 곳',priority:'normal',months:[],reason:'',airports:[]}
  const goal={id:uuid(),title:'한 곳',metric:'manual',done:false}
  await a.call('wishes/'+wish.id,'PUT',{base:null,data:wish},201)
  await a.call('goals/'+goal.id,'PUT',{base:null,data:goal},201)
  const original=await snapshot(source)
  assert.equal(Object.keys(original).length,7)
  const profile=a.locations.binding.profile
  const sealed=await fs.readFile(join(profile,'keys','serpapi.dpapi'))
  assert.ok(!sealed.includes(canary))
  assert.equal((await a.inspect(dest)).status,'absent')
  const copied=await a.apply(dest,'copy')
  assert.equal(copied.archiveId,archiveIdentity(dest))
  assert.equal((await a.call('ping')).archiveId,copied.archiveId)
  assert.equal((await a.call('location/apply','POST',{mode:'empty',path:blank,from:old},409)).code,'LOCATION_CHANGED')
  assert.equal((await a.call('keys')).travelAlarm.storage,'memory')
  assert.deepEqual(await snapshot(dest),original)
  assert.deepEqual(await snapshot(source),original)
  assert.deepEqual((await a.inspect(null)).counts,{trips:1,wishes:1,goals:1,issues:0})
  assert.equal((await a.call('drafts/'+windowId+'/'+data.id,'PUT',{},409,old)).code,'LOCATION_CHANGED')
  assert.equal((await a.call('drafts/'+windowId+'/'+data.id,'PUT',{},409,'')).code,'LOCATION_CHANGED')
  assert.equal((await a.call('index','GET',undefined,409,old)).code,'LOCATION_CHANGED')
  assert.equal((await a.call('index')).trips[0].data.title,'바뀐 제목')
  await fs.mkdir(blank)
  assert.equal((await a.inspect(blank)).status,'empty')
  await a.apply(blank,'empty')
  assert.deepEqual((await a.call('index')).trips,[])
  assert.deepEqual(await snapshot(dest),original)
  await a.close()
  const b=await start(t,root)
  assert.equal((await b.call('location')).path,blank)
  assert.deepEqual(await b.call('settings'),saved)
  assert.equal((await b.call('keys')).serpapi.storage,'dpapi')
  assert.equal((await b.call('keys')).travelAlarm.storage,'none')
  assert.equal((await new Keys(b.locations.binding.profile).value('serpapi'))===canary,true)
  assert.deepEqual(await fs.readFile(join(profile,'keys','serpapi.dpapi')),sealed)
  await b.apply(null,'open')
  assert.equal((await b.call('ping')).archiveId,old)
  assert.deepEqual(await snapshot(source),original)
  assert.deepEqual(await snapshot(blank),{})
  t.diagnostic('여행·희망·목표·이력·휴지통·초안·원본 7개 SHA-256 일치')
})

test('지정 폴더가 사라진 PC로 기동 후 생성 금지, 재확인과 다른 폴더 선택',async t=>{
  const root=await temporary(),path=join(root,'공유'),detached=join(root,'분리')
  const a=await start(t,root)
  await a.apply(path,'empty')
  await a.close()
  await fs.rename(path,detached)
  const b=await start(t,root)
  assert.deepEqual(await b.call('location'),{path,status:'unavailable',archiveId:archiveIdentity(path),
    isDefault:false,defaultPath:b.locations.defaultPath})
  assert.equal((await b.call('index','GET',undefined,503)).code,'ARCHIVE_UNAVAILABLE')
  assert.equal((await b.call('maintenance/init-archive','POST',undefined,503)).code,'ARCHIVE_UNAVAILABLE')
  assert.equal((await b.apply(path,'empty',422)).code,'LOCATION_INVALID')
  await assert.rejects(fs.stat(path),{code:'ENOENT'})
  await assert.rejects(fs.stat(b.locations.defaultPath),{code:'ENOENT'})
  await fs.rename(detached,path)
  assert.equal((await b.call('location')).status,'ready')
  await fs.rename(path,detached)
  await b.apply(detached,'open')
  assert.equal((await b.call('location')).status,'ready')
})

test('복사 도중 배타 생성 실패와 진행 중 쓰기 차단, 미완성 폴더 열기 금지',async t=>{
  const root=await temporary(),dest=join(root,'복사 실패')
  const a=await start(t,root)
  await a.apply(join(root,'원본'),'empty')
  const source=a.locations.binding.archive
  const data=trip()
  await a.call('media','POST',png,201)
  await a.call('trips/'+data.id,'PUT',{data,base:null},201)
  const before=await snapshot(source)
  const pointer=await fs.readFile(a.locations.file)
  const open=fs.open.bind(fs)
  let blocked=false
  const hook=t.mock.method(fs,'open',async(path:string,flags:string)=>{
    if(path===join(dest,'trips',data.id+'.json')) {
      assert.equal((await a.call('trips/'+data.id,'DELETE',{},409)).code,'LOCATION_BUSY')
      assert.equal((await a.call('location/apply','POST',{},409)).code,'LOCATION_BUSY')
      await fs.writeFile(path,'동시 생성')
      blocked=true
    }
    return open(path,flags)
  })
  assert.equal((await a.apply(dest,'copy',500)).code,'LOCATION_COPY_FAILED')
  hook.mock.restore()
  assert.equal(blocked,true)
  assert.equal(await fs.readFile(join(dest,'trips',data.id+'.json'),'utf8'),'동시 생성')
  assert.equal((await a.inspect(dest)).status,'foreign')
  assert.equal((await a.apply(dest,'open',422)).code,'LOCATION_INVALID')
  assert.ok(await fs.readFile(join(dest,incompleteArchive),'utf8'))
  assert.equal((await a.call('location')).path,source)
  assert.deepEqual(await fs.readFile(a.locations.file),pointer)
  assert.deepEqual(await snapshot(source),before)
})

test('복사 뒤 대상의 바이트가 바뀌면 검증 실패, 위치 파일 교체 실패 시에도 원본 유지',async t=>{
  const root=await temporary(),dest=join(root,'검증 대상')
  const a=await start(t,root)
  await a.call('maintenance/init-archive','POST',undefined,201)
  const data=trip()
  await a.call('trips/'+data.id,'PUT',{data,base:null},201)
  const original=await snapshot(a.locations.defaultPath)
  const readdir=fs.readdir.bind(fs)
  let modified=false
  const hook=t.mock.method(fs,'readdir',async(path:string,...args:[])=>{
    const target=join(dest,'trips',data.id+'.json')
    if(path===dest && !modified && await fs.stat(target).catch(()=>null)) {
      const bytes=await fs.readFile(target)
      bytes[0]^=1
      await fs.writeFile(target,bytes)
      modified=true
    }
    return readdir(path,...args)
  })
  assert.equal((await a.apply(dest,'copy',500)).code,'LOCATION_COPY_FAILED')
  hook.mock.restore()
  assert.equal(modified,true)
  assert.deepEqual(await snapshot(a.locations.defaultPath),original)
  assert.equal((await a.inspect(dest)).status,'foreign')
  const rename=fs.rename.bind(fs)
  const fail=t.mock.method(fs,'rename',async(from:string,to:string)=>{
    if(to===a.locations.file) throw Object.assign(new Error('test only'),{code:'ENOSPC'})
    return rename(from,to)
  })
  assert.equal((await a.apply(join(root,'다른 위치'),'empty',507)).code,'NO_SPACE')
  fail.mock.restore()
  assert.equal((await a.call('location')).isDefault,true)
  assert.deepEqual(await snapshot(a.locations.defaultPath),original)
  await assert.rejects(fs.stat(a.locations.file),{code:'ENOENT'})
})

test('이전 폴더판 설정 한 곳만 있고 위치 파일을 읽지 못하면 연결을 막고 원본 복구 뒤 다시 연다',async t=>{
  const root=await temporary(),a=await start(t,root),path=join(root,'원래 자료')
  const settings=await a.call('settings?locale=ko-KR&reduceMotion=1')
  await a.apply(path,'empty')
  const data=trip()
  await a.call('trips/'+data.id,'PUT',{base:null,data},201)
  await a.close()
  const pin=join(a.state,'profile.json'),file=a.locations.file
  await fs.unlink(pin)
  await fs.rename(file,file+'.old')
  await fs.writeFile(file,'{')
  const b=await start(t,root)
  for(const failure of [
    await b.call('location','GET',undefined,503),
    await b.call('location/inspect','POST',{path},503)
  ]){
    assert.equal(failure.code,'ARCHIVE_UNAVAILABLE')
    assert.equal(failure.detail.messageId,'location.profileRequired')
    assert.equal(failure.message,'이 컴퓨터의 프로그램 설정을 확인할 수 없어 기록을 열지 않았습니다. 여행 기록 창을 모두 닫고 2분쯤 뒤에 다시 열어 주세요.')
  }
  await assert.rejects(fs.stat(pin),{code:'ENOENT'})
  assert.equal(await fs.readFile(file,'utf8'),'{')
  await fs.rename(file+'.old',file)
  const restored=await b.call('location')
  assert.equal(restored.status,'ready')
  assert.equal(restored.reload,true)
  assert.equal(restored.path,path)
  assert.deepEqual(await b.call('settings'),settings)
  assert.equal((await b.call('index')).trips[0].data.id,data.id)
})

test('손상된 위치 파일은 기본 보관소가 있어도 열지 않고 명시적 연결로만 복구',async t=>{
  const root=await temporary()
  const a=await start(t,root)
  await a.call('maintenance/init-archive','POST',undefined,201)
  await a.close()
  await fs.writeFile(a.locations.file,'{')
  const b=await start(t,root)
  const status=await b.call('location')
  assert.equal(status.status,'unavailable')
  assert.equal(status.path,null)
  assert.equal((await b.call('index','GET',undefined,503)).code,'ARCHIVE_UNAVAILABLE')
  await b.apply(null,'open')
  assert.equal((await b.call('location')).status,'ready')
})

test('새 잠금을 얻지 못하면 전환하지 않는다. 전환 후에는 예전 잠금만 풀린다',async t=>{
  const root=await temporary()
  const a=await start(t,root)
  const other=new Locations(join(root,'다른 앱'),join(root,'다른 로컬'))
  await init(other.defaultPath)
  await other.acquire()
  t.after(()=>other.close())
  assert.equal((await a.apply(other.defaultPath,'open',409)).code,'LOCATION_BUSY')
  assert.equal((await a.call('location')).status,'missing')
  other.close()
  await a.apply(other.defaultPath,'open')
  await assert.rejects(other.acquire(),(e:unknown)=>e instanceof Fault && e.detail.code==='LOCATION_BUSY')
  const previous=new Locations(a.app,join(root,'다른 상태'))
  await previous.acquire()
  previous.close()
})

test('다른 보관소와 예전 보관소, 미완성 대상 안의 빈 폴더와 없는 경로를 모두 거절',async t=>{
  const root=await temporary(), a=await start(t,root)
  const other=join(root,'공유'), partial=join(root,'미완성')
  await init(other)
  await fs.writeFile(join(other,'desktop.ini'),'keep')
  await fs.mkdir(partial)
  await fs.writeFile(join(partial,incompleteArchive),'interrupted')
  const original=await snapshot(other)
  for(const path of [join(other,'goals'),join(other,'새 이름'),join(other,'wishes','하위','새 이름'),join(partial,'안쪽')]) {
    assert.equal((await a.inspect(path)).status,'rejected',path)
    assert.equal((await a.apply(path,'empty',422)).code,'LOCATION_INVALID')
  }
  await a.apply(other,'open')
  await a.apply(join(root,'두 번째'),'empty')
  assert.equal((await a.inspect(join(other,'goals'))).status,'rejected')
  assert.equal((await a.apply(join(other,'하위'),'copy',422)).code,'LOCATION_INVALID')
  assert.deepEqual(await snapshot(other),original)
  assert.deepEqual(await fs.readdir(join(other,'goals')),[])
})

test('드라이브 별칭의 실제 상위 폴더가 다른 보관소이면 폴더를 만들기 전에 거절',async t=>{
  const root=await temporary(), a=await start(t,root)
  const other=join(root,'다른 기록'), alias=join(root,'연결 경로')
  await init(other)
  await fs.mkdir(alias)
  // Model a drive mounted directly at another archive's empty goals folder.
  const real=fs.realpath.bind(fs)
  t.mock.method(fs,'realpath',async(path:string)=>path===alias?join(other,'goals'):real(path))
  for(const path of [alias,join(alias,'없는 폴더')]) {
    assert.equal((await a.inspect(path)).status,'rejected')
    assert.equal((await a.apply(path,'empty',422)).code,'LOCATION_INVALID')
  }
  assert.deepEqual(await fs.readdir(join(other,'goals')),[])
})

test('임시 파일·충돌 사본·탐색기·Dropbox 파일이 섞인 보관소를 열고 빈 디렉터리와 알 수 없는 파일까지 보존',async t=>{
  const root=await temporary(), a=await start(t,root)
  const source=join(root,'원본'), dest=join(root,'새 위치')
  await init(source)
  for(const folder of ['media/ab','.dropbox.cache/empty']) await fs.mkdir(join(source,folder),{recursive:true})
  const files=['desktop.ini','trips/Thumbs.db','wishes/.dropbox.attr','.dropbox.cache/misc','내 메모.txt',
    'trips/.'+uuid()+'.tmp','media/.'+uuid()+'.tmp','media/ab/'+('ab'.repeat(32))+' (충돌 사본).jpg',
    'trips/'+uuid()+' (충돌 사본).json']
  for(const file of files) await fs.writeFile(join(source,file),'keep '+file)
  const before=await snapshot(source)
  const seen=await a.inspect(source)
  assert.equal(seen.status,'archive')
  assert.ok(seen.counts.issues>=2)
  await a.apply(source,'open')
  assert.equal((await a.call('location')).status,'ready')
  await a.apply(dest,'copy')
  assert.deepEqual(await snapshot(source),before)
  assert.deepEqual(await snapshot(dest),before)
  assert.deepEqual(await fs.readdir(join(dest,'.dropbox.cache','empty')),[])
})

test('복사 원본의 정션은 대상 문제와 구별하고 링크를 따라가지 않는다',async t=>{
  const root=await temporary(), a=await start(t,root)
  const source=join(root,'원본'), dest=join(root,'복사 대상'),extra=join(root,'별도')
  await a.apply(source,'empty')
  await fs.mkdir(extra)
  await fs.writeFile(join(extra,'private'),'untouched')
  await fs.symlink(extra,join(source,'다른 폴더'),'junction')
  const error=await a.apply(dest,'copy',409)
  assert.equal(error.code,'LOCATION_SOURCE_FAILED')
  assert.equal(error.detail.messageId,'location.sourceFailed')
  assert.equal((await a.call('location')).path,source)
  await assert.rejects(fs.stat(join(dest,'다른 폴더','private')),{code:'ENOENT'})
})

test('위치 기록 교체 실패 뒤 원본이 달라져도 완료되지 않은 사본은 열리지 않는다',async t=>{
  const root=await temporary(), a=await start(t,root)
  const source=join(root,'원본'), dest=join(root,'이전 사본')
  await a.apply(source,'empty')
  const old=await fs.readFile(a.locations.file)
  const rename=fs.rename.bind(fs)
  const fail=t.mock.method(fs,'rename',async(from:string,to:string)=>{
    if(to===a.locations.file) throw Object.assign(new Error('disk full'),{code:'ENOSPC'})
    return rename(from,to)
  })
  const error=await a.apply(dest,'copy',503)
  fail.mock.restore()
  assert.equal(error.code,'LOCATION_COMMIT_FAILED')
  assert.equal(error.detail.messageId,'location.commitFailed')
  assert.deepEqual(await fs.readFile(a.locations.file),old)
  const data=trip()
  await a.call('trips/'+data.id,'PUT',{base:null,data},201)
  await a.close()
  const b=await start(t,root)
  assert.equal((await b.call('location')).path,source)
  assert.equal((await b.inspect(dest)).status,'foreign')
  assert.equal((await b.apply(dest,'open',422)).code,'LOCATION_INVALID')
  assert.equal((await b.apply(dest,'copy',422)).code,'LOCATION_INVALID')
  const fresh=join(root,'다시 복사')
  await b.apply(fresh,'copy')
  assert.equal((await b.call('index')).trips[0].data.id,data.id)
  assert.deepEqual(await snapshot(fresh),await snapshot(source))
})

test('위치 저장 직후 표식 삭제가 실패해도 같은 PC가 다시 확인해 마치며 다른 표식은 지우지 않는다',async t=>{
  const root=await temporary(),a=await start(t,root)
  const dest=join(root,'전환'), marker=join(dest,incompleteArchive)
  await a.call('maintenance/init-archive','POST',undefined,201)
  const unlink=fs.unlink.bind(fs)
  const block=t.mock.method(fs,'unlink',async(path:string)=>{
    if(path===marker) throw Object.assign(new Error('in use'),{code:'EBUSY'})
    return unlink(path)
  })
  assert.equal((await a.apply(dest,'copy')).reload,true)
  assert.equal((await a.call('location')).status,'unavailable')
  const token=await fs.readFile(marker,'utf8')
  assert.ok(token)
  block.mock.restore()
  await a.close()
  const b=await start(t,root)
  await fs.writeFile(marker,'other')
  assert.equal((await b.call('location')).status,'unavailable')
  assert.equal(await fs.readFile(marker,'utf8'),'other')
  await fs.writeFile(marker,token)
  assert.equal((await b.call('location')).status,'ready')
  await assert.rejects(fs.stat(marker),{code:'ENOENT'})
})

test('검사만으로는 삭제가 금지되어도 기존·빈·없는 후보에 파일이나 디렉터리를 만들지 않는다',async t=>{
  const root=await temporary(),a=await start(t,root),dest=join(root,'기존'),empty=join(root,'빈 곳')
  await init(dest)
  await fs.mkdir(empty)
  const before=await fs.readdir(root,{recursive:true})
  let removes=0
  const block=()=>{removes++;throw Object.assign(new Error('in use'),{code:'EBUSY'})}
  const file=t.mock.method(fs,'unlink',block),folder=t.mock.method(fs,'rmdir',block)
  for(const [path,status] of [[dest,'archive'],[empty,'empty'],[join(root,'없는 곳'),'absent'],[dest,'archive']])
    assert.equal((await a.inspect(path)).status,status)
  file.mock.restore();folder.mock.restore()
  assert.equal(removes,0)
  assert.deepEqual(await fs.readdir(root,{recursive:true}),before)
})

test('휴지통 삭제일·충돌 사본 수정 시각을 복사하고 최근 문서의 updatedAt만 후보에 표시',async t=>{
  const root=await temporary(),a=await start(t,root),source=join(root,'자료')
  await a.apply(source,'empty')
  const one=trip(),two=trip()
  const del=await a.call('trips/'+one.id,'PUT',{data:one,base:null},201)
  const {trashId}=await a.call('trips/'+one.id,'DELETE',{base:version(del)})
  const deleted=join(source,'.trash','trips',one.id,trashId+'.json')
  const earlier=new Date('2021-03-04T01:23:45.678Z')
  await fs.utimes(deleted,earlier,earlier)
  await a.call('trips/'+two.id,'PUT',{data:two,base:null},201)
  const copy=join(source,'trips','conflict.json')
  await fs.copyFile(join(source,'trips',two.id+'.json'),copy)
  await fs.utimes(copy,earlier,earlier)
  const goal={id:uuid(),title:'최신',metric:'manual',done:false}
  const saved=await a.call('goals/'+goal.id,'PUT',{base:null,data:goal},201)
  const trash=await a.call('trash'),conflicts=await a.call('conflicts/trips/'+two.id)
  assert.equal(trash.length,1)
  assert.equal(conflicts.length,2)
  await a.apply(join(root,'복사'),'copy')
  assert.deepEqual(await a.call('trash'),trash)
  assert.deepEqual(await a.call('conflicts/trips/'+two.id),conflicts)
  assert.equal((await a.inspect(source)).latestUpdatedAt,saved.updatedAt)
})

for(const unit of [2000,1000,10]) test('대상에서 수정 시각을 '+unit+'ms 단위로 버려도 휴지통 삭제일과 내용을 유지',async t=>{
  const root=await temporary(),a=await start(t,root),source=join(root,'원본'),dest=join(root,'복사')
  await a.apply(source,'empty')
  const data=trip()
  const saved=await a.call('trips/'+data.id,'PUT',{data,base:null},201)
  const {trashId}=await a.call('trips/'+data.id,'DELETE',{base:version(saved)})
  const deleted=join(source,'.trash','trips',data.id,trashId+'.json')
  const earlier=new Date('2021-03-04T01:23:45.999Z')
  await fs.utimes(deleted,earlier,earlier)
  const original=await snapshot(source)
  const utimes=fs.utimes.bind(fs)
  t.mock.method(fs,'utimes',async(path:string,atime:Date,mtime:Date)=>{
    assert.ok(path.startsWith(dest+'\\'))
    await utimes(path,atime,new Date(Math.floor(mtime.getTime()/unit)*unit))
  })
  await a.apply(dest,'copy')
  const trash=await a.call('trash')
  assert.equal(trash[0].trashId,trashId)
  assert.equal(earlier.getTime()-Date.parse(trash[0].deletedAt),unit-1)
  assert.equal((await fs.stat(deleted)).mtime.getTime(),earlier.getTime())
  assert.deepEqual(await snapshot(dest),original)
})

for(const change of ['대상 같은 크기 내용','대상 시각 2001ms','원본 시각 1ms']) test('시각 정밀도 허용 뒤에도 변경 거절 · '+change,async t=>{
  const root=await temporary(),a=await start(t,root),source=join(root,'원본'),dest=join(root,'복사')
  await a.apply(source,'empty')
  const file=join(source,'메모.txt')
  await fs.writeFile(file,'abcd')
  const utimes=fs.utimes.bind(fs)
  t.mock.method(fs,'utimes',async(path:string,atime:Date,mtime:Date)=>{
    assert.equal(path,join(dest,'메모.txt'))
    if(change==='대상 같은 크기 내용') await fs.writeFile(path,'abce')
    if(change==='원본 시각 1ms') await utimes(file,atime,new Date(mtime.getTime()+1))
    await utimes(path,atime,new Date(mtime.getTime()-(change==='대상 시각 2001ms'?2001:1)))
  })
  const changedSource=change==='원본 시각 1ms'
  assert.equal((await a.apply(dest,'copy',changedSource?409:500)).code,changedSource?'LOCATION_SOURCE_FAILED':'LOCATION_COPY_FAILED')
  assert.equal((await a.call('location')).path,source)
  assert.equal((await a.inspect(dest)).status,'foreign')
})

test('처음에 잠긴 위치 파일은 풀린 뒤 다시 확인하면 새 잠금과 자료 처리기를 사용한다',async t=>{
  const root=await temporary(),a=await start(t,root),path=join(root,'연결한 자료')
  await a.apply(path,'empty')
  const data=trip()
  await a.call('trips/'+data.id,'PUT',{base:null,data},201)
  await a.close()
  const read=fs.readFile.bind(fs)
  const fail=t.mock.method(fs,'readFile',async(file:string)=>{
    if(file===a.locations.file) throw Object.assign(new Error('locked'),{code:'EBUSY'})
    return read(file)
  })
  const b=await start(t,root)
  const disabled=b.id()
  assert.equal((await b.call('location')).status,'unavailable')
  fail.mock.restore()
  const restored=await b.call('location')
  assert.equal(restored.status,'ready')
  assert.equal(restored.reload,true)
  assert.equal(restored.path,path)
  assert.equal((await b.call('ping')).archiveId,archiveIdentity(path))
  assert.equal((await b.call('index','GET',undefined,409,disabled)).code,'LOCATION_CHANGED')
  assert.equal((await b.call('index')).trips[0].data.id,data.id)
  assert.equal((await b.call('location')).reload,undefined)
})

test('설치 경로가 바뀌어도 유효한 위치 기록이 있어야 이전 프로필을 찾는다',async t=>{
  const root=await temporary(),a=await start(t,root)
  const profile=a.locations.binding.profile
  const moved=new Locations(join(root,'새 설치 위치'),a.state)
  await moved.load()
  assert.notEqual(moved.binding.profile,profile)
  const path=join(root,'연결한 자료')
  await a.apply(path,'empty')
  await a.close()
  await moved.load()
  assert.equal(moved.binding.profile,profile)
  await fs.writeFile(moved.file,'{')
  await moved.load()
  assert.equal(moved.binding.disabled,true)
  await moved.apply({path,mode:'open',from:moved.binding.archiveId})
  t.after(()=>moved.close())
  assert.notEqual(moved.binding.profile,profile)
  assert.ok((await fs.stat(profile)).isDirectory())
})

test('복사 도중 다른 쪽이 바꾼 원본은 원본 오류로 알리고 전환하지 않는다',async t=>{
  const root=await temporary(),a=await start(t,root)
  const source=join(root,'원본'),dest=join(root,'전환할 곳')
  await a.apply(source,'empty')
  await fs.writeFile(join(source,'일기.txt'),'before')
  const readdir=fs.readdir.bind(fs)
  let modified=false
  const hook=t.mock.method(fs,'readdir',async(path:string,...args:[])=>{
    if(path===dest && !modified && await fs.stat(join(dest,'일기.txt')).catch(()=>null)) {
      await fs.writeFile(join(source,'일기.txt'),'edited')
      modified=true
    }
    return readdir(path,...args)
  })
  assert.equal((await a.apply(dest,'copy',409)).code,'LOCATION_SOURCE_FAILED')
  hook.mock.restore()
  assert.ok(modified)
  assert.equal((await a.call('location')).path,source)
  assert.equal((await a.inspect(dest)).status,'foreign')
  assert.equal(await fs.readFile(join(source,'일기.txt'),'utf8'),'edited')
})

test('다른 서버가 위치를 바꾼 뒤 뒤늦게 얻은 예전 잠금은 반납한다',async t=>{
  const root=await temporary(),a=await start(t,root)
  const late=new Locations(a.app,a.state)
  await late.load()
  t.after(()=>late.close())
  await a.apply(join(root,'변경'),'empty')
  await assert.rejects(late.acquire(),(e:unknown)=>e instanceof Fault && e.detail.code==='LOCATION_CHANGED')
  const old=new Locations(a.app,join(root,'별도 로컬'))
  await old.acquire()
  old.close()
})

test('개발은 별도 위치 기록과 하위 경로만 허용. 범위 밖 경로 및 정션은 거절',async t=>{
  const root=await temporary()
  const base=join(root,'TravelAtlas','dev','app')
  await fs.mkdir(base,{recursive:true})
  const original=process.env.LOCALAPPDATA
  process.env.LOCALAPPDATA=root
  t.after(()=>{process.env.LOCALAPPDATA=original})
  const app=join(root,'프로그램')
  const untrusted=join(root,'실제 역할')
  const record=join(root,'TravelAtlas','location.json')
  await fs.writeFile(record,'never change')
  await init(untrusted)
  await fs.symlink(untrusted,join(base,'연결'),'junction')
  for(const path of [untrusted,join(base,'연결','하위'),join(app,'archive'),join(root,'TravelAtlas','dev','screen')])
    assert.throws(()=>devArchive(app,path),/TRAVEL_ARCHIVE_DIR/)
  const safe=devArchive(app,join(base,'archive'))
  const dev=new Locations(app,safe.base,safe.archive)
  await dev.load()
  assert.equal((await dev.current()).status,'missing')
  assert.equal((await dev.inspect(untrusted)).status,'rejected')
  const target=join(base,'locations','대상')
  await dev.apply({path:target,mode:'empty',from:safe.archiveId})
  t.after(()=>dev.close())
  assert.equal(await fs.readFile(record,'utf8'),'never change')
  assert.equal((await dev.current()).path,target)
})
