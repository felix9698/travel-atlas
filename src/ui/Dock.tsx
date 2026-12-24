import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { Glass } from './Glass.tsx'
import { dampFactor, glider, lerp, loop, motion } from './motion.ts'

export type DockItem<T extends string> = {id:T,label:string,icon:ReactNode,accent?:boolean}
/** 01 Liquid Dock. 포인터가 다가오면 이웃 아이콘까지 들리고 선택 렌즈가 미끄러져 안착한다. accent 항목은 렌즈가 가지 않는 동작 버튼. */
export function Dock<T extends string>({items,value,onPick,label}:{items:DockItem<T>[],value:T,onPick:(id:T)=>void,label:string}) {
  const nav = useRef<HTMLElement>(null)
  const slide = useRef<(()=>void)|null>(null)
  const active = items.findIndex(i=>i.id === value && !i.accent)
  const at = useRef(active)
  at.current = active
  useLayoutEffect(()=>{
    const root = nav.current!, lens = root.querySelector<HTMLElement>('.lens')!, g = glider(lens)
    const buttons = [...root.querySelectorAll('button')], icons = buttons.map(b=>b.firstElementChild as HTMLElement)
    const center = (i:number) => buttons[i].offsetLeft+buttons[i].offsetWidth/2
    const spot = () => center(at.current)-lens.offsetWidth/2
    const show = () => { lens.style.visibility = at.current < 0 ? 'hidden' : '' }
    const place = () => { show(); if (at.current >= 0) g.put(spot()) }
    slide.current = () => {
      const hidden = lens.style.visibility === 'hidden'
      show()
      if (at.current >= 0) hidden ? g.put(spot()) : g.to(spot())
    }
    // 가우스 거리로 이웃까지 들린다. 감쇠 k=16 (01-liquid-dock:545)
    let px:number|null = null
    const lift = buttons.map(()=>0)
    const run = loop(dt=>{
      let busy = false
      icons.forEach((icon,i)=>{
        const to = px === null ? 0 : Math.exp(-(((px-center(i))/62)**2))
        lift[i] = lerp(lift[i],to,dampFactor(16,dt))
        if (Math.abs(lift[i]-to) < .002) lift[i] = to
        else busy = true
        icon.style.transform = lift[i] ? `translateY(${-9*lift[i]}px) scale(${1+.2*lift[i]})` : ''
      })
      return busy
    })
    const move = (e:PointerEvent) => { if (!motion.reduced) { px = e.clientX-root.getBoundingClientRect().left; run.wake() } }
    const leave = () => { px = null; run.wake() }
    root.addEventListener('pointermove',move)
    root.addEventListener('pointerleave',leave)
    const observer = new ResizeObserver(place)
    observer.observe(root)
    place()
    return () => {
      root.removeEventListener('pointermove',move)
      root.removeEventListener('pointerleave',leave)
      observer.disconnect(); run.stop(); g.stop()
    }
  },[items.length])
  const first = useRef(true)
  useLayoutEffect(()=>{ if (first.current) first.current = false; else slide.current?.() },[active])
  return <Glass as="nav" className="dock" aria-label={label} refract={{bezel:31}} ref={nav}>
    <Glass className="lens" refract={{bezel:16}} aria-hidden/>
    {items.map(item=><button key={item.id} type="button" data-id={item.id} aria-current={item.id === value ? 'page' : undefined}
      onClick={()=>onPick(item.id)}><span>{item.accent ? <b className="dock-accent">{item.icon}</b> : item.icon}{item.label}</span></button>)}
  </Glass>
}
