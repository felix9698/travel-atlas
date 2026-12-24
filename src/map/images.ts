import type { Map as GLMap } from 'maplibre-gl'
import type { MapEvent, MapPin, MapTokens } from '../../shared/map.ts'
import { pinIcon } from './pins.ts'

export const pinPaths = {
  visit:'M-6,0a6,6 0 1,0 12,0a6,6 0 1,0 -12,0Z',
  transit:'M0,-8L8,0L0,8L-8,0Z',
  plan:'M0,-8L8,6H-8Z',
  wish:'M0,-9L2.6,-3L9,-2.6L4,1.8L5.5,8L0,4.5L-5.5,8L-4,1.8L-9,-2.6L-2.6,-3Z'
}

export function pinColors(t:MapTokens) {
  return {visit:t.pin,transit:t.transit ?? t.label,plan:t.planned,
    wish:t.wish ?? `color-mix(in oklch, ${t.planned} 48%, ${t.route})`}
}

function icon(pin:MapPin,t:MapTokens,photo?:ImageBitmap) {
  const canvas = document.createElement('canvas')
  const width = pin.thumbnailUrl ? 60 : 24, height = pin.thumbnailUrl ? 72 : 24
  canvas.width = width*2
  canvas.height = height*2
  const c = canvas.getContext('2d',{willReadFrequently:true})!
  c.scale(2,2)
  c.translate(width/2,height-12)
  c.lineJoin = 'round'
  const color = pin.color ?? pinColors(t)[pin.kind]
  if (photo) {
    const drop = new Path2D('M0 0 C-4 -3 -23 -17 -23 -30 A23 23 0 1 1 23 -30 C23 -17 4 -3 0 0 Z')
    c.save()
    c.shadowColor = 'rgba(14,10,55,.45)'
    c.shadowBlur = 10
    c.shadowOffsetY = 5
    c.fillStyle = color
    c.fill(drop)
    c.restore()
    c.save()
    c.beginPath()
    c.arc(0,-30,19.5,0,Math.PI*2)
    c.clip()
    const side = Math.min(photo.width,photo.height)
    c.drawImage(photo,(photo.width-side)/2,(photo.height-side)/2,side,side,-20,-50,40,40)
    const sheen = c.createRadialGradient(-9,-40,0,-9,-40,13)
    sheen.addColorStop(0,'rgba(255,255,255,.85)')
    sheen.addColorStop(1,'rgba(255,255,255,0)')
    c.fillStyle = sheen
    c.fillRect(-20,-50,40,40)
    c.restore()
    c.strokeStyle = 'rgba(255,255,255,.55)'
    c.lineWidth = 0.9
    c.stroke(drop)
    if (pin.kind === 'visit') return c.getImageData(0,0,canvas.width,canvas.height)
    c.translate(-16,-44)
    c.scale(0.87,0.87)
  }
  const path = new Path2D(pinPaths[pin.kind])
  c.strokeStyle = t.halo
  c.lineWidth = 3.5
  c.stroke(path)
  c.fillStyle = color
  c.fill(path)
  if (pin.kind === 'transit') {
    c.fillStyle = t.halo
    c.fillRect(-2,-2,4,4)
  }
  return c.getImageData(0,0,canvas.width,canvas.height)
}

async function loadPhoto(src:string,signal:AbortSignal,retry:boolean) {
  const url = new URL(src,location.href)
  if (url.origin !== location.origin) throw new Error('Local thumbnails only')
  const response = await fetch(url,{signal,mode:'same-origin',redirect:'error',cache:retry?'reload':'default'})
  if (!response.ok) throw new Error('Thumbnail unavailable')
  // Decode near the sprite size before compositing. Drawing the source at
  // full resolution makes getImageData wait for a GPU readback on Edge.
  const raw = await createImageBitmap(await response.blob())
  const side = Math.min(raw.width,raw.height)
  if (side<=112) return raw
  try {
    return await createImageBitmap(raw,Math.floor((raw.width-side)/2),Math.floor((raw.height-side)/2),
      side,side,{resizeWidth:112,resizeHeight:112,resizeQuality:'medium'})
  } finally { raw.close() }
}

