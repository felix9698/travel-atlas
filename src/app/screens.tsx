// 화면 등록의 한 곳. 다음 단계의 화면은 여기 한 줄(component)만 바꿔 연결한다.
import type { ComponentType, ReactNode } from 'react'
import { CalendarDays, Compass, Map as MapIcon, Plus, Route } from 'lucide-react'
import { Sheet } from '../ui/index.ts'
import { Record } from '../features/record/Record.tsx'
import { Dates } from '../features/dates/Dates.tsx'
import { PlaceScreen } from '../features/trip/Place.tsx'
import { TripScreen } from '../features/trip/Trip.tsx'
import { CountryScreen } from '../features/country/Country.tsx'
import { read, type Wording } from '../i18n/index.ts'
import { t } from './i18n/index.ts'
import { back } from './state.ts'
import { Explore } from '../features/explore/Explore.tsx'
import { Plan } from '../features/plan/Plan.tsx'
import { Settings } from '../features/settings/Settings.tsx'
import { Passport } from '../features/passport/Passport.tsx'
import { Replay } from '../features/replay/Replay.tsx'
import { CompareYears } from '../features/compare/Compare.tsx'

/** 도크 다섯 칸 + 도크 밖에서 여는 화면 */
export type ScreenId = 'atlas'|'dates'|'add'|'plan'|'explore'|'settings'|'passport'|'place'|'trip'|'country'|'replay'|'compare'
export type Screen = {
  title:Wording, icon?:ReactNode
  /** 지도 위에 놓일 내용. 없으면 제목만 있는 빈 패널이 열린다. atlas는 홈이 항상 떠 있어 비운다. */
  component?:ComponentType
}
export const screens:{[id in ScreenId]:Screen} = {
  atlas:{title:()=>t('screen.atlas'),icon:<MapIcon/>},
  dates:{title:()=>t('screen.dates'),icon:<CalendarDays/>,component:Dates},
  add:{title:()=>t('screen.add'),icon:<Plus/>,component:Record},
  plan:{title:()=>t('screen.plan'),icon:<Route/>,component:Plan},
  explore:{title:()=>t('screen.explore'),icon:<Compass/>,component:Explore},
  settings:{title:()=>t('screen.settings'),component:Settings},
  passport:{title:()=>t('screen.passport'),component:Passport},
  replay:{title:()=>t('screen.replay'),component:Replay},
  compare:{title:()=>t('screen.compare'),component:CompareYears},
  place:{title:()=>t('screen.place'),component:PlaceScreen},
  trip:{title:()=>t('screen.trip'),component:TripScreen},
  country:{title:()=>t('screen.country'),component:CountryScreen}
}
export const dock:ScreenId[] = ['atlas','dates','add','plan','explore']

export function ScreenHost({id}:{id:ScreenId}) {
  if (id === 'atlas') return null
  const {component:Body,title} = screens[id]
  return Body ? <Body key={id}/> : <Sheet key={id} title={read(title)} onClose={back} scrollKey={id}/>
}
