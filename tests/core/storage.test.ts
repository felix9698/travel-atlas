import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { crc32 } from 'node:zlib'
import { fixture, png, trip, uuid, version } from './http.ts'
import { digest } from '../../server/io.ts'
import { goalProgress, summarize } from '../../shared/stats.ts'
import type { Entry, Trip } from '../../shared/model.ts'
import { api, saveDraftAsTrip } from '../../src/api/index.ts'

test('두 창의 생성·동시 쓰기·내 내용으로 저장은 매번 rev와 파일 해시를 검사한다',async t=>{
  const {archive,call,http} = await fixture(t)
  const data = trip(), path='trips/'+data.id
  const first=await call(path,'PUT',{base:null,data},201)
  assert.equal((await call(path,'PUT',{base:null,data},409)).code,'EXISTS')
  const alias = data.id.toUpperCase()
  if (alias !== data.id) {
    const forged=await http('trips/'+alias,'PUT',{base:null,data:{...data,id:alias}})
    assert.ok([409,422].includes(forged.status))
    assert.equal((await call(path)).hash,first.hash)
  }
  const base=version(first)
  const write=(title:string)=>http(path,'PUT',{base,data:{...data,title}})
  const results=await Promise.all([write('창 1'),write('창 2')])
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409])
  const failure=await results.find(r=>r.status===409)!.json()
  assert.equal(failure.error.code,'REV_CONFLICT')
  const second=await call(path)
  assert.deepEqual(failure.error.current,version(second))
  const third=await call(path,'PUT',{base:version(second),data})
  assert.equal((await call(path,'PUT',{base:failure.error.current,data},409)).code,'REV_CONFLICT')
  const mine=await call(path,'PUT',{base:version(third),data:{...data,title:'내 내용'}})
  assert.equal(mine.rev,4)
  const file=join(archive,'trips',data.id+'.json')
  await fs.appendFile(file,' ')
  assert.equal((await call(path,'PUT',{base:version(mine),data},409)).code,'REV_CONFLICT')
  const latest = await call(path)
  assert.equal((await call(path,'PUT',{base:{...version(latest),rev:1},data},409)).code,'REV_CONFLICT')
  assert.equal(latest.hash,digest(await fs.readFile(file)))
})

test('이력 실패 시 원문 유지, 동일 시각 두 이력의 배타적 보존과 복원',async t=>{
  const {call,archive}=await fixture(t)
  const data=trip(), path='trips/'+data.id
  const first=await call(path,'PUT',{base:null,data},201)
  const file=join(archive,'trips',data.id+'.json')
  const history=join(archive,'.history')
  await fs.writeFile(history,'blocked')
  const input={base:version(first),data:{...data,title:'수정'}}
  assert.equal((await call(path,'PUT',input,500)).code,'HISTORY_FAILED')
  assert.equal(digest(await fs.readFile(file)),first.hash)
  await fs.unlink(history)
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-01-02T03:00:00Z')})
  const second=await call(path,'PUT',input)
  const third=await call(path,'PUT',{base:version(second),data})
  const rows=await call('history/'+path)
  assert.equal(rows.length,2)
  assert.equal(rows[0].savedAt,rows[1].savedAt)
  assert.notEqual(rows[0].snapshotId,rows[1].snapshotId)
  assert.deepEqual(rows.map((r:{hash:string})=>r.hash).sort(),[first.hash,second.hash].sort())
  const snapshot=await call('history/'+path+'/'+rows[0].snapshotId)
  const restored=await call(path,'PUT',{base:version(third),data:snapshot.data})
  assert.equal(restored.rev,4)
})

test('이력은 최근 30개와 한국 날짜별 마지막 1개를 남긴다',async t=>{
  const {call}=await fixture(t)
  const data=trip(),path='trips/'+data.id
  let current=await call(path,'PUT',{base:null,data},201)
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-01-02T14:59:58Z')})
  for (let i=0;i<35;i++) {
    current=await call(path,'PUT',{base:version(current),data:{...data,title:'기록 '+i}})
    t.mock.timers.tick(1000)
  }
  const rows=await call('history/'+path)
  assert.equal(rows.length,31)
  assert.equal(rows.at(-1).rev,2)
  assert.equal(rows[0].rev,35)
})