// Reserve a same-sized point in the sprite atlas first. updateImage replaces
// its pixels without changing the GeoJSON, cluster IDs or symbol placement.
export function pinImages(map:GLMap,pins:MapPin[],tokens:MapTokens,emit:(event:MapEvent)=>void) {
  const sprites = new Map<string,MapPin>()
  const registered = new Set<string>()
  // Reuse point pixels for matching photo placeholders as tiles arrive.
  const points = new Map<string,ImageData>()
  function placeholder(pin:MapPin) {
    const key = [pin.kind,pin.color,!!pin.thumbnailUrl].join('/')
    let image = points.get(key)
    if (!image) { image = icon(pin,tokens); points.set(key,image) }
    return image
  }
  // A single URL can supply pins of different colours and shapes. Retain
  // failures across filter/theme changes until the app repairs the derivative.
  const byUrl = new Map<string,string[]>()
  const failed = new Set<string>()
  const inFlight = new Map<string,AbortController>()
  const retries = new Set<string>()
  const pending = new Set<string>()
  const loaded = new Set<string>()
  let photos = 0, dirty = true, paused = false
  function sync(next:MapPin[],theme:MapTokens) {
    paused = false
    pending.clear()
    byUrl.clear()
    points.clear()
    const previous = new Map(sprites)
    const oldColors = pinColors(tokens), colors = pinColors(theme)
    tokens = theme
    sprites.clear()
    dirty = true
    photos = 0
    next.forEach(pin=>{
      const id = pinIcon(pin)
      sprites.set(id,pin)
      if (pin.thumbnailUrl) {
        const ids = byUrl.get(pin.thumbnailUrl) ?? []
        ids.push(id)
        byUrl.set(pin.thumbnailUrl,ids)
        photos++
      }
    })
    for (const [url,controller] of inFlight) if (!byUrl.has(url)) {
      controller.abort()
      inFlight.delete(url)
    }
    for (const id of registered) {
      const pin = sprites.get(id)
      const old = previous.get(id)!
      if (!map.hasImage(id)) {
        registered.delete(id)
        if (old.thumbnailUrl) loaded.delete(old.key)
        continue
      }
      if (pin && old.kind===pin.kind && old.thumbnailUrl===pin.thumbnailUrl &&
          (old.color ?? oldColors[old.kind])===(pin.color ?? colors[pin.kind])) continue
      if (old.thumbnailUrl) loaded.delete(old.key)
      if (pin) map.updateImage(id,placeholder(pin))
      else { map.removeImage(id); registered.delete(id) }
    }
  }
  sync(pins,tokens)
  map.setMissingStyleImageResolver(id=>{
    const pin = sprites.get(id)
    if (!pin || map.hasImage(id)) return
    map.addImage(id,placeholder(pin),{pixelRatio:2})
    registered.add(id)
  })
  async function request(url:string,retry:boolean,signal:AbortSignal) {
    let photo:ImageBitmap | undefined
    try {
      photo = await loadPhoto(url,signal,retry)
      if (signal.aborted) return
      const pixels = new Map<string,ImageData>()
      for (const id of byUrl.get(url) ?? []) {
        if (!registered.has(id)) continue
        const pin = sprites.get(id)!
        const key = pin.kind+'/'+(pin.color ?? '')
        let image = pixels.get(key)
        if (!image) { image = icon(pin,tokens,photo); pixels.set(key,image) }
        map.updateImage(id,image)
        loaded.add(pin.key)
      }
      map.triggerRepaint()
    } catch {
      if (signal.aborted || failed.has(url)) return
      failed.add(url)
      emit({type:'thumbnailError',pinKey:sprites.get(byUrl.get(url)![0])!.key,url})
    } finally {
      photo?.close()
      if (!signal.aborted) inFlight.delete(url)
      drain()
    }
  }
  function drain() {
    while ((retries.size || pending.size) && inFlight.size<4 && !paused) {
      const retry = retries.size>0
      const url = (retry ? retries : pending).values().next().value!
      if (inFlight.has(url)) return // synchronous retry from thumbnailError
      retries.delete(url)
      pending.delete(url)
      if (!byUrl.has(url)) continue
      const controller = new AbortController()
      inFlight.set(url,controller)
      void request(url,retry,controller.signal)
    }
  }
  function suspend() {
    paused = true
    pending.clear()
    for (const [url,controller] of inFlight) { controller.abort(); retries.add(url) }
    inFlight.clear()
  }
  return {
    sync,suspend,
    retry(url:string) {
      const missing = failed.delete(url)
      if (!byUrl.has(url) || (!missing && inFlight.has(url))) return
      retries.add(url)
      drain()
    },
    hasPhoto:(key:string)=>loaded.has(key),
    changed() { dirty = true },
    visible() {
      if (!dirty || loaded.size === photos) return
      dirty = false
      pending.clear()
      for (const feature of map.queryRenderedFeatures({layers:['pins'],filter:['==','photo',true]})) {
        const id = feature.properties.icon
        const pin = sprites.get(id)
        const url = pin?.thumbnailUrl
        if (url && registered.has(id) && !loaded.has(pin.key) && !failed.has(url) && !inFlight.has(url)) pending.add(url)
      }
      drain()
    },
    dispose() { suspend(); retries.clear(); map.setMissingStyleImageResolver(null) }
  }
}
