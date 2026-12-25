import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ExternalLink, Luggage } from 'lucide-react'
import type { Settings as Data } from '../../../shared/index.ts'
import { cancelGlass, chooseLocale, glassOf, previewGlass, saveGlass } from '../../app/preferences.ts'
import { browserLimits, chromium } from '../../app/compat.ts'
import { t as word } from '../../app/i18n/index.ts'
import { amend, back, readRuntime, saveSettings, themeOf, projectionOf, useApp, useLive } from '../../app/state.ts'
import { useLocale, type Locale } from '../../i18n/index.ts'
import { regionName } from '../../map/names.ts'
import { Pill, Segmented, Sheet, Toggle } from '../../ui/index.ts'
import { useCatalog } from '../plan/data.ts'
import { Chips, Combo, CurrencySelect, Field, Say } from '../plan/kit.tsx'
import { regionText } from '../plan/logic.ts'
import { AirportPicker } from '../plan/pickers.tsx'
import { Care } from './Care.tsx'
import { Connections } from './Connections.tsx'
import { t } from './i18n/index.ts'
import './settings.css'

type Tab = 'basic'|'keys'|'archive'|'about'
const tabs:Tab[] = ['basic','keys','archive','about']

export function Switch({title,meta,checked,onChange,disabled}:{title:string,meta?:ReactNode,checked:boolean,onChange:(yes:boolean)=>void,disabled?:boolean}) {
  return <div className="s-switch" inert={disabled} data-off={disabled || undefined}><div><b>{title}</b>{meta && <small>{meta}</small>}</div><Toggle checked={checked} onChange={onChange} label={title}/></div>
}

// 저마다 제 이름으로 적는다. 어느 언어에서 보아도 찾을 수 있어야 한다.
const languages:[Locale,string][] = [['ko-KR','한국어'],['en-US','English'],['ja-JP','日本語'],['zh-CN','简体中文'],['fr-FR','Français'],['es-ES','Español']]
function LanguagePick() {
  const locale = useLocale(), [going,setGoing] = useState<Locale|null>(null)
  async function pick(to:Locale) {
    setGoing(to)
    await chooseLocale(to)
    setGoing(now=>now === to ? null : now)
  }
  return <Field label={t('look.language')} group hint={t('look.languageHint')}><Chips label={t('look.language')} value={[locale]} onPick={to=>void pick(to)} items={languages.map(([id,name])=>({id,label:<span lang={id}>{name}</span>}))}/>
    <small role="status">{going && going !== locale && t('look.switching',{language:languages.find(([id])=>id === going)![1]})}</small></Field>
}
const glassDefault = 80
/** 끄는 동안에는 그리기만 하고, 놓거나 키에서 손을 뗄 때 한 번 저장한다. Esc와 창 닫기는 저장된 값으로 되돌린다. */
function GlassPick() {
  const saved = useApp(glassOf), [drag,setDrag] = useState<number|null>(null), value = drag ?? saved
  // Esc 뒤에도 브라우저는 끌기를 이어 가므로 새로 누를 때까지 듣지 않는다
  const stopped = useRef(false)
  const done = () => { if (drag !== null) void saveGlass(drag); setDrag(null) }
  const cancel = () => { stopped.current = true; setDrag(null); cancelGlass() }
  useEffect(()=>cancelGlass,[])
  return <div className="s-glass"><header><b id="s-glass">{t('look.glass')}</b><output>{t('look.percent',{n:value})}</output></header>
    <input type="range" min={0} max={100} value={value} aria-labelledby="s-glass" aria-describedby="s-glass-hint" aria-valuetext={t('look.percent',{n:value})}
      onChange={e=>{ if (stopped.current) return; setDrag(+e.target.value); previewGlass(+e.target.value) }} onPointerDown={()=>{ stopped.current = false }} onPointerUp={done} onPointerCancel={cancel} onKeyUp={done} onBlur={done}
      onKeyDown={e=>{ if (e.key !== 'Escape') stopped.current = false; else if (drag !== null) { e.preventDefault(); cancel() } }}/>
    <small id="s-glass-hint">{t('look.glassHint')}</small>
    <Pill tone="plain" disabled={value === glassDefault} onClick={()=>void saveGlass(glassDefault)}>{t('look.reset',{n:glassDefault})}</Pill></div>
}

function Basic() {
  const settings = useApp(s=>s.settings?.data), theme = useApp(themeOf), projection = useApp(projectionOf), live = useLive(), catalog = useCatalog(), locale = useLocale()
  const [query,setQuery] = useState('')
  const nations = useMemo(()=>{
    const q = query.replace(/\s/g,'').toLowerCase()
    return q ? (catalog?.countries ?? []).filter(c=>(regionName(c.cca2)+regionText(c.cca2)+c.name+c.english+c.cca2).replace(/\s/g,'').toLowerCase().includes(q)).slice(0,8) : []
  },[catalog,query,locale])
  if (!settings) return <Say title={t('set.unread')} meta={t('set.unreadMeta')}/>
  const put = (patch:Partial<Data>) => void saveSettings(patch)
  return <>
    <section className="k-tile s-group"><h3>{t('basic.travel')}</h3>
      <Field label={t('basic.airport')} group><AirportPicker label={t('basic.airport')} value={settings.homeAirport} disabled={!live} onPick={homeAirport=>put({homeAirport})}/></Field>
      <Field label={t('basic.currency')}><CurrencySelect value={settings.currency} disabled={!live} onChange={currency=>put({currency})} label={t('basic.currency')}/></Field>
      <Field label={t('basic.passport')} group hint={t('basic.passportHint')}><Combo label={t('basic.passport')} value={regionText(settings.passportCountry)} placeholder={t('basic.country')} disabled={!live} onQuery={setQuery}
        options={nations.map(c=>({id:c.cca2,label:regionText(c.cca2),meta:c.cca2}))} onPick={passportCountry=>put({passportCountry})}/></Field></section>
    <section className="k-tile s-group"><h3>{t('basic.view')}</h3>
      <Switch title={t('basic.light')} meta={t('basic.lightMeta')} checked={theme === 'light'} onChange={yes=>put({theme:yes ? 'light' : 'dark'})}/>
      <Switch title={t('basic.globe')} checked={projection === 'globe'} onChange={yes=>put({projection:yes ? 'globe' : 'mercator'})}/>
      <Switch title={t('basic.still')} meta={t('basic.stillMeta')} checked={settings.reduceMotion} disabled={!live} onChange={reduceMotion=>put({reduceMotion})}/></section>
    <section className="k-tile s-group"><h3>{t('basic.outside')}</h3>
      <Switch title={t('basic.offline')} meta={t('basic.offlineMeta')} checked={settings.offline} disabled={!live} onChange={offline=>put({offline})}/>
      <Switch title={t('basic.weather')} meta={t('basic.weatherMeta')} checked={settings.autoHistoryWeather} disabled={!live} onChange={autoHistoryWeather=>put({autoHistoryWeather})}/></section>
    <section className="k-tile s-group"><h3>{t('look.title')}</h3><LanguagePick/><GlassPick/></section>
  </>
}

