import type { ExpressionSpecification as Exp, LayerSpecification, Map as GLMap } from 'maplibre-gl'
import type { AtlasMapProps, MapEvent, MapTokens } from '../../shared/map.ts'
import type { Language } from '../../shared/model.ts'
import { mapFonts } from './style.ts'
import { shortNames } from './names.ts'
import { resources } from './language.ts'
import units from '../../assets/geo/units.json' with {type:'json'}

const rank:Exp = ['number',['get','rank'],100]
export function detailNameKeys(language:Language='ko') {
  const hans = language==='zh' ? ['name:zh-Hans','name:zh-hans','name_zh-Hans','name_zh_hans',
    'name:zh-CN','name:zh_cn','name_zh_cn'] : []
  return [...new Set([...hans,'name:'+language,'name_'+language,'name','name:en','name_en'])]
}
const codes:Record<string,string[]> = {GB:['GBR'],FR:['FRA'],RS:['SRB'],PS:['PSX'],PT:['PRT'],PG:['PNG'],BA:['BIH'],BE:['BEL'],AG:['ATG']}
for (const [id,code] of Object.entries(units)) if (code) (codes[code] ??= []).push(id)
const width = (first:number, mid:number, end:number):Exp =>
  ['interpolate',['exponential',1.35],['zoom'],5,first,12,mid,17,end]
const mix = (a:string,b:string,f:number):Exp =>
  ['interpolate',['linear'],f,0,['to-color',a],1,['to-color',b]]

