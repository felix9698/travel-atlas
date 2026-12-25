import type { ArchiveIssue, Goal, Hash, ID, Kind, Result, Trip, Variant, Version, Wish } from '../../shared/index.ts'
import { api, saveDraftAsTrip } from '../api/index.ts'
import { getPhoto, importPhoto, importPhotos } from '../api/photos.ts'
import { canEncode } from './compat.ts'
import { demoArchive, keepDemo } from './demo.ts'
import { t } from './i18n/index.ts'

export type Mode = 'personal'|'demo'
export type Archive = {
  trips:Trip[], wishes:Wish[], goals:Goal[], issues:ArchiveIssue[]
  /** 저장할 때 보낼 base. 키는 '종류/ID'다. 읽을 때는 state.ts의 versionOf(kind,id)를 쓴다. 데모에는 없다.
   *  종류 없는 ID 키는 옮겨 가는 동안만 남긴 것이고, 다른 종류와 겹치는 ID에는 넣지 않는다. */
  versions:ReadonlyMap<string,Version>
}
/** 서버에 쓰거나 밖으로 묻는 모든 호출은 여기로만 나간다. 데모에서는 null이라 호출 자체를 쓸 수 없다. */
export type Live = {api:typeof api,importPhotos:typeof importPhotos,importPhoto:typeof importPhoto,saveDraftAsTrip:typeof saveDraftAsTrip}
export type Source = {
  live:Live|null
  load():Promise<Result<Archive>>
  /** 표시할 주소와 해제 함수 */
  photo(hash:Hash,variant:Variant|'original',visible?:boolean):Promise<Result<{url:string,release():void}>>
  /** 지도 핀의 물방울 썸네일. 같은 출처 주소만 가능하다. */
  thumb(hash:Hash):string|undefined
}
// 모든 저장·조회가 지나는 문. 화면마다 따로 살피지 않는다.
// 1) 문이 닫히면(데모) 보관해 둔 live로 불러도 요청을 만들지 않는다.
// 2) 판이 어긋났거나 다른 창이 자료 폴더를 바꿨다는 답은 셸의 안내 하나로 모은다. 헬퍼가 묶어 돌려준 답 속까지 본다.
// 3) 진행 중인 쓰기를 세어 데모로 들어가기 전에 끝낸다.
export const gate = {open:true}
const writing = new Set<Promise<unknown>>()
/** 진행 중이거나 줄을 선 쓰기가 끝날 때까지. 응답이 오지 않으면 ms 뒤에 포기한다. */
export async function settled(ms = 8000) {
  const end = Date.now()+ms, tick = () => new Promise(r=>setTimeout(r,20))
  await tick()
  while (writing.size && Date.now() < end) { await Promise.race([Promise.allSettled([...writing]),new Promise(r=>setTimeout(r,end-Date.now()))]); await tick() }
}
const aborted = {ok:false as const,status:'error' as const,error:{code:'ABORTED' as const,message:'둘러보기에서는 저장하거나 밖으로 묻지 않습니다.',own:()=>t('source.demoShut')}}
const says = (code:string,v:unknown):boolean => Array.isArray(v) ? v.some(x=>says(code,x)) : !!v && typeof v === 'object' && ('ok' in v ? !v.ok && (v as {error?:{code?:string}}).error?.code === code : 'saved' in v && Object.values(v).some(x=>says(code,x)))
const shut:Record<string,unknown> = {importPhotos:[],saveDraftAsTrip:{saved:aborted}}
type Tree = {[k:string]:Tree|((...a:never[])=>unknown)}
const watched = <T,>(tree:T):T => Object.fromEntries(Object.entries(tree as Tree).map(([k,v])=>[k,typeof v !== 'function' ? watched(v) : async(...a:never[])=>{
  if (!gate.open) return shut[k] ?? aborted
  const run = Promise.resolve(v(...a))
  if (/^(save|remove|restore|resolve|upload|put|init|import)/.test(k)) { writing.add(run); void run.catch(()=>{}).then(()=>writing.delete(run)) }
  const result = await run
  if (says('BUILD_MISMATCH',result)) dispatchEvent(new CustomEvent('travel:build-mismatch',{cancelable:true}))
  if (says('LOCATION_CHANGED',result)) dispatchEvent(new Event('travel:location-changed'))
  return result
}])) as T
// 사진 표시본을 다시 만드는 일은 api/photos.ts 안에서 api.media를 직접 부른다. 그 길도 같은 문을 지나게 한다.
api.media = watched(api.media)
type Row = {data:{id:ID},rev:number,hash:string}
export function versionTable(rows:Record<Kind,readonly Row[]>) {
  const map = new Map<string,Version>(), seen = new Map<ID,number>()
  for (const list of Object.values(rows)) for (const {data} of list) seen.set(data.id,(seen.get(data.id) ?? 0)+1)
  for (const [kind,list] of Object.entries(rows)) for (const {data,rev,hash} of list) { map.set(kind+'/'+data.id,{rev,hash}); if (seen.get(data.id) === 1) map.set(data.id,{rev,hash}) }
  return map
}
const personal:Source = {
  live:watched({api,importPhotos,importPhoto,saveDraftAsTrip}),
  async load() {
    const result = await api.index()
    if (!result.ok) return result
    const {trips,wishes,goals,issues} = result.data
    return {ok:true,status:result.status,data:{
      trips:trips.map(r=>r.data),wishes:wishes.map(r=>r.data),goals:goals.map(r=>r.data),issues,
      versions:versionTable({trips,wishes,goals})
    }}
  },
  async photo(hash,variant,visible) {
    let result = await getPhoto(hash,variant,visible)
    if (!result.ok && variant !== 'original' && !canEncode()) result = await getPhoto(hash,'original',visible)
    if (!result.ok) return result
    const url = URL.createObjectURL(result.data)
    return {ok:true,status:'ok',data:{url,release:()=>URL.revokeObjectURL(url)}}
  },
  thumb:hash=>'/api/media/'+hash+'/thumb'
}
// 데모 자료는 처음 열 때만 내려받는다. 서버와 통신하지 않는다.
let pictures:Record<Hash,string> = {}
const demo:Source = {
  live:null,
  async load() {
    try {
      // plan.ts가 index.ts를 쓰므로 index.ts 안에서 부르면 서로 물린다. 여기서 합친다.
      const [set,{withPlanDemo}] = await Promise.all([import('../../assets/demo/index.ts'),import('../../assets/demo/plan.ts')])
      pictures = set.pictures
      if (!demoArchive()) keepDemo(withPlanDemo({trips:set.trips,wishes:set.wishes,goals:set.goals,issues:[],versions:new Map()}))
      return {ok:true,status:'ok',data:demoArchive()!}
    } catch { return {ok:false,status:'error',error:{code:'NETWORK',message:'예시 자료를 불러오지 못했습니다.',own:()=>t('source.demoFailed')}} as const }
  },
  async photo(hash) {
    const url = pictures[hash]
    return url ? {ok:true,status:'ok',data:{url,release(){}}} : {ok:false,status:'error',error:{code:'NOT_FOUND',message:'예시 그림이 없습니다.',own:()=>t('source.demoPhoto')}} as const
  },
  thumb:hash=>pictures[hash]
}
export const sources:Record<Mode,Source> = {personal,demo}
