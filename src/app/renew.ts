// 이 창을 새로 읽으면 잃는 것을 한곳에서 세고, 새로 읽는 길도 하나만 둔다.
// 창을 새로 읽어야 하는 곳은 location.reload를 직접 부르지 않고 renew를 부른다.
import { set } from './state.ts'

/** text: 초안에 닿지 못한 글. photos: 아직 기록이 되지 않은 사진. form: 저장하지 않은 양식이나 일정 변경. save: 저장됐는지 아직 모르는 변경.
 *  글이 있으면 text에 넣는다. 안내의 '글 복사'가 모두 모아 복사한다. */
export type Loss = {kind:'text'|'photos'|'form'|'save',text?:string,/** 사진 장수 */n?:number}
const sources = new Set<()=>readonly Loss[]>()
/** 잃을 것을 아는 기능이 모듈을 읽을 때 한 번 등록한다. read는 부를 때마다 지금 값을 돌려준다. 등록을 푸는 함수를 돌려준다. */
export const atRisk = (read:()=>readonly Loss[]) => { sources.add(read); return () => { sources.delete(read) } }
/** 지금 새로 읽으면 잃는 것. 없으면 빈 배열. */
export const losses = ():Loss[] => [...sources].flatMap(read=>read())

let sure = false
/** 사용자가 잃는 것을 보고도 다시 열겠다고 했다. 브라우저의 떠나기 확인을 거듭 묻지 않는다. */
export const agreed = () => sure
/** 창을 새로 읽는 유일한 길. 부르는 순간에 다시 세어, 잃을 것이 있으면 읽지 않고 셸의 안내를 띄우고 false를 돌려준다.
 *  home: 지금 자리를 잇지 않고 첫 화면에서 연다. seen: 안내에서 사용자가 보고 허락한 것. 그 사이 달라졌으면 다시 묻는다.
 *  folder: 자료 폴더가 바뀌어(기본) 이 창으로는 더 저장할 수 없는가 */
export function renew({home,seen,folder = true}:{home?:boolean,seen?:readonly Loss[],folder?:boolean} = {}):boolean {
  const now = losses()
  if (now.length && JSON.stringify(now) !== JSON.stringify(seen)) { set(folder ? {moved:true} : {risky:true}); return false }
  sure = now.length > 0
  if (home) history.replaceState(null,'')
  location.reload()
  return true
}
