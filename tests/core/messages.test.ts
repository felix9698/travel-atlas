import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fixture, trip, uuid } from './http.ts'
import { serverText, messageOf, prepareWords, showLocale } from '../../src/i18n/index.ts'
import { holidayText } from '../../src/api/i18n/index.ts'
import { languageOf } from '../../shared/model.ts'
import type { MessageId, MessageRef, Holiday } from '../../shared/api.ts'
import { withKoreanSubstitutes } from '../../shared/planning.ts'

const contract=readFileSync('shared/api.ts','utf8')
const entries=[...contract.matchAll(/^  '([\w.]+)': (?:undefined|\{.+\}) \/\/ (.+)$/gm)]
const ids=entries.map(m=>m[1] as MessageId)
const codes=[...contract.split('export type ErrorCode =')[1].split('export type MessageParams')[0].matchAll(/'([A-Z_]+)'/g)].map(m=>m[1])
const details=ids.filter(id=>!id.startsWith('source.'))
const row=(name:string):Holiday=>({name,date:'2025-05-05',national:true,subdivisions:[],types:['Public']})

test('폴더판 서버 96쌍의 한국어 기준과 계약 대조 · 입력 비교용 토큰 9개 제외',()=>{
  const pairs:{file:string,text:string}[]=JSON.parse(readFileSync('tests/core/server-messages.json','utf8'))
  const originals=pairs.filter(p=>p.file.startsWith('server/'))
  const inputOnly=['비즈니스','비즈니스석','왕복','이코노미','일등석','일반석','편도','프리미엄 이코노미','프리미엄 일반석']
  const added=entries.filter(m=>['location.profileRequired','launcher.packageFailed','launcher.browserFailed'].includes(m[1]))
  const previous=originals.filter(row=>!added.some(m=>m[2].split('{url}')[0]===row.text))
  assert.equal(previous.length,96)
  assert.equal(new Set(ids).size,ids.length)
  assert.equal(ids.filter(k=>!k.startsWith('location.')).length,80)
  const location=readFileSync('server/location.ts','utf8')
  for (const row of entries.filter(m=>m[1].startsWith('location.'))) assert.ok(location.includes("'"+row[2]+"','"+row[1]+"'"))
  const used=new Set<string>()
  // Allow the original folder-version messages to be matched against the updated wording.
  const revised=new Map([
    ['복사는 끝났지만 이 PC에 새 위치를 저장하지 못했습니다. 이전 폴더를 계속 사용합니다. 대상에 남은 사본은 열 수 없습니다. 저장 공간과 권한을 확인하고 다른 빈 폴더에 다시 복사해 주세요.',
      '복사는 끝났지만 이 컴퓨터에 새 위치를 저장하지 못했습니다. 이전 폴더를 계속 사용합니다. 대상에 남은 사본은 열 수 없습니다. 저장 공간과 권한을 확인하고 다른 빈 폴더에 다시 복사해 주세요.'],
    ['기후 자료를 이 PC에 저장하지 못했습니다.','기후 자료를 이 컴퓨터에 저장하지 못했습니다.'],
    ['자료 폴더와 Dropbox 동기화 상태를 확인해 주세요.','자료 폴더와 접근 권한, 동기화 상태를 확인해 주세요.'],
    ['배포 파일 동기화를 확인한 뒤 다시 실행해 주세요.','프로그램 파일이 모두 있는지 확인한 뒤 다시 실행해 주세요.']
  ])
  const launcher=added.filter(m=>m[1].startsWith('launcher.')).map(m=>({file:'server/index.ts',text:m[2].split('{url}')[0]}))
  for(const {file,text:original} of [...previous,...launcher]){
    const text=revised.get(original)??original
    if(file==='server/flights.ts' && inputOnly.includes(text)) continue
    const hit=entries.find(m=>m[2].split('{url}').includes(text))
    assert.ok(hit,text)
    const source=readFileSync(file,'utf8')
    // Match the whole string literal so two launch errors can share a suffix.
    const start=source.indexOf("'"+text+"'")+1
    assert.ok(start>0,file+' '+text)
    // Verify the ID associated with this particular literal, even within files
    // that contain dozens of different errors. The launcher reuses constants.
    const variable=file==='server/index.ts' && source.slice(0,start).match(/const (\w+)='$/)?.[1]
    const tail=variable ? source.slice(source.indexOf('new Notice('+variable+',')) :
      source.slice(start+text.length)
    const refs=[...tail.matchAll(/'([\w.]+)'/g)].filter(m=>ids.includes(m[1] as MessageId))
    // The two paired ternaries select both the message and its ID by the same flag.
    const second=hit[1]==='check.originalDamaged' || hit[1]==='provider.rateLimited'
    assert.equal(refs[second?1:0]?.[1],hit[1],file+' '+text)
    if (hit[2].includes('{url}')) assert.ok(tail.includes("messageId:'"+hit[1]+"',params:{url}"))
    used.add(hit[1])
  }
  assert.deepEqual(ids.filter(k=>!k.startsWith('location.')&&!used.has(k)),['holidays.substitute'])
})

test('서버의 실제 오류·필드·자료 이슈는 한글 원문과 상세 ID를 함께 보낸다',async t=>{
  const {call,archive,http}=await fixture(t)
  const {error}=await (await http('lifecycle','PUT',{})).json()
  assert.deepEqual(error,{code:'METHOD_NOT_ALLOWED',message:'POST 요청이 필요합니다.',detail:{messageId:'request.postRequired'}})
  const data=trip()
  const invalid=await call('trips/'+data.id,'PUT',{data:{...data,title:''},base:null},422)
  assert.equal(invalid.detail.messageId,'request.invalidInput')
  assert.equal(invalid.fields['data.title'],'입력값을 확인해 주세요.')
  assert.deepEqual(invalid.fieldDetails['data.title'],{messageId:'request.invalidInput'})
  assert.equal((await call('settings','PUT',Buffer.from('{'),400)).detail.messageId,'request.invalidJson')
  await writeFile(join(archive,'trips',uuid()+'.json'),'{')
  const issue=(await call('index')).issues[0]
  assert.equal(issue.detail.messageId,'archive.unreadable')
  assert.equal(issue.message,'파일을 읽을 수 없습니다. 원본과 동기화 상태를 확인해 주세요.')
  assert.equal((await call('maintenance/check','POST',{scope:'index'})).issues[0].detail.messageId,'archive.unreadable')
})

test('서버에 보내기 전 사진 오류는 JSON 요청 오류와 구별하고 용량 단위를 보존한다',async()=>{
  const {importPhoto}=await import('../../src/api/photos.ts')
  const unreadable=new File([],'offline.jpg')
  const oversized=new File([],'large.jpg')
  Object.defineProperty(unreadable,'arrayBuffer',{value:async()=>{throw Error('read')}})
  Object.defineProperty(oversized,'size',{value:64*1024*1024+1})
  const read=await importPhoto(unreadable), size=await importPhoto(oversized)
  assert.ok(!read.ok && !size.ok)
  assert.equal(read.error.detail?.messageId,'media.invalidUpload')
  assert.equal(size.error.detail?.messageId,'media.tooLarge')
  assert.equal(messageOf(size.error),'사진 한 장의 크기는 최대 64MiB입니다.')
  try {
    for (const locale of ['en-US','ja-JP','zh-CN','fr-FR','es-ES'] as const) {
      await prepareWords(languageOf(locale))
      showLocale(locale)
      assert.doesNotMatch(messageOf(read.error),/JSON|[가-힣]/)
      assert.match(messageOf(size.error),/64\s*Mi[Bo]/)
    }
  } finally {showLocale('ko-KR')}
})

test('충돌 상세와 코드 기본값은 자료 변경과 현재 저장본을 모두 명시한다',async()=>{
  const expected={
    'en-US':'The data has changed. Review the current saved version.',
    'ja-JP':'データが変更されました。現在の保存版を確認してください。',
    'zh-CN':'数据已更改，请查看当前保存的版本。',
    'fr-FR':'Les données ont changé. Vérifiez la version enregistrée actuelle.',
    'es-ES':'Los datos han cambiado. Revisa la versión guardada actual.'
  } as const
  const error={code:'REV_CONFLICT',message:'자료가 변경되었습니다. 현재본을 확인해 주세요.'}
  try {
    for(const locale of Object.keys(expected) as (keyof typeof expected)[]){
      await prepareWords(languageOf(locale))
      showLocale(locale)
      assert.equal(messageOf({...error,detail:{messageId:'archive.revisionConflict'}}),expected[locale])
      assert.equal(messageOf(error),expected[locale])
    }
  } finally {showLocale('ko-KR')}
  assert.equal(messageOf(error),error.message)
})

test('한국어 원문·외국어 상세 키·코드 기본값·동적 인수·공휴일과 알 수 없는 공급자 원문',async()=>{
  const h=withKoreanSubstitutes([row("Children's Day"),row("Buddha's Birthday")])
  const original='서버가 보낸 원문'
  const error={code:'VALIDATION_FAILED',message:original,detail:{messageId:'draft.damaged'} as const}
  assert.equal(messageOf(error),original)
  for (const locale of ['en-US','ja-JP','zh-CN','fr-FR','es-ES'] as const) {
    const lang=languageOf(locale)
    await prepareWords(lang)
    showLocale(locale)
    const pack=await import('../../src/api/i18n/'+lang+'.ts')
    assert.deepEqual(Object.keys(pack.default).sort(),[...details,...codes.map(k=>'code.'+k)].sort())
    assert.equal(Object.keys(pack.holidays).length,13)
    const retry=pack.default['location.profileRequired']
    assert.match(retry,/2\s*(?:minutes|minutos|分)/u)
    assert.doesNotMatch(retry,/profil|perfil|プロファイル|配置文件/iu)
    for (const key of ['location.commitFailed','climate.cacheFailed']) assert.doesNotMatch(pack.default[key],/\bPC\b/u)
    for (const key of [...Object.keys(pack.default)]) {
      const render=pack.default[key]
      const text=typeof render==='function'?render({url:'URL_55',label:'LABEL_77'}):render
      assert.ok(text.length>0 && !/[가-힣]/.test(text),lang+' '+key)
      if (key==='launcher.edgeFailed'||key==='launcher.edgeMissing'||key==='launcher.browserFailed'||key==='holidays.substitute') {
        const marker=key==='holidays.substitute'?'LABEL_77':'URL_55'
        assert.equal(text.split(marker).length,2,lang+' '+key)
      }
    }
    for (const id of ids) {
      const ref={messageId:id,params:{url:'URL_55',label:'LABEL_77'}} as MessageRef
      const actual=serverText(original,ref)
      if(id.startsWith('source.')) assert.equal(actual,original)
      else assert.ok(actual && actual!==original,lang+' '+id)
    }
    assert.equal(messageOf(error),pack.default['draft.damaged'])
    assert.equal(messageOf({code:error.code,message:original}),pack.default['code.VALIDATION_FAILED'])
    assert.equal(messageOf({code:'UNKNOWN',message:original}),original)
    assert.equal(holidayText(row('unknown')), 'unknown')
    for(const value of Object.values(pack.holidays) as string[]) assert.ok(value && !/[가-힣]/.test(value))
    const holiday=holidayText(h.at(-1)!)
    if (lang==='zh') assert.equal(holiday,'儿童节、佛诞日替代公休日（按规则计算）')
    if (lang==='ja') assert.match(holiday,/こどもの日・釈迦誕生日/)
    if (lang==='fr') assert.ok(holiday.startsWith('Jour férié de remplacement\u00a0: '))
    if (lang==='es') assert.ok(holiday.startsWith('Festivo sustitutorio: '))
    assert.ok(holiday.includes(pack.holidays.children) && holiday.includes(pack.holidays.buddha))
    assert.notEqual(holidayText(h.at(-1)!,undefined,true),holiday)
    assert.ok(!/[가-힣]/.test(holiday))
  }
  showLocale('ko-KR')
  assert.equal(messageOf(error),original)
  assert.equal(holidayText(h.at(-1)!),h.at(-1)!.name)
})
