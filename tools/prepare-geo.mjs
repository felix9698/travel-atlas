// Run only for an intentional update. App startup and build use checked-in assets.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import regionByUnit from '../assets/geo/units.json' with { type:'json' }
import { regionName } from '../src/map/names.ts'

const version = 'ca96624a56bd078437bca8184e78163e5039ad19'
const root = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/' + version + '/geojson/'
const out = new URL('../assets/geo/', import.meta.url)
const round = x => Math.round(x * 10000) / 10000
const compact = points => Array.isArray(points) ? points.map(compact) : round(points)
const collection = features => ({ type: 'FeatureCollection', features })
const feature = (geometry, properties, id) => ({ type: 'Feature', id, properties, geometry })

async function read(name, scale = '50m') {
  const response = await fetch(root + 'ne_' + scale + '_' + name + '.geojson')
  if (!response.ok) throw new Error(name + ' ' + response.status)
  return (await response.json()).features
}
// Only substitutions found in NAME_ZH at this pinned revision. Keep the
// generator independent of the host's Traditional/Simplified Chinese tables.
const simplified = {
  亞:'亚',倫:'伦',凱:'凯',喬:'乔',奧:'奥',庫:'库',廣:'广',徹:'彻',揚:'扬',極:'极',
  灣:'湾',爾:'尔',玆:'兹',盧:'卢',約:'约',納:'纳',維:'维',羅:'罗',聖:'圣',萊:'莱',
  蓋:'盖',薩:'萨',蘭:'兰',諾:'诺',賽:'赛',達:'达',頓:'顿',馬:'马',魯:'鲁',麼:'么',齊:'齐'
}
const cities = await read('populated_places')
const koreanName = p => p.NAME_KO || p.NAME || p.NAME_EN
// One-based rows from the review, not app ordinals or ne-* ids. Match the
// source country and NAME as well. #248 says Niamey but NAMEALT, ADM1NAME
// and the coordinates identify Maradi.
const corrections = [
  [21,'IT Bologna',{zh:'博洛尼亚'}],
  [78,'AQ Novolazarevskaya Station',{ja:'ノボラザレフスカヤ基地'}],
  [82,'AQ Belgrano II Base',{ja:'ヘネラル・ベルグラノII基地'}],
  [95,'GB Cardiff',{zh:'加的夫'}],
  [117,'PW Melekeok',{ja:'マルキョク'}],
  [118,'EH Bir Lehlou',{zh:'比尔莱赫卢'}],
  [121,'KM Moroni',{zh:'莫罗尼'}],
  [129,'KR Incheon',{zh:'仁川'}],
  [135,'CN Jinxi',{ko:'후루다오시',en:'Huludao',ja:'葫芦島',zh:'葫芦岛',fr:'Huludao',es:'Huludao'}],
  [145,'IN Aurangabad',{zh:'奥兰加巴德'}],
  [185,'US Sioux Falls',{zh:'苏福尔斯'}],
  [192,'US El Paso',{zh:'埃尔帕索'}],
  [195,'US Burlington',{zh:'伯灵顿'}],
  [218,'UA Odessa',{ja:'オデーサ'}],
  [230,'VN Da Nang',{fr:'Da Nang',es:'Da Nang'}],
  [245,'RW Kigali',{zh:'基加利'}],
  [248,'NE Niamey',{en:'Maradi'}],
  [255,'TH Chiang Mai',{ja:'チェンマイ'}],
  [257,'SZ Mbabane',{zh:'姆巴巴内'}],
  [261,'PE Pucallpa',{ja:'プカルパ',zh:'普卡尔帕'}],
  [264,'PY Ciudad del Este',{zh:'埃斯特城'}],
  [299,'MA Oujda',{en:'Oujda'}],
  [338,'KR Daejeon',{zh:'大田'}],
  [339,'KR Gwangju',{zh:'光州'}],
  [340,'KR Busan',{fr:'Busan'}],
  [344,'PH General Santos',{zh:'桑托斯将军城'}],
  [352,'RU Blagoveshchensk',{zh:'布拉戈维申斯克（海兰泡）'}],
  [364,'RU Khabarovsk',{zh:'哈巴罗夫斯克（伯力）'}],
  [414,'MY George Town',{zh:'乔治市'}],
  [422,'CN Bose',{ko:'바이써시',en:'Baise',ja:'百色',zh:'百色',fr:'Baise',es:'Baise'}],
  [446,'DO Santiago',{zh:'圣地亚哥-德洛斯卡瓦耶罗斯'}],
  [460,'DJ Djibouti',{zh:'吉布提市'}],
  [462,'CN Xigaze',{fr:'Xigazê'}],
  [463,'CN Shache',{fr:'Yarkand'}],
  [493,'CN Chifeng',{es:'Chifeng'}],
  [517,'GM Banjul',{zh:'班珠尔'}],
  [522,'IN Kochi',{zh:'科钦'}],
  [523,'IN Cuttack',{en:'Cuttack'}],
  [532,'CG Kayes',{ko:'카예스',ja:'カエス'}],
  [548,'ML Kayes',{ko:'카예스'}],
  [622,'CA Fort McMurray',{es:'Fort McMurray'}],
  [623,'CA Peace River',{es:'Peace River'}],
  [626,'CA Cambridge Bay',{fr:'Cambridge Bay'}],
  [684,'AU Albany',{zh:'奥尔巴尼'}],
  [685,'AU Port Hedland',{zh:'黑德兰港'}],
  [688,'AU Griffith',{zh:'格里菲斯'}],
  [690,'AU Dubbo',{ja:'ダボ'}],
  [716,'PS Gaza City',{zh:'加沙'}],
  [725,'NZ Hamilton',{zh:'汉密尔顿'}],
  [738,'US Sacramento',{zh:'萨克拉门托'}],
  [746,'US Oklahoma City',{zh:'俄克拉何马城'}],
  [759,'US Buffalo',{es:'Buffalo'}],
  [768,'US Utqiaġvik',{ja:'ウトキアグヴィク'}],
  [796,'PE Cusco',{en:'Cusco',fr:'Cusco'}],
  [801,'NI Managua',{zh:'马那瓜'}],
  [806,'SD Dongola',{en:'Dongola'}],
  [827,'ZA Port Elizabeth',{zh:'格贝哈（伊丽莎白港）'}],
  [853,'RU Vladivostok',{zh:'符拉迪沃斯托克（海参崴）'}],
  [860,'MX Mazatlán',{en:'Mazatlán'}],
  [861,'MX Tampico',{en:'Tampico'}],
  [902,'CR San José',{zh:'圣何塞'}],
  [904,'JM Kingston',{zh:'金斯敦'}],
  [916,'CN Hami',{ko:'하미시',en:'Hami',ja:'ハミ',zh:'哈密',fr:'Hami',es:'Kumul'}],
  [928,'GT Guatemala City',{zh:'危地马拉城'}],
  [934,'ML Timbuktu',{zh:'廷巴克图'}],
  [953,'KZ Nur-Sultan',{ko:'아스타나',en:'Astana',ja:'アスタナ',zh:'阿斯塔纳',fr:'Astana',es:'Astaná'}],
  [957,'IR Shiraz',{zh:'设拉子'}],
  [959,'IN Varanasi',{zh:'瓦拉纳西'}],
  [981,'CA Churchill',{zh:'丘吉尔'}],
  [989,'CA Naujaat',{ja:'ナウヤート'}],
  [1017,'BZ Belmopan',{zh:'贝尔莫潘'}],
  [1030,'DZ Oran',{zh:'奥兰'}],
  [1037,'BW Gaborone',{zh:'哈博罗内'}],
  [1048,'MM Naypyidaw',{zh:'内比都'}],
  [1051,'BM Hamilton',{zh:'汉密尔顿'}],
  [1060,'CV Praia',{zh:'普拉亚'}],
  [1083,'VN Ho Chi Minh City',{ja:'ホーチミン',zh:'胡志明市'}],
  [1106,'TZ Dar es Salaam',{zh:'达累斯萨拉姆'}],
  [1163,'IN Ahmedabad',{zh:'艾哈迈达巴德'}],
  [1177,'BE Brussels',{ja:'ブリュッセル'}],
  [1191,'UA Kyiv',{ja:'キーウ'}],
  [1224,'NZ Auckland',{zh:'奥克兰'}],
  [1226,'US Washington,  D.C.',{zh:'华盛顿'}],
  [1227,'US New York',{en:'New York'}],
  [1230,'SA Riyadh',{zh:'利雅得'}],
]
const overrides = new Map()
for (const [row,source,values] of corrections) {
  const i = row - 1
  const p = cities[i].properties
  assert.equal(p.ISO_A2+' '+p.NAME,source,'source row '+row)
  assert.ok(!overrides.has(i),'duplicate row '+row)
  overrides.set(i,values)
}
function shortJapanese(p,name) {
  if (!['KR','KP','CN','JP','TW'].includes(p.ISO_A2)) return name
  // Only Tokyo loses 都. Removing it globally would also truncate 京都 / 成都.
  return name === '東京都' ? '東京' : name.replace(/(特別市|広域市|市)$/u,'')
}
async function writeNames(labels) {
  const existing = labels.filter(f => f.properties.city)
  assert.equal(cities.length, 1251)
  assert.equal(existing.length, cities.length)
  let simplifiedCount = 0, shortenedCount = 0
  const names = {en:[],ja:[],zh:[],fr:[],es:[]}
  for (const [i,{properties:p,geometry}] of cities.entries()) {
    assert.deepEqual(existing[i].geometry.coordinates,compact(geometry.coordinates),'coordinates '+i)
    const patch = overrides.get(i)
    const label = existing[i].properties
    const original = koreanName(p)
    const korean = patch?.ko ?? original
    assert.ok(label.name===original || label.name===korean,'name '+i)
    label.name = korean
    for (const [language,column] of Object.entries(names)) {
      const name = p['NAME_'+language.toUpperCase()]
      assert.ok(name?.trim(),language+' '+i)
      const value = language==='zh' ? Array.from(name,c=>simplified[c] ?? c).join('') :
        language==='ja' ? shortJapanese(p,name) : name
      if (language==='zh' && value!==name) simplifiedCount++
      if (language==='ja' && value!==name && !patch?.ja) shortenedCount++
      column.push(patch?.[language] ?? value)
    }
  }
  const json = JSON.stringify(names)
  await writeFile(new URL('cities.json',out),json)
  console.log(version,cities.length,'cities,',simplifiedCount,'zh conversions,',shortenedCount,
    'ja suffixes,',overrides.size,'reviewed rows,',Buffer.byteLength(json),'bytes')
}
if (process.argv.includes('--cities-only')) {
  const path = new URL('labels.geojson',out)
  const labels = JSON.parse(await readFile(path,'utf8'))
  await writeNames(labels.features)
  await writeFile(path,JSON.stringify(labels))
  process.exit(0)
}

