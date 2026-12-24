import type * as GeoJSON from 'geojson'
import { useEffect, useState } from 'react'
import type { AtlasMapProps } from '../../shared/map.ts'
import type { Point } from '../../shared/model.ts'
import { pinColors, pinPaths } from './images.ts'
import worldUrl from '../../assets/geo/world.geojson?url'
import { mapMessages } from './messages.ts'
import { resources } from './language.ts'

function xy([lng,lat]:number[]) { return [720+lng*4,360-lat*4] }
function transform({lng,lat}:Point) { return 'translate('+xy([lng,lat]).join(' ')+')' }

export function StaticMap({tokens:t,selected,visited,visitedColors,pins,onEvent,language}:AtlasMapProps) {
  const text = mapMessages(language)
  const [shapes,setShapes] = useState<{region:string,part:string,d:string}[]>([])
  useEffect(() => {
    const controller = new AbortController()
    void fetch(worldUrl,{signal:controller.signal}).then(r=>r.json()).then((world:GeoJSON.FeatureCollection<GeoJSON.Polygon>)=>{
      setShapes(world.features.map(f=>({part:f.properties!.part,region:f.properties!.region,
        d:f.geometry.coordinates.map(ring=>'M'+ring.map(p=>xy(p).join(',')).join('L')+'Z').join('')})))
    }).catch(err=>{if (!controller.signal.aborted) console.error(err)})
    return ()=>controller.abort()
  },[])
  return <div style={{position:'relative',height:'100%',background:t.sea}}>
    <svg width="100%" height="100%" viewBox="0 0 1440 720" role="img" aria-label={text.staticTitle}>
      {shapes.map(({part,region,d})=><path key={part} d={d} fillRule="evenodd"
        fill={visited.includes(region) ? `color-mix(in srgb, ${visitedColors?.[region] ?? t.visited} 27%, ${t.land})` : t.land}
        stroke={region && region === selected.region ? t.focus : t.border} strokeWidth={0.75}/>)}
      {pins.map(pin=><g key={pin.key} transform={transform(pin.point)}
        onClick={()=>onEvent({type:'pin',pinKey:pin.key})}>
        <title>{pin.label}</title>
        {selected.pinKey === pin.key && <circle r={12} fill="none" stroke={t.focus} strokeWidth={2}/>}
        <path d={pinPaths[pin.kind]} fill={pin.color ?? pinColors(t)[pin.kind]} stroke={t.halo} strokeWidth={1.5}/>
      </g>)}
    </svg>
    <a href="https://www.naturalearthdata.com/" aria-label={resources(language)?.credit('Natural Earth')}
      target="_blank" rel="noopener" style={{position:'absolute',right:0,bottom:0,
      color:t.label,background:t.halo,padding:4,fontSize:12}}>Natural Earth</a>
  </div>
}
