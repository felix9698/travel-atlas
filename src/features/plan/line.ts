// 여행 하나의 저장 줄. 화면은 바로 바뀌고 저장은 차례로 한다. 상태와 서버는 밖에서 받아 순수하게 시험한다(tests/ui/line.test.ts).
// 줄에는 본문이 아니라 '무엇으로 바꿀지'를 세우므로 앞 저장이 실패해도 뒤 변경이 사라지지 않고, 옛 본문에 새 버전이 붙지 않는다.
import type { MessageRef, Stored, Trip, Version } from '../../../shared/index.ts'
import { sameData } from './logic.ts'

export type Fault = {code:string,message:string,detail?:MessageRef}
type Reply = {ok:true,data:Stored<Trip>}|{ok:false,error:Fault}
/** change는 목표 상태를 만든다. 이미 그 상태면 같은 내용을 돌려준다. 여러 번 불릴 수 있다. */
export type Step<E> = {change:(t:Trip)=>Trip,edit:E}
export type Base = {data:Trip,version:Version|null}
export type Hooks<E> = {
  now():Base|undefined, show(data:Trip,version:Version|null):void
  save(v:{base:Version|null,data:Trip}):Promise<Reply>, get():Promise<Reply>
  /** 이 창의 쓰기가 from을 to로 바꾸었다 */
  moved(from:Version|null,to:Version):void
  /** 저장하지 못한 변경들. clash면 밖에서 먼저 바뀌어 최신판을 화면에 올려 둔 상태다. */
  failed(steps:Step<E>[],error:Fault,clash:boolean):void
}
export const sameVersion = (a:Version|null|undefined,b:Version|null|undefined) => a?.rev === b?.rev && a?.hash === b?.hash

export function makeLine<E>(h:Hooks<E>) {
  type Row = Step<E>&{done:(ok:boolean)=>void,wrote?:(v:Version|null)=>void}
  let solid:Base|undefined, rows:Row[] = [], bad:Row[] = [], running:Promise<void>|undefined
  const view = () => rows.reduce((t,s)=>s.change(t),solid!.data), draw = () => h.show(view(),solid!.version)
  async function run() {
    let error:Fault = {code:'INTERNAL',message:''}, clash = false
    while (rows.length) {
      const s = rows[0], next = s.change(solid!.data)
      if (sameData(next,solid!.data)) {
        rows.shift()
        // 앞의 실패한 변경에 기대던 것이면 함께 남기고, 아니면 이미 이뤄진 상태다
        if (bad.length) bad.push(s); else s.done(true)
        continue
      }
      const r = await h.save({base:solid!.version,data:next})
      let stored = r.ok ? r.data : undefined
      if (!r.ok) {
        error = r.error
        const now = await h.get()
        if (now.ok && sameData(now.data.data,next)) stored = now.data
        else if (now.ok && !sameVersion(now.data,solid!.version)) {
          solid = {data:now.data.data,version:{rev:now.data.rev,hash:now.data.hash}}
          // 이미 그렇게 되어 있거나 고칠 대상이 없어졌다. 내가 쓴 것이 아니므로 되돌릴 것도 없다.
          if (sameData(s.change(solid.data),solid.data)) { rows.shift(); s.wrote?.(null); s.done(true) }
          // 사용자가 아직 못 본 판이다. 남은 변경은 얹지 않고 모두 물어본다.
          clash = rows.length > 0
          bad.push(...rows); rows = []
          break
        } else { bad.push(rows.shift()!); draw(); continue }
      }
      const version = {rev:stored!.rev,hash:stored!.hash}
      h.moved(solid!.version,version)
      solid = {data:stored!.data,version}
      rows.shift(); draw(); s.wrote?.(r.ok || r.error.code !== 'REV_CONFLICT' ? version : null); s.done(true)
    }
    draw()
    const lost = bad
    bad = []; running = undefined
    if (lost.length) { h.failed(lost.map(({change,edit})=>({change,edit})),error,clash); lost.forEach(s=>s.done(false)) }
  }
  return {
    /** 저장 중이거나, 실패한 저장이 정말 안 됐는지 확인하는 중인 변경의 전후. 결과를 아직 모른다. 없으면 undefined */
    pending:() => running && {from:solid!.data,to:view()},
    /** wrote는 이 변경을 담은 내 쓰기의 응답 판을 받는다. 어긋난 뒤 바꿀 것이 없었으면 null이고, 보낼 것이 없었으면 불리지 않는다. */
    push:(step:Step<E>,wrote?:(v:Version|null)=>void) => new Promise<boolean>(done=>{
      if (!running) solid = h.now()
      if (!solid) { done(false); return }
      const was = view()
      if (sameData(step.change(was),was)) { done(true); return }
      rows.push({...step,done,wrote}); draw()
      running ??= Promise.resolve().then(run)
    }),
    idle:async()=>{ while (running) await running }
  }
}
