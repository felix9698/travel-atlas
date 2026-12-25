import assert from 'node:assert/strict'
import { isAbsolute, join, relative, sep } from 'node:path'
import { runtimeInfo, runtimePaths, type RuntimePaths } from '../../server/runtime.ts'

// Check the four resources before invoking a server, including the packaged
// default that is independent of LOCALAPPDATA. Each caller owns a fresh root.
export function assertIsolated(root:string,paths:RuntimePaths) {
  assert.ok(isAbsolute(root))
  for(const path of [paths.stateRoot,paths.profile,paths.defaultPath,paths.browser,paths.chrome,paths.log]){
    const rel=relative(root,path)
    assert.ok(rel && !isAbsolute(rel) && rel!=='..' && !rel.startsWith('..'+sep),'outside temporary root: '+path)
  }
}
export function isolated(root:string,app=join(root,'app'),packaged=false,local=join(root,'pc')){
  const env:NodeJS.ProcessEnv={...process.env,LOCALAPPDATA:local,USERPROFILE:join(root,'home'),HOME:join(root,'home')}
  const runtime=runtimeInfo('test',packaged?'packaged':'folder')
  const dist=join(app,packaged && process.platform!=='win32'?'Contents/Resources/dist':'dist')
  const paths=runtimePaths(dist,runtime,env)
  assertIsolated(root,paths)
  return {env,runtime,paths,dist}
}
