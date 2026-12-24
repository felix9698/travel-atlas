import type * as GeoJSON from 'geojson'
import type { ExpressionSpecification as Exp, LayerSpecification, StyleSpecification } from 'maplibre-gl'
import type { MapTokens } from '../../shared/map.ts'
import type { Language } from '../../shared/model.ts'
import { resources } from './language.ts'
import { cityLabel, cityOrdinals, regionName } from './names.ts'
import { countries, empty, middle } from './geo.ts'
import { badgeLimit, clusterProperties } from './pins.ts'
import worldUrl from '../../assets/geo/world.geojson?url'
import labelsUrl from '../../assets/geo/labels.geojson?url'

export const initialTokens: MapTokens = {
  sea:'#d3e6f4', land:'#f7f8f5', border:'#9eb0bf', water:'#b8dbee', road:'#b2b9c2',
  label:'#314661', halo:'#f5fbff', visited:'#90c0ea', focus:'#3179d0',
  pin:'#1269ca', planned:'#d58626', route:'#155dcf', background:'#dfe9f4',wish:'#bd477a'
}

const baseFonts = ['Malgun Gothic','Yu Gothic','Segoe UI','Arial','sans-serif']
export function mapFonts(language?:Language) {
  if (language==='ja') return ['Yu Gothic','Meiryo','Malgun Gothic','Segoe UI','Arial','sans-serif']
  if (language==='zh') return ['Microsoft YaHei','SimHei',...baseFonts]
  return baseFonts
}

export type LocalLabels = GeoJSON.FeatureCollection<GeoJSON.Point,{name:string,city?:boolean,region:string}>
export function localLabels(original:LocalLabels,language:Language):LocalLabels {
  if (language==='ko') return original
  const ordinals = cityOrdinals(original.features)
  return {...original,features:original.features.map((f,i)=>{
    const p = f.properties, index = ordinals[i]
    const name = index===undefined ? regionName(p.region,language) : cityLabel(index,language,p.name)
    return {...f,properties:{...p,name}}
  })}
}

const grid:GeoJSON.FeatureCollection = {type:'FeatureCollection',features:[]}
function line(coordinates:number[][]) {
  grid.features.push({type:'Feature',properties:{},geometry:{type:'LineString',coordinates}})
}
for (let x=-180;x<180;x+=15) line([[x,-84],[x,0],[x,84]])
for (let y=-75;y<=75;y+=15) line(Array.from({length:25},(_,i)=>[-180+i*15,y]))

function shore(t:MapTokens):LayerSpecification[] {
  const fade:Exp = ['interpolate',['linear'],['zoom'],3.5,1,5,0]
  const layers = [0.18,0.36,0.56,0.77].map((ratio,i):LayerSpecification=>({
    id:'shoal-'+i,type:'line',source:'world',maxzoom:4.5,filter:['==','shoal',true],
    layout:{'line-join':'round','line-cap':'round'},paint:{
      'line-color':t.shoals?.[i] ?? ['interpolate',['linear'],ratio,0,['to-color',t.sea],1,['to-color',t.land]],
      // Shrink the bands instead of fading overlapping coast strokes into spokes.
      'line-width':['interpolate',['linear'],['zoom'],0,[18,12,7,3][i],2,[58,38,21,9][i],3,[78,52,29,12][i],4.5,0],
      'line-blur':1
    }
  }))
  layers.push({id:'coast-glow',type:'line',source:'world',maxzoom:5,filter:['==','shoal',true],
    layout:{'line-join':'round'},paint:{'line-color':t.coastGlow ?? t.coast ?? t.border,
      'line-width':5,'line-blur':5,'line-opacity':fade}})
  layers.push({id:'grid',type:'line',source:'grid',maxzoom:5,
    paint:{'line-width':0.8,'line-opacity':t.graticule ? fade : 0.23,'line-color':t.graticule ?? t.label}})
  return layers
}

const smallStates: GeoJSON.FeatureCollection = {type:'FeatureCollection',features:[]}
for (const [region,[{part,box}]] of Object.entries(countries)) {
  if (box[2]-box[0] > 0.55 || box[3]-box[1] > 0.55) continue
  const {lng,lat} = middle(box)
  smallStates.features.push({type:'Feature',properties:{region,part},
    geometry:{type:'Point',coordinates:[lng,lat]}})
}

const cluster:Exp = ['any',['has','point_count'],['all',['>', ['number',['get','copies'],0],1],['==',['get','first'],true]]]
const count:Exp = ['coalesce',['get','point_count'],['get','copies']]
const size:Exp = ['step',count,14,10,16,100,19,1000,22]

