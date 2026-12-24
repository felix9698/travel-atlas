// 초안 한 장(편집 × 여행)의 순번. 보낸 순번과 서버가 확인한 순번을 따로 센다.
// 서버는 더 큰 순번만 받으므로 앞의 요청을 기다리지 않는다. 늦게 닿은 옛 글은 서버가 물리친다.
import type { Draft, ErrorCode, ID, MessageRef, Result, Trip, Version } from '../../../shared/index.ts'
import { archiveHeaders } from '../../api/index.ts'
import { t } from '../../app/i18n/index.ts'
import type { Live } from '../../app/source.ts'

export type Sheet = {trip:Trip,was:Trip|null,base:Version|null}
type Trouble = {code:ErrorCode|'STALE_DRAFT',message:string,detail?:MessageRef,own?:()=>string}
export type Page = {
  key:ID,tripId:ID,sent:number,sure:number
  /** 마지막에 보낸 것, 서버에 닿은 것이 확인된 것 */
  last?:Sheet,kept?:Sheet
  /** 서버에 이 초안이 있거나 있을 수 있다 */
  there:boolean,flying:Set<Promise<unknown>>,trouble?:Trouble
  /** 다른 창이 쓴 초안. sure는 내가 읽은 순번이고 그것만 지운다. */
  theirs?:true
}
export const STALE = 'STALE_DRAFT'
export const newPage = (key:ID,tripId:ID):Page => ({key,tripId,sent:0,sure:0,there:false,flying:new Set()})
export const equal = (a?:Sheet,b?:Sheet) => !!a && !!b && a.trip === b.trip && a.base === b.base
const draftOf = (p:Page,{trip,was,base}:Sheet,sequence:number,full = true):Draft => ({windowId:p.key,tripId:p.tripId,base,sequence,updatedAt:new Date().toISOString(),data:trip,...(base ? full && was && {was} : {was:null})})

declare const __TRAVEL_BUILD_ID__:string
// 브라우저는 닫히는 창의 keepalive 요청을 모두 합쳐 64KiB까지만 받는다
const ROOM = 60_000
/** 창이 닫힐 때: 응답을 기다릴 수 없으므로 창보다 오래 사는 요청으로 보낸다. 크면 기준판을 빼고, 그래도 크면 보통 요청으로 보낸다. */
function part(p:Page,sheet:Sheet,sequence:number,room:{left:number}):Promise<Result<Draft>> {
  const size = (s:string) => new TextEncoder().encode(s).length
  let body = JSON.stringify(draftOf(p,sheet,sequence)), n = size(body)
  if (n > room.left) { const small = JSON.stringify(draftOf(p,sheet,sequence,false)), m = size(small); if (m <= room.left) { body = small; n = m } }
  const keepalive = n <= room.left
  if (keepalive) room.left -= n
  return fetch(`/api/drafts/${p.key}/${p.tripId}`,{method:'PUT',keepalive,headers:{'Content-Type':'application/json','X-Travel-Client':__TRAVEL_BUILD_ID__,...archiveHeaders()},body}).then(r=>r.json()).catch(()=>({ok:false,status:'error',error:{code:'NETWORK',message:'초안을 보내지 못했습니다.',own:()=>t('draft.notSent')}}))
}
export const closing = () => ({left:ROOM})
/** 초안을 쓴다. 같은 것이 이미 닿았으면 보내지 않고, 가는 중이면 기다린다. */
export function write(to:Live,p:Page,sheet:Sheet,room?:{left:number}):Promise<unknown> {
  if (equal(p.kept,sheet)) return Promise.resolve()
  if (!room && equal(p.last,sheet) && p.flying.size) return Promise.all(p.flying)
  const sequence = ++p.sent
  p.last = sheet; p.there = true
  const run = (async()=>{
    let got = await (room ? part(p,sheet,sequence,room) : to.api.drafts.save(draftOf(p,sheet,sequence)))
    if (!got.ok) {
      // 응답만 잃었거나 순번이 어긋났을 수 있다. 오류의 이름을 믿지 않고 서버에 있는 것을 다시 읽어 맞춘다.
      const now = await to.api.drafts.get(p.key,p.tripId)
      if (now.ok) {
        p.sure = Math.max(p.sure,now.data.sequence); p.sent = Math.max(p.sent,now.data.sequence)
        if (now.data.sequence === sequence) got = now
        else if (now.data.sequence > sequence && p.last === sheet) { p.last = undefined; return write(to,p,sheet) }
      }
    }
    if (got.ok) p.sure = Math.max(p.sure,sequence)
    // 그 사이 더 새 글을 보냈으면 그쪽의 답이 상태를 정한다
    if (p.last !== sheet) return
    if (got.ok) { p.kept = sheet; p.trouble = undefined } else p.trouble = got.error
  })()
  p.flying.add(run)
  return run.finally(()=>p.flying.delete(run))
}
/** 초안을 지운다. 가는 중인 쓰기가 끝난 뒤 확인된 순번으로 지우고, 그 사이 새로 썼으면 건드리지 않는다. 지우지 못했으면 까닭을 돌려준다. */
export async function erase(to:Live,p:Page):Promise<Trouble|undefined> {
  p.last = p.kept = p.trouble = undefined
  if (!p.there) return
  const upto = p.sent
  while (p.flying.size) await Promise.allSettled([...p.flying])
  if (p.last || p.sent !== upto) return
  let got:Result<unknown> = await to.api.drafts.remove(p.key,p.tripId,p.sure || upto)
  if (!got.ok) {
    const now = await to.api.drafts.get(p.key,p.tripId)
    // 내가 읽은 뒤 그 창이 더 썼으면 그쪽의 최신 원고다. 더 높은 순번으로 다시 지우지 않는다.
    if (p.theirs && now.ok) return now.data.sequence === p.sure ? got.error : {...got.error,code:STALE}
    if (now.ok) { p.sent = Math.max(p.sent,now.data.sequence); if (p.last) return; got = await to.api.drafts.remove(p.key,p.tripId,now.data.sequence) }
    else if (now.error.code === 'NOT_FOUND') got = {ok:true,status:'ok',data:null}
  }
  if (!got.ok) return got.error
  if (!p.last) p.there = false
}
