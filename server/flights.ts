import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { daySchema, idSchema, type Money } from '../shared/model.ts'
import type { Destination, FareBase, FareDay, Flights, Offer, Quota, Segment } from '../shared/api.ts'
import { badKey, currency, decode, malformed, providerFailure, rateLimit, type Get, type Params } from './services.ts'
import { Fault } from './io.ts'

const airport=z.string().regex(/^[A-Z]{3}$/)
const origin={origin:airport,currency}
const request={mode:z.enum(['cacheOnly','search','refresh']),maxCalls:z.union([z.literal(0),z.literal(1)]).optional()}
const fare={...origin,destination:airport,tripType:z.enum(['oneWay','roundTrip']),adults:z.int().min(1).max(9),
  cabin:z.enum(['economy','premium','business','first']),directOnly:z.boolean(),...request}
export const flightsSchemas={
  'flights/quota':z.strictObject({}),
  'flights/search':z.strictObject({...fare,outbound:daySchema,returnDate:daySchema.optional(),choiceId:idSchema.optional()})
    .refine(p=>p.origin!==p.destination && (p.tripType==='roundTrip' ? !!p.returnDate && p.returnDate>=p.outbound : !p.returnDate && !p.choiceId)),
  'flights/calendar':z.strictObject({...fare,start:daySchema,end:daySchema,roundTripDays:z.int().positive().optional()})
    .refine(p=>p.origin!==p.destination && p.start<=p.end && Date.parse(p.end)-Date.parse(p.start)<200*86400000 &&
      (p.tripType==='roundTrip')===!!p.roundTripDays),
  'flights/explore':z.strictObject({...origin,...request})
}
type Search=z.infer<typeof flightsSchemas['flights/search']>
type Choice={token:string,signature:string,outbound:Segment[],matches:boolean,expires:number}
export type Choices=Map<string,Choice>
export function changed():never {
  throw new Fault(409,'QUOTE_CHANGED','선택 정보나 사용 횟수가 변경되었습니다. 조회 조건을 다시 확인해 주세요.','flights.quoteChanged')
}
export function expiredDeparture(message:unknown) {
  return typeof message==='string' && /departure[ _-]?token.*(expired|invalid)|(expired|invalid).*departure[ _-]?token/i.test(message)
}
function money(price:number|undefined,code:string):Money|undefined {
  if (price===undefined || !Number.isFinite(price) || price<=0) return
  return {amount:String(price),currency:code}
}
function params(p:FareBase):Params {
  return {departure_id:p.origin,arrival_id:p.destination,currency:p.currency,type:p.tripType==='roundTrip'?1:2,
    adults:p.adults,travel_class:{economy:1,premium:2,business:3,first:4}[p.cabin],stops:p.directOnly?1:0}
}
async function serp(get:Get,key:string,engine:string,p:Params,refresh:boolean) {
  const data=decode(z.looseObject({error:z.string().optional(),
    search_metadata:z.object({status:z.string().optional()}).optional(),
    search_parameters:z.record(z.string(),z.unknown()).optional(),
    search_information:z.record(z.string(),z.unknown()).optional()
  }),await get('https://serpapi.com/search',{engine,...p,hl:'ko',gl:'kr',api_key:key,no_cache:refresh?'true':undefined}))
  if (data.error) {
    if (/invalid.*key|invalid.*token.*api|key.*invalid/i.test(data.error)) badKey()
    if (/quota|rate limit|out of searches|run out/i.test(data.error)) rateLimit(true)
    if (expiredDeparture(data.error)) changed()
    // https://serpapi.com/api-status-and-error-codes — successful searches with no results.
    if (data.search_metadata?.status!=='Success' ||
        !/^(?:Google(?: Flights| Travel(?: Explore)?)? (?:hasn['’]t|has not) returned any (?:results|flights|destinations|prices) for this query|No (?:results|flights|destinations|prices) found(?: for this query)?)\.?$/i.test(data.error.trim()))
      providerFailure()
  }
  if (data.search_metadata?.status && data.search_metadata.status!=='Success') providerFailure()
  const echo=data.search_parameters
  if (echo?.engine && echo.engine!==engine) malformed()
  for (const field of ['currency','departure_id','arrival_id','type','outbound_date','return_date','adults','travel_class','stops'])
    if (echo?.[field]!==undefined && String(echo[field])!==String(p[field])) malformed()
  return data.error ? null : data
}
const count=z.int().nonnegative().optional()
export async function quota(get:Get,key:string):Promise<Quota> {
  const q=decode(z.object({
    searches_per_month:count,plan_searches_left:count,total_searches_left:count,
    account_rate_limit_per_hour:count,this_hour_searches:count,plan_renewal_date:daySchema.nullish()
  }),await get('https://serpapi.com/account.json',{api_key:key}))
  if (q.total_searches_left===undefined && q.plan_searches_left===undefined) malformed()
  return {monthlyLimit:q.searches_per_month,planLeft:q.plan_searches_left,totalLeft:q.total_searches_left,
    hourlyLimit:q.account_rate_limit_per_hour,hourUsed:q.this_hour_searches,renewDate:q.plan_renewal_date??undefined,
    checkedAt:new Date().toISOString()}
}
const time=z.string().regex(/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d$/)
const stop=z.object({id:airport,time})
const flight=z.object({
  departure_airport:stop,arrival_airport:stop,airline:z.string().optional(),flight_number:z.string().optional(),
  duration:count,travel_class:z.string().optional()
})
const group=z.object({
  flights:z.array(flight).min(1),price:z.number().nullish(),type:z.string().optional(),
  departure_token:z.string().min(1).optional(),taxes_included:z.boolean().optional(),currency:currency.optional(),
  passenger_count:z.int().positive().optional(),baggage:z.string().optional()
})
function cabinMatch(name:string|undefined,cabin:FareBase['cabin']) {
  if (!name) return false
  return {economy:['economy','일반석','이코노미'],premium:['premium economy','프리미엄 일반석','프리미엄 이코노미'],
    business:['business','비즈니스석','비즈니스'],first:['first','first class','일등석']}[cabin].includes(name.toLowerCase())
}
function signature(p:Search) {
  return JSON.stringify({...params(p),outbound:p.outbound,returnDate:p.returnDate})
}
export async function search(get:Get,body:unknown,key:string,choices:Choices):Promise<Flights> {
  const p=flightsSchemas['flights/search'].parse(body)
  const selected=p.choiceId?choices.get(p.choiceId):undefined
  if (p.choiceId && (!selected || selected.expires<=Date.now() || selected.signature!==signature(p))) changed()
  const r=await serp(get,key,'google_flights',{...params(p),outbound_date:p.outbound,return_date:p.returnDate,
    departure_token:selected?.token},p.mode==='refresh')
  if (!r) return {offers:[],comparableCount:0}
  const noFlights=Object.values(r.search_information??{}).some(s=>typeof s==='string' && /no (?:results|flights)|hasn.t returned/i.test(s))
  if (!noFlights && r.best_flights===undefined && r.other_flights===undefined) malformed()
  const rows=[...decode(z.array(group),r.best_flights??[]),...decode(z.array(group),r.other_flights??[])]
  const offers:Offer[]=[]
  let lowest:Money|undefined
  for(const row of rows) {
    const leg:Segment[]=row.flights.map(f=>({
      from:f.departure_airport.id,to:f.arrival_airport.id,departLocal:f.departure_airport.time.replace(' ','T'),
      arriveLocal:f.arrival_airport.time.replace(' ','T'),carrier:f.airline,flightNo:f.flight_number,durationMinutes:f.duration
    }))
    const legs=selected?[selected.outbound,leg]:[leg]
    const stops=legs.reduce((n,l)=>n+l.length-1,0)
    const type=row.type?.toLowerCase().replace(/[\s-]/g,'')
    const basis:Offer['basis']=p.tripType==='oneWay' && (type==='oneway'||type==='편도') ? 'oneWay' :
      p.tripType==='roundTrip' && (type==='roundtrip'||type==='왕복') ? selected?'roundTripTotal':'roundTripEstimate' : 'unknown'
    const passengers=row.passenger_count??Number(r.search_parameters?.adults??1)
    // Google Flights quotes standard taxes. Optional fees and bags are not inferred.
    const taxesIncluded=row.taxes_included ?? (basis!=='unknown' ? true : undefined)
    const validRoute=leg[0].from===(selected?p.destination:p.origin) && leg.at(-1)!.to===(selected?p.origin:p.destination) &&
      leg[0].departLocal.slice(0,10)===(selected?p.returnDate:p.outbound) &&
      leg.every((f,i)=>i===0 || leg[i-1].to===f.from)
    const matches=validRoute && basis!=='unknown' && passengers===p.adults &&
      (!p.directOnly || stops===0) && row.flights.every(f=>cabinMatch(f.travel_class,p.cabin)) &&
      (!row.currency || row.currency===p.currency) && taxesIncluded===true && (selected?.matches??true)
    const price=money(row.price??undefined,row.currency??p.currency)
    const comparable=!!price && matches
    let choiceId:string|undefined
    if (!selected && basis==='roundTripEstimate' && row.departure_token && validRoute) {
      choiceId=randomUUID()
      choices.set(choiceId,{token:row.departure_token,signature:signature(p),outbound:leg,matches,expires:Date.now()+900000})
    }
    offers.push({id:randomUUID(),legs,stops,price,basis,choiceId,comparable,
      passengerCount:passengers,taxesIncluded,baggage:row.baggage})
    if (price && comparable && (!lowest || Number(price.amount)<Number(lowest.amount))) lowest=price
  }
  return {offers,comparableCount:offers.filter(o=>o.comparable).length,lowest}
}

export async function calendar(get:Get,body:unknown,key:string):Promise<FareDay[]> {
  const p=flightsSchemas['flights/calendar'].parse(body)
  const response=await serp(get,key,'google_flights_calendar',{
    ...params(p),date_range_start:p.start,date_range_end:p.end,round_trip_days:p.roundTripDays
  },p.mode==='refresh')
  if (!response) return []
  const prices=decode(z.array(z.object({outbound_date:daySchema,return_date:daySchema.nullish(),price:z.number().nullish()})),response.prices)
  return prices.flatMap(r=>{
    if (r.outbound_date<p.start || r.outbound_date>p.end) malformed()
    if (p.roundTripDays ? !r.return_date || Date.parse(r.return_date)-Date.parse(r.outbound_date)!==p.roundTripDays*86400000 : !!r.return_date) malformed()
    return r.price && r.price>0 ? [{outbound:r.outbound_date,returnDate:r.return_date??undefined,price:r.price,currency:p.currency}] : []
  })
}
export async function explore(get:Get,body:unknown,key:string):Promise<Destination[]> {
  const p=flightsSchemas['flights/explore'].parse(body)
  const r=await serp(get,key,'google_travel_explore',{departure_id:p.origin,currency:p.currency},p.mode==='refresh')
  if (!r) return []
  const data=decode(z.array(z.object({
    destination_id:z.string(),name:z.string(),gps_coordinates:z.object({latitude:z.number(),longitude:z.number()}).optional(),
    destination_airport:z.object({code:airport}).optional(),start_date:daySchema.optional(),end_date:daySchema.optional(),
    flight_price:z.number().nullish(),flight_duration:count,number_of_stops:count
  })),r.destinations)
  return data.map(d=>({destinationId:d.destination_id,name:d.name,airport:d.destination_airport?.code,
    point:d.gps_coordinates?{lng:d.gps_coordinates.longitude,lat:d.gps_coordinates.latitude}:undefined,
    start:d.start_date,end:d.end_date,flightPrice:money(d.flight_price??undefined,p.currency),
    durationMinutes:d.flight_duration,stops:d.number_of_stops}))
}
