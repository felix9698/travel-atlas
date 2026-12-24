import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { formatMoney, getLocale, showLocale } from '../../src/i18n/index.ts'
import type * as GeoJSON from 'geojson'
import type { MapPin } from '../../shared/map.ts'
import type { Language, Point } from '../../shared/model.ts'
import units from '../../assets/geo/units.json' with { type:'json' }
import { countries, globeZoom, pointBounds, regionBounds, regionParts } from '../../src/map/geo.ts'
import { greatCircle, routeData } from '../../src/map/route.ts'
import { cityLabel, cityOrdinals, regionName } from '../../src/map/names.ts'
import { prepareMapLanguage, resources } from '../../src/map/language.ts'
import { mapMessages, mapText } from '../../src/map/messages.ts'
import { orderedMembers, pinIndex, pinRadius } from '../../src/map/pins.ts'
import { fillTo, nightMask } from '../../src/map/effects.ts'
import { insideMap } from '../../src/map/camera.ts'

const tokyo = {lng:139.69,lat:35.68}, la = {lng:-118.24,lat:34.05}
const xy = (lng:number,lat:number):Point => ({lng,lat})

test('따라가기 · 패널과 사진 핀의 가장자리, 지구본 뒷면은 보이는 영역에서 뺀다',()=>{
  const insets = {top:86,bottom:54,left:18,right:365}
  const shown = (x:number,y:number,visible = true)=>insideMap({x,y,visible},1366,768,insets)
  assert.ok(shown(42,142) && shown(977,690))
  assert.ok(!shown(41,400) && !shown(978,400) && !shown(1100,400))
  assert.ok(!shown(500,141) && !shown(500,691) && !shown(500,400,false))
  // A small strip between two panels must still include its own center.
  assert.ok(insideMap({x:48,y:116,visible:true},443,200,insets))
  assert.ok(!insideMap({x:18,y:86,visible:true},383,140,insets))
})

test('한국어 지도 계약은 국가를 제외한 도시 순번과 전체 검색 순번을 구분한다',async()=>{
  await prepareMapLanguage('ko')
  assert.equal(mapMessages(),mapText)
  assert.equal(mapMessages('ko'),mapText)
  assert.equal(regionName('KR','ko'),regionName('KR'))
  assert.deepEqual(regionParts('FR','ko'),regionParts('FR'))
  const data:GeoJSON.FeatureCollection<GeoJSON.Point>=JSON.parse(readFileSync('assets/geo/labels.geojson','utf8'))
  const ordinals=cityOrdinals(data.features)
  assert.equal(ordinals.length,1498)
  assert.equal(ordinals[247],0)
  assert.equal(data.features[247].properties?.name,'봄보')
  let cities=0
  for (const [i,f] of data.features.entries()) {
    const p=f.properties!
    if (!p.city) { assert.equal(ordinals[i],undefined); continue }
    assert.equal(ordinals[i],cities++)
    assert.equal(cityLabel(ordinals[i]!,'ko',p.name),p.name)
  }
  assert.equal(cities,1251)
  assert.deepEqual(cityOrdinals([true,false,true].map(city=>({properties:{city}}))),[0,undefined,1])
})

