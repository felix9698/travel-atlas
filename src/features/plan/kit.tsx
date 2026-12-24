// 세 화면이 함께 쓰는 부품. 유리 위의 글 면 안에서만 쓰므로 자체 배경 흐림은 없다.
import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { AlarmClock, CircleSlash, CloudOff, Hourglass, Inbox, KeyRound, Luggage, RefreshCw, ServerCrash, TriangleAlert, WifiOff } from 'lucide-react'
import type { SourceMeta } from '../../../shared/index.ts'
import { goScreen, open } from '../../app/state.ts'
import { Pill } from '../../ui/index.ts'
import { motion } from '../../ui/motion.ts'
import { formatTime, getLanguage, getLocale } from '../../i18n/index.ts'
import { textOf, type Asked, type Fail } from './data.ts'
import { t } from './i18n/index.ts'
import { digitsOf, draftText, moneyDigits, monthOf, tidyMoney, wholeDigits, type MoneyDraft } from './logic.ts'
import './kit.css'

export const cx = (...names:(string|false|null|undefined)[]) => names.filter(Boolean).join(' ')
/** 문장 안에 굵은 글씨나 값을 끼운다. 어순은 사전이 정한다: mix(h=>t('x',{n:h[0]}),<b>3</b>) */
export const mix = (words:(holes:string[])=>string,...nodes:ReactNode[]) => words(nodes.map((_,i)=>`\u0001${i}\u0001`)).split('\u0001').map((s,i)=>i%2 ? <Fragment key={i}>{nodes[+s]}</Fragment> : s)
export function Field({label,hint,error,group,children}:{label:string,hint?:ReactNode,error?:string,group?:boolean,children:ReactNode}) {
  const id = useId(), Tag = group ? 'div' : 'label'
  return <Tag className="k-field" {...(group && {role:'group','aria-labelledby':id})}><span id={id}>{label}</span>{children}
    {error ? <em role="alert">{error}</em> : hint && <small>{hint}</small>}</Tag>
}
/** 양식: Esc는 화면이 아니라 양식을 닫는다. Enter로 보낸다. */
export function Form({onSubmit,onCancel,children,label}:{onSubmit:()=>void,onCancel:()=>void,children:ReactNode,label:string}) {
  const node = useRef<HTMLFormElement>(null)
  useEffect(()=>{ node.current?.querySelector<HTMLElement>('input,select,textarea')?.focus({preventScroll:true}); node.current?.scrollIntoView({block:'nearest'}) },[])
  return <form ref={node} className="k-form" aria-label={label} noValidate onSubmit={e=>{ e.preventDefault(); onSubmit() }}
    onKeyDown={e=>{ if (e.key === 'Escape' && !e.defaultPrevented && !e.nativeEvent.isComposing) { e.preventDefault(); onCancel() } }}>{children}</form>
}

const common = ['KRW','JPY','USD','EUR','TWD','THB','VND','CNY','HKD','SGD','GBP','AUD']
const others = Intl.supportedValuesOf('currency').filter(c=>!common.includes(c))
export function CurrencySelect({value,onChange,label = t('money.currency'),disabled}:{value:string,onChange:(c:string)=>void,label?:string,disabled?:boolean}) {
  const name = new Intl.DisplayNames(getLanguage() === 'ko' ? 'ko' : getLocale(),{type:'currency'})
  return <select className="k-input" value={value} aria-label={label} disabled={disabled} onChange={e=>onChange(e.target.value)}>
    <optgroup label={t('money.common')}>{common.map(c=><option key={c} value={c}>{c} {name.of(c)}</option>)}</optgroup>
    <optgroup label={t('money.others')}>{others.map(c=><option key={c} value={c}>{c} {name.of(c)}</option>)}</optgroup></select>
}
export function MoneyInput({value,onChange,label}:{value:MoneyDraft,onChange:(v:MoneyDraft)=>void,label:string}) {
  return <span className="k-money"><input className="k-input" inputMode={digitsOf(value.currency) ? 'decimal' : 'numeric'} value={draftText(value)} aria-label={label} placeholder="0"
    onChange={e=>{ const next = {...value,amount:e.target.value,locale:value.amount && value.locale || getLocale()}; if (wholeDigits(next) <= moneyDigits) onChange(next) }} onBlur={()=>{ const next = tidyMoney(value); if (next !== value) onChange(next) }}/>
    <CurrencySelect value={value.currency} onChange={currency=>onChange({...value,currency})} label={t('money.currencyOf',{label})}/></span>
}

