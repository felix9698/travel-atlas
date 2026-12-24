import { useEffect, useRef, type RefObject } from 'react'

type Layer = {root:RefObject<HTMLElement|null>,close:()=>void}
const layers:Layer[] = []
const reach = 'a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]'
function key(e:KeyboardEvent) {
  const top = layers.at(-1)
  if (!top || e.isComposing || e.keyCode === 229) return
  const root = top.root.current!
  if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); top.close(); return }
  if (e.key !== 'Tab') return
  const stops = [...root.querySelectorAll<HTMLElement>(reach)].filter(n=>n.offsetParent), at = stops.indexOf(document.activeElement as HTMLElement)
  if (!stops.length) { e.preventDefault(); return }
  if (at < 0 || at === (e.shiftKey ? 0 : stops.length-1)) { e.preventDefault(); stops[e.shiftKey ? stops.length-1 : 0].focus() }
}
/** 화면 위에 뜬 층(명령창, 돋보기). 초점이 어디에 있든 Esc는 맨 위 하나만 닫고, Tab은 층 안에서 돈다. 닫으면 열기 전 초점으로 돌아간다. */
export function useLayer(root:RefObject<HTMLElement|null>,close:()=>void,first = 'button,input') {
  const now = useRef(close)
  now.current = close
  useEffect(()=>{
    const before = document.activeElement as HTMLElement|null, layer = {root,close:()=>now.current()}
    if (!layers.length) addEventListener('keydown',key,true)
    layers.push(layer)
    root.current!.querySelector<HTMLElement>(first)?.focus({preventScroll:true})
    return () => {
      layers.splice(layers.indexOf(layer),1)
      if (!layers.length) removeEventListener('keydown',key,true)
      if (before?.isConnected) before.focus({preventScroll:true})
    }
  },[])
}
