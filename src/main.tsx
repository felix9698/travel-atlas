import './app/compat.ts'
import { createRoot } from 'react-dom/client'
import './styles/index.css'
import { Shell } from './app/Shell.tsx'
import { getState, start } from './app/state.ts'
import { atlas } from './app/atlas.ts'
import { ready } from './app/preferences.ts'

// StrictMode는 지도를 두 번 만들어서 쓰지 않는다. 지도는 앱이 사는 동안 한 번만 올린다.
const camera = start()
// 개발 중 상태와 카메라를 읽는 창구. 배포본에는 들어가지 않는다.
if (import.meta.env.DEV) Object.assign(window,{__app:{getState,atlas}})
void ready().catch(()=>{}).then(()=>createRoot(document.getElementById('root')!).render(<Shell camera={camera}/>))