/** 고르는 알약 줄. multi가 없으면 하나만. */
export function Chips<T extends string>({items,value,onPick,label,multi}:{items:{id:T,label:ReactNode,title?:string}[],value:readonly T[],onPick:(id:T)=>void,label:string,multi?:boolean}) {
  return <div className="k-chips" role="group" aria-label={label}>{items.map(i=><button key={i.id} type="button" data-id={i.id} aria-pressed={value.includes(i.id)} title={i.title}
    data-multi={multi || undefined} onClick={()=>onPick(i.id)}>{i.label}</button>)}</div>
}
export function Stepper({value,min,max,onChange,label,unit = ''}:{value:number,min:number,max:number,onChange:(n:number)=>void,label:string,unit?:string|((n:number)=>string)}) {
  return <span className="k-step" role="group" aria-label={label}><button type="button" disabled={value <= min} onClick={()=>onChange(value-1)} aria-label={t('step.less',{label})}>−</button>
    <output aria-live="polite">{value}{typeof unit === 'function' ? unit(value) : unit}</output><button type="button" disabled={value >= max} onClick={()=>onChange(value+1)} aria-label={t('step.more',{label})}>+</button></span>
}

export type Option = {id:string,label:string,meta?:string}
/** 찾아 고르기. 목록은 흐름 안에 펼쳐져 패널 스크롤에 가려지지 않는다. */
export function Combo({label,value,placeholder,options,onQuery,onPick,footer,disabled}:{
  label:string,value:string,placeholder:string,options:Option[],onQuery:(q:string)=>void,onPick:(id:string)=>void,footer?:(query:string,close:()=>void)=>ReactNode,disabled?:boolean}) {
  const id = useId(), [query,setQuery] = useState<string|null>(null), [active,setActive] = useState(0), root = useRef<HTMLDivElement>(null), keyed = useRef(false)
  const open = query !== null, at = Math.min(active,Math.max(0,options.length-1))
  const close = () => { setQuery(null); setActive(0) }
  // 화살표로 고른 항목은 목록 안에서 보이게 한다. 포인터로 가리킬 때는 굴리지 않는다.
  useEffect(()=>{ if (keyed.current) document.getElementById(id+at)?.scrollIntoView({block:'nearest'}); keyed.current = false },[at,id])
  const pick = (o?:Option) => { if (o) { onPick(o.id); close() } }
  const key = (e:KeyboardEvent) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); close() }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (options.length) setActive((at+(e.key === 'ArrowDown' ? 1 : options.length-1))%options.length); keyed.current = true }
    else if (e.key === 'Enter' && open) { e.preventDefault(); pick(options[at]) }
  }
  return <div className="k-combo" ref={root} onBlur={e=>{ if (!root.current?.contains(e.relatedTarget)) close() }}>
    <input className="k-input" role="combobox" aria-label={label} aria-expanded={open} aria-controls={id} aria-activedescendant={open && options[at] ? id+at : undefined} autoComplete="off" spellCheck={false}
      disabled={disabled} value={query ?? value} placeholder={placeholder} onFocus={e=>e.target.select()}
      onChange={e=>{ setQuery(e.target.value); setActive(0); onQuery(e.target.value) }} onKeyDown={key}/>
    {open && query.trim() && <div className="k-options"><div id={id} role="listbox" aria-label={label}>
      {options.map((o,i)=><div key={o.id} id={id+i} role="option" aria-selected={i === at} onPointerMove={()=>setActive(i)} onPointerDown={e=>e.preventDefault()} onClick={()=>pick(o)}><b>{o.label}</b>{o.meta && <small>{o.meta}</small>}</div>)}</div>
      {!options.length && <p>{t('combo.none')}</p>}{footer?.(query,close)}</div>}
  </div>
}