test('잠금 재시도 100·250·500ms 후 성공, 계속 잠기면 현재본 보존',async t=>{
  const {archive,call}=await fixture(t)
  const data=trip(),path='trips/'+data.id
  const first=await call(path,'PUT',{base:null,data},201)
  const rename=fs.rename
  const times:number[]=[]
  t.mock.method(fs,'rename',async (from:string,to:string)=>{
    if (to.endsWith(data.id+'.json') && times.push(performance.now()) !== 4)
      throw Object.assign(Error('test lock'),{code:'EBUSY'})
    return rename(from,to)
  })
  const updated=await call(path,'PUT',{base:version(first),data})
  assert.equal(times.length,4)
  for (let i=1;i<=3;i++) assert.ok(times[i]-times[i-1]>=[90,240,490][i-1])
  assert.equal((await call(path,'PUT',{base:version(updated),data},503)).code,'FILE_LOCKED')
  assert.equal((await call(path)).hash,updated.hash)
  assert.deepEqual(await fs.readdir(join(archive,'trips')),[data.id+'.json'])
})

test('손상·미지원 건 격리, 자료 폴더 실종 때 빈 목록이나 재생성 금지',async t=>{
  const {archive,call,root}=await fixture(t)
  const good=trip(),broken=trip(),future=trip()
  const first=await call('trips/'+good.id,'PUT',{base:null,data:good},201)
  const folder=join(archive,'trips')
  await fs.writeFile(join(folder,broken.id+'.json'),'{')
  await fs.writeFile(join(folder,future.id+'.json'),JSON.stringify({...first,schemaVersion:8,data:future}))
  const index=await call('index')
  assert.equal(index.trips.length,1)
  assert.deepEqual(index.issues.map((i:{code:string})=>i.code).sort(),['DAMAGED','UNSUPPORTED_SCHEMA'])
  for (const data of [broken,future]) assert.equal((await call('trips/'+data.id,'PUT',{data,base:null},422)).code,'VALIDATION_FAILED')
  assert.equal((await call('maintenance/check','POST',{scope:'index'})).issues.length,2)
  await fs.rename(archive,join(root,'offline'))
  assert.equal((await call('index','GET',undefined,503)).code,'ARCHIVE_UNAVAILABLE')
  const again=await fixture(t,root)
  assert.equal((await again.call('index','GET',undefined,503)).code,'ARCHIVE_UNAVAILABLE')
  await assert.rejects(fs.stat(archive),{code:'ENOENT'})
})

test('임의 이름의 충돌 사본은 내부 ID로 탐지하고 선택 전 변경을 거부하고 양쪽 이력을 남긴다',async t=>{
  const {call,archive}=await fixture(t)
  const data=trip(),path='trips/'+data.id
  const first=await call(path,'PUT',{base:null,data},201)
  const duplicate=join(archive,'trips','옛 PC에서 온 사본.data')
  const raw=JSON.parse(await fs.readFile(join(archive,path+'.json'),'utf8'))
  raw.data.title='사본'
  await fs.writeFile(duplicate,JSON.stringify(raw))
  const issues=(await call('index')).issues
  assert.equal(issues[0].code,'COPY_CONFLICT')
  assert.equal((await call(path,'PUT',{base:version(first),data},409)).code,'COPY_CONFLICT')
  assert.equal((await call(path,'DELETE',{base:version(first)},409)).code,'COPY_CONFLICT')
  async function choice() {
    const copies=await call('conflicts/'+path)
    assert.equal(copies.length,2)
    return {chosenCopyId:copies.find((c:{data:Trip})=>c.data.title==='사본').copyId,
      copies:copies.map(({copyId,version}:{copyId:string,version:unknown})=>({copyId,version}))}
  }
  const old=await choice()
  await fs.appendFile(duplicate,' ')
  const resolve='conflicts/'+path+'/resolve'
  assert.equal((await call(resolve,'POST',old,409)).code,'COPY_CONFLICT')
  const latest=await choice()
  const selected=await call(resolve,'POST',latest)
  assert.equal(selected.data.title,'사본')
  assert.equal((await call('index')).issues.length,0)
  assert.deepEqual((await call('history/'+path)).map((r:{hash:string})=>r.hash).sort(),
    latest.copies.map((r:{version:{hash:string}})=>r.version.hash).sort())
})

