import { test } from 'node:test'
import assert from 'node:assert/strict'
import { holidays } from '../../server/services.ts'
import { holidayWindows, identifyHoliday, withKoreanSubstitutes } from '../../shared/planning.ts'
import type { Holiday } from '../../shared/api.ts'

const row=(date:string,name:string):Holiday=>({date,name,national:true,types:['Public'],subdivisions:[]})
const added=(...rows:Holiday[])=>withKoreanSubstitutes(rows).filter(h=>h.computed).map(h=>h.date)
const dates=(days:Holiday[])=>days.map(d=>d.date.slice(5))
// KR/2027, Nager 원자료 17건. 월력요항의 달력상 공휴일 24건·실질 72일·주 5일제 119일·연휴 10회.
// https://www.kasa.go.kr/prog/plcyBrf/brief/kor/sub01_01_04/view.do?mno=sub01_01_04&plcyBrfNo=431
const data=[
  ['01-01',"New Year's Day"],['02-06','Lunar New Year'],['02-07','Lunar New Year'],['02-08','Lunar New Year'],
  ['03-01','Independence Movement Day'],['05-01','Labour Day'],['05-05',"Children's Day"],['05-13',"Buddha's Birthday"],
  ['06-06','Memorial Day'],['07-17','Constitution Day'],['08-15','Liberation Day'],
  ['09-14','Chuseok'],['09-15','Chuseok'],['09-16','Chuseok'],
  ['10-03','National Foundation Day'],['10-09','Hangul Day'],['12-25','Christmas Day']
]
const raw=data.map(([date,name])=>({date:'2027-'+date,name,countryCode:'KR',nationalHoliday:true,holidayTypes:['Public']}))

test('식별자가 없던 데모의 계산일도 명칭이 모두 일치할 때만 식별한다',()=>{
  const h={...row('2028-10-05','개천절·추석 대체공휴일 (규칙 계산)'),computed:true}
  assert.deepEqual(identifyHoliday(h,'KR').holidayIds,['foundation','chuseok'])
  assert.equal(identifyHoliday(h,'JP').holidayId,undefined)
  assert.equal(identifyHoliday({...h,name:'개천절·미상 대체공휴일 (규칙 계산)'},'KR').holidayId,undefined)
  assert.equal(h.name,'개천절·추석 대체공휴일 (규칙 계산)')
})

test('공휴일 식별자는 원명과 계산식을 보존하고 미등록 명칭을 건드리지 않는다',async()=>{
  const all=await holidays(async()=>[...raw,{...raw[0],name:'provider.unknown',date:'2027-02-21'}],{region:'KR',year:2027})
  assert.equal(new Set(all.filter(h=>h.holidayId).map(h=>h.holidayId)).size,13)
  assert.equal(all.find(h=>h.name==='provider.unknown')?.holidayId,undefined)
  assert.equal(all.find(h=>h.name==='Lunar New Year')?.holidayId,'seollal')
  const sub=all.find(h=>h.date==='2027-02-09')
  assert.equal(sub?.holidayId,'seollal')
  assert.equal(sub?.name,'설날 대체공휴일 (규칙 계산)')
  assert.deepEqual(sub?.detail,{messageId:'holidays.substitute',params:{label:'설날'}})
  const overlap=withKoreanSubstitutes([row('2025-05-05',"Children's Day"),row('2025-05-05',"Buddha's Birthday")])
  assert.deepEqual(overlap.at(-1)?.holidayIds,['children','buddha'])
})

