// 같은 자리, 다른 해의 한국어. 키와 인수의 기준이다.
export const ko = {
  'cmp.title':'같은 자리, 다른 해',
  'cmp.two':'두 기록',
  'cmp.same':'같은 자리',
  'cmp.width':'앞선 사진이 보이는 너비',
  'cmp.shown':({date,n}:{date:string,n:number})=>`${date} 사진 ${n}%`,
  'cmp.photosOf':({date}:{date:string})=>`${date}의 사진`,
  'cmp.nth':({n}:{n:number})=>`${n}번째 사진`,
  'cmp.close':'닫기',
  'cmp.lost':'견줄 기록을 찾을 수 없습니다',
  'cmp.lostMeta':'지웠거나 다른 창에서 바뀌었을 수 있습니다.',
  'cmp.none':'아직 견줄 짝이 없습니다',
  'cmp.noneMeta':'같은 곳을 다른 해에 다시 찾아 사진을 남기면 두 장을 나란히 볼 수 있습니다.',
  'cmp.back':'돌아가기',
  'apart.days':({n}:{n:number})=>`${n}일 뒤`,
  'apart.sameDay':'같은 날',
  'apart.aboutYears':({n}:{n:number})=>`약 ${n}년 뒤`,
  'apart.sameYear':'같은 해',
  'apart.years':({n}:{n:number})=>`${n}년`,
  'apart.months':({n}:{n:number})=>`${n}달`,
  'apart.both':({years,months}:{years:string,months:string})=>`${years} ${months}`,
  'apart.after':({span}:{span:string})=>`${span} 뒤`
}
