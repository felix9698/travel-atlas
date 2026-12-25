import { createHash,randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { createReadStream,createWriteStream } from 'node:fs'
import { mkdir, lstat, readFile, rename, unlink } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'

export const version='24.24.0'
const base='https://nodejs.org/dist/v'+version+'/'
const checks='b32739fdcdf461db1b6a446350f9fbc8fe147e65bc38976015c6553181de21cb'
const binaries={
  'win-x64/node.exe':'48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e',
  'node-v24.24.0-darwin-arm64.tar.gz':'a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14',
  'node-v24.24.0-darwin-x64.tar.gz':'584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272'
}
export async function sha(file){
  const hash=createHash('sha256')
  for await(const block of createReadStream(file)) hash.update(block)
  return hash.digest('hex')
}
export async function runtimes(){
  const cache=join(process.env.LOCALAPPDATA,'TravelAtlas/dev/tools','node-v'+version)
  await mkdir(cache,{recursive:true})
  async function get(name,expected) {
    const dest=join(cache,name.replace('/','-'))
    const present=await lstat(dest).catch(e=>{if(e.code!=='ENOENT') throw e})
    if(present) {
      if(!present.isFile()||await sha(dest)!==expected) throw Error('Invalid cached file, check '+dest)
      return dest
    }
    const file=dest+'-'+randomUUID()+'.part'
    try {
      const response=await fetch(base+name,{redirect:'error',signal:AbortSignal.timeout(240000)})
      if(!response.ok) throw Error('Node download '+response.status)
      await pipeline(response.body,createWriteStream(file,{flags:'wx'}))
      if(await sha(file)!==expected) throw Error('Hash mismatch '+name)
      await rename(file,dest)
    } finally {await unlink(file).catch(e=>{if(e.code!=='ENOENT') throw e})}
    return dest
  }
  const sums=await readFile(await get('SHASUMS256.txt',checks),'utf8')
  for(const [name,expected] of Object.entries(binaries)){
    if(!sums.split(/\r?\n/).includes(expected+'  '+name)) throw Error('SHASUMS256 mismatch '+name)
    await get(name,expected)
    console.log('Verified',name,expected)
  }
  return cache
}
