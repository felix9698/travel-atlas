import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'
import aliases from '../../assets/data/airport-names.json' with {type:'json'}
import airports from '../../assets/data/airports.json' with {type:'json'}
import cityNames from '../../assets/geo/cities.json' with {type:'json'}
import { countries, countryDisplay } from '../../src/api/countries.ts'

const languages=['en','ja','zh','fr','es'] as const
// Join on the independent Korean labels, never on the translation being tested.
const places:{properties:{name:string,region?:string,city?:boolean}}[]=JSON.parse(readFileSync('assets/geo/labels.geojson','utf8')).features
const cityRows=places.filter(f=>f.properties.city)
function ordinal(name:string,code?:string) {
  const matches=cityRows.flatMap(({properties:p},i)=>p.name===name &&
    (!code || p.region===code || (code==='XK'&&!p.region)) ? [i] : [])
  assert.equal(matches.length,1,name)
  return matches[0]
}

test('국가 표와 도시 표가 공유하는 수도는 다섯 언어에서 동일하게 표시한다',()=>{
  const missing:string[]=[],differences:string[]=[]
  let count=0
  for(const c of countries){
    for (const [index,name] of c.capitalsKo.entries()) {
      if (!cityRows.some(f=>f.properties.name===name)) {missing.push(c.cca2);continue}
      const i=ordinal(name,c.cca2)
      count++
      for (const lang of languages) {
        const value=countryDisplay(c.cca2,lang)!.capitals[index]
        if (value!==cityNames[lang][i]) differences.push([c.cca2,lang,value,cityNames[lang][i]].join(' '))
      }
    }
  }
  assert.deepEqual(missing,['BI','CK','FO','NU'])
  assert.equal(count,215)
  assert.deepEqual(differences,[])
})

