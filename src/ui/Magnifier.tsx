import { useLayoutEffect, useRef, type CSSProperties } from 'react'
import { X } from 'lucide-react'
import { t } from '../app/i18n/index.ts'
import { Glass } from './Glass.tsx'
import { useLayer } from './layer.ts'
import { clamp, springQuint, tween } from './motion.ts'

export type LensItem = {key:string,label:string,meta?:string,color?:string}
/** 05 Liquid Magnifier. 가까이 모인 장소를 렌즈 둘레로 펼치고, 같은 자리(list)는 날짜 목록으로 연다. 화면 좌표를 받는다. */
export function Magnifier({x,y,items,more = 0,list,title,onPick,onMore,onClose}:
  {x:number,y:number,items:LensItem[],more?:number,list?:boolean,title:string,onPick:(key:string)=>void,onMore?:()=>void,onClose:()=>void}) {
  const root = useRef<HTMLDivElement>(null)
  const ring = !list && items.length <= 8
  // 화면 가장자리에서는 전체가 보이도록 렌즈를 안으로 옮긴다
  const cx = clamp(x,ring ? 250 : 180,Math.max(250,innerWidth-(ring ? 250 : 200))), cy = clamp(y,190,Math.max(190,innerHeight-(ring ? 190 : 260)))
  useLayer(root,onClose)
  useLayoutEffect(()=>{
    const run = tween(), host = root.current!
    run.run(340,at=>host.style.setProperty('--open',springQuint(at,.12).toFixed(3)))
    return run.stop
  },[x,y])
  const rows = items.map((item,i)=>{
    const a = -Math.PI/2+i*2*Math.PI/items.length
    const style:object = ring ? {'--dx':Math.cos(a)*168+'px','--dy':Math.sin(a)*128+'px'} : {}
    return <button key={item.key} type="button" onClick={()=>onPick(item.key)} style={{...style,'--c':item.color} as CSSProperties}>
      <i/><span>{item.label}{item.meta && <small>{item.meta}</small>}</span></button>
  })
  return <div className="magnifier-veil" onPointerDown={e=>{ if (e.target === e.currentTarget) onClose() }}>
    <div ref={root} className="magnifier" data-ring={ring} role="dialog" aria-label={title} style={{left:cx,top:cy}}>
      {ring ? <><Glass className="lens magnifier-lens" refract={{bezel:34,amp:7,mag:.34,dispersion:false}} aria-hidden/>{rows}</>
        : <Glass className="magnifier-list text"><header><strong>{title}</strong><button type="button" className="icon" aria-label={t('common.close')} onClick={onClose}><X/></button></header>
          <div data-scroll="cluster">{rows}{more > 0 && (onMore ? <button type="button" className="magnifier-more" onClick={onMore}>{t('ui.morePlaces',{n:more})}</button> : <p>{t('ui.restPlaces',{n:more})}</p>)}</div></Glass>}
    </div>
  </div>
}
