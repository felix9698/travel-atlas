// 탐색의 조건과 결과를 실제 지도 위에. 금액은 지금 쓸 수 있는 실제 응답일 때만 핀에 적는다.
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Point } from '../../../shared/index.ts'
import { atlas } from '../../app/atlas.ts'
import { setStage } from '../../app/stage.ts'
import { amend, getState, useApp } from '../../app/state.ts'
import type { MapEvent, MapPin, RoutePart } from '../../map/index.ts'
import { useCatalog, useKept } from '../plan/data.ts'
import { stamp } from '../plan/kit.tsx'
import { comma, kmText, moneyText } from '../plan/logic.ts'
import { airportText } from '../plan/pickers.tsx'
import { t } from './i18n/index.ts'
import { current, type Cond, type Price, type Target } from './logic.ts'

export type Spot = {key:string,point:Point,label:string,meta?:string,price?:Price,low?:boolean,kind?:MapPin['kind'],onPick?:()=>void}
/** 목록과 지도가 함께 가리키는 곳 */
export const useOver = () => useKept<string|undefined>('x-over',undefined)

/** 핀의 글. 금액은 지금 쓸 수 있을 때만 badge에 싣고, 기준과 다시 쓴 답의 조회 시각은 이름 쪽에 둔다. */
const told = (s:Spot) => current(s.price) && s.price!.money ? {badge:moneyText(s.price!.money),note:[s.low && t('map.low'),s.price!.basis,s.price!.state === 'kept' && s.price!.at && t('map.searched',{at:stamp(s.price!.at)})].filter(Boolean).join(comma())} : {badge:undefined,note:''}

// 뒤로 가기로 돌아왔을 때는 셸이 되돌린 카메라를 덮지 않는다
let popped = 0
addEventListener('popstate',()=>{ popped = Date.now() })
// 마지막으로 맞춘 틀. 구역이나 찾기 방식만 바꿔 이 부품이 새로 올라와도 같은 틀이면 다시 맞추지 않는다. 탐색을 떠나면 잊는다.
let framed:{key:string,end:string}|undefined
export const forgetFrame = () => { framed = undefined }
const choosingOf = (key:string) => key+' near'
const none:RoutePart[] = []
/** 핀과 이름표가 창 끝과 패널에 걸리지 않게 바깥으로 조금 넓힌 점들 */
function roomy(points:Point[]) {
  const base = points[0].lng, xs = points.map(p=>((p.lng-base+540)%360)-180), ys = points.map(p=>p.lat), mid = (v:number[]) => (Math.min(...v)+Math.max(...v))/2, cx = mid(xs), cy = mid(ys)
  return [...points,...points.map((_,i)=>({lng:((base+cx+(xs[i]-cx)*1.24+540)%360)-180,lat:Math.max(-80,Math.min(82,cy+(ys[i]-cy)*1.3))}))]
}
/** 출발지, 후보 핀, 예정선을 무대에 올린다. 구역마다 하나만 쓴다. main은 아무것도 가리키지 않을 때 고른 곳. */
export function OnMap({origin,spots,lines,frame,main}:{origin?:string,spots:Spot[],lines?:Point[],frame?:{key:string,points:Point[],end?:Point},main?:string}) {
  const catalog = useCatalog(), port = origin ? catalog?.searchAirports(origin,1)[0] : undefined, from = port?.iata === origin ? port : undefined
  const [over,setOver] = useOver(), tip = useRef<HTMLDivElement>(null), at = over ?? main, now = spots.find(s=>s.key === at), said = now && told(now), picked = useApp(s=>s.view.selection.pinKey)
  const live = useRef({spots}); live.current = {spots}
  // 내용이 같으면 같은 배열. 새 배열이면 지도가 묶음을 다시 센다.
  const pinText = JSON.stringify([from && {key:'x:from',entryIds:[],point:from.point,kind:'transit',label:t('map.from',{iata:from.iata})},
    ...spots.map(s=>({key:s.key,entryIds:[],point:s.point,kind:s.kind ?? 'plan',...(({badge,note})=>({label:[s.label,note].filter(Boolean).join(comma()),badge}))(told(s))}))].filter(Boolean))
  const pins = useMemo(()=>JSON.parse(pinText) as MapPin[],[pinText])
  const lineText = JSON.stringify(lines ?? []), fromText = JSON.stringify(from?.point ?? null)
  const route = useMemo(()=>{ const a = JSON.parse(fromText) as Point|null; return a ? (JSON.parse(lineText) as Point[]).map((to):RoutePart=>({from:a,to,kind:'planned',mode:'flight'})) : none },[lineText,fromText])
  useEffect(()=>{
    const onEvent = (e:MapEvent) => {
      if (e.type === 'anchor') {
        const n = tip.current
        if (n) { n.dataset.on = String(e.visible); n.style.transform = `translate(${e.x}px,${e.y-(e.clustered ? e.radius ?? 16 : e.radius === 24 ? 56 : 12)}px)` }
        return
      }
      if (getState().picking) return
      if (e.type === 'pinHover') { setOver(e.entered && e.pinKey !== 'x:from' ? e.pinKey : undefined); return true }
      if (e.type === 'pin') { setOver(undefined); live.current.spots.find(s=>s.key === e.pinKey)?.onPick?.(); return true }
      return e.type === 'region' || e.type === 'point'
    }
    setStage({pins,route,selected:at ? {pinKey:at} : {},onEvent})
  },[pins,route,at])
  useEffect(()=>()=>{ setOver(undefined); setStage(null) },[])
  // 가까운 핀이 묶여 있으면 셸의 돋보기 목록에서 고른다. 여행 핀이 아니므로 선택으로 남기지 않는다.
  useEffect(()=>{ if (picked?.startsWith('x:')) { amend({selection:{}}); live.current.spots.find(s=>s.key === picked)?.onPick?.() } },[picked])
  // end는 틀은 그대로인데 자리만 바뀔 수 있는 끝(같은 도시의 도착 공항)이다. 그때는 배율을 풀지 않고 따라간다.
  const key = frame?.key, end = frame?.end ? `${frame.end.lng},${frame.end.lat}` : ''
  useEffect(()=>{
    const was = framed
    framed = key ? {key,end} : undefined
    if (!key || Date.now()-popped < 700) return
    const {points} = frame!
    // 공항을 고르고 나왔을 때도 같은 곳을 보던 중이다
    if (was && (was.key === key || was.key === choosingOf(key))) { if (frame!.end && was.end !== end) atlas.reveal(frame!.end); return }
    if (points.length > 1) atlas.fit(roomy(points)); else if (points[0]) atlas.place(points[0],4.6)
  },[key,end])
  return createPortal(<div className="x-tip" ref={tip} key={at} data-on={false} aria-hidden>{now && <span><b>{now.label}</b>{(said!.badge || now.meta) && <small>{[said!.badge,said!.note,now.meta].filter(Boolean).join(comma())}</small>}</span>}</div>,document.querySelector('.app') ?? document.body)
}

