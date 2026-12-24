import { useEffect, useReducer, useRef, useState } from 'react'
import { messageOf } from '../i18n/index.ts'
import type { Moment } from './derive.ts'
import { sourceOf, useApp } from './state.ts'

export type Shown = {moment:Moment,url?:string,failed?:()=>string,retry?:()=>void}
/** 사진이 준비된 뒤에 장면을 바꾼다. 불러오는 동안에는 이전 장면이 남아 빈 자리가 보이지 않는다. */
export function useShown(moment?:Moment) {
  const source = useApp(sourceOf), [again,retry] = useReducer((n:number)=>n+1,0)
  const [shown,setShown] = useState<Shown|null>(null)
  // 실패한 뒤에는 자료를 다시 읽을 때마다 한 번 더 본다. 원본만 늦게 동기화되면 기록의 버전은 그대로다.
  const failed = !!shown?.failed, turn = useApp(s=>failed ? s.turn : -1), seen = useRef(-1)
  useEffect(()=>{ if (turn >= 0 && seen.current >= 0 && turn !== seen.current) retry(); seen.current = turn },[turn])
  useEffect(()=>{
    if (!moment) { setShown(null); return }
    if (!moment.cover) { setShown({moment}); return }
    let live = true, release = () => {}
    void source.photo(moment.cover,'view').then(async result=>{
      if (!result.ok) { if (live) setShown({moment,failed:()=>messageOf(result.error),retry}); return }
      release = result.data.release
      const image = new Image()
      image.src = result.data.url
      await image.decode().catch(()=>{})
      if (live) setShown({moment,url:result.data.url})
      else release()
    })
    // 다음 장면이 번져 덮는 동안 앞 사진이 필요하다
    return () => { live = false; setTimeout(()=>release(),2000) }
  },[moment,source,again])
  return shown
}
