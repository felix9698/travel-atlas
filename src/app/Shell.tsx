import { useEffect, useState } from 'react'
import { Check, ClipboardCopy, FolderSync, Globe, HeartPlus, ImagePlus, MapPinPlus, Maximize, Moon, RefreshCw, Settings as Gear, Sun, SunMoon, TriangleAlert, Waypoints, X } from 'lucide-react'
import type { Camera } from '../map/index.ts'
import { Dock, Glass, Island, Pill, SearchBar, Segmented, Sheet, Toggle, specular } from '../ui/index.ts'
import { motion } from '../ui/motion.ts'
import { messageOf, read, useLocale } from '../i18n/index.ts'
import { Home } from '../features/home/Home.tsx'
import { saveDoc, say, warn } from '../features/plan/data.ts'
import { Viewer } from '../features/viewer/Viewer.tsx'
import { atlas } from './atlas.ts'
import { Boundary, Broken } from './Boundary.tsx'
import { browserLimits, chromium } from './compat.ts'
import { Commands, flipProjection, flipTheme } from './Commands.tsx'
import { listed, regionText, t } from './i18n/index.ts'
import { MapStage } from './MapStage.tsx'
import { setStage, useStage } from './stage.ts'
import { losses, renew, type Loss } from './renew.ts'
import { ScreenHost, dock, screens } from './screens.tsx'
import { amend, back, check, exitDemo, getState, goScreen, load, open, projectionOf, set, themeOf, useApp, useLive, useNotice } from './state.ts'

const dockItems = () => dock.map(id=>({id,label:read(screens[id].title),icon:screens[id].icon,accent:id === 'add'}))

function Tools() {
  const transit = useApp(s=>!!s.view.transit), some = useApp(s=>s.view.lens === 'record' && !!s.data?.trips.some(x=>x.entries.some(e=>e.kind === 'transit')))
  const flatOnly = useApp(s=>s.detail?.state === 'noWebGL')
  const night = useApp(s=>s.night), still = useApp(s=>s.settings?.data.reduceMotion ?? motion.reduced)
  const theme = useApp(themeOf), globe = useApp(projectionOf) === 'globe', settings = useApp(s=>s.view.screen === 'settings')
  return <Glass as="nav" className="tools" refract={{bezel:27}} aria-label={t('tool.label')}>
    <button type="button" className="icon" onClick={atlas.world} aria-label={t('tool.world')} title={t('tool.world')}><Maximize/></button>
    <button type="button" className="icon" onClick={flipProjection} disabled={flatOnly} aria-pressed={globe} aria-label={t('tool.globe')} title={flatOnly ? t('tool.noGlobe') : globe ? t('tool.toFlat') : t('tool.toGlobe')}><Globe/></button>
    <button type="button" className="icon t-night" onClick={()=>set({night:!night})} disabled={flatOnly || still} aria-pressed={night && !still} aria-label={t('tool.night')} title={still ? t('tool.nightStill') : night ? t('tool.nightHide') : t('tool.nightShow')}><SunMoon/></button>
    {some && <button type="button" className="icon" onClick={()=>amend({transit:!transit})} aria-pressed={transit} aria-label={t('tool.transit')} title={transit ? t('tool.transitHide') : t('tool.transitShow')}><Waypoints/></button>}
    <Toggle checked={theme === 'light'} onChange={flipTheme} label={t('tool.light')} on={<Sun/>} off={<Moon/>}/>
    <button type="button" className="icon" onClick={()=>goScreen('settings')} aria-pressed={settings} aria-label={t('screen.settings')} title={t('screen.settings')}><Gear/></button>
  </Glass>
}

const lenses = ():{id:'record'|'plan',label:string}[] => [{id:'record',label:t('top.record')},{id:'plan',label:t('top.plan')}]
function TopBar() {
  const lens = useApp(s=>s.view.lens), mac = useApp(s=>s.runtime?.platform === 'macos')
  return <div className="top">
    <SearchBar label={t('top.search')} hint={mac ? '⌘K' : 'Ctrl K'} onOpen={()=>set({command:true})}/>
    <Segmented items={lenses()} value={lens} label={t('top.lens')} onChange={id=>amend({lens:id,selection:{},momentId:undefined,year:undefined})}/>
  </div>
}

/** 창을 새로 읽으면 잃는 것. 안내가 떠 있는 동안만 다시 센다. */
function useLosses(on:boolean) {
  const [now,setNow] = useState(losses), again = () => setNow(was=>{ const next = losses(); return JSON.stringify(was) === JSON.stringify(next) ? was : next })
  useEffect(()=>{ if (!on) return; again(); const timer = setInterval(again,300); return () => clearInterval(timer) },[on])
  return [now,again] as const
}
const lostText = (now:readonly Loss[]) => t('notice.risk',{what:listed(...now.map(x=>x.kind === 'photos' ? t('notice.lostPhotos',{n:x.n ?? 1}) : t(({text:'notice.lostText',form:'notice.lostForm',save:'notice.lostSave'} as const)[x.kind])).filter((x,i,all)=>all.indexOf(x) === i))})

