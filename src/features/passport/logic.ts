// 여권과 연도 회고의 계산. 순수 함수만 둔다(tests/ui/passport.test.ts).
import { summarize, type DateValue, type Region, type Trip } from '../../../shared/index.ts'
import { dateKey, moments, type Moment } from '../../app/derive.ts'
import { samePlace } from '../compare/logic.ts'

/** 지역 코드만으로 정해지는 씨앗. 같은 나라는 언제 어디서나 같은 스탬프다. */
export function seedOf(region:string) {
  let h = 2166136261
  for (const c of region+'·stamp') h = Math.imul(h^c.codePointAt(0)!,16777619)
  h ^= h>>>13; h = Math.imul(h,1540483477); h ^= h>>>15
  return h>>>0
}
export type Look = {shape:number,tilt:number,motif:number,ink:number,ticks:number,dx:number,dy:number}
export function lookOf(region:string):Look {
  const s = seedOf(region), at = (shift:number,n:number) => (s>>>shift)%n
  return {shape:at(0,6),tilt:at(3,27)-13,motif:at(8,6),ink:at(12,4),ticks:24+at(15,5)*6,dx:at(18,13)-6,dy:at(22,11)-5}
}

export const continents = ['아시아','유럽','아프리카','북아메리카','남아메리카','오세아니아','남극'] as const
export type Continent = typeof continents[number]
const members:Record<Continent,string> = {
  아시아:'AF AE AM AZ BD BH BN BT CC CN CX CY GE HK ID IL IN IO IQ IR JO JP KG KH KP KR KW KZ LA LB LK MM MN MO MV MY NP OM PH PK PS QA SA SG SY TH TJ TL TM TR TW UZ VN YE',
  유럽:'AD AL AT AX BA BE BG BY CH CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SJ SK SM UA VA XK',
  아프리카:'AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG EH ER ET GA GH GM GN GQ GW KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RE RW SC SD SH SL SN SO SS ST SZ TD TG TN TZ UG YT ZA ZM ZW',
  북아메리카:'AG AI AW BB BL BM BQ BS BZ CA CR CU CW DM DO GD GL GP GT HN HT JM KN KY LC MF MQ MS MX NI PA PM PR SV SX TC TT US VC VG VI',
  남아메리카:'AR BO BR CL CO EC FK GF GY PE PY SR UY VE',
  오세아니아:'AS AU CK FJ FM GU KI MH MP NC NF NR NU NZ PF PG PN PW SB TK TO TV UM VU WF WS',
  남극:'AQ BV GS HM TF'
}
const home = new Map((Object.keys(members) as Continent[]).flatMap(c=>members[c].split(' ').map(code=>[code,c] as const)))
export const continentOf = (region:string) => home.get(region)
export const sizeOf = (c:Continent) => members[c].split(' ').length

export type Mark = {region:Region,date:DateValue,uncertain:boolean,
  /** 날짜를 전혀 모르는 방문이 섞여 있는가. 달까지 아는 방문은 여기 들지 않는다. */
  undated:boolean,year?:number,first:Moment}
/** 나라·지역마다 하나. 첫 방문 날짜는 shared/stats의 규칙을 그대로 쓴다. */
export function marksOf(trips:readonly Trip[]):Mark[] {
  const {stamps} = summarize(trips), rows = moments(trips).filter(m=>m.entry.kind === 'visit')
  return [...stamps].map(([region,{date,uncertain}])=>{
    const key = dateKey(date), here = rows.filter(m=>m.place?.region === region)
    return {region,date,uncertain,undated:here.some(m=>!m.key),...(key && {year:+key.slice(0,4)}),first:here.find(m=>m.key === key) ?? here[0]}
  }).sort((a,b)=>{ const x = dateKey(a.date), y = dateKey(b.date); return !x === !y ? x < y ? -1 : x > y ? 1 : 0 : x ? -1 : 1 })
}

export type Recap = {rows:Moment[],exact:Moment[],loose:Moment[],regions:Region[],days:number,
  /** fresh: 첫 방문이 확실한 곳. maybe: 확인된 가장 이른 기록이 이 해지만 더 이른 방문이 있을 수 있는 곳 */
  fresh:Region[],maybe:Region[],months:number[],top:{name:string,days:number}[],covers:Moment[]}
/** 한 해. 셈은 shared/stats 기준이고, 경유와 메모만 있어도 기록이 있는 해다. 연도만 아는 기록은 따로 모은다. */
export function recapOf(trips:readonly Trip[],year:number):Recap {
  const {regions,days} = summarize(trips,{start:year+'-01-01',end:year+'-12-31'}), marks = marksOf(trips).filter(m=>m.year === year), rows = moments(trips,true).filter(m=>m.year === year), exact = rows.filter(m=>m.key.length > 4)
  const months = Array<number>(12).fill(0)
  for (const d of days) months[+d.slice(5,7)-1]++
  // 머문 곳: 같은 자리의 서로 다른 날 수. 이름은 담을 때의 언어로 적히므로 이름이 달라도 자리가 같으면 한 곳이다.
  const stays:{at:Moment,name:string,days:Set<string>}[] = []
  for (const m of exact) if (m.entry.kind === 'visit' && m.place && m.key.length === 10) {
    const {name,region} = m.place, s = stays.find(s=>(s.name === name && s.at.place!.region === region) || samePlace(s.at,m))
    if (s) s.days.add(m.key); else stays.push({at:m,name,days:new Set([m.key])})
  }
  const most = Math.max(0,...stays.map(s=>s.days.size))
  return {rows,exact,loose:rows.filter(m=>m.key.length === 4),regions:[...regions],days:days.size,months,
    fresh:marks.filter(m=>!m.uncertain).map(m=>m.region),maybe:marks.filter(m=>m.uncertain).map(m=>m.region),
    // 모두 하루씩이면 가장 많이 머문 곳을 고르지 않는다
    top:most > 1 ? stays.filter(s=>s.days.size === most).map(s=>({name:s.name,days:most})) : [],
    covers:[...exact.filter(m=>m.cover && m.entry.kind !== 'transit')].sort((a,b)=>+b.entry.favorite-+a.entry.favorite).slice(0,3)}
}
