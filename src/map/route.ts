import type * as GeoJSON from 'geojson'
import type { Point, TravelMode } from '../../shared/model.ts'
import type { RoutePart } from '../../shared/map.ts'

const rad = Math.PI/180
const modes: Record<TravelMode,string> = {
  flight:'항공', rail:'철도', road:'도로', walk:'도보', ship:'선박', other:'기타'
}
type XY = [number,number]
function vector({lng,lat}:Point) {
  const cos = Math.cos(rad*lat)
  return [cos*Math.cos(rad*lng), cos*Math.sin(rad*lng), Math.sin(rad*lat)]
}

// Rotate along an orthonormal basis of the great-circle plane. An antipode
// has no unique arc, so choose a deterministic perpendicular tangent.
function arc(from:Point, to:Point) {
  const a = vector(from), b = vector(to)
  const dot = a.reduce((sum,x,i) => sum+x*b[i],0)
  let tangent = b.map((x,i) => x-dot*a[i])
  const length = Math.hypot(...tangent)
  const angle = Math.atan2(length,dot)
  if (length < 1e-12) tangent = Math.abs(a[2]) > 0.9 ? [0,a[2],-a[1]] : [-a[1],a[0],0]
  const scale = Math.hypot(...tangent)
  function at(t:number): XY {
    if (t === 0) return [from.lng,from.lat]
    if (t === 1) return [to.lng,to.lat]
    const [x,y,z] = a.map((v,i) => v*Math.cos(angle*t)+tangent[i]*Math.sin(angle*t)/scale)
    return [Math.atan2(y,x)/rad,Math.atan2(z,Math.hypot(x,y))/rad]
  }
  return {at,angle}
}

// GeoJSON tiles clamp higher latitudes to the same Mercator edge. Split
// the invisible polar cap rather than joining its entry and exit by a chord.
const limit = 85.05112877
const mercatorY = (lat:number)=>Math.asinh(Math.tan(lat*rad))/rad

export function greatCircle(from:Point,to:Point,fraction = 1): XY[][] {
  const {at,angle} = arc(from,to)
  if (angle < 1e-12 || !(fraction > 0)) return []
  const end = Math.min(1,fraction)
  const steps = Math.ceil(angle*end/rad)
  const lines: XY[][] = []
  let segment:XY[] = []
  function flush() {
    if (segment.length > 1) lines.push(segment)
    segment = []
  }
  function append(next:XY) {
    const prev = segment.at(-1)
    if (prev && Math.abs(next[0]-prev[0]) > 180) {
      const [x,y] = prev
      const seam = x >= 0 ? 180 : -180
      const dx = next[0] + seam*2 - x
      const lat = dx === 0 ? y : y+(next[1]-y)*(seam-x)/dx
      if (x !== seam) segment.push([seam,lat])
      flush()
      segment.push([-seam,lat])
      if (next[0] === -seam && lat === next[1]) return
    }
    segment.push(next)
  }
  function draw(a:number,p:XY,b:number,q:XY) {
    const inside = Math.abs(p[1])<=limit, endInside = Math.abs(q[1])<=limit
    if (!inside && !endInside) { flush(); return }
    if (inside!==endInside) {
      let low = a, high = b
      for (let i=0;i<30;i++) {
        const mid = (low+high)/2
        if ((Math.abs(at(mid)[1])<=limit)===inside) low=mid
        else high=mid
      }
      if (inside) { draw(a,p,low,at(low)); flush() }
      else draw(high,at(high),b,q)
      return
    }
    if (Math.max(Math.abs(p[1]),Math.abs(q[1]))>55 && b-a>1e-10) {
      const dx = Math.abs(p[0]-q[0])
      const dy = Math.abs(mercatorY(q[1])-mercatorY(p[1]))
      // At world zoom 2, two projected degrees correspond to about 11 px.
      if (Math.max(Math.min(dx,360-dx),dy)>2) {
        const m=(a+b)/2, r=at(m)
        draw(a,p,m,r)
        draw(m,r,b,q)
        return
      }
    }
    if (!segment.length) append(p)
    append(q)
  }
  let t = 0, prev = at(0)
  for (let i=1;i<=steps;i++) {
    const next = end*i/steps, point = at(next)
    draw(t,prev,next,point)
    prev=point
    t=next
  }
  flush()
  return lines
}

export function routeData(parts:RoutePart[], fraction = 1): GeoJSON.FeatureCollection {
  const features:GeoJSON.Feature[] = []
  for (const {from,to,kind,mode,color} of parts) {
    const lines = greatCircle(from,to,fraction)
    if (!lines.length) continue
    features.push({ type:'Feature', properties:{kind,color}, geometry:{type:'MultiLineString',coordinates:lines} })
    const label = mode && fraction>=0.5 ? arc(from,to).at(0.5) : undefined
    if (mode && label && Math.abs(label[1])<=limit) features.push({ type:'Feature', properties:{mode:modes[mode],modeId:mode},
      geometry:{type:'Point',coordinates:label} })
  }
  return {type:'FeatureCollection',features}
}
