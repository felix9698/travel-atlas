import { z } from 'zod'
import { daySchema, pointSchema, regionSchema } from '../shared/model.ts'
import { identifyHoliday, withKoreanSubstitutes } from '../shared/planning.ts'
import type { Climate, GeoResult, Holiday, Rate, TravelAlert, Weather, WikiPlace, WikiSummary } from '../shared/api.ts'
import { Fault, invalid } from './io.ts'

export type Params=Record<string,string|number|undefined>
export type Get=(endpoint:string,params:Params)=>Promise<unknown>
export function malformed():never { throw new Fault(502,'BAD_RESPONSE','공급자 응답의 형식을 확인할 수 없습니다.','provider.badResponse') }
export function providerFailure():never { throw new Fault(502,'PROVIDER_ERROR','외부 서비스 조회에 실패했습니다.','provider.failed') }
export function badKey():never { throw new Fault(424,'KEY_INVALID','등록한 키와 서비스 이용 권한을 확인하세요.','key.invalid') }
export function rateLimit(quota:boolean,retryAfterSec?:number):never {
  throw new Fault(429,quota?'QUOTA_EXCEEDED':'RATE_LIMITED',quota?'조회 한도를 모두 사용했습니다.':'조회가 많습니다. 잠시 후 다시 시도하세요.',
    quota?'provider.quotaExceeded':'provider.rateLimited',retryAfterSec ? {retryAfterSec} : {})
}
export function decode<T extends z.ZodType>(schema:T,value:unknown):z.output<T> {
  const parsed=schema.safeParse(value)
  return parsed.success?parsed.data:malformed()
}

const zone=z.string().min(1).max(80).refine(s=>{
  try { new Intl.DateTimeFormat('en',{timeZone:s}); return true } catch { return false }
})
const location={point:pointSchema,zone:zone.optional()}
export const currency=z.string().regex(/^[A-Z]{3}$/)
const geoLanguage=z.enum(['ko','en','ja','zh','fr','es'])
const language=geoLanguage.or(z.literal('de'))
export const schemas={
  'geo/search':z.strictObject({query:z.string().trim().min(1).max(150),language:geoLanguage.default('ko'),count:z.int().min(1).max(20).default(10)}),
  'weather/forecast':z.strictObject({...location,start:daySchema,end:daySchema}).refine(p=>p.start<=p.end),
  'weather/history':z.strictObject({...location,day:daySchema}),
  'weather/climate':z.strictObject(location),
  'fx/rates':z.strictObject({base:currency,quotes:z.array(currency).min(1).max(100).transform(v=>[...new Set(v)].sort())}),
  holidays:z.strictObject({region:regionSchema,year:z.int().min(1900).max(2200)}),
  'wiki/nearby':z.strictObject({point:pointSchema,radiusM:z.int().min(10).max(10000).default(5000),language}),
  'wiki/summary':z.strictObject({title:z.string().trim().min(1).max(255).refine(s=>!/^\.{1,2}$/.test(s)),language}),
  alerts:z.strictObject({region:regionSchema})
}
const coordinates={latitude:z.number().min(-90).max(90),longitude:z.number().min(-180).max(180)}
const optionalText=z.string().nullish().transform(x=>x||undefined)
export async function geoSearch(get:Get,body:unknown):Promise<GeoResult[]> {
  const p=schemas['geo/search'].parse(body)
  const data=decode(z.object({results:z.array(z.object({
    id:z.int(),name:z.string(),...coordinates,timezone:optionalText,admin1:optionalText,country_code:regionSchema.optional()
  })).optional(),generationtime_ms:z.number().optional()}).refine(r=>r.results || r.generationtime_ms!==undefined),
  await get('https://geocoding-api.open-meteo.com/v1/search',{name:p.query,count:p.count,language:p.language}))
  return (data.results??[]).map(row=>({name:row.name,sourceId:String(row.id),admin:row.admin1,region:row.country_code,
    zone:row.timezone,point:{lat:row.latitude,lng:row.longitude}}))
}

