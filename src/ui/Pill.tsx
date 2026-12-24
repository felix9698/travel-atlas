import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Check, LoaderCircle } from 'lucide-react'
import { Glass } from './Glass.tsx'

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>,'ref'> & {icon?:ReactNode,tone?:'glass'|'fill'|'plain',state?:'idle'|'busy'|'done'}
/** 11 Liquid Pill. 누르면 눌리고 튕겨 돌아온다. busy는 회전, done은 체크로 바뀌며 폭은 유지한다. */
export function Pill({icon,tone = 'glass',state = 'idle',className = '',children,disabled,...rest}:Props) {
  const body = <span className="pill-body" data-state={state}><span>{icon}{children}</span>
    {state !== 'idle' && <b aria-hidden>{state === 'busy' ? <LoaderCircle className="spin"/> : <Check/>}</b>}</span>
  const props = {...rest,type:rest.type ?? 'button' as const,disabled:disabled || state === 'busy','aria-busy':state === 'busy' || undefined}
  if (tone !== 'glass') return <button {...props} className={`pill ${tone} ${className}`}>{body}</button>
  return <Glass as="button" {...props as object} className={`pill text ${className}`}>{body}</Glass>
}
