import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { GPUInitializationError, Map as GLMap, setWorkerUrl, type ExpressionSpecification, type GeoJSONSource, type MapMouseEvent } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import type { AtlasMapHandle, AtlasMapProps, MapEvent } from '../../shared/map.ts'
import type { Language } from '../../shared/model.ts'
import { edgeFade } from './edges.ts'
import { navigation } from './navigation.ts'
import { atlasLayers, atlasStyle, localLabels, type LocalLabels } from './style.ts'
import { empty } from './geo.ts'
import { mapMessages } from './messages.ts'
import { resources } from './language.ts'
import { pinImages } from './images.ts'
import { cameraController } from './camera.ts'
import { clusters, pinIndex, pinRadius, type Target } from './pins.ts'
import { detailController, detailLayers, type Status, type StatusMessage } from './detail.ts'
import { routeData } from './route.ts'
import { mapEffects, pointData } from './effects.ts'
import { StaticMap } from './StaticMap.tsx'

setWorkerUrl(workerUrl)
const previewSphere = 1e-7

function createAtlas(container:HTMLDivElement, initial:AtlasMapProps, fallback:()=>void) {
  let props = initial
  const emit = (e:MapEvent) => props.onEvent(e)
  const start = pinIndex(initial.pins)
  const map = new GLMap({
    container,style:atlasStyle(props.tokens,start.data,props.language),attributionControl:{compact:false},
    renderWorldCopies:false,zoom:1,center:[0,15],minZoom:0,maxZoom:17,fadeDuration:0,
    dragPan:props.reduceMotion ? {maxSpeed:0} : true,
    doubleClickZoom:false,locale:{'Map.Title':mapMessages(props.language).title}
  })
  // MapLibre replaces the attribution markup when the detail source changes.
  // Keep the original links and names, including those supplied by TileJSON.
  const credits = container.querySelector('.maplibregl-ctrl-attrib-inner')
  const toggle = container.querySelector<HTMLElement>('.maplibregl-ctrl-attrib-button')
  const defaultToggle = toggle?.title
  function openCreditsSeparately() {
    const words = resources(props.language)
    if (toggle && defaultToggle) {
      toggle.title = words?.attribution ?? defaultToggle
      toggle.setAttribute('aria-label',toggle.title)
    }
    for (const link of credits?.querySelectorAll<HTMLAnchorElement>('a[href]') ?? []) {
      link.target = '_blank'
      link.relList.add('noopener')
      if (words) link.setAttribute('aria-label',words.credit(link.textContent ?? ''))
      else link.removeAttribute('aria-label')
    }
  }
  const creditUpdates = new MutationObserver(openCreditsSeparately)
  if (credits) {
    openCreditsSeparately()
    creditUpdates.observe(credits,{childList:true})
  }
  let ready = false, lastStatus:Status | undefined, input = 0
  let lastMessage:StatusMessage|undefined, notice:HTMLDivElement|undefined
  let warm = false, idleRequest = 0
  let lost = false, recovery = 0, started = false, disposed = false
  let dirty = true, request = 0, lastMarker = ''
  let movement:'input'|'command'|undefined
  const anchors = {anchor:'',compareAnchor:''}
  let marker:Target | undefined, comparison:Target | undefined
  const source = (id:string) => map.getSource(id) as GeoJSONSource
  const groups = clusters(map,start,emit)
  const images = pinImages(map,initial.pins,initial.tokens,emit)
  const detail = detailController(map,()=>props,(state,key)=>{
    if ((state === lastStatus && key===lastMessage) || lastStatus==='localError') return
    lastStatus = state
    lastMessage = key
    const text = mapMessages(props.language)
    if (state==='localError') {
      notice = document.createElement('div')
      notice.setAttribute('role','alert')
      notice.style.cssText = 'position:absolute;top:15%;left:50%;transform:translateX(-50%);padding:8px 14px;border-radius:10px;pointer-events:none'
      notice.style.background = props.tokens.halo
      notice.style.color = props.tokens.label
      notice.textContent = text.localError
      container.append(notice)
    }
    emit({type:'status',state,message:key && text[key]})
  })
  function cameraEvent(event:MapEvent) {
    if (event.type==='cameraStart') {
      if (movement) return
      movement = event.userInitiated ? 'input' : 'command'
    } else if (event.type==='cameraIdle') movement = undefined
    emit(event)
  }
  const camera = cameraController(map,()=>props,cameraEvent,()=>{
    detail.suspend()
    effects.sync()
  },()=>{
    dirty = true
    images.changed()
    detail.sync()
    effects.sync()
  })
  const effects = mapEffects(map,()=>props,camera.switching)
  const nav = navigation(map,groups,camera.project,images.hasPhoto,()=>ready && !props.pickPoint && !camera.switching(),emit)
  nav.translate(props.language)
  // Keep the unmodified Korean collection supplied by MapLibre's URL worker.
  // A language change never refetches it or rewrites user pin or route data.
  let original:LocalLabels|undefined
  let labelLanguage:Language = 'ko'
  function translateLabels() {
    const language = props.language ?? 'ko'
    if (!original || labelLanguage===language) return
    labelLanguage = language
    void source('labels').setData(localLabels(original,language))
  }
  map.on('sourcedata',e=>{
    if (e.sourceId!=='labels' || original || e.sourceDataType!=='metadata') return
    const labels = source('labels')
    void labels.getData().then(data=>{
      if (disposed || lost || original || source('labels')!==labels) return
      original = data as LocalLabels
      translateLabels()
    })
  })
  function translate() {
    nav.translate(props.language)
    openCreditsSeparately()
    const text = mapMessages(props.language)
    if (notice) notice.textContent = text.localError
    if (lastStatus && lastMessage) emit({type:'status',state:lastStatus,message:text[lastMessage]})
    if (failures>=2 && lastStatus!=='localError') emit({type:'status',state:'error',message:text.symbolError})
    translateLabels()
    for (const layer of [...atlasLayers(props.tokens,props.language),...detailLayers(props.tokens,props.language)]) {
      if (layer.type!=='symbol' || !layer.layout?.['text-field'] || !map.getLayer(layer.id)) continue
      for (const name of ['text-font','text-field'] as const) map.setLayoutProperty(layer.id,name,layer.layout[name])
    }
  }
  function paint() {
    for (const layer of [...atlasLayers(props.tokens),...detailLayers(props.tokens)]) {
      if (!map.getLayer(layer.id)) continue
      for (const [name,value] of Object.entries(layer.paint ?? {}))
        map.setPaintProperty(layer.id,name as Parameters<GLMap['setPaintProperty']>[1],value)
    }
    detail.paint()
  }
  function selection() {
    map.setFilter('region-focus',['==','region',props.selected.region ?? ''])
    map.setFilter('micro-mark',['in',['get','region'],['literal',props.visited]])
    const t = props.tokens
    const colors = props.visitedColors ?? {}
    const color:ExpressionSpecification = ['coalesce',['get',['get','region'],['literal',colors]],t.visited]
    map.setPaintProperty('visited','fill-color',color)
    map.setPaintProperty('micro-mark','circle-color',color)
    for (const id of ['visited-glow','visited-edge']) {
      map.setFilter(id,['in',['get','region'],['literal',props.visited]])
      map.setPaintProperty(id,'line-color',color)
    }
    map.setPaintProperty('labels','text-color',['case',['in',['get','region'],['literal',props.visited]],
      t.visitedLabel ?? t.label,t.label])
    detail.focus()
    effects.visited()
  }
  function route(reset:boolean) {
    const progress = !props.reduceMotion && props.routeProgress
    const index = progress ? Math.max(0,Math.trunc(progress.index)) : props.route.length
    if (reset) void source('route').setData(routeData(props.route.slice(0,index)))
    void source('segment').setData(progress && props.route[index] ? routeData([props.route[index]],progress.fraction) : empty)
  }

  // Source tiles change when crossing a cluster zoom or panning into new data.
  // A render can include many tile events. Resolve the selected target only once.
  async function resolveMarker() {
    const token = ++request
    const {selected:{pinKey:key},breathePinKey:pulse,comparePinKey:other} = props
    const primary = key ? groups.locate(key) : undefined
    const secondary = other === key ? primary : other ? groups.locate(other) : undefined
    const [selected,compared,breathing] = await Promise.all([primary,secondary,
      pulse===key ? primary : pulse===other ? secondary : pulse ? groups.locate(pulse) : undefined])
    if (!ready || token !== request) return
    const changed = marker?.point !== selected?.point || comparison?.point !== compared?.point
    if ((!selected && key && groups.pin(key) || !compared && other && groups.pin(other)) &&
        !map.isSourceLoaded('pins')) return
    marker = selected
    comparison = compared
    const point = marker?.point
    const count = marker?.cluster?.count ?? 1
    const radius = count>1 ? pinRadius(undefined,count,false)+3 : 12
    const id = point ? [point.lng,point.lat,radius].join('/') : ''
    if (id !== lastMarker) {
      lastMarker = id
      void source('selected').setData(pointData(point,radius))
    }
    effects.breathe(breathing?.point)
    if (changed) map.triggerRepaint()
  }
  function invalidate(prev?:AtlasMapProps) {
    ++request
    dirty = true
    if (prev?.selected.pinKey!==props.selected.pinKey) { anchors.anchor=''; marker=undefined }
    if (prev?.comparePinKey!==props.comparePinKey) { anchors.compareAnchor=''; comparison=undefined }
    map.triggerRepaint()
  }
  function sendAnchor(type:'anchor'|'compareAnchor',key:string|undefined,target:Target|undefined) {
    if (!key || (!target && groups.pin(key) && !map.isSourceLoaded('pins'))) return
    const pos = target ? camera.project(target.point) : {x:0,y:0,visible:false}
    const clustered = !!target?.cluster
    const radius = pinRadius(groups.pin(key),target?.cluster?.count ?? 1,images.hasPhoto(key))
    const next = [key,clustered,radius,pos.visible,pos.visible && pos.x.toFixed(2),pos.visible && pos.y.toFixed(2)].join('/')
    if (anchors[type] !== next) {
      anchors[type] = next
      emit({type,pinKey:key,clustered,radius,...pos})
    }
  }
  // MapLibre 6.23.1 has no draw-error event. Isolate the symbol pass on
  // this painter only. Leave the shared dispatch table and other layers alone.
  const drawSymbols = map.painter.drawFunctions.symbol
  let symbolFailed = false, failures = 0
  function guardSymbols() {
    symbolFailed = false
    failures = 0
    map.painter.drawFunctions = {...map.painter.drawFunctions,
      symbol(...args) {
        try { drawSymbols(...args) }
        catch (error) {
          if (!symbolFailed && failures<2) console.error(error)
          symbolFailed = true
        }
      }
    }
  }
  guardSymbols()
  map.on('webglcontextrestored',guardSymbols)
  function render() {
    // Several symbol layers can fail in one frame. Count frames, not layers.
    if (symbolFailed) {
      symbolFailed = false
      if (++failures===1) map.triggerRepaint()
      else if (failures===2 && lastStatus!=='localError')
        emit({type:'status',state:'error',message:mapMessages(props.language).symbolError})
    } else if (failures) {
      if (failures>=2 && lastStatus && lastStatus!=='localError' && lastStatus!=='error')
        emit({type:'status',state:lastStatus})
      failures = 0
    }
    // At subpixel curvature the shader still draws a flat map but project()
    // already uses the globe camera. Never publish its provisional coordinates.
    if (!ready || map.getGlobalState().sphere===previewSphere) return
    if (!warm && !idleRequest && props.pins.length > 1 && canPrepare()) prepareGlobe()
    if (dirty) { dirty = false; void resolveMarker() }
    sendAnchor('anchor',props.selected.pinKey,marker)
    sendAnchor('compareAnchor',props.comparePinKey,comparison)
  }
  function syncPins() {
    nav.reset()
    invalidate(props)
    if (groups.reset(props.pins)) props.onClusterInvalidated?.()
  }
  function interrupt() {
    if (!ready) return
    ++input
    effects.stop()
    camera.stop()
  }
  const handle:AtlasMapHandle = {
    world:()=>{if (ready) camera.world()},
    move:(to,ms)=>{if (ready) camera.move(to,ms)},
    focus:(point,minZoom)=>{if (ready) camera.focus(point,minZoom)},
    reveal:point=>ready && camera.reveal(point),
    fit:points=>{if (ready) camera.fit(points)},
    focusCountry:(code,part)=>{if (ready) camera.focusCountry(code,part)},
    focusPin(key) {
      const pin = groups.pin(key)
      if (ready && pin) camera.focus(pin.point,9,550)
    },
    morph:projection=>{if (ready) camera.morph(projection)},stop:interrupt,
    expand(handle) {
      const version = input
      void groups.expand(handle,(point,zoom)=>{
        if (ready && input === version) camera.move({...camera.camera(),center:point,zoom},480)
      })
    },
    members:groups.members, openCluster:key=>{if (ready) void groups.open(key)},
    celebrateRegion:region=>{if (ready) void effects.celebrate(region)},
    ripple(key) {
      if (!ready) return
      const version = input
      void groups.locate(key).then(target=>{
        const point = target?.point ?? groups.pin(key)?.point
        if (point && ready && input === version) effects.wave(point)
      })
    },
    retryDetail:()=>detail.sync(true),
    retryThumbnail:images.retry
  }
  function motion() {
    map.dragPan.enable(props.reduceMotion ? {maxSpeed:0} : true)
    if (props.reduceMotion) map.scrollZoom.disable()
    else map.scrollZoom.enable()
  }
  map.on('webglcontextlost',()=>{
    if (disposed) return
    lost = true
    cancelTap()
    cancelIdleCallback(idleRequest)
    idleRequest = 0
    warm = false
    ready = false
    input++
    request++
    clearTimeout(recovery)
    recovery = window.setTimeout(fallback,5000)
    camera.suspend()
    effects.suspend()
    nav.suspend()
    images.suspend()
    detail.lost()
    if (groups.reset()) props.onClusterInvalidated?.()
  })
  // MapLibre reconstructs the style asynchronously on the same canvas.
  // Until style.load, React updates only replace the latest props snapshot.
  map.on('style.load',()=>{
    if (!lost || disposed) return
    try {
      if (map.getLayer('world-fonts')) map.removeLayer('world-fonts')
      clearPreview()
      if (!map.getLayer('edge-fade')) map.addLayer(edgeFade(map),'land')
      detail.restore()
      translate()
      effects.restore()
      images.sync(props.pins,props.tokens)
      marker = comparison = undefined
      lastMarker = ''
      anchors.anchor = anchors.compareAnchor = ''
      void source('keyboard').setData(empty)
      void source('selected').setData(empty)
      syncPins()
      motion()
      paint()
      selection()
      route(true)
      camera.restore()
      if (!started) camera.world(0)
      lost = false
      ready = true
      movement = undefined
      camera.morph(props.projection)
      if (!camera.switching()) detail.sync()
      effects.sync()
      clearTimeout(recovery)
      if (!started) emit({type:'ready',camera:camera.camera()})
      else if (!camera.switching()) cameraEvent({type:'cameraIdle',camera:camera.camera(),userInitiated:false})
      started = true
    } catch { fallback() }
  })
  // The initial globe pass often has no data yet. Once the first populated
  // pin tiles have rendered, prime their shader variants too. Use only the
  // existing GL context and local grid, never request city tiles here.
  function canPrepare() {
    return ready && props.projection==='mercator' && !camera.switching() && !map.isMoving() &&
      map.getZoom()<4 && !map.getGlobalState().sphere && map.isSourceLoaded('pins')
  }
  function clearPreview() {
    for (const id of ['prime-depth','prime-road','prime-border','prime-rail']) if (map.getLayer(id)) map.removeLayer(id)
  }
  function prepareGlobe() {
    idleRequest = requestIdleCallback(()=>{
      idleRequest = 0
      if (!canPrepare() || props.pins.length<2) return
      warm = true
      // A 3D layer followed by a visible layer activates the globe depth pass.
      // Transparent lines match the city's data-driven road and border shaders.
      map.addLayer({id:'prime-depth',type:'fill-extrusion',source:'grid',layout:{visibility:'none'}})
      map.addLayer({id:'prime-road',type:'line',source:'grid',paint:{
        'line-color':'transparent','line-opacity':['case',['has','brunnel'],0.45,1]}})
      map.addLayer({id:'prime-border',type:'line',source:'grid',paint:{
        'line-color':'transparent','line-width':['case',['has','admin_level'],1.7,0.7]}})
      map.addLayer({id:'prime-rail',type:'line',source:'grid',paint:{
        'line-color':'transparent','line-dasharray':[3,2]}})
      // Let the worker finish the grid layout in Mercator before switching.
      function prime() {
        if (!ready || !warm) return
        if (!map.isSourceLoaded('grid')) { map.once('render',prime); return }
        if (!canPrepare()) { clearPreview(); warm = false; return }
        map.removeLayer('prime-rail')
        map.setGlobalStateProperty('sphere',previewSphere)
        map.once('render',()=>{
          if (!ready || !warm) return
          if (map.getGlobalState().sphere===previewSphere) map.setGlobalStateProperty('sphere',0)
          clearPreview()
        })
      }
      map.once('render',prime)
    })
  }
  map.on('idle',()=>{if (ready && !camera.switching()) images.visible()})
  map.on('load',()=>{
    if (lost || started) return
    // Glyphs stay cached after this one-off layer is removed. Avoid placing
    // invisible symbols on every later draw, including every timeline frame.
    map.removeLayer('world-fonts')
    map.addLayer(edgeFade(map),'land')
    map.setPadding(props.insets)
    camera.world(0)
    selection()
    route(true)
    // First use compiles a separate GPU program for each globe layer. Prime
    // those variants once at subpixel curvature, before accepting commands.
    map.once('idle',()=>{
      if (lost || started) return
      map.setGlobalStateProperty('sphere',previewSphere)
      map.once('render',()=>{
        if (lost || started) return
        map.setGlobalStateProperty('sphere',0)
        map.once('render',()=>{
          if (lost || started) return
          if (initial.pins !== props.pins || initial.tokens !== props.tokens) images.sync(props.pins,props.tokens)
          if (initial.pins !== props.pins) syncPins()
          if (initial.tokens !== props.tokens) paint()
          if (initial.language !== props.language) translate()
          map.setPadding(props.insets)
          camera.reframe()
          selection()
          route(true)
          motion()
          started = ready = true
          camera.morph(props.projection)
          detail.sync()
          effects.sync()
          emit({type:'ready',camera:camera.camera()})
        })
      })
    })
  })
  map.on('render',render)
  map.on('sourcedata',e=>{if (e.sourceId === 'pins') { dirty = true; images.changed() }})
  map.on('movestart',e=>{
    if (!ready || camera.switching() || camera.adjusting()) return
    effects.sync()
    // A lone wheel tick is dispatched after MapLibre's 40 ms classification
    // delay without originalEvent. Its handler is active only at the start.
    cameraEvent({type:'cameraStart',camera:camera.camera(),userInitiated:!!e.originalEvent || map.scrollZoom.isActive()})
  })
  map.on('zoom',()=>{if (ready && !camera.switching()) detail.sync()})
  map.on('moveend',e=>{
    if (!ready || camera.switching() || camera.adjusting()) return
    dirty = true
    images.changed()
    effects.sync()
    cameraEvent({type:'cameraIdle',camera:camera.camera(),userInitiated:movement==='input' || !!e.originalEvent})
  })
  let held = false, hold = 0
  function cancelHold() { clearTimeout(hold) }
  function hit(e:MapMouseEvent,list:boolean) {
    if (!ready) return
    const point = {lng:e.lngLat.wrap().lng,lat:e.lngLat.lat}
    const {x,y} = e.point
    if (map.project(e.lngLat).dist(e.point)>2) return
    const features = map.queryRenderedFeatures(e.point,{layers:['pins','clusters','land']})
    if (!props.pickPoint) {
      const pin = features.find(f=>f.layer.id === 'pins')
      if (pin) {
        if (!list) emit({type:'pin',pinKey:pin.properties.key})
        return
      }
      const group = features.find(f=>f.layer.id === 'clusters')
      if (group) {
        if (list) held = true
        groups.click(group,list)
        return
      }
    }
    if (list) return
    const micro = map.queryRenderedFeatures([[x-4,y-4],[x+4,y+4]],{layers:map.getZoom()>=3 ? ['micro','micro-mark'] : ['micro-mark']})[0]
    const country = (micro ?? features.find(f=>f.layer.id === 'land'))?.properties
    const region:string|undefined = country?.region
    if (!props.pickPoint && region) emit({type:'region',region,part:country!.part,point})
    else emit({type:'point',point,region})
  }
  map.on('mousedown',e=>{
    held = false
    if (e.originalEvent.button === 0) hold = window.setTimeout(()=>hit(e,true),510)
  })
  map.on('dragstart',cancelHold)
  map.on('mouseup',cancelHold)
  map.on('mouseout',cancelHold)
  // Edge sends a click for each touch. Hold the first hit briefly so a
  // double tap on a country zooms without also starting a country flight.
  let tap:MapMouseEvent|undefined, tapTimer = 0
  function cancelTap() { clearTimeout(tapTimer); tap = undefined }
  map.on('movestart',cancelTap)
  map.on('click',e=>{
    const first = tap
    cancelTap()
    if (!ready || held) { held = false; return }
    const input = e.originalEvent
    if (!(input instanceof PointerEvent && input.pointerType==='touch')) {
      if (input.detail<=1) hit(e,false)
    } else if (first && first.point.dist(e.point)<30) {
      map.zoomTo(map.getZoom()+1,{around:e.lngLat,duration:props.reduceMotion ? 0 : 300},{originalEvent:input})
    } else {
      tap = e
      tapTimer = window.setTimeout(()=>{ tap = undefined; hit(e,false) },300)
    }
  })
  map.on('contextmenu',e=>{e.preventDefault();hit(e,true)})
  const canvas = map.getCanvasContainer()
  function navigationKey(e:KeyboardEvent) {
    if (!ready || !/^(Arrow.+|[-+=])$/.test(e.key) || e.ctrlKey || e.altKey || e.metaKey) return
    interrupt()
    if (!props.reduceMotion) return
    e.preventDefault()
    e.stopPropagation()
    const x = Number(e.key==='ArrowRight')-Number(e.key==='ArrowLeft')
    const y = Number(e.key==='ArrowDown')-Number(e.key==='ArrowUp')
    const event = {originalEvent:e}
    if (!x && !y) map.zoomTo(map.getZoom()+(e.key==='-' ? -1 : 1)*(e.shiftKey ? 2 : 1),{duration:0},event)
    else if (e.shiftKey) map.jumpTo({bearing:map.getBearing()+x*15,pitch:map.getPitch()-y*10},event)
    else map.panBy([100*x,100*y],{duration:0},event)
  }
  function wheel(e:WheelEvent) {
    interrupt()
    if (!ready || !props.reduceMotion || !e.deltaY) return
    e.preventDefault()
    const rect = canvas.getBoundingClientRect()
    const around = map.unproject([e.clientX-rect.left,e.clientY-rect.top])
    const delta = e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?rect.height:1)
    map.zoomTo(map.getZoom()-Math.max(-1,Math.min(1,delta/450)),{around,duration:0},{originalEvent:e})
  }
  canvas.addEventListener('keydown',navigationKey,true)
  canvas.addEventListener('pointerdown',interrupt,true)
  canvas.addEventListener('wheel',wheel,{capture:true,passive:false})
  function reconnect() { if (ready && !props.offline && lastStatus === 'error') detail.sync(true) }
  window.addEventListener('online',reconnect)
  map.on('resize',()=>{if (ready) camera.reframe()})
  return {
    handle,
    sync(next:AtlasMapProps) {
      const prev = props
      props = next
      if (!ready) return
      const newTheme = prev.tokens !== next.tokens && Object.keys({...prev.tokens,...next.tokens}).some(k=>
        k!=='sea' && k!=='background' && prev.tokens[k as keyof typeof next.tokens]!==next.tokens[k as keyof typeof next.tokens])
      if (!newTheme && prev.tokens.sea!==next.tokens.sea) detail.paint()
      if (prev.pins !== next.pins || newTheme) images.sync(next.pins,next.tokens)
      if (prev.pins !== next.pins) syncPins()
      if ((prev.language ?? 'ko')!==(next.language ?? 'ko')) translate()
      if (newTheme) paint()
      if (newTheme || prev.visited !== next.visited || prev.visitedColors !== next.visitedColors ||
          prev.selected.region !== next.selected.region) selection()
      if (prev.pickPoint !== next.pickPoint) nav.reset()
      if (prev.selected.pinKey !== next.selected.pinKey || prev.breathePinKey !== next.breathePinKey ||
          prev.comparePinKey !== next.comparePinKey) invalidate(prev)
      if (prev.offline !== next.offline) detail.sync()
      if (prev.reduceMotion !== next.reduceMotion) {
        motion()
        if (next.reduceMotion) interrupt()
      }
      if (prev.projection !== next.projection) camera.morph(next.projection)
      const reset = prev.route !== next.route || prev.reduceMotion !== next.reduceMotion ||
        (!next.reduceMotion && prev.routeProgress?.index !== next.routeProgress?.index)
      const advance = !next.reduceMotion && prev.routeProgress?.fraction !== next.routeProgress?.fraction
      if ((prev.route.length || next.route.length) && (reset || advance)) route(reset)
      if (Object.keys(next.insets).some(key=>prev.insets[key as keyof typeof next.insets] !== next.insets[key as keyof typeof next.insets])) {
        camera.reframe(true)
      }
      effects.sync()
    },
    dispose() {
      ready = false
      disposed = true
      cancelIdleCallback(idleRequest)
      clearTimeout(recovery)
      cancelHold()
      cancelTap()
      detail.lost()
      camera.dispose()
      effects.dispose()
      images.dispose()
      groups.reset()
      nav.dispose()
      canvas.removeEventListener('keydown',navigationKey,true)
      canvas.removeEventListener('pointerdown',interrupt,true)
      canvas.removeEventListener('wheel',wheel,true)
      window.removeEventListener('online',reconnect)
      creditUpdates.disconnect()
      map.remove()
    }
  }
}

