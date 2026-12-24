import type * as GeoJSON from 'geojson'
import type { GeoJSONSource, Map as GLMap } from 'maplibre-gl'
import type { AtlasMapProps } from '../../shared/map.ts'
import type { Point } from '../../shared/model.ts'
import { countries, empty, middle, regionBounds } from './geo.ts'

export function pointData(p?:Point,radius = 12):GeoJSON.GeoJSON {
  return p ? {type:'Feature',properties:{radius},geometry:{type:'Point',coordinates:[p.lng,p.lat]}} : empty
}

export function nightMask(date:Date):GeoJSON.Polygon {
  const rad = Math.PI/180
  const days = date.valueOf()/86400000 - 10957.5
  const anomaly = (357.529+0.98560028*days)*rad
  const mean = (280.459+0.98564736*days)*rad
  const ecliptic = mean + rad*(1.915*Math.sin(anomaly)+0.02*Math.sin(2*anomaly))
  const axis = (23.439-0.00000036*days)*rad
  const declination = Math.asin(Math.sin(axis)*Math.sin(ecliptic))
  const ascension = Math.atan2(Math.cos(axis)*Math.sin(ecliptic),Math.cos(ecliptic))
  const noon = ascension - (280.46061837+360.98564736629*days)*rad
  const pole = declination < 0 ? 85.051129 : -85.051129
  const slope = Math.tan(declination) || 1e-12
  const ring = [[-180,pole]]
  for (let x=-180;x<=180;x+=0.5) {
    const y = Math.atan(-Math.cos(x*rad-noon)/slope)/rad
    ring.push([x,Math.max(-85.051129,Math.min(85.051129,y))])
  }
  ring.push([180,pole],[-180,pole])
  return {type:'Polygon',coordinates:[ring]}
}

// Intersect each ring (including holes) with the southern half-plane.
export function fillTo(polygons:GeoJSON.Position[][][], lat:number):GeoJSON.MultiPolygon {
  const coordinates:GeoJSON.Position[][][] = []
  for (const polygon of polygons) {
    const clipped:GeoJSON.Position[][] = []
    for (const ring of polygon) {
      const out:GeoJSON.Position[] = []
      for (let i=1;i<ring.length;i++) {
        const [x,y] = ring[i-1], [u,v] = ring[i]
        if ((y<=lat) !== (v<=lat)) out.push([x+(u-x)*(lat-y)/(v-y),lat])
        if (v<=lat) out.push(ring[i])
      }
      if (out.length >= 3) clipped.push([...out,out[0]])
    }
    if (clipped.length) coordinates.push(clipped)
  }
  return {type:'MultiPolygon',coordinates}
}

