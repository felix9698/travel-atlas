// 데모 자료의 언어. 한국어로 관계를 모두 만든 원본은 그대로 두고, 지금 언어로 ID별 글만 바꾼 읽기 전용 사본을 준다.
// 데모 번역은 화면 사전과 함께 준비되므로(register) 언어가 바뀐 순간에는 이미 읽혀 있다. 형식은 src/i18n/README.md의 "데모".
import { demoWords } from '../../assets/demo/i18n/index.ts'
import { translate, type DemoWords } from '../../assets/demo/i18n/apply.ts'
import { planWords } from '../../assets/demo/plan/i18n/index.ts'
import { getLanguage, register, type Language } from '../i18n/index.ts'
import type { Archive } from './source.ts'

const books = [register(demoWords),register(planWords)] as (()=>DemoWords|undefined)[]
const copies = new Map<Language,Archive>()
/** 한국어 원본을 받아 둔다 */
export const keepDemo = (korean:Archive) => { copies.clear(); copies.set('ko',korean) }
/** 지금 언어의 데모. 같은 언어에는 언제나 같은 참조를 준다. */
export function demoArchive():Archive|undefined {
  const language = getLanguage(), korean = copies.get('ko')
  if (!korean || copies.has(language)) return copies.get(language)
  const words:DemoWords = Object.assign({},...books.map(book=>book())), copy = translate(korean,words)
  // 그림 파일 이름의 앞머리도 지어낸 글이다. ID가 없어 따로 바꾼다.
  const trips = copy.trips.map(t=>({...t,entries:t.entries.map(e=>({...e,photos:e.photos.map(p=>({...p,originalName:p.originalName.replace('예시 그림',words.picture?.name ?? '예시 그림')}))}))}))
  copies.set(language,{...copy,trips})
  return copies.get(language)
}
