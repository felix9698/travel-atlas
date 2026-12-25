import { join } from 'node:path'
import type { Runtime } from '../shared/api.ts'
import { release } from '../shared/version.ts'
import { z } from 'zod'
import type { Provider, Queries, Quota, Result, SourceMeta } from '../shared/api.ts'
import { Fault, atomic, digest, dir, directory, invalid, missing, read, type StaticId } from './io.ts'
import { type Keys, settings } from './settings.ts'
import {
  alerts, badKey, climate, climateYears, forecast, geoSearch, history, holidays, malformed, nearby,
  providerFailure, rateLimit, rates, schemas, summary, type Get
} from './services.ts'
import { calendar, changed, expiredDeparture, explore, flightsSchemas, quota, search, type Choices } from './flights.ts'

type Route=keyof Queries
type Success=Extract<Result<unknown>,{ok:true}> & {meta:SourceMeta}
const all={...schemas,...flightsSchemas}
const timers:Record<Route,number>={
  'flights/quota':300,'flights/search':900,'flights/calendar':10800,'flights/explore':10800,
  'geo/search':86400,'weather/forecast':1800,'weather/history':2592000,'weather/climate':Infinity,
  'fx/rates':86400,holidays:86400,'wiki/nearby':86400,'wiki/summary':86400,alerts:3600
}
const source:Record<Route,[string,string,StaticId?]>={
  'flights/quota':['SerpApi','https://serpapi.com/account-api'],
  'flights/search':['Google Flights 검색 결과(SerpApi 경유)','https://serpapi.com/google-flights-api','source.flights'],
  'flights/calendar':['Google Flights 검색 결과(SerpApi 경유)','https://serpapi.com/google-flights-calendar-api','source.flights'],
  'flights/explore':['Google Flights 검색 결과(SerpApi 경유)','https://serpapi.com/google-travel-explore-api','source.flights'],
  'geo/search':['Open-Meteo · GeoNames · CC BY 4.0','https://open-meteo.com/en/docs/geocoding-api'],
  'weather/forecast':['Open-Meteo · CC BY 4.0','https://open-meteo.com/en/docs'],
  'weather/history':['Open-Meteo · 재분석 추정 · CC BY 4.0','https://open-meteo.com/en/docs/historical-weather-api','source.history'],
  'weather/climate':['Open-Meteo · ERA5 재분석 월평균 가공 · CC BY 4.0','https://open-meteo.com/en/docs/historical-weather-api','source.climate'],
  'fx/rates':['Frankfurter','https://frankfurter.dev/'],holidays:['Nager Holidays','https://nagerholidays.com/'],
  'wiki/nearby':['Wikipedia · CC BY-SA 4.0','https://www.wikipedia.org/'],
  'wiki/summary':['Wikipedia · CC BY-SA 4.0','https://www.wikipedia.org/'],
  alerts:['외교부 해외안전여행','https://www.0404.go.kr/','source.mofa']
}
const hosts=new Set(['serpapi.com','geocoding-api.open-meteo.com','api.open-meteo.com','archive-api.open-meteo.com',
  'api.frankfurter.dev','nagerholidays.com','apis.data.go.kr',...['ko','en','ja','zh','fr','es','de'].map(l=>l+'.wikipedia.org')])