test('휴지통 복원 시 기존본을 보호하고 이전 원본 참조는 유지한다',async t=>{
  const {call,http,archive}=await fixture(t)
  const uploaded=await call('media','POST',png,201,'image/png')
  const photo={hash:uploaded.hash,mime:uploaded.mime,bytes:uploaded.bytes,originalName:'test.png'}
  const data=trip(photo),path='trips/'+data.id
  const first=await call(path,'PUT',{base:null,data},201)
  const {trashId}=await call(path,'DELETE',{base:version(first)})
  assert.equal((await call('trash'))[0].trashId,trashId)
  assert.deepEqual(await call('trash/'+trashId),first)
  assert.deepEqual(Buffer.from(await (await http('media/'+photo.hash+'/original')).arrayBuffer()),png)
  const recreated=await call(path,'PUT',{base:null,data:{...data,title:'다른 본문'}},201)
  const url='trash/'+trashId+'/restore'
  assert.equal((await call(url,'POST',{base:null},409)).code,'EXISTS')
  const restored=await call(url,'POST',{base:version(recreated)})
  assert.equal(restored.data.title,data.title)
  assert.deepEqual(await call('trash'),[])
  assert.equal((await call('history/'+path))[0].hash,recreated.hash)
  const removed=await call(path,'DELETE',{base:version(restored)})
  const latest=await call('trash/'+removed.trashId+'/restore','POST',{base:null})
  assert.equal(latest.rev,restored.rev+1)
  const original=join(archive,'media',photo.hash.slice(0,2),photo.hash+'.png')
  await fs.writeFile(original,Buffer.alloc(png.length))
  assert.equal((await call('maintenance/check','POST',{scope:'originals'})).issues[0].code,'MEDIA_CORRUPT')
  await fs.unlink(original)
  assert.equal((await call('maintenance/check','POST',{scope:'originals'})).issues[0].code,'MEDIA_PENDING')
  assert.equal((await call(path,'PUT',{base:version(latest),data})).rev,latest.rev+1)
  const other=trip(photo)
  assert.equal((await call('trips/'+other.id,'PUT',{base:null,data:other},409)).code,'MEDIA_PENDING')
})

test('초안 API는 편집 시작판을 왕복하고 요약과 정식 여행에는 싣지 않는다',async t=>{
  const {origin,call}=await fixture(t)
  const was=trip(), tripId=was.id, windowId=uuid()
  const base=version(await call('trips/'+tripId,'PUT',{base:null,data:was},201))
  const draft={windowId,tripId,base,sequence:1,updatedAt:new Date().toISOString(),was,data:{...was,title:'편집 중'}}
  // Supply the browser origin and build ID while exercising the real client and local server.
  const send=globalThis.fetch
  Object.assign(globalThis,{__TRAVEL_BUILD_ID__:'test'})
  t.after(()=>{ Reflect.deleteProperty(globalThis,'__TRAVEL_BUILD_ID__') })
  t.mock.method(globalThis,'fetch',(path:string,init:RequestInit)=>send(origin+path,{
    ...init,headers:{...init.headers,Origin:origin,'Sec-Fetch-Site':'same-origin'}
  }))
  const put=await api.drafts.save(draft)
  assert.ok(put.ok)
  assert.deepEqual(put.data,{...draft,updatedAt:put.data.updatedAt})
  const got=await api.drafts.get(windowId,tripId)
  assert.ok(got.ok)
  assert.deepEqual(got.data,put.data)
  const list=await api.drafts.list()
  assert.ok(list.ok)
  assert.deepEqual(list.data,[{windowId,tripId,base,sequence:1,updatedAt:put.data.updatedAt,title:draft.data.title}])
  const {saved,cleanup}=await saveDraftAsTrip(got.data)
  assert.ok(saved.ok && cleanup?.ok)
  assert.deepEqual(saved.data.data,draft.data)
  assert.equal('was' in saved.data,false)

  const stale={...draft,windowId:uuid(),data:{...was,title:'다른 창'}}
  assert.ok((await api.drafts.save(stale)).ok)
  const retry=await saveDraftAsTrip(stale)
  assert.ok(!retry.saved.ok && retry.saved.error.code==='REV_CONFLICT')
  const remaining=await api.drafts.get(stale.windowId,tripId)
  assert.ok(remaining.ok)
  assert.deepEqual(remaining.data.was,was)
  assert.deepEqual(remaining.data.data,stale.data)
})