test('언어 준비와 도시명 표 공유, 국가·다른 지역의 동일한 ID',async()=>{
  const languages = ['en','ja','zh','fr','es'] as const
  const data = JSON.parse(readFileSync('assets/geo/labels.geojson','utf8')) as GeoJSON.FeatureCollection<GeoJSON.Point>
  const original = data.features.filter(f=>f.properties?.city)
  const table = JSON.parse(readFileSync('assets/geo/cities.json','utf8'))
  assert.equal(resources('ko'),undefined)
  assert.equal(cityLabel(0,'en','original'),'original')
  await Promise.all([...languages,'zh' as const].map(prepareMapLanguage))
  assert.equal(regionName('TW','ja'),'台湾')
  assert.equal(regionName('TW','zh'),'台湾')
  assert.equal(regionName('KR','zh'),'韩国')
  assert.equal(regionName('US','fr'),'États-Unis')
  assert.equal(regionName('JP','es'),'Japón')
  assert.equal(regionName('KR','en'),'South Korea')
  assert.equal(cityLabel(1,'zh',''),'波特尔堡')
  assert.equal(original[1].properties?.name,'포트포털')
  assert.doesNotMatch(table.zh.join(''),/[亞倫凱喬奧庫廣徹揚極灣爾玆盧約納維羅聖萊蓋薩蘭諾賽達頓馬魯麼齊]/u)
  for (const language of languages) {
    assert.equal(table[language].length,1251)
    for (const [i,f] of original.entries()) {
      const name = cityLabel(i,language,f.properties!.name)
      assert.ok(name.trim())
      assert.equal(name,table[language][i])
    }
    assert.equal(cityLabel(1251,language,'original'),'original')
    for (const region of Object.keys(countries)) {
      const name = regionName(region,language)
      assert.doesNotMatch(name,/[가-힣]/)
      assert.notEqual(name,region)
      const parts = regionParts(region,language)
      assert.deepEqual(parts.map(({region,part})=>[region,part]),regionParts(region).map(({region,part})=>[region,part]))
      for (const part of parts) assert.doesNotMatch(part.label,/[가-힣]/)
    }
  }
  assert.deepEqual(['KR','US'].map(regionName),['대한민국','미국'])
  assert.equal(cityLabel(0,'ko','봄보'),'봄보')
})

test('교정한 도시 이름이 원래 장소와 순번을 유지한다',async()=>{
  const languages = ['ko','en','ja','zh','fr','es'] as const
  await Promise.all(languages.map(prepareMapLanguage))
  const labels:GeoJSON.FeatureCollection<GeoJSON.Point> = JSON.parse(readFileSync('assets/geo/labels.geojson','utf8'))
  const cities = labels.features.filter(f=>f.properties?.city)
  // The review and generator count from 1. The API counts from 0.
  const name = (row:number,lang:Language)=>cityLabel(row-1,lang,cities[row-1].properties!.name)
  for (const [row,region,x,y,ko,en] of [
    [248,'NE',7.0964,13.4916,'마라디','Maradi'],
    [793,'NE',2.1147,13.5187,'니아메','Niamey'],
    [299,'MA',-1.91,34.69,'우지다','Oujda'],
    [523,'IN',85.8899,20.47,'쿠타크','Cuttack'],
    [806,'SD',30.4833,19.1666,'동골라','Dongola'],
    [860,'MX',-106.42,23.2211,'마사틀란','Mazatlán'],
    [861,'MX',-97.87,22.3,'탐피코','Tampico'],
    [532,'CG',13.28,-4.18,'카예스','Kayes'],
    [548,'ML',-11.44,14.45,'카예스','Kayes'],
    [135,'CN',120.828,40.7523,'후루다오시','Huludao'],
    [422,'CN',106.6133,23.8997,'바이써시','Baise'],
    [916,'CN',93.515,42.827,'하미시','Hami']
  ] as const) {
    const f=cities[row-1]
    assert.equal(f.properties!.region,region)
    assert.deepEqual(f.geometry.coordinates,[x,y])
    assert.equal(name(row,'ko'),ko)
    assert.equal(name(row,'en'),en)
  }
  assert.deepEqual(languages.map(l=>name(953,l)),['아스타나','Astana','アスタナ','阿斯塔纳','Astana','Astaná'])
  assert.deepEqual([532,548].map(i=>name(i,'ja')),['カエス','カイ'])
  assert.deepEqual([118,261,344,446,264].map(i=>name(i,'zh')),
    ['比尔莱赫卢','普卡尔帕','桑托斯将军城','圣地亚哥-德洛斯卡瓦耶罗斯','埃斯特城'])
  assert.deepEqual([129,338,339,1083,414,195,685].map(i=>name(i,'zh')),
    ['仁川','大田','光州','胡志明市','乔治市','伯灵顿','黑德兰港'])
  assert.deepEqual([78,690,1203,1242,504,1208,1131].map(i=>name(i,'ja')),
    ['ノボラザレフスカヤ基地','ダボ','ソウル','東京','京都','成都','クウェート市'])
  for (const [i,f] of cities.entries()) {
    if (['KR','KP','CN','JP','TW'].includes(f.properties!.region)) assert.doesNotMatch(name(i+1,'ja'),/市$|^東京都$/)
  }
  assert.deepEqual([340,230,462,463,626].map(i=>name(i,'fr')),['Busan','Da Nang','Xigazê','Yarkand','Cambridge Bay'])
  assert.deepEqual([759,493,230,622,623].map(i=>name(i,'es')),['Buffalo','Chifeng','Da Nang','Fort McMurray','Peace River'])
})