export function detailLayers(t: MapTokens,language:Language='ko'): LayerSpecification[] {
  const cityLand = t.cityLand ?? t.land
  const fonts = mapFonts(language)
  const label = detailNameKeys(language).reduceRight<Exp|string>((fallback,key)=>
    ['case',['!=',['coalesce',['get',key],''],''],['get',key],fallback],'')
  const overrides = language==='ko' ? shortNames : resources(language)?.shortNames
  const countryName:Exp|string = overrides ? ['case',['==',['get','class'],'country'],
    ['coalesce',['get',['to-string',['get','iso_a2']],['literal',overrides]],label],label] : label
  const park = t.park ?? mix(t.land,'#6caf81',0.32)
  function road(id:string,classes:string[],minzoom:number,color:string|Exp,line:Exp):LayerSpecification {
    return {id:'ofm-'+id,type:'line',source:'detail','source-layer':'transportation',minzoom,
      filter:['in','class',...classes],layout:{'line-join':'round','line-cap':'round'},
      paint:{'line-color':color,'line-width':line,
        'line-opacity':['case',['==',['get','brunnel'],'tunnel'],0.45,1]}}
  }
  const main = ['motorway','trunk','primary']
  const text = {'text-color':t.cityLabel ?? t.label,'text-halo-color':t.halo,'text-halo-width':1.4}
  return [
    {id:'ofm-forest',type:'fill',source:'detail','source-layer':'landcover',minzoom:6,
      filter:['in','class','wood','grass'],paint:{'fill-color':park,'fill-opacity':0.62}},
    {id:'ofm-park',type:'fill',source:'detail','source-layer':'park',minzoom:8,
      paint:{'fill-color':park,'fill-opacity':0.82}},
    {id:'ofm-water',type:'fill',source:'detail','source-layer':'water',minzoom:4,paint:{'fill-color':t.water}},
    {id:'ofm-river',type:'line',source:'detail','source-layer':'waterway',minzoom:8,
      paint:{'line-color':t.water,'line-width':width(0.3,1.2,5.5)}},
    {id:'ofm-building',type:'fill',source:'detail','source-layer':'building',minzoom:13,
      paint:{'fill-color':t.building ?? t.border,
        'fill-opacity':['interpolate',['linear'],['zoom'],13,0,14.5,0.52,15.5,0.12]}},
    {id:'ofm-building-3d',type:'fill-extrusion',source:'detail','source-layer':'building',minzoom:14.5,
      paint:{'fill-extrusion-color':t.building ?? t.border,
        'fill-extrusion-height':['number',['get','render_height'],5],
        'fill-extrusion-base':['number',['get','render_min_height'],0],
        'fill-extrusion-opacity':['interpolate',['linear'],['zoom'],14.5,0,15.5,0.85]}},
    road('paths',['path','track','service'],14,mix(cityLand,t.road,0.55),width(0,0.5,2)),
    road('side-casing',['minor','unclassified','residential'],12,
      t.roadCasing ?? mix(cityLand,t.label,0.22),width(0,1.1,6.3)),
    road('minor',['minor','unclassified','residential'],11,mix(cityLand,t.road,0.84),width(0,0.74,4.6)),
    road('secondary-casing',['secondary','tertiary'],9,t.roadCasing ?? mix(cityLand,t.label,0.25),width(0,1.9,9.4)),
    road('secondary',['secondary','tertiary'],8,t.road,width(0,1.35,7.5)),
    road('casing',main,6,t.roadCasing ?? mix(t.road,t.label,0.34),width(0.5,2.9,12)),
    road('arteries',main,6,t.arterial ?? mix(t.land,'#edb661',0.62),width(0.32,1.95,10)),
    {id:'ofm-rail',type:'line',source:'detail','source-layer':'transportation',minzoom:10,
      filter:['in','class','rail','transit'],paint:{'line-color':t.rail ?? t.label,'line-opacity':0.55,
        'line-width':width(0.2,1.1,2.5),'line-dasharray':[3,2]}},
    {id:'ofm-border',type:'line',source:'detail','source-layer':'boundary',minzoom:4,
      filter:['all',['<=','admin_level',6],['!=','maritime',1]],paint:{
        'line-color':mix(t.border,t.label,0.34),'line-width':['case',['==',['get','admin_level'],2],1.7,0.7]}},
    {id:'ofm-focus',type:'line',source:'detail','source-layer':'boundary',minzoom:7,
      filter:['==','admin_level',-1],paint:{'line-color':t.focus,'line-width':2.5}},
    {id:'ofm-water-name',type:'symbol',source:'detail','source-layer':'water_name',minzoom:6,
      layout:{'text-field':label,'text-font':fonts,'text-size':12,'text-padding':12},
      paint:{...text,'text-color':t.coast ?? t.label}},
    {id:'ofm-street',type:'symbol',source:'detail','source-layer':'transportation_name',minzoom:12,
      filter:['any',['in',['get','class'],['literal',[...main,'secondary','tertiary']]],['>=',['zoom'],15]],
      layout:{'text-field':label,'text-font':fonts,'symbol-placement':'line','text-size':11,
        'symbol-spacing':340,'text-padding':6,'text-max-angle':26},paint:text},
    {id:'ofm-poi',type:'symbol',source:'detail','source-layer':'poi',minzoom:14,
      filter:['all',['in',['get','class'],['literal',['museum','park','attraction','stadium','railway','airport','university','library']]],
        ['<=',rank,['step',['zoom'],4,15,8,16,16,17,50]]],
      layout:{'text-field':label,'text-font':fonts,'text-size':11,'symbol-sort-key':rank,'text-padding':8},
      paint:{...text,'text-color':mix(t.label,t.focus,0.38)}},
    {id:'ofm-place',type:'symbol',source:'detail','source-layer':'place',minzoom:4,
      filter:['any',['in',['get','class'],['literal',['country','state','city']]],
        ['all',['>=',['zoom'],7],['in',['get','class'],['literal',['town','island']]]],['>=',['zoom'],10]],
      layout:{'text-field':countryName,'text-font':fonts,'symbol-sort-key':rank,'text-padding':9,
        'text-size':['match',['get','class'],'country',16,'city',15,'town',13,12]},paint:text}
  ]
}

