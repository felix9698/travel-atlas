// This module is also imported by the map and the Node-only geographic data tools.
import records from '../../assets/data/countries.json' with {type:'json'}
import type { Language } from '../../shared/model.ts'

export type CountryInfo = {cca2:string,name:string,english:string,capitals:string[],capitalsKo:string[],currencies:string[],languages:string[]}
type CountryRow = CountryInfo & {capitalsEn?:string[]} & Record<Exclude<Language,'ko'|'en'>,[string,string[]]>
export const countries:readonly CountryInfo[] = records
const byCode=new Map((records as CountryRow[]).map(c=>[c.cca2,c]))
export const country=(code:string):CountryInfo|undefined=>byCode.get(code.toUpperCase())

export function countryDisplay(code:string,language:Language):{name:string,capitals:string[]}|undefined {
  const info=byCode.get(code.toUpperCase())
  if (!info) return
  if (language==='ko') return {name:info.name,capitals:info.capitalsKo.length?info.capitalsKo:info.capitals}
  if (language==='en') return {name:info.english,capitals:info.capitalsEn??info.capitals}
  const [name,capitals]=info[language]
  return {name:name || info.english,capitals:capitals.length?capitals:info.capitals}
}