test('한국 조회 → 2027 월력요항 달력·주말 합계와 연차 없는 연휴 전 구간 일치',async()=>{
  const result=await holidays(async()=>raw,{region:'KR',year:2027})
  const calc=result.filter(h=>h.computed)
  assert.deepEqual(dates(calc),['02-09','05-03','07-19','08-16','10-04','10-11','12-27'])
  assert.ok(calc.every(h=>h.name.includes('규칙 계산') && h.computed===true))
  assert.equal(result.filter(h=>!('computed' in h)).length,17)
  assert.deepEqual(dates(result),['01-01','02-06','02-07','02-08','02-09','03-01','05-01','05-03','05-05','05-13',
    '06-06','07-17','07-19','08-15','08-16','09-14','09-15','09-16','10-03','10-04','10-09','10-11','12-25','12-27'])
  const calendar=new Set(result.map(r=>r.date))
  for (const [weekday,total] of [[0,72],[6,119]]) {
    for(let k=0;k<365;k++) {
      const date=new Date(Date.UTC(2027,0,1+k))
      if (date.getUTCDay()===weekday) calendar.add(date.toISOString().slice(0,10))
    }
    assert.equal(calendar.size,total)
  }
  assert.deepEqual(holidayWindows(result,0).map(w=>w.start.slice(5)+'~'+w.end.slice(5)),[
    '01-01~01-03','02-06~02-09','02-27~03-01','05-01~05-03','07-17~07-19',
    '08-14~08-16','09-14~09-16','10-02~10-04','10-09~10-11','12-25~12-27'])
  const bridge=holidayWindows(result,1).find(w=>w.start==='2027-05-01' && w.end==='2027-05-05')
  assert.deepEqual(bridge?.leaveDates,['2027-05-04'])
  assert.ok(bridge?.holidays.some(h=>h.computed))
  assert.deepEqual(withKoreanSubstitutes(result),result)
  assert.equal((await holidays(async()=>raw.map(h=>({...h,countryCode:'JP'})),{region:'JP',year:2027})).length,17)
})

test('2025 같은 평일의 두 명칭은 대체일 1개, 일요일 추석은 연휴가 끝난 뒤',()=>{
  assert.deepEqual(added(row('2025-05-05',"Children's Day"),row('2025-05-05',"Buddha's Birthday")),['2025-05-06'])
  assert.deepEqual(added(...['05','06','07'].map(d=>row('2025-10-'+d,'추석'))),['2025-10-08'])
  assert.deepEqual(added(row('2025-03-01','삼일절'),row('2025-03-03','Independence Movement Day (observed)')),[])
})
test('2026 부처님오신날 일요일, 추석 토요일, 현충일 토요일',()=>{
  assert.deepEqual(added(row('2026-05-24',"Buddha’s Birthday"),row('2026-06-06','현충일'),
    ...['24','25','26'].map(d=>row('2026-09-'+d,'Chuseok'))),['2026-05-25'])
})
test('2027 설 토·일·월, 2028 평일 개천절과 추석 중복, 신정 토요일',()=>{
  assert.deepEqual(added(...['06','07','08'].map(d=>row('2027-02-'+d,'설날'))),['2027-02-09'])
  assert.deepEqual(added(row('2028-01-01','신정'),row('2028-10-03','개천절'),
    ...['02','03','04'].map(d=>row('2028-10-'+d,'추석'))),['2028-10-05'])
})
test('어린이날 토요일 실제 2018년과 모의 토요일, 대체일 중복 및 임시·선거일 건너뛰기',()=>{
  assert.deepEqual(added(row('2018-05-05','어린이날')),['2018-05-07'])
  // 2025~2028년에는 5월 5일이 토요일인 해가 없으므로 아래만 가상 배치한다.
  assert.deepEqual(added(row('2028-05-06','어린이날'),row('2028-05-07','부처님 오신 날'),
    row('2028-05-08','임시공휴일'),row('2028-05-09','Election Day')),['2028-05-10','2028-05-11'])
  assert.deepEqual(added(row('2028-05-05','어린이날'),row('2028-05-05','부처님 오신 날')),['2028-05-08'])
})
test('동일 명칭 중복·임시공휴일·선거일·지역 기념일은 평일 중복 사유가 아니다',()=>{
  const h=row('2028-05-05','어린이날')
  assert.deepEqual(added(h,h,row(h.date,'임시공휴일'),row(h.date,'Election Day'),
    {...row(h.date,'부처님오신날'),national:false},{...row(h.date,'부처님오신날'),types:['Observance']}),[])
})
