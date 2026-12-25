// 언어 코어. 사전·화면·서버를 하나도 모른다(그쪽이 여기를 가져간다).
// Node 단위 시험도 이 모듈을 읽으므로 import.meta.glob과 최상위 document를 쓰지 않는다.
import { useSyncExternalStore } from 'react'
import { languageOf, type Language, type Locale } from '../../shared/model.ts'

export type { Language, Locale }
/** 화면이 도는 운영체제. 서버가 알려 준다(app/state.ts). 모르면 undefined이고 일반 문구를 쓴다. */
export type Platform = 'windows'|'macos'
/** 한국어 밖의 언어. 지연 청크로 읽는다. */
export type Foreign = Exclude<Language,'ko'>
// any: 인수의 형태는 키마다 다르고 t()가 키별로 다시 좁힌다
type Entry = string|((params:any)=>string)
/** 한국어 사전과 같은 키·같은 인수를 가진 사전. 번역 파일은 `export default {…} satisfies Words<typeof ko>`로 끝낸다. */
export type Words<K> = {readonly [P in keyof K]:K[P] extends (params:infer A)=>string ? (params:A)=>string : string}
export type Loaders<K> = {[L in Foreign]?:()=>Promise<{default:Words<K>}>}
type Args<V> = V extends (params:infer A)=>string ? [params:A] : []
/** 화면에 나올 때 푸는 문구. 모듈 상수·상태·알림처럼 만든 때와 그리는 때가 다른 곳에 둔다. 그리는 쪽은 read()로 푼다. */
export type Wording = string|(()=>string)
export const read = (words:Wording) => typeof words === 'function' ? words() : words

// ── 지금 언어. 저장된 설정이 아니라 화면에 실제로 보이는 언어다(저장 중·준비 중에는 둘이 다르다).
let locale:Locale = 'ko-KR', platform:Platform|undefined, turn = 0
const listeners = new Set<()=>void>()
const subscribe = (fn:()=>void) => { listeners.add(fn); return () => { listeners.delete(fn) } }
export const getLocale = () => locale
export const getLanguage = () => languageOf(locale)
/** 셸이 이것으로 구독해 화면 전체를 다시 그린다. 다른 곳은 useMemo·useEffect 의존값이나 language 인수가 필요할 때만 쓴다. */
export const useLocale = () => { useSyncExternalStore(subscribe,()=>turn); return locale }
export const useLanguage = () => languageOf(useLocale())
/** 준비가 끝난 언어로 바꾼다. 화면은 이것 대신 app/preferences.ts의 chooseLocale을 부른다. */
export function showLocale(next:Locale) {
  if (next === locale) return
  locale = next; turn++
  listeners.forEach(fn=>fn())
}
/** 운영체제를 알게 되면 한 번 부른다. 키 뒤에 @windows나 @macos를 붙인 문장이 있으면 그때부터 그것을 쓴다. */
export function showPlatform(next:Platform) {
  if (next === platform) return
  platform = next; turn++
  listeners.forEach(fn=>fn())
}

// ── 사전
type Book = {loaders:{[L in Foreign]?:()=>Promise<{default:object}>},ready:Map<Language,object>}
const books:Book[] = []
/** 사전 묶음 하나를 등록하고, 지금 언어의 사전을 읽는 함수를 돌려준다. 한국어이거나 그 언어 파일이 없으면 undefined. */
export function register(loaders:Book['loaders']) {
  const book:Book = {loaders,ready:new Map()}
  books.push(book)
  return () => book.ready.get(getLanguage())
}
/** 소유자의 사전을 등록하고 그 사전만의 t를 만든다. ko가 키와 인수의 기준이다.
 *  '키@macos', '키@windows'는 그 운영체제에서 '키' 대신 쓰는 문장이다. 부르는 쪽은 언제나 '키'만 적는다. */
export function dictionary<const K extends Record<string,Entry>>(ko:K,loaders:Loaders<K> = {}) {
  const words = register(loaders)
  return <P extends Exclude<keyof K&string,`${string}@${string}`>>(key:P,...args:Args<K[P]>):string => {
    const own = `${key}@${platform}`, at = own in ko ? own as P : key
    const entry = (words() as K|undefined)?.[at] ?? ko[at]
    return typeof entry === 'function' ? entry(args[0]) : entry as string
  }
}
/** Edge는 실패한 import()를 그 주소로 기억해 창을 새로 열 때까지 계속 실패시킨다. 주소를 바꿔 한 번 더 읽는다. */
async function fresh<T>(load:()=>Promise<T>):Promise<T> {
  try { return await load() } catch (error) {
    const url = error instanceof TypeError && /https?:\/\/\S+/.exec(error.message)?.[0]
    if (!url) throw error
    return await import(/* @vite-ignore */ `${url}${url.includes('?') ? '&' : '?'}again=${Date.now()}`)
  }
}
/** 등록된 모든 사전의 그 언어를 읽어 둔다. 화면은 바뀌지 않는다. 하나라도 실패하면 거부한다. */
export async function prepareWords(language:Language) {
  if (language === 'ko') return
  await Promise.all(books.map(async book=>{
    const load = book.loaders[language]
    if (load && !book.ready.has(language)) book.ready.set(language,(await fresh(load)).default)
  }))
}

export * from './format.ts'
export * from './message.ts'
