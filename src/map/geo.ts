import raw from '../../assets/geo/bounds.json' with { type:'json' }
import type { Language, Point } from '../../shared/model.ts'
import type { RegionPart } from '../../shared/map.ts'
import { regionName } from './names.ts'
import { resources } from './language.ts'
import type * as GeoJSON from 'geojson'

export const empty:GeoJSON.FeatureCollection = {type:'FeatureCollection',features:[]}

export type Bounds = [number,number,number,number]
type Part = { part:string, box:Bounds }
export const countries = raw as unknown as Record<string,Part[]>
const dependencies: Record<string,string[]> = {
  FR:['GF','GP','MQ','RE','YT','PM','WF','MF','BL','PF','NC','TF'],
  GB:['AI','BM','VG','KY','FK','GS','IO','MS','PN','SH','TC','JE','GG','IM'],
  US:['PR','GU','VI','AS','MP'], AU:['CX','CC','HM','NF'], NZ:['TK','NU','CK'],
  DK:['GL','FO'], NL:['AW','BQ','CW','SX'], FI:['AX'], NO:['SJ'], CN:['HK','MO']
}
const named = {
  'USA-16':'알래스카','USA-68':'하와이','FXX-0':'코르시카','KOR-10':'제주도',
  'JPN-29':'오키나와','JPN-22':'홋카이도','ENG-0':'잉글랜드','WLS-0':'웨일스',
  'SCT-0':'스코틀랜드','NIR-0':'북아일랜드','PMD-0':'마데이라',
  'KIR-7':'타라와','KIR-16':'키리티마티'
}
export type NamedPart = keyof typeof named

export function pointBounds(points: Point[]): Bounds | undefined {
  if (!points.length) return
  const xs = points.map(p => ((p.lng % 360)+360)%360).sort((a,b) => a-b)
  let gap = -1, start = 0
  for (let i=0;i<xs.length;i++) {
    const next = xs[i+1] ?? xs[0]+360
    if (next-xs[i] > gap) { gap = next-xs[i]; start = next % 360 }
  }
  if (start > 180) start -= 360
  const ys = points.map(p => p.lat)
  return [start, Math.min(...ys), start+360-gap, Math.max(...ys)]
}

// Follow neighbouring islands across the date line. A one-hop search from
// Kalimantan, for example, misses the eastern end of Indonesia.
function connected(seed:Part, remaining:Set<Part>,margin:number) {
  const result = [seed]
  remaining.delete(seed)
  for (const item of result) {
    const [west,south,east,north] = item.box
    for (const part of remaining) {
      const [w,s,e,n] = part.box
      const shift = Math.round((west+east-w-e)/720)*360
      if (e+shift<west-margin || w+shift>east+margin || s>north+margin || n<south-margin) continue
      remaining.delete(part)
      result.push(part)
    }
  }
  return result
}

function mainParts(region:string) {
  const parts = countries[region]
  if (!parts?.length) return []
  // The largest Kiribati polygon lies 3,300 km from South Tarawa.
  const seed = region==='KI' ? parts.find(p=>p.part==='KIR-7') ?? parts[0] : parts[0]
  const [w,s,e,n] = seed.box
  const margin = Math.max(2,Math.min(region==='US' ? 3 : 6,Math.max(e-w,n-s)))
  return connected(seed,new Set(parts),margin)
}

export function regionBounds(region:string, part?:string): Bounds | undefined {
  if (part) {
    const hit = countries[region]?.find(row => row.part === part)
    if (hit) return hit.box
  }
  const main = mainParts(region)
  if (main[0] && main[0].box[2]-main[0].box[0] >= 180) return main[0].box
  return pointBounds(main.flatMap(({box:[w,s,e,n]}) => [{lng:w,lat:s},{lng:e,lat:n}]))
}

// Separate ISO regions keep their own identity, including when reached from the parent.
export function regionParts(region:string,language?:Language): RegionPart[] {
  const names:Record<string,string> = resources(language)?.parts ?? named
  const main = new Set(mainParts(region))
  const result: RegionPart[] = []
  // Offer one entry per outlying island group, preserving explicitly named
  // parts. A map click still targets the individual polygon.
  const remaining = new Set((countries[region] ?? []).filter(item=>!main.has(item)))
  for (const item of countries[region] ?? []) {
    if (!remaining.has(item) && !names[item.part]) continue
    if (remaining.has(item)) connected(item,remaining,3)
    const [w,s,e,n] = item.box
    const label = names[item.part] ?? (regionName(region,language) + ' · ' + ((s+n)/2).toFixed(2) + '°, ' + ((w+e)/2).toFixed(2) + '°')
    result.push({region, part:item.part, label})
  }
  for (const code of dependencies[region] ?? []) {
    const item = countries[code]?.[0]
    if (item) result.push({region:code, part:item.part, label:regionName(code,language)})
  }
  return result
}

export function middle([w,s,e,n]:Bounds): Point {
  return {lng: (w+e)/2, lat: (s+n)/2}
}

export function globeZoom(height:number, diameter:number, latitude:number, fov:number) {
  // A sphere seen from distance d above its surface projects a radius r / sqrt(1+2r/d).
  const d = height / (2*Math.tan(fov*Math.PI/360))
  const radius = diameter/2, ratio = radius/d
  const r = radius*(ratio + Math.sqrt(1+ratio*ratio))
  return Math.log2(r*2*Math.PI*Math.cos(latitude*Math.PI/180)/512)
}
