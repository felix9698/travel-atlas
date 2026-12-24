import { useEffect, useLayoutEffect, useRef } from 'react'
import { formatDate, getLanguage, useLocale } from '../i18n/index.ts'
import { Glass } from './Glass.tsx'
import { clamp, dampFactor, lerp, loop, motion } from './motion.ts'

export type VernierProps = {
  /** 첫 해. 눈금 0은 그해 1월이다. */
  startYear:number
  /** 월마다의 기록 수 */
  counts:readonly number[]
  /** 연도만 아는 기록 수(연 단위). 달에 넣지 않고 연도 눈금 위 고리로 표시한다. */
  yearCounts:readonly number[]
  colors:readonly string[]
  value:number
  label:string
  /** 끄는 동안 달이 바뀔 때마다 */
  onPreview?:(month:number)=>void
  /** 손을 놓고 눈금이 안착한 뒤 한 번 */
  onCommit?:(month:number)=>void
}
const GAP = 13.5
/** 08 Vernier Scrubber. 끌기·던지기·누르기, ←→ 한 달, PageUp/Down 한 해, Home/End. */
export function Vernier(props:VernierProps) {
  const node = useRef<HTMLDivElement>(null)
  const now = useRef(props)
  now.current = props
  const engine = useRef<{set(i:number):void,draw():void,aria():void}|null>(null), locale = useLocale()
  useLayoutEffect(()=>{
    const root = node.current!, canvas = root.querySelector('canvas')!, ctx = canvas.getContext('2d')!
    let W = 0, H = 0, dpr = 1, v = 0
    let cur = now.current.value, target = cur, last = Math.round(cur), user = false
    let drag:{x:number,from:number,lx:number,lt:number,far:number}|null = null
    const end = () => now.current.counts.length-1
    const name = (i:number) => formatDate({precision:'month',value:`${now.current.startYear+Math.floor(i/12)}-${String(i%12+1).padStart(2,'0')}`})
    function draw() {
      const {counts,yearCounts,colors,startYear} = now.current
      const css = getComputedStyle(root), ink = css.getPropertyValue('--ink'), cx = W/2
      ctx.setTransform(dpr,0,0,dpr,0,0)
      ctx.clearRect(0,0,W,H)
      ctx.lineCap = 'round'; ctx.textAlign = 'center'
      for (let i=Math.max(0,Math.floor(cur-cx/GAP));i<counts.length && (i-cur)*GAP<cx;i++) {
        const dx = (i-cur)*GAP, g = Math.exp(-(dx*dx)/(2*44*44)), x = cx+dx+Math.sign(dx)*g*(1-g)*7.5         // 08: σ=46, 밀어내기 7.5
        const year = i%12 === 0, n = counts[i], fade = clamp(1.15-Math.abs(dx)/(cx*.94),0,1)
        const h = (year ? 15 : 8)+Math.min(n,4)*3+g*9
        ctx.globalAlpha = fade*(n ? 1 : year ? .75 : .34+g*.3)
        ctx.strokeStyle = n ? colors[Math.floor(i/12)] : ink
        ctx.lineWidth = n ? 4+g : year ? 1.8 : 1.3
        ctx.beginPath(); ctx.moveTo(x,19-h/2); ctx.lineTo(x,19+h/2); ctx.stroke()
        if (!year) continue
        const loose = yearCounts[i/12]
        if (loose) {
          ctx.globalAlpha = fade; ctx.strokeStyle = colors[i/12]; ctx.lineWidth = 2
          ctx.beginPath(); ctx.arc(x+7,5.5,3,0,7); ctx.stroke()
        }
        ctx.globalAlpha = fade*clamp((Math.abs(dx)-62)/26,0,1)
        ctx.fillStyle = ink; ctx.font = '600 12.5px '+css.getPropertyValue('--font')
        ctx.fillText(String(startYear+i/12),x,53)
      }
      ctx.globalAlpha = 1; ctx.fillStyle = ink; ctx.font = '400 16px '+css.getPropertyValue('--display')
      ctx.wordSpacing = getLanguage() === 'ko' ? '-5px' : '0px'; ctx.fillText(name(Math.round(cur)),cx,54); ctx.wordSpacing = '0px'
    }
    const aria = () => { root.setAttribute('aria-valuenow',String(last)); root.setAttribute('aria-valuetext',name(last)) }
    const run = loop(dt=>{
      if (!drag && Math.abs(v) > .2) {
        target = clamp(target+v*dt,0,end()); v *= Math.exp(-4.5*dt)
        if (Math.abs(v) <= .2 || target === 0 || target === end()) { v = 0; target = Math.round(target) }
      } else if (!drag) { v = 0; target = Math.round(target) }
      cur = motion.reduced ? target : lerp(cur,target,dampFactor(14,dt))                                         // 08: k=14
      const month = Math.round(cur)
      if (month !== last) { last = month; aria(); if (user) now.current.onPreview?.(month) }
      const busy = !!drag || !!v || Math.abs(cur-target) > .003
      if (!busy) { cur = target; if (user) { user = false; now.current.onCommit?.(last) } }
      draw()
      return busy
    })
    const down = (e:PointerEvent) => {
      if (e.button) return
      root.setPointerCapture(e.pointerId)
      drag = {x:e.clientX,from:cur,lx:e.clientX,lt:e.timeStamp,far:0}
      v = 0; target = cur; user = true; run.wake()
    }
    const move = (e:PointerEvent) => {
      if (!drag) return
      const d = e.clientX-drag.x, dt = (e.timeStamp-drag.lt)/1000
      drag.far = Math.max(drag.far,Math.abs(d))
      target = clamp(drag.from-d/GAP,0,end())
      if (dt > 0) v = lerp(v,-(e.clientX-drag.lx)/GAP/dt,dampFactor(30,dt))
      drag.lx = e.clientX; drag.lt = e.timeStamp
    }
    const up = (e:PointerEvent) => {
      if (!drag) return
      if (drag.far < 4) { v = 0; target = clamp(Math.round(cur+(e.clientX-root.getBoundingClientRect().left-W/2)/GAP),0,end()) }
      else v = e.timeStamp-drag.lt > 80 || motion.reduced ? 0 : clamp(v,-90,90)
      drag = null; run.wake()
    }
    const cancel = () => { drag = null; v = 0; run.wake() }
    const key = (e:KeyboardEvent) => {
      const step = {ArrowRight:1,ArrowUp:1,ArrowLeft:-1,ArrowDown:-1,PageUp:12,PageDown:-12,Home:-1e4,End:1e4,Enter:0}[e.key]
      if (step === undefined) return
      e.preventDefault(); v = 0; user = true
      target = clamp(Math.round(target)+step,0,end()); run.wake()
    }
    root.addEventListener('pointerdown',down); root.addEventListener('pointermove',move)
    root.addEventListener('pointerup',up); root.addEventListener('pointercancel',cancel); root.addEventListener('keydown',key)
    const observer = new ResizeObserver(()=>{
      dpr = devicePixelRatio; W = root.offsetWidth; H = root.offsetHeight
      canvas.width = W*dpr; canvas.height = H*dpr; draw()
    })
    observer.observe(root)
    aria()
    void document.fonts.ready.then(draw)
    engine.current = {draw,aria,set(i) { if (!user && i !== Math.round(target)) { v = 0; target = clamp(i,0,end()); run.wake() } }}
    return () => {
      root.removeEventListener('pointerdown',down); root.removeEventListener('pointermove',move)
      root.removeEventListener('pointerup',up); root.removeEventListener('pointercancel',cancel); root.removeEventListener('keydown',key)
      observer.disconnect(); run.stop(); engine.current = null
    }
  },[props.startYear,props.counts.length])
  useLayoutEffect(()=>{ engine.current?.set(props.value) },[props.value])
  // 언어가 바뀌면 눈금 이름과 글꼴이 함께 바뀐다
  useEffect(()=>{ engine.current?.aria(); engine.current?.draw() },[locale])
  // 테마의 --ink가 바뀐 뒤 다시 그린다
  useLayoutEffect(()=>{ engine.current?.draw() },[props.counts,props.yearCounts,props.colors])
  return <div ref={node} className="vernier" role="slider" tabIndex={0} aria-label={props.label} aria-valuemin={0} aria-valuemax={props.counts.length-1}>
    <canvas aria-hidden/><Glass className="lens" refract={{bezel:18,mag:.12}} aria-hidden/>
  </div>
}
