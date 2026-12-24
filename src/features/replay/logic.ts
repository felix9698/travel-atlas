// 재생 순서와 이동선. 브라우저 API 없이 순수 함수만 둔다(tests/ui/replay.test.ts).
import type { Point, Trip } from '../../../shared/index.ts'
import type { Camera, RoutePart } from '../../../shared/map.ts'
import { dateKey, moments, type Moment } from '../../app/derive.ts'
import { distanceKm } from '../plan/logic.ts'

/** 한 장면. leg는 여기까지 오는 이동선의 번호다. 좌표를 모르거나 여행이 바뀌면 없다. */
export type Stop = {moment:Moment,leg?:number,first:boolean}
export type Course = {stops:Stop[],route:RoutePart[],km:number,trips:Trip[]}
/** 여행 하나 또는 한 해의 방문을 순서대로. 여행 안에서는 사용자가 정한 순서를 따르고, 여행끼리는 첫 날짜 순이다. 메모는 장소가 아니라 뺀다. */
export function courseOf(all:readonly Trip[],pick:{tripId?:string,year?:number},color?:(year?:number)=>string|undefined):Course {
  const stops:Stop[] = [], route:RoutePart[] = [], trips:{trip:Trip,key:string,rows:Moment[]}[] = []
  for (const trip of all) {
    if (pick.tripId ? trip.id !== pick.tripId : !pick.year) continue
    const by = new Map(moments([trip],true).map(m=>[m.entry.id,m]))
    const rows = trip.entries.map(e=>by.get(e.id)!).filter(m=>m.entry.kind !== 'note' && (!pick.year || m.year === pick.year))
    if (rows.length) trips.push({trip,rows,key:rows.map(m=>m.key).filter(Boolean).sort()[0] ?? dateKey(trip.start)})
  }
  trips.sort((a,b)=>a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
  let km = 0
  for (const {rows} of trips) rows.forEach((moment,i)=>{
    const from = rows[i-1]?.point, to = moment.point, moved = from && to && (from.lng !== to.lng || from.lat !== to.lat), tint = color?.(moment.year), mode = moment.entry.inboundMode
    stops.push({moment,first:!i,...(moved && {leg:route.length})})
    if (moved) { route.push({from,to,kind:'actual',...(mode && {mode}),...(tint && {color:tint})}); km += distanceKm(from,to) }
  })
  return {stops,route,km,trips:trips.map(t=>t.trip)}
}
/** 이만큼의 거리가 화면 너비 px에 들어오는 배율 */
export const zoomFor = (km:number,lat:number,px:number,lo = 2.3,hi = 13) => {
  return Math.max(lo,Math.min(hi,Math.log2(78.27*Math.cos(lat*Math.PI/180)*px/Math.max(km,.05))))
}
/** 도착점을 가운데 두고 출발점이 화면 안에 남는 카메라 */
export function cameraAt({stops,route}:Course,i:number,px:number):Camera|undefined {
  const {moment,leg} = stops[i], center = moment.point
  if (!center) return
  // 첫 장소는 다음 구간의 크기에 맞춰 시작한다
  const next = stops[i+1], part = leg !== undefined ? route[leg] : next?.leg !== undefined ? route[next.leg] : undefined
  return {center,zoom:part ? zoomFor(distanceKm(part.from,part.to),center.lat,px*.42) : 5,bearing:0,pitch:0}
}
/** 모든 곳이 들어오는 카메라. 날짜변경선을 넘는 여행도 짧은 쪽으로 잡는다. */
export function overview(points:readonly Point[],px:number,hi = 9):Camera|undefined {
  if (!points.length) return
  const base = points[0].lng, xs = points.map(p=>((p.lng-base+540)%360)-180), ys = points.map(p=>p.lat), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  const center = {lng:((base+(x0+x1)/2+540)%360)-180,lat:Math.max(-60,Math.min(66,(y0+y1)/2))}
  const span = Math.max((x1-x0)*111.3*Math.cos(center.lat*Math.PI/180),(y1-y0)*111.3*1.6)
  return {center,zoom:zoomFor(span,center.lat,px*.6,1.9,hi),bearing:0,pitch:0}
}
/** 읽을 시간(ms). 글이 길면 더 머문다. */
export const dwellOf = (m:Moment,sentence:string) => m.entry.kind === 'transit' ? 1100 : Math.min(5600,(m.cover ? 2600 : 1700)+sentence.length*48)
