import { useEffect, useState } from 'react'
import { ExternalLink, Gauge, KeyRound, ShieldCheck, Trash2 } from 'lucide-react'
import type { KeyState, Provider, Quota } from '../../../shared/index.ts'
import type { Live } from '../../app/source.ts'
import { getState, loadSettings, readRuntime, saveSettings, set, useApp, useLive } from '../../app/state.ts'
import { formatDate, formatNumber, read, serverText } from '../../i18n/index.ts'
import { Pill } from '../../ui/index.ts'
import { forgetAnswers, keep, textOf, useKept, warn, type Fail } from '../plan/data.ts'
import { cx, Failure, Form, mix, Say, stamp } from '../plan/kit.tsx'
import { t } from './i18n/index.ts'
import { Switch } from './Settings.tsx'

const providers = ():Record<Provider,{name:string,what:string,where:string,url:string,note:string}> => ({
  serpapi:{name:t('key.flights'),what:t('key.flightsWhat'),where:t('key.flightsWhere'),url:'https://serpapi.com/manage-api-key',note:t('key.flightsNote')},
  travelAlarm:{name:t('key.alerts'),what:t('key.alertsWhat'),where:t('key.alertsWhere'),url:'https://www.data.go.kr/data/15076237/openapi.do',note:t('key.alertsNote')}
})
export const useKeys = () => useKept<Record<Provider,KeyState>|null>('keys',null)
export const useKeyFail = () => useKept<Fail|null>('keys-fail',null)
export async function readKeys(live:Live) {
  const result = await live.api.keys.list()
  if (result.ok) keep('personal:keys',result.data)
  keep('personal:keys-fail',result.ok ? null : result.error)
  return result
}
/** 등록된 키로 실제 조회 한 번을 해서 맞는지 본다. SerpApi 계정 확인은 검색 횟수를 쓰지 않는다. */
export async function checkQuota(live:Live) {
  const result = await live.api.flights.quota()
  if (result.ok) keep('personal:quota',result.data)
  void readKeys(live)
  return result
}
const n = (v?:number) => v === undefined ? t('key.unknown') : t('key.times',{n:formatNumber(v)})
/** 남은 조회 수. 확인하기 전에는 숫자를 만들지 않는다. */
export function QuotaMeter({quota}:{quota:Quota|null}) {
  if (!quota) return <p className="s-quota-none">{t('quota.none')}</p>
  const left = quota.totalLeft ?? quota.planLeft, max = quota.monthlyLimit, part = left !== undefined && max ? Math.min(1,left/max) : undefined
  return <div className="s-quota"><div>{mix(h=>max ? t('quota.leftOf',{at:h[0],max:formatNumber(max)}) : t('quota.left',{at:h[0]}),<b>{left === undefined ? '?' : formatNumber(left)}</b>)}</div>
    {part !== undefined && <i role="img" aria-label={t('quota.share',{n:Math.round(part*100)})}><u style={{transform:`scaleX(${part})`}} data-low={part < .15 || undefined}/></i>}
    <small>{mix(h=>t('quota.hour',{at:h[0]}),n(quota.hourUsed))}{quota.hourlyLimit ? ` / ${n(quota.hourlyLimit)}` : ''}{quota.renewDate && t('quota.renews',{at:formatDate({precision:'day',value:quota.renewDate})})}{mix(h=>t('quota.checked',{at:h[0]}),stamp(quota.checkedAt))}</small></div>
}

