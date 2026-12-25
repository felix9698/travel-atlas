import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { accessSync, constants, statSync } from 'node:fs'
import { posix, win32 } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import type { RuntimePaths } from './runtime.ts'
import type { Runtime } from '../shared/api.ts'

export type Browser='edge'|'chrome'|'default'
async function start(exe:string,args:string[]) {
  // A hidden Edge window can still send heartbeats and keep the server alive.
  const child=spawn(exe,args,{detached:true,stdio:'ignore'})
  await once(child,'spawn')
  child.unref()
  await delay(450)
  return child.exitCode===null || child.exitCode===0
}

// Successful dispatch only. The launcher still has to see a new heartbeat.
export async function openEdge(exe:string,profile:string,url:string,run=start) {
  const common=['--user-data-dir='+profile,'--no-first-run','--no-default-browser-check','--window-size=1366,768',
    '--disable-features=msImplicitSignin']
  for (const app of [true,false]) {
    try {
      const args=app?['--app='+url]:['--new-window',url]
      if(await run(exe,[...common,...args])) return true
    } catch { /* A managed computer may disable app mode. */ }
  }
  return false
}

function executable(path:string) {
  try { accessSync(path,constants.X_OK); return statSync(path).isFile() } catch { return false }
}
export function browsers(platform:Runtime['platform'],paths:RuntimePaths,exists=executable,env=process.env) {
  if(platform==='windows'){
    const exe=[env['ProgramFiles(x86)'],env.ProgramFiles,env.LOCALAPPDATA].filter(Boolean)
      .map(base=>win32.resolve(base!,'Microsoft/Edge/Application/msedge.exe')).find(exists)
    return exe?[{browser:'edge' as const,exe,profile:paths.browser}]:[]
  }
  const apps=[]
  for(const [name,browser,profile] of [['Google Chrome','chrome',paths.chrome],['Microsoft Edge','edge',paths.browser]] as const){
    const exe=['/Applications',posix.join(paths.home,'Applications')]
      .map(base=>posix.join(base,name+'.app','Contents/MacOS',name)).find(exists)
    if(exe) apps.push({browser,exe,profile})
  }
  return apps
}

async function openDefault(url:string) {
  return new Promise<boolean>(done=>execFile('/usr/bin/open',[url],{timeout:10000},error=>done(!error)))
}

export async function launchBrowser(platform:Runtime['platform'],paths:RuntimePaths,url:string,
  beat:()=>Promise<boolean>,report:(browser:Browser)=>void,exists=executable,run=start,fallback=openDefault) {
  const apps=browsers(platform,paths,exists)
  for(const {browser,exe,profile} of apps){
    report(browser)
    if(await openEdge(exe,profile,url,run) && await beat()) return 'opened'
  }
  if(platform==='macos'){
    report('default')
    const destination=new URL(url)
    destination.searchParams.set('browser','default')
    if(await fallback(destination.href) && await beat()) return 'opened'
  }
  return apps.length?'failed':'missing'
}
