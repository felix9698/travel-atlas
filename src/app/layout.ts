import { useSyncExternalStore } from 'react'

// styles/index.css의 @media와 같은 기준
// 낮고 넓은 창에서는 1100px보다 좁아도 옆 패널을 쓴다
const side = matchMedia('(max-height: 600px) and (min-width: 860px) and (max-width: 1099px)')
const narrow = matchMedia('(max-width: 1099px)'), compact = matchMedia('(max-width: 1440px), (max-height: 860px)')
function subscribe(fn:()=>void) {
  narrow.addEventListener('change',fn); side.addEventListener('change',fn); compact.addEventListener('change',fn); addEventListener('resize',fn)
  return () => { narrow.removeEventListener('change',fn); side.removeEventListener('change',fn); compact.removeEventListener('change',fn); removeEventListener('resize',fn) }
}
/** narrow: 패널이 하단 시트가 된다. compact: 카드와 검색이 작아진다. */
export function useLayout() {
  return {
    narrow:useSyncExternalStore(subscribe,()=>narrow.matches),
    side:useSyncExternalStore(subscribe,()=>side.matches),
    compact:useSyncExternalStore(subscribe,()=>compact.matches),
    height:useSyncExternalStore(subscribe,()=>innerHeight)
  }
}
/** 지도에 알릴 실제 여백. 도크 128px + 아래 18px 등 CSS 치수와 맞춘다. */
export function insetsFor({narrow:tight,side:beside,compact,height}:ReturnType<typeof useLayout>,card:boolean,panel:boolean) {
  const narrow = tight && !beside, edge = compact ? 24 : 40
  return {
    top:92,left:card ? edge+(height <= 600 ? 372 : compact ? 268 : 316)+16 : 24,right:panel && !narrow ? 380+edge+16 : 24,
    bottom:panel && narrow ? Math.min(Math.round(height*.56),520)+8 : 158
  }
}
