import { z } from 'zod'
import { dataVersion } from './version.ts'

export const localeSchema = z.enum(['ko-KR','en-US','ja-JP','zh-CN','fr-FR','es-ES'])
export type Locale = z.infer<typeof localeSchema>
const languages = {
  'ko-KR':'ko', 'en-US':'en', 'ja-JP':'ja', 'zh-CN':'zh', 'fr-FR':'fr', 'es-ES':'es'
} as const satisfies Record<Locale,string>
export type Language = typeof languages[Locale]
export function languageOf(locale: Locale): Language { return languages[locale] }
export function preferredLocale(languages: readonly string[]): Locale {
  for (const tag of languages) {
    const primary = tag.split('-',1)[0].toLowerCase()
    const match = localeSchema.options.find(locale => languageOf(locale) === primary)
    if (match) return match
  }
  return 'en-US'
}

export const idSchema = z.uuid()
export const hashSchema = z.string().regex(/^[0-9a-f]{64}$/)
export const instantSchema = z.iso.datetime()
export const daySchema = z.iso.date()
export const regionSchema = z.string().regex(/^[A-Z]{2}$/)
const airport = z.string().regex(/^[A-Z]{3}$/)
const currency = z.string().regex(/^[A-Z]{3}$/)
const zone = z.string().refine(value => {
  try {
    new Intl.DateTimeFormat('ko', { timeZone: value })
    return true
  } catch {
    return false
  }
}, '시간대를 확인해 주세요.')
export const dateValueSchema = z.discriminatedUnion('precision', [
  z.strictObject({ precision: z.literal('unknown') }),
  z.strictObject({ precision: z.literal('year'), value: z.string().regex(/^\d{4}$/) }),
  z.strictObject({ precision: z.literal('month'), value: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) }),
  z.strictObject({ precision: z.literal('day'), value: daySchema })
])
export const localWhenSchema = z.strictObject({
  date: dateValueSchema, time: z.iso.time({ precision: -1 }).optional(),
  zone: zone.optional(), offsetMinutes: z.int().min(-720).max(840).optional()
}).refine(w => !w.time || w.date.precision === 'day', '일자를 정한 후 시간을 입력하세요.')
export const pointSchema = z.strictObject({
  lng: z.number().min(-180).max(180), lat: z.number().min(-90).max(90)
})
export const positionSchema = pointSchema.extend({
  precision: z.enum(['exact','approximate','city']), source: z.enum(['pin','exif','search','manual'])
})
export const moneySchema = z.strictObject({
  amount: z.string().regex(/^\d+(?:\.\d+)?$/), currency
})
export const weatherDaySchema = z.strictObject({
  day: daySchema, minC: z.number().optional(), maxC: z.number().optional(),
  rainMm: z.number().nonnegative().optional(), rainChancePct: z.number().min(0).max(100).optional(),
  sunriseLocal: z.string().optional(), sunsetLocal: z.string().optional()
})
export const photoSchema = z.strictObject({
  hash: hashSchema, mime: z.enum(['image/jpeg','image/png','image/webp']),
  bytes: z.int().positive().max(64 * 1024 * 1024), originalName: z.string().min(1),
  caption: z.string().optional()
})
const requiredText = z.string().refine(s => s.trim().length > 0, '내용을 입력해 주세요.')
const place = z.strictObject({
  id: idSchema, name: z.string(), region: regionSchema.optional(),
  position: positionSchema.optional(), zone: zone.optional()
})
export const placeSchema = place.extend({ name: requiredText })
export const travelModeSchema = z.enum(['flight','rail','road','walk','ship','other'])
const entry = z.strictObject({
  id: idSchema, kind: z.enum(['visit','transit','note']), placeId: idSchema.optional(),
  when: localWhenSchema, title: z.string().optional(), text: z.string(),
  photos: z.array(photoSchema), coverHash: hashSchema.optional(),
  favorite: z.boolean(), planItemId: idSchema.optional(), inboundMode: travelModeSchema.optional(),
  weather: z.strictObject({
    day: weatherDaySchema, point: pointSchema, source: requiredText, fetchedAt: instantSchema
  }).optional()
})
export const entrySchema = entry
  .refine(e => e.kind === 'note' || !!e.placeId, { path: ['placeId'], message: '방문·경유 장소가 필요합니다.' })
  .refine(e => e.kind !== 'note' || !!e.text.trim() || !!e.title?.trim() || e.photos.length > 0, '글이나 사진이 필요합니다.')
  .refine(e => !e.coverHash || e.photos.some(p => p.hash === e.coverHash), '표지 사진을 찾을 수 없습니다.')