const [units, detailed] = await Promise.all([
  read('admin_0_map_units'), read('admin_0_map_units','10m')
])
// The 50m Vatican is displaced west of its actual site and misses the city.
const vatican = detailed.find(u => u.properties.GU_A3 === 'VAT')
const index = units.findIndex(u => u.properties.GU_A3 === 'VAT')
if (index < 0 || vatican?.geometry.type !== 'Polygon') throw new Error('Missing Vatican polygon')
units[index] = vatican
const italy = units.find(u => u.properties.GU_A3 === 'ITA').geometry.coordinates
const inRome = ([[x,y]],i) => i > 0 && Math.abs(x-12.45)<0.15 && Math.abs(y-41.9)<0.15
const mainland = italy.find(polygon => polygon.some(inRome))
const hole = mainland?.findIndex(inRome) ?? -1
if (hole < 1) throw new Error('Missing Vatican hole in Italy')
mainland[hole] = vatican.geometry.coordinates[0].toReversed()
const shapes = []
const labels = []
const countryLabels = new Map()
const bounds = {}
for (const { properties: p, geometry } of units) {
  const region = regionByUnit[p.GU_A3] ?? undefined
  if (!Object.hasOwn(regionByUnit,p.GU_A3) ||
      region !== (/^[A-Z]{2}$/.test(p.ISO_A2_EH) ? p.ISO_A2_EH : undefined))
    throw new Error('Review assets/geo/units.json for ' + p.GU_A3)
  const name = region ? regionName(region) : p.NAME_KO || p.NAME
  const parts = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
  let area = 0
  parts.forEach((polygon, i) => {
    const part = p.GU_A3 + '-' + i
    const ring = polygon[0]
    const xs = ring.map(x => x[0])
    const ys = ring.map(x => x[1])
    const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(round)
    const weight = Math.abs(ring.slice(1).reduce((sum,[x,y],j) => sum + ring[j][0]*y - ring[j][1]*x, 0)) / 2
    area += weight
    if (region) (bounds[region] ??= []).push({ part, box, weight })
    const shoal = region !== 'AQ' && box[2]-box[0] > 1.2 && box[3]-box[1] > 0.9
    shapes.push(feature({ type: 'Polygon', coordinates: compact(polygon) }, { part, region, shoal:shoal || undefined }, shapes.length + 1))
  })
  if (region && area > (countryLabels.get(region)?.area ?? 0)) {
    countryLabels.set(region, { area, label: feature(
      { type:'Point', coordinates:[round(p.LABEL_X), round(p.LABEL_Y)] },
      { name, region, rank: area > 170 ? 0 : area > 36 ? 1 : area > 8 ? 2 : 3 }
    ) })
  }
}
labels.push(...[...countryLabels.values()].map(item => item.label))
for (const items of Object.values(bounds)) {
  items.sort((a,b) => b.weight-a.weight)
  for (const item of items) delete item.weight
}
for (const { properties:p, geometry } of cities) {
  labels.push(feature({ type:'Point', coordinates:compact(geometry.coordinates) },
    { name: koreanName(p), region: /^[A-Z]{2}$/.test(p.ISO_A2) ? p.ISO_A2 : undefined,
      rank: 4 + p.SCALERANK, city:true }))
}
await mkdir(out, {recursive:true})
await writeNames(labels)
for (const [file, data] of Object.entries({
  'world.geojson': collection(shapes), 'labels.geojson': collection(labels), 'bounds.json': bounds
})) await writeFile(new URL(file, out), JSON.stringify(data))
console.log(version, units.length, 'map units,', cities.length, 'cities,', shapes.length, 'parts')
