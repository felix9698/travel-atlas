import type { Moment } from '../../app/derive.ts'
import { pairsOf, samePlace } from '../compare/logic.ts'

/** 이 장소와 같은 자리의 짝. 보고 있는 방문이 가장 이른 해도 가장 늦은 해도 아니어도, 다른 여행의 방문이어도 찾는다. */
export function pairAt(rows:readonly Moment[],tripId?:string,placeId?:string) {
  const here = rows.filter(m=>m.tripId === tripId && m.place?.id === placeId && m.entry.kind === 'visit' && m.cover)
  return pairsOf(rows).find(([first])=>here.some(m=>samePlace(first,m)))
}
