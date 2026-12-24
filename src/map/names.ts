import type { Language } from '../../shared/model.ts'
import { resources } from './language.ts'

const korean = new Intl.DisplayNames('ko',{type:'region',fallback:'none'})

export const shortNames:Readonly<Record<string,string>> = {
  TW:'대만', KP:'북한', KR:'대한민국', TR:'튀르키예', CN:'중국', US:'미국', GB:'영국', RU:'러시아',
  CD:'콩고민주공화국', CG:'콩고공화국', VA:'바티칸', HK:'홍콩', MO:'마카오', PS:'팔레스타인',
  CZ:'체코', VN:'베트남', LA:'라오스', IR:'이란', SY:'시리아', AE:'아랍에미리트',
  DO:'도미니카공화국', ZA:'남아프리카공화국', CF:'중앙아프리카공화국'
}

// Keep the unary call signature for existing Array.map(regionName) callers.
export function regionName(code:string):string
export function regionName(code:string,language?:Language):string
export function regionName(code:string,language:Language='ko'):string {
  const data = resources(language)
  if (!/^[A-Z]{2}$/.test(code)) return data?.unassigned ?? '미지정'
  if (data) return data.shortNames?.[code] ?? data.countryDisplay(code,language)?.name ?? code
  return shortNames[code] ?? korean.of(code) ?? code
}

// Index by the full labels.geojson feature index (ne-i). Only cities advance
// the zero-based Natural Earth 50m populated_places ordinal.
export function cityOrdinals(features:readonly {properties:{city?:boolean}|null}[]):readonly (number|undefined)[] {
  let next = 0
  return features.map(f=>f.properties?.city ? next++ : undefined)
}

export function cityLabel(cityOrdinal:number,language:Language,fallback:string):string {
  return resources(language)?.cities[cityOrdinal] ?? fallback
}
