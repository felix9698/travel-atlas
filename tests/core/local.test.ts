import test from 'node:test'
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { join, resolve } from 'node:path'
import fs from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { randomBytes } from 'node:crypto'
import childProcess from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import { EventEmitter } from 'node:events'
import { fixture, png, trip, uuid, version } from './http.ts'
import { digest } from '../../server/io.ts'
import { Keys, settings } from '../../server/settings.ts'
import { preferredLocale } from '../../shared/index.ts'
import { api as client } from '../../src/api/index.ts'
import { languageOf, maxImageBytes, settingsSchema } from '../../shared/model.ts'

function raw(origin:string,path:string,headers:Record<string,string>,method='GET',body?:Buffer) {
  return new Promise<{status:number,code:string}>((accept,reject)=>{
    const req=request(origin,{method,path,headers,agent:false},res=>{
      let text=''
      res.on('data',chunk=>{text+=chunk})
      res.on('end',()=>accept({status:res.statusCode!,code:text ? JSON.parse(text).error?.code : ''}))
    })
    req.on('error',reject)
    req.end(body)
  })
}
test('로컬 API 접근 조건과 허용된 핑 응답',async t=>{
  const {origin,headers,call}=await fixture(t)
  const ping=await fetch(origin+'/api/ping')
  assert.deepEqual(Object.keys(await ping.json()).sort(),['appId','archiveId','buildId','ready'])
  assert.equal(ping.headers.get('cross-origin-resource-policy'),'same-origin')
  assert.equal(ping.headers.get('cache-control'),'no-store')
  assert.equal(ping.headers.get('content-security-policy'),"frame-ancestors 'none'")
  assert.equal(ping.headers.get('access-control-allow-origin'),null)
  assert.equal((await raw(origin,'/api/ping',{Host:'other.local'})).code,'HOST_DENIED')
  const other='http://127.0.0.1:43220'
  for (const path of ['index','trips/'+uuid(),'history/trips/'+uuid(),'drafts','trash','conflicts/trips/'+uuid(),
    'media/'+digest(png)+'/original','settings','keys']) {
    for (const site of ['','same-site','cross-site','none']) {
      const denied=await raw(origin,'/api/'+path,site?{'Sec-Fetch-Site':site}:{})
      assert.deepEqual(denied,{status:403,code:'ORIGIN_DENIED'})
    }
  }
  for (const [method,path] of [['POST','media'],['PUT','settings'],['PUT','keys/serpapi'],
    ['DELETE','trips/'+uuid()],['POST','maintenance/init-archive'],['POST','maintenance/open-archive']]) {
    for (const bad of [{...headers,Origin:other},{...headers,Origin:'null'},{...headers,Origin:''}])
      assert.equal((await raw(origin,'/api/'+path,bad,method)).code,'ORIGIN_DENIED')
    const missing={'Sec-Fetch-Site':'same-origin',Origin:origin}
    assert.equal((await raw(origin,'/api/'+path,missing,method)).code,'HEADER_DENIED')
    assert.deepEqual(await raw(origin,'/api/'+path,{...headers,'X-Travel-Client':'old'},method),
      {status:409,code:'BUILD_MISMATCH'})
  }
  assert.deepEqual((await call('index')).issues,[])
  assert.equal((await call('flights/search','POST',{},424)).code,'KEY_MISSING')
  assert.equal((await call('maintenance/open-archive','POST',{path:'other'},422)).code,'VALIDATION_FAILED')
})

