import { useEffect } from 'react'
import { amend, back, getState, useApp } from '../../app/state.ts'
import { Segmented, Sheet } from '../../ui/index.ts'
import { t } from './i18n/index.ts'
import { Goals } from './Goals.tsx'
import { TripDetail, Trips } from './Trips.tsx'
import { Wishes } from './Wishes.tsx'
import './plan.css'

type Tab = 'wishes'|'trips'|'goals'
const tabs = [{id:'wishes',label:'plan.wishes'},{id:'trips',label:'plan.trip'},{id:'goals',label:'plan.goals'}] as const
export function Plan() {
  const params = useApp(s=>s.view.params), data = useApp(s=>s.data)
  const tab:Tab = params.tripId ? 'trips' : tabs.find(x=>x.id === params.tab)?.id ?? 'wishes', trip = data?.trips.find(t=>t.id === params.tripId)
  // 고스트 핀과 예정선은 계획 렌즈에서만 보인다. 뒤로 가면 들어오기 전 렌즈로 돌아간다.
  useEffect(()=>{
    const {view} = getState()
    if (view.lens !== 'plan') amend({lens:'plan',year:undefined,selection:view.selection.pinKey?.startsWith('wish:') ? view.selection : {}})
  },[])
  return <Sheet title={t(trip ? 'plan.trip' : 'plan.title')} onClose={back} onBack={trip ? ()=>amend({params:{tab:'trips'},selection:{}}) : undefined} scrollKey={'plan-'+(trip?.id ?? tab)}>
    <div className="k p">{trip ? <TripDetail key={trip.id} saved={trip}/> : <>
      <Segmented items={tabs.map(x=>({id:x.id as Tab,label:t(x.label)}))} value={tab} label={t('plan.area')} onChange={tab=>amend({params:{tab},selection:{}})}/>
      {data && (tab === 'wishes' ? <Wishes/> : tab === 'trips' ? <Trips/> : <Goals/>)}</>}</div></Sheet>
}