const archive='https://archive-api.open-meteo.com/v1/archive'
const fields='temperature_2m_min,temperature_2m_max,precipitation_sum,sunrise,sunset'
const dailyNumbers=z.array(z.number().nullable())
const dailyTimes=z.array(z.string().nullable())
const weatherSchema=z.object({
  timezone:zone,daily:z.object({time:z.array(daySchema),temperature_2m_min:dailyNumbers,temperature_2m_max:dailyNumbers,
    precipitation_sum:dailyNumbers,precipitation_probability_max:dailyNumbers.optional(),sunrise:dailyTimes,sunset:dailyTimes})
})
function weather(value:unknown):Weather {
  const {timezone,daily:d}=decode(weatherSchema,value)
  if (Object.values(d).some(a=>a && a.length!==d.time.length)) malformed()
  const days=d.time.map((day,i)=>({
    day,minC:d.temperature_2m_min[i]??undefined,maxC:d.temperature_2m_max[i]??undefined,
    rainMm:d.precipitation_sum[i]??undefined,rainChancePct:d.precipitation_probability_max?.[i]??undefined,
    sunriseLocal:d.sunrise[i]??undefined,sunsetLocal:d.sunset[i]??undefined
  })).filter(r=>r.minC!==undefined || r.maxC!==undefined || r.rainMm!==undefined)
  return {zone:timezone,days}
}
function at({point,zone}:z.infer<typeof schemas['weather/climate']>) {
  return {latitude:point.lat,longitude:point.lng,timezone:zone??'auto'}
}
export async function forecast(get:Get,body:unknown) {
  const p=schemas['weather/forecast'].parse(body)
  const result=weather(await get('https://api.open-meteo.com/v1/forecast',{
    ...at(p),forecast_days:16,daily:fields+',precipitation_probability_max'
  }))
  result.days=result.days.filter(row=>row.day>=p.start && row.day<=p.end)
  return result
}
export async function history(get:Get,body:unknown) {
  const p=schemas['weather/history'].parse(body)
  const result=weather(await get(archive,{...at(p),start_date:p.day,end_date:p.day,daily:fields}))
  if (result.days.some(d=>d.day!==p.day)) malformed()
  return result
}
export function climateYears() {
  // ERA5 is delayed by several days. Do not average an incomplete December at New Year.
  const lastYear=new Date(Date.now()-7*86400000).getUTCFullYear()-1
  return {firstYear:lastYear-9,lastYear,model:'era5'}
}
export async function climate(get:Get,body:unknown):Promise<Climate> {
  const p=schemas['weather/climate'].parse(body)
  const years=climateYears()
  const {timezone,daily}=decode(z.object({timezone:zone,daily:z.object({
    time:z.array(daySchema),temperature_2m_mean:dailyNumbers,precipitation_sum:dailyNumbers
  })}),await get(archive,{...at(p),start_date:years.firstYear+'-01-01',end_date:years.lastYear+'-12-31',
    models:years.model,daily:'temperature_2m_mean,precipitation_sum'}))
  const sessions=new Map<string,{dates:Set<string>,temp:number,rain:number}>()
  if (daily.time.length!==daily.temperature_2m_mean.length || daily.time.length!==daily.precipitation_sum.length) malformed()
  daily.time.forEach((day,i)=>{
    const temp=daily.temperature_2m_mean[i],rain=daily.precipitation_sum[i]
    if (temp===null || rain===null) return
    const key=day.slice(0,7)
    const row=sessions.get(key)??{dates:new Set<string>(),temp:0,rain:0}
    if (row.dates.has(day)) malformed()
    row.dates.add(day)
    row.temp+=temp
    row.rain+=rain
    sessions.set(key,row)
  })
  const months=Array.from({length:12},(_,i)=>{
    const month=i+1
    let sumTemp=0,sumRain=0,yearsUsed=0
    for(let year=years.firstYear;year<=years.lastYear;year++) {
      const row=sessions.get(year+'-'+String(month).padStart(2,'0'))
      const count=new Date(Date.UTC(year,month,0)).getUTCDate()
      if (!row || row.dates.size!==count) continue
      sumTemp+=row.temp/count
      sumRain+=row.rain
      yearsUsed++
    }
    return yearsUsed?{month,yearsUsed,meanC:sumTemp/yearsUsed,meanMonthlyRainMm:sumRain/yearsUsed}:{month,yearsUsed}
  })
  return {...years,zone:timezone,months}
}