test('원본 식별·크기·해시·중복, 파생본 규격 및 경로 이탈 방지',async t=>{
  const {call,origin,archive,headers,root}=await fixture(t)
  const hash=digest(png)
  const upload=(bytes:Buffer,status:number,mime='image/png')=>call('media','POST',bytes,status,mime)
  assert.equal((await upload(png,415,'image/jpeg')).code,'UNSUPPORTED_MEDIA')
  assert.equal((await upload(Buffer.from('fake.jpg'),415,'image/jpeg')).code,'UNSUPPORTED_MEDIA')
  assert.equal((await upload(png.subarray(0,32),415)).code,'UNSUPPORTED_MEDIA')
  const corrupted=Buffer.from(png)
  corrupted[43]^=1
  assert.equal((await upload(corrupted,415)).code,'UNSUPPORTED_MEDIA')
  const large=Buffer.from(png)
  large.writeUInt32BE(8001,16);large.writeUInt32BE(8000,20)
  assert.equal((await upload(large,413)).code,'TOO_LARGE')
  const oversize={...headers,'Content-Type':'image/png','Content-Length':String(maxImageBytes+1)}
  assert.equal((await raw(origin,'/api/media',oversize,'POST')).status,413)
  const streamed=await raw(origin,'/api/media',{...headers,'Content-Type':'image/png','Transfer-Encoding':'chunked'},
    'POST',Buffer.alloc(maxImageBytes+1))
  assert.equal(streamed.status,413)
  const first=await upload(png,201)
  assert.deepEqual(first,{hash,bytes:png.length,mime:'image/png',reused:false})
  assert.equal((await upload(png,200)).reused,true)
  assert.deepEqual(await fs.readdir(join(archive,'media',hash.slice(0,2))),[hash+'.png'])
  assert.equal((await call('media/'+hash+'/view','GET',undefined,404)).code,'DERIVATIVE_MISSING')
  assert.equal((await call('media/'+hash+'/thumb?version=1','PUT',png,415,'image/png')).code,'UNSUPPORTED_MEDIA')
  assert.equal((await call('media/'+hash+'/thumb?version=2','PUT',png,422,'image/webp')).code,'VALIDATION_FAILED')
  for(const path of ['/api/media/..%2F..%2Fsettings.json/original','/api/trips/%2e%2e','/api/media/'+hash+'/..%5Ckeys']) {
    assert.equal((await raw(origin,path,headers)).status,422)
  }
  const outside=join(root,'outside')
  await fs.mkdir(outside)
  await fs.rmdir(join(archive,'trips'))
  await fs.symlink(outside,join(archive,'trips'),'junction')
  const data=trip()
  assert.equal((await call('trips/'+data.id,'PUT',{base:null,data},503)).code,'ARCHIVE_UNAVAILABLE')
  assert.deepEqual(await fs.readdir(outside),[])
})

test('브라우저 언어 목록에서 지역·문자를 무시하고 첫 지원 언어를 고른다',()=>{
  for(const [tags,locale] of [
    [['ko','en','en-US'],'ko-KR'],[['en-GB','fr-FR'],'en-US'],[['de-DE','ja'],'ja-JP'],
    [['zh-TW','ko'],'zh-CN'],[['zh-Hant-HK'],'zh-CN'],[['FR-ca','es'],'fr-FR'],
    [['pt-BR','es-419','ko'],'es-ES'],[['de','it-IT'],'en-US'],[[],'en-US']
  ] as const) assert.equal(preferredLocale(tags),locale)
})

test('설정 클라이언트는 언어 목록 대신 선택한 로캘 하나와 켠 동작 줄이기만 보낸다',async t=>{
  const {origin,local}=await fixture(t)
  const send=globalThis.fetch, paths:string[]=[]
  let reduce=false
  const languages=['de-DE','zh-TW','ko']
  const browser={navigator:{languages},matchMedia:(query:string)=>({matches:reduce && query==='(prefers-reduced-motion: reduce)'})}
  for(const [name,value] of Object.entries(browser)){
    const original=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{configurable:true,value})
    t.after(()=>{
      if(original) Object.defineProperty(globalThis,name,original)
      else Reflect.deleteProperty(globalThis,name)
    })
  }
  t.mock.method(globalThis,'fetch',(path:string,init:RequestInit)=>{
    paths.push(path)
    return send(origin+path,{...init,headers:{...init.headers,Origin:origin,'Sec-Fetch-Site':'same-origin'}})
  })
  const first=await client.settings.get()
  assert.ok(first.ok)
  assert.equal(first.data.data.locale,'zh-CN')
  assert.equal(first.data.data.reduceMotion,false)
  assert.equal(first.data.hash,digest(await fs.readFile(join(local,'settings.json'))))
  languages.splice(0,languages.length,'it-IT')
  reduce=true
  const second=await client.settings.get()
  assert.ok(second.ok)
  assert.deepEqual(second.data,first.data)
  assert.deepEqual(paths,['/api/settings?locale=zh-CN','/api/settings?locale=en-US&reduceMotion=1'])
})

