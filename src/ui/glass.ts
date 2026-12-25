// 리퀴드 글래스: 실제 배경(지도)을 굴절시키는 backdrop-filter + SVG 변위 맵.
// 거리장·법선·가장자리는 Dinggao UI(MIT) 01-liquid-dock/index.html 에서 이식:
//   sdRoundedBox / gradCapsule 388-398, edgeT 436-443(곡선은 rimProfile로 교체), RGB 분산 1.12/1.00/.88 445-453
// 원본은 자기 캔버스를 텍스처로 굴절한다. 여기서는 같은 식을 R·G 변위 맵으로 구워 브라우저 합성기에 넘긴다.
import { clamp, dampFactor, lerp, loop, motion } from './motion.ts'

export type Refraction = {bezel:number,amp?:number,mag?:number,ring?:boolean,dispersion?:boolean,r?:number}
type Shape = {w:number,h:number,r:number,bezel:number,amp:number,mag:number,ring:boolean}

// 원본 pow(edgeT,2.05)는 경계에서 변위가 최대라 선이 끊기고 배경이 거울처럼 접힌다.
// 경계 0 → 바깥 22%에서 최대 → 코사인 감쇠로 바꿨다. amp = AMP*bezel. mag를 함께 쓰면 mag + 2*amp/bezel < .85.
const RISE = .22
export const AMP = .36
export function rimProfile(t:number) {
  const x = 1-t
  if (x < RISE) { const u = x/RISE; return u*u*(3-2*u) }
  return .5+.5*Math.cos(Math.PI*(x-RISE)/(1-RISE))
}

/** 중심 기준 점(y 아래로 +)의 변위 [dx,dy] CSS px. 항상 안쪽을 가리켜 배경 밖을 읽지 않는다. */
export function displacementAt(px:number,py:number,{w,h,r,bezel,amp,mag,ring}:Shape):[number,number] {
  const sx = px < 0 ? -1 : 1, sy = py < 0 ? -1 : 1
  const qx = Math.abs(px)-w/2+r, qy = Math.abs(py)-h/2+r
  const mx = Math.max(qx,0), my = Math.max(qy,0), len = Math.hypot(mx,my)
  const d = Math.min(Math.max(qx,qy),0)+len-r
  let gx = 0, gy = 0
  if (len > 1e-4) { gx = sx*mx/len; gy = sy*my/len }
  else if (qx > qy) gx = sx
  else gy = sy
  const t = clamp(1+d/bezel,0,1)
  const k = amp*(ring ? Math.sin(Math.PI*t) : rimProfile(t))
  return [-gx*k-px*mag,-gy*k-py*mag]
}

// feImage 비용은 맵 픽셀 수를 따라 급증한다. 0.5배 고정. 316×484px보다 큰 굴절 표면은 추가 전에 다시 측정한다.
const MAP_RES = .5
function bake(o:Shape) {
  const W = Math.max(2,Math.round(o.w*MAP_RES)), H = Math.max(2,Math.round(o.h*MAP_RES))
  const canvas = document.createElement('canvas')
  canvas.width = W; canvas.height = H
  const ctx = canvas.getContext('2d')!, image = ctx.createImageData(W,H), field = new Float32Array(W*H*2)
  let max = 1
  for (let y=0,i=0;y<H;y++) for (let x=0;x<W;x++,i+=2) {
    const [dx,dy] = displacementAt((x+.5)/MAP_RES-o.w/2,(y+.5)/MAP_RES-o.h/2,o)
    field[i] = dx; field[i+1] = dy
    max = Math.max(max,Math.abs(dx),Math.abs(dy))
  }
  const scale = max*2
  for (let i=0,j=0;i<field.length;i+=2,j+=4) {
    image.data[j] = Math.round((field[i]/scale+.5)*255)
    image.data[j+1] = Math.round((field[i+1]/scale+.5)*255)
    image.data[j+2] = 128; image.data[j+3] = 255
  }
  ctx.putImageData(image,0,0)
  return {url:canvas.toDataURL('image/png'),scale}
}

