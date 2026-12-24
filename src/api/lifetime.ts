// Loaded by the production HTML only. The server owns the idle timeout.
declare const __TRAVEL_BUILD_ID__:string
import { windowId } from './window.ts'
import type { Language } from '../../shared/model.ts'
// This warning must still work if the shell and translation chunks cannot load.
const warnings:Record<Language,string>={
  ko:'배포 파일 동기화를 확인한 뒤 다시 실행해 주세요. 작성 중인 내용을 먼저 복사해 두세요.',
  en:'Copy any unsaved text first. Wait for the app files to finish syncing, then restart the app.',
  ja:'編集中の内容を先にコピーしてください。アプリのファイルの同期が完了したことを確認してから、再起動してください。',
  zh:'请先复制正在编辑的内容。确认应用文件已同步后，再重新启动应用。',
  fr:'Copiez d’abord le texte en cours de rédaction. Vérifiez que les fichiers de l’application sont synchronisés, puis relancez-la.',
  es:'Copia primero el texto que estás escribiendo. Comprueba que los archivos de la aplicación se hayan sincronizado y vuelve a abrirla.'
}
let timer:number|undefined
async function signal(action:'heartbeat'|'close') {
  try {
    const r=await fetch('/api/lifecycle',{method:'POST',cache:'no-store',keepalive:action==='close',
      headers:{'Content-Type':'application/json','X-Travel-Client':__TRAVEL_BUILD_ID__},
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