test('지도 문구 키와 수량·순회·출처 인수 보존',async()=>{
  const languages:Language[] = ['ko','en','ja','zh','fr','es']
  for (const language of languages) {
    await prepareMapLanguage(language)
    const text = mapMessages(language)
    assert.deepEqual(Object.keys(text).sort(),Object.keys(mapText).sort())
    for (const count of [0,1,2,7831]) assert.ok(text.cluster(count).includes(String(count)))
    if (language==='ko') continue
    const data = resources(language)!
    const marker = 'NE-XΔ'
    assert.ok(data.credit(marker).includes(marker))
    for (const word of [marker,'173','792']) assert.ok(data.position(marker,173,792).includes(word))
    for (const word of [...Object.values(text),...Object.values(data.modes),...Object.values(data.parts)]) {
      const value = typeof word==='function' ? word(7) : word
      assert.ok(value.trim())
      assert.doesNotMatch(value,/[가-힣]/)
    }
    assert.equal(Object.keys(data.modes).length,6)
    assert.equal(Object.keys(data.parts).length,13)
  }
  assert.equal(mapMessages('en').cluster(1),'Cluster of 1 place')
  assert.equal(mapMessages('en').cluster(2),'Cluster of 2 places')
  assert.equal(mapMessages('fr').cluster(0),'Groupe de 0 lieu')
  assert.equal(mapMessages('es').cluster(1),'Grupo de 1 lugar')
})

test('동서 양방향 태평양 대권호가 날짜변경선에서만 끊긴다',()=>{
  for (const [a,b,sign] of [[tokyo,la,1],[la,tokyo,-1]] as const) {
    const parts = greatCircle(a,b)
    assert.equal(parts.length,2)
    assert.deepEqual(parts[0][0],[a.lng,a.lat])
    assert.deepEqual(parts[1].at(-1),[b.lng,b.lat])
    const [end,lat] = parts[0].at(-1)!
    assert.equal(end,sign*180)
    assert.deepEqual(parts[1][0],[-end,lat])
    assert.ok(lat>45)
    for (const line of parts) for (let i=1;i<line.length;i++) assert.ok(Math.abs(line[i][0]-line[i-1][0])<=180)
  }
})

test('북극·남극 통과 시 투영 범위 밖은 분리하고 화면 가장자리에 선을 잇지 않는다',()=>{
  for (const [a,b] of [[xy(0,80),xy(180,80)],[xy(0,-80),xy(180,-80)],
    [xy(-74,40.7),xy(106.9,47.9)],[xy(179,83.5),xy(-130,84.2)]]) {
    const lines=greatCircle(a,b)
    assert.ok(lines.length>=2)
    for (const line of lines) for (const [i,[x,y]] of line.entries()) {
      assert.ok(Math.abs(y)<85.052)
      if (i) assert.ok(Math.abs(x-line[i-1][0])<=2.000001)
    }
  }
  assert.deepEqual(greatCircle(xy(-30,87),xy(30,88)),[])
  const path=routeData([{from:xy(0,80),to:xy(180,80),kind:'actual',mode:'flight'}])
  assert.equal(path.features.length,1)
})

test('모든 국가·지역의 대표 구도에 표본 지점과 유효한 도형이 들어온다',()=>{
  const data:GeoJSON.FeatureCollection<GeoJSON.Point>=JSON.parse(readFileSync('assets/geo/labels.geojson','utf8'))
  const points = new Map(data.features.filter(f=>!f.properties?.city).map(f=>[f.properties!.region,f.geometry.coordinates]))
  // Four label anchors lie offshore or on a secondary island. Kiribati's
  // label is at Kiritimati, but a search should show the capital at Tarawa.
  const samples:Record<string,number[]> = {
    BQ:[-68.28,12.16],GS:[-36.51,-54.28],IO:[72.42,-7.32],MO:[113.53,22.20],KI:[172.97,1.33]
  }
  assert.equal(Object.keys(countries).length,247)
  for (const [code,parts] of Object.entries(countries)) {
    const [w,s,e,n] = regionBounds(code)!
    const inside = (x:number,y:number)=>[x-360,x,x+360].some(a=>a>=w-1e-8&&a<=e+1e-8)&&y>=s&&y<=n
    const [x,y]=samples[code]??points.get(code)!
    assert.ok(inside(x,y),code)
    assert.ok(parts.some(({box:[l,b,r,t]})=>inside(l,b)&&inside(r,t)),code)
    assert.ok(regionParts(code).every(({region,part})=>countries[region].some(p=>p.part===part)),code)
  }
  assert.ok(regionBounds('ID')![2]>140.71)
  assert.ok(regionParts('US').length<40)
  assert.ok(regionParts('KI').some(p=>p.part==='KIR-16'))
})

