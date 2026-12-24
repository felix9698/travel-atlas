import { country, countryDisplay } from './countries.ts'
import { cityLabel, cityOrdinals, regionName } from '../map/names.ts'
import cityNames from '../../assets/geo/cities.json' with {type:'json'}
import aliases from '../../assets/data/airport-names.json' with {type:'json'}
import airportsText from '../../assets/data/airports.json?raw'
import passportText from '../../assets/data/passports.json?raw'
import labelsText from '../../assets/geo/labels.geojson?raw'
import type { GeoResult, Language, Point } from '../../shared/index.ts'
export { countries, country, countryDisplay, type CountryInfo } from './countries.ts'

export type Airport = {iata:string,name:string,city:string,region:string,point:Point,aliases?:string}
type Label = {properties:{region?:string,name:string,city?:boolean},geometry:{coordinates:[number,number]}}
const airports:Airport[]=JSON.parse(airportsText)
const passports:Record<string,Record<string,string>>=JSON.parse(passportText)
const labels:Label[]=JSON.parse(labelsText).features
const ordinals=cityOrdinals(labels)
const names:Record<string,string[]>=aliases
const languageIndex={en:0,ja:1,zh:2,fr:3,es:4} as const
// Short display labels shared by the airport picker and nearby-airport results.
const koreanCities:Record<string,string>={
  ICN:'서울 인천',GMP:'서울 김포',CJU:'제주',PUS:'부산',CJJ:'청주',TAE:'대구',MWX:'무안',KWJ:'광주',
  KIX:'오사카 간사이',ITM:'오사카 이타미',UKB:'고베',NRT:'도쿄 나리타',HND:'도쿄 하네다',
  FUK:'후쿠오카',CTS:'삿포로',OKA:'오키나와',NGO:'나고야',TPE:'타이베이',TSA:'타이베이 쑹산',
  BKK:'방콕',DMK:'방콕 돈므앙',DAD:'다낭',SGN:'호찌민',HAN:'하노이',SIN:'싱가포르',HKG:'홍콩',
  PVG:'상하이',PEK:'베이징',JFK:'뉴욕',LAX:'로스앤젤레스',CDG:'파리',LHR:'런던',
  LIS:'리스본',OPO:'포르투',FCO:'로마',BCN:'바르셀로나',MAD:'마드리드',IST:'이스탄불',SYD:'시드니',
  LIM:'리마',CUZ:'쿠스코',FTE:'엘칼라파테',SKD:'사마르칸트',FAE:'페로',TOS:'트롬쇠'
}
const searchAliases:Record<string,string>={
  ICN:'인천 인천국제공항 서울',PUS:'부산 김해',KIX:'간사이 간사이국제공항 오사카',
  CTS:'삿포로 신치토세',OKA:'오키나와 나하',TPE:'타이베이 타오위안',BKK:'방콕 수완나품',
  SGN:'호찌민 호치민',SIN:'싱가포르 창이',PVG:'상하이 푸둥',JFK:'뉴욕 케네디',CDG:'파리 샤를드골',LHR:'런던 히드로'
}
export function cityOf(a:Pick<Airport,'iata'|'city'|'name'>,language:Language='ko') {
  const key=a.iata.toUpperCase()
  return (language==='ko'?koreanCities[key]:names[key]?.[languageIndex[language]]) ?? (a.city || a.name)
}
const norm=(s:string)=>s.normalize('NFKC').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').normalize('NFC').replace(/[\s-]+/g,'')
const index=airports.map(a=>[a.iata,a.city,a.name,koreanCities[a.iata],searchAliases[a.iata],a.aliases,
  country(a.region)?.name,country(a.region)?.english,names[a.iata]?.[0]].filter(Boolean).map(s=>norm(s!)))
export function searchAirports(query:string,limit=12,language:Language='ko') {
  const q=norm(query)
  if (!q) return []
  const regions=new Map<string,string>()
  return airports.flatMap((airport,i)=>{
    const {iata,region}=airport
    if (!regions.has(region)) regions.set(region,norm(countryDisplay(region,language)?.name??''))
    const localized=names[iata] && language!=='ko' ? norm(names[iata][languageIndex[language]]) : ''
    const words=[...index[i],localized,regions.get(region)!]
    const rank=words[0]===q?0:words.includes(q)?1:words.some(n=>n.startsWith(q))?2:words.some(n=>n.includes(q))?3:4
    return rank<4 ? [{airport,rank}] : []
  }).sort((a,b)=>a.rank-b.rank).slice(0,Math.max(0,limit)).map(r=>r.airport)
}
export function nearestAirports(point:Point,limit=5) {
  const rad=Math.PI/180
  return airports.map(a=>{
    const d1=(a.point.lat-point.lat)*rad, d2=(a.point.lng-point.lng)*rad
    const h=Math.sin(d1/2)**2 + Math.cos(a.point.lat*rad)*Math.cos(point.lat*rad)*Math.sin(d2/2)**2
    return {...a,distanceKm:12742.0176*Math.asin(Math.sqrt(Math.min(1,h)))}
  }).sort((a,b)=>a.distanceKm-b.distanceKm).slice(0,Math.max(0,limit))
}
export function searchLocalPlaces(query:string,limit=20,language:Language='ko'):GeoResult[] {
  const q=norm(query)
  if (!q) return []
  return labels.flatMap(({properties:p,geometry:g},i)=>{
    const region=p.region && /^[A-Z]{2}$/.test(p.region) ? p.region : undefined
    const ordinal=ordinals[i]
    // English remains searchable even if the user has never selected the English map.
    const name=language==='ko'?p.name:ordinal!==undefined?cityLabel(ordinal,language,cityNames[language][ordinal]??p.name):
      region?countryDisplay(region,language)?.name??p.name:p.name
    const words=[p.name,name]
    if (ordinal!==undefined) words.push(cityNames.en[ordinal]??'')
    else if (region) words.push(country(region)?.name??'',country(region)?.english??'',regionName(region,language))
    const normalized=words.map(norm)
    const rank=normalized.includes(q)?0:normalized.some(n=>n.startsWith(q))?1:normalized.some(n=>n.includes(q))?2:4
    const [lng,lat]=g.coordinates
    return rank===4?[]:[{rank,place:{name,region,point:{lng,lat},sourceId:'ne-'+i,kind:p.city?'city' as const:'country' as const}}]
  }).sort((a,b)=>a.rank-b.rank).slice(0,Math.max(0,limit)).map(r=>r.place)
}
export function visaReference(passport:string,destination:string) {
  const from=passport.toUpperCase(),to=destination.toUpperCase()
  if (!/^[A-Z]{2}$/.test(from) || !/^[A-Z]{2}$/.test(to)) return
  const value=passports[from]?.[to]
  if (value===undefined) return
  return {passport:from,destination:to,value,asOf:'2025-01-12',source:'Passport Index',
    notice:(country(from)?.name ?? from)+' 일반여권·관광 목적 기준 참고값입니다. 오래된 자료이므로 해당국 대사관에서 확인하세요.',
    officialUrl:'https://www.0404.go.kr/'}
}