function el(name:string,attrs:Record<string,string|number|boolean>,...kids:Node[]) {
  const node = document.createElementNS('http://www.w3.org/2000/svg',name)
  for (const [key,value] of Object.entries(attrs)) node.setAttribute(key,String(value))
  node.append(...kids)
  return node
}
const cache = new Map<string,string>()
let defs:SVGElement | undefined
function glassFilter(width:number,height:number,radius:number,opt:Refraction) {
  const w = Math.round(width), h = Math.round(height), ring = !!opt.ring
  const r = Math.min(radius,w/2,h/2), bezel = ring ? opt.bezel : Math.min(opt.bezel,r)
  const shape:Shape = {w,h,r,bezel,amp:Math.min(opt.amp ?? Infinity,bezel*AMP),mag:opt.mag ?? 0,ring}
  const split = opt.dispersion ?? true, key = [...Object.values(shape),split].join()
  const hit = cache.get(key)
  if (hit) return hit
  if (!defs) {
    defs = el('defs',{})
    document.body.append(el('svg',{width:0,height:0,'aria-hidden':true,style:'position:absolute'},defs))
  }
  const {url,scale} = bake(shape), id = 'lg'+cache.size, box = {x:0,y:0,width:w,height:h}
  const f = el('filter',{id,...box,filterUnits:'userSpaceOnUse',primitiveUnits:'userSpaceOnUse','color-interpolation-filters':'sRGB'},
    el('feImage',{href:url,...box,preserveAspectRatio:'none',result:'m'}))
  const shift = (k:number,result:string) => el('feDisplacementMap',
    {in:'SourceGraphic',in2:'m',scale:scale*k,xChannelSelector:'R',yChannelSelector:'G',result})
  if (split) {
    const only = (i:number,src:string,result:string) => el('feColorMatrix',{in:src,type:'matrix',result,
      values:[0,1,2].map(row=>[0,1,2,3,4].map(col=>+(row === i && col === i)).join(' ')).join(' ')+' 0 0 0 1 0'})
    const add = (a:string,b:string,result:string) => el('feComposite',{in:a,in2:b,operator:'arithmetic',k1:0,k2:1,k3:1,k4:0,result})
    f.append(shift(1.12,'r0'),only(0,'r0','r'),shift(1,'g0'),only(1,'g0','g'),shift(.88,'b0'),only(2,'b0','b'),
      add('r','g','rg'),add('rg','b','o'))
  } else f.append(shift(1,'g'))
  defs.append(f)
  cache.set(key,id)
  return id
}

/** host 안의 .glass-bg에 굴절을 건다. 크기가 바뀐 뒤 80ms 잠잠하면 다시 굽는다. 돌려준 함수로 해제한다. */
export function attachGlass(host:HTMLElement,opt:Refraction) {
  // 굴절을 그리지 못하는 브라우저에서는 흐림으로 대신한다(glass.css의 data-frosted)
  if (document.documentElement.hasAttribute('data-frosted')) return () => {}
  const bg = host.querySelector<HTMLElement>(':scope > .glass-bg')!
  let timer = 0
  const apply = () => {
    const w = host.offsetWidth, h = host.offsetHeight
    if (!w || !h) return
    const r = opt.r ?? parseFloat(getComputedStyle(host).borderTopLeftRadius)
    bg.style.setProperty('--g-refract',`url(#${glassFilter(w,h,r,opt)})`)
  }
  apply()
  const observer = new ResizeObserver(()=>{ clearTimeout(timer); timer = window.setTimeout(apply,80) })
  observer.observe(host)
  return () => { observer.disconnect(); clearTimeout(timer); bg.style.removeProperty('--g-refract') }
}

/** 포인터 방향 반사(02-specular-command). 유리마다 빛의 각도가 포인터 쪽으로 돌고 멈추면 감쇠한다.
 *  지도가 움직이는 동안에는 돌지 않는다. */
export function specular(isMoving:()=>boolean) {
  let mx = 0, my = 0, idle = 0
  const angle = new WeakMap<Element,number>()
  const run = loop(dt=>{
    if (isMoving() || document.hidden || motion.reduced) return false
    idle += dt
    let busy = false
    for (const host of document.querySelectorAll<HTMLElement>('.glass')) {
      const b = host.getBoundingClientRect(), dx = mx-b.x-b.width/2, dy = my-b.y-b.height/2, a = angle.get(host) ?? -39
      const near = idle > 1.2 ? 0 : clamp(1-Math.hypot(dx,dy)/520,0,1)
      const want = -39+near*clamp((Math.atan2(dx,-dy)*180/Math.PI+39+540)%360-180,-70,70)
      const next = lerp(a,want,dampFactor(7,dt))
      if (Math.abs(next-a) <= .05) continue
      angle.set(host,next)
      host.style.setProperty('--la',next.toFixed(1)+'deg')
      busy = true
    }
    return busy || idle < 1.3
  })
  const move = (e:PointerEvent) => {
    if (motion.reduced || isMoving()) return
    mx = e.clientX; my = e.clientY; idle = 0
    run.wake()
  }
  addEventListener('pointermove',move)
  return () => { removeEventListener('pointermove',move); run.stop() }
}
