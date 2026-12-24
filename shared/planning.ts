import type { Holiday, HolidayId } from './api.ts'
import type { Day } from './model.ts'

const dayMs=86400000
const day=(ms:number)=>new Date(ms).toISOString().slice(0,10)
const isPublic=(h:Holiday)=>h.national && h.types.includes('Public')
// 관공서의 공휴일에 관한 규정 제2조·제3조 (대통령령 제36290호)
// https://www.law.go.kr/LSW/lsLinkCommonInfo.do?lsJoLnkSeq=1027161473
// https://www.law.go.kr/lsInfoP.do?lsiSeq=285779&viewCls=lsRvsDocInfoR
// Nager 명칭 → 법정 공휴일. 음력 날짜는 공급자 자료를 쓰고 명칭으로 대체 대상만 구분한다.
const krDays:[RegExp,string,HolidayId,Day?][]=[
  [/^(설(날)?(연휴|전날|다음날)?|lunarnewyear|koreannewyear|seollal)$/,'설날','seollal','2013-11-05'],
  [/^(추석(연휴|전날|다음날)?|chuseok)$/,'추석','chuseok','2013-11-05'],
  [/^(어린이날|childrensday)$/,'어린이날','children','2013-11-05'],
  [/^(삼일절|31절|independencemovementday)$/,'삼일절','marchFirst','2021-08-04'],
  [/^(광복절|liberationday)$/,'광복절','liberation','2021-08-04'],
  [/^(개천절|nationalfoundationday)$/,'개천절','foundation','2021-08-04'],
  [/^(한글날|hange?ulday)$/,'한글날','hangul','2021-08-04'],
  [/^(부처님오신날|석가탄신일|buddhasbirthday)$/,'부처님오신날','buddha','2023-05-04'],
  [/^(기독탄신일|성탄절|크리스마스|christmas(day)?)$/,'기독탄신일','christmas','2023-05-04'],
  [/^(노동절|근로자의날|labou?rday)$/,'노동절','labour','2026-05-01'],
  [/^(제헌절|constitutionday)$/,'제헌절','constitution','2026-05-11'],
  [/^(신정|1월1일|newyearsday)$/,'1월 1일','newYear'],
  [/^(현충일|memorialday)$/,'현충일','memorial']
]