const now=()=>new Date().toISOString()
const cached=(entry:Success):Success=>({...entry,meta:{...entry.meta,cached:true}})
const valid=(entry:Success)=>!entry.meta.expiresAt || Date.parse(entry.meta.expiresAt)>Date.now()
const climateFile=z.object({
  data:z.object({model:z.string(),firstYear:z.int(),lastYear:z.int(),zone:z.string(),
    months:z.array(z.object({month:z.int(),yearsUsed:z.int(),meanC:z.number().optional(),meanMonthlyRainMm:z.number().optional()})).length(12)}),
  fetchedAt:z.iso.datetime(),expiresAt:z.iso.datetime().optional()
})
function network(route:Route,meta:SourceMeta,mac:boolean):Get {
  return async(endpoint,params)=>{
    const url=new URL(endpoint)
    if (!hosts.has(url.hostname) || url.protocol!=='https:' || url.port || url.username || url.password) invalid()
    for (const [k,v] of Object.entries(params)) if (v!==undefined) url.searchParams.set(k,String(v))
    const wiki=route.startsWith('wiki/')
    const ua='TravelAtlas/'+release.split('.').slice(0,2).join('.')+' ('+(mac?'macOS':'Windows')+'; interactive personal travel journal)'
    const signal=AbortSignal.timeout(route.startsWith('flights/') || route==='weather/climate'?30000:10000)
    try {
      const res=await fetch(url,{signal,redirect:'error',headers:{Accept:'application/json','User-Agent':ua,
        ...(wiki?{'Api-User-Agent':ua}:{})}})
      if (res.status===429) rateLimit(route.startsWith('flights/') || route==='alerts',Number(res.headers.get('retry-after'))||undefined)
      if ([401,403].includes(res.status) && (route.startsWith('flights/') || route==='alerts')) badKey()
      if (res.status===408 || res.status===504) throw new Fault(504,'TIMEOUT','공급자 응답 시간이 초과되었습니다.','provider.responseTimeout')
      if (res.status===400 && route==='flights/search' && params.departure_token) {
        const payload=await res.json().catch(()=>null)
        if (expiredDeparture(payload?.error)) changed()
      }
      if (!res.ok) providerFailure()
      const cache=res.headers.get('cache-control')??''
      const cap=/max-age\s*=\s*"?(\d+)/i.exec(cache)
      const seconds=/no-store|no-cache/i.test(cache)?0:cap?Math.max(0,Number(cap[1])-Number(res.headers.get('age')??0)):Infinity
      // Hold only the normalized last paid results in this process for explicit re-opening.
      const fare=route.startsWith('flights/') && route!=='flights/quota'
      let limit=fare ? timers[route] : Math.min(timers[route],seconds)
      if (route==='fx/rates') limit=Math.min(limit,86400-(Date.now()/1000)%86400)
      if (Number.isFinite(limit)) meta.expiresAt=new Date(Date.parse(meta.fetchedAt)+limit*1000).toISOString()
      const text=await res.text()
      if (route==='alerts' && /^\s*</.test(text)) {
        if (/SERVICE_KEY|UNREGISTERED|ACCESS_DENIED|INVALID_KEY/i.test(text)) badKey()
        if (/LIMITED_NUMBER|LIMIT_EXCEEDED/i.test(text)) rateLimit(true)
        providerFailure()
      }
      const json:unknown=JSON.parse(text)
      if (json && typeof json==='object' && 'error' in json && !route.startsWith('flights/')) providerFailure()
      return json
    } catch(e) {
      if (e instanceof Fault) throw e
      if (signal.aborted || (e instanceof Error && ['AbortError','TimeoutError'].includes(e.name)))
        throw new Fault(504,'TIMEOUT','조회 시간이 초과되었습니다. 필요할 때 다시 조회해 주세요.','provider.queryTimeout')
      if (e instanceof SyntaxError) malformed()
      providerFailure()
    }
  }
}

