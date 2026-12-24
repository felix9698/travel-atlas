import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { CalendarDays, Luggage, Flag, Globe, MapPin, Maximize, Moon, NotebookPen, Play, Route, Search, Star, Sun, SunMoon } from 'lucide-react'
import type { GeoResult, Language } from '../../shared/index.ts'
import { useAsk, useCatalog } from '../features/plan/data.ts'
import { Command, type CommandGroup } from '../ui/index.ts'
import { getLanguage, messageOf, read, useLocale } from '../i18n/index.ts'
import { atlas } from './atlas.ts'
import { dateText, firstSentence, pinKeyOf, wishKeyOf } from './derive.ts'
import { dateOf } from '../features/record/form.ts'
import { courseOf } from '../features/replay/logic.ts'
import { allEntries, momentOf } from './model.ts'
import { askedIn, listed, regionText, t } from './i18n/index.ts'
import { dock, screens } from './screens.tsx'
import { amend, enterDemo, exitDemo, getState, goScreen, open, openPlace, projectionOf, saveSettings, selectRegion, set, showDay, themeOf, useApp, useLive } from './state.ts'

export const flipProjection = () => { void saveSettings({projection:projectionOf(getState()) === 'globe' ? 'mercator' : 'globe'}) }
export const flipTheme = () => { void saveSettings({theme:themeOf(getState()) === 'dark' ? 'light' : 'dark'}) }
const flat = (s:string) => s.normalize('NFKC').toLowerCase().replace(/\s/g,'')
/** '2018', '2018-12', '2018년 12월 24일', '2018年12月24日', '2018. 12. 24.' */
export function readDate(text:string) {
  const m = /^(\d{4})(?:\s*[-./년年]\s*(\d{1,2})(?:\s*[-./월月]\s*(\d{1,2}))?)?\s*[.월일년年月日]?$/.exec(text.trim())
  if (!m || +m[1] < 1900 || +m[1] > 2199) return
  const d = dateOf([m[1],m[2],m[3]].filter(Boolean).map((x,i)=>i ? x.padStart(2,'0') : x).join('-'))
  if (d.precision === 'unknown' || (m[2] && (+m[2] < 1 || +m[2] > 12)) || (m[3] && new Date(d.value+'T00:00').getDate() !== +m[3])) return
  return d
}
type Row = {id:string,label:string,meta?:string,icon:ReactNode,offer?:boolean,run:()=>void}
/** 내 장소·글·태그, 내장 지명, 명령. 밖에서 찾기는 고를 때만 한다. */
export function Commands() {
  const [query,setQuery] = useState(''), [far,setFar] = useState<{query:string,language:Language}|null>(null), q = flat(query)
  const data = useApp(s=>s.data), demo = useApp(s=>s.view.mode === 'demo'), dark = useApp(themeOf) === 'dark', globe = useApp(projectionOf) === 'globe', transit = useApp(s=>!!s.view.transit), night = useApp(s=>s.night), live = useLive(), catalog = useCatalog()
  // 보고 있는 여행, 없으면 카드가 보여 주는 기록의 여행
  const shown = useApp(s=>s.view.params.tripId ?? s.view.selection.pinKey?.split(':')[0]), moment = useApp(momentOf), walk = [shown,moment?.tripId].map(id=>data?.trips.find(x=>x.id === id)).find(x=>x && courseOf([x],{tripId:x.id}).stops.length)
  // 입력이 멈춘 뒤가 아니라 고른 순간에만, 그 순간의 언어로 묻는다. 글자가 바뀌면 이전 결과는 버린다. 언어만 바꾸면 다시 묻지 않는다.
  const asked = useAsk<GeoResult[]>(far && far.query === query.trim() && `geo:${far.language}:${far.query}`,live && (signal=>live.api.geo.search({query:far!.query,language:far!.language,count:8},signal)))
  useEffect(()=>{ if (far && far.query !== query.trim()) setFar(null) },[query])
  const locale = useLocale()
  const groups = useMemo<{label:string,items:Row[]}[]>(()=>{
    const has = (...s:(string|undefined)[]) => s.some(x=>x && flat(x).includes(q)), rows = allEntries(data)
    const places = new Map<string,{name:string,region?:string,n:number,run:()=>void}>()
    if (q) for (const m of rows) if (m.place && has(m.place.name,m.place.region && regionText(m.place.region))) {
      const key = m.tripId+m.place.id, was = places.get(key), p = m.place
      if (was) was.n++
      else places.set(key,{name:p.name,region:p.region,n:1,run:()=>{ openPlace(m.tripId,p.id,m.entry.kind === 'transit' ? undefined : m.id); if (m.point) atlas.place(m.point,11) }})
    }
    const day = readDate(query)
    const spot = (r:GeoResult) => () => {
      if (r.kind === 'country' && r.region) { selectRegion(r.region); return }
      const {screen,selection} = getState().view
      if (screen !== 'atlas' || selection.pinKey || selection.region) open({screen:'atlas',params:{},selection:{}})
      set({spot:{point:r.point,name:r.name,region:r.region}}); atlas.place(r.point,9)
    }
    const geo = (r:GeoResult,i:number,k:string):Row => ({id:k+i,label:r.name,meta:r.kind === 'country' ? t('word.country') : listed(r.admin,r.region && regionText(r.region)),icon:r.kind === 'country' ? <Flag/> : <MapPin/>,run:spot(r)})
    const commands:Row[] = [
      {id:'world',label:t('tool.world'),icon:<Maximize/>,run:atlas.world},
      ...dock.filter(id=>id !== 'atlas').map(id=>({id:'go-'+id,label:t('command.openScreen',{screen:read(screens[id].title)}),icon:screens[id].icon,run:()=>goScreen(id)})),
      {id:'globe',label:globe ? t('command.flat') : t('command.globe'),icon:<Globe/>,run:flipProjection},
      {id:'theme',label:dark ? t('command.light') : t('command.dark'),icon:dark ? <Sun/> : <Moon/>,run:flipTheme},
      {id:'night',label:night ? t('tool.nightHide') : t('tool.nightShow'),icon:<SunMoon/>,run:()=>set({night:!night})},
      {id:'transit',label:transit ? t('tool.transitHide') : t('tool.transitShow'),icon:<Route/>,run:()=>amend({transit:!transit})},
      ...walk ? [{id:'replay',label:t('command.replay'),meta:walk.title,icon:<Play/>,run:()=>open({screen:'replay',params:{tripId:walk.id}})}] : [],
      {id:'demo',label:demo ? t('demo.leaveFull') : t('demo.look'),icon:<Luggage/>,run:demo ? exitDemo : ()=>void enterDemo()}]
    return [
      {label:t('word.date'),items:day ? [{id:'day',label:t('command.goDate',{date:dateText(day)}),icon:<CalendarDays/>,run:()=>showDay(day.value,open)}] : []},
      {label:t('command.mine'),items:[...places].slice(0,6).map(([id,p])=>({id:'p-'+id,label:p.name,meta:listed(p.region && regionText(p.region),t('common.entriesCount',{n:p.n})),icon:<MapPin/>,run:p.run}))},
      {label:t('command.trips'),items:q ? (data?.trips ?? []).filter(p=>has(p.title,...p.tags,...p.tags.map(x=>'#'+x))).slice(0,5).map(p=>({id:'t-'+p.id,label:p.title,meta:p.tags.map(x=>'#'+x).join(' ') || dateText(p.start),icon:<Route/>,run:()=>open({screen:'trip',params:{tripId:p.id}})})) : []},
      {label:t('word.texts'),items:q ? rows.filter(m=>has(m.entry.title,m.entry.text,...m.entry.photos.map(p=>p.caption))).slice(0,6).map(m=>{
        // 찾은 말이 든 문장을 보여 준다
        const line = m.entry.text.split(/(?<=[.!?。…])\s|\n/).find(s=>has(s)) ?? firstSentence(m.entry.text)
        return {id:'e-'+m.id,label:line || m.entry.title || m.place?.name || m.tripTitle,meta:listed(m.place?.name,dateText(m.entry.when.date)),icon:<NotebookPen/>,run:()=>open({screen:'trip',params:{tripId:m.tripId,entryId:m.entry.id},...(m.pinKey && {selection:{pinKey:pinKeyOf(m.tripId,m.place!.id)},momentId:m.id})})}
      }) : []},
      {label:t('word.wishes'),items:q ? (data?.wishes ?? []).filter(w=>has(w.title,w.reason)).slice(0,4).map(w=>({id:'w-'+w.id,label:w.title,meta:w.reason,icon:<Star/>,run:()=>{ open({lens:'plan',screen:'atlas',params:{},selection:{pinKey:wishKeyOf(w.id)},momentId:undefined}); if (w.position) atlas.place(w.position,8) }})) : []},
      {label:t('command.names'),items:q ? (catalog?.searchLocalPlaces(query,6,getLanguage()) ?? []).map((r,i)=>geo(r,i,'g-')) : []},
      {label:askedIn(far?.language) ? t('command.onlineIn',{language:askedIn(far?.language)}) : t('command.online'),items:(asked.data ?? []).map((r,i)=>geo(r,i,'o-'))},
      {label:t('command.label'),items:commands.filter(c=>has(c.label))}
    ]
  },[q,query,data,catalog,asked.data,far,demo,dark,globe,transit,night,walk,locale])
  const outside:Row[] = q && live && asked.phase !== 'done' ? [{id:'far',label:asked.phase === 'busy' ? t('command.searching') : asked.phase === 'fail' ? t('command.searchFailed') : t('command.searchMore',{query:query.trim()}),meta:asked.phase === 'fail' ? messageOf(asked.error!) : 'Open-Meteo',icon:<Search/>,offer:true,run:()=>asked.phase === 'fail' ? asked.retry() : setFar({query:query.trim(),language:getLanguage()})}] : []
  const all:CommandGroup[] = [...groups.slice(0,-1),{label:t('command.more'),items:outside},groups.at(-1)!]
  return <Command query={query} onQuery={setQuery} placeholder={t('command.placeholder')} groups={all} empty={asked.phase === 'done' && asked.empty ? t('command.noOnline') : t('command.nothing')}
    onClose={()=>set({command:false})} onPick={id=>{
      const row = [...groups.flatMap(g=>g.items),...outside].find(c=>c.id === id)!
      if (id === 'far') { row.run(); return }
      set({command:false}); row.run()
    }}/>
}