test('첫 설정 GET은 언어와 동작 줄이기를 저장하고 이후 GET은 기존 파일을 유지한다',async t=>{
  async function firstRead(query:string,locale:string){
    const {call,local}=await fixture(t)
    const file=join(local,'settings.json')
    await assert.rejects(fs.stat(file),{code:'ENOENT'})
    const first=await call('settings'+query)
    assert.equal(first.data.locale,locale,query)
    assert.equal(first.data.reduceMotion,false)
    assert.equal(first.rev,1)
    const raw=await fs.readFile(file)
    assert.deepEqual(first,{...JSON.parse(raw.toString('utf8')),hash:digest(raw)})
    const next=locale==='en-US'?'ko-KR':'en-US'
    assert.deepEqual(await call('settings?locale='+next+'&reduceMotion=1'),first)
    assert.deepEqual(await fs.readFile(file),raw)
  }
  for(const locale of ['ko-KR','en-US','ja-JP','zh-CN','fr-FR','es-ES']){
    await firstRead('?locale='+locale,locale)
  }
  for(const query of ['','?locale=','?locale=de-DE','?locale=ko','?locale=zh-TW','?locale=fr-fr','?locale=fr-FR&locale=es-ES','?reduceMotion=0']){
    await firstRead(query,'en-US')
  }
})

test('서버 내부의 설정 읽기는 파일을 만들지 않고 화면의 첫 언어 선택을 막지 않는다',async t=>{
  const {call,local}=await fixture(t)
  const keys=new Keys(local)
  assert.equal((await settings(keys)).data.offline,false)
  await assert.rejects(fs.stat(join(local,'settings.json')),{code:'ENOENT'})
  const first=await call('settings?locale=fr-FR&reduceMotion=1')
  assert.equal(first.data.locale,'fr-FR')
  assert.equal(first.data.reduceMotion,true)
  assert.equal(first.hash,digest(await fs.readFile(join(local,'settings.json'))))
  assert.deepEqual(await settings(keys),first)
})

test('설정의 첫 수정은 GET으로 생성한 파일의 버전을 확인하고 오래된 판을 거절한다',async t=>{
  const {call,local}=await fixture(t)
  const ko=await call('settings?locale=ko-KR')
  const en=await call('settings?locale=en-US')
  assert.deepEqual(en,ko)
  const save={base:version(ko),data:{...ko.data,theme:'light'}}
  for(const base of [{...save.base,rev:99},{...save.base,hash:digest('invalid')}]){
    assert.equal((await call('settings','PUT',{...save,base},409)).code,'REV_CONFLICT')
  }
  assert.equal(ko.hash,digest(await fs.readFile(join(local,'settings.json'))))
  const saved=await call('settings','PUT',save)
  assert.equal(saved.rev,2)
  const raw=await fs.readFile(join(local,'settings.json'))
  assert.equal(saved.hash,digest(raw))
  assert.equal(saved.data.locale,'ko-KR')
  assert.equal((await call('settings','PUT',{base:version(en),data:en.data},409)).code,'REV_CONFLICT')
  assert.deepEqual(await call('settings?locale=en-US&reduceMotion=1'),saved)
  assert.deepEqual(await fs.readFile(join(local,'settings.json')),raw)
})

test('설정의 기본값과 버전 충돌, 희망·목표 저장과 삭제',async t=>{
  const {call}=await fixture(t)
  const first=await call('settings?locale=ko-KR&reduceMotion=1')
  assert.deepEqual(first.data,{homeAirport:'ICN',currency:'KRW',passportCountry:'KR',locale:'ko-KR',glassTransparency:80,projection:'mercator',
    reduceMotion:true,offline:false,autoHistoryWeather:false,rememberKeys:true,theme:'dark'})
  const settings={base:version(first),data:{...first.data,offline:true}}
  assert.equal((await call('settings','PUT',settings)).data.offline,true)
  assert.equal((await call('settings','PUT',settings,409)).code,'REV_CONFLICT')
  const wish={id:uuid(),title:'바다',months:[9],reason:'',priority:'normal',airports:['ICN']}
  const goal={id:uuid(),title:'가 보기',metric:'wishes',wishIds:[wish.id],target:1}
  for (const [kind,data] of [['wishes',wish],['goals',goal]] as const) {
    const path=kind+'/'+data.id
    const saved=await call(path,'PUT',{base:null,data},201)
    assert.deepEqual((await call(path)).data,data)
    assert.deepEqual((await call('index'))[kind][0].data,data)
    await call(path,'DELETE',{base:version(saved)})
    assert.deepEqual((await call('index'))[kind],[])
  }
})

