// Destructive fault injection lives in a test child with an isolated archive.
import fs from 'node:fs/promises'
import { ServerResponse } from 'node:http'
import { join,resolve } from 'node:path'
import { launch,png } from './http.ts'

const [root,stage,id]=process.argv.slice(2)
if (!resolve(root).startsWith(join(process.env.LOCALAPPDATA!,'TravelAtlas/dev/app/m1-core-'))) throw Error('test path')
const api=await launch(root)
if (stage==='mid-history') {
  const open=fs.open
  fs.open=async (path,flags,mode)=>{
    const handle=await open(path,flags,mode)
    if (String(path).includes('.history')) {
      handle.writeFile=async ()=>{
        await handle.write('{"schemaVersion":')
        await handle.sync()
        process.exit(73)
      }
    }
    return handle
  }
}
const rename=fs.rename
fs.rename=async (from,to)=>{
  if (stage==='before-json' && String(to).endsWith(id+'.json')) process.exit(73)
  await rename(from,to)
  if (stage==='original' && String(to).endsWith('.png')) process.exit(73)
}
if (stage==='original') {
  await api.call('media','POST',png,201,'image/png')
} else {
  const current=await api.call('trips/'+id)
  if (stage==='response') {
    ServerResponse.prototype.end = function(){process.exit(73)}
  }
  await api.call('trips/'+id,'PUT',{base:{rev:current.rev,hash:current.hash},data:{...current.data,title:'저장됨'}})
}
throw Error('crash point not reached')
