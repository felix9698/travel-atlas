import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { atomic, dir, directory, info, read, regular } from './io.ts'

const pointer=z.strictObject({version:z.literal(1),profileId:z.hash('sha256')})
const validId=/^[0-9a-f]{64}$/

async function legacyProfiles(root:string) {
  const candidates:string[]=[]
  for(const id of await fs.readdir(root)){
    if(!validId.test(id)) continue
    const path=join(root,id)
    // Skip cache-only directories. A link or an unreadable candidate is NOT
    // absence of a previous profile.
    await dir(path)
    if(await regular(join(path,'settings.json')) ||
      await directory(path,['keys']) && (await regular(join(path,'keys','serpapi.dpapi')) ||
        await regular(join(path,'keys','travelAlarm.dpapi')))) candidates.push(id)
  }
  return candidates
}

// Called only by the actual server, under the per-account lock. No re-encryption,
// no copying or rewriting of the old settings. A launcher probe must not migrate.
export async function pinProfile(root:string,legacyDefault:string|undefined,savedId?:string,choice?:string) {
  await fs.mkdir(root,{recursive:true})
  await dir(root)
  const file=join(root,'profile.json')
  const raw=await read(file)
  let id=raw?pointer.parse(JSON.parse(raw.toString('utf8'))).profileId:savedId
  if(id && (savedId && id!==savedId || choice && id!==choice)) throw Error('PROFILE_CONFLICT')
  if(!id){
    const candidates=await legacyProfiles(root)
    if(choice && !candidates.includes(choice)) throw Error('PROFILE_CHOICE')
    if(candidates.length>1 && !choice) throw Error('PROFILE_AMBIGUOUS')
    id=choice??candidates[0]??legacyDefault??randomBytes(32).toString('hex')
  }
  if(!validId.test(id)) throw Error('PROFILE_ID')
  const path=join(root,id)
  if(await info(path)) await dir(path)
  if(!raw) await atomic(file,JSON.stringify({version:1,profileId:id}),async()=>{
    if(await info(file)) throw Error('PROFILE_CHANGED')
  })
  return id
}
