import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import fs from 'node:fs/promises'
import { join } from 'node:path'
import { fixture, version, uuid } from './http.ts'
import { climateYears } from '../../server/services.ts'
import { compareLocalTimes, daylightMinutes, holidayWindows } from '../../shared/planning.ts'
import type { Holiday } from '../../shared/api.ts'

const point={lat:37.56,lng:126.98}
const fare={origin:'ICN',destination:'KIX',adults:1,cabin:'economy',directOnly:true,currency:'KRW',tripType:'roundTrip',mode:'search'}
const search={...fare,outbound:'2027-02-01',returnDate:'2027-02-04'}
const calendar={...fare,start:'2027-01-01',end:'2027-07-19',roundTripDays:3}
const explore={origin:'ICN',currency:'KRW',mode:'search'}
const query:Record<string,unknown>={
  'flights/quota':undefined,'flights/search':search,'flights/calendar':calendar,'flights/explore':explore,
  'geo/search':{query:'서울'},'weather/forecast':{point,start:'2027-01-02',end:'2027-01-03'},
  'weather/history':{point,day:'2023-05-01'},'weather/climate':{point},'fx/rates':{base:'KRW',quotes:['JPY']},
  holidays:{region:'KR',year:2027},'wiki/nearby':{point,language:'ko'},'wiki/summary':{title:'서울',language:'ko'},alerts:{region:'JP'}
}
const daily={time:[],temperature_2m_min:[],temperature_2m_max:[],precipitation_sum:[],sunrise:[],sunset:[]}
// https://serpapi.com/api-status-and-error-codes — successful searches can have no results.
const noResults={search_metadata:{status:'Success'},error:"Google hasn't returned any results for this query."}
const empty:Record<string,unknown>={
  'flights/search':noResults,'flights/calendar':noResults,'flights/explore':noResults,
  'geo/search':{generationtime_ms:1},'weather/forecast':{timezone:'Asia/Seoul',daily},
  'weather/history':{timezone:'Asia/Seoul',daily},'weather/climate':{timezone:'Asia/Seoul',daily:{...daily,temperature_2m_mean:[]}},
  'fx/rates':[],holidays:[],'wiki/nearby':{query:{geosearch:[]}},alerts:{resultCode:'00',data:[]}
}
const secret=uuid()
async function mockApi(t:TestContext) {
  const api=await fixture(t)
  const real=globalThis.fetch
  const origins=new Set([api.origin])
  const calls:URL[]=[]
  let provide:(url:URL)=>Response|Promise<Response>=()=>Response.json({})
  // The real transport is reachable only for this isolated loopback server.
  t.mock.method(globalThis,'fetch',async (input:string|URL,init:RequestInit)=>{
    const url=new URL(input)
    if(origins.has(url.origin)) return real(input,init)
    assert.equal(url.protocol,'https:')
    assert.equal(init.redirect,'error')
    assert.ok(init.signal)
    calls.push(url)
    return provide(url)
  })
  const register=async()=>{for(const provider of ['serpapi','travelAlarm']) await api.call('keys/'+provider,'PUT',{key:secret,remember:false})}
  return {...api,origins,calls,register,set(fn:typeof provide){provide=fn},async result(path:string,input=query[path]){
    const res=await api.http(path,'POST',input)
    const json=await res.json()
    assert.ok(!JSON.stringify(json).includes(secret))
    return {...json,http:res.status}
  }}
}
test('지오코딩과 위키만 조회 언어를 전송하고 요청·캐시·메타를 그 언어로 구분한다',async t=>{
  const api=await mockApi(t)
  for(const route of ['geo/search','wiki/nearby','wiki/summary']){
    api.set(()=>Response.json(route==='wiki/summary'?{title:'Osaka'}:empty[route]))
    for(const language of ['ko','en','ja','zh','fr','es']){
      const input={...query[route] as object,language}, before=api.calls.length
      const a=await api.result(route,input), b=await api.result(route,input)
      assert.equal(a.http,200)
      assert.equal(a.meta.language,language)
      assert.equal(b.meta.language,language)
      assert.equal(a.meta.cached,false)
      assert.equal(b.meta.cached,true)
      assert.equal(api.calls.length,before+1)
      const url=api.calls.at(-1)!
      if(route==='geo/search') assert.equal(url.searchParams.get('language'),language)
      else assert.equal(url.host,language+'.wikipedia.org')
    }
    const count=api.calls.length
    const denied=await api.result(route,{...query[route] as object,language:'bad.example'})
    assert.equal(denied.error.detail.messageId,'provider.invalidQuery')
    assert.equal(api.calls.length,count)
  }
  assert.equal((await api.result('geo/search')).meta.cached,true)
  const set=await api.call('settings')
  const count=api.calls.length
  await api.call('settings','PUT',{base:version(set),data:{...set.data,locale:'ja-JP'}})
  assert.equal(api.calls.length,count)
  for(const route of ['holidays','weather/forecast','fx/rates','flights/search']){
    if(route==='flights/search') await api.register()
    api.set(()=>Response.json(empty[route]))
    const got=await api.result(route)
    assert.equal(got.http,200)
    assert.equal('language' in got.meta,false)
    const params=api.calls.at(-1)!.searchParams
    assert.equal(params.has('language'),false)
    if(route==='flights/search'){
      assert.equal(params.get('hl'),'ko')
      assert.equal(params.get('gl'),'kr')
      assert.equal(got.meta.detail.messageId,'source.flights')
    }
    if(route==='holidays') assert.equal(got.meta.warningDetail.messageId,'holidays.incomplete')
  }
})