test('기존 설정은 누락된 언어·투명도만 보완하고 원본 바이트 해시와 rev로 첫 저장을 검증한다',async t=>{
  const {call,local}=await fixture(t)
  const first=await call('settings?reduceMotion=1')
  const file=join(local,'settings.json')
  const {hash, data:{locale,glassTransparency,...legacy},...meta}=first
  const old={...meta,rev:7,data:legacy}
  const raw=JSON.stringify(old)+'\r\n'
  await fs.writeFile(file,raw)
  const got=await call('settings?locale=en-US')
  assert.deepEqual(got,{...old,hash:digest(raw),data:{...legacy,locale:'ko-KR',glassTransparency:80}})
  assert.equal(await fs.readFile(file,'utf8'),raw)
  const data={...got.data,locale:'fr-FR',glassTransparency:0}
  for (const base of [{...version(got),rev:6},{...version(got),hash:digest(JSON.stringify(old))}]) {
    assert.equal((await call('settings','PUT',{base,data},409)).code,'REV_CONFLICT')
    assert.equal(await fs.readFile(file,'utf8'),raw)
  }
  const saved=await call('settings','PUT',{base:version(got),data})
  assert.equal(saved.schemaVersion,1)
  assert.equal(saved.rev,8)
  assert.deepEqual(saved.data,data)
  assert.equal(saved.hash,digest(await fs.readFile(file)))
  assert.deepEqual(await call('settings'),saved)
})

test('설정의 여섯 로캘과 0~100 정수 투명도만 허용하고 잘못된 파일을 덮지 않는다',async t=>{
  const {call,local}=await fixture(t)
  const first=await call('settings')
  const {hash,...doc}=first
  const file=join(local,'settings.json')
  for (const locale of ['ko-KR','en-US','ja-JP','zh-CN','fr-FR','es-ES'] as const) {
    const parsed=settingsSchema.parse({...doc.data,locale,glassTransparency:100})
    assert.equal(languageOf(parsed.locale),locale.slice(0,2))
    assert.equal(parsed.glassTransparency,100)
    const {glassTransparency,...old}=parsed
    assert.deepEqual(settingsSchema.parse(old),{...old,glassTransparency:80})
  }
  const invalid=[{locale:'zh-TW'},{locale:null},{language:'es'},...[-1,101,0.5,'80',null].map(glassTransparency=>({glassTransparency}))]
  for (const patch of invalid) {
    const data={...doc.data,...patch}
    assert.equal((await call('settings','PUT',{base:version(first),data},422)).code,'VALIDATION_FAILED')
  }
  assert.deepEqual(await call('settings'),first)
  for (const patch of invalid) {
    const raw=JSON.stringify({...doc,data:{...doc.data,...patch}})
    await fs.writeFile(file,raw)
    assert.equal((await call('settings','GET',undefined,422)).code,'VALIDATION_FAILED')
    assert.equal(await fs.readFile(file,'utf8'),raw)
  }
})

test('자료 폴더 열기는 고정한 임시 폴더만 탐색기에 전달한다',async t=>{
  const {call,archive}=await fixture(t)
  const launches: string[][]=[]
  const stub=t.mock.method(childProcess,'spawn',(exe:string,args:string[])=>{
    launches.push([exe,...args])
    const child=Object.assign(new EventEmitter(),{unref(){}})
    queueMicrotask(()=>child.emit('spawn'))
    return child
  })
  syncBuiltinESMExports()
  try {
    assert.deepEqual(await call('maintenance/open-archive','POST'),{opened:true})
    assert.deepEqual(launches,[[join(process.env.SystemRoot!,'explorer.exe'),archive]])
  } finally {
    stub.mock.restore()
    syncBuiltinESMExports()
  }
})