function routeLayers(source:string,t:MapTokens,language?:Language):LayerSpecification[] {
  const modes = resources(language)?.modes
  const label:Exp = modes ? ['get',['get','modeId'],['literal',modes]] : ['get','mode']
  return [
    {id:source+'-actual',source,type:'line',filter:['==','kind','actual'],
      layout:{'line-join':'round','line-cap':'round'},paint:{'line-width':['interpolate',['linear'],['zoom'],1,1.8,9,2.4,15,3.8],'line-color':['coalesce',['get','color'],t.route]}},
    {id:source+'-planned',source,type:'line',filter:['==','kind','planned'],
      layout:{'line-join':'round','line-cap':'round'},
      paint:{'line-width':2.5,'line-color':['coalesce',['get','color'],t.planned],'line-dasharray':[0.5,2]}},
    {id:source+'-mode',source,type:'symbol',filter:['has','mode'],
      layout:{'text-field':label,'text-font':mapFonts(language),'text-size':12,'text-variable-anchor':['bottom','top','left','right'],
        'text-radial-offset':1.2,'text-padding':4},
      paint:{'text-color':t.label,'text-halo-color':t.halo,'text-halo-width':2}}
  ]
}

export function atlasLayers(t:MapTokens,language?:Language): LayerSpecification[] {
  const fonts = mapFonts(language)
  return [
    {id:'sea',type:'background',paint:{'background-color':t.sea}},
    ...shore(t),
    {id:'land',type:'fill',source:'world',paint:{'fill-color':t.land}},
    {id:'visited',type:'fill',source:'world',filter:['==','region',''],
      paint:{'fill-color':t.visited,'fill-opacity':t.visitedOpacity ?? 0.26}},
    {id:'celebrate',type:'fill',source:'celebrate',paint:{'fill-color':t.visited,'fill-opacity':0.46}},
    {id:'borders',type:'line',source:'world',paint:{'line-width':0.75,'line-color':t.border}},
    {id:'visited-glow',type:'line',source:'world',filter:['==','region',''],maxzoom:6,
      layout:{'line-join':'round'},paint:{'line-color':t.visited,'line-width':7,'line-offset':2,'line-blur':6,
        'line-opacity':['interpolate',['linear'],['zoom'],3,t.coastGlow ? 0.65 : 0.17,6,0]}},
    {id:'visited-edge',type:'line',source:'world',filter:['==','region',''],maxzoom:7,
      layout:{'line-join':'round'},paint:{'line-color':t.visited,'line-width':1.35,
        'line-opacity':['interpolate',['linear'],['zoom'],4,0.98,7,0]}},
    {id:'region-focus',type:'line',source:'world',filter:['==','region',''],
      paint:{'line-width':2,'line-color':t.focus}},
    {id:'night',type:'fill',source:'night',filter:['==','$type','Polygon'],paint:{
      'fill-color':t.coastGlow ? ['interpolate',['linear'],0.75,0,['to-color',t.land],1,['to-color','#000']] : t.label,
      'fill-opacity':t.coastGlow ? 0.45 : 0.21}},
    {id:'night-edge',type:'line',source:'night',filter:['==','$type','LineString'],paint:{
      'line-color':t.coast ?? t.label,'line-width':1.25,'line-opacity':t.coastGlow ? 0.56 : 0.45}},
    {id:'micro',type:'circle',source:'micro',maxzoom:11,
      // Keep the uniform circle program ready for pulses and the first zoom.
      paint:{'circle-radius':['step',['zoom'],0,3,3.4],'circle-color':t.border,'circle-stroke-color':t.halo,
        'circle-stroke-width':['step',['zoom'],0,3,1]}},
    {id:'micro-mark',type:'circle',source:'micro',maxzoom:9,filter:['==','region',''],
      paint:{'circle-radius':4,'circle-color':t.visited,'circle-stroke-color':t.focus,'circle-stroke-width':1.25}},
    // Collect local glyphs of countries and major cities in the first tile
    // pass. Otherwise hundreds of Korean glyphs rasterize on the first pan.
    {id:'world-fonts',type:'symbol',source:'labels',maxzoom:2,filter:['<=','rank',6],
      layout:{'text-font':fonts,'text-field':['get','name'],'text-size':11,
        'text-ignore-placement':true,'text-allow-overlap':true},paint:{'text-opacity':0}},
    {id:'labels',type:'symbol',source:'labels',
      filter:['all',['!', ['has','city']],['<=',['get','rank'],['step',['zoom'],1,1.9,2,2.9,3]]],
      layout:{'text-font':fonts,'text-field':['get','name'],'symbol-sort-key':['get','rank'],
        'text-padding':5,'text-max-width':8,'text-size':['interpolate',['linear'],['zoom'],0,10,4,14]},
      paint:{'text-color':t.label,'text-halo-color':t.halo,'text-halo-width':1.2}},
    {id:'cities',type:'symbol',source:'labels',minzoom:3,
      filter:['all',['has','city'],['<=',['get','rank'],['step',['zoom'],5,4,6,5,8,7,14]]],
      layout:{'text-font':fonts,'text-field':['get','name'],'text-size':11,'symbol-sort-key':['get','rank']},
      paint:{'text-color':t.label,'text-halo-color':t.halo,'text-halo-width':1.2}},
    ...routeLayers('route',t,language), ...routeLayers('segment',t,language),
    {id:'breath',type:'circle',source:'breath',
      paint:{'circle-radius':16,'circle-color':t.focus,'circle-opacity':0.15}},
    {id:'wave',type:'circle',source:'wave',paint:{'circle-color':'transparent','circle-stroke-width':2,
      'circle-stroke-color':t.focus,'circle-radius':10}},
    {id:'clusters',type:'circle',source:'pins',filter:cluster,
      paint:{'circle-radius':size,'circle-pitch-scale':'viewport','circle-color':t.pin,'circle-stroke-width':2,'circle-stroke-color':t.halo}},
    {id:'numbers',type:'symbol',source:'pins',filter:cluster,
      layout:{'text-font':fonts,'text-field':['to-string',count],'text-size':13,
        'text-allow-overlap':true,'text-ignore-placement':false,'text-padding':15},paint:{'text-color':t.halo,'text-halo-color':t.halo,'text-halo-width':0.25}},
    {id:'pin-label',type:'symbol',source:'pins',minzoom:11,filter:['all',['==','photo',true],['==','copies',1],['==','badge','']],
      layout:{'text-font':fonts,'text-field':['get','label'],'text-anchor':'top','text-offset':[0,1.55],
        'text-size':13,'text-max-width':10,'text-padding':4},
      paint:{'text-color':t.visitedLabel ?? t.label,'text-halo-color':t.halo,'text-halo-width':2}},
    {id:'pin-badge',type:'symbol',source:'pins',filter:['all',['==','copies',1],['!=','badge','']],
      // MapLibre wraps at every opportunity at zero. Allow two em per code point.
      layout:{'text-field':['get','badge'],'text-font':fonts,'text-size':13,'text-max-width':2*badgeLimit,
        'text-variable-anchor':['left','right','top','bottom'],'text-padding':3,
        'text-radial-offset':['case',['get','photo'],2.6,1.3]},
      paint:{'text-color':t.visitedLabel ?? t.label,'text-halo-color':t.halo,'text-halo-width':2}},
    {id:'pins',type:'symbol',source:'pins',filter:['==','copies',1],
      layout:{'icon-image':['get','icon'],'icon-allow-overlap':true,'icon-ignore-placement':false,
        'icon-padding':3,'icon-anchor':'bottom','icon-offset':[0,12],'icon-pitch-alignment':'viewport'}},
    {id:'keyboard-ring',type:'circle',source:'keyboard',paint:{
      'circle-translate-anchor':'viewport','circle-pitch-alignment':'viewport',
      'circle-radius':['number',['get','radius'],12],'circle-pitch-scale':'viewport',
      'circle-color':'transparent','circle-stroke-width':3,'circle-stroke-color':t.focus}},
    {id:'pin-focus',type:'circle',source:'selected',paint:{
      'circle-radius':['number',['get','radius'],12],'circle-pitch-scale':'viewport','circle-color':'transparent','circle-stroke-width':2.5,
      'circle-stroke-color':t.focus}}
  ]
}

export function atlasStyle(t: MapTokens, pins: GeoJSON.FeatureCollection, language?:Language): StyleSpecification {
  return {
    version:8, state:{sphere:{default:0}},transition:{duration:0,delay:0},
    projection:{ type:['interpolate',['linear'],['number',['global-state','sphere'],0],
      0,'mercator',1,'vertical-perspective'] },
    sources:{
      grid:{type:'geojson',data:grid},
      world:{type:'geojson',data:worldUrl,attribution:'<a href="https://www.naturalearthdata.com/">Natural Earth</a>'},
      labels:{type:'geojson',data:labelsUrl},micro:{type:'geojson',data:smallStates},
      pins:{type:'geojson',data:pins,cluster:true,clusterRadius:42,clusterMaxZoom:14,maxzoom:17,clusterProperties},
      keyboard:{type:'geojson',data:empty},selected:{type:'geojson',data:empty},breath:{type:'geojson',data:empty},wave:{type:'geojson',data:empty},
      celebrate:{type:'geojson',data:empty},night:{type:'geojson',data:empty},
      route:{type:'geojson',data:empty},segment:{type:'geojson',data:empty}
    },
    layers:atlasLayers(t,language)
  }
}
