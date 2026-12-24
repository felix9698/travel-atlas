// 지점이 어느 나라인지, 가까운 도시가 어디인지. 화면에서 필요할 때 읽는다(번들 자료, 외부 조회 없음).
import labelsText from '../../../assets/geo/labels.geojson?raw'
import worldUrl from '../../../assets/geo/world.geojson?url'
import type { Point } from '../../../shared/index.ts'
import { getLanguage } from '../../i18n/index.ts'
import { cityLabel } from '../../map/names.ts'
import { km } from './form.ts'

type Label = {properties:{region?:string,name:string,city?:boolean,rank:number},geometry:{coordinates:[number,number]}}
/** ordinal: 도시만 센 순번. 도시 이름표(assets/geo/cities.json)의 자리다 */
export type City = {ordinal:number,name:string,region?:string,point:Point,rank:number}
const cities:City[] = (JSON.parse(labelsText).features as Label[]).filter(f=>f.properties.city)
  .map(({properties:p,geometry:{coordinates:[lng,lat]}},ordinal)=>({ordinal,name:p.name,region:p.region,rank:p.rank,point:{lng,lat}}))
/** 도시 이름을 지금 언어로 */
export const cityName = (c:City) => cityLabel(c.ordinal,getLanguage(),c.name)
/** 40km 안의 가장 가까운 도시 이름. 이름 제안에만 쓴다. */
export function nearCity(p:Point,within = 40) {
  let best:City|undefined, far = within
  for (const c of cities) if (Math.abs(c.point.lat-p.lat) < 1) { const d = km(p,c.point); if (d < far) { far = d; best = c } }
  return best
}
export const citiesOf = (region:string,limit = 8) => cities.filter(c=>c.region === region).sort((a,b)=>a.rank-b.rank).slice(0,limit)

type Ring = [number,number][]
type Feature = {properties:{region:string|null},geometry:{type:'Polygon',coordinates:Ring[]}|{type:'MultiPolygon',coordinates:Ring[][]}}
let world:Promise<Feature[]>|undefined
const inside = ([x,y]:[number,number],ring:Ring) => {
  let yes = false
  for (let i=0,j=ring.length-1;i<ring.length;j=i++) {
    const [ax,ay] = ring[i], [bx,by] = ring[j]
    if (ay > y !== by > y && x < (bx-ax)*(y-ay)/(by-ay)+ax) yes = !yes
  }
  return yes
}
/** 경계는 축약돼 있어 해안에서는 가까운 도시의 나라를 따른다. 사용자가 고칠 수 있는 제안이다. */
export async function regionAt(p:Point):Promise<string|undefined> {
  world ??= fetch(worldUrl).then(r=>r.json()).then(g=>g.features as Feature[])
  const features = await world.catch(()=>{ world = undefined; return [] as Feature[] })
  for (const f of features) for (const poly of f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates)
    for (const x of [p.lng,p.lng+360,p.lng-360]) if (inside([x,p.lat],poly[0]) && !poly.slice(1).some(r=>inside([x,p.lat],r))) return f.properties.region ?? undefined
  return nearCity(p)?.region
}
