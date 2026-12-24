import { useLayoutEffect, useRef } from 'react'
import { Glass } from './Glass.tsx'
import { clamp, dampFactor, glider, lerp, loop, motion } from './motion.ts'

/** 03 Segmented Capsule. 누르기, 끌기, 화살표 키로 고른다. */
export function Segmented<T extends string>({items,value,onChange,label}:
  {items:{id:T,label:string}[],value:T,onChange:(id:T)=>void,label:string}) {
  const node = useRef<HTMLDivElement>(null)
  const index = Math.max(0,items.findIndex(i=>i.id === value))
  const now = useRef({index,items,onChange})
  now.current = {index,items,onChange}
  const slide = useRef<((i:number)=>void)|null>(null)
  useLayoutEffect(()=>{
    const root = node.current!, g = glider(root.querySelector<HTMLElement>('.lens')!,{stretch:.2,squash:.05})
    const tabs = [...root.querySelectorAll<HTMLElement>('[role=tab]')], last = tabs.length-1
    const step = () => tabs.length > 1 ? tabs[1].offsetLeft-tabs[0].offsetLeft : 0
    let drag:{x:number,from:number,moved:boolean}|null = null, target = 0, vel = 0
    // 끄는 동안 위치 k=13.5, 속도 k=14 (03-segmented-capsule:473-475)
    const run = loop(dt=>{
      if (!drag) return false
      if (motion.reduced) { g.put(target); return false }
      const p = g.x, x = lerp(p,target,dampFactor(13.5,dt))
      vel = lerp(vel,clamp((x-p)/Math.max(dt,.004)/900,-1,1),dampFactor(14,dt))
      g.put(x,Math.abs(vel),.95)
      return true
    })
    const pick = (i:number) => {
      const {index:was,items:rows,onChange:change} = now.current
      g.to(i*step())
      if (i !== was) change(rows[i].id)
    }
    slide.current = i => g.to(i*step())
    const down = (e:PointerEvent) => { if (e.button) return; drag = {x:e.clientX,from:g.x,moved:false}; target = g.x; g.stop(); root.setPointerCapture(e.pointerId); run.wake() }
    const move = (e:PointerEvent) => {
      if (!drag) return
      const d = e.clientX-drag.x
      if (Math.abs(d) > 4) drag.moved = true
      if (drag.moved) { target = clamp(drag.from+d,0,step()*last); run.wake() }
    }
    const up = (e:PointerEvent) => {
      if (!drag) return
      const {moved} = drag
      drag = null
      pick(clamp(moved ? Math.round(target/step()) : Math.floor((e.clientX-root.getBoundingClientRect().left)/step()),0,last))
    }
    const cancel = () => { drag = null; slide.current!(now.current.index) }
    // 마우스는 pointerup이 처리한다. 보조 기술이나 코드가 보낸 click만 여기로 온다.
    const click = (e:MouseEvent) => { if (!e.detail) { const i = tabs.indexOf((e.target as HTMLElement).closest<HTMLElement>('[role=tab]')!); if (i >= 0) pick(i) } }
    const key = (e:KeyboardEvent) => {
      const d = {ArrowRight:1,ArrowLeft:-1}[e.key]
      if (d) { const i = clamp(now.current.index+d,0,last); pick(i); tabs[i].focus() }
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(Math.max(0,tabs.indexOf(document.activeElement as HTMLElement))) }
    }
    root.addEventListener('pointerdown',down); root.addEventListener('pointermove',move)
    root.addEventListener('pointerup',up); root.addEventListener('pointercancel',cancel); root.addEventListener('keydown',key); root.addEventListener('click',click)
    const observer = new ResizeObserver(()=>{ if (!drag) g.put(now.current.index*step()) })
    observer.observe(root)
    g.put(now.current.index*step())
    return () => {
      root.removeEventListener('pointerdown',down); root.removeEventListener('pointermove',move)
      root.removeEventListener('pointerup',up); root.removeEventListener('pointercancel',cancel); root.removeEventListener('keydown',key); root.removeEventListener('click',click)
      observer.disconnect(); run.stop(); g.stop()
    }
  },[items.length])
  const first = useRef(true)
  useLayoutEffect(()=>{ if (first.current) first.current = false; else slide.current?.(index) },[index])
  return <Glass className="capsule" role="tablist" aria-label={label} ref={node as never} style={{'--n':items.length} as never}>
    <Glass className="lens" refract={{bezel:18}} aria-hidden/>
    {items.map((item,i)=><button key={item.id} type="button" role="tab" aria-selected={i === index} tabIndex={i === index ? 0 : -1}>{item.label}</button>)}
  </Glass>
}
