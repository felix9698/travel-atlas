import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { clamp, dampFactor, lerp, loop, motion } from './motion.ts'

/** 09 Fluid Toggle. 손잡이가 속도만큼 24% 늘어났다 돌아온다(09-fluid-toggle:391-396, 504). 끌어도 된다. */
export function Toggle({checked,onChange,label,on,off}:{checked:boolean,onChange:(yes:boolean)=>void,label:string,on?:ReactNode,off?:ReactNode}) {
  const node = useRef<HTMLButtonElement>(null)
  const now = useRef({checked,onChange})
  now.current = {checked,onChange}
  const go = useRef<((yes:boolean)=>void)|null>(null)
  useLayoutEffect(()=>{
    const root = node.current!, knob = root.querySelector<HTMLElement>('i')!
    let val = +now.current.checked, target = val, vel = 0, drag:{x:number,from:number,far:number}|null = null, skip = false
    const travel = () => root.clientWidth-knob.offsetWidth-6
    const put = () => {
      const s = Math.min(1,Math.abs(vel))
      knob.style.transform = `translateX(${val*travel()}px) scale(${1+.24*s},${1-.1*s})`
      root.style.setProperty('--on',val.toFixed(3))
    }
    const run = loop(dt=>{
      const was = val
      val = motion.reduced ? target : lerp(val,target,dampFactor(12.5,dt))
      vel = motion.reduced ? 0 : lerp(vel,(val-was)/Math.max(dt,.004)/7,dampFactor(13,dt))
      const busy = !!drag || Math.abs(val-target) > .002 || Math.abs(vel) > .01
      if (!busy) { val = target; vel = 0 }
      put()
      return busy
    })
    go.current = yes => { target = +yes; run.wake() }
    const down = (e:PointerEvent) => { drag = {x:e.clientX,from:val,far:0}; root.setPointerCapture(e.pointerId) }
    const move = (e:PointerEvent) => {
      if (!drag) return
      const d = e.clientX-drag.x
      drag.far = Math.max(drag.far,Math.abs(d))
      if (drag.far > 4) { target = clamp(drag.from+d/travel(),0,1); run.wake() }
    }
    const up = () => {
      if (!drag) return
      skip = drag.far > 4
      drag = null
      if (!skip) return
      // 끌고 난 뒤의 click이 오지 않는 경우에도 다음 키 입력을 삼키지 않는다
      setTimeout(()=>{ skip = false })
      const yes = target > .5
      go.current!(yes)
      if (yes !== now.current.checked) now.current.onChange(yes)
    }
    const click = () => { if (skip) skip = false; else now.current.onChange(!now.current.checked) }
    root.addEventListener('pointerdown',down); root.addEventListener('pointermove',move)
    root.addEventListener('pointerup',up); root.addEventListener('pointercancel',up); root.addEventListener('click',click)
    put()
    return () => {
      root.removeEventListener('pointerdown',down); root.removeEventListener('pointermove',move)
      root.removeEventListener('pointerup',up); root.removeEventListener('pointercancel',up); root.removeEventListener('click',click)
      run.stop()
    }
  },[])
  useLayoutEffect(()=>{ go.current?.(checked) },[checked])
  return <button ref={node} type="button" role="switch" aria-checked={checked} aria-label={label} title={label} className="toggle">
    <span>{off}</span><span>{on}</span><i>{checked ? on : off}</i></button>
}