test('같은 지점, 대척점, 경계 위 출발과 점진 경로·교통수단',()=>{
  assert.deepEqual(greatCircle(la,la),[])
  assert.deepEqual(greatCircle(tokyo,la,0),[])
  for (const pair of [[xy(0,0),xy(180,0)],[xy(180,3),xy(-160,5)],[xy(-180,3),xy(180,5)]]) {
    for (const line of greatCircle(pair[0],pair[1])) {
      assert.ok(line.length>=2)
      assert.ok(line.flat().every(Number.isFinite))
      for (let i=1;i<line.length;i++) assert.ok(Math.abs(line[i][0]-line[i-1][0])<=180)
    }
  }
  const part = {from:tokyo,to:la,kind:'actual'} as const
  assert.equal(routeData([part]).features.length,1)
  assert.equal(routeData([{...part,mode:'flight'}],0.25).features.length,1)
  const half = routeData([{...part,mode:'flight'}],0.5)
  assert.equal(half.features.length,2)
  assert.deepEqual((half.features[0].geometry as GeoJSON.MultiLineString).coordinates.at(-1)?.at(-1),
    (half.features[1].geometry as GeoJSON.Point).coordinates)
  assert.equal(half.features[1].properties?.mode,'항공')
})

test('경도 최대 공백 제외와 피지 양쪽, 국내·해외 대표 영역',()=>{
  assert.equal(pointBounds([]),undefined)
  assert.deepEqual(pointBounds([xy(179,7),xy(-178,-22),xy(-179,1)]),[179,-22,182,7])
  assert.deepEqual(pointBounds([xy(-70,5)]),[-70,5,-70,5])
  const [w,,e] = regionBounds('FJ')!
  assert.ok(w>170 && e>180 && e-w<6)
  assert.ok(regionBounds('US')![0]>-126)
  assert.ok(regionBounds('US','USA-16')![0]<-160)
  assert.ok(regionBounds('JP')![3]>45)
  assert.ok(regionBounds('KR')![1]<33.3)
  assert.ok(regionParts('FR').some(row=>row.region==='GF'))
  assert.ok(regionParts('US').some(row=>row.label==='하와이'))
  assert.equal(regionBounds('-99'),undefined)
  for(const [code,x,y] of [['SG',103.82,1.35],['VA',12.4534,41.9033]] as const) {
    const [w,s,e,n] = regionBounds(code)!
    assert.ok(w<=x && x<=e && s<=y && y<=n)
  }
})

test('모든 번들 도형의 ID와 지역 대응, 영국 네 단위와 미지정 코드',()=>{
  const world:GeoJSON.FeatureCollection = JSON.parse(readFileSync(new URL('../../assets/geo/world.geojson',import.meta.url),'utf8'))
  const seen = new Set<string>()
  const grouped = new Map<string,string>()
  for(const [code,rows] of Object.entries(countries)) for(const row of rows) grouped.set(row.part,code)
  for(const f of world.features) {
    const {region,part} = f.properties!
    assert.ok(!seen.has(part))
    seen.add(part)
    const id = part.split('-')[0] as keyof typeof units
    assert.ok(Object.hasOwn(units,id))
    assert.equal(region,units[id] ?? undefined)
    assert.equal(region,grouped.get(part))
    if (region) assert.match(region,/^[A-Z]{2}$/)
  }
  assert.deepEqual([units.SOL,units.CYN,units.KAS],[null,null,null])
  assert.deepEqual([units.ENG,units.SCT,units.WLS,units.NIR],['GB','GB','GB','GB'])
})

