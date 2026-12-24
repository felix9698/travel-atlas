import type * as GeoJSON from 'geojson'
import type { GeoJSONSource, Map as GLMap } from 'maplibre-gl'
import type { MapPin, MapEvent } from '../../shared/map.ts'
import type { Point } from '../../shared/model.ts'

export function pinIcon(p:MapPin) {
  return p.thumbnailUrl ? 'photo-'+p.key : 'dot-'+p.kind+'-'+(p.color ?? '')
}

export const badgeLimit = 20
function badgeText(value:string) {
  // Preserve the single non-breaking separators inserted by Intl.NumberFormat.
  const line = value.trim().replace(/\s+/gu,gap=>gap==='\u202f' || gap==='\u00a0' ? gap : ' ')
  return Array.from(line).slice(0,badgeLimit).join('')
}

export function pinIndex(pins: MapPin[], revision = 0) {
  const groups = new Map<string, MapPin[]>()
  const byKey = new Map<string,MapPin>()
  const at = ({point}:MapPin) => point.lng+','+point.lat
  for (const pin of pins) {
    const group = groups.get(at(pin)) ?? []
    group.push(pin)
    groups.set(at(pin),group)
    byKey.set(pin.key,pin)
  }
  const data: GeoJSON.FeatureCollection<GeoJSON.Point> = {
    type:'FeatureCollection',
    features:pins.map((p,i) => {
      const group = groups.get(at(p))!
      const {lng,lat} = p.point
      return {type:'Feature', id:i+1, geometry:{type:'Point',coordinates:[lng,lat]},
        properties:{key:p.key, kind:p.kind, lng, lat, revision, copies:group.length, first:p===group[0],
          icon:pinIcon(p),photo:!!p.thumbnailUrl,label:p.thumbnailUrl ? p.label : '',
          badge:p.badge ? badgeText(p.badge) : ''}}
    })
  }
  return {data,byKey,group:(pin:MapPin) => groups.get(at(pin))!,revision,pins}
}

export function orderedMembers(pins:MapPin[], leaves:GeoJSON.Feature[]) {
  const keys = new Set(leaves.map(f => f.properties?.key))
  return pins.filter(p => keys.has(p.key))
}

export const clusterProperties = {
  west:['min',['get','lng']],east:['max',['get','lng']],south:['min',['get','lat']],
  north:['max',['get','lat']],revision:['max',['get','revision']]
} satisfies Record<string,[string,string[]]>

type Group = {point:Point, id?:number, count:number, coincident:boolean, rows?:Promise<MapPin[]>}
type Hit = { properties:Record<string,any>, geometry: GeoJSON.Geometry }
export type Target = {point:Point, cluster?:Group}

export function pinRadius(pin:MapPin | undefined, count:number, photo:boolean) {
  if (count>1) return count>=1000 ? 24 : count>=100 ? 21 : count>=10 ? 18 : 16
  if (photo) return 24
  if (!pin) return 0
  return pin.kind==='visit' ? 8 : pin.kind==='wish' ? 11 : 10
}

export function clusters(map:GLMap, start:ReturnType<typeof pinIndex>, emit:(e:MapEvent)=>void) {
  let index = start
  const source = () => map.getSource('pins') as GeoJSONSource
  const handles = new Map<string,Group>()
  const cache = new Map<number,Promise<MapPin[]>>()
  function groupFor(feature:Hit):Group | undefined {
    const p = feature.properties
    if (p.revision !== index.revision || feature.geometry.type !== 'Point') return
    if (p.cluster) {
      const [lng,lat] = feature.geometry.coordinates
      return {id:p.cluster_id,count:p.point_count,point:{lng,lat},
        coincident:p.west === p.east && p.south === p.north}
    }
    const pin = index.byKey.get(p.key)
    if (!pin || p.copies <= 1) return
    const rows = index.group(pin)
    return {count:rows.length,point:pin.point,coincident:true,rows:Promise.resolve(rows)}
  }
  function leaves(group:Group) {
    if (group.rows) return group.rows
    const id = group.id!
    let pending = cache.get(id)
    if (!pending) {
      const snapshot = index
      pending = source().getClusterLeaves(id,group.count,0)
        .then(rows => snapshot === index ? orderedMembers(snapshot.pins,rows) : [])
        .catch(() => {
          if (cache.get(id) === pending) cache.delete(id)
          return []
        })
      cache.set(id,pending)
    }
    return pending
  }
  function notify(group:Group, list:boolean) {
    const handle = index.revision + '/' + (group.id ?? [group.point.lng,group.point.lat].join(','))
    handles.set(handle,group)
    emit({type:'cluster',handle,count:group.count,point:group.point,coincident:group.coincident,
      intent:list || group.coincident ? 'list' : 'expand'})
  }
  // Search only clusters whose aggregated bounds contain this pin. Resolve
  // overlapping bounding boxes by membership, never by nearest centroid.
  async function locate(key:string):Promise<Target | undefined> {
    const pin = index.byKey.get(key)
    if (!pin) return
    const {lng,lat} = pin.point
    const candidates = map.querySourceFeatures('pins',{filter:['all',
      ['==',['get','revision'],index.revision],['any',['==',['get','key'],key],
        ['all',['has','cluster_id'],['<=',['get','west'],lng],['>=',['get','east'],lng],
          ['<=',['get','south'],lat],['>=',['get','north'],lat]]]]})
    for (const feature of candidates) {
      const group = groupFor(feature)
      if (!group) return {point:pin.point}
      if ((await leaves(group)).includes(pin)) return {point:group.point,cluster:group}
    }
  }
  return {
    locate,
    pin:(key:string) => index.byKey.get(key),
    click(hit:Hit,list:boolean) {
      const group = groupFor(hit)
      if (group) notify(group,list)
    },
    async open(key:string) {
      const snapshot = index
      const target = await locate(key)
      if (target?.cluster && snapshot === index) notify(target.cluster,true)
    },
    async expand(handle:string, move:(point:Point,zoom:number)=>void) {
      const group = handles.get(handle)
      if (!group || group.id === undefined || group.coincident) return
      const zoom = await source().getClusterExpansionZoom(group.id).catch(() => undefined)
      if (zoom !== undefined && handles.has(handle)) move(group.point,zoom)
    },
    async members(handle:string,offset:number,limit:number) {
      const group = handles.get(handle)
      if (!group || limit <= 0) return []
      const rows = await leaves(group)
      const start = Math.max(0,Math.trunc(offset))
      return handles.has(handle) ? rows.slice(start,start+Math.trunc(limit)) : []
    },
    reset(pins?:MapPin[]) {
      cache.clear()
      const hadHandles = handles.size > 0
      handles.clear()
      index = pinIndex(pins ?? [],index.revision+1)
      if (pins) void source().setData(index.data)
      return hadHandles
    }
  }
}
