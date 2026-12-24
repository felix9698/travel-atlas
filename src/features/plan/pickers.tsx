import { useMemo, useState } from 'react'
import { Search, X } from 'lucide-react'
import type { GeoResult, Language, Point } from '../../../shared/index.ts'
import { useLive } from '../../app/state.ts'
import { getLanguage, getLocale, useLanguage } from '../../i18n/index.ts'
import { Pill } from '../../ui/index.ts'
import { textOf, useAsk, useCatalog, type Catalog } from './data.ts'
import { t } from './i18n/index.ts'
import { comma, kmText, regionText } from './logic.ts'
import { Combo, mix } from './kit.tsx'

/** language는 이름이 적힌 말. 그 말의 위키에만 이 이름으로 묻는다. */
export type Spot = {name:string,language?:Language,region?:string,point?:Point,zone?:string}
const metaOf = (r:GeoResult) => [r.kind === 'country' ? t('place.country') : r.admin,r.region && r.kind !== 'country' && regionText(r.region)].filter(Boolean).join(comma())
/** 도시·나라 찾기. 번들 지명이 먼저 나오고, 밖에서 찾기는 사용자가 누를 때만 한다. */
export function PlacePicker({label,value,placeholder = t('place.hint'),onPick,cityOnly,disabled}:{label:string,value:string,placeholder?:string,onPick:(s:Spot)=>void,cityOnly?:boolean,disabled?:boolean}) {
  const catalog = useCatalog(), live = useLive(), language = useLanguage()
  // 밖에서 찾기는 누른 순간의 말로 묻는다. 그 뒤에 화면 언어를 바꿔도 다시 묻지 않고 받은 답을 그대로 둔다.
  const [query,setQuery] = useState(''), [far,setFar] = useState<{query:string,language:Language}|null>(null)
  const asked = useAsk<GeoResult[]>(far && far.query === query && `geo:${far.language}:${far.query}`,live && (signal=>live.api.geo.search({query:far!.query,language:far!.language,count:10},signal)))
  const near = useMemo(()=>catalog?.searchLocalPlaces(query,8,language).filter(r=>!cityOnly || r.kind === 'city') ?? [],[catalog,query,cityOnly,language])
  const rows = [...near,...asked.data ?? []]
  return <Combo label={label} value={value} placeholder={placeholder} disabled={disabled} options={rows.map((r,i)=>({id:String(i),label:r.name,meta:metaOf(r)}))} onQuery={setQuery}
    onPick={i=>{ const r = rows[+i]; onPick({name:r.name,language:+i < near.length ? language : asked.meta?.language as Language|undefined ?? far?.language,region:r.region,...(r.kind !== 'country' && {point:r.point}),zone:r.zone}) }}
    footer={query=>live && (asked.phase === 'done' ? <p>{asked.empty ? t('place.farNone') : t('place.farFrom',{language:new Intl.DisplayNames(getLocale(),{type:'language'}).of(far!.language)!})}</p> : asked.phase === 'fail' ? <p>{textOf(asked.error!)}</p>
      : <Pill tone="plain" icon={<Search/>} state={asked.phase === 'busy' ? 'busy' : 'idle'} onPointerDown={e=>e.preventDefault()} onClick={()=>setFar({query,language})}>{t('place.farMore')}</Pill>)}/>
}
export const airportText = (catalog:Catalog|null,iata:string) => {
  const a = catalog?.searchAirports(iata,1)[0]
  return a?.iata === iata ? `${iata} ${catalog!.cityOf(a,getLanguage())}` : iata
}
export function AirportPicker({label,value,onPick,disabled}:{label:string,value:string,onPick:(iata:string)=>void,disabled?:boolean}) {
  const catalog = useCatalog(), language = useLanguage(), [query,setQuery] = useState('')
  const rows = useMemo(()=>catalog?.searchAirports(query,8,language) ?? [],[catalog,query,language])
  return <Combo label={label} value={value && airportText(catalog,value)} placeholder={t('airport.hint')} disabled={disabled} onQuery={setQuery} onPick={onPick}
    options={rows.map(a=>({id:a.iata,label:`${a.iata} ${catalog!.cityOf(a,language)}`,meta:`${a.name}, ${regionText(a.region)}`}))}/>
}
/** 가까운 공항을 직선거리와 함께 보여 주고 사용자가 고른다. */
export function NearAirports({point,value,onToggle,limit = 5}:{point?:Point,value:readonly string[],onToggle:(iata:string)=>void,limit?:number}) {
  const catalog = useCatalog(), rows = useMemo(()=>point && catalog?.nearestAirports(point,limit),[catalog,point?.lng,point?.lat,limit])
  if (!rows?.length) return null
  return <div className="k-near" role="group" aria-label={t('airport.near')}>{rows.map(a=><button key={a.iata} type="button" aria-pressed={value.includes(a.iata)} onClick={()=>onToggle(a.iata)}>
    <b>{a.iata}</b><span>{catalog!.cityOf(a,getLanguage())}</span><small>{mix(h=>t('airport.straight',{at:h[0]}),kmText(a.distanceKm))}</small></button>)}</div>
}
export const Tag = ({children,onRemove,label}:{children:string,onRemove:()=>void,label:string}) => <button type="button" className="k-tag" onClick={onRemove} aria-label={t('tag.remove',{label})}>{children}<X/></button>
