// Run deliberately when refreshing the bundled data. No downloads in the app or normal build.
import { readFile, writeFile } from 'node:fs/promises'
import units from '../geo/units.json' with {type:'json'}
const countries='mledoze/countries/b308798e6a52c231b192eec2fcefeb886a7e16bc'
const places='nvkelso/natural-earth-vector/ca96624a56bd078437bca8184e78163e5039ad19/geojson/ne_10m_populated_places.geojson'
const airports='davidmegginson/ourairports-data/0a94ee13350a96ed1572b891f7f66abe30a39b3b'
const visas='ilyankou/passport-index-dataset/a46dbc872002e01f6465a69071a7ed5b6dc8fc7b'
async function download(source) {
  const r=await fetch('https://raw.githubusercontent.com/'+source,{redirect:'error'})
  if (!r.ok) throw Error('Source unavailable '+r.status)
  return r.text()
}
function* csv(text) {
  let row=[],field='',quoted=false
  for(let i=0;i<=text.length;i++){
    const char=text[i] ?? '\n'
    if(char==='"'){
      if (quoted && text[i+1]==='"') { field+='"'; i++ }
      else quoted=!quoted
    } else if (!quoted && (char===',' || char==='\n')) {
      row.push(field.trim());field=''
      if (char==='\n') { if (row.length>1) yield row; row=[] }
    } else if (char!=='\r') field+=char
  }
  if (quoted) throw Error('Incomplete CSV')
}
const [countryText,airportText,passports,license,placesText]=await Promise.all([
  download(countries+'/countries.json'),download(airports+'/airports.csv'),
  download(visas+'/passport-index-tidy-iso2.csv'),download(visas+'/LICENSE'),download(places)
])
// Match the supplied capital, never substitute the largest city or a former capital.
const key=name=>name.replace(/^City of /i,'').normalize('NFD').toLowerCase().replace(/[\p{M}\p{P}\s]/gu,'')
const cities=JSON.parse(placesText).features.map(f=>f.properties)
  .filter(p=>p.FEATURECLA.includes('capital') && /[가-힣]/.test(p.NAME_KO))
  .map(p=>({
    region:units[p.ADM0_A3] ?? p.ISO_A2, primary:p.ADM0CAP, p,
    names:Object.entries(p).filter(([k,v])=>/^NAME(?:_[A-Z]{2,3})?$/.test(k) && v).map(([,v])=>key(v))
  }))
