import type { Language, TravelMode } from '../../shared/model.ts'
import type { MapMessages } from './messages.ts'
import type { NamedPart } from './geo.ts'

export type Translation = {
  messages: MapMessages
  parts: Record<NamedPart,string>
  modes: Record<TravelMode,string>
  shortNames?: Record<string,string>
  unassigned: string
  attribution: string
  credit: (name:string)=>string
  position: (label:string,index:number,total:number)=>string
}

function retryURL(load:()=>Promise<unknown>,error:unknown,previous?:string) {
  if (typeof document==='undefined') return
  // Edge reports the URL on a fetch failure. A truncated module only
  // reports SyntaxError, so use the single literal import in our loader.
  // Vite has already rewritten it to the actual path, including any hash.
  const reported = error instanceof TypeError
    ? /^Failed to fetch dynamically imported module: (https?:\/\/\S+)$/.exec(error.message)?.[1] : undefined
  const path = previous ?? reported ?? /\bimport\(\s*['"`]([^'"`]+)['"`]/.exec(String(load))?.[1]
  if (!path) return
  const url = new URL(path,import.meta.url)
  if (url.origin!==location.origin) return
  // Vite strips t=timestamp before transforming JSON into JS. Arbitrary
  // query keys or rewriting the bare ?import as ?import= break it.
  const stamp = Math.max(Date.now(),Number(url.searchParams.get('t'))+1)
  return url.searchParams.has('t') ? url.href.replace(/([?&]t=)\d+/,(_,key)=>key+stamp)
    : url.href+(url.search ? '&' : '?')+'t='+stamp
}

// Share a successful import and all concurrent attempts. Only the next
// explicit selection starts a new request if the current one fails.
function lazy<T>(load:()=>Promise<T>) {
  let pending:Promise<T>|undefined, retry:string|undefined
  return ():Promise<T> => pending ??= (retry ? import(/* @vite-ignore */ retry) : load()).catch(error=>{
    pending = undefined
    retry = retryURL(load,error,retry)
    throw error
  })
}

const dictionaries = {
  en:lazy(()=>import('./i18n/en.ts')),
  ja:lazy(()=>import('./i18n/ja.ts')),
  zh:lazy(()=>import('./i18n/zh.ts')),
  fr:lazy(()=>import('./i18n/fr.ts')),
  es:lazy(()=>import('./i18n/es.ts'))
}
// Import the table itself. Retrying its parent cannot evict an invalid
// child module. Node requires an attribute, Vite serves JavaScript.
const loadCities = typeof document==='undefined'
  ? ()=>import('../../assets/geo/cities.json',{with:{type:'json'}})
  : lazy(()=>import('../../assets/geo/cities.json'))
const loadCountries = lazy(()=>import('../api/countries.ts'))
type Resources = Translation & {
  cities: readonly string[]
  countryDisplay: typeof import('../api/countries.ts').countryDisplay
}
const cache = new Map<Language,Resources>()
export function resources(language?:Language) {
  return language && cache.get(language)
}

// Prepare resources only. The caller commits the language via AtlasMapProps.
export async function prepareMapLanguage(language:Language):Promise<void> {
  if (language==='ko' || cache.has(language)) return
  // One shared city table, regardless of how many languages are prepared.
  const [{default:table},{countryDisplay},dictionary] = await Promise.all([
    loadCities(),
    loadCountries(),
    dictionaries[language]()
  ])
  cache.set(language,{...dictionary.default,cities:table[language],countryDisplay})
}
