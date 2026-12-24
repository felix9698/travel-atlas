import { useEffect, useReducer, useRef, useState } from 'react'
import { ImageOff } from 'lucide-react'
import type { Hash, Result, Variant } from '../../shared/index.ts'
import { messageOf } from '../i18n/index.ts'
import { t } from './i18n/index.ts'
import type { Source } from './source.ts'
import { sourceOf, useApp } from './state.ts'

type Held = {n:number,timer:number,load:Promise<Result<{url:string,release():void}>>,url?:string}
const held = new Map<string,Held>()
/** 같은 사진을 여러 곳에서 써도 주소는 하나다. 아무도 쓰지 않은 채 10초가 지나면 놓는다. */
function hold(source:Source,mode:string,hash:Hash,variant:Variant|'original') {
  const key = mode+hash+variant
  let h = held.get(key)
  if (!h) { held.set(key,h = {n:0,timer:0,load:source.photo(hash,variant,true)}); void h.load.then(r=>{ if (r.ok) h!.url = r.data.url; else held.delete(key) }) }
  clearTimeout(h.timer); h.n++
  const drop = () => { if (--h.n) return; h.timer = window.setTimeout(()=>{ if (held.get(key) === h) held.delete(key); void h.load.then(r=>{ if (r.ok) r.data.release() }) },10000) }
  return {h,drop}
}
/** 사진 한 장. 화면에 들어올 때 읽고, 읽는 동안 자리를 지키며, 없으면 없다고 말한다. 자료를 다시 읽을 때 빠진 사진도 다시 본다.
 *  retry: 다시 읽기 단추. 단추 안에 넣은 그림에는 쓰지 않는다(크게 보기에서 다시 읽는다). */
export function Pic({hash,variant = 'thumb',alt,retry}:{hash:Hash,variant?:Variant,alt:string,retry?:boolean}) {
  const source = useApp(sourceOf), mode = useApp(s=>s.view.mode), node = useRef<HTMLSpanElement>(null)
  const [url,setUrl] = useState(()=>held.get(mode+hash+variant)?.url), [error,setError] = useState<(()=>string)|null>(null), [turn,again] = useReducer((n:number)=>n+1,0)
  const news = useApp(s=>error ? s.turn : -1), seen = useRef(-1)
  useEffect(()=>{ if (news >= 0 && seen.current >= 0 && news !== seen.current) again(); seen.current = news },[news])
  useEffect(()=>{
    let on = true, drop = () => {}
    setError(null)
    const watch = new IntersectionObserver(rows=>{
      if (!rows.some(r=>r.isIntersecting)) return
      watch.disconnect()
      const got = hold(source,mode,hash,variant)
      drop = got.drop
      if (!got.h.url) setUrl(undefined)
      void got.h.load.then(r=>{ if (on) { if (r.ok) setUrl(r.data.url); else setError(()=>()=>messageOf(r.error)) } })
    },{rootMargin:'200px'})
    watch.observe(node.current!)
    return () => { on = false; watch.disconnect(); drop() }
  },[source,mode,hash,variant,turn])
  return <span ref={node} className="pic" data-state={error ? 'failed' : url ? 'ready' : 'loading'}>
    {url && !error ? <img src={url} alt={alt} draggable={false}/> : error && <span className="pic-lost"><ImageOff/><small>{error()}</small>{retry && <button type="button" onClick={again}>{t('common.readAgain')}</button>}</span>}</span>
}
