import { useLayoutEffect, useRef, type HTMLAttributes, type ReactNode, type Ref } from 'react'
import { attachGlass, type Refraction } from './glass.ts'

type Props = HTMLAttributes<HTMLElement> & {
  as?:'div'|'nav'|'article'|'section'|'button'|'aside', refract?:Refraction, type?:'button'|'submit', children?:ReactNode, ref?:Ref<HTMLElement>
}
/** 유리 표면. refract가 없으면 흐림과 반사만 쓴다. 글이 길면 className에 text를 더한다.
 *  이 요소와 조상에 opacity·filter·mask를 걸면 지도가 배경에서 사라진다. */
export function Glass({as = 'div',refract,className = '',children,ref,...rest}:Props) {
  const host = useRef<HTMLElement>(null)
  const key = refract && JSON.stringify(refract)
  useLayoutEffect(()=>key ? attachGlass(host.current!,JSON.parse(key)) : undefined,[key])
  const Tag = as as 'div'
  return <Tag {...rest} className={'glass '+className} ref={(node:HTMLElement|null)=>{
    host.current = node
    if (typeof ref === 'function') ref(node)
    else if (ref) ref.current = node
  }}><i className="glass-bg"/><i className="glass-rim"/>{children}</Tag>
}
