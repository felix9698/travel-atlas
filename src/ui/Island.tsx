import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { Glass } from './Glass.tsx'
import { lerp, springQuint, tween } from './motion.ts'

export type IslandProps = {
  /** 내용이 다른 상태인지 구별하는 값. 바뀌면 폭이 탄성으로 이어진다. */
  id:string, icon?:ReactNode, title:string, meta?:string, tone?:'plain'|'warn', color?:string
  /** 0~1. 있으면 아래에 진행 띠를 그린다. */
  progress?:number, children?:ReactNode
}
/** 06 Dynamic Island. 상태에 따라 폭과 아이콘이 바뀐다. 표면의 실제 크기는 한 번에 바꾸고 배경만 transform으로 잇는다. */
export function Island({id,icon,title,meta,tone = 'plain',color,progress,children}:IslandProps) {
  const host = useRef<HTMLElement>(null)
  const width = useRef(0)
  useLayoutEffect(()=>{
    const root = host.current!, was = width.current || 120, next = root.offsetWidth
    width.current = next
    const layers = [...root.querySelectorAll<HTMLElement>(':scope > .glass-bg, :scope > .glass-rim')]
    const body = root.querySelector<HTMLElement>('.island-body')!
    const run = tween()
    run.run(340,t=>{
      const k = springQuint(t,.12)
      for (const layer of layers) layer.style.transform = t < 1 ? `scaleX(${lerp(was/next,1,k)})` : ''
      body.style.opacity = String(Math.min(1,Math.max(0,t*1.8-.5)))
    })
    return run.stop
  },[id])
  return <Glass as="section" className="island text" data-tone={tone} role="status" aria-live="polite" ref={host} style={{'--c':color} as never}>
    <div className="island-body">{icon && <span className="island-icon">{icon}</span>}
      <span className="island-text"><strong>{title}</strong>{meta && <small>{meta}</small>}</span>{children}</div>
    {progress !== undefined && <i className="island-bar" style={{transform:`scaleX(${progress})`}}/>}
  </Glass>
}