function Notices() {
  // 경고는 남지 못한 글이 먼저지만, 복사에는 아직 확인되지 않은 글까지 넣는다(unsure가 unsafe를 품는다). 복사한 글과 달라지면 다시 복사하게 한다.
  const kind = useNotice(), notice = useApp(s=>s.notice), error = useApp(s=>s.error), unsafe = useApp(s=>s.unsafe), unsure = useApp(s=>s.unsure), issues = useApp(s=>s.data?.issues), [copied,setCopied] = useState<string>(), folder = useApp(s=>s.moved)
  const shut = kind === 'outdated' || kind === 'moved', [now,again] = useLosses(shut), text = [...new Set([unsure || unsafe,...now.map(x=>x.text)])].filter(Boolean).join('\n\n')
  if (!kind) return null
  const copy = text && <Pill tone="fill" icon={<ClipboardCopy/>} onClick={()=>void navigator.clipboard.writeText(text).then(()=>setCopied(text))}>{copied === text ? t('notice.copied') : t('notice.copy')}</Pill>
  const what = now.map(x=>x.kind).join()
  if (kind === 'moved') return <Island id={kind+folder+what} tone="warn" icon={folder ? <FolderSync/> : <TriangleAlert/>} title={t(folder ? 'notice.moved' : 'notice.risky')}
    meta={now.length ? [lostText(now),text && t('notice.riskCopy')].filter(Boolean).join(' ') : folder ? t('notice.movedSafe') : undefined}>
    {/* 보여 준 것과 지금 잃을 것이 다르면 열리지 않고 안내가 바뀐다 */}
    {copy}<Pill tone={text ? 'plain' : 'fill'} onClick={()=>{ if (!renew({home:folder,folder,seen:now})) again() }}>{t(now.length ? 'notice.discard' : 'notice.reopen')}</Pill>
    {!folder && <Pill tone="plain" onClick={()=>set({risky:false})}>{t('common.cancel')}</Pill>}</Island>
  if (kind === 'outdated') { const more = now.filter(x=>x.kind !== 'text'); return <Island id={kind+!!unsafe+(unsure !== undefined)+what} tone="warn" icon={<RefreshCw/>} title={t('notice.outdated')}
    meta={[t(`notice.outdated${unsafe ? 'Unsafe' : unsure !== undefined ? 'Unsure' : 'Safe'}`),more.length > 0 && lostText(more)].filter(Boolean).join(' ')}>
    {copy}<Pill tone="plain" onClick={()=>void check()}>{t('common.checkAgain')}</Pill></Island> }
  if (kind === 'notice') return <Island id={notice!.id} tone={notice!.tone} icon={notice!.tone === 'warn' ? <TriangleAlert/> : <Check/>} title={read(notice!.title)} meta={notice!.meta && read(notice!.meta)}>
    {notice!.action && <Pill tone="fill" onClick={notice!.action.run}>{read(notice!.action.label)}</Pill>}<Pill tone="plain" onClick={()=>set({notice:null})}>{t('common.close')}</Pill></Island>
  if (kind === 'stale') return <Island id={kind} tone="warn" icon={<TriangleAlert/>} title={t('notice.stale')} meta={messageOf(error!)}>
    <Pill tone="fill" onClick={()=>void load(true)}>{t('common.checkAgain')}</Pill></Island>
  if (kind === 'picking') return <Island id={kind} icon={<MapPinPlus/>} title={t('notice.picking')} meta={t('notice.pickingMeta')}>
    <Pill tone="plain" onClick={()=>set({picking:false})}>{t('common.cancel')}</Pill></Island>
  if (kind === 'issues') return <Island id={kind} tone="warn" icon={<TriangleAlert/>} title={t('notice.issues',{n:issues!.length})} meta={messageOf(issues![0])}>
    <Pill tone="fill" onClick={()=>open({screen:'settings',params:{tab:'archive'}})}>{t('notice.look')}</Pill><Pill tone="plain" onClick={()=>set({hushed:true})}>{t('notice.later')}</Pill></Island>
  return <Island id={kind} title={t('notice.loading')}/>
}

