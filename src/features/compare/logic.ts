// 같은 자리의 짝 찾기. 순수 함수(tests/ui/compare.test.ts).
import type { Moment } from '../../app/derive.ts'
import { distanceKm } from '../plan/logic.ts'
import { t } from './i18n/index.ts'

/** 좌표가 150m 안이거나, 좌표를 모르면 이름과 지역이 같은 곳 */
export function samePlace(a:Moment,b:Moment) {
  // 위도 .002도는 약 220m. 셈의 끝자리 오차로 정확히 150m인 곳이 밀려나지 않게 0.01mm를 봐준다.
  if (a.point && b.point) return Math.abs(a.point.lat-b.point.lat) < .002 && distanceKm(a.point,b.point) <= .15+1e-8
  return !!a.place && !!b.place && a.place.name === b.place.name && a.place.region === b.place.region
}
/** 사진이 있고 해가 다른 같은 자리의 짝. 같은 곳에서는 가장 먼 두 해를 고른다. 기록이 들어온 순서와 무관하다. */
export function pairsOf(rows:readonly Moment[]):[Moment,Moment][] {
  // ponytail: 기록 수의 제곱. 사진 있는 기록이 수천 건이면 격자로 나눈다
  const list = rows.filter(m=>m.cover && m.year && m.entry.kind === 'visit').sort((a,b)=>a.key < b.key ? -1 : a.key > b.key ? 1 : a.id < b.id ? -1 : 1), all:[Moment,Moment][] = []
  list.forEach((a,i)=>{ for (const b of list.slice(i+1)) if (a.year !== b.year && samePlace(a,b)) all.push([a,b]) })
  all.sort((p,q)=>(q[1].year!-q[0].year!)-(p[1].year!-p[0].year!))
  // 이미 고른 짝과 같은 자리의 기록은 다시 쓰지 않는다
  const out:[Moment,Moment][] = []
  for (const p of all) if (!out.some(o=>o.some(x=>p.some(y=>x === y || samePlace(x,y))))) out.push(p)
  return out.sort((p,q)=>list.indexOf(p[0])-list.indexOf(q[0]))
}
/** 두 날짜의 사이. 날짜를 어림한 만큼만 말한다. */
export function apart(a:Moment,b:Moment) {
  if (!a.key || !b.key) return ''
  const exact = a.key.length === 10 && b.key.length === 10, days = exact ? Math.round((Date.parse(b.key)-Date.parse(a.key))/864e5) : undefined
  const years = b.year!-a.year!
  if (!years && days !== undefined) return days ? t('apart.days',{n:days}) : t('apart.sameDay')
  if (!exact) return years ? t('apart.aboutYears',{n:years}) : t('apart.sameYear')
  let n = years*12+ +b.key.slice(5,7)-+a.key.slice(5,7)
  if (b.key.slice(8) < a.key.slice(8)) n--
  if (n <= 0) return t('apart.days',{n:days!})
  const y = Math.floor(n/12), m = n%12, inYears = y > 0 && t('apart.years',{n:y}), inMonths = m > 0 && t('apart.months',{n:m})
  return t('apart.after',{span:inYears && inMonths ? t('apart.both',{years:inYears,months:inMonths}) : inYears || inMonths || ''})
}
