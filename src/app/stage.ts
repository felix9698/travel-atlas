// 화면이 지도에 잠깐 올리는 내용(재생, 비교, 탐색 결과). 파생된 기록·계획 핀 대신 또는 함께 보인다. 사용법은 README.md.
import { useSyncExternalStore } from 'react'
import type { MapEvent, MapPin, Projection, RoutePart, RouteProgress, Selection } from '../map/index.ts'
import { getState, useApp } from './state.ts'

export type Stage = {
  pins?:MapPin[]
  /** replace(기본): 기록·계획 핀과 이동선 대신. add: 함께 */
  mode?:'replace'|'add'
  route?:RoutePart[], routeProgress?:RouteProgress
  selected?:Selection, comparePinKey?:string
  /** 이 무대 동안만. 설정에 저장하지 않는다. */
  projection?:Projection
  /** 도크·시간 눈금·집계·사진 카드를 숨긴다. Esc와 뒤로 가기는 그대로 듣는다. */
  chrome?:'minimal'
  /** true를 돌려주면 셸의 기본 처리(핀 선택, 나라 열기 등)를 건너뛴다 */
  onEvent?:(e:MapEvent)=>boolean|void
}
let stage:Stage|null = null, owner = ''
const watchers = new Set<()=>void>(), here = () => getState().view.mode+getState().view.screen
/** 부른 순간의 화면이 주인이다. 그 화면을 떠나면 저절로 비워진다. */
export function setStage(next:Stage|null) {
  if (next === stage) return
  stage = next; owner = here()
  watchers.forEach(fn=>fn())
}
/** 지금 화면이 올린 무대. 앞 화면의 것은 한 프레임도 비치지 않는다. */
export function useStage() {
  const now = useSyncExternalStore(fn=>{ watchers.add(fn); return () => { watchers.delete(fn) } },()=>stage)
  const at = useApp(s=>s.view.mode+s.view.screen)
  return now && owner === at ? now : null
}
/** 화면이 바뀐 뒤 앞 화면의 무대를 놓는다(셸이 부른다) */
export const dropStage = () => { if (stage && owner !== here()) setStage(null) }