// Search only for the freshly generated canary. Never log file contents or the canary.
async function countCleanFiles(root:string,canary:Buffer):Promise<number> {
  let n = 0
  for (const entry of await fs.readdir(root,{withFileTypes:true})) {
    if (root===process.cwd() && /^(archive|promo|docs|README.*\.md)$/i.test(entry.name)) continue
    const path=join(root,entry.name)
    if (entry.isSymbolicLink()) continue
    if (entry.isDirectory()) n+=await countCleanFiles(path,canary)
    else if (entry.isFile()) {
      let tail=Buffer.alloc(0)
      try {
        for await (const chunk of createReadStream(path)) {
          const data=Buffer.concat([tail,chunk])
          assert.equal(data.includes(canary),false,'Plaintext canary found in '+entry.name)
          tail=Buffer.from(data.subarray(1-canary.length))
        }
        n++
      } catch (e) { if ((e as NodeJS.ErrnoException).code!=='ENOENT') throw e }
    }
  }
  return n
}
test('DPAPI CurrentUser 실호출, 로컬 암호문·재기동·삭제·평문 검색',async t=>{
  const first=await fixture(t)
  const canary=randomBytes(32).toString('hex')
  const logs:string[]=[]
  for (const method of ['info','log','warn','error'] as const)
    t.mock.method(console,method,(...args:unknown[])=>{logs.push(JSON.stringify(args))})
  const path='keys/serpapi'
  const state=await first.call(path,'PUT',{key:canary})
  assert.deepEqual(state,{registered:true,validation:'unchecked',storage:'dpapi'})
  const encrypted=join(first.local,'keys','serpapi.dpapi')
  assert.ok(encrypted.startsWith(resolve(process.env.LOCALAPPDATA!,'TravelAtlas/dev/app')))
  assert.equal((await fs.readFile(encrypted)).includes(Buffer.from(canary)),false)
  assert.equal(JSON.stringify(await first.call('keys')).includes(canary),false)
  await first.close()
  const restarted=await fixture(t,first.root)
  assert.deepEqual((await restarted.call('keys')).serpapi,state)
  assert.equal((await new Keys(first.local).value('serpapi'))===canary,true)
  const files=await countCleanFiles(process.cwd(),Buffer.from(canary))
  const localFiles=await countCleanFiles(first.root,Buffer.from(canary))
  t.diagnostic('평문 없음 · 프로젝트 '+files+'개 파일, 임시 자료와 키 '+localFiles+'개 파일')
  assert.ok(files>0 && localFiles>=2)
  const cache=join(first.local,'api','serpapi')
  await fs.mkdir(cache,{recursive:true})
  await fs.writeFile(join(cache,'fare.json'),'{}')
  assert.equal((await restarted.call(path,'DELETE')).registered,false)
  assert.deepEqual(await fs.readdir(cache),[])
  await assert.rejects(fs.stat(encrypted),{code:'ENOENT'})
  assert.equal((await new Keys(first.local).value('serpapi')),undefined)
  await restarted.call(path,'PUT',{key:canary,remember:true})
  assert.equal((await restarted.call(path,'PUT',{key:canary,remember:false})).storage,'memory')
  await assert.rejects(fs.stat(encrypted),{code:'ENOENT'})
  assert.equal((await new Keys(first.local).value('serpapi')),undefined)
  assert.equal(logs.join('').includes(canary),false)
})