export function mapEffects(map:GLMap, props:()=>AtlasMapProps, morphing:()=>boolean) {
  const source = (name:string) => map.getSource(name) as GeoJSONSource
  let frame = 0, timer = 0, epoch = 0, running = false, mask = false, disposed = false
  let region:string | undefined, animation:((time:number)=>boolean) | undefined
  let breathing:Point | undefined, pulseTimer = 0, suspended = false
  function visited() {
    map.setFilter('visited',['in',['get','region'],['literal', props().visited.filter(code => code !== region)]])
  }
  function stop() {
    epoch++
    if (region) {
      region = undefined
      visited()
      void source('celebrate').setData(empty)
    } else if (animation) void source('wave').setData(empty)
    animation = undefined
  }
  function tick(now:number) {
    frame = 0
    if (animation) {
      if (!animation(now)) stop()
    } else if (breathing) {
      const pulse = (1-Math.cos(now*Math.PI/4000))/2
      map.setPaintProperty('breath','circle-radius',15+4*pulse)
      map.setPaintProperty('breath','circle-opacity',0.12+0.12*pulse)
    }
    schedule()
  }
  function schedule() {
    if (!running || !breathing || animation) {
      clearTimeout(pulseTimer)
      pulseTimer = 0
    }
    if (!running || (!animation && !breathing)) {
      cancelAnimationFrame(frame)
      frame = 0
    } else if (animation && !frame) frame = requestAnimationFrame(tick)
    else if (breathing && !frame && !pulseTimer) {
      // Sleep between samples. A breath doesn't need a display-rate rAF poll.
      pulseTimer = window.setTimeout(()=>{
        pulseTimer = 0
        frame = requestAnimationFrame(tick)
      },50)
    }
  }
  function minute() {
    if (!running || !props().dayNight) return
    const maskArea = nightMask(new Date())
    // Only stroke the solar terminator, not the closing edges at ±180° or the pole.
    const boundary = maskArea.coordinates[0].slice(1,-2)
    void source('night').setData({type:'GeometryCollection',geometries:[
      maskArea,{type:'LineString',coordinates:boundary}
    ]})
    mask = true
    timer = window.setTimeout(minute,60000-Date.now()%60000)
  }
  function sync() {
    if (disposed || suspended) return
    const active = !props().reduceMotion && document.hasFocus() && !document.hidden && !map.isMoving() && !morphing()
    if (running !== active) {
      running = active
      if (breathing) void source('breath').setData(pointData(active ? breathing : undefined))
    }
    if (!active) stop()
    schedule()
    if ((!active || !props().dayNight) && timer) { clearTimeout(timer); timer = 0 }
    if (active && props().dayNight && !timer) minute()
    if ((!props().dayNight || props().reduceMotion) && mask) { void source('night').setData(empty); mask = false }
  }
  function breathe(point?:Point) {
    if (point?.lng === breathing?.lng && point?.lat === breathing?.lat) return
    breathing = point
    void source('breath').setData(pointData(running ? point : undefined))
    sync()
  }
  function wave(point:Point) {
    stop()
    if (!running) return
    void source('wave').setData(pointData(point))
    const start = performance.now()
    animation = now => {
      const t = Math.min(1,Math.max(0,(now-start)/780))
      map.setPaintProperty('wave','circle-radius',9+34*t*(2-t))
      map.setPaintProperty('wave','circle-stroke-opacity',1-t)
      return t < 1
    }
    sync()
  }
  async function celebrate(code:string) {
    stop()
    const box = regionBounds(code)
    if (!running || !box) return
    const bounds = map.getBounds()
    const visible = countries[code].filter(({box:[w,s,e,n]})=>bounds.intersects([w,s,e,n]))
    const [w,s,e,n] = visible[0]?.box ?? box
    if (map.project([w,s]).dist(map.project([e,n])) < 20) return wave(middle(visible[0]?.box ?? box))
    const south = Math.max(bounds.getSouth(),Math.min(...visible.map(part=>part.box[1])))
    const north = Math.min(bounds.getNorth(),Math.max(...visible.map(part=>part.box[3])))
    if (!(south<north)) return
    const id = epoch
    const world = await source('world').getData() as GeoJSON.FeatureCollection<GeoJSON.Polygon>
    if (id !== epoch || disposed || !running) return
    const polygons = world.features.filter(f=>f.properties?.region === code).map(f=>f.geometry.coordinates)
    region = code
    map.setPaintProperty('celebrate','fill-color',props().visitedColors?.[code] ?? props().tokens.visited)
    visited()
    const start = performance.now()
    let busy = false
    animation = now => {
      const t = Math.max(0,(now-start)/860)
      if (t >= 1) return false
      if (!busy) {
        busy = true
        void source('celebrate').setData(fillTo(polygons,south+(north-south)*t*t*(3-2*t))).finally(()=>{busy=false})
      }
      return true
    }
    sync()
  }
  window.addEventListener('focus',sync)
  window.addEventListener('blur',sync)
  document.addEventListener('visibilitychange',sync)
  function suspend() {
    suspended = true
    epoch++
    cancelAnimationFrame(frame)
    clearTimeout(timer)
    clearTimeout(pulseTimer)
    frame = timer = pulseTimer = 0
    running = mask = false
    animation = breathing = region = undefined
  }
  return {sync,breathe,visited,wave,celebrate,stop,suspend,restore(){
    suspended = false
    for (const id of ['wave','celebrate','night','breath']) void source(id).setData(empty)
  },dispose(){
    disposed = true
    suspend()
    window.removeEventListener('focus',sync)
    window.removeEventListener('blur',sync)
    document.removeEventListener('visibilitychange',sync)
  }}
}