// ── 상태 안내. 상태마다 제목과 그림이 다르다.
export function Say({icon,title,meta,tone,children}:{icon?:ReactNode,title:string,meta?:ReactNode,tone?:'warn'|'quiet',children?:ReactNode}) {
  return <div className="k-say" data-tone={tone} role="status">{icon && <i>{icon}</i>}<div><strong>{title}</strong>{meta && <p>{meta}</p>}{children && <nav>{children}</nav>}</div></div>
}
const views:Partial<Record<Fail['code'],{title:()=>string,icon:ReactNode,meta?:()=>string}>> = {
  KEY_MISSING:{title:()=>t('fail.keyMissing'),icon:<KeyRound/>,meta:()=>t('fail.keyMissingMeta')},
  KEY_INVALID:{title:()=>t('fail.keyInvalid'),icon:<KeyRound/>,meta:()=>t('fail.keyInvalidMeta')},
  QUOTA_EXCEEDED:{title:()=>t('fail.quota'),icon:<Hourglass/>},
  RATE_LIMITED:{title:()=>t('fail.rate'),icon:<AlarmClock/>},
  TIMEOUT:{title:()=>t('fail.timeout'),icon:<AlarmClock/>,meta:()=>t('fail.timeoutMeta')},
  OFFLINE:{title:()=>t('fail.offline'),icon:<WifiOff/>,meta:()=>t('fail.offlineMeta')},
  NETWORK:{title:()=>t('fail.network'),icon:<CloudOff/>},
  PROVIDER_ERROR:{title:()=>t('fail.provider'),icon:<ServerCrash/>},
  BAD_RESPONSE:{title:()=>t('fail.unreadable'),icon:<ServerCrash/>},
  // 만료, 조건 불일치, 횟수 변경이 같은 코드로 온다. 까닭은 서버의 문장이 말한다. 같은 선택을 다시 보내면 같은 답뿐이라 다시 시도를 두지 않는다.
  QUOTE_CHANGED:{title:()=>t('fail.quote'),icon:<Hourglass/>},
  ABORTED:{title:()=>t('fail.aborted'),icon:<CircleSlash/>}
}
const wait = (sec:number) => sec < 90 ? t('unit.seconds',{n:Math.ceil(sec)}) : sec < 5400 ? t('unit.minutes',{n:Math.ceil(sec/60)}) : t('unit.hours',{n:Math.ceil(sec/3600)})
export function Failure({error,onRetry,what,children}:{error:Fail,onRetry?:()=>void,what?:string,children?:ReactNode}) {
  const v:NonNullable<typeof views[Fail['code']]> = views[error.code] ?? {title:()=>t('fail.other'),icon:<TriangleAlert/>}
  const key = error.code === 'KEY_MISSING' || error.code === 'KEY_INVALID'
  return <div data-code={error.code}><Say tone="warn" icon={v.icon} title={error.code === 'KEY_MISSING' && what ? t('fail.keyMissingOf',{what}) : v.title()} meta={<>{v.meta?.() ?? textOf(error)}{error.retryAfterSec ? t('fail.after',{wait:wait(error.retryAfterSec)}) : ''}</>}>
    {key && <Pill tone="fill" onClick={()=>open({screen:'settings',params:{tab:'keys'}})}>{t('fail.toKeys')}</Pill>}
    {error.code === 'OFFLINE' && <Pill tone="fill" onClick={()=>goScreen('settings')}>{t('fail.toSettings')}</Pill>}
    {onRetry && !key && error.code !== 'OFFLINE' && error.code !== 'QUOTA_EXCEEDED' && error.code !== 'QUOTE_CHANGED' && <Pill tone="plain" icon={<RefreshCw/>} onClick={onRetry}>{t('common.retry')}</Pill>}{children}</Say></div>
}
export const DemoOnly = ({what}:{what:string}) => <Say tone="quiet" icon={<Luggage/>} title={t('demo.only')} meta={t('demo.onlyMeta',{what})}/>
export const Busy = ({what,onCancel}:{what:string,onCancel?:()=>void}) => <div className="k-busy" role="status"><i/><span>{what}</span>{onCancel && <Pill tone="plain" onClick={onCancel}>{t('common.stop')}</Pill>}</div>
export const Nothing = ({title,meta,children}:{title:string,meta?:string,children?:ReactNode}) => <Say tone="quiet" icon={<Inbox/>} title={title} meta={meta}>{children}</Say>
/** 조회 한 건의 네 상태를 한곳에서. what은 '무엇을 보다'의 목적어, name은 이름, busy는 읽는 중의 온 문장 */
export function Answer<T>({of,what,name,busy,demo,empty,children}:{of:Asked<T>,what:string,name:string,busy:string,demo?:boolean,empty?:string,children:(data:T,meta?:SourceMeta)=>ReactNode}) {
  if (demo && of.phase !== 'done') return <DemoOnly what={what}/>
  if (of.phase === 'busy') return <Busy what={busy}/>
  if (of.phase === 'fail') return <Failure error={of.error!} onRetry={of.retry} what={name}/>
  if (of.phase !== 'done') return null
  if (of.empty && empty) return <Nothing title={empty}/>
  return <>{children(of.data!,of.meta)}<Source meta={of.meta}/></>
}
export const stamp = (iso:string) => formatTime(iso,{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
export function Source({meta,children}:{meta?:SourceMeta,children?:ReactNode}) {
  return meta ? <p className="k-source">{meta.cached && <b>{t('source.before')}</b>}{meta.attributionUrl ? <a href={meta.attributionUrl} target="_blank" rel="noreferrer">{meta.source}</a> : meta.source}{mix(h=>t('source.at',{time:h[0]}),stamp(meta.fetchedAt))}{children}</p> : null
}

/** 접었다 펴는 구역. 펼 때 비로소 안의 내용이 생겨 조회가 시작된다. */
export function Fold({title,meta,icon,open:start = false,children,id}:{title:string,meta?:ReactNode,icon?:ReactNode,open?:boolean,children:ReactNode,id?:string}) {
  const [on,setOn] = useState(start)
  return <section className="k-fold" data-open={on} data-fold={id}><button type="button" aria-expanded={on} onClick={()=>setOn(!on)}>{icon}<b>{title}</b>{meta && <small>{meta}</small>}<i/></button>{on && <div>{children}</div>}</section>
}

// ── 달 바퀴: 열두 달을 둥글게. 누르거나 문질러 고르고, 화살표로 돌고 스페이스로 고른다.
const polar = (r:number,deg:number) => [120+r*Math.sin(deg*Math.PI/180),120-r*Math.cos(deg*Math.PI/180)] as const
const sector = (i:number,r0:number,r1:number) => {
  const a = i*30-15+1.6, b = i*30+15-1.6, p = [polar(r1,a),polar(r1,b),polar(r0,b-1),polar(r0,a+1)].map(([x,y])=>x.toFixed(1)+' '+y.toFixed(1))
  return `M${p[0]}A${r1} ${r1} 0 0 1 ${p[1]}L${p[2]}A${r0} ${r0} 0 0 0 ${p[3]}Z`
}
const paths = Array.from({length:12},(_,i)=>sector(i,58,100))
export function MonthDial({value,onChange,label,drops,now,single,disabled,children}:{
  value:readonly number[],onChange:(months:number[])=>void,label:string,drops?:readonly number[],now?:number,single?:boolean,disabled?:boolean,children?:ReactNode}) {
  const [focus,setFocus] = useState(value[0] ?? now ?? 1), brush = useRef<boolean|null>(null), live = useRef(value)
  live.current = value
  const put = (m:number,on:boolean) => {
    if (disabled || live.current.includes(m) === on) return
    const next = on ? single ? [m] : [...live.current,m].sort((a,b)=>a-b) : live.current.filter(x=>x !== m)
    live.current = next
    onChange(next)
  }
  useEffect(()=>{ const up = () => { brush.current = null }; addEventListener('pointerup',up); addEventListener('pointercancel',up); return () => { removeEventListener('pointerup',up); removeEventListener('pointercancel',up) } },[])
  return <div className="k-dial" data-disabled={disabled || undefined}><svg viewBox="0 0 240 240" role="group" aria-label={label}>
    {paths.map((d,i)=>{
      const m = i+1, on = value.includes(m), [x,y] = polar(79,i*30), [px,py] = polar(5,i*30), n = Math.min(4,drops?.[i] ?? 0)
      return <g key={m} role="checkbox" aria-checked={on} aria-disabled={disabled} aria-label={drops?.[i] ? t('dial.monthWith',{...monthOf(m),count:drops[i]}) : t('dial.month',monthOf(m))} tabIndex={m === focus && !disabled ? 0 : -1} data-month={m} data-now={m === now || undefined}
        style={{'--px':px-120+'px','--py':py-120+'px'} as CSSProperties}
        onPointerDown={e=>{ (e.target as Element).releasePointerCapture?.(e.pointerId); brush.current = !on; setFocus(m); put(m,!on) }}
        onPointerEnter={()=>{ if (brush.current !== null && !single) put(m,brush.current) }}
        onKeyDown={e=>{
          const d = {ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1}[e.key]
          if (d) { e.preventDefault(); const to = (i+d+12)%12+1; setFocus(to); (e.currentTarget.parentNode!.children[to-1] as SVGGElement).focus() }
          else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); put(m,!on) }
        }}>
        <path d={d}/><text x={x} y={y}>{m}</text>
        {Array.from({length:n},(_,k)=>{ const [dx,dy] = polar(110,i*30+(k-(n-1)/2)*6.4); return <circle key={k} cx={dx} cy={dy} r={3.2}/> })}
      </g>
    })}
  </svg><div>{children}</div></div>
}