test('이 PC에 기억을 끄면 두 암호문이 사라지고 현재 실행에서만 키를 계속 사용한다',async t=>{
  const first=await fixture(t)
  const providers=['serpapi','travelAlarm'] as const
  const keys={serpapi:uuid(),travelAlarm:uuid()}
  const folder=join(first.local,'keys')
  for(const p of providers) {
    const state=await first.call('keys/'+p,'PUT',{key:keys[p],remember:true})
    assert.equal(state.storage,'dpapi')
  }
  await first.close()
  // Neither key has been read in this process yet. Disabling must load them before removal.
  const api=await fixture(t,first.root)
  const settings=await api.call('settings')
  const change={base:version(settings),data:{...settings.data,rememberKeys:false}}
  const bad={...change,base:{...change.base,rev:settings.rev+1}}
  assert.equal((await api.call('settings','PUT',bad,409)).code,'REV_CONFLICT')
  assert.equal((await fs.readdir(folder)).length,2)
  const off=await api.call('settings','PUT',change)
  assert.equal(off.data.rememberKeys,false)
  assert.deepEqual(await fs.readdir(folder),[])
  const states=await api.call('keys')
  for(const p of providers) assert.deepEqual(states[p],{registered:true,validation:'unchecked',storage:'memory'})
  const real=globalThis.fetch
  const used:boolean[]=[]
  t.mock.method(globalThis,'fetch',async (input:string|URL,init:RequestInit)=>{
    const url=new URL(input)
    if (url.origin===api.origin) return real(input,init)
    if (url.hostname==='serpapi.com') {
      used.push(url.searchParams.get('api_key')===keys.serpapi)
      return Response.json({total_searches_left:1})
    }
    used.push(url.hostname==='apis.data.go.kr' && url.searchParams.get('serviceKey')===keys.travelAlarm)
    return Response.json({resultCode:'00',data:[]})
  })
  await api.call('flights/quota','POST')
  await api.call('alerts','POST',{region:'JP'})
  assert.deepEqual(used,[true,true])
  // A stale second window must not re-enable persistence. Turning the switch on only affects future registrations.
  assert.equal((await api.call('keys/serpapi','PUT',{key:uuid(),remember:true})).storage,'memory')
  await api.call('settings','PUT',{base:version(off),data:settings.data})
  assert.deepEqual(await fs.readdir(folder),[])
  assert.equal((await api.call('keys')).travelAlarm.storage,'memory')
  await api.close()
  t.mock.restoreAll()
  const next=await fixture(t,first.root)
  for(const p of providers) assert.equal((await next.call('keys'))[p].registered,false)
  assert.equal((await next.call('keys/serpapi','PUT',{key:uuid()})).storage,'dpapi')
})

test('암호문 제거 실패는 설정 변경을 막고 재시도 후 메모리 키를 유지한다',async t=>{
  const api=await fixture(t)
  const settings=await api.call('settings')
  const change={base:version(settings),data:{...settings.data,rememberKeys:false}}
  const encrypted=join(api.local,'keys','serpapi.dpapi')
  assert.equal((await api.call('keys/serpapi','PUT',{key:uuid()})).storage,'dpapi')
  const unlink=fs.unlink
  const lock=t.mock.method(fs,'unlink',async (path:Parameters<typeof unlink>[0])=>{
    if (path===encrypted) throw Object.assign(new Error('busy'),{code:'EBUSY'})
    return unlink(path)
  })
  assert.equal((await api.call('settings','PUT',change,503)).code,'FILE_LOCKED')
  assert.equal((await api.call('settings')).data.rememberKeys,true)
  assert.equal((await api.call('keys')).serpapi.storage,'dpapi')
  lock.mock.restore()
  assert.equal((await api.call('settings','PUT',change)).data.rememberKeys,false)
  assert.deepEqual((await api.call('keys')).serpapi,{registered:true,storage:'memory',validation:'unchecked'})
  await assert.rejects(fs.stat(encrypted),{code:'ENOENT'})
})

test('키 보호 실패는 이번 실행에서만 유지하고 상태에 경고를 포함한다',async t=>{
  const {call,local}=await fixture(t)
  const systemRoot=process.env.SystemRoot!
  try {
    process.env.SystemRoot=local
    const state=await call('keys/travelAlarm','PUT',{key:randomBytes(32).toString('hex'),remember:true})
    assert.equal(state.storage,'memory')
    assert.match(state.warning,/이번 실행/)
    assert.equal(state.warningDetail.messageId,'key.memoryOnly')
    assert.equal((await call('keys')).travelAlarm.registered,true)
  } finally { process.env.SystemRoot=systemRoot }
  assert.equal((await new Keys(local).list()).travelAlarm.registered,false)
})