export type Status = Extract<MapEvent,{type:'status'}>['state']
export type StatusMessage = 'detailError'|'localError'|'mapError'|'symbolError'
export function detailController(map:GLMap, props:()=>AtlasMapProps, status:(s:Status,message?:StatusMessage)=>void) {
  let shown = false, failed = false, failures = 0
  let pending = false, suspended = false
  function focus() {
    if (!map.getLayer('ofm-focus')) return
    const list = codes[props().selected.region ?? ''] ?? []
    map.setFilter('ofm-focus',list.length ? ['all',['==','admin_level',2],
      ['any',['in','adm0_l',...list],['in','adm0_r',...list]]] : ['==','admin_level',-1])
  }
  function paint(show = shown) {
    shown = show
    const t = props().tokens
    map.setPaintProperty('sea','background-color',show ? t.cityLand ?? t.land : t.sea)
    for (const id of ['shoal-0','shoal-1','shoal-2','shoal-3','grid','coast-glow'])
      map.setLayoutProperty(id,'visibility',show ? 'none' : 'visible')
    map.setPaintProperty('land','fill-opacity',show ? 0 : 1)
    map.setPaintProperty('visited','fill-opacity',show ?
      ['interpolate',['linear'],['zoom'],4,t.visitedOpacity ?? 0.26,7,0.1,9,0] : t.visitedOpacity ?? 0.26)
    map.setPaintProperty('region-focus','line-opacity',show ?
      ['interpolate',['linear'],['zoom'],6,1,8,0] : 1)
    for (const id of ['labels','cities','borders']) map.setLayoutProperty(id,'visibility',show ? 'none' : 'visible')
  }
  function remove() {
    failures = 0
    pending = false
    if (!map.getSource('detail')) return
    for (const layer of detailLayers(props().tokens)) if (map.getLayer(layer.id)) map.removeLayer(layer.id)
    map.removeSource('detail')
    paint(false)
  }
  function sync(retry = false) {
    if (suspended) return
    if (retry) { remove(); failed = false }
    if (props().offline || map.getZoom() < 4) {
      remove()
      failed = false
      status(props().offline ? 'offline' : 'local')
    } else if (!failed && !map.getSource('detail')) {
      pending = true
      status('loading')
      map.addSource('detail',{type:'vector',url:'https://tiles.openfreemap.org/planet'})
      for (const layer of detailLayers(props().tokens,props().language)) map.addLayer(layer,layer.type === 'symbol' ? 'route-actual' : 'visited')
      focus()
    }
  }
  map.on('error',e => {
    if (suspended) return
    if ('sourceId' in e && e.sourceId === 'detail') {
      if (props().offline || !map.getSource('detail')) return
      // A failed TileJSON prevents all tiles. For a single tile failure
      // keep the good tiles on screen and let its neighbours finish.
      if ('tile' in e && e.tile && ++failures < 2) return
      failed = true
      remove()
      status('error','detailError')
    } else if ('sourceId' in e && (e.sourceId === 'world' || e.sourceId === 'labels')) {
      status('localError','localError')
    } else {
      console.error(e.error)
      status('error','mapError')
    }
  })
  // Keep the local underlay through every tile request, including later pans.
  map.on('sourcedataloading',e => {
    if (!suspended && e.sourceId === 'detail' && shown && !pending) {
      pending = true
      // MapLibre can emit this inside _updateSources, after deciding which
      // sources will upload textures. Changing visibility here could draw a
      // new local label tile without its glyph atlas. Let this render finish.
      queueMicrotask(()=>{
        if (pending && shown && !suspended) paint(false)
      })
      status('loading')
    }
  })
  function finish() {
    if (pending && !suspended && !failed && map.getSource('detail') && map.isSourceLoaded('detail')) {
      pending = false
      paint(true)
      status('detail')
    }
  }
  map.on('sourcedata',e => {
    if (e.sourceId === 'detail' && e.tile?.state === 'loaded') {
      failures = 0
      finish()
    }
  })
  // A return to cached tiles can end in abort instead of a loaded event.
  map.on('idle',finish)
  function suspend() {
    if (!map.getSource('detail')) return
    remove()
    status('local')
  }
  return {paint,sync,focus,suspend,
    lost(){ suspended = true },
    restore(){ suspended = failed = false; remove() }}
}