test('초안의 편집 시작판 ID가 다르면 기존 초안을 보존하고 거절한다',async t=>{
  const {call}=await fixture(t)
  const data=trip(), windowId=uuid(), tripId=data.id, path='drafts/'+windowId+'/'+tripId
  const input={windowId,tripId,base:null,sequence:1,updatedAt:new Date().toISOString(),data}
  const saved=await call(path,'PUT',input)
  const failure=await call(path,'PUT',{...input,sequence:2,was:trip()},422)
  assert.equal(failure.code,'VALIDATION_FAILED')
  assert.ok(failure.fields['was.id'])
  assert.deepEqual(await call(path),saved)
})

test('옛 초안의 누락된 was와 신규 초안의 명시적 null을 구분한다',async t=>{
  const {archive,call}=await fixture(t)
  const data=trip(), windowId=uuid(), tripId=data.id, path='drafts/'+windowId+'/'+tripId
  const old={windowId,tripId,base:null,sequence:1,updatedAt:new Date().toISOString(),data}
  await fs.mkdir(join(archive,'drafts',windowId),{recursive:true})
  await fs.writeFile(join(archive,'drafts',windowId,tripId+'.json'),JSON.stringify(old))
  assert.deepEqual(await call(path),old)
  await call(path,'PUT',{...old,sequence:2,was:null})
  assert.equal((await call(path)).was,null)
  assert.equal('was' in (await call('drafts'))[0],false)
})

test('초안 PUT만 두 판을 합쳐 16 MiB를 넘겨도 저장하고 32 MiB를 넘으면 거절한다',async t=>{
  const {call}=await fixture(t)
  const data=trip(), windowId=uuid(), tripId=data.id, path='drafts/'+windowId+'/'+tripId
  data.entries[0].text='a'.repeat(8*1024*1024)
  const draft={windowId,tripId,base:{rev:1,hash:'a'.repeat(64)},sequence:1,updatedAt:new Date().toISOString(),
    was:data,data:{...data,title:'수정'}}
  assert.equal((await call(path,'PUT',draft)).was.entries[0].text.length,data.entries[0].text.length)
  assert.equal((await call('trips/'+tripId,'PUT',draft,413)).code,'TOO_LARGE')
  assert.equal((await call(path,'PUT',{...draft,sequence:2,extra:data.entries[0].text.repeat(2)},413)).code,'TOO_LARGE')
  assert.equal((await call('drafts'))[0].sequence,1)
  await call(path,'DELETE',{sequence:1})
})