export const AtlasMap = forwardRef<AtlasMapHandle,AtlasMapProps>(function AtlasMap(input,ref) {
  const previous = useRef<Language>('ko')
  const props = !input.language || input.language==='ko' || resources(input.language)
    ? input : {...input,language:previous.current}
  const text = mapMessages(props.language)
  useLayoutEffect(()=>{ previous.current = props.language ?? 'ko' },[props.language])
  const node = useRef<HTMLDivElement>(null)
  const atlas = useRef<ReturnType<typeof createAtlas> | null>(null)
  const [fallback,setFallback] = useState(false)
  useLayoutEffect(()=>{
    if (fallback) return
    try { atlas.current = createAtlas(node.current!,props,()=>setFallback(true)) }
    catch (err) {
      if (!(err instanceof GPUInitializationError)) throw err
      setFallback(true)
      return
    }
    return ()=>{atlas.current?.dispose(); atlas.current = null}
  },[fallback])
  useLayoutEffect(()=>{
    if (fallback) props.onEvent({type:'status',state:'noWebGL',message:text.noWebGL})
  },[fallback,text])
  useImperativeHandle(ref,()=>atlas.current?.handle ?? null!,[fallback])
  useLayoutEffect(()=>{atlas.current?.sync(props)})
  return <div ref={node} lang={props.language==='zh'?'zh-CN':props.language ?? 'ko'}
    aria-label={text.title} style={{width:'100%',height:'100%',background:props.tokens.background}}>
    {fallback && <StaticMap {...props}/>}
  </div>
})
