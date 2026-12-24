// 데모 전용 고정 자료. 지어낸 기록이며 그림은 모두 도형이다. 읽기 전용이고 개인 자료와 합치지 않는다.
import type { DateValue, Entry, Goal, Hash, LocalWhen, Photo, Place, PlanItem, TravelMode, Trip, Wish } from '../../shared/index.ts'
import art from './art.json' with { type:'json' }

type Art = keyof typeof art
const files = import.meta.glob<string>('./art/*.webp',{eager:true,query:'?url',import:'default'})
/** 해시 → 그림 주소 */
export const pictures:Record<Hash,string> = Object.fromEntries(Object.entries(art).map(([name,{hash}])=>[hash,files[`./art/${name}.webp`]]))

let serial = 0
const id = () => '00000000-0000-4000-8000-'+(++serial).toString(16).padStart(12,'0')
const photo = (name:Art,caption?:string):Photo => ({...art[name],mime:'image/webp',originalName:`예시 그림 ${name}.webp`,...(caption && {caption})})
export const date = (text:string):DateValue => !text ? {precision:'unknown'} :
  {precision:text.length === 4 ? 'year' : text.length === 7 ? 'month' : 'day',value:text} as DateValue

/** 이름, 나라, [경도, 위도], 날짜, 글, 그림들, 선택값 */
type Stop = [name:string,region:string,at:[number,number]|null,when:string,text?:string,art?:Art[],more?:{by?:TravelMode,love?:boolean,transit?:boolean,time?:string,title?:string,planItemId?:string}]
function trip(title:string,start:string,end:string,tags:string[],stops:Stop[],more:Partial<Trip> = {}):Trip {
  const tripId = id(), places:Place[] = [], entries:Entry[] = []
  for (const [name,region,at,when,text = '',arts = [],o = {}] of stops) {
    let place = places.find(p=>p.name === name)
    if (!place) {
      place = {id:id(),name,region,...(at && {position:{lng:at[0],lat:at[1],precision:'approximate' as const,source:'manual' as const}})}
      places.push(place)
    }
    const w:LocalWhen = {date:date(when),...(o.time && {time:o.time})}
    entries.push({id:id(),kind:o.transit ? 'transit' : 'visit',placeId:place.id,when:w,text,photos:arts.map(a=>photo(a)),favorite:!!o.love,
      ...(o.title && {title:o.title}),...(o.by && {inboundMode:o.by}),...(o.planItemId && {planItemId:o.planItemId})})
  }
  return {id:tripId,title,phase:'finished',start:date(start),end:date(end),tags,places,entries,plan:[],...more}
}

const kyoto:[number,number] = [135.775,35.004], jeju:[number,number] = [126.942,33.458]
const auroraWish = id(), auroraItem = id()