/** 조건 하나를 지도에: 출발 공항과 목적지, 그 사이 예정선. 공항을 아직 고르지 않았거나 다시 고르는 중이면 가까운 공항도 핀으로 놓는다. */
export function TargetMap({cond,price,onTo}:{cond:Cond,price?:Price,onTo:(t:Target)=>void}) {
  const catalog = useCatalog(), [near] = useKept('x-near',false), {to,origin} = cond, find = (code:string) => { const a = code ? catalog?.searchAirports(code,1)[0] : undefined; return a?.iata === code ? a : undefined }
  const port = find(to.airport), from = find(origin), choosing = !!to.point && (near || !port), at = choosing ? to.point : port?.point ?? to.point
  const spots:Spot[] = at ? [{key:'x:to',point:at,label:[to.name,port && !choosing && port.iata].filter(Boolean).join(' '),price:choosing ? undefined : price,kind:choosing ? 'wish' : 'plan'}] : []
  const ports = choosing ? catalog?.nearestAirports(to.point!,5) ?? [] : []
  for (const a of ports) spots.push({key:'x:'+a.iata,point:a.point,label:airportText(catalog,a.iata),meta:t('map.straight',{km:kmText(a.distanceKm)}),kind:a.iata === to.airport ? 'plan' : 'transit',onPick:()=>onTo({...to,airport:a.iata})})
  // 지도에서 공항을 고를 때는 도심 핀이 가까운 공항과 한 묶음이 되어 누를 수 없게 하므로 빼 둔다
  if (near && ports.length) spots.shift()
  const line = port?.point ?? to.point, key = [origin,to.name,(to.point ?? at)?.lng].join()
  return <OnMap origin={origin} spots={spots} main={near && ports.length ? port && 'x:'+port.iata : at && 'x:to'} lines={line ? [line] : []}
    frame={catalog && at ? near && to.point ? {key:choosingOf(key),points:[at,...ports.map(a=>a.point)],end:port?.point} : {key,points:[...(from ? [from.point] : []),at],end:at} : undefined}/>
}