type Credit = [name:string,what:string,license:string,url:string]
const credits = ():{title:string,rows:Credit[]}[] => [
  {title:t('about.screen'),rows:[
    ['Dinggao UI',t('about.dinggao'),'MIT','https://dinggao.design/'],
    ['Pretendard 1.3.9',t('about.textFont'),'SIL OFL 1.1','https://github.com/orioncactus/pretendard'],
    ['Orbit',t('about.titleFont'),'SIL OFL 1.1','https://github.com/JAMO-TYPEFACE/Orbit'],
    ['Lucide',t('about.icons'),'ISC','https://lucide.dev/']]},
  {title:t('about.map'),rows:[
    ['Natural Earth 1:50m',t('about.naturalEarth'),t('about.publicDomain'),'https://www.naturalearthdata.com/about/terms-of-use/'],
    ['OpenFreeMap',t('about.openFreeMap'),t('about.publicService'),'https://openfreemap.org/'],
    ['© OpenMapTiles',t('about.openMapTiles'),t('about.credit'),'https://openmaptiles.org/'],
    ['OpenStreetMap',t('about.osm'),'ODbL','https://www.openstreetmap.org/copyright'],
    ['MapLibre GL JS',t('about.mapLibre'),'BSD-3-Clause','https://maplibre.org/']]},
  {title:t('about.bundled'),rows:[
    ['mledoze/countries',t('about.countries'),'ODbL 1.0','https://github.com/mledoze/countries'],
    ['OurAirports',t('about.airports'),t('about.publicDomain'),'https://ourairports.com/data/'],
    ['Passport Index Dataset',t('about.visas'),'MIT','https://github.com/ilyankou/passport-index-dataset']]},
  {title:t('about.asked'),rows:[
    ['Open-Meteo',t('about.openMeteo'),'CC BY 4.0','https://open-meteo.com/en/license'],
    ['Frankfurter',t('about.rates'),t('about.publicService'),'https://frankfurter.dev/'],
    ['Nager Holidays',t('about.holidays'),t('about.publicService'),'https://nagerholidays.com/'],
    ['Wikipedia',t('about.wiki'),'CC BY-SA 4.0','https://www.wikipedia.org/'],
    ['SerpApi',t('about.serpapi'),t('about.terms'),'https://serpapi.com/legal'],
    [t('about.mofa'),t('about.alerts'),t('about.official'),'https://www.0404.go.kr/']]}
]
/** 고장을 알릴 때 그대로 옮겨 적을 수 있는 네 가지. 둘러보기에서도 보인다. */
function Version() {
  const of = useApp(s=>s.runtime)
  useEffect(()=>void readRuntime(),[])
  const rows = of && [[t('about.version'),of.release],[t('about.build'),of.buildId.slice(0,8)],[t('about.format'),String(of.dataVersion)],[t('about.platform'),of.platform === 'macos' ? 'macOS' : 'Windows']]
  return <section className="k-tile s-group" data-part="version"><h3>{t('about.app')}</h3>
    {rows ? <dl className="s-sent" translate="no">{rows.map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl> : <small>{t('about.unread')}</small>}
    {!chromium && <small>{word('notice.browser')}. {browserLimits()}</small>}</section>
}
const About = () => <><Version/>{credits().map(g=><section key={g.title} className="k-tile s-group"><h3>{g.title}</h3><ul className="s-credits">{g.rows.map(([name,what,license,url])=><li key={name}>
  <a href={url} target="_blank" rel="noreferrer">{name}<ExternalLink/></a><span>{license}</span><small>{what}</small></li>)}</ul></section>)}</>

export function Settings() {
  const params = useApp(s=>s.view.params), live = useLive()
  const tab = tabs.find(id=>id === params.tab) ?? 'basic'
  return <Sheet title={t('set.title')} onClose={back} scrollKey={'settings-'+tab}><div className="k">
    <Segmented items={tabs.map(id=>({id,label:t(`set.${id}`)}))} value={tab} label={t('set.area')} onChange={tab=>amend({params:{...params,tab}})}/>
    {!live && tab !== 'about' && <Say tone="quiet" icon={<Luggage/>} title={t('set.demo')} meta={t('set.demoMeta')}/>}
    {tab === 'basic' ? <Basic/> : tab === 'keys' ? <Connections/> : tab === 'archive' ? <Care/> : <About/>}
  </div></Sheet>
}