/** 진척 링. 근거 하나가 한 칸이고 칸 색은 그 기록의 연도 색이다. 목표가 크면 이어진 호로 그린다. */
export function Ring({parts,target,children,size = 92}:{parts:string[],target:number,children?:ReactNode,size?:number}) {
  const n = Math.max(1,target), R = 40, C = 2*Math.PI*R, seg = n <= 48, gap = n === 1 ? 0 : seg ? Math.min(3.4,C/n*.28) : 0
  const count = Math.min(parts.length,n)
  return <span className="k-ring" style={{width:size,height:size}} data-done={parts.length >= n}><svg viewBox="0 0 100 100" aria-hidden>
    {seg ? Array.from({length:n},(_,i)=><circle key={i} cx={50} cy={50} r={R} strokeDasharray={`${C/n-gap} ${C-C/n+gap}`} strokeDashoffset={-i*C/n} style={i < count ? {stroke:parts[i],'--i':i} as CSSProperties : undefined} data-on={i < count || undefined}/>)
      : <><circle cx={50} cy={50} r={R}/><circle data-on cx={50} cy={50} r={R} strokeDasharray={`${C*count/n} ${C}`} style={{stroke:parts.at(-1)}}/></>}
  </svg><span>{children}</span></span>
}

/** 목록이 바뀌면 각 항목이 이전 자리에서 미끄러져 온다(FLIP). 자체 프레임 루프 없이 브라우저 애니메이션을 쓴다. */
export function useFlip(dep:unknown) {
  const root = useRef<HTMLDivElement>(null), was = useRef(new Map<string,DOMRect|null>())
  useLayoutEffect(()=>{
    const now = new Map<string,DOMRect|null>(), base = root.current?.getBoundingClientRect()
    for (const node of root.current?.querySelectorAll<HTMLElement>('[data-flip]') ?? []) {
      const b = node.getBoundingClientRect(), key = node.dataset.flip!, rect = new DOMRect(b.x-base!.x,b.y-base!.y,b.width,b.height), old = was.current.get(key)
      // 끌려 나가 숨은 항목은 자리만 기억한다. 다시 나타날 때는 복제본이 이미 그 자리에 있어 움직이지 않는다.
      now.set(key,b.width ? rect : null)
      if (motion.reduced || !b.width || old === null) continue
      if (!old) { if (was.current.size) node.animate([{transform:'scale(.92)',opacity:0},{transform:'none',opacity:1}],{duration:260,easing:'cubic-bezier(.2,.9,.3,1)'}) }
      else if (Math.abs(old.y-rect.y) > 1 || Math.abs(old.x-rect.x) > 1)
        node.animate([{transform:`translate(${old.x-rect.x}px,${old.y-rect.y}px)`},{transform:'none'}],{duration:340,easing:'cubic-bezier(.2,1.25,.35,1)'})
    }
    was.current = now
  },[dep])
  return root
}
