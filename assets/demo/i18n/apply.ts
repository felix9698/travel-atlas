// 데모 번역의 형태. 한국어로 관계를 모두 만든 뒤, ID로 찾은 글만 바꾼 읽기 전용 사본을 만든다.
// ID·개수·날짜·좌표·사진 연결은 손대지 않는다. 계획 데모(plan.ts)도 같은 함수를 쓴다.
/** 한 항목에서 바꿀 글. 한국어에 있는 필드만 적는다. */
export type DemoText = {title?:string,name?:string,text?:string,note?:string,reason?:string,tags?:readonly string[]}
/** ID → 글 */
export type DemoWords = Readonly<Record<string,DemoText>>
export function translate<T>(value:T,words:DemoWords):T {
  if (Array.isArray(value)) return value.map(v=>translate(v,words)) as T
  if (!value || typeof value !== 'object' || value instanceof Map) return value
  const copy = Object.fromEntries(Object.entries(value).map(([k,v])=>[k,translate(v,words)])), own = 'id' in value ? words[value.id as string] : undefined
  // 없는 필드를 새로 만들지 않는다
  if (own) for (const [k,v] of Object.entries(own)) if (k in copy) copy[k] = v
  return copy as T
}
const fields = ['title','name','text','note','reason','tags'] as const
/** 번역해야 할 모든 글: ID → 필드 → 한국어. 빠진 번역을 시험이 찾는다(tests/ui/demo-i18n.test.ts). */
export function texts(value:unknown,out:Record<string,Record<string,unknown>> = {}) {
  if (Array.isArray(value)) value.forEach(v=>texts(v,out))
  else if (value && typeof value === 'object' && !(value instanceof Map)) {
    const row = value as Record<string,unknown>
    if (typeof row.id === 'string') for (const f of fields) if (/[가-힣]/.test(JSON.stringify(row[f] ?? ''))) (out[row.id] ??= {})[f] = row[f]
    Object.values(row).forEach(v=>texts(v,out))
  }
  return out
}