test('창과 여행별 초안은 저장한 순번만 정리하고 늦게 온 요청을 거절한다',async t=>{
  const {call}=await fixture(t)
  const data=trip()
  const a={windowId:uuid(),tripId:data.id,data,base:null,sequence:1,updatedAt:new Date().toISOString()}
  const b={...a,windowId:uuid()}
  const path=(d:typeof a)=>'drafts/'+d.windowId+'/'+d.tripId
  for(const d of [a,b]) await call(path(d),'PUT',d)
  await call(path(a),'PUT',{...a,sequence:3})
  assert.equal((await call(path(a),'PUT',{...a,sequence:2},409)).code,'STALE_DRAFT')
  assert.equal((await call(path(a),'DELETE',{sequence:1},409)).code,'STALE_DRAFT')
  assert.equal((await call(path(a))).sequence,3)
  assert.equal((await call('drafts')).length,2)
  await call(path(a),'DELETE',{sequence:3})
  assert.equal((await call(path(a),'PUT',a,409)).code,'STALE_DRAFT')
  assert.equal((await call('drafts'))[0].windowId,b.windowId)
})

for (const stage of ['original','before-json','response']) {
  test('강제 종료 후 재기동과 원본 참조 유지 · '+stage,async t=>{
    const first=await fixture(t)
    // A distinct, already referenced PNG must survive even if a new upload interrupts editing.
    const text=Buffer.from('tEXtTitle\0previous')
    const chunk=Buffer.alloc(text.length+8)
    chunk.writeUInt32BE(text.length-4) // PNG length excludes the chunk type.
    text.copy(chunk,4)
    chunk.writeUInt32BE(crc32(text),text.length+4)
    const earlier=Buffer.concat([png.subarray(0,-12),chunk,png.subarray(-12)])
    const photo={hash:digest(earlier),mime:'image/png' as const,bytes:earlier.length,originalName:'image.png'}
    await first.call('media','POST',earlier,201,'image/png')
    const data=trip(photo)
    const path='trips/'+data.id
    await first.call(path,'PUT',{base:null,data},201)
    await first.close()
    const result=spawnSync(process.execPath,['tests/core/interrupt.ts',first.root,stage,data.id],
      {windowsHide:true,timeout:15000,encoding:'utf8'})
    assert.equal(result.status,73,result.stderr)
    const {call,http}=await fixture(t,first.root)
    const latest=await call(path)
    assert.equal(latest.rev,stage==='response'?2:1)
    assert.equal(latest.data.title,stage==='response'?'저장됨':data.title)
    assert.deepEqual(latest.data.entries[0].photos,data.entries[0].photos)
    assert.deepEqual(Buffer.from(await (await http('media/'+photo.hash+'/original')).arrayBuffer()),earlier)
    if (stage==='original') assert.deepEqual(Buffer.from(await (await http('media/'+digest(png)+'/original')).arrayBuffer()),png)
    assert.deepEqual((await call('index')).issues,[])
  })
}

test('중복 일자, 날짜 미상과 순서가 바뀐 재방문의 스탬프·희망 및 목표 집계',()=>{
  const data=trip(),id=uuid(),wishId=uuid(),planItemId=uuid()
  data.places=[{id,name:'한국',region:'KR'}]
  const when={date:{precision:'unknown' as const}}
  data.plan=[{id:planItemId,title:'희망',when,wishId,checked:true,note:'',kind:'place'}]
  assert.equal(summarize([data]).fulfilledWishIds.size,0)
  const visit:Entry={...data.entries[0],kind:'visit',when,placeId:id,planItemId}
  data.entries=[visit,...['2023-02-01','2022-01-01','2022-01-01'].map((value):Entry=>({
    ...visit,id:uuid(),when:{date:{precision:'day',value}}
  }))]
  const stats=summarize([data])
  assert.deepEqual(stats.stamps.get('KR'),{date:{precision:'day',value:'2022-01-01'},uncertain:true})
  assert.deepEqual(summarize([{...data,entries:[...data.entries].reverse()}]).stamps,stats.stamps)
  assert.deepEqual([stats.regions.size,stats.tripIds.size,stats.days.size,stats.fulfilledWishIds.size],[1,1,2,1])
  assert.equal(goalProgress({id:uuid(),title:'일수',metric:'recordedDays',target:2},[data]).done,true)
  assert.equal(goalProgress({id:uuid(),title:'수동',metric:'manual',done:false},[data]).done,false)
})