test('모든 연동의 접근 경계, 키 누락과 오프라인 우선, 외부 요청 0건',async t=>{
  const api=await mockApi(t)
  for (const path of Object.keys(query)) {
    const r=await fetch(api.origin+'/api/'+path,{method:'POST',headers:{...api.headers,'Sec-Fetch-Site':'same-site'}})
    assert.equal(r.status,403)
    if (path.startsWith('flights') || path==='alerts') {
      const r=await api.result(path)
      assert.equal(r.http,424)
      assert.equal(r.error.code,'KEY_MISSING')
      assert.equal(r.error.detail.messageId,'key.missing')
    }
  }
  const current=await api.call('settings')
  await api.call('settings','PUT',{base:version(current),data:{...current.data,offline:true}})
  for (const path of Object.keys(query)) assert.equal((await api.call(path,'POST',query[path],503)).code,'OFFLINE')
  assert.equal(api.calls.length,0)
})

for (const path of Object.keys(query)) test('상태·빈 응답·조회 시각·캐시 '+path,async t=>{
  const api=await mockApi(t)
  await api.register()
  const keyed=path.startsWith('flights/') || path==='alerts'
  if (keyed) {
    api.set(()=>Response.json({error:secret},{status:401}))
    assert.equal((await api.call(path,'POST',query[path],424)).code,'KEY_INVALID')
    assert.equal((await api.call('keys'))[path==='alerts'?'travelAlarm':'serpapi'].validation,'invalid')
  }
  api.set(()=>Response.json({error:secret},{status:429,headers:{'Retry-After':'5'}}))
  const limit=await api.call(path,'POST',query[path],429)
  assert.equal(limit.code,keyed?'QUOTA_EXCEEDED':'RATE_LIMITED')
  assert.equal(limit.detail.messageId,keyed?'provider.quotaExceeded':'provider.rateLimited')
  assert.equal(limit.retryAfterSec,5)
  api.set(()=>new Response(secret,{status:500}))
  assert.equal((await api.call(path,'POST',query[path],502)).code,'PROVIDER_ERROR')
  if(path==='weather/climate') t.mock.timers.enable({apis:['Date'],now:Date.now()+61000})
  api.set(()=>{throw new DOMException(secret,'TimeoutError')})
  assert.equal((await api.call(path,'POST',query[path],504)).code,'TIMEOUT')
  api.set(()=>Response.json({oops:secret}))
  if (path==='weather/climate') {
    // Long requests have already consumed the per-minute budget. Advance the test clock.
    t.mock.timers.tick(61000)
  }
  assert.equal((await api.call(path,'POST',query[path],502)).code,'BAD_RESPONSE')
  const isList=path in empty
  const value=isList?empty[path]:path==='wiki/summary'?{title:'서울'}:{
    account_email:secret,api_key:secret,searches_per_month:250,total_searches_left:37,plan_searches_left:32,
    this_hour_searches:9,account_rate_limit_per_hour:50,plan_renewal_date:'2027-01-02'}
  api.set(async()=>{await wait(30);return Response.json(value)})
  const n=api.calls.length
  const [a,b]=await Promise.all([api.result(path),api.result(path)])
  assert.equal(a.http,200)
  assert.equal(a.status,isList?'empty':'ok')
  assert.equal(b.meta.fetchedAt,a.meta.fetchedAt)
  const cached=await api.result(path)
  assert.equal(api.calls.length,n+1)
  assert.equal(cached.meta.cached,true)
  assert.equal(cached.meta.fetchedAt,a.meta.fetchedAt)
  if (path==='holidays') assert.equal(a.meta.warning,'임시공휴일·선거일은 포함되지 않을 수 있음')
  if (path==='flights/quota') assert.deepEqual([a.data.monthlyLimit,a.data.totalLeft,a.data.hourUsed,a.data.hourlyLimit],[250,37,9,50])
})