export const trips:Trip[] = [
  trip('간사이 봄','2016-05-06','2016-05-11',['걷기','골목'],[
    ['오사카','JP',[135.5,34.69],'2016-05-06','첫날은 비. 우산을 하나만 샀다.',['harbor']],
    ['교토 기온','JP',kyoto,'2016-05-08','비 그친 골목에 등이 하나씩 켜졌다.',['arch','lantern'],{by:'rail',love:true}],
    ['나라','JP',[135.83,34.68],'2016-05-10','사슴이 지도를 먹었다.',[],{by:'rail'}]
  ]),
  trip('방콕과 치앙마이','2016-10-19','2016-10-25',['강','야시장'],[
    ['방콕 왓아룬','TH',[100.489,13.744],'2016-10-21','강을 건너는 삼 분이 하루 중 제일 시원했다.',['spire']],
    ['치앙마이','TH',[98.98,18.79],'2016-10-23','등불 수백 개가 한꺼번에 올라갔다.',['lantern'],{by:'flight',love:true}]
  ]),
  trip('알프스에서 바다까지','2017-08-09','2017-08-20',['기차','산'],[
    ['루체른','CH',[8.31,47.05],'2017-08-10'],
    ['라우터브루넨','CH',[7.909,46.593],'2017-08-13','폭포 소리에 새벽 다섯 시에 깼다.',['peaks'],{by:'rail',love:true}],
    ['밀라노','IT',[9.19,45.46],'2017-08-16','',[],{by:'rail'}],
    ['베네치아','IT',[12.33,45.44],'2017-08-18','길을 잃을 때마다 다른 다리가 나왔다.',['harbor'],{by:'rail'}]
  ]),
  trip('리스본의 겨울','2018-12-20','2018-12-29',['언덕','전차'],[
    ['세비야','ES',[-5.99,37.39],'2018-12-20','오렌지 나무가 가로수였다.',['arch']],
    ['코메르시우 광장','PT',[-9.1365,38.7077],'2018-12-24','광장이 강 쪽으로 활짝 열려 있었다.',['harbor'],{by:'road',time:'10:20'}],
    ['리스본 대성당','PT',[-9.1326,38.7099],'2018-12-24','전차가 성당 앞에서 크게 휘었다.',['spire'],{by:'walk',time:'11:40'}],
    ['리스본 알파마','PT',[-9.1302,38.7118],'2018-12-24','언덕 끝에서 강이 갑자기 나타났다. 한참을 서 있었다.',['alfama','coast'],{by:'walk',time:'14:10',love:true}],
    ['상 조르즈 성','PT',[-9.1335,38.7139],'2018-12-24','성벽 위 공작이 제일 당당했다.',['terrace'],{by:'walk',time:'15:30'}],
    ['호시우 광장','PT',[-9.1394,38.7139],'2018-12-24','물결무늬 바닥에 불빛이 번졌다.',['night'],{by:'walk',time:'18:00'}],
    ['포르투','PT',[-8.61,41.15],'2018-12-27','다리 위층으로 걸어서 건넜다.',['isles'],{by:'rail'}]
  ]),
  trip('백야의 섬','2019-06-15','2019-06-22',['드라이브'],[
    ['레이캬비크','IS',[-21.9,64.15],'2019-06-16','자정에 선글라스를 썼다.'],
    ['비크 검은 해변','IS',[-19.008,63.404],'2019-06-19','밤 열한 시인데 아직 해가 있었다.',['coast'],{by:'road',love:true}]
  ]),
  trip('모래와 푸른 문','2019-09-29','2019-10-06',['사막'],[
    ['마라케시','MA',[-7.99,31.63],'2019-09-30','시장 골목은 지도보다 냄새로 찾았다.',['lantern']],
    ['메르주가','MA',[-4.01,31.08],'2019-10-03','모래가 식는 소리를 처음 들었다.',['dunes'],{by:'road',love:true}]
  ]),
  trip('제주 한 달','2020-10-01','2020-10-31',['섬','한 달 살기'],[
    ['성산 일출봉','KR',jeju,'2020-10','아침마다 다른 색이었다.',['isles']],
    ['부산','KR',[129.08,35.18],'2020-10-31','',[],{by:'flight'}]
  ]),
  // 같은 좌표를 다른 여행에서 다시 찾았다
  trip('다시 성산','2021-12-24','2021-12-26',['섬','겨울'],[
    ['성산 일출봉','KR',jeju,'2021-12-24','눈이 옆으로 내렸다. 그래도 올라갔다.',['snow'],{by:'flight'}]
  ]),
  trip('북쪽 베트남','2022-09-08','2022-09-14',['배','국수'],[
    ['하노이','VN',[105.85,21.03],'2022-09-09','국숫집 의자가 무릎보다 낮았다.'],
    ['하롱베이','VN',[107.05,20.91],'2022-09-11','섬을 세다가 마흔에서 그만뒀다.',['isles'],{by:'road',love:true}],
    ['사파','VN',[103.84,22.34],'2022-09-13','논이 계단처럼 구름으로 이어졌다.',['terrace'],{by:'road'}]
  ]),
  trip('두 대륙의 도시','2023-04-13','2023-04-21',['고양이'],[
    ['이스탄불 갈라타','TR',[28.974,41.0256],'2023-04-15','갈매기가 빵을 나보다 먼저 먹었다.',['spire']],
    ['괴레메','TR',[34.83,38.64],'2023-04-18','풍선이 해보다 먼저 떴다.',['dunes'],{by:'flight',love:true}]
  ]),
  // 날짜변경선을 동쪽으로 넘는다: 피지(+177) → 사모아(-171)
  trip('날짜를 두 번 산 여름','2023-12-28','2024-01-07',['섬','연말'],[
    ['시드니','AU',[151.215,-33.857],'2023-12-30','한여름의 연말은 아무래도 이상하다.',['harbor'],{by:'flight'}],
    ['난디','FJ',[177.42,-17.78],'2024-01-02','바다가 아홉 가지 파랑이었다.',['isles'],{by:'flight'}],
    ['아피아','WS',[-171.77,-13.83],'2024-01-05','어제로 돌아온 줄 알았다.',['coast'],{by:'flight',love:true}]
  ]),
  trip('눈의 홋카이도','2024-02-08','2024-02-13',['눈','온천'],[
    ['삿포로','JP',[141.35,43.06],'2024-02-09','눈이 소리를 다 가져갔다.',['snow']],
    ['오타루','JP',[141,43.19],'2024-02-11','운하에 촛불을 띄웠다.',['lantern'],{by:'rail'}],
    ['교토 기온','JP',kyoto,'2024-02-13','팔 년 만의 같은 골목. 가게 하나만 그대로였다.',['arch'],{by:'flight',love:true}]
  ]),
  trip('희망봉 쪽으로','2024-07-02','2024-07-10',['바람'],[
    ['도하','QA',[51.61,25.26],'2024-07-02','',[],{transit:true}],
    ['케이프타운','ZA',[18.42,-33.96],'2024-07-06','구름이 산을 식탁보처럼 덮고 있었다.',['peaks'],{by:'flight',love:true}]
  ]),
  // 달까지만 기억나는 여행
  trip('라자스탄','2025-10','2025-10',['성'],[
    ['델리','IN',[77.21,28.61],'2025-10'],
    ['자이살메르','IN',[70.91,26.91],'2025-10','성벽이 해 질 때까지 색을 바꿨다.',['dunes'],{by:'rail'}]
  ]),
  trip('트롬쇠의 밤','2026-02-11','2026-02-16',['오로라'],[
    ['트롬쇠','NO',[18.96,69.65],'2026-02-13','초록 커튼이 머리 위에서 접혔다 펴졌다.',['night','snow'],{by:'flight',love:true,planItemId:auroraItem}]
  ],{plan:[{id:auroraItem,kind:'place',title:'오로라 보기',when:{date:date('2026-02-13')},checked:true,note:'',wishId:auroraWish}]}),
  trip('초원의 여름','2026-06-11','2026-06-17',['별'],[
    ['울란바토르','MN',[106.92,47.92],'2026-06-12'],
    ['테를지','MN',[107.42,47.9],'2026-06-14','별이 너무 많아서 별자리를 못 찾았다.',['night'],{by:'road',love:true}]
  ]),
  // 나라만 아는 방문: 좌표 없음. 하나는 연도만, 하나는 날짜 미상
  trip('출장길 하루','2022','2022',['출장'],[['싱가포르','SG',null,'2022','창밖 비만 보다 왔다.']]),
  trip('사진첩에 없는 여행','','',[],[['캐나다','CA',null,'','단풍이 있었던 것만 기억난다.']]),
  (() => {
    const t = trip('안데스 준비','2027-04-10','2027-04-22',['계획'],[],{phase:'planning',budget:{amount:'4200000',currency:'KRW'}})
    const stops:[string,[number,number],string,TravelMode][] = [
      ['리마',[-77.04,-12.05],'2027-04-11','flight'],['쿠스코',[-71.97,-13.53],'2027-04-13','flight'],['마추픽추',[-72.545,-13.163],'2027-04-15','rail']]
    for (const [name,[lng,lat],day,mode] of stops) {
      const place:Place = {id:id(),name,region:'PE',position:{lng,lat,precision:'city',source:'manual'}}
      const item:PlanItem = {id:id(),kind:'place',title:name,when:{date:date(day)},placeId:place.id,mode,checked:false,note:''}
      t.places.push(place); t.plan.push(item)
    }
    t.plan.push({id:id(),kind:'task',title:'고산병 약 알아보기',when:{date:date('')},checked:false,note:''})
    return t
  })()
]
const wish = (title:string,region:string,[lng,lat]:[number,number],months:number[],reason:string,priority:Wish['priority'],airports:string[],wishId = id()):Wish =>
  ({id:wishId,title,region,position:{lng,lat,precision:'city',source:'manual'},months,reason,priority,airports})
export const wishes:Wish[] = [
  wish('파타고니아 트레킹','AR',[-72.89,-49.33],[11,12,1],'바람에 기대서 걸어 보고 싶다.','high',['FTE']),
  wish('사마르칸트','UZ',[66.96,39.65],[4,5,9,10],'푸른 타일을 직접 보고 싶다.','normal',['SKD']),
  wish('페로 제도','FO',[-6.77,62.01],[6,7],'양이 사람보다 많다는 섬.','normal',['FAE']),
  wish('오로라 보기','NO',[18.96,69.65],[1,2,3],'다녀왔다. 또 가고 싶다.','low',['TOS'],auroraWish)
]
export const goals:Goal[] = [
  {id:id(),title:'스무 나라',metric:'regions',target:20},
  {id:id(),title:'2026년에 열흘 기록하기',metric:'recordedDays',target:10,start:'2026-01-01',end:'2026-12-31'},
  {id:id(),title:'북쪽 하늘 소원',metric:'wishes',wishIds:[auroraWish],target:1}
]