/** 찾아간 자리. 아직 기록이 아니며, 여기서 바로 적거나 후보로 담는다. */
function SpotBar() {
  const spot = useApp(s=>s.view.screen === 'atlas' ? s.spot : null), notice = useNotice(), live = useLive()
  if (!spot?.name || notice) return null
  const {name,region,point} = spot
  return <Island id={'spot'+name} icon={<MapPinPlus/>} title={name} meta={region && regionText(region)}>
    <Pill tone="fill" onClick={()=>open({screen:'add',params:{point,name,region}})}>{t('spot.add')}</Pill>
    {live && <Pill tone="plain" icon={<HeartPlus/>} onClick={async()=>{
      const got = await saveDoc(live,'wishes',{id:crypto.randomUUID(),title:name,...(region && {region}),position:{...point,precision:'city',source:'search'},months:[],reason:'',priority:'normal',airports:[]},null)
      if (got.ok) { set({spot:null}); say('wish',()=>t('wish.saved'),name) } else warn('wish',()=>t('wish.failed'),()=>messageOf(got.error))
    }}>{t('word.wishes')}</Pill>}
    <button type="button" className="icon" aria-label={t('common.close')} onClick={()=>set({spot:null})}><X/></button></Island>
}
/** 창 어디에나 사진을 놓을 수 있다 */
function DropZone() {
  const [over,setOver] = useState(false), live = useLive()
  useEffect(()=>{
    let depth = 0
    const files = (e:DragEvent) => !!e.dataTransfer?.types.includes('Files')
    const enter = (e:DragEvent) => { if (files(e)) { e.preventDefault(); depth++; setOver(true) } }
    const hover = (e:DragEvent) => { if (files(e)) { e.preventDefault(); e.dataTransfer!.dropEffect = live ? 'copy' : 'none' } }
    const out = (e:DragEvent) => { if (files(e) && --depth <= 0) { depth = 0; setOver(false) } }
    const drop = (e:DragEvent) => {
      if (!files(e)) return
      e.preventDefault(); depth = 0; setOver(false)
      const list = [...e.dataTransfer!.files]
      if (!live || !list.length) return
      set({files:list})
      if (getState().view.screen !== 'add') goScreen('add')
    }
    addEventListener('dragenter',enter); addEventListener('dragover',hover); addEventListener('dragleave',out); addEventListener('drop',drop)
    return () => { removeEventListener('dragenter',enter); removeEventListener('dragover',hover); removeEventListener('dragleave',out); removeEventListener('drop',drop) }
  },[live])
  return over ? <div className="drop"><Glass className="text"><ImagePlus/><strong>{live ? t('drop.here') : t('drop.demo')}</strong>{live && <span>{t('drop.meta')}</span>}</Glass></div> : null
}

/** Chromium이 아니면 무엇이 다른지 한 번만 알린다. 같은 말이 설정의 출처 탭에 늘 있다. */
const BROWSER = 'travel.browser-told'
function tellBrowser() {
  if (chromium || getState().notice) return
  try { if (localStorage.getItem(BROWSER)) return; localStorage.setItem(BROWSER,'1') } catch { /* 저장을 막은 창에서는 열 때마다 알린다 */ }
  set({notice:{id:'browser',title:()=>t('notice.browser'),meta:browserLimits}})
}

const loose = (retry:()=>void) => <Glass className="broken-box text"><Broken title={t('broken.part')} retry={retry}/></Glass>
export function Shell({camera}:{camera:Camera|null}) {
  const view = useApp(s=>s.view), {screen} = view, demo = useApp(s=>s.view.mode === 'demo'), command = useApp(s=>s.command), viewer = useApp(s=>!!s.view.viewer), chrome = useStage()?.chrome
  // 언어가 바뀌면 여기서부터 전부 다시 그린다. key를 쓰지 않으므로 쓰던 글·초점·카메라는 그대로다. 아래에 memo()를 두지 않는다
  useLocale()
  useEffect(()=>specular(()=>atlas.moving),[])
  useEffect(tellBrowser,[])
  useEffect(()=>{
    const key = (e:KeyboardEvent) => {
      // 전체 화면 사진은 제 키를 스스로 다룬다
      if (e.isComposing || e.keyCode === 229 || getState().view.viewer) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); set({command:!getState().command}) }
      else if (e.key === 'Escape' && !e.defaultPrevented) {
        const {picking,view,spot} = getState()
        if (picking) set({picking:false})
        else if (spot && view.screen === 'atlas') set({spot:null})
        else if (view.screen !== 'atlas' || view.selection.pinKey || view.selection.region) back()
      }
    }
    addEventListener('keydown',key)
    return () => removeEventListener('keydown',key)
  },[])
  return <div className="app" data-screen={screen} data-chrome={chrome}>
    <Boundary onFail={()=>{ setStage(null); set({detail:{state:'dead'}}) }} fallback={retry=><div className="map map-dead"><Broken title={t('broken.map')} retry={()=>{ set({detail:null}); retry() }}/></div>}><MapStage camera={camera}/></Boundary>
    <div className="veil"/>
    {/* 홈의 집계가 이 묶음의 왼쪽 끝을 재므로 먼저 놓는다(home.css) */}
    <TopBar/>
    <Boundary at={view} fallback={loose}><Home/></Boundary>
    {demo && <div className="demo-bar" role="status"><span>{t('demo.bar')}</span><button type="button" onClick={exitDemo}>{t('demo.leave')}</button></div>}
    <Tools/>
    <Boundary at={view} fallback={retry=><Sheet title={read(screens[screen].title)} onClose={back} scrollKey="broken"><Broken title={t('broken.screen')} retry={retry}/></Sheet>}><ScreenHost id={screen}/></Boundary>
    <Dock items={dockItems()} value={screen} onPick={goScreen} label={t('dock.label')}/>
    <div className="island-host"><Notices/><SpotBar/></div>
    <DropZone/>
    <Boundary at={command || view} fallback={loose}>{command && <Commands/>}{viewer && <Viewer/>}</Boundary>
  </div>
}
