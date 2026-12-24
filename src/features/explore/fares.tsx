// 항공권 조회의 한 길: 캐시 확인 → 최대 횟수 예고 → 누르면 조회. 세 엔진과 비교 표가 모두 이 길로만 묻는다.
import { useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
import { Clipboard, CloudOff, ExternalLink, Gauge, KeyRound, RefreshCw, Search, WifiOff } from 'lucide-react'
import type { Day, FareBase, Flights, KeyState, Money, Provider, Queries, Result } from '../../../shared/index.ts'
import type { Live } from '../../app/source.ts'
import { getState, loadSettings, useApp, useLive } from '../../app/state.ts'
import { Pill } from '../../ui/index.ts'
import { peek, say, textOf, useKept, warn, type Fail } from '../plan/data.ts'
import { Busy, DemoOnly, Failure, mix, Say } from '../plan/kit.tsx'
import type { Quota } from '../../../shared/index.ts'
import { checkQuota, QuotaMeter, readKeys, useKeyFail, useKeys } from '../settings/Connections.tsx'
import { t } from './i18n/index.ts'
import { basisName, current, fareText, googleUrl, outsideText, priceState, type Price, type PriceState } from './logic.ts'

type Engine = 'search'|'calendar'|'explore'
type Body<E extends Engine> = Omit<Queries[`flights/${E}`][0],'mode'|'maxCalls'>
type Data<E extends Engine> = Exclude<Queries[`flights/${E}`][1],{needsSearch:true}>
export type Ask<E extends Engine = Engine> = {id:string,engine:E,label:string,body:Body<E>}
type Good<E extends Engine> = Extract<Result<Data<E>>,{ok:true}>
/** 모든 값은 요청(엔진 + 본문)마다 하나다. 같은 요청을 하는 후보가 여럿이어도 한 번만 묻는다. */
type State<E extends Engine> = {key:string,phase:'idle'|'checking'|'quote'|'running'|'done',got:Map<string,Good<E>>,old:Map<string,Good<E>>,errors:Map<string,Fail>,left:Ask<E>[],refresh:boolean}
const fresh = <E extends Engine>(key:string):State<E> => ({key,phase:'idle',got:new Map(),old:new Map(),errors:new Map(),left:[],refresh:false})
const sign = (a:Ask) => a.engine+JSON.stringify(a.body)
const unsent:Fail = {code:'ABORTED',message:'',own:()=>t('gate.unsent')}
const before = <E extends Engine>(g:Good<E>):Good<E> => g.meta ? {...g,meta:{...g.meta,cached:true}} : g
// 이 오류가 나면 남은 것도 같은 이유로 막히므로 더 보내지 않는다
const fatal = new Set(['KEY_MISSING','KEY_INVALID','QUOTA_EXCEEDED','RATE_LIMITED','OFFLINE','NETWORK'])

const keyless = (k?:Record<Provider,KeyState>|null) => !!k && (!k.serpapi.registered || k.serpapi.validation === 'invalid')
/** 유료 조회를 보내도 되는지. 그리는 때가 아니라 보내기 직전의 연결과 키를 본다. */
const cut = () => { const {settings,online} = getState(); return !settings || settings.data.offline || !online || keyless(peek('keys')) }

export function useFares<E extends Engine>(asks:readonly Ask<E>[]) {
  const live = useLive(), key = JSON.stringify(asks.map(a=>[a.id,a.engine,a.body])), [held,setHeld] = useState<State<E>>(()=>fresh(key)), stop = useRef<AbortController|null>(null), [quota] = useKept<Quota|null>('quota',null)
  // 조건이 바뀌면 앞의 결과와 예고, 기다리던 요청을 모두 버린다. 되돌아와도 되살리지 않고 다시 확인한다.
  const state = held.key === key ? held : fresh<E>(key), one = [...new Map(asks.map(a=>[sign(a),a])).values()]
  useEffect(()=>()=>{ stop.current?.abort(); setHeld(fresh('')) },[key])
  // 받은 답마다 지금 쓸 수 있는지 판정한다. 만료되는 순간 한 번 다시 그리고, 스스로 다시 묻지는 않는다.
  const [keys] = useKeys(), usable = !!live && !keyless(keys), [tick,draw] = useReducer((n:number)=>n+1,0)
  const judged = useMemo(()=>{
    const out = new Map<string,{state:PriceState,answer:Good<E>}>()
    for (const [k,g] of state.old) out.set(k,{state:priceState(g.meta,usable,true),answer:g})
    for (const [k,g] of state.got) { const s = priceState(g.meta,usable,false); out.set(k,{state:s,answer:current({state:s}) ? g : before(g)}) }
    return out
  },[held,key,usable,tick])
  useEffect(()=>{
    const next = Math.min(...[...state.got.values()].flatMap(g=>g.meta?.expiresAt ? Date.parse(g.meta.expiresAt) : []).filter(at=>at > Date.now()))
    if (next === Infinity) return
    const timer = setTimeout(draw,Math.min(next-Date.now()+5,2**31-1))
    return () => clearTimeout(timer)
  },[held,key,tick])
  const call = (l:Live,a:Ask<E>,mode:'cacheOnly'|'search'|'refresh',signal:AbortSignal) => (l.api.flights[a.engine] as unknown as (b:unknown,s:AbortSignal)=>Promise<Result<Data<E>|{needsSearch:true}>>)({...a.body,mode,...(mode !== 'cacheOnly' && {maxCalls:1})},signal)
  const heard = (l:Live,e:Fail) => { if (e.code === 'KEY_INVALID' || e.code === 'KEY_MISSING') void readKeys(l) }
  /** 0회: 이미 받아 둔 결과가 있는지만 본다 */
  async function look() {
    if (!live || !one.length) return
    stop.current?.abort()
    const {signal} = stop.current = new AbortController(), next = {...fresh<E>(key),old:new Map([...state.old,...[...state.got].map(([k,g])=>[k,before(g)] as const)])}
    setHeld({...next,phase:'checking'})
    for (const a of one) {
      if (cut()) { for (const x of one.slice(one.indexOf(a))) next.errors.set(sign(x),unsent); break }
      const r = await call(live,a,'cacheOnly',signal)
      if (signal.aborted) return
      if (!r.ok) { next.errors.set(sign(a),r.error); heard(live,r.error); if (fatal.has(r.error.code)) break }
      else if ('needsSearch' in (r.data as object)) next.left.push(a)
      else next.got.set(sign(a),r as Good<E>)
    }
    setHeld({...next,phase:next.left.length && ![...next.errors.values()].some(e=>fatal.has(e.code)) ? 'quote' : 'done'})
  }
  /** 예고한 만큼만 차례로 보낸다. 실패해도 저절로 다시 보내지 않는다. */
  async function confirm() {
    if (!live || state.phase !== 'quote') return
    stop.current?.abort()
    const {signal} = stop.current = new AbortController(), got = new Map(state.got), old = new Map(state.old), errors = new Map<string,Fail>()
    let left = state.left
    // 다시 묻는 것의 이전 값은 비교에서 빼고 따로 둔다. 새 답이 온 것만 비교에 넣는다.
    for (const a of left) { const was = got.get(sign(a)); if (was) { old.set(sign(a),before(was)); got.delete(sign(a)) } }
    const show = (phase:'running'|'done') => setHeld({key,phase,got:new Map(got),old:new Map(old),errors:new Map(errors),left,refresh:state.refresh})
    show('running')
    for (const a of state.left) {
      // 앞의 답을 기다리는 사이 연결이나 키가 끊겼으면 남은 것은 보내지 않는다
      if (cut()) { for (const x of left) errors.set(sign(x),unsent); left = []; break }
      const r = await call(live,a,state.refresh ? 'refresh' : 'search',signal)
      if (signal.aborted) return
      left = left.slice(1)
      if (r.ok && !('needsSearch' in (r.data as object))) { got.set(sign(a),r as Good<E>); old.delete(sign(a)) }
      else if (!r.ok) { errors.set(sign(a),r.error); heard(live,r.error); if (fatal.has(r.error.code)) break }
      show('running')
    }
    show('done')
    // 잔여량을 보고 있었다면 쓴 만큼 다시 읽는다. 계정 확인은 검색 횟수를 쓰지 않는다.
    if (quota) void checkQuota(live)
  }
  const cancel = () => { stop.current?.abort(); setHeld(state.phase === 'running' ? {...state,phase:'done',errors:new Map([...state.errors,...state.left.map(a=>[sign(a),{code:'ABORTED',message:'',own:()=>t('gate.maybeUsed')}] as [string,Fail])]),left:[]} : state.got.size ? {...state,phase:'done',left:[],refresh:false} : fresh(key)) }
  const again = () => setHeld({...state,phase:'quote',left:one,refresh:true})
  const by = (good:boolean) => new Map(asks.flatMap(a=>{ const j = judged.get(sign(a)); return j && current(j) === good ? [[a.id,j.answer] as const] : [] }))
  /** 답 하나의 값과 그 상태. 목록과 지도가 함께 쓴다. */
  const price = (id:string,money?:Money,basis?:string):Price => { const a = asks.find(a=>a.id === id), j = a && judged.get(sign(a)); return j && money ? {state:j.state,money,basis,at:j.answer.meta?.fetchedAt} : {state:'none'} }
  /** 조건 검색의 비교 가능한 최저 */
  const lowest = (id:string) => { const a = asks.find(a=>a.id === id), f = a && judged.get(sign(a))?.answer.data as Flights|undefined, o = f?.offers.find(o=>o.comparable && o.price?.amount === f.lowest?.amount); return price(id,f?.lowest,o && basisName(o.basis)) }
  return {...state,price,lowest,got:by(true),old:by(false),total:one.length,cached:state.got.size,look,confirm,cancel,again}
}
export type Fares<E extends Engine> = ReturnType<typeof useFares<E>>

/** 같은 조건으로 밖에서 찾기. 넘기지 못하는 조건은 복사한다. */
export function Outside({query}:{query:Pick<FareBase,'origin'|'destination'|'tripType'|'adults'|'cabin'|'directOnly'|'currency'> & {outbound?:Day,returnDate?:Day,start?:Day,end?:Day,roundTripDays?:number}}) {
  async function copy() {
    try { await navigator.clipboard.writeText(fareText(query)+`, ${query.currency}`); say('copy',()=>t('gate.copied'),()=>fareText(query)) } catch { warn('copy',()=>t('gate.notCopied'),()=>t('gate.clipboard')) }
  }
  return <><a className="pill plain x-out" href={googleUrl(query)} target="_blank" rel="noreferrer" title={outsideText(query)}><ExternalLink/><span>Google Flights</span></a><Pill tone="plain" icon={<Clipboard/>} onClick={()=>void copy()}>{t('gate.copy')}</Pill></>
}
/** 남은 조회 수. 누를 때만 확인하고, 확인은 검색 횟수를 쓰지 않는다. */
export function Left() {
  const live = useLive(), [quota] = useKept<Quota|null>('quota',null), [busy,setBusy] = useState(false), [error,setError] = useState<Fail|null>(null)
  return <div className="x-left"><QuotaMeter quota={quota}/><Pill tone="plain" icon={<Gauge/>} disabled={!live} state={busy ? 'busy' : 'idle'} onClick={async()=>{ setBusy(true); setError(null); const r = await checkQuota(live!); setBusy(false); if (!r.ok) setError(r.error) }}>{t('gate.checkQuota')}</Pill>
    {error && <Failure error={error} what={t('x.fares')}/>}</div>
}
/** 조회 단추에서 예고, 진행, 실패까지. 결과는 children이 그린다. */
export function FareGate<E extends Engine>({fares:f,fault,label = t('gate.find'),outside,children}:{fares:Fares<E>,fault?:string,label?:string,outside?:ReactNode,children?:ReactNode}) {
  const live = useLive(), [keys] = useKeys(), [keyFail] = useKeyFail(), [quota] = useKept<Quota|null>('quota',null), set = useApp(s=>!!s.settings), off = useApp(s=>!!s.settings?.data.offline), online = useApp(s=>s.online)
  if (!live) return <DemoOnly what={t('gate.fares')}/>
  // 유료 조회는 연결과 키가 확인됐을 때만 연다. 이미 받은 결과는 그대로 보인다.
  const shut = !set ? <Say tone="warn" icon={<CloudOff/>} title={t('gate.noSettings')} meta={t('gate.noSettingsMeta')}><Pill tone="plain" icon={<RefreshCw/>} onClick={()=>void loadSettings()}>{t('gate.readAgain')}</Pill>{outside}</Say>
    : off ? <Failure error={{code:'OFFLINE',message:''}} what={t('x.fares')}>{outside}</Failure>
    : !online ? <div data-code="NO_NETWORK"><Say tone="warn" icon={<WifiOff/>} title={t('gate.noNetwork')} meta={t('gate.noNetworkMeta')}/></div>
    : !keys ? keyFail ? <Say tone="warn" icon={<KeyRound/>} title={t('gate.keysUnread')} meta={textOf(keyFail)}><Pill tone="plain" icon={<RefreshCw/>} onClick={()=>void readKeys(live)}>{t('gate.readAgain')}</Pill>{outside}</Say> : <Busy what={t('gate.keysReading')}/>
    : keyless(keys) ? <Failure error={{code:keys.serpapi.registered ? 'KEY_INVALID' : 'KEY_MISSING',message:''}} what={t('x.fares')}>{outside}</Failure> : null
  if (shut) return <>{shut}{(f.got.size > 0 || f.old.size > 0) && children}</>
  const month = quota?.totalLeft ?? quota?.planLeft, recent = !!quota && Date.now()-Date.parse(quota.checkedAt) < 36e5, hour = recent && quota.hourlyLimit !== undefined && quota.hourUsed !== undefined ? Math.max(0,quota.hourlyLimit-quota.hourUsed) : undefined
  const errors = [...new Map([...f.errors].map(([,e])=>[e.code,e])).values()], lack = month !== undefined && f.left.length > month ? 'month' as const : hour !== undefined && f.left.length > hour ? 'hour' as const : undefined, room = lack === 'month' ? month : hour
  return <>
    {(f.phase === 'idle' || f.phase === 'checking') && <div className="k-row"><Pill tone="fill" icon={<Search/>} disabled={!!fault || !f.total} state={f.phase === 'checking' ? 'busy' : 'idle'} onClick={()=>void f.look()}>{label}</Pill>{outside}</div>}
    {f.phase === 'idle' && fault && <small className="x-fault">{fault}</small>}
    {f.phase === 'quote' && <section className="k-tile x-quote" data-quote={f.left.length}><p><b>{mix(h=>t('gate.quote',{n:f.left.length,at:h[0]}),f.left.length)}</b><small>{f.refresh ? t('gate.quoteFresh') : f.cached ? t('gate.quoteRest',{n:f.cached}) : t('gate.quoteNone')}</small></p>
      <ul className="x-asks">{f.left.map(a=><li key={a.id}>{'destination' in a.body ? fareText(a.body as unknown as FareBase) : t('gate.anywhere',{at:a.body.origin})}</li>)}</ul>
      <Left/>{lack && <small className="x-fault" role="alert">{mix(h=>t(lack === 'month' ? 'gate.lackMonth' : 'gate.lackHour',{room:h[0],n:f.left.length,at:h[1]}),room,f.left.length)}{t(f.left.length > 1 ? 'gate.fewer' : lack === 'month' ? 'gate.nextMonth' : 'gate.nextHour')}</small>}
      <div className="k-row end"><Pill tone="plain" onClick={f.cancel}>{t('gate.quit')}</Pill><Pill tone="fill" disabled={!!lack} onClick={()=>void f.confirm()}>{mix(h=>t('gate.go',{n:f.left.length,at:h[0]}),f.left.length)}</Pill></div></section>}
    {f.phase === 'running' && <Busy what={f.total > 1 ? t('gate.runningLeft',{n:f.left.length}) : t('gate.running')} onCancel={f.cancel}/>}
    {errors.map(e=><Failure key={e.code} error={e} what={t('x.fares')} onRetry={()=>void f.look()}>{outside}</Failure>)}
    {children}
    {f.phase === 'done' && (f.got.size > 0 || (f.old.size > 0 && !errors.length)) && <div className="k-row"><Pill tone="plain" icon={<RefreshCw/>} onClick={f.again}>{t('gate.again')}</Pill>{!errors.length && outside}</div>}
  </>
}
