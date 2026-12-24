import { useLayoutEffect, useRef, type CSSProperties, type ReactNode, type Ref } from 'react'
import { t } from '../app/i18n/index.ts'
import { Glass } from './Glass.tsx'
import { lerp, motion, springQuint, tween } from './motion.ts'

export type PhotoCardProps = {
  /** 장면을 구별하는 값. 바뀌면 물방울처럼 번지며 새 사진으로 넘어간다. */
  id:string, src?:string, alt:string, eyebrow:string, date:string, title:string, text?:string, color:string
  /** 사진이 없을 때 그 자리에 크게 보일 첫 문장 */
  quote?:string
  /** 지도가 움직이는 동안 옆으로 접힌다 */
  tucked?:boolean
  /** 제목을 누르면 본문을 읽는다 */
  onRead?:()=>void
  onOpen?:()=>void, openLabel?:string, onHover?:(inside:boolean)=>void, footer?:ReactNode, ref?:Ref<HTMLElement>
}
export function PhotoCard({id,src,alt,eyebrow,date,title,text,color,quote,tucked,onRead,onOpen,openLabel,onHover,footer,ref}:PhotoCardProps) {
  const figure = useRef<HTMLElement>(null)
  const shown = useRef('')
  useLayoutEffect(()=>{
    const root = figure.current!, key = id+'|'+(src ?? '|'+quote)
    // 그림은 그대로인데 글만 바뀐 때(언어 전환)
    if (shown.current === key) { if (root.lastElementChild instanceof HTMLImageElement) root.lastElementChild.alt = alt; return }
    let next:HTMLElement
    if (src) { const image = new Image(); image.alt = alt; image.src = src; image.draggable = false; next = image }
    else { next = document.createElement('blockquote'); next.textContent = quote ?? '' }
    const old = [...root.children]
    shown.current = key
    root.append(next)
    const run = tween(), clean = () => old.forEach(n=>n.remove())
    let frame = 0, copy:HTMLElement|undefined
    // 첫 장면이 앉은 뒤 한가할 때 같은 사진을 제 위에 여섯 프레임 겹쳐 번지게 한다. 같은 그림이라 보이지 않는다.
    // 사진 위에 사진이 번지는 그리기를 GPU가 처음 준비하는 데 100ms쯤 걸려, 두지 않으면 첫 눈금 끌기가 멈춘다
    const warm = () => {
      copy = next.cloneNode(true) as HTMLElement; copy.setAttribute('aria-hidden','true')
      let n = 0
      const step = () => {
        if (++n > 6) { copy!.remove(); return }
        copy!.style.clipPath = `circle(${n*20}% at 100% 40%)`; copy!.style.transform = `scale(${1+.0001*(6-n)})`
        frame = requestAnimationFrame(step)
      }
      root.append(copy); step()
    }
    run.run(380,at=>{
      const s = springQuint(at)
      next.style.clipPath = at < 1 ? `circle(${s*125}% at 100% 40%)` : ''
      next.style.transform = at < 1 ? `scale(${lerp(1.25,1,s)})` : ''
    },()=>{ clean(); if (!old.length && !motion.reduced && next instanceof HTMLImageElement) void next.decode().then(()=>{ if (root.lastElementChild === next) requestIdleCallback(()=>{ if (next.isConnected && root.childElementCount === 1) warm() },{timeout:1500}) },()=>{}) })
    return () => { run.stop(); cancelAnimationFrame(frame); copy?.remove(); next.style.clipPath = next.style.transform = ''; clean() }
  },[id,src,alt,quote])
  return <Glass as="article" className="photo-card text" refract={{bezel:30,amp:12}} ref={ref} data-tucked={tucked || undefined}
    style={{'--y':color} as CSSProperties} onPointerEnter={()=>onHover?.(true)} onPointerLeave={()=>onHover?.(false)}>
    <button type="button" className="photo" onClick={onOpen} disabled={!onOpen} aria-label={openLabel} title={openLabel}><figure ref={figure}/></button>
    <div className="photo-text"><div><span>{eyebrow}</span><time>{date}</time></div><h2>{onRead ? <button type="button" onClick={onRead} title={t('ui.readEntry')}>{title}</button> : title}</h2>{text && <p>{text}</p>}{footer}</div>
  </Glass>
}
