import { getLocale } from '../../i18n/index.ts'

// 번들 자료의 언어는 코드가 아니라 영어 이름이다. Intl의 영어 이름으로 코드를 되찾아 지금 언어로 옮긴다. 모르는 이름은 원문 그대로 둔다.
const kept = new Map<string,Intl.DisplayNames>()
const names = (type:'language'|'currency') => { const key = getLocale()+type; if (!kept.has(key)) kept.set(key,new Intl.DisplayNames(getLocale(),{type})); return kept.get(key)! }
// 세 글자 코드이거나 Intl의 영어 이름과 표기가 다른 것
const codes = new Map(Object.entries({
  'Aramaic':'arc','Austro-Bavarian German':'de-AT','Bengali':'bn','Chewa':'ny','Comorian':'swb','Cook Islands Māori':'rar','Dari':'prs','Fiji Hindi':'hif','Gilbertese':'gil','Greenlandic':'kl','Guaraní':'gn',
  'Khoekhoe':'naq','Kikongo':'kg','Kirundi':'rn','Lozi':'loz','Maldivian':'dv','Mauritian Creole':'mfe','Moldavian':'ro-MD','Montenegrin':'cnr','Niuean':'niu','Northern Ndebele':'nd','Northern Sotho':'nso','Palauan':'pau',
  'Papiamento':'pap','Persian (Farsi)':'fa','Seychellois Creole':'crs','Slovene':'sl','Sorani':'ckb','Sotho':'st','Southern Ndebele':'nr','Swazi':'ss','Swiss German':'gsw','Tetum':'tet','Tok Pisin':'tpi','Tokelauan':'tkl','Tshiluba':'lua','Tuvaluan':'tvl'}))
let filled = false
export function languageName(english:string) {
  if (!filled) {
    filled = true
    const en = new Intl.DisplayNames('en',{type:'language'}), az = [...'abcdefghijklmnopqrstuvwxyz']
    for (const a of az) for (const b of az) { const name = en.of(a+b)!; if (name !== a+b && !codes.has(name)) codes.set(name,a+b) }
  }
  const code = codes.get(english), name = code && names('language').of(code)
  return name && name !== code ? name : english
}
export const currencyName = (code:string) => { const name = names('currency').of(code); return name && name !== code ? `${name} (${code})` : code }