function flight(price:number,returning=false) {
  const [from,to,date]=returning?['KIX','ICN','2027-02-04']:['ICN','KIX','2027-02-01']
  return {type:'Round trip',price,departure_token:secret,flights:[{
    departure_airport:{id:from,time:date+' 10:00'},arrival_airport:{id:to,time:date+' 13:00'},
    airline:'fixture',travel_class:'Economy',flight_number:'XX 1',duration:180
  }]}
}
test('출발편 비교 범위·최저가와 귀국편 선택, 호출 예고·캐시 조건·키 교체',async t=>{
  const api=await mockApi(t)
  await api.register()
  const path='flights/search'
  const peek={...search,mode:'cacheOnly'}
  const mismatch=flight(1)
  mismatch.flights[0].arrival_airport.id='HND'
  const wrongDay=flight(2)
  wrongDay.flights[0].departure_airport.time='2027-02-02 14:00'
  const wrongCabin=flight(3)
  wrongCabin.flights[0].travel_class='Business'
  const indirect=flight(4)
  indirect.flights=[{...indirect.flights[0],arrival_airport:{id:'GMP',time:'2027-02-01 11:00'}},
    {...indirect.flights[0],departure_airport:{id:'GMP',time:'2027-02-01 12:00'}}]
  api.set(url=>Response.json(url.searchParams.has('departure_token')?{other_flights:[flight(200,true)]}:{
    search_parameters:{departure_id:'ICN',arrival_id:'KIX',currency:'KRW'},
    best_flights:[flight(300)],other_flights:[flight(180),mismatch,wrongDay,wrongCabin,indirect,
      {...flight(5),taxes_included:false},{...flight(6),passenger_count:2},{...flight(7),currency:'USD'},
      {...flight(8),type:'unknown'},flight(0)]
  }))
  assert.deepEqual((await api.result(path,peek)).data,{needsSearch:true,maxCalls:1})
  assert.equal((await api.result(path,{...search,maxCalls:0})).error.code,'QUOTE_CHANGED')
  assert.equal(api.calls.length,0)
  const first=await api.result(path)
  assert.deepEqual(first.data.lowest,{amount:'180',currency:'KRW'})
  assert.equal(first.data.comparableCount,2)
  assert.equal(first.data.offers[0].basis,'roundTripEstimate')
  assert.equal(first.data.offers.at(-2).basis,'unknown')
  assert.equal(first.data.offers.at(-1).price,undefined)
  const choiceId=first.data.offers[1].choiceId
  assert.ok(choiceId)
  assert.equal((await api.result(path,peek)).meta.cached,true)
  assert.equal((await api.result(path,{...peek,directOnly:false})).data.needsSearch,true)
  assert.equal((await api.result(path,{...search,choiceId,adults:2})).error.code,'QUOTE_CHANGED')
  assert.equal(api.calls.length,1)
  const returned=await api.result(path,{...search,choiceId})
  assert.equal(returned.data.offers[0].basis,'roundTripTotal')
  assert.equal(returned.data.offers[0].legs.length,2)
  assert.equal(returned.data.lowest.amount,'200')
  assert.equal(api.calls.length,2)
  assert.equal(api.calls[1].searchParams.get('departure_token')===secret,true)
  await api.result(path,{...search,mode:'refresh'})
  assert.equal(api.calls[2].searchParams.get('no_cache'),'true')
  await api.call('keys/serpapi','PUT',{key:uuid(),remember:false})
  assert.equal((await api.result(path,peek)).data.needsSearch,true)
  assert.equal((await api.result(path,{...search,choiceId})).error.code,'QUOTE_CHANGED')
  assert.equal(api.calls.length,3)
  assert.equal((await fs.readdir(api.local)).includes('api'),false)
})

