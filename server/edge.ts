import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'

export async function openEdge(exe:string,profile:string,url:string) {
  const common=['--user-data-dir='+profile,'--no-first-run','--no-default-browser-check','--window-size=1366,768']
  for (const app of [true,false]) {
    try {
      const args=app?['--app='+url]:['--new-window',url]
      const child=spawn(exe,[...common,...args],{detached:true,stdio:'ignore'})
      await once(child,'spawn')
      child.unref()
      await delay(450)
      if (child.exitCode===null || child.exitCode===0) return true
    } catch { /* A managed computer may disable app mode. */ }
  }
  return false
}