export async function rates(get:Get,body:unknown):Promise<Rate[]> {
  const {base,quotes}=schemas['fx/rates'].parse(body)
  const list=decode(z.array(z.object({date:daySchema,base:currency,quote:currency,rate:z.number().positive()})),
    await get('https://api.frankfurter.dev/v2/rates',{base,quotes:quotes.join(',')}))
  if (list.some(row=>row.base!==base || !quotes.includes(row.quote))) malformed()
  return list
}
export async function holidays(get:Get,body:unknown):Promise<Holiday[]> {
  const {region,year}=schemas.holidays.parse(body)
  const rows=decode(z.array(z.object({
    date:daySchema,name:z.string().min(1),countryCode:regionSchema,nationalHoliday:z.boolean(),
    subdivisionCodes:z.array(z.string()).nullish(),holidayTypes:z.array(z.string())
  })),await get('https://nagerholidays.com/api/v4/Holidays/'+region+'/'+year,{}))
  if (rows.some(r=>r.countryCode!==region || !r.date.startsWith(String(year)))) malformed()
  const days=rows.map(r=>({date:r.date,name:r.name,national:r.nationalHoliday,subdivisions:r.subdivisionCodes??[],types:r.holidayTypes}))
  return region==='KR' ? withKoreanSubstitutes(days) : days.map(h=>identifyHoliday(h,region))
}
const article=(lang:string,title:string)=>'https://'+lang+'.wikipedia.org/wiki/'+encodeURIComponent(title.replaceAll(' ','_'))
export async function nearby(get:Get,body:unknown):Promise<WikiPlace[]> {
  const {language,point,radiusM}=schemas['wiki/nearby'].parse(body)
  const data=decode(z.object({query:z.object({geosearch:z.array(z.object({
    pageid:z.int(),title:z.string(),lat:pointSchema.shape.lat,lon:pointSchema.shape.lng,dist:z.number().nonnegative()
  }))})}),await get('https://'+language+'.wikipedia.org/w/api.php',{
    action:'query',list:'geosearch',gscoord:point.lat+'|'+point.lng,gsradius:radiusM,format:'json'
  }))
  return data.query.geosearch.map(r=>({pageId:r.pageid,title:r.title,point:{lat:r.lat,lng:r.lon},distanceM:r.dist,
    url:article(language,r.title)}))
}
export async function summary(get:Get,body:unknown):Promise<WikiSummary> {
  const {language,title}=schemas['wiki/summary'].parse(body)
  const data=decode(z.object({title:z.string(),extract:optionalText}),
    await get('https://'+language+'.wikipedia.org/api/rest_v1/page/summary/'+encodeURIComponent(title.replaceAll(' ','_')),{}))
  return {title:data.title,extract:data.extract?.split(/\n/)[0]||undefined,url:article(language,data.title),language,
    attribution:'Wikipedia 기여자 · CC BY-SA 4.0 · 원문과 문서 역사 참조',detail:{messageId:'source.wiki'}}
}
export async function alerts(get:Get,body:unknown,key:string):Promise<TravelAlert[]> {
  const {region}=schemas.alerts.parse(body)
  if (!region) invalid()
  const response=await get('https://apis.data.go.kr/1262000/TravelAlarmService2/getTravelAlarmList2',{
    serviceKey:key,returnType:'JSON',pageNo:1,numOfRows:100,'cond[country_iso_alp2::EQ]':region
  })
  const result=decode(z.object({resultCode:z.union([z.string(),z.number()]).optional(),data:z.unknown()}),response)
  const code=Number(result.resultCode??0)
  if ([20,21,30,31,32,33].includes(code)) badKey()
  if (code===22) rateLimit(true)
  if (code===3) return []
  if (code!==0) providerFailure()
  const rows=decode(z.array(z.object({
    country_iso_alp2:regionSchema,alarm_lvl:z.union([z.string(),z.number()]).nullish(),
    region_ty:optionalText,remark:optionalText,written_dt:optionalText,alarm_lvl_nm:optionalText,
    region_nm:optionalText
  })),result.data)
  return rows.map(r=>{
    if (r.country_iso_alp2!==region || (r.alarm_lvl==null && !r.remark && !r.alarm_lvl_nm)) malformed()
    const date=daySchema.safeParse(r.written_dt?.slice(0,10))
    return {region,area:r.region_nm??r.region_ty,level:r.alarm_lvl==null?undefined:String(r.alarm_lvl),
      notice:r.remark??r.alarm_lvl_nm??'외교부 여행경보 원문 확인 필요',effectiveDate:date.success?date.data:undefined,
      ...(!r.remark && !r.alarm_lvl_nm ? {detail:{messageId:'alerts.checkOriginal' as const}} : {}),
      officialUrl:'https://www.0404.go.kr/'}
  })
}