export function externalApi(local:string,keys:Keys,platform:Runtime['platform']) {
  const cache=new Map<string,Success>()
  const pending=new Map<string,Promise<Success>>()
  const choices:Choices=new Map()
  const usage:{at:number,weight:number}[]=[]
  function reserveWeather(route:Route) {
    const now=Date.now()
    while (usage.length && usage[0].at<=now-86400000) usage.shift()
    const years=climateYears()
    const days=(Date.UTC(years.lastYear+1,0,1)-Date.UTC(years.firstYear,0,1))/86400000
    const weight=route==='weather/climate'?Math.ceil(days/14):route==='weather/forecast'?2:1
    for (const [period,max] of [[60000,600],[3600000,5000],[86400000,10000]]) {
      const recent=usage.filter(r=>r.at>now-period)
      if (recent.reduce((n,row)=>n+row.weight,weight)>=max)
        rateLimit(false,Math.ceil((recent[0].at+period-now)/1000))
    }
    usage.push({at:now,weight})
  }
  const epochs={serpapi:0,travelAlarm:0}
  function invalidate(provider:Provider) {
    epochs[provider]++
    if (provider==='serpapi') choices.clear()
    for (const map of [cache,pending]) for(const id of map.keys()) if (id.startsWith(provider+':')) map.delete(id)
  }
  async function run(name:string,body:unknown):Promise<Success> {
    if (!Object.hasOwn(all,name)) missing()
    const route=name as Route
    if ((await settings(keys)).data.offline) throw new Fault(503,'OFFLINE','오프라인 모드에서 외부 조회를 사용할 수 없습니다.','provider.offline')
    const provider=route.startsWith('flights/')?'serpapi':route==='alerts'?'travelAlarm':undefined
    const epoch=provider && epochs[provider]
    const key=provider ? await keys.value(provider) : undefined
    if (provider && !key) throw new Fault(424,'KEY_MISSING','설정에서 API 키를 연결해 주세요.','key.missing')
    const parsed=all[route].safeParse(body??{})
    if (!parsed.success) invalid('조회 조건과 날짜를 확인해 주세요.','provider.invalidQuery')
    const input=parsed.data
    const mode='mode' in input?input.mode:undefined
    const conditions={...input,mode:undefined,maxCalls:undefined,years:route==='weather/climate'?climateYears():undefined}
    const id=(provider??'free')+':'+route+':'+digest(JSON.stringify(conditions))
    const [label,attributionUrl,messageId]=source[route]
    const meta:SourceMeta={source:label,attributionUrl,fetchedAt:now(),cached:false}
    if (messageId) meta.detail={messageId}
    if ('language' in input) meta.language=input.language
    if (route==='holidays' && 'region' in input && input.region==='KR') {
      meta.warning='임시공휴일·선거일은 포함되지 않을 수 있음'
      meta.warningDetail={messageId:'holidays.incomplete'}
    }
    for (const [k,item] of cache) if (!valid(item)) cache.delete(k)
    for (const [k,item] of choices) if (item.expires<=Date.now()) choices.delete(k)
    const old=cache.get(id)
    if (old && mode!=='refresh') return cached(old)
    const inflight=pending.get(id)
    if (inflight) return inflight
    if ('choiceId' in input && input.choiceId && !choices.has(input.choiceId)) changed()
    if (mode==='cacheOnly') return {ok:true,status:'ok',data:{needsSearch:true,maxCalls:1},meta}
    if ('maxCalls' in input && input.maxCalls===0) changed()
    if (mode) {
      const account=[...cache.entries()].find(([k])=>k.startsWith('serpapi:flights/quota:'))?.[1].data as Quota|undefined
      if (account && ((account.totalLeft??account.planLeft)===0 ||
          (account.hourlyLimit!==undefined && (account.hourUsed??0)>=account.hourlyLimit))) rateLimit(true)
    }
    async function load():Promise<Success> {
      const file=id.split(':').at(-1)!+'.json'
      if (route==='weather/climate') {
        const folder=await directory(local,['climate'])
        if (folder) {
          try {
            const raw=await read(join(folder,file))
            if (raw) {
              const saved=climateFile.parse(JSON.parse(raw.toString('utf8')))
              const entry:Success={ok:true,status:'ok',data:saved.data,meta:{...meta,cached:true,fetchedAt:saved.fetchedAt,expiresAt:saved.expiresAt}}
              if (valid(entry)) return entry
            }
          } catch { /* A malformed derived cache can be recreated. */ }
        }
      }
      if (route==='geo/search'||route.startsWith('weather/')) reserveWeather(route)
      const get=network(route,meta,platform==='macos')
      let data:Queries[Route][1]
      switch(route) {
        case 'geo/search': data=await geoSearch(get,input); break
        case 'weather/forecast': data=await forecast(get,input); break
        case 'weather/history': data=await history(get,input); break
        case 'weather/climate': data=await climate(get,input); break
        case 'fx/rates':
          data=await rates(get,input)
          if (data.length) meta.sourceDate=data.map(r=>r.date).sort().at(-1)
          break
        case 'holidays': data=await holidays(get,input); break
        case 'wiki/nearby': data=await nearby(get,input); break
        case 'wiki/summary': data=await summary(get,input);meta.attributionUrl=data.url;break
        case 'alerts': data=await alerts(get,input,key!);break
        case 'flights/quota': data=await quota(get,key!);break
        case 'flights/search': data=await search(get,input,key!,choices);break
        case 'flights/calendar': data=await calendar(get,input,key!);break
        case 'flights/explore': data=await explore(get,input,key!);break
      }
      if (provider && epoch!==epochs[provider]) {
        if ('offers' in data) for (const offer of data.offers) if (offer.choiceId) choices.delete(offer.choiceId)
        changed()
      }
      if (provider) keys.mark(provider,key!,true)
      const empty=Array.isArray(data)?!data.length:'days' in data?!data.days.length:'months' in data?
        !data.months.some(m=>m.yearsUsed):'offers' in data?!data.offers.length:false
      const entry:Success={ok:true,status:empty?'empty':'ok',meta,data}
      if (valid(entry)) {
        if (route==='weather/climate' && !empty) {
          try {
            const folder=await dir(local,'climate')
            await atomic(join(folder,file),JSON.stringify({data,fetchedAt:meta.fetchedAt,expiresAt:meta.expiresAt}))
          } catch {
            meta.warning='기후 자료를 이 컴퓨터에 저장하지 못했습니다.'
            meta.warningDetail={messageId:'climate.cacheFailed'}
          }
        }
        if (cache.size>=256) cache.delete(cache.keys().next().value!)
        cache.set(id,entry)
      }
      return entry
    }
    const task=load().catch(e=>{
      if (provider && e instanceof Fault && e.detail.code==='KEY_INVALID' && epoch===epochs[provider]) {
        invalidate(provider)
        keys.mark(provider,key!,false)
      }
      throw e
    }).finally(()=>{if(pending.get(id)===task) pending.delete(id)})
    pending.set(id,task)
    return task
  }
  return {run,invalidate}
}