test('클러스터는 동일 좌표의 모든 여행을 원본 순으로 보존하고 타일 중복은 제외한다',()=>{
  const pins:MapPin[] = ['z','a','b'].map((key,i)=>({key,point:i===1 ? la : tokyo,kind:'visit',entryIds:[],label:key}))
  const index = pinIndex(pins,7)
  const [z,a,b] = index.data.features
  assert.equal(z.properties?.revision,7)
  assert.equal(z.properties?.copies,2)
  assert.equal(b.properties?.first,false)
  assert.deepEqual(index.group(pins[0]),[pins[0],pins[2]])
  assert.deepEqual(orderedMembers(pins,[b,a,z,b]),pins)
  assert.deepEqual(orderedMembers(pins,[b,z]),[pins[0],pins[2]])
})

test('핀 이름표는 공백을 정리한 뒤 유니코드 코드 포인트 20개만 남긴다',()=>{
  const pin:MapPin = {key:'a',point:tokyo,kind:'visit',label:'도쿄',entryIds:[]}
  const badge = (s?:string) => pinIndex([{...pin,badge:s}]).data.features[0].properties!.badge
  assert.equal(badge(),'')
  assert.equal(badge('  ₩312,000\n  부터  '),'₩312,000 부터')
  assert.equal(badge('𠮷'.repeat(21)),'𠮷'.repeat(20))
})

test('핀 운임은 여섯 언어의 숫자 묶음과 통화 앞 공백을 보존한다',()=>{
  const before = getLocale()
  try {
    for (const locale of ['ko-KR','en-US','ja-JP','zh-CN','fr-FR','es-ES'] as const) {
      showLocale(locale)
      const badge = formatMoney('321000','KRW')
      const pin:MapPin = {key:'KIX',point:tokyo,kind:'plan',label:'KIX',entryIds:[],badge}
      assert.equal(pinIndex([pin]).data.features[0].properties!.badge,badge,locale)
    }
  } finally { showLocale(before) }
})

test('앵커 반경은 군집 경계·물방울·대체 점을 CSS 픽셀로 구분한다',()=>{
  const pin:MapPin = {key:'a',point:tokyo,kind:'visit',label:'도쿄',entryIds:[]}
  assert.deepEqual([1,2,9,10,99,100,999,1000].map(n=>pinRadius(pin,n,true)),[24,16,16,18,18,21,21,24])
  assert.equal(pinRadius(pin,1,false),8)
  assert.equal(pinRadius({...pin,kind:'transit'},1,false),10)
  assert.equal(pinRadius({...pin,kind:'wish'},1,false),11)
  assert.equal(pinRadius(undefined,1,false),0)
})

test('한국어 약칭과 연도색, 썸네일은 지도 소스에 URL을 전송하지 않는다',()=>{
  assert.deepEqual(['TW','KP','TR','CN','US','GB','RU','CD','-99'].map(regionName),
    ['대만','북한','튀르키예','중국','미국','영국','러시아','콩고민주공화국','미지정'])
  const color = '#b586fb'
  const base = {key:'a',point:tokyo,kind:'visit' as const,label:'도쿄',entryIds:[],color}
  const index = pinIndex([base,{...base,key:'b',point:la,thumbnailUrl:'/api/media/abc/thumb'}])
  const [dot,image] = index.data.features
  assert.equal(dot.properties?.icon,'dot-visit-'+color)
  assert.equal(image.properties?.photo,true)
  assert.ok(!JSON.stringify(index.data).includes('/api/media/'))
  assert.equal(routeData([{from:tokyo,to:la,color,kind:'planned'}]).features[0].properties?.color,color)
})

test('지구본 지름과 남쪽부터 차오르는 경계, 동지·하지의 밤',()=>{
  const z = globeZoom(768,768*0.79,21.76,36.87)
  assert.ok(z>2.1 && z<2.2)
  const fill = fillTo([[[[0,0],[0,2],[2,2],[2,0],[0,0]]]],1)
  assert.equal(Math.max(...fill.coordinates[0][0].map(p=>p[1])),1)
  const june = nightMask(new Date('2026-06-21T12:00:00Z')).coordinates[0]
  const winter = nightMask(new Date('2026-12-21T12:00:00Z')).coordinates[0]
  assert.ok(june[0][1]<0 && winter[0][1]>0)
  assert.ok(june.find(p=>p[0]===0)![1]<-60)
})