// Reviewed public labels (see NOTICE.md). Limit each correction to its region:
// the same city name elsewhere need not have the same local spelling.
const regionLabels={
  ja:{TW:'台湾'},
  zh:{TW:'台湾',CD:'刚果（金）',CG:'刚果（布）',MF:'法属圣马丁',SX:'荷属圣马丁',GS:'南乔治亚和南桑威奇群岛'},
  fr:{AX:'Îles Åland',SX:'Sint Maarten',PW:'Palaos',CV:'Cap-Vert',SA:'Arabie saoudite',EH:'Sahara occidental'},
  es:{SL:'Sierra Leona',DJ:'Yibuti',AX:'Islas Åland',VG:'Islas Vírgenes Británicas',CC:'Islas Cocos',FO:'Islas Feroe'}
}
const capitalLabels={
  ko:{KZ:'아스타나'},
  en:{IS:'Reykjavík',MN:'Ulaanbaatar',NC:'Noumea',PF:'Papeete',SM:'San Marino',US:'Washington',YE:'Sanaa'},
  ja:{UA:'キーウ',BE:'ブリュッセル',KR:'ソウル',CN:'北京',JP:'東京',TW:'台北',KZ:'アスタナ'},
  zh:{CV:'普拉亚',GT:'危地马拉城',NI:'马那瓜',SC:'维多利亚',MM:'内比都',SA:'利雅得',CR:'圣何塞',
    RW:'基加利',BW:'哈博罗内',DJ:'吉布提市',GM:'班珠尔',BZ:'贝尔莫潘',JM:'金斯敦',BM:'汉密尔顿',
    KM:'莫罗尼',US:'华盛顿',KZ:'阿斯塔纳'},
  fr:{KZ:'Astana'},es:{KZ:'Astaná'}
}
function capitalNames(code,capitals=[],language='KO') {
  const names=capitals.map(name=>{
    const normalized=key(name)
    const matches=cities.filter(c=>c.region===code && c.names.includes(normalized))
    const unique=matches.length>1 ? matches.filter(c=>c.primary) : matches
    return unique.length===1 ? unique[0].p['NAME_'+language] : undefined
  })
  // The UI chooses one whole array. Keep the original ordering of multiple capitals.
  return names.every(Boolean) ? names : []
}
const list=JSON.parse(countryText).map(c=>({
  cca2:c.cca2,name:c.translations.kor?.common || c.name.common,english:c.name.common,
  capitals:c.capital ?? [],capitalsKo:capitalNames(c.cca2,c.capital),
  ja:[c.translations.jpn.common,capitalNames(c.cca2,c.capital,'JA')],
  zh:[c.translations.zho.common,capitalNames(c.cca2,c.capital,'ZH')],
  fr:[c.translations.fra.common,capitalNames(c.cca2,c.capital,'FR')],
  es:[c.translations.spa.common,capitalNames(c.cca2,c.capital,'ES')],
  currencies:Object.keys(c.currencies ?? {}),languages:Object.values(c.languages ?? {})
})).sort((a,b)=>a.cca2.localeCompare(b.cca2))
const byCode=new Map(list.map(c=>[c.cca2,c]))
for (const [lang,names] of Object.entries(regionLabels)) {
  for (const [code,name] of Object.entries(names)) byCode.get(code)[lang][0]=name
}
for (const [lang,names] of Object.entries(capitalLabels)) {
  for (const [code,name] of Object.entries(names)) {
    const row=byCode.get(code)
    if (row?.capitals.length!==1) throw Error('Check capital correction: '+code)
    // The pinned Natural Earth capital for KZ still uses the former name Nur-Sultan.
    if (lang==='en') row.capitalsEn=[name]
    else if (lang==='ko') row.capitalsKo=[name]
    else row[lang][1]=[name]
  }
}
const coverage=list.filter(c=>c.capitalsKo.length).length
if (coverage!==217) throw Error('Check Korean capital names and update NOTICE.md: '+coverage)
for(const language of ['ja','zh','fr','es']){
  if (list.some(c=>!c[language][0] || c[language][1].length!==c.capitalsKo.length))
    throw Error('Check country and capital names: '+language)
}
const fields=csv(airportText)
const head=fields.next().value
const records=[]
for (const row of fields) {
  const cell=k=>row[head.indexOf(k)]
  if (cell('scheduled_service')!=='yes' || !/^[A-Z]{3}$/.test(cell('iata_code'))) continue
  if (!cell('longitude_deg') || !cell('latitude_deg')) throw Error('Missing coordinates')
  const aliases=cell('keywords').split(',').filter(s=>/[가-힣]/.test(s)).join(' ')
  records.push({iata:cell('iata_code'),name:cell('name'),region:cell('iso_country'),city:cell('municipality'),
    point:{lat:Number(cell('latitude_deg')),lng:Number(cell('longitude_deg'))},...(aliases?{aliases}:{})})
}
records.sort((a,b)=>a.iata.localeCompare(b.iata))
const matrix={}
let pairs=0
for (const [p,d,v] of csv(passports)) {
  if (!/^[A-Z]{2}$/.test(p) || !/^[A-Z]{2}$/.test(d) || d===p || !v) continue
  ;(matrix[p]??={})[d]=v
  pairs++
}
if (list.length<200 || !records.some(a=>a.iata==='ICN') || !matrix.KR?.JP) throw Error('Missing source records')
for (const [name,body] of Object.entries({'countries.json':JSON.stringify(list),'airports.json':JSON.stringify(records),
    'passports.json':JSON.stringify(matrix),'PASSPORT-LICENSE.txt':license})) {
  const path=new URL(name,import.meta.url)
  if (await readFile(path,'utf8').catch(e=>{if(e.code!=='ENOENT')throw e}) !== body) await writeFile(path,body)
}
console.log(list.length,'countries',coverage,'with Korean capital names',records.length,'airports',pairs,'passport pairs')
