import { lstatSync, realpathSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { archiveIdentity, fsCode } from './io.ts'
import { Locations } from './location.ts'
import { samePath } from './paths.ts'

// Production may use any folder outside its program and PC storage. Never
// consult that pointer to infer a denylist: development has a disjoint root.
export function devArchive(root:string,path=process.env.TRAVEL_ARCHIVE_DIR,mode='app') {
  const local=process.platform==='win32'?process.env.LOCALAPPDATA!:join(process.env.HOME!,'Library/Application Support')
  const base=resolve(local,'TravelAtlas/dev',mode)
  const fail=():never=>{throw new Error('TRAVEL_ARCHIVE_DIR: use a temporary archive under '+base)}
  if(!path || !isAbsolute(path) || !['app','map','screen','plan'].includes(mode)) return fail()
  const archive=resolve(path)
  const rel=relative(base,archive)
  const actual=relative(resolve(root,'archive'),archive)
  if(!rel || rel.startsWith('..') || isAbsolute(rel) ||
    !(actual.startsWith('..'+sep) || isAbsolute(actual)) || /[:*?"<>|]|[. ](?:\\|$)/.test(rel)) return fail()
  let current=resolve(local)
  for(const part of ['TravelAtlas','dev',mode,...rel.split(sep)]) {
    current=join(current,part)
    try {
      const stat=lstatSync(current)
      if(!stat.isDirectory() || stat.isSymbolicLink() || !samePath(realpathSync.native(current),current)) return fail()
    } catch(e) {
      if(fsCode(e)==='ENOENT') break
      return fail()
    }
  }
  return {archive,archiveId:archiveIdentity(archive),base}
}

// Vite can prepare a replacement before closing the previous listener.
declare global { var travelDevLocations: Locations | undefined }
export async function devLocations(root:string,mode:string) {
  const {archive,base}=devArchive(root,process.env.TRAVEL_ARCHIVE_DIR,mode)
  if(globalThis.travelDevLocations) {
    if(globalThis.travelDevLocations.defaultPath!==archive) throw new Error('Restart the process to change TRAVEL_ARCHIVE_DIR')
    return globalThis.travelDevLocations
  }
  const locations=new Locations(root,base,archive)
  await locations.load()
  await locations.acquire()
  globalThis.travelDevLocations=locations
  return locations
}
