// 서버가 보낸 문장. 한국어는 언제나 서버 원문이고, 다른 언어는 상세 키 → 코드 기본 문구 → 서버 원문 순이다.
import type { ErrorCode, MessageId, MessageParams, MessageRef } from '../../shared/api.ts'
import { register, type Foreign } from './index.ts'

// source.*는 출처 원문 고지라 번역하지 않는다
type Told = Exclude<MessageId,`source.${string}`>
/** 서버 사전 한 언어분. 한국어 파일은 없다(원문이 기준이다). `export default {…} satisfies ServerWords` */
export type ServerWords = {readonly [P in Told]:MessageParams[P] extends undefined ? string : (params:MessageParams[P])=>string} & {readonly [P in ErrorCode as `code.${P}`]:string}
let words:()=>object|undefined = () => undefined
/** 서버 사전의 등록. src/api/i18n/index.ts에서 한 번 부른다. */
export function registerServerWords(loaders:{[L in Foreign]?:()=>Promise<{default:ServerWords}>}) { words = register(loaders) }

/** 경고·필드 오류처럼 원문과 상세가 따로 오는 것: serverText(warning, warningDetail) */
export function serverText(original:string,detail?:MessageRef,code?:string):string {
  const own = words() as Record<string,string|((params:unknown)=>string)>|undefined
  const entry = own && (detail && own[detail.messageId] || own['code.'+code])
  return typeof entry === 'function' ? entry(detail!.params) : entry || original
}
/** 오류나 이슈 하나: messageOf(result.error), messageOf(issue). own은 서버가 아니라 화면이 만든 오류의 제 문장이다. */
export const messageOf = (e:{message:string,code?:string,detail?:MessageRef,own?:()=>string}) => e.own?.() ?? serverText(e.message,e.detail,e.code)
