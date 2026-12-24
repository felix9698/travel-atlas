import { LngLat, type Map as GLMap } from 'maplibre-gl'
import type { AtlasMapProps, Camera, Insets, MapEvent, Projection } from '../../shared/map.ts'
import type { Point } from '../../shared/model.ts'
import { globeZoom, pointBounds, regionBounds, type Bounds } from './geo.ts'

type Framing = {bounds:Bounds,maxZoom:number,pitch?:number} | 'globe'

// Insets already exclude the card. Leave room for the photo above its tip.
export function insideMap({x,y,visible}:{x:number,y:number,visible:boolean}, width:number, height:number,
  {left,right,top,bottom}:Insets) {
  const dx = Math.min(24,(width-left-right)/4)
  const dy = (height-top-bottom)/4
  return visible && dx>0 && dy>0 && x>=left+dx && x<=width-right-dx &&
    y>=top+Math.min(56,dy) && y<=height-bottom-Math.min(24,dy)
}

export function cameraController(map:GLMap, props:()=>AtlasMapProps, emit:(e:MapEvent)=>void,
  startMorph:()=>void, settled:()=>void) {
  const container = map.getContainer()
  let framing:Framing | undefined
  let flight:{to?:Camera,end:number,following:boolean} | undefined
  let adjusting = false, suspended = false
  let flat:{camera:Camera,framing?:Framing,copies:boolean,refit?:boolean} | undefined
  let target:Projection = 'mercator', progress = 0, factor = 0, frame = 0, switching = false
  let afterMorph:(()=>void) | Point | undefined
  const duration = (ms:number) => props().reduceMotion ? 0 : Math.max(0,Math.min(ms,900))
  function camera():Camera {
    const {lng,lat} = map.getCenter().wrap()
    return {center:{lng,lat},zoom:map.getZoom(),pitch:map.getPitch(),bearing:map.getBearing()}
  }
  function updateProjection() {
    if (suspended) return
    const next = progress * Math.min(1,Math.max(0,(11-map.getZoom())/2))
    if (factor === next) return
    factor = next
    map.setGlobalStateProperty('sphere',next)
  }
  function globeCamera(center:Point):Camera {
    const {left,right,top,bottom} = props().insets
    const height = container.clientHeight
    const diameter = Math.max(1,Math.min(height*0.79,container.clientWidth-left-right,height-top-bottom))
    const lat = Math.max(-65,Math.min(65,center.lat))
    const zoom = globeZoom(height,diameter,lat,map.getVerticalFieldOfView())
    return {center:{lng:center.lng,lat},zoom,bearing:0,pitch:0}
  }
  function end() {
    cancelAnimationFrame(frame)
    progress = Number(target === 'globe')
    updateProjection()
    // fitBounds must run in the restored Mercator projection. Include changes
    // to panel size and viewport made even during the last animation frame.
    if (target === 'mercator' && flat?.refit && framing && framing !== 'globe')
      map.fitBounds(framing.bounds,{maxZoom:framing.maxZoom,pitch:framing.pitch,padding:26,duration:0,linear:true})
    trimCopies()
    switching = false
    if (target === 'mercator') flat = undefined
    const next = afterMorph
    afterMorph = undefined
    settled()
    emit({type:'projectionEnd',projection:target})
    if (typeof next === 'function') next()
    else if (!next || !reveal(next)) emit({type:'cameraIdle',camera:camera(),userInitiated:false})
  }
  function trimCopies() {
    if (map.getRenderWorldCopies() && (target==='globe' || map.getZoom()<=2 || 512*2**map.getZoom()<=container.clientWidth))
      map.setRenderWorldCopies(false)
  }
  function replaceFlight() {
    adjusting = !!flight
    try { map.stop() }
    finally { adjusting = false }
  }
  function stop() {
    afterMorph = undefined
    framing = undefined
    map.stop()
    if (switching) end()
  }
  function morph(next:Projection) {
    if (target === next) return
    afterMorph = undefined
    replaceFlight()
    cancelAnimationFrame(frame)
    const from = camera()
    if (next === 'globe' && !flat) flat = {camera:from,framing,copies:map.getRenderWorldCopies()}
    let destination = next === 'globe' ? globeCamera(from.center) : flat?.camera ?? from
    target = next
    framing = next === 'globe' ? 'globe' : flat?.framing
    switching = true
    emit({type:'cameraStart',camera:from,userInitiated:false})
    startMorph()
    const start = performance.now(), ms = duration(740), initial = progress
    const delta = ((destination.center.lng-from.center.lng+540)%360)-180
    const copies = next === 'mercator' && !!flat?.copies
    if (copies) map.setRenderWorldCopies(true)
    function tick(now:number) {
      if (next === 'globe') destination = globeCamera(from.center)
      const t = ms ? Math.max(0,Math.min(1,(now-start)/ms)) : 1
      const k = t*t*(3-2*t)
      const mix = (a:number,b:number) => a+(b-a)*k
      progress = mix(initial,Number(next === 'globe'))
      const center = {lng:from.center.lng+delta*k,lat:mix(from.center.lat,destination.center.lat)}
      // Independent of MapLibre's camera solver changing basis during interpolation.
      map.jumpTo(t === 1 ? destination : {center,zoom:mix(from.zoom,destination.zoom),
        bearing:mix(from.bearing,destination.bearing),pitch:mix(from.pitch,destination.pitch)})
      updateProjection()
      if (t < 1) frame = requestAnimationFrame(tick)
      else {
        if (!copies) map.setRenderWorldCopies(false)
        // Changing global state switches the camera solver at the next render.
        if (afterMorph || (next==='mercator' && flat?.refit && framing)) {
          map.once('render',()=>{if (switching && target===next && progress===Number(next==='globe')) end()})
        } else end()
      }
    }
    tick(start)
  }
  function needsCopies(to:Camera) {
    const halfWidth = container.clientWidth*180/(512*2**to.zoom)
    return Math.abs(to.center.lng)>140 && Math.abs(to.center.lng)+halfWidth>180
  }
  // MapLibre implements setPadding through jumpTo. Keep the destination and
  // deadline across that interruption, including a fit recalculated for the panel.
  function travel(ms:number,to?:Camera,following = false) {
    replaceFlight()
    const time = duration(ms)
    flight = {to,end:performance.now()+time,following}
    if (to) {
      // Wrapping selects the short path. Keep it on when leaving the seam too,
      // or Mercator clamps the very first frame to the edge of a single world.
      const wrap = following && time>0 && !factor &&
        (map.getRenderWorldCopies() || Math.abs(map.getCenter().lng-to.center.lng)>180)
      map.setRenderWorldCopies(wrap || needsCopies(to))
      map.easeTo({...to,duration:time})
    } else if (framing === 'globe') {
      map.setRenderWorldCopies(false)
      map.easeTo({...globeCamera(camera().center),duration:time})
    } else if (framing) {
      const {bounds,maxZoom,pitch} = framing
      const closeToSeam = Math.abs((bounds[0]+bounds[2])/2)>170
      map.setRenderWorldCopies(bounds[2]>180 || bounds[0]<-180 || closeToSeam)
      map.fitBounds(bounds,{maxZoom,pitch,padding:26,duration:time,linear:true})
    }
    if (!map.isMoving()) flight = undefined
  }
  function fitBox(bounds:Bounds,maxZoom:number,ms:number) {
    if (switching) { afterMorph = ()=>fitBox(bounds,maxZoom,ms); return }
    framing = {bounds,maxZoom}
    travel(ms)
  }
  function world(ms = 550) {
    if (switching) { afterMorph = ()=>world(ms); return }
    framing = target === 'globe' ? 'globe' : {bounds:[-180,-58,180,75],maxZoom:5,pitch:0}
    travel(ms)
  }
  function move(to:Camera, ms:number) {
    if (switching) { afterMorph = ()=>move(to,ms); return }
    framing = undefined
    travel(ms,to)
  }
  function focus(center:Point,minZoom:number,ms = 900) {
    // Sample before replacing the active movement, including an unfinished zoom or turn.
    const current = camera()
    move({...current,center,zoom:Math.max(current.zoom,minZoom)},ms)
  }
  function reveal(point:Point):boolean {
    const last = switching ? (typeof afterMorph === 'function' ? undefined : afterMorph)
      : flight?.following ? flight.to?.center : undefined
    if (last && last.lat===point.lat && (last.lng-point.lng)%360===0) return false
    if (switching) { afterMorph = point; return true }
    if (insideMap(project(point),container.clientWidth,container.clientHeight,props().insets)) {
      // Scrubbing back to a visible day must cancel the older destination.
      if (flight?.following) map.stop()
      return false
    }
    framing = undefined
    travel(420,{...camera(),center:point},true)
    return true
  }
  function reframe(padding = false) {
    if (flat) flat.refit = true
    const resume = flight
    if (padding) {
      adjusting = !!resume || !!framing
      try { map.setPadding(props().insets) }
      finally { adjusting = false }
    }
    if (switching) return
    if (resume) travel(resume.end-performance.now(),resume.to,resume.following)
    else if (framing) travel(0)
  }
  function project(point:Point) {
    const copy = !factor && map.getRenderWorldCopies() ? Math.round((map.getCenter().lng-point.lng)/360) : 0
    const p = map.project([point.lng+copy*360,point.lat])
    const visible = !switching && p.x >= 0 && p.x <= container.clientWidth && p.y >= 0 && p.y <= container.clientHeight &&
      (factor === 0 || map.unproject(p).distanceTo(LngLat.convert(point)) < 100)
    return {x:p.x,y:p.y,visible}
  }
  map.on('zoom',updateProjection)
  map.on('moveend',()=>{
    // Also clear temporary wrapping when a morph interrupts the pan, before
    // the flat camera and its copy setting are saved for the return trip.
    if (!suspended && flight?.following && map.getRenderWorldCopies() && !needsCopies(camera()))
      map.setRenderWorldCopies(false)
    if (!adjusting) flight = undefined
    if (!suspended && !switching && !adjusting) trimCopies()
  })
  map.on('movestart',e => {if (e.originalEvent) framing = undefined})
  return {
    move, focus, reveal, camera, morph, world, stop, project,reframe,
    suspend() {
      afterMorph = undefined
      suspended = true
      cancelAnimationFrame(frame)
      switching = false
      flight = undefined
      map.stop()
    },
    restore() {
      suspended = false
      progress = Number(target==='globe')
      factor = -1
      updateProjection()
      reframe(true)
      trimCopies()
    },
    adjusting:()=>adjusting,
    switching:()=>switching,
    fit(points:Point[]) {
      const box = pointBounds(points)
      if (box) fitBox(box,14,550)
    },
    focusCountry(region:string,part?:string) {
      const box = regionBounds(region,part)
      if (box) fitBox(box,region === 'VA' ? 14 : 12,650)
    },
    dispose() { cancelAnimationFrame(frame) }
  }
}
