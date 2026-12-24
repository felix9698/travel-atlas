import type { GeoJSONSource, Map as GLMap, MapGeoJSONFeature, MapMouseEvent } from 'maplibre-gl'
import type { MapEvent } from '../../shared/map.ts'
import type { Language, Point } from '../../shared/model.ts'
import { pointData } from './effects.ts'
import { pinRadius, type clusters } from './pins.ts'
import { mapMessages } from './messages.ts'
import { resources } from './language.ts'

type ScreenPoint = { x:number,y:number,visible:boolean }
type Item = { feature:MapGeoJSONFeature,point:Point,radius:number,photo:boolean,x:number,y:number }

export function navigation(map:GLMap, groups:ReturnType<typeof clusters>,
  project:(p:Point)=>ScreenPoint, hasPhoto:(key:string)=>boolean, enabled:()=>boolean, emit:(event:MapEvent)=>void) {
  const canvas = map.getCanvas()
  const status = document.createElement('div')
  status.setAttribute('role','status')
  status.setAttribute('aria-live','polite')
  status.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)'
  map.getContainer().append(status)
  canvas.setAttribute('aria-keyshortcuts','[ ] Enter Shift+Enter Escape')
  let language:Language = 'ko'
  let items:Item[] = [], index = -1
  function announce() {
    const text = mapMessages(language)
    if (index<0) { status.textContent = text.empty; return }
    const p = items[index].feature.properties
    const count = p.point_count ?? p.copies
    const name = groups.pin(p.key)?.label || text.unnamed
    const label = count>1 ? text.cluster(count) : p.badge ? name+' · '+p.badge : name
    status.textContent = resources(language)?.position(label,index+1,items.length) ??
      label+' · '+(index+1)+' / '+items.length
  }
  function translate(next:Language='ko') {
    language = next
    const text = mapMessages(language)
    canvas.setAttribute('aria-label',text.title)
    canvas.setAttribute('aria-description',text.keys)
    if (status.textContent) announce()
  }
  let hovered:{pinKey:string,x:number,y:number}|undefined
  const ring = (p?:Point,r?:number)=>void (map.getSource('keyboard') as GeoJSONSource).setData(pointData(p,r))
  function clearFocus() {
    if (index<0) return
    index = -1
    items = []
    status.textContent = ''
    ring()
  }
  function leave() {
    if (hovered) emit({type:'pinHover',entered:false,...hovered})
    hovered = undefined
  }
  function hover(e:MapMouseEvent) {
    if (!enabled() || map.isMoving()) return leave()
    const f = map.queryRenderedFeatures(e.point,{layers:['pins']})[0]
    const pin = f && groups.pin(f.properties.key)
    if (!pin) return leave()
    if (hovered?.pinKey === pin.key) return
    leave()
    const {x,y,visible} = project(pin.point)
    if (!visible) return
    hovered = {pinKey:pin.key,x,y}
    emit({type:'pinHover',entered:true,...hovered})
  }
  function visibleItems() {
    const seen = new Set<string>()
    const result:Item[] = []
    // On the globe a whole-canvas query can miss circles near the horizon.
    // Their count symbols have identical group data and participate in placement.
    for (const feature of map.queryRenderedFeatures({layers:['clusters','numbers','pins']})) {
      if (feature.geometry.type !== 'Point') continue
      const p = feature.properties
      const id = p.cluster ? 'cluster:'+p.cluster_id : 'pin:'+p.key
      if (seen.has(id)) continue
      const pin = groups.pin(p.key)
      const [lng,lat] = feature.geometry.coordinates
      const point = pin?.point ?? {lng,lat}
      const {x,y,visible} = project(point)
      if (!visible) continue
      const count = p.point_count ?? p.copies
      const photo = count===1 && hasPhoto(p.key)
      result.push({feature,point,x,y,photo,radius:pinRadius(pin,count,photo)+5})
      seen.add(id)
    }
    return result.sort((a,b)=>a.y-b.y || a.x-b.x)
  }
  function key(e:KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey || !enabled()) return
    const step = e.code==='BracketLeft' || e.key==='[' ? -1 : e.code==='BracketRight' || e.key===']' ? 1 : 0
    if (!step && !(index>=0 && (e.key==='Escape' || e.key==='Enter'))) return
    e.preventDefault()
    e.stopPropagation()
    if (e.key==='Escape') return clearFocus()
    if (e.key==='Enter') {
      const {feature} = items[index]
      if (feature.layer.id==='pins') emit({type:'pin',pinKey:feature.properties.key})
      else groups.click(feature,e.shiftKey)
      return
    }
    if (!items.length) items = visibleItems()
    if (!items.length) return announce()
    if (index<0 && step<0) index = 0
    index = (index+step+items.length)%items.length
    const item = items[index]
    map.setPaintProperty('keyboard-ring','circle-translate',item.photo ? [0,-30] : [0,0])
    ring(item.point,item.radius)
    announce()
  }
  function reset() { leave();clearFocus() }
  canvas.addEventListener('keydown',key,true)
  canvas.addEventListener('blur',clearFocus)
  canvas.addEventListener('pointerdown',clearFocus)
  map.on('mousemove',hover)
  map.on('mouseout',leave)
  map.on('movestart',reset)
  return { reset,translate,suspend() {
    leave()
    items = []
    index = -1
    status.textContent = ''
  },dispose() {
    canvas.removeEventListener('keydown',key,true)
    canvas.removeEventListener('blur',clearFocus)
    canvas.removeEventListener('pointerdown',clearFocus)
    status.remove()
  }}
}