test('편도·200일 달력과 추천 여행지에서 숙박가 제외, 남은 한도 확인',async t=>{
  const api=await mockApi(t)
  await api.register()
  const oneWay={...search,tripType:'oneWay',returnDate:undefined}
  api.set(()=>Response.json({best_flights:[{...flight(75),type:'One way'}]}))
  assert.equal((await api.result('flights/search',oneWay)).data.offers[0].basis,'oneWay')
  assert.equal(api.calls[0].searchParams.get('type'),'2')
  assert.equal(api.calls[0].searchParams.has('return_date'),false)
  api.set(()=>Response.json({prices:[{outbound_date:'2027-01-03',return_date:'2027-01-06',price:50}]}))
  assert.equal((await api.result('flights/calendar',{...calendar,end:'2027-07-20'})).http,422)
  assert.equal((await api.result('flights/calendar',calendar)).data[0].price,50)
  assert.equal(api.calls[1].searchParams.get('round_trip_days'),'3')
  api.set(()=>Response.json({destinations:[{name:'fixture',destination_id:'d1',hotel_price:900},
    {name:'fixture2',destination_id:'d2',flight_price:100,hotel_price:5,destination_airport:{code:'KIX'}}]}))
  const results=(await api.result('flights/explore')).data
  assert.equal(results[0].flightPrice,undefined)
  assert.equal(results[1].flightPrice.amount,'100')
  api.set(()=>Response.json({total_searches_left:0}))
  await api.result('flights/quota')
  assert.equal((await api.result('flights/search',search)).error.code,'QUOTA_EXCEEDED')
  assert.equal(api.calls.length,4)
})
test('ERA5 유효한 달만 평균, 서버 재시작 뒤 기후 캐시',async t=>{
  const api=await mockApi(t)
  const {firstYear}=climateYears()
  const time=Array.from({length:31},(_,i)=>firstYear+'-01-'+String(i+1).padStart(2,'0'))
  api.set(()=>Response.json({timezone:'Asia/Tokyo',daily:{time:[...time,firstYear+'-02-01'],
    temperature_2m_mean:Array(32).fill(12),precipitation_sum:Array(32).fill(3)}}))
  const result=await api.result('weather/climate')
  assert.equal(result.data.months[0].meanMonthlyRainMm,93)
  assert.equal(result.data.months[1].yearsUsed,0)
  assert.equal(result.data.months[1].meanC,undefined)
  assert.equal((await fs.readdir(join(api.local,'climate'))).length,1)
  await api.close()
  const again=await fixture(t,api.root)
  api.origins.add(again.origin)
  const cached=await again.http('weather/climate','POST',query['weather/climate']).then(r=>r.json())
  assert.equal(cached.meta.cached,true)
  assert.equal(api.calls.length,1)
})
test('연휴·징검다리와 시차, DST 전환과 첫날 일몰',()=>{
  const h:Holiday={date:'2027-02-09',name:'시험',national:true,subdivisions:[],types:['Public']}
  const list=holidayWindows([h],1)
  assert.equal(list.length,1)
  assert.deepEqual(list[0].leaveDates,['2027-02-08'])
  assert.equal(list[0].days,4)
  assert.equal(holidayWindows([{...h,national:false}]).length,0)
  assert.equal(compareLocalTimes('2027-01-01T00:00Z','Asia/Seoul','America/New_York').differenceMinutes,-840)
  assert.equal(compareLocalTimes('2027-07-01T00:00Z','Asia/Seoul','America/New_York').differenceMinutes,-780)
  assert.equal(daylightMinutes('2027-03-14 01:30','2027-03-14T18:30','America/New_York'),960)
  assert.equal(daylightMinutes('2027-03-14 02:30','2027-03-14T18:30','America/New_York'),undefined)
  assert.equal(daylightMinutes('2027-11-07 01:30','2027-11-07T16:30','America/New_York'),undefined)
  assert.equal(daylightMinutes('2027-06-01 20:00','2027-06-01T18:30','Asia/Seoul'),0)
})

