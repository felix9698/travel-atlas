import { posix, win32 } from 'node:path'
import type { Runtime } from '../shared/api.ts'
import { release, dataVersion } from '../shared/version.ts'

// Linux is used only to exercise the POSIX server in the isolated test harness.
export function runtimeInfo(buildId:string, distribution:Runtime['distribution'], os=process.platform):Runtime {
  const windows=os==='win32'
  return { platform:windows?'windows':'macos', distribution, keyStorage:windows?'dpapi':'session',
    release, buildId, dataVersion }
}

export function runtimePaths(dist:string, runtime:Runtime, env:NodeJS.ProcessEnv=process.env) {
  const win=runtime.platform==='windows'
  const p=win?win32:posix
  const home=win?env.USERPROFILE:env.HOME
  const local=win?env.LOCALAPPDATA:home
  if(!home || !local || !p.isAbsolute(home) || !p.isAbsolute(local) || !p.isAbsolute(dist))
    throw new Error('RUNTIME_ROOT')
  const packaged=runtime.distribution==='packaged'
  const program=p.resolve(dist,!win && packaged?'../../..':'..')
  if(!win && packaged && (!program.toLowerCase().endsWith('.app') ||
      p.join(program,'Contents','Resources','dist')!==dist)) throw new Error('BUNDLE_LAYOUT')
  const stateRoot=win?p.join(local,'TravelAtlas'):p.join(home,'Library/Application Support/TravelAtlas')
  const defaultPath=packaged?p.join(home,'TravelAtlas','Archive'):p.join(program,'archive')
  const log=win?p.join(stateRoot,'Logs','launcher.log'):p.join(home,'Library/Logs/TravelAtlas/launcher.log')
  return {program,stateRoot,defaultPath,log,home,profile:p.join(stateRoot,'profile.json'),
    browser:p.join(stateRoot,'Edge'),chrome:p.join(stateRoot,'Chrome')}
}
export type RuntimePaths=ReturnType<typeof runtimePaths>
export function serverArgs(file:string,distribution:Runtime['distribution']) {
  return distribution==='packaged'?[file,'--packaged']:[file]
}