type Look = {text:string,tone:'off'|'on'|'wait'|'bad'}
function look(state:KeyState|undefined,checking:boolean):Look {
  if (checking) return {text:t('look.checking'),tone:'wait'}
  if (!state) return {text:t('look.loading'),tone:'wait'}
  if (!state.registered) return {text:t('look.notRegistered'),tone:'off'}
  if (state.validation === 'invalid') return {text:t('look.wrong'),tone:'bad'}
  return {text:(state.validation === 'valid' ? t('look.usable') : t('look.unchecked'))+(state.storage === 'memory' ? t('look.memory') : ''),tone:state.validation === 'valid' ? 'on' : 'wait'}
}
function KeyCard({provider,live,state,quota}:{provider:Provider,live:Live|null,state?:KeyState,quota:Quota|null}) {
  const info = providers()[provider], storage = useApp(s=>s.runtime?.keyStorage), remember = useApp(s=>s.settings?.data.rememberKeys ?? true) && storage !== 'session'
  const [key,setKey] = useState(''), [editing,edit] = useState(false), [busy,setBusy] = useState<'save'|'check'|'remove'|null>(null), [error,setError] = useState<Fail|null>(null)
  const status = look(live ? state : {registered:false,validation:'unchecked',storage:'none'},busy === 'check')
  async function check() {
    setBusy('check'); setError(null)
    const result = provider === 'serpapi' ? await checkQuota(live!) : await live!.api.alerts({region:'JP'})
    await readKeys(live!)
    setBusy(null)
    if (!result.ok) setError(result.error)
  }
  async function save() {
    const value = key.trim()
    if (!value || busy) return
    // 보내는 순간 입력칸을 비운다. 값은 상태나 저장소에 남기지 않는다.
    setKey('')
    setBusy('save'); setError(null)
    const result = await live!.api.keys.save(provider,{key:value,remember})
    setKey('')
    if (!result.ok) { setBusy(null); setError(result.error); return }
    forgetAnswers()
    if (provider === 'serpapi') keep('personal:quota',null)
    edit(false)
    await readKeys(live!)
    await check()
  }
  async function remove() {
    setBusy('remove'); setError(null)
    const result = await live!.api.keys.remove(provider)
    forgetAnswers()
    if (provider === 'serpapi') keep('personal:quota',null)
    await readKeys(live!)
    setBusy(null)
    if (!result.ok) { const {error} = result; warn('key',()=>t('key.notRemoved'),()=>textOf(error)) }
  }
  return <section className="k-tile s-key" data-provider={provider} data-tone={status.tone}>
    <header><i><KeyRound/></i><div><h3>{info.name}</h3><small role="status">{status.text}</small></div></header>
    <p>{mix(h=>t('key.sentence',{what:h[0]}),info.what)}</p>
    {/* 맥에서 메모리에만 두는 것은 정상이다. 저장에 실패했다고 알리지 않는다 */}
    {state?.warning && !(storage === 'session' && state.storage === 'memory') && <Say tone="warn" icon={<ShieldCheck/>} title={t('key.notKept')} meta={serverText(state.warning,state.warningDetail)}/>}
    {error && <Failure error={error} onRetry={error.code === 'KEY_INVALID' ? undefined : ()=>void check()} what={info.name}/>}
    {provider === 'serpapi' && state?.registered && <QuotaMeter quota={quota}/>}
    {editing ? <Form label={t('key.formOf',{name:info.name})} onSubmit={()=>void save()} onCancel={()=>{ setKey(''); edit(false) }}>
      <input className="k-input" type="password" value={key} disabled={!!busy} onChange={e=>setKey(e.target.value)} aria-label={t('key.of',{name:info.name})} placeholder={t('key.paste')} autoComplete="off" spellCheck={false}/>
      <small>{info.note}</small>
      <div className="k-row end"><Pill tone="plain" onClick={()=>{ setKey(''); edit(false) }}>{t('key.cancel')}</Pill><Pill tone="fill" type="submit" disabled={!key.trim() || !!busy} state={busy ? 'busy' : 'idle'}>{t('key.submit')}</Pill></div></Form>
      : <div className="k-row">
        {state?.registered ? <><Pill tone="fill" icon={<Gauge/>} state={busy === 'check' ? 'busy' : 'idle'} disabled={!live || !!busy} onClick={()=>void check()}>{provider === 'serpapi' ? t('key.checkQuota') : t('key.check')}</Pill>
          <Pill tone="plain" disabled={!live || !!busy} onClick={()=>edit(true)}>{t('key.change')}</Pill><Pill tone="plain" icon={<Trash2/>} state={busy === 'remove' ? 'busy' : 'idle'} disabled={!live || !!busy} onClick={()=>void remove()}>{t('key.delete')}</Pill></>
          : <Pill tone="fill" state={busy === 'save' ? 'busy' : 'idle'} disabled={!live || !!busy} onClick={()=>edit(true)}>{t('key.add')}</Pill>}
        <a className={cx('s-link')} href={info.url} target="_blank" rel="noreferrer">{info.where}<ExternalLink/></a></div>}
  </section>
}
export function Connections() {
  const live = useLive(), [keys] = useKeys(), [quota] = useKept<Quota|null>('quota',null), remember = useApp(s=>s.settings?.data.rememberKeys ?? true), storage = useApp(s=>s.runtime?.keyStorage)
  const [failed,setFailed] = useState<Fail|null>(null), [stuck,setStuck] = useState<{to:boolean,why?:string}|null>(null), [busy,setBusy] = useState(false)
  const reread = () => { if (live) void readKeys(live).then(r=>setFailed(r.ok ? null : r.error)) }
  useEffect(reread,[live])
  useEffect(()=>void readRuntime(),[])
  // 끄면 서버가 암호문을 지운다. 지울 수 없으면 설정 자체가 바뀌지 않으므로 실제 상태를 다시 읽고 여기서 다시 시도하게 한다.
  async function flip(rememberKeys:boolean) {
    setBusy(true); setStuck(null)
    await saveSettings({rememberKeys})
    const kept = getState().settings?.data.rememberKeys === rememberKeys
    if (!kept) { const {notice} = getState(), mine = notice?.id === 'settings'; if (mine) set({notice:null}); await loadSettings(); setStuck({to:rememberKeys,why:mine && notice.meta ? read(notice.meta) : undefined}) }
    const r = await readKeys(live!)
    setFailed(r.ok ? null : r.error); setBusy(false)
  }
  const passing = !!keys && Object.values(keys).some(k=>k.registered && k.storage === 'memory')
  return <>
    {failed && <Failure error={failed} onRetry={reread} what={t('key.state')}/>}
    <KeyCard provider="serpapi" live={live} state={keys?.serpapi} quota={quota}/>
    <KeyCard provider="travelAlarm" live={live} state={keys?.travelAlarm} quota={null}/>
    {storage !== 'dpapi' ? <section className="k-tile s-group" data-part="key-session"><h3>{t(storage ? 'key.session' : 'key.unsure')}</h3><small>{t(storage ? 'key.sessionMeta' : 'key.unsureMeta')}</small></section>
    : <section className="k-tile s-group"><Switch title={t('key.remember')} meta={t('key.rememberMeta')} checked={remember} disabled={!live || busy} onChange={yes=>void flip(yes)}/>
      {remember && passing && <small>{t('key.passing')}</small>}
      {stuck !== null && <Say tone="warn" icon={<ShieldCheck/>} title={stuck.to ? t('key.stuckOn') : t('key.stuckOff')} meta={stuck.why}><Pill tone="fill" state={busy ? 'busy' : 'idle'} onClick={()=>void flip(stuck.to)}>{t('key.retry')}</Pill></Say>}</section>}
    <p className="dim">{t('key.without')}</p>
    <section className="k-tile s-group"><h3>{t('sent.title')}</h3><dl className="s-sent">{(['place','near','page'] as const).map(k=><div key={k}><dt>{t(`sent.${k}`)}</dt><dd>{t(`sent.${k}Meta`)}</dd></div>)}</dl><small>{t('sent.meta')}</small></section>
  </>
}
