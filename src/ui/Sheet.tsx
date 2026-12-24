import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, X } from 'lucide-react'
import { t } from '../app/i18n/index.ts'
import { Glass } from './Glass.tsx'
import { dampFactor, lerp, loop, motion, clamp } from './motion.ts'

/** 오른쪽 패널. 너비 1100px 미만에서는 접을 수 있는 하단 시트가 된다(전환은 CSS).
 *  열 때 제목으로 초점을 옮기고 닫을 때 되돌린다. 본문만 스크롤하며 scrollKey로 뒤로 가기 때 위치를 되찾는다. */
export function Sheet({title,onClose,onBack,scrollKey,footer,children}:
  {title:string,onClose:()=>void,onBack?:()=>void,scrollKey:string,footer?:ReactNode,children?:ReactNode}) {
  const id = useId()
  const host = useRef<HTMLElement>(null)
  const head = useRef<HTMLHeadingElement>(null)
  const [folded,fold] = useState(false)
  const state = useRef({folded,moved:false})
  state.current.folded = folded
  useEffect(()=>{
    const before = document.activeElement as HTMLElement|null
    head.current!.focus({preventScroll:true})
    return () => { if (before?.isConnected) before.focus({preventScroll:true}) }
  },[])
  // 하단 시트 끌기: 손잡이를 따라오고 놓으면 접힘/펼침으로 안착한다. 손잡이 버튼과 키보드로도 같은 일을 한다.
  const settle = useRef<(()=>void)|null>(null)
  useLayoutEffect(()=>{
    const root = host.current!, grip = root.querySelector<HTMLElement>('.sheet-grip')!
    let y = 0, target = 0, drag:{y:number,from:number,far:number}|null = null
    const hidden = () => root.offsetHeight-84-parseFloat(getComputedStyle(root).paddingBottom)
    const run = loop(dt=>{
      y = motion.reduced ? target : lerp(y,target,dampFactor(16,dt))
      const busy = !!drag || Math.abs(y-target) > .4
      if (!busy) y = target
      root.style.transform = y ? `translateY(${y}px)` : ''
      return busy
    })
    settle.current = () => { target = state.current.folded && getComputedStyle(grip).display !== 'none' ? hidden() : 0; run.wake() }
    const down = (e:PointerEvent) => { drag = {y:e.clientY,from:y,far:0}; state.current.moved = false; grip.setPointerCapture(e.pointerId) }
    const move = (e:PointerEvent) => {
      if (!drag) return
      drag.far = Math.max(drag.far,Math.abs(e.clientY-drag.y))
      if (drag.far > 4) { state.current.moved = true; target = clamp(drag.from+e.clientY-drag.y,0,hidden()); run.wake() }
    }
    const up = () => {
      if (!drag) return
      drag = null
      if (!state.current.moved) return
      setTimeout(()=>{ state.current.moved = false })
      const next = target > hidden()/2
      if (next === state.current.folded) settle.current!()
      else fold(next)
    }
    grip.addEventListener('pointerdown',down); grip.addEventListener('pointermove',move)
    grip.addEventListener('pointerup',up); grip.addEventListener('pointercancel',up)
    // 넓은 창에서는 접을 수 없다. 접은 채 넓히면 펴서 본문이 잠기지 않게 한다.
    const resized = () => { if (getComputedStyle(grip).display === 'none') fold(false); settle.current!() }
    addEventListener('resize',resized)
    return () => {
      grip.removeEventListener('pointerdown',down); grip.removeEventListener('pointermove',move)
      grip.removeEventListener('pointerup',up); grip.removeEventListener('pointercancel',up)
      removeEventListener('resize',resized); run.stop()
    }
  },[])
  useLayoutEffect(()=>{ settle.current?.() },[folded])
  return <Glass as="aside" className="sheet text" aria-labelledby={id} ref={host}>
    <button type="button" className="sheet-grip" aria-expanded={!folded} aria-label={folded ? t('ui.unfold') : t('ui.fold')}
      onClick={()=>{ if (state.current.moved) state.current.moved = false; else fold(!folded) }}/>
    <header>{onBack && <button type="button" className="icon" onClick={onBack} aria-label={t('common.back')}><ChevronLeft/></button>}
      <h2 id={id} ref={head} tabIndex={-1}>{title}</h2>
      <button type="button" className="icon" onClick={onClose} aria-label={t('common.close')}><X/></button></header>
    <div className="sheet-body" data-scroll={scrollKey} inert={folded}>{children}</div>
    {footer && <footer inert={folded}>{footer}</footer>}
  </Glass>
}