const planItem = z.strictObject({
  id: idSchema, kind: z.enum(['place','transport','stay','task']), title: z.string(),
  when: localWhenSchema, end: localWhenSchema.optional(), placeId: idSchema.optional(),
  mode: travelModeSchema.optional(), checked: z.boolean(), estimate: moneySchema.optional(),
  note: z.string(), wishId: idSchema.optional()
})
export const planItemSchema = planItem.extend({ title: requiredText })
const trip = z.strictObject({
  id: idSchema, title: z.string(), phase: z.enum(['planning','active','finished','cancelled']),
  start: dateValueSchema, end: dateValueSchema, tags: z.array(z.string()),
  coverEntryId: idSchema.optional(), places: z.array(place), entries: z.array(entry),
  plan: z.array(planItem), budget: moneySchema.optional()
})
export const tripSchema = trip.extend({
  title: requiredText, places: z.array(placeSchema), entries: z.array(entrySchema),
  plan: z.array(planItemSchema)
}).superRefine((value, ctx) => {
  const ids = new Set<string>([value.id])
  const places = new Set(value.places.map(p => p.id))
  const items = new Set(value.plan.map(p => p.id))
  const reject = (path: (number | string)[], message: string) => ctx.addIssue({ code: 'custom', path, message })
  for (const field of ['places','entries','plan'] as const) {
    value[field].forEach((row,i) => {
      if (ids.has(row.id)) reject([field,i,'id'], '중복 ID입니다.')
      ids.add(row.id)
      if ('placeId' in row && row.placeId && !places.has(row.placeId))
        reject([field,i,'placeId'], '여행에 없는 장소입니다.')
    })
  }
  value.entries.forEach((e,i) => {
    if (e.planItemId && !items.has(e.planItemId)) reject(['entries',i,'planItemId'], '여행에 없는 일정입니다.')
  })
  if (value.coverEntryId && !value.entries.some(e => e.id === value.coverEntryId))
    reject(['coverEntryId'], '표지 기록을 찾을 수 없습니다.')
})
export const wishSchema = z.strictObject({
  id: idSchema, title: requiredText, region: regionSchema.optional(), position: positionSchema.optional(),
  months: z.array(z.int().min(1).max(12)), reason: z.string(), priority: z.enum(['high','normal','low']),
  airports: z.array(airport), budget: moneySchema.optional()
})
const goal = { id: idSchema, title: requiredText, start: daySchema.optional(), end: daySchema.optional() }
export const goalSchema = z.discriminatedUnion('metric', [
  z.strictObject({ ...goal, metric: z.enum(['regions','recordedDays']), target: z.int().positive() }),
  z.strictObject({ ...goal, metric: z.literal('wishes'), wishIds: z.array(idSchema), target: z.int().positive() }),
  z.strictObject({ ...goal, metric: z.literal('manual'), done: z.boolean() })
]).refine(g => !g.start || !g.end || g.start <= g.end, '목표 기간을 확인해 주세요.')
export const settingsSchema = z.strictObject({
  homeAirport: airport, currency, passportCountry: regionSchema, locale: localeSchema.default('ko-KR'),
  glassTransparency: z.int().min(0).max(100).default(80),
  projection: z.enum(['mercator','globe']), reduceMotion: z.boolean(), offline: z.boolean(),
  autoHistoryWeather: z.boolean(), rememberKeys: z.boolean(), theme: z.enum(['light','dark'])
})
export const versionSchema = z.strictObject({ rev: z.int().positive(), hash: hashSchema })
export const documentSchema = <S extends z.ZodType>(schema: S) => z.strictObject({
  schemaVersion: z.literal(dataVersion), createdAt: instantSchema, updatedAt: instantSchema,
  rev: z.int().positive(), data: schema
})
export const storedSchema = <S extends z.ZodType>(schema: S) => documentSchema(schema).extend({ hash: hashSchema })
export const saveSchema = <S extends z.ZodType>(schema: S) => z.strictObject({
  base: versionSchema.nullable(), data: schema
})
// Preserve in-progress control values without weakening the final trip schema.
const draftMoney=moneySchema.extend({amount:z.string().max(128),currency:z.string().max(16)})
const draftWhen=z.strictObject({
  ...localWhenSchema.shape,time:z.string().max(16).optional(),zone:z.string().max(128).optional()
})
const draftTrip=trip.extend({
  budget:draftMoney.optional(),
  entries:z.array(entry.extend({when:draftWhen})),
  plan:z.array(planItem.extend({when:draftWhen,end:draftWhen.optional(),estimate:draftMoney.optional()}))
})
export const draftSchema = z.strictObject({
  windowId: idSchema, tripId: idSchema, base: versionSchema.nullable(), sequence: z.int().nonnegative(),
  // Omitted on legacy drafts, null for a new trip, otherwise the original edit baseline.
  updatedAt: instantSchema, data: draftTrip, was: draftTrip.nullable().optional()
}).refine(d => d.tripId === d.data.id, '초안과 여행 ID가 다릅니다.')
  .refine(d => d.was == null || d.was.id === d.tripId, {
    path: ['was','id'], message: '초안과 편집 시작판의 여행 ID가 다릅니다.'
  })

