import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { ExternalLink, Heart, HeartPlus, MapPin, Plus } from 'lucide-react'
import type { Language, WikiSummary } from '../../../shared/index.ts'
import { Pic } from '../../app/Pic.tsx'
import { atlas } from '../../app/atlas.ts'
import { dateKey, dateText, firstSentence, rangeText, wishKeyOf, yearText, type Moment } from '../../app/derive.ts'
import { askedIn, cut, listed, regionText, t } from '../../app/i18n/index.ts'
import { allMoments } from '../../app/model.ts'
import { amend, back, open, openPlace, selectRegion, set, useApp, useLive } from '../../app/state.ts'
import { useYearColors } from '../../app/useYearColors.ts'
import { getLanguage, messageOf, serverText, useLanguage } from '../../i18n/index.ts'
import { regionName, regionParts, type Point } from '../../map/index.ts'
import { Pill, Sheet } from '../../ui/index.ts'
import { saveDoc, say, useAsk, useCatalog, warn } from '../plan/data.ts'
import { samePlace } from '../compare/logic.ts'
import { Busy, Fold } from '../plan/kit.tsx'
import { km } from '../record/form.ts'
import { currencyName, languageName } from './words.ts'
import './country.css'

type Geo = typeof import('../record/geo.ts')
const tongues:Language[] = ['ko','en','ja','zh','fr','es']
/** 세계 › 나라 › 도시. 다녀온 곳이면 해마다의 여행과 도시, 아니면 갈 만한 도시와 후보 저장. */
export function CountryScreen() {
  const region = useApp(s=>s.view.params.region) ?? '', data = useApp(s=>s.data), live = useLive(), {colorOf} = useYearColors(), catalog = useCatalog()
  const name = regionText(region), language = useLanguage(), [geo,setGeo] = useState<Geo|null>(null), [saving,setSaving] = useState<number|'country'>()
  useEffect(()=>{ let on = true; void import('../record/geo.ts').then(g=>{ if (on) setGeo(g) }); return () => { on = false } },[])
  const rows = useMemo(()=>allMoments(data).filter(m=>m.entry.kind === 'visit' && m.place?.region === region),[data,region]), visited = rows.length > 0
  const years = [...new Set(rows.flatMap(m=>m.year ?? []))].sort((a,b)=>b-a)
  const trips = useMemo(()=>[...new Set(rows.map(m=>m.tripId))].map(id=>data!.trips.find(x=>x.id === id)!).sort((a,b)=>dateKey(a.start) < dateKey(b.start) ? 1 : -1),[rows,data])
  // 이름이 같아도 자리가 다르면 다른 곳이다. 자리를 아는 곳과 모르는 곳도 이름만으로 합치지 않는다.
  const towns = useMemo(()=>{ const out:Moment[][] = []; for (const m of rows) { const own = out.find(([a])=>(a.tripId === m.tripId && a.place!.id === m.place!.id) || (!a.point === !m.point && samePlace(a,m))); if (own) own.push(m); else out.push([m]) } return out },[rows])
  const wishes = data?.wishes.filter(w=>w.region === region) ?? [], info = catalog?.country(region), parts = useMemo(()=>regionParts(region,language),[region,language])
  // 나라를 연 순간의 언어로 묻는다. 그 뒤에 화면 언어를 바꿔도 다시 묻지 않고 받은 소개를 그대로 둔다.
  const ask = useMemo(()=>({language:getLanguage(),title:regionText(region)}),[region])
  const wiki = useAsk<WikiSummary>(`wiki:${ask.language}:${ask.title}`,live && (signal=>live.api.wiki.summary(ask,signal)))
  const more = `https://${ask.language}.wikipedia.org/wiki/${encodeURIComponent(ask.title)}`, told = wiki.data && askedIn((wiki.meta?.language ?? ask.language) as Language)
  const wish = async(id:number|'country',title:string,point?:Point) => {
    setSaving(id)
    const got = await saveDoc(live!,'wishes',{id:crypto.randomUUID(),title,region,...(point && {position:{...point,precision:'city',source:'search'}}),months:[],reason:'',priority:'normal',airports:[]},null)
    setSaving(undefined)
    if (got.ok) say('wish',()=>t('wish.saved'),title,{label:()=>t('wish.inPlan'),run:()=>{ set({notice:null}); open({screen:'plan',params:{tab:'wishes',wishId:got.stored.data.id}}) }})
    else warn('wish',()=>t('wish.failed'),()=>messageOf(got.error))
  }
  // 같은 나라의 후보 가운데 이름이 같거나, 여기서 담아 자리가 꼭 같은 것. 뒤의 것이 다른 언어로 담은 후보를 알아본다.
  const wished = (names:(string|undefined)[],at?:Point) => wishes.some(w=>names.includes(w.title) || !!at && w.position?.lng === at.lng && w.position.lat === at.lat)
  const all = wished([regionName(region),name,...tongues.map(l=>catalog?.countryDisplay(region,l)?.name)])
  // 다녀온 도시는 자리로 가려 뺀다. 이름은 어느 언어로든 적혀 있을 수 있다. 자리를 모르는 기록만 자료의 이름(한국어)이 들어 있는지 본다.
  const candidates = useMemo(()=>geo?.citiesOf(region).filter(c=>!towns.some(([m])=>m.point ? km(m.point,c.point) < 15 : m.place!.name.includes(c.name))).map(c=>({id:c.ordinal,name:geo.cityName(c),ko:c.name,point:c.point})) ?? [],[geo,region,towns,language])
  return <Sheet title={name} onClose={back} scrollKey="country" footer={<div style={{display:'flex',gap:6}}><Pill tone="fill" icon={<Plus/>} onClick={()=>open({screen:'add',params:{region}})}>{visited ? t('trip.addEntry') : t('country.beenThere')}</Pill>
      {!visited && live && !all && <Pill tone="plain" icon={<HeartPlus/>} state={saving === 'country' ? 'busy' : 'idle'} onClick={()=>void wish('country',name)}>{t('wish.add')}</Pill>}</div>}>
    <div className="k c" data-visited={visited}>
      <nav className="c-path" aria-label={t('word.location')}><button type="button" onClick={()=>{ amend({screen:'atlas',params:{},selection:{}}); atlas.world() }}>{t('country.world')}</button><span aria-hidden>›</span><button type="button" onClick={()=>atlas.country(region)}>{name}</button></nav>
      {visited ? <>
        <p className="c-sum">{cut(years.length ? t('country.sumYears',{years:years.length,n:trips.length}) : t('country.sumTrips',{n:trips.length}),'여행 ',trips.length)}{years[0] && <>{t('country.lastBefore')}<b>{cut(yearText(years[0]),years[0])}</b></>}</p>
        {years.length > 0 && <div className="c-years" aria-label={t('country.years')}>{years.map(y=><span key={y} style={{'--c':colorOf(y)} as CSSProperties}>{y}</span>)}</div>}
        <div className="c-trips">{trips.map(p=>{ const own = rows.filter(m=>m.tripId === p.id), hash = own.find(m=>m.entry.favorite && m.cover)?.cover ?? own.find(m=>m.cover)?.cover
          return <button key={p.id} type="button" style={{'--c':colorOf(own.at(-1)?.year)} as CSSProperties} onClick={()=>open({screen:'trip',params:{tripId:p.id}})}>{hash && <Pic hash={hash} alt=""/>}<span><b>{p.title}</b><small>{rangeText(p.start,p.end)}</small></span></button> })}</div>
        <section className="c-list"><h3>{t('country.places')}</h3>{towns.map(ms=>{ const m = ms.findLast(x=>x.cover) ?? ms.at(-1)!
          return <button key={ms[0].id} type="button" onClick={()=>{ if (m.point) { openPlace(m.tripId,m.place!.id,m.id); atlas.place(m.point,11) } else open({screen:'trip',params:{tripId:m.tripId,entryId:m.entry.id}}) }}><span className="r-mini">{m.cover && <Pic hash={m.cover} alt=""/>}</span>
            <span><b>{m.place!.name}</b><small>{m.point ? firstSentence(m.entry.text) || dateText(m.entry.when.date) : t('country.countryOnly')}</small></span><em>{listed(...new Set(ms.map(x=>x.year ?? t('word.noDate'))))}</em></button> })}</section>
      </> : <p className="c-sum">{t('country.none')}</p>}
      {(wishes.length > 0 || candidates.length > 0) && <section className="c-list"><h3>{visited ? t('country.nextTime') : t('country.cities')}</h3>
        {wishes.map(w=><button key={w.id} type="button" onClick={()=>{ if (w.position) { amend({lens:'plan',selection:{pinKey:wishKeyOf(w.id)}}); atlas.place(w.position,8) } else open({screen:'plan',params:{tab:'wishes',wishId:w.id}}) }}><Heart className="c-heart"/><span><b>{w.title}</b><small>{w.reason || t('country.wished')}</small></span></button>)}
        <div className="c-cities">{candidates.map(c=><span key={c.id}><button type="button" onClick={()=>atlas.place(c.point,8)}><MapPin/>{c.name}</button>{live && !wished([c.name,c.ko],c.point) && <button type="button" aria-label={t('wish.addNamed',{name:c.name})} title={t('wish.add')} disabled={saving === c.id} onClick={()=>void wish(c.id,c.name,c.point)}><HeartPlus/></button>}</span>)}</div></section>}
      {parts.length > 0 && <Fold title={t('country.parts')} meta={t('common.placesCount',{n:parts.length})}><div className="k-chips">{parts.slice(0,40).map(p=><button key={p.region+p.part} type="button" onClick={()=>p.region === region ? atlas.country(region,p.part) : selectRegion(p.region,p.part)}>{p.label}</button>)}</div></Fold>}
      <section className="c-info"><h3>{cut(t('country.about',{name}),name)}</h3>
        {info && <dl className="k-lines">{([[t('country.capital'),listed(...catalog!.countryDisplay(region,language)?.capitals ?? info.capitals)],[t('country.currency'),listed(...info.currencies.map(currencyName))],[t('country.language'),listed(...info.languages.map(languageName))]] as const).filter(([,v])=>v).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
        {wiki.phase === 'busy' && <Busy what={t('country.reading')}/>}
        {wiki.data?.extract && <p lang={ask.language}>{wiki.data.extract}</p>}
        <p className="k-source"><a href={wiki.data?.url ?? more} target="_blank" rel="noreferrer">{t('country.wiki')+' '}<ExternalLink/></a>{wiki.data ? t('list.sep')+listed(serverText(wiki.data.attribution,wiki.data.detail),told && t('country.inLanguage',{language:told})) : wiki.phase === 'fail' ? t('country.wikiFailed') : ''}</p></section>
    </div>
  </Sheet>
}