test('공항 약칭의 도시 부분과 지도 도시명이 다섯 언어에서 일치한다',()=>{
  const served:Partial<Record<keyof typeof aliases,string>>={
    ICN:'서울특별시',GMP:'서울특별시',PUS:'부산광역시',KWJ:'광주광역시',
    KIX:'오사카시',ITM:'오사카시',NRT:'도쿄도',HND:'도쿄도',FUK:'후쿠오카시',CTS:'삿포로시',NGO:'나고야시',
    TPE:'타이베이시',TSA:'타이베이시',BKK:'방콕',DMK:'방콕',DAD:'다낭',SGN:'호찌민시',HAN:'하노이',
    SIN:'싱가포르',HKG:'홍콩',PVG:'상하이시',PEK:'베이징시',JFK:'뉴욕',LAX:'로스앤젤레스',
    CDG:'파리',LHR:'런던',LIS:'리스본',FCO:'로마',BCN:'바르셀로나',MAD:'마드리드',IST:'이스탄불',
    SYD:'시드니',LIM:'리마',CUZ:'쿠스코',FTE:'엘칼라파테',SKD:'사마르칸트',TOS:'트롬쇠'
  }
  // No matching city in the source, or a prefecture / island group rather than a city.
  assert.deepEqual(Object.keys(aliases).filter(code=>!(code in served)).sort(),['CJJ','CJU','FAE','MWX','OKA','OPO','TAE','UKB'])
  const differences:string[]=[]
  for(const code of Object.keys(served) as (keyof typeof aliases)[]){
    const region=airports.find(a=>a.iata===code)?.region
    assert.ok(region)
    const i=ordinal(served[code]!,region)
    for (const [k,lang] of languages.entries()) {
      const city=cityNames[lang][i], label=aliases[code][k]
      if(label!==city && !label.startsWith(city+' ')) differences.push([code,lang,label,city].join(' '))
      if(code==='ICN')assert.equal(label,city+' '+cityNames[lang][ordinal('인천광역시',region)])
    }
  }
  assert.deepEqual(differences,[])
})
test('오프라인으로 한국어 지명·공항과 거리, 여권 기준일을 조회한다',async()=>{
  const hook=registerHooks({
    load(url,ctx,next) {
      if (!url.startsWith('file:') || !url.endsWith('?raw')) return next(url,ctx)
      return {format:'module',shortCircuit:true,source:'export default '+JSON.stringify(readFileSync(new URL(url),'utf8'))}
    }
  })
  try {
    const {cityOf,countries,country,countryDisplay,searchAirports,nearestAirports,searchLocalPlaces,visaReference}=await import('../../src/api/catalog.ts')
    assert.ok(country('KR')?.currencies.includes('KRW'))
    assert.equal(countries.filter(c=>c.capitalsKo.length).length,217)
    for (const c of countries) {
      assert.ok(!c.capitalsKo.length || c.capitalsKo.length===c.capitals.length)
      for (const name of c.capitalsKo) assert.match(name,/[가-힣]/)
    }
    assert.deepEqual(country('kr')?.capitalsKo,['서울특별시'])
    assert.deepEqual(country('JP')?.capitalsKo,['도쿄도'])
    assert.deepEqual(country('FR')?.capitalsKo,['파리'])
    assert.deepEqual(country('NE')?.capitalsKo,['니아메'])
    assert.deepEqual(country('ZA')?.capitalsKo,['프리토리아','블룸폰테인','케이프타운'])
    assert.deepEqual(country('KZ')?.capitals,['Astana'])
    assert.deepEqual(country('KZ')?.capitalsKo,['아스타나'])
    assert.deepEqual(countryDisplay('KZ','ko')?.capitals,['아스타나'])
    assert.deepEqual(country('BQ')?.capitalsKo,[]) // Oranjestad in Aruba is a different place.
    assert.deepEqual(country('AQ')?.capitalsKo,[])
    assert.equal(countryDisplay('ZZ','ko'),undefined)
    assert.equal(countryDisplay('TW','zh')?.name,'台湾')
    assert.deepEqual(countryDisplay('CV','zh')?.capitals,['普拉亚'])
    assert.deepEqual(countryDisplay('GT','zh')?.capitals,['危地马拉城'])
    assert.deepEqual(countryDisplay('NI','zh')?.capitals,['马那瓜'])
    assert.deepEqual(countryDisplay('SC','zh')?.capitals,['维多利亚'])
    assert.deepEqual(countryDisplay('JP','ja')?.capitals,['東京'])
    assert.equal(countryDisplay('TW','ja')?.name,'台湾')
    assert.ok(searchAirports('台湾',20,'ja').some(a=>a.iata==='TPE'))
    for(const code of ['CD','CG','GS','MF','SX']){
      assert.equal(countryDisplay(code,'zh')?.name,new Intl.DisplayNames('zh-CN',{type:'region'}).of(code))
    }
    assert.deepEqual(countryDisplay('UA','ja')?.capitals,['キーウ'])
    assert.deepEqual(countryDisplay('BE','ja')?.capitals,['ブリュッセル'])
    assert.equal(countryDisplay('AX','fr')?.name,'Îles Åland')
    assert.equal(countryDisplay('DJ','es')?.name,'Yibuti')
    assert.equal(countryDisplay('KR','en')?.name,'South Korea')
    assert.equal(countryDisplay('KR','fr')?.name,'Corée du Sud')
    assert.equal(countryDisplay('KR','es')?.name,'Corea del Sur')
    for (const c of countries) {
      assert.deepEqual(countryDisplay(c.cca2,'ko'),{name:c.name,capitals:c.capitalsKo.length?c.capitalsKo:c.capitals})
      for (const language of ['en','ja','zh','fr','es'] as const) {
        const display=countryDisplay(c.cca2,language)!
        assert.ok(display.name && !/[가-힣]/.test(display.name))
        assert.equal(display.capitals.length,c.capitals.length)
        if (!c.capitalsKo.length) assert.deepEqual(display.capitals,c.capitals)
      }
    }
    assert.equal(searchAirports('icn')[0].iata,'ICN')
    assert.ok(searchAirports('오사카').some(a=>a.iata==='KIX'))
    assert.equal(searchAirports('인천')[0].iata,'ICN')
    const nearby=nearestAirports({lat:37.4691,lng:126.451})
    assert.equal(nearby[0].iata,'ICN')
    assert.equal(cityOf(nearby[0]),'서울 인천')
    assert.equal(cityOf(nearby[0],'zh'),'首尔 仁川')
    assert.equal(Object.keys(aliases).length,45)
    const seoul=searchLocalPlaces('서울').find(p=>p.kind==='city' && p.region==='KR')!
    const translations={en:'Seoul',ja:'ソウル',zh:'首尔',fr:'Séoul',es:'Seúl'}
    for (const language of ['en','ja','zh','fr','es'] as const) {
      for (const iata of Object.keys(aliases)) {
        const a=searchAirports(iata,1,language)[0]
        assert.equal(a.iata,iata)
        const display=cityOf(a,language)
        assert.ok(display && !/[가-힣]/.test(display))
        assert.ok(searchAirports(display,40,language).some(v=>v.iata===iata))
      }
      for (const query of ['서울','Seoul',translations[language]]) {
        const localized=searchLocalPlaces(query,20,language).find(p=>p.sourceId===seoul.sourceId)
        assert.equal(localized?.name,translations[language])
        assert.deepEqual(localized?.point,seoul.point)
      }
      for (const q of ['인천','Seoul',cityOf(nearby[0],language)]) {
        assert.ok(searchAirports(q,12,language).some(a=>a.iata==='ICN'))
      }
      assert.ok(searchLocalPlaces(countryDisplay('KR',language)!.name,20,language).some(p=>p.kind==='country' && p.region==='KR'))
    }
    assert.equal(cityOf(nearby[0],'ko'),cityOf(nearby[0]))
    assert.deepEqual(searchAirports('인천',3,'ko'),searchAirports('인천',3))
    assert.deepEqual(searchLocalPlaces('서울',3,'ko'),searchLocalPlaces('서울',3))
    for (const [q,code,name] of [['간사이국제공항','KIX','오사카 간사이'],['김해','PUS','부산'],
      ['호치민','SGN','호찌민'],['리스본','LIS','리스본'],['트롬쇠','TOS','트롬쇠']]) {
      const airport=searchAirports(q).find(a=>a.iata===code)
      assert.ok(airport)
      assert.equal(cityOf(airport),name)
    }
    assert.equal(cityOf({iata:'ZZZ',city:'City',name:'Airport'}),'City')
    assert.equal(cityOf({iata:'ZZZ',city:'',name:'Airport'}),'Airport')
    assert.ok(nearby[0].distanceKm<0.01 && nearby[1].distanceKm>nearby[0].distanceKm)
    assert.ok(searchLocalPlaces('서울').some(s=>s.region==='KR'))
    assert.equal(visaReference('KR','JP')?.asOf,'2025-01-12')
    assert.notEqual(visaReference('US','JP')?.value,undefined)
    assert.equal(visaReference('KR','KR'),undefined)
  } finally {hook.deregister()}
})
