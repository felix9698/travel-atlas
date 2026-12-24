import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { devArchive } from '../../server/dev.ts'
import {
  dateValueSchema, draftSchema, goalProgress, localWhenSchema, summarize, tripSchema, type Trip
} from '../../shared/index.ts'

test('개발 경로는 절대 경로인 임시 자료만 허용한다', () => {
  const root = process.cwd()
  for (const path of ['', 'relative', resolve('archive'), resolve('ARCHIVE','child')]) {
    assert.throws(() => devArchive(root, path), /TRAVEL_ARCHIVE_DIR/)
  }
  assert.throws(()=>devArchive(root,resolve(tmpdir(),'travel-test')),/TRAVEL_ARCHIVE_DIR/)
  const safe=resolve(process.env.LOCALAPPDATA!,'TravelAtlas/dev/app/travel-test')
  assert.match(devArchive(root,safe).archiveId,/^[0-9a-f]{64}$/)
})

test('현지 날짜와 시간을 검증하며 부분 일자를 채우지 않는다', () => {
  assert.equal(dateValueSchema.safeParse({precision:'day',value:'2025-02-29'}).success, false)
  const month = {precision:'month',value:'2024-02'}
  assert.deepEqual(dateValueSchema.parse(month), month)
  assert.equal(localWhenSchema.safeParse({date:month,time:'12:30'}).success, false)
  const day = {precision:'day',value:'2024-02-29'}
  assert.equal(localWhenSchema.safeParse({date:day,time:'12:30',zone:'Asia/Seoul'}).success, true)
})

const placeId = randomUUID(), transitId = randomUUID(), planItemId = randomUUID(), wishId = randomUUID()
const when = {date:{precision:'month',value:'2024-02'}} as const
const trip: Trip = {
  id:randomUUID(), title:'집계 시험', phase:'finished', start:when.date, end:when.date, tags:[],
  places:[{id:placeId,name:'프랑스',region:'FR'},{id:transitId,name:'경유지',region:'DE'}],
  entries:[
    {id:randomUUID(),kind:'visit',placeId,planItemId,when,text:'',photos:[],favorite:false},
    {id:randomUUID(),kind:'transit',placeId:transitId,when:{date:{precision:'day',value:'2024-02-01'}},
      text:'',photos:[],favorite:false}
  ],
  plan:[{id:planItemId,kind:'place',title:'도착',when,placeId,checked:false,note:'',wishId}]
}

test('정식 기록에는 여행 내부 참조와 제목이 필요하고 초안은 미완성을 허용한다', () => {
  assert.deepEqual(tripSchema.parse(trip), trip)
  assert.equal(tripSchema.safeParse({...trip,places:[]}).success, false)
  const data = {...trip,title:''}
  assert.equal(tripSchema.safeParse(data).success, false)
  const draft = {windowId:randomUUID(),tripId:trip.id,sequence:1,updatedAt:new Date().toISOString(),base:null,data}
  assert.equal(draftSchema.safeParse(draft).success, true)
  assert.equal(draftSchema.safeParse({...draft,tripId:randomUUID()}).success, false)
})

test('경유는 기록일만 세며, 월 단위 방문은 해당 월 전체가 목표 기간 안일 때만 센다', () => {
  const stats = summarize([trip])
  assert.deepEqual([...stats.regions], ['FR'])
  assert.deepEqual([...stats.days], ['2024-02-01'])
  assert.deepEqual([...stats.fulfilledWishIds], [wishId])
  assert.equal(stats.tripIds.size, 1)
  const goal = {id:randomUUID(),title:'희망',metric:'wishes' as const,wishIds:[wishId],target:1,start:'2024-02-01'}
  assert.equal(goalProgress({...goal,end:'2024-02-28'}, [trip]).done, false)
  assert.equal(goalProgress({...goal,end:'2024-02-29'}, [trip]).done, true)
})
