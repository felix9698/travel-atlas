// Loaded by the production HTML only. The server owns the idle timeout.
declare const __TRAVEL_BUILD_ID__:string
import { windowId } from './window.ts'
import type { Language } from '../../shared/model.ts'
// This warning must still work if the shell and translation chunks cannot load.
const warnings:Record<Language,string>={
  ko:'작성 중인 글을 먼저 복사하고 프로그램 파일이 모두 있는지 확인한 뒤 다시 실행하세요.',
  en:'Copy any unsaved text first. Check that all app files are present, then restart the app.',
  ja:'編集中の文章を先にコピーし、アプリのファイルがそろっていることを確認してから再起動してください。',
  zh:'请先复制尚未保存的文字，确认应用文件完整后再重新启动应用。',
  fr:'Copiez d’abord le texte non enregistré. Vérifiez que tous les fichiers de l’application sont présents, puis relancez-la.',
  es:'Copia el texto sin guardar. Comprueba que estén todos los archivos de la aplicación y vuelve a abrirla.'
}
const params=new URLSearchParams(location.search)
const launch=params.get('launch')
if(params.get('browser')==='default'){
  const fallback:Record<Language,string>={
    ko:'기본 브라우저에서 열었습니다. 지도·사진·유리 효과가 제한되면 Chrome 또는 Edge에서 열어 주세요.',
    en:'Opened in your default browser. If maps, photos or glass effects are limited, use Chrome or Edge.',
    ja:'既定のブラウザーで開きました。地図、写真、ガラス効果が使えない場合はChromeかEdgeで開いてください。',
    zh:'已在默认浏览器中打开。如果地图、照片或玻璃效果受限，请使用 Chrome 或 Edge。',
    fr:'Ouverture dans le navigateur par défaut. Si la carte, les photos ou les effets de verre sont limités, utilisez Chrome ou Edge.',
    es:'Se ha abierto en el navegador predeterminado. Si hay limitaciones en el mapa, las fotos o el efecto de cristal, usa Chrome o Edge.'
  }
  const notice=document.createElement('button')
  notice.style.cssText='position:fixed;inset:auto 1rem 1rem;z-index:2147483646;padding:12px;background:#202632;color:white;border-radius:12px'
  const update=()=>{notice.textContent=(fallback[document.documentElement.lang.split('-')[0] as Language]??fallback.ko)+'  ×'}
  const observer=new MutationObserver(update)
  observer.observe(document.documentElement,{attributes:true,attributeFilter:['lang']})
  notice.onclick=()=>{observer.disconnect();notice.remove()}
  update()
  document.body.append(notice)
}
let timer:number|undefined
async function signal(action:'heartbeat'|'close') {
  try {
    const r=await fetch('/api/lifecycle',{method:'POST',cache:'no-store',keepalive:action==='close',
      headers:{'Content-Type':'application/json','X-Travel-Client':__TRAVEL_BUILD_ID__,...(launch?{'X-Travel-Launch':launch}:{})},
      body:JSON.stringify({windowId,action})})
    const mismatch=r.status===409 || (r.ok && (await r.json()).data?.buildMismatch)
    if (!mismatch) return
    if (!window.dispatchEvent(new CustomEvent('travel:build-mismatch',{cancelable:true}))) return
    const language=document.documentElement.lang.split('-')[0].toLowerCase()
    const text=Object.hasOwn(warnings,language)?warnings[language as Language]:warnings.ko
    const current=document.getElementById('travel-build-warning')
    if (!current) {
      const warning=document.createElement('div')
      warning.id='travel-build-warning'
      warning.setAttribute('role','alert')
      warning.textContent=text
      warning.style.cssText='position:fixed;inset:0 0 auto;z-index:2147483647;background:#682127;color:white;padding:12px;text-align:center'
      document.body.append(warning)
    } else if (current.textContent!==text) current.textContent=text
  } catch { /* Retry on the next heartbeat without discarding edits. */ }
}
function start() {
  if (timer!==undefined) return
  void signal('heartbeat')
  timer=window.setInterval(()=>void signal('heartbeat'),15000)
}
window.addEventListener('pagehide',()=>{
  clearInterval(timer)
  timer=undefined
  void signal('close')
})
window.addEventListener('pageshow',start)
document.addEventListener('visibilitychange',()=>{ if (!document.hidden) void signal('heartbeat') })
start()