const ruleFor=(name:string)=>{
  const key=name.toLowerCase().replace(/[\s'’·.]/g,'')
  return krDays.find(([pattern])=>pattern.test(key))
}
const substituteSuffix=' 대체공휴일 (규칙 계산)'
// A foreign holiday with the same English name (e.g. Memorial Day) need
// not refer to the Korean observance. Only share unambiguous labels.
export function identifyHoliday(h:Holiday,region:string):Holiday {
  if (h.holidayId) return h
  if (h.computed) {
    // Older demo rows contain only our exact calculated label and the flag.
    if (region!=='KR'||!h.name.endsWith(substituteSuffix)) return h
    const label=h.name.slice(0,-substituteSuffix.length)
    const ids=label.split('·').map(part=>krDays.find(rule=>rule[1]===part)?.[2])
    if (!ids.every(id=>id!==undefined)) return h
    return {...h,holidayId:ids[0],...(ids.length>1?{holidayIds:ids}:{}),
      detail:{messageId:'holidays.substitute',params:{label}}}
  }
  const id=ruleFor(h.name)?.[2]
  return id && (region==='KR' || id==='newYear' || id==='christmas' || id==='labour')
    ? {...h,holidayId:id} : h
}

/** 한국 전국 공휴일에만 적용. 같은 원일에 여러 명칭이 겹쳐도 대체일은 하루다. */
export function withKoreanSubstitutes(rows:readonly Holiday[]):Holiday[] {
  const blocked=new Set<Day>(), supplied=new Set<Day>()
  const statutory=new Map<Day,Map<string,Day|undefined>>()
  for (const h of rows) {
    if (!isPublic(h)) continue
    if (h.computed || /대체|substitute|observed|in lieu/i.test(h.name)) {
      supplied.add(h.date)
      continue
    }
    // 선거일·임시공휴일도 대체일 배치에서는 피하지만 제3조 제1항 제3호의 중복 사유는 아니다.
    blocked.add(h.date)
    const rule=ruleFor(h.name)
    if (!rule) continue
    if (!statutory.has(h.date)) statutory.set(h.date,new Map())
    statutory.get(h.date)!.set(rule[1],rule[3])
  }
  const result=[...rows]
  for (const date of [...statutory.keys()].sort()) {
    const list=statutory.get(date)!
    let ms=Date.parse(date)
    if (!Number.isFinite(ms)) continue
    const dow=new Date(ms).getUTCDay()
    const reasons=[...list].filter(([label,since])=>since && date>=since &&
      (dow===0 || (dow===6 ? label!=='설날' && label!=='추석' : list.size>1)))
    if (!reasons.length) continue
    // 제3조 ②·③. 서로 다른 원일의 대체일이 겹치면 뒤로 보내며 토요일도 건너뛴다.
    do { ms+=dayMs } while ([0,6].includes(new Date(ms).getUTCDay()) || blocked.has(day(ms)))
    const next=day(ms)
    blocked.add(next)
    if (supplied.has(next)) continue
    const label=reasons.map(([name])=>name).join('·')
    result.push({date:next,name:label+substituteSuffix,national:true,types:['Public'],subdivisions:[],computed:true})
  }
  return result.sort((a,b)=>a.date.localeCompare(b.date)).map(h=>identifyHoliday(h,'KR'))
}

export type HolidayWindow = {start:Day,end:Day,days:number,leaveDays:number,leaveDates:Day[],holidays:Holiday[]}
// National holidays only. Include complete neighbouring weekends, including at year boundaries.
export function holidayWindows(holidays:readonly Holiday[],maxLeave=2) {
  const days=holidays.filter(isPublic)
  const holidayDates=new Set(days.map(h=>h.date))
  const rest=(ms:number)=>[0,6].includes(new Date(ms).getUTCDay()) || holidayDates.has(day(ms))
  const windows=new Map<string,HolidayWindow>()
  const budget=Math.min(5,Math.max(0,Math.trunc(maxLeave)))
  for (const h of days) {
    const middle=Date.parse(h.date)
    if (!Number.isFinite(middle)) continue
    let start=middle,used=0
    for (;used<=budget;start-=dayMs) {
      if (!rest(start)) {used++;continue}
      if (rest(start-dayMs)) continue
      const leaveDates:Day[]=[]
      for (let end=start;leaveDates.length<=budget;end+=dayMs) {
        if (!rest(end)) {leaveDates.push(day(end));continue}
        if (end<middle || end-start<2*dayMs || rest(end+dayMs)) continue
        const from=day(start),to=day(end)
        windows.set(from+to,{start:from,end:to,days:(end-start)/dayMs+1,leaveDays:leaveDates.length,
          leaveDates:[...leaveDates],holidays:days.filter(d=>d.date>=from && d.date<=to)})
      }
    }
  }
  return [...windows.values()].sort((a,b)=>a.start.localeCompare(b.start)||a.days-b.days)
}
function localAt(instant:number,zone:string) {
  const fmt=new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
  const p=Object.fromEntries(fmt.formatToParts(instant).map(t=>[t.type,t.value]))
  const local=p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute
  const offsetMinutes=Date.parse(local+':00Z')/60000-Math.floor(instant/60000)
  return {zone,local,offsetMinutes}
}
export function compareLocalTimes(instant:string,fromZone:string,toZone:string) {
  if (!/(Z|[+-]\d{2}:\d{2})$/.test(instant)) throw new RangeError('UTC 또는 오프셋이 있는 시각이 필요합니다.')
  const ms=Date.parse(instant)
  const from=localAt(ms,fromZone),to=localAt(ms,toZone)
  return {from,to,differenceMinutes:to.offsetMinutes-from.offsetMinutes}
}
function asInstant(value:string,zone:string) {
  const local=value.replace(' ','T')
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(local)) return
  const ms=Date.parse(local+':00Z')
  if (!Number.isFinite(ms)) return
  const offsets=new Set([-dayMs,0,dayMs].map(n=>localAt(ms+n,zone).offsetMinutes))
  const instants=[...offsets].map(offset=>ms-offset*60000).filter(t=>localAt(t,zone).local===local)
  if (instants.length===1) return instants[0]
}
export function daylightMinutes(arrivalLocal:string,sunsetLocal:string,zone:string) {
  if (arrivalLocal.slice(0,10)!==sunsetLocal.slice(0,10)) return
  const arrival=asInstant(arrivalLocal,zone),sunset=asInstant(sunsetLocal,zone)
  if (arrival!==undefined && sunset!==undefined) return Math.max(0,(sunset-arrival)/60000)
}
