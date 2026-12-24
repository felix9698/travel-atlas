// 계획과 탐색의 데모 자료. 여행, 희망, 목표는 지어낸 것이고 fixed의 값은 실제로 받아 둔 것이다. 운임은 넣지 않는다.
import type { Climate, Goal, Holiday, Money, PlanItem, Place, Position, Rate, Result, SourceMeta, TravelMode, Trip, Wish } from '../../shared/index.ts'

let serial = 0
const id = () => '00000000-0000-4000-9000-'+(++serial).toString(16).padStart(12,'0')
const at = (lng:number,lat:number):Position => ({lng,lat,precision:'city',source:'manual'}), day = (value:string) => ({precision:'day' as const,value}), won = (amount:string,currency = 'KRW'):Money => ({amount,currency})

/** 이름, 날짜, 종류, 나머지. 자리가 있으면 장소가 함께 생긴다. */
type Row = [title:string,day:string|null,kind:PlanItem['kind'],more?:{at?:[number,number],place?:string,time?:string,end?:string,cost?:Money,by?:TravelMode,note?:string,checked?:boolean,region?:string}]
const rows:Row[] = [
  ['인천에서 트빌리시로','2027-09-24','transport',{by:'flight',note:'운임은 아직 알아보지 않았다'}],
  ['트빌리시 구시가지 숙소','2027-09-24','stay',{at:[44.807,41.69],end:'2027-09-27',cost:won('420','GEL')}],
  ['나리칼라 요새','2027-09-25','place',{at:[44.8086,41.6878],time:'17:30',by:'walk',note:'해 질 때 올라가기'}],
  ['유황 온천','2027-09-26','place',{at:[44.8105,41.6885],time:'10:00',by:'walk',cost:won('120','GEL')}],
  ['조지아 군사도로 지프','2027-09-27','transport',{by:'road',cost:won('90','USD')}],
  ['스테판츠민다','2027-09-27','stay',{at:[44.6433,42.6569],end:'2027-09-30',by:'road',cost:won('180','EUR')}],
  ['게르게티 삼위일체 교회','2027-09-28','place',{at:[44.6203,42.6625],by:'walk',time:'08:00'}],
  ['므츠헤타','2027-09-30','place',{at:[44.7207,41.8411],by:'road'}],
  ['등산화 길들이기',null,'task'],
  ['여행자 보험 들기',null,'task',{checked:true,cost:won('48000')}]
]
function georgia():Trip {
  const trip:Trip = {id:id(),title:'가을의 캅카스',phase:'planning',start:day('2027-09-24'),end:day('2027-10-01'),tags:['산','온천'],places:[],entries:[],plan:[],budget:won('2600000')}
  for (const [title,when,kind,m = {}] of rows) {
    const place:Place|undefined = m.at && {id:id(),name:title,region:'GE',position:at(...m.at),zone:'Asia/Tbilisi'}
    if (place) trip.places.push(place)
    trip.plan.push({id:id(),kind,title,when:{date:when ? day(when) : {precision:'unknown'},...(m.time && {time:m.time})},...(m.end && {end:{date:day(m.end)}}),...(place && {placeId:place.id}),...(m.by && {mode:m.by}),...(m.cost && {estimate:m.cost}),checked:!!m.checked,note:m.note ?? ''})
  }
  return trip
}
const wishes = ():Wish[] => [
  {id:id(),title:'오키나와 혹등고래',region:'JP',position:at(127.68,26.21),months:[1,2,3],reason:'꼬리가 수면을 치는 소리를 듣고 싶다.',priority:'high',airports:['OKA'],budget:won('120000','JPY')},
  {id:id(),title:'타이베이 등불과 야시장',region:'TW',position:at(121.56,25.03),months:[2,3,11],reason:'비 오는 골목에서 국수를 먹고 싶다.',priority:'normal',airports:['TPE','TSA'],budget:won('700000')}
]
const goals = ():Goal[] => [
  {id:id(),title:'필름 한 롤로만 여행하기',metric:'manual',done:false},
  {id:id(),title:'여행 노트 한 권 다 쓰기',metric:'manual',done:true}
]
/** 준비 중인 여행 하나, 예산이 있는 희망, 직접 완료 목표를 더한다. */
export function withPlanDemo<A extends {trips:Trip[],wishes:Wish[],goals:Goal[]}>(archive:A):A {
  serial = 0
  return {...archive,trips:[...archive.trips,georgia()],wishes:[...archive.wishes,...wishes()],goals:[...archive.goals,...goals()]}
}