export type ID = z.infer<typeof idSchema>
export type Hash = z.infer<typeof hashSchema>
export type Instant = z.infer<typeof instantSchema>
export type Day = z.infer<typeof daySchema>
export type Region = z.infer<typeof regionSchema>
export type DateValue = z.infer<typeof dateValueSchema>
export type LocalWhen = z.infer<typeof localWhenSchema>
export type Point = z.infer<typeof pointSchema>
export type Position = z.infer<typeof positionSchema>
export type Money = z.infer<typeof moneySchema>
export type WeatherDay = z.infer<typeof weatherDaySchema>
export type Photo = z.infer<typeof photoSchema>
export type Place = z.infer<typeof placeSchema>
export type TravelMode = z.infer<typeof travelModeSchema>
export type Entry = z.infer<typeof entrySchema>
export type PlanItem = z.infer<typeof planItemSchema>
export type Trip = z.infer<typeof tripSchema>
export type Wish = z.infer<typeof wishSchema>
export type Goal = z.infer<typeof goalSchema>
export type Settings = z.infer<typeof settingsSchema>
export type Version = z.infer<typeof versionSchema>
export type Draft = z.infer<typeof draftSchema>
export type DocumentFile<T> = {
  schemaVersion: typeof dataVersion, createdAt: Instant, updatedAt: Instant, rev: number, data: T
}
export type Stored<T> = DocumentFile<T> & { hash: Hash }
export type Save<T> = { base: Version | null, data: T }

export const maxImageBytes = 64 * 1024 * 1024
export const maxImagePixels = 64_000_000
export const variantEdge = { thumb:384, view:1920 }
export type ImageInfo = { mime: Photo['mime'], width: number, height: number }

// Container and frame headers only. The same checks run before browser decode and server commit.
export function inspectImage(bytes: Uint8Array): ImageInfo | undefined {
  const size = bytes.length
  if (size < 24) return
  const v = new DataView(bytes.buffer,bytes.byteOffset,size)
  const be = (i: number) => v.getUint16(i)
  const le = (i: number) => v.getUint16(i,true)
  const u24 = (i: number) => le(i) + bytes[i+2] * 65536
  const word = (i: number) => v.getUint32(i)
  const tag = (i: number) => String.fromCharCode(...bytes.subarray(i,i+4))
  if (word(0) === 0x89504e47 && word(4) === 0x0d0a1a0a) {
    if (word(8) !== 13 || tag(12) !== 'IHDR') return
    let data = false
    for (let i=8; i+12<=size;) {
      const n = word(i), type = tag(i+4)
      if (i + n + 12 > size || type === 'acTL' || (i > 8 && type === 'IHDR')) return
      if (type === 'IDAT' && n > 0) data = true
      if (type === 'IEND' && !n && data && i+12 === size)
        return {mime:'image/png',width:word(16),height:word(20)}
      i += n + 12
    }
    return
  }
  if (be(0) === 0xffd8) {
    let frame: ImageInfo | undefined
    let i = 2
    while (i+4 <= size && bytes[i] === 255) {
      while (bytes[i] === 255) i++
      if (i+3 > size) return
      const marker = bytes[i++], n = be(i)
      if (n < 2 || i + n > size) return
      if ([0xc0,0xc1,0xc2].includes(marker)) {
        if (n < 11 || frame) return
        frame = {mime:'image/jpeg',height:be(i+3),width:be(i+5)}
      }
      if (marker === 0xda && frame) {
        for (let p=i+n+1;p+1<size;p++) if (bytes[p] === 255 && bytes[p+1] === 217) return frame
        return
      }
      i += n
    }
    return
  }
  if (tag(0) !== 'RIFF' || tag(8) !== 'WEBP' || v.getUint32(4,true)+8 !== size) return
  let canvas: ImageInfo | undefined, frame: ImageInfo | undefined
  for (let i=12; i+8 <= size;) {
    const n = v.getUint32(i+4,true), start = i+8, type = tag(i)
    if (start+n > size || type === 'ANMF' || type === 'ANIM') return
    if (type === 'VP8X') {
      if (n !== 10 || canvas || (bytes[start] & 2)) return
      canvas = {mime:'image/webp',width:1+u24(start+4),height:1+u24(start+7)}
    } else if (type === 'VP8 ') {
      if (n < 11 || frame || u24(start+3) !== 0x2a019d) return
      frame = {mime:'image/webp',width:le(start+6)&16383,height:le(start+8)&16383}
    } else if (type === 'VP8L') {
      if (n < 6 || frame || bytes[start] !== 47) return
      const bits = v.getUint32(start+1,true)
      frame = {mime:'image/webp',width:1+(bits&16383),height:1+((bits>>>14)&16383)}
    }
    i = start+n+(n%2)
  }
  if (canvas && (canvas.width !== frame?.width || canvas.height !== frame.height)) return
  return frame
}
