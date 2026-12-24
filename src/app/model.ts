// 상태 + derive를 묶어 화면과 지도가 같은 결과를 나눠 쓴다. 자료가 같으면 같은 참조를 돌려준다.
import { summarize, type Trip } from '../../shared/index.ts'
import { moments, pickToday, timeline, type Moment } from './derive.ts'
import { useApp, type State } from './state.ts'
import type { Archive } from './source.ts'

function once<A extends unknown[],T>(fn:(...args:A)=>T) {
  let last:A|undefined, value:T
  return (...args:A) => {
    if (!last || args.length !== last.length || args.some((a,i)=>a !== last![i])) { value = fn(...args); last = args }
    return value
  }
}
const none:Trip[] = []
export const allMoments = once((data:Archive|null)=>moments(data?.trips ?? none))
/** 경유까지 모두 */
export const allEntries = once((data:Archive|null)=>moments(data?.trips ?? none,true))
const line = once((rows:Moment[],today:string)=>timeline(rows,today))
const today = once((rows:Moment[],day:string)=>pickToday(rows,day))
const range = (year?:number) => year ? {start:year+'-01-01',end:year+'-12-31'} : {}
export const stats = once((data:Archive|null,year?:number)=>summarize(data?.trips ?? none,range(year)))
export const timelineOf = (s:State) => line(allMoments(s.data),s.day)
export const todayOf = (s:State) => today(allMoments(s.data),s.day)
/** 카드·눈금·이동선이 함께 가리키는 기록 */
export function momentOf(s:State) {
  const id = s.preview ?? s.view.momentId
  return (id && allMoments(s.data).find(m=>m.id === id)) || todayOf(s)?.moment
}
export const useMoment = () => useApp(momentOf)
export const isEmpty = (s:State) => !!s.data && !s.data.trips.length && !s.data.wishes.length && !s.data.goals.length && !s.data.issues.length
