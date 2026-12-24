// Dinggao UI(MIT) 곡선 이식. 라이브러리 없음. 줄 번호는 Dinggao UI 01-liquid-dock/index.html
export const clamp = (v:number,lo:number,hi:number) => Math.max(lo,Math.min(hi,v))
export const lerp = (a:number,b:number,t:number) => a+(b-a)*t
export const smootherstep = (t:number) => (t = clamp(t,0,1), t*t*t*(t*(t*6-15)+10))                    // 01:93-96
export const springQuint = (t:number,overshoot = .065) => {                                            // 01:99-104
  t = clamp(t,0,1)
  return smootherstep(t)+Math.sin(t*Math.PI)*Math.sin(t*Math.PI*2)*overshoot*(1-t)
}
export const smootherstepDeriv = (t:number) => (t = clamp(t,0,1), 30*t*t*(t-1)*(t-1))                  // 01:106-109
export const dampFactor = (k:number,dt:number) => 1-Math.exp(-k*Math.min(dt,.05))                      // 01:112-114

/** 동작 줄이기. OS 값으로 시작하고 앱 설정이 덮는다(setReduced). CSS는 [data-motion=reduce]를 본다. */
export const motion = {reduced:globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false}
export function setReduced(yes:boolean) {
  motion.reduced = yes
  document.documentElement.dataset.motion = yes ? 'reduce' : 'full'
}

/** step(dt초)이 true인 동안만 도는 루프. 멈추면 rAF도 멈춘다. */
export function loop(step:(dt:number)=>boolean) {
  let id = 0, last = 0
  const tick = (now:number) => {
    const dt = clamp((now-last)/1000,.001,.05)                                                          // 01:592
    last = now
    id = step(dt) ? requestAnimationFrame(tick) : 0
  }
  return {
    wake() { if (!id) { last = performance.now()-16; id = requestAnimationFrame(tick) } },
    stop() { cancelAnimationFrame(id); id = 0 }
  }
}

/** 0→1 시간 구동. 새로 시작하면 이전 것은 취소한다. 동작 줄이기면 즉시 1. */
export function tween() {
  let id = 0
  return {
    run(ms:number,fn:(t:number)=>void,done?:()=>void) {
      cancelAnimationFrame(id)
      if (motion.reduced) { fn(1); done?.(); return }
      const start = performance.now()
      const frame = (now:number) => {
        const t = clamp((now-start)/ms,0,1)
        fn(t)
        if (t < 1) id = requestAnimationFrame(frame)
        else done?.()
      }
      id = requestAnimationFrame(frame)
    },
    stop() { cancelAnimationFrame(id) }
  }
}

/** 선택 렌즈 이동. springQuint로 안착하고 속도만큼 늘어난다(01:553-555, 03:481-484).
 *  springQuint는 목표를 넘지 않아서(후반 bump가 음수) 도착 직후 살짝 눌렸다 펴지는 반동을 더했다.
 *  크기 대신 transform만 바꾸므로 변위 맵을 다시 굽지 않는다. */
export function glider(lens:HTMLElement,{ms = 460,stretch = .22,squash = .07} = {}) {
  let x = 0
  const run = tween()
  const put = (nx:number,v = 0,press = 1) => {
    x = nx
    const a = clamp(v,-.4,1)
    lens.style.transform = `translateX(${x}px) scale(${(1+stretch*a)*press},${(1-squash*a)*press})`
  }
  return {
    put,get x() { return x },stop:run.stop,
    to(nx:number) {
      const from = x
      run.run(ms,t=>{
        const recoil = t > .7 ? .6*Math.sin(Math.PI*(t-.7)/.3) : 0
        put(lerp(from,nx,springQuint(t,.09)),(smootherstepDeriv(t)/1.875-recoil)*Math.min(1,Math.abs(nx-from)/80))
      })
    }
  }
}