test('외부 조회가 OS 동작 줄이기 초기값을 선점하지 않는다',async t=>{
  const api=await mockApi(t)
  assert.equal((await api.result('flights/search')).http,424)
  assert.equal((await api.call('settings?reduceMotion=1')).data.reduceMotion,true)
})
for(const [path,input,fixture,seconds] of [
  ['flights/search',search,{best_flights:[flight(75)]},900],
  ['flights/calendar',calendar,{prices:[{outbound_date:'2027-01-03',return_date:'2027-01-06',price:50}]},10800],
  ['flights/explore',explore,{destinations:[{name:'test',destination_id:'a',flight_price:100}]},10800]
] as const) test('운임 재열기는 no-cache에도 메모리 사용, 상한 후 재확인 · '+path,async t=>{
  const api=await mockApi(t)
  await api.register()
  t.mock.timers.enable({apis:['Date'],now:Date.now()})
  api.set(()=>Response.json(fixture,{headers:{'Cache-Control':'private, no-cache, max-age=0'}}))
  const result=await api.result(path)
  assert.equal(result.http,200)
  t.mock.timers.tick(seconds*1000-1)
  const cached=await api.result(path,{...input,mode:'cacheOnly'})
  assert.equal(cached.meta.cached,true)
  assert.equal(cached.meta.fetchedAt,result.meta.fetchedAt)
  assert.deepEqual(cached.data,result.data)
  t.mock.timers.tick(2)
  assert.deepEqual((await api.result(path,{...input,mode:'cacheOnly'})).data,{needsSearch:true,maxCalls:1})
  assert.equal(api.calls.length,1)
})
test('귀국편 400의 만료 토큰만 QUOTE_CHANGED, 다른 오류는 빈 결과로 숨기지 않는다',async t=>{
  const api=await mockApi(t)
  await api.register()
  const path='flights/search'
  api.set(()=>Response.json({best_flights:[flight(150)]}))
  const choiceId=(await api.result(path)).data.offers[0].choiceId
  api.set(()=>Response.json({error:'The departure_token has expired.'},{status:400}))
  assert.equal((await api.result(path,{...search,choiceId})).error.code,'QUOTE_CHANGED')
  for (const [status,payload] of [[400,{error:'invalid parameters'}],[200,{...noResults,search_metadata:{status:'Error'}}],
    [200,{...noResults,error:'Gateway unavailable'}],[400,noResults]] as const) {
    api.set(()=>Response.json(payload,{status}))
    assert.equal((await api.result(path,{...search,choiceId})).error.code,'PROVIDER_ERROR')
  }
})
