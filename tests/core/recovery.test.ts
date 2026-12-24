import {test,type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import {join} from 'node:path'
import {fixture,launch,png,temporary,trip,uuid,version} from './http.ts'

const locked=()=>Object.assign(Error('busy'),{code:'EBUSY'})
async function previous(t:TestContext) {
  const api=await fixture(t)
  const data=trip(), path='trips/'+data.id
  const first=await api.call(path,'PUT',{base:null,data},201)
  const file=join(api.archive,path+'.json')
  return {...api,data,path,file,first,history:join(api.archive,'.history','trips',data.id)}
}

test('저장 잠금 31회 후에도 기존 5개 실제 버전을 보존한다',async t=>{
  const {path,call,data,first,file}=await previous(t)
  let current=first
  const expected=[first.hash]
  for(let i=0;i<5;i++){
    current=await call(path,'PUT',{base:version(current),data:{...data,title:String(i)}})
    expected.push(current.hash)
  }
  assert.equal((await call('history/'+path)).length,5)
  const rename=fs.rename
  const lock=t.mock.method(fs,'rename',async(from:string,to:string)=>{
    if (to===file) throw locked()
    await rename(from,to)
  })
  const input={base:version(current),data}
  for(let i=0;i<31;i++) assert.equal((await call(path,'PUT',input,503)).code,'FILE_LOCKED')
  lock.mock.restore()
  assert.equal((await call(path,'PUT',input)).rev,7)
  const rows=await call('history/'+path)
  assert.deepEqual(rows.map((r:{hash:string})=>r.hash).sort(),expected.sort())
})

test('이전에 쌓인 중복 스냅샷은 정리 한도를 차지하지 않는다',async t=>{
  const {path,call,data,first,history}=await previous(t)
  const second=await call(path,'PUT',{base:version(first),data})
  const existing=join(history,(await fs.readdir(history))[0])
  for(let i=0;i<32;i++) {
    await fs.copyFile(existing,join(history,new Date().toISOString().replaceAll(':','-')+'-'+uuid()+'.json'))
  }
  await call(path,'PUT',{base:version(second),data})
  assert.deepEqual((await call('history/'+path)).map((r:{hash:string})=>r.hash).sort(),[first.hash,second.hash].sort())
})

for (const list of ['history','trash','drafts']) test('손상 항목만 격리 · '+list,async t=>{
  const {path,call,http,archive,data,first,history}=await previous(t)
  let endpoint=list, bad:string
  if (list==='history') {
    endpoint+='/'+path
    await call(path,'PUT',{base:version(first),data})
    bad=join(history,'2026-01-01T00-00-00.000Z-'+uuid()+'.json')
  } else if (list==='trash') {
    await call(path,'DELETE',{base:version(first)})
    bad=join(archive,'.trash',path,uuid()+'.json')
  } else {
    const windowId=uuid()
    await call('drafts/'+windowId+'/'+data.id,'PUT',{data,windowId,tripId:data.id,base:null,
      sequence:1,updatedAt:new Date().toISOString()})
    bad=join(archive,'drafts',windowId,uuid()+'.json')
  }
  await fs.writeFile(bad,'{"schemaVersion":')
  const result=await (await http(endpoint)).json()
  assert.equal(result.ok,true,JSON.stringify(result.error))
  assert.deepEqual(result.data.map((r:{title:string})=>r.title),[data.title])
  assert.equal(result.issues.length,1)
  assert.equal(result.issues[0].code,'DAMAGED')
  assert.ok(result.issues[0].id)
  assert.ok(result.issues[0].message)
  assert.equal(await fs.readFile(bad,'utf8'),'{"schemaVersion":')
})

test('이력 작성 도중 중단되면 최종 이름의 잘린 JSON이 보이지 않는다',async t=>{
  const {path,root,close,first,history}=await previous(t)
  await close()
  const {spawnSync}=await import('node:child_process')
  const child=spawnSync(process.execPath,['tests/core/interrupt.ts',root,'mid-history',first.data.id],
    {timeout:12000,windowsHide:true,encoding:'utf8'})
  assert.equal(child.status,73,child.stderr)
  assert.deepEqual((await fs.readdir(history)).filter(n=>n.endsWith('.json')),[])
  const next=await fixture(t,root)
  assert.equal((await next.call(path)).hash,first.hash)
  assert.deepEqual(await next.call('history/'+path),[])
})

test('이력 기록 중 디스크 부족을 NO_SPACE로 반환하고 현재본을 유지한다',async t=>{
  const {path,call,data,first,history}=await previous(t)
  const open=fs.open
  t.mock.method(fs,'open',async(file:string,flag:string)=>{
    if(file.startsWith(history)) throw Object.assign(Error('full'),{code:'ENOSPC'})
    return open(file,flag)
  })
  const err=await call(path,'PUT',{base:version(first),data},507)
  assert.equal(err.code,'NO_SPACE')
  assert.equal((await call(path)).hash,first.hash)
})

test('첫 실행은 ARCHIVE_MISSING을 알리고 명시적 생성만 허용한다',async t=>{
  const api=await launch(await temporary())
  t.after(api.close)
  const {call,archive,http}=api
  for(const [path,method] of [['index','GET'],['trips/'+uuid(),'PUT']]) {
    assert.equal((await call(path,method,undefined,503)).code,'ARCHIVE_MISSING')
  }
  await assert.rejects(fs.stat(archive),{code:'ENOENT'})
  assert.equal((await http('maintenance/init-archive','POST',{path:'elsewhere'})).status,422)
  await assert.rejects(fs.stat(archive),{code:'ENOENT'})
  const both=await Promise.all([http('maintenance/init-archive','POST'),http('maintenance/init-archive','POST')])
  assert.deepEqual(both.map(r=>r.status).sort(),[201,409])
  assert.deepEqual(await (both.find(r=>r.status===201)!).json(),{ok:true,status:'ok',data:{created:true}})
  assert.deepEqual((await fs.readdir(archive)).sort(),['goals','trips','wishes'])
  assert.deepEqual((await call('index')).issues,[])
  assert.equal((await call('maintenance/init-archive','POST',undefined,409)).code,'EXISTS')
})

test('동기화 중인 부분 보관소는 첫 PC 표식이 없어도 초기화하지 않는다',async t=>{
  const api=await launch(await temporary())
  t.after(api.close)
  await fs.mkdir(join(api.archive,'trips'),{recursive:true})
  assert.equal((await api.call('index','GET',undefined,503)).code,'ARCHIVE_UNAVAILABLE')
  assert.equal((await api.call('maintenance/init-archive','POST',undefined,503)).code,'ARCHIVE_UNAVAILABLE')
  assert.deepEqual(await fs.readdir(api.archive),['trips'])
})

for(const name of ['trips','wishes','goals']) test('종류 폴더 누락을 빈 자료로 표시하거나 복구하지 않는다 · '+name,async t=>{
  const {root,archive,call}=await fixture(t)
  await call('index')
  await fs.mkdir(join(archive,name),{recursive:true})
  await fs.rename(join(archive,name),join(root,'offline'))
  assert.equal((await call('index','GET',undefined,503)).code,'ARCHIVE_UNAVAILABLE')
  assert.equal((await call('maintenance/init-archive','POST',undefined,503)).code,'ARCHIVE_UNAVAILABLE')
  const data=trip()
  assert.equal((await call('trips/'+data.id,'PUT',{base:null,data},503)).code,'ARCHIVE_UNAVAILABLE')
  await assert.rejects(fs.stat(join(archive,name)),{code:'ENOENT'})
})

for (const unknown of [true,false]) test('읽기 잠금은 FILE_LOCKED로 격리 · '+(unknown?'임의 파일명':'현재본'),async t=>{
  const {path,archive,file,call,first,data}=await previous(t)
  const target=unknown?join(archive,'trips','다른 기기의 사본.json'):file
  if(unknown) await fs.copyFile(file,target)
  const other=trip()
  const otherPath='trips/'+other.id
  const second=await call(otherPath,'PUT',{base:null,data:other},201)
  const read=fs.readFile
  const lock=t.mock.method(fs,'readFile',async(f:string,...args:[])=>{
    if(f===target) throw locked()
    return read(f,...args)
  })
  const index=await call('index')
  assert.equal(index.issues[0].code,'FILE_LOCKED')
  assert.ok(index.trips.some((r:{hash:string})=>r.hash===second.hash))
  assert.equal((await call(otherPath,'PUT',{base:version(second),data:other})).rev,2)
  if(!unknown) assert.equal((await call(path,'PUT',{base:version(first),data},503)).code,'FILE_LOCKED')
  lock.mock.restore()
  assert.equal((await call(path)).hash,first.hash)
  if(unknown) assert.equal((await call('index')).issues[0].code,'COPY_CONFLICT')
})

test('금액·시간을 입력 중이어도 초안은 보존하고 정식 저장만 거절한다',async t=>{
  const {call}=await fixture(t)
  const data=trip()
  const windowId=uuid(),tripId=data.id,path='drafts/'+windowId+'/'+tripId
  for (const [i,amount] of ['', '1000.'].entries()) {
    const when={date:{precision:'unknown'},time:i?'12:':'11:30'}
    const budget={amount,currency:'KRW'}
    const input={...data,budget,entries:[{...data.entries[0],when,text:'입력한 일기'}],
      plan:[{id:uuid(),kind:'stay',title:'숙소',checked:false,when,end:when,note:'',estimate:budget}]}
    const draft={windowId,tripId,sequence:i,base:null,data:input,updatedAt:new Date().toISOString()}
    await call(path,'PUT',draft)
    assert.deepEqual((await call(path)).data,input)
    assert.equal((await call('trips/'+tripId,'PUT',{base:null,data:input},422)).code,'VALIDATION_FAILED')
    for(const bad of [{...input,budget:{amount:12,currency:'KRW'}},{...input,entries:[{...input.entries[0],id:'bad'}]},
        {...input,budget:{amount:'1'.repeat(1024),currency:'KRW'}}]){
      assert.equal((await call(path,'PUT',{...draft,sequence:99,data:bad},422)).code,'VALIDATION_FAILED')
    }
  }
})

for (const restore of [true,false]) test('커밋 이후 정리 잠금은 성공과 경고 · '+(restore?'휴지통 복원':'충돌 해결'),async t=>{
  const {file,path,call,http,archive,first,data}=await previous(t)
  let url:string,input:unknown,cleanup:string
  if(restore) {
    const {trashId}=await call(path,'DELETE',{base:version(first)})
    cleanup=join(archive,'.trash',path,trashId+'.json')
    url='trash/'+trashId+'/restore'
    input={base:null}
  } else {
    cleanup=join(archive,'trips','충돌 사본.json')
    const doc=JSON.parse(await fs.readFile(file,'utf8'))
    doc.data.title='새 버전'
    await fs.writeFile(cleanup,JSON.stringify(doc))
    url='conflicts/'+path+'/resolve'
    const copies=await call('conflicts/'+path)
    input={chosenCopyId:copies.find((c:typeof first)=>c.data.title==='새 버전').copyId,
      copies:copies.map(({copyId,version}:{copyId:string,version:unknown})=>({copyId,version}))}
  }
  const unlink=fs.unlink
  t.mock.method(fs,'unlink',async(p:string)=>{
    if(p===cleanup) throw locked()
    return unlink(p)
  })
  const response=await http(url,'POST',input)
  const saved=await call(path)
  assert.equal(saved.rev,2)
  assert.equal(saved.data.title,restore?data.title:'새 버전')
  assert.equal(response.status,200)
  const result=await response.json()
  assert.deepEqual(result.data,saved)
  assert.match(result.warning,/정리/)
  assert.equal(result.warningDetail.messageId,restore?'trash.cleanupFailed':'archive.copyCleanupFailed')
  await fs.access(cleanup)
})

test('정상 원본 재업로드는 0바이트 및 같은 길이의 손상을 복구한다',async t=>{
  const {archive,call,http}=await fixture(t)
  const upload=()=>http('media','POST',png,'image/png')
  const {hash}=(await (await upload()).json()).data
  const path=join(archive,'media',hash.slice(0,2),hash+'.png')
  for (const broken of [Buffer.alloc(0),Buffer.alloc(png.length)]) {
    await fs.writeFile(path,broken)
    assert.equal((await call('media/'+hash+'/original','GET',undefined,422)).code,'VALIDATION_FAILED')
    const response=await upload()
    assert.equal(response.status,201)
    assert.equal((await response.json()).data.reused,false)
    assert.deepEqual(await fs.readFile(path),png)
    assert.equal((await (await upload()).json()).data.reused,true)
  }
})
