import fs from 'node:fs/promises'
import { createConnection, createServer } from 'node:net'
import { once } from 'node:events'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { digest, fsCode } from './io.ts'

async function socketPath(name:string) {
  const uid=process.getuid!()
  const leaf='ta-'+uid+'/'+digest(name).slice(0,40)
  // Finder and a terminal may have different TMPDIRs on the same Mac.
  const base=await fs.realpath(process.platform==='darwin'?'/tmp':tmpdir())
  const root=Buffer.byteLength(join(base,leaf))<=103 ? base : await fs.realpath('/tmp')
  const folder=join(root,'ta-'+uid)
  await fs.mkdir(folder,{mode:0o700}).catch(e=>{if(fsCode(e)!=='EEXIST') throw e})
  const stat=await fs.lstat(folder)
  const path=join(root,leaf)
  if(!stat.isDirectory() || stat.isSymbolicLink() || stat.uid!==uid ||
    (stat.mode&0o077)!==0 || Buffer.byteLength(path)>103) throw new Error('LOCK_DIRECTORY')
  return path
}

// Serialize recovery of orphaned filesystem sockets. Never remove an active
// listener, a non-socket or an endpoint that merely timed out.
async function recover(path:string) {
  const guard=path+'.check'
  const claim=await fs.open(guard,'wx',0o600).catch(()=>null)
  if(!claim) return false
  try {
    const stat=await fs.lstat(path)
    if(!stat.isSocket() || stat.uid!==process.getuid!()) return false
    const socket=createConnection(path)
    socket.setTimeout(500,()=>socket.destroy(new Error('LOCK_TIMEOUT')))
    try {await once(socket,'connect');return false}
    catch(e) { if(fsCode(e)!=='ECONNREFUSED') return false }
    finally {socket.destroy()}
    const after=await fs.lstat(path)
    if(!after.isSocket() || after.dev!==stat.dev || after.ino!==stat.ino) return false
    await fs.unlink(path)
    return true
  } catch { return false }
  finally {await claim.close(); await fs.unlink(guard)}
}

export async function reserveLock(id:string,dev:boolean,busy:()=>never) {
  const name=(dev?'dev-':'')+id
  const windows=process.platform==='win32'
  const path=windows?'\\\\.\\pipe\\TravelAtlas-'+name:await socketPath(name)
  for(let attempt=0;;attempt++) {
    const lock=createServer(socket=>socket.end())
    try {
      lock.listen(path)
      await once(lock,'listening')
      lock.unref()
      return ()=>{lock.close()}
    } catch(e) {
      if(fsCode(e)!=='EADDRINUSE') throw e
      if(windows || attempt || !await recover(path)) busy()
    }
  }
}