// ── 받아 둔 공개 자료. 2026-12-24(한국 시각)에 앱의 조회 경로로 받았다. 데모에서는 이 값만 보이고 밖으로 묻지 않는다.
const got = (source:string,attributionUrl:string,more:Partial<SourceMeta> = {}):SourceMeta => ({source,attributionUrl,fetchedAt:'2026-12-23T18:09:18.667Z',cached:true,...more})
const skies:[lng:number,lat:number,zone:string,meanC:number[],rainMm:number[]][] = [
  [-72.89,-49.33,'America/Argentina/Rio_Gallegos',[10.3,10.6,8.5,5.8,3.5,1.3,1.1,2.7,3.7,5.5,7.1,8.8],[247,213,276,248,218,200,241,235,218,237,228,255]],
  [66.96,39.65,'Asia/Samarkand',[2.0,4.5,9.8,14.9,20.1,25.0,27.5,25.0,20.1,13.1,6.7,2.9],[57,64,102,75,54,7,1,3,4,32,41,43]],
  [-6.77,62.01,'Atlantic/Faroe',[4.4,4.8,5.1,6.1,8.3,10.5,11.8,11.8,10.7,8.5,6.5,5.3],[81,85,82,59,58,60,63,62,80,93,74,102]],
  [18.96,69.65,'Europe/Oslo',[-4.4,-3.1,-1.5,1.8,6.9,11.1,14.4,13.5,10.2,4.3,-0.1,-2.9],[132,110,119,94,103,108,92,132,119,103,99,97]],
  [127.68,26.21,'Asia/Tokyo',[18.3,18.4,19.7,21.5,24.0,26.6,28.2,28.4,27.8,26.2,23.4,20.2],[110,100,113,140,244,259,161,200,202,140,128,164]],
  [121.56,25.03,'Asia/Taipei',[16.7,17.1,19.6,22.9,26.2,29.0,30.3,29.9,28.5,25.4,22.3,18.3],[91,89,101,127,194,219,225,203,251,304,138,131]],
  [44.64,42.66,'Asia/Tbilisi',[-5.3,-4.2,-0.4,4.6,8.8,13.6,15.9,16.1,11.4,6.5,1.3,-3.3],[31,30,87,125,209,274,251,165,121,65,37,31]],
  [-71.97,-13.53,'America/Lima',[12.6,12.6,12.5,12.3,11.7,11.1,11.2,11.8,12.6,13.1,13.5,13.0],[206,216,185,77,30,8,12,16,31,84,118,197]]
]
/** 1원에 해당하는 외국 돈. 기준일 2026-12-23 */
const won1:Record<string,number> = {"ARS":1.2161,"DKK":0.0052243,"EUR":0.00069858,"GEL":0.0019304,"JPY":0.12084,"NOK":0.0074286,"PEN":0.0026061,"TWD":0.024738,"USD":0.00074705,"UZS":9.003}
/** 예시 여행에 공휴일 표는 포함하지 않는다. */
const holidays:Record<string,[string,string,Partial<Holiday>?][]> = {}
/** 조회 키(plan/data.ts의 useAsk)에 맞는 받아 둔 답. 없으면 undefined */
export function fixed(key:string):Result<unknown>|undefined {
  const [kind,...rest] = key.split(':'), tail = rest.join(':'), done = <T,>(data:T,meta:SourceMeta):Result<T> => ({ok:true,status:'ok',data,meta})
  if (kind === 'climate') {
    const s = skies.find(([lng,lat])=>`${lng},${lat}` === tail)
    return s && done<Climate>({model:'era5',firstYear:2016,lastYear:2025,zone:s[2],months:s[3].map((meanC,i)=>({month:i+1,meanC,meanMonthlyRainMm:s[4][i],yearsUsed:10}))},got('Open-Meteo · ERA5 재분석 월평균 가공 · CC BY 4.0','https://open-meteo.com/en/docs/historical-weather-api'))
  }
  if (kind === 'fx' && rest[0] === 'KRW') {
    const quotes = rest[1].split(',')
    return quotes.every(q=>won1[q]) ? done<Rate[]>(quotes.map(quote=>({base:'KRW',quote,rate:won1[quote],date:'2026-12-23'})),got('Frankfurter','https://frankfurter.dev/',{sourceDate:'2026-12-23'})) : undefined
  }
  const days = kind === 'holidays' && holidays[tail]
  return days ? done<Holiday[]>(days.map(([date,name,more])=>({date,name,national:true,subdivisions:[],types:['Public'],...more})),got('Nager Holidays','https://nagerholidays.com/',tail.startsWith('KR') ? {warning:'임시공휴일·선거일은 포함되지 않을 수 있음',warningDetail:{messageId:'holidays.incomplete'}} : {})) : undefined
}
