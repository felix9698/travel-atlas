import type {
  Day, Draft, Goal, ID, Instant, Language, Money, Photo, Point, Region, Save, Settings,
  Stored, Trip, Version, WeatherDay, Wish
} from './model.ts'

export type ErrorCode =
  | 'LOCATION_SOURCE_FAILED' | 'LOCATION_COMMIT_FAILED'
  | 'LOCATION_BUSY' | 'LOCATION_CHANGED' | 'LOCATION_INVALID' | 'LOCATION_COPY_FAILED' | 'PICKER_FAILED'
  | 'BAD_REQUEST' | 'NOT_FOUND' | 'DERIVATIVE_MISSING' | 'METHOD_NOT_ALLOWED'
  | 'ORIGIN_DENIED' | 'HOST_DENIED' | 'HEADER_DENIED' | 'REV_CONFLICT' | 'COPY_CONFLICT'
  | 'EXISTS' | 'BUILD_MISMATCH' | 'STALE_DRAFT' | 'MEDIA_PENDING' | 'QUOTE_CHANGED'
  | 'TOO_LARGE' | 'UNSUPPORTED_MEDIA' | 'VALIDATION_FAILED' | 'KEY_MISSING' | 'KEY_INVALID'
  | 'QUOTA_EXCEEDED' | 'RATE_LIMITED' | 'WRITE_FAILED' | 'HISTORY_FAILED' | 'OFFLINE'
  | 'ARCHIVE_MISSING' | 'ARCHIVE_UNAVAILABLE' | 'FILE_LOCKED' | 'NO_SPACE' | 'PROVIDER_ERROR' | 'BAD_RESPONSE'
  | 'TIMEOUT' | 'NOT_IMPLEMENTED' | 'NETWORK' | 'ABORTED' | 'INTERNAL_ERROR'

// 한국어 원문과 이름 있는 인수의 계약. undefined는 인수가 없는 문장이다.
// 출처·라이선스 원문은 번역하지 않는다. 요청 코드와 문구 식별자는 별개다.
export type MessageParams = {
  // server/location.ts · server/api.ts
  'location.profileRequired': undefined // 이 컴퓨터의 프로그램 설정을 확인할 수 없어 기록을 열지 않았습니다. 여행 기록 창을 모두 닫고 2분쯤 뒤에 다시 열어 주세요.
  'location.busy': undefined // 자료를 사용 중입니다. 저장을 마치고 대상 폴더를 연 다른 앱을 닫은 뒤 다시 시도해 주세요.
  'location.changed': undefined // 자료 폴더가 바뀌었습니다. 작성 중인 내용을 복사한 뒤 창을 다시 열어 주세요.
  'location.invalid': undefined // 대상 폴더의 위치와 내용을 다시 확인해 주세요.
  'location.copyFailed': undefined // 복사 또는 검증을 마치지 못했습니다. 이전 폴더를 유지합니다. 대상에 일부 파일이 남아 있을 수 있습니다.
  'location.sourceFailed': undefined // 원본을 읽을 수 없거나 복사 중 원본이 바뀌었습니다. 원본과 동기화 상태를 확인하고 다른 빈 폴더에 다시 복사해 주세요.
  'location.commitFailed': undefined // 복사는 끝났지만 이 컴퓨터에 새 위치를 저장하지 못했습니다. 이전 폴더를 계속 사용합니다. 대상에 남은 사본은 열 수 없습니다. 저장 공간과 권한을 확인하고 다른 빈 폴더에 다시 복사해 주세요.
  'location.pickerFailed': undefined // 폴더 선택 창을 열지 못했습니다. 전체 경로를 직접 입력해 주세요.
  // server/api.ts
  'request.postRequired': undefined // POST 요청이 필요합니다.
  'request.internalOnly': undefined // 앱 내부에서만 요청할 수 있습니다.
  'request.buildMismatch': undefined // 앱 버전이 변경되었습니다. 새로고침해 주세요.
  'request.clientHeader': undefined // 앱 요청 헤더가 필요합니다.
  'request.localAddress': undefined // 올바른 로컬 주소로 열어 주세요.
  'request.method': undefined // 지원하지 않는 요청입니다.
  'request.windowAction': undefined // 창 ID 또는 동작을 확인해 주세요.
  'request.origin': undefined // 출처를 확인해 주세요.
  // server/archive.ts
  'archive.invalidRecord': undefined // 기록의 버전 또는 내용을 확인해 주세요.
  'archive.caseCollision': undefined // 대소문자만 다른 파일이 이미 있습니다.
  'archive.reviewCopies': undefined // 동기화 사본을 확인해 주세요.
  'archive.copiesChanged': undefined // 동기화 사본이 있습니다. 양쪽 내용을 다시 확인해 주세요.
  'trash.cleanupFailed': undefined // 복원한 내용은 저장했습니다. 휴지통 사본을 정리하지 못했습니다.
  'archive.copyCleanupFailed': undefined // 선택한 내용은 저장했습니다. 정리하지 못한 충돌 사본을 다시 확인해 주세요.
  'draft.damaged': undefined // 손상된 초안입니다.
  'check.originalPending': undefined // 원본 동기화를 확인해 주세요.
  'check.originalDamaged': undefined // 원본 크기·해시·형식을 확인해 주세요.
  'history.writeFailed': undefined // 이력 저장에 실패해 현재본을 교체하지 않았습니다.
  'archive.unsupportedFormat': undefined // 자료 형식 또는 버전을 확인해 주세요.
  'archive.invalidReferences': undefined // 자료의 값과 참조를 확인해 주세요.
  'archive.locked': undefined // 잠긴 파일입니다. 잠시 후 다시 확인해 주세요.
  'draft.stale': undefined // 초안이 변경되었습니다. 최신 초안을 유지합니다.
  'archive.idMismatch': undefined // 파일명과 내부 ID가 다릅니다.
  'archive.unreadable': undefined // 파일을 읽을 수 없습니다. 원본과 동기화 상태를 확인해 주세요.
  'archive.readOnly': undefined // 해당 문서는 읽기 전용입니다. 자료 상태를 확인해 주세요.
  'archive.currentUnreadable': undefined // 현재본을 읽을 수 없습니다.
  // server/external.ts
  'source.flights': undefined // Google Flights 검색 결과(SerpApi 경유)
  'source.climate': undefined // Open-Meteo · ERA5 재분석 월평균 가공 · CC BY 4.0
  'source.history': undefined // Open-Meteo · 재분석 추정 · CC BY 4.0
  'provider.responseTimeout': undefined // 공급자 응답 시간이 초과되었습니다.
  'climate.cacheFailed': undefined // 기후 자료를 이 컴퓨터에 저장하지 못했습니다.
  'key.missing': undefined // 설정에서 API 키를 연결해 주세요.
  'provider.offline': undefined // 오프라인 모드에서 외부 조회를 사용할 수 없습니다.
  'source.mofa': undefined // 외교부 해외안전여행
  'holidays.incomplete': undefined // 임시공휴일·선거일은 포함되지 않을 수 있음
  'provider.queryTimeout': undefined // 조회 시간이 초과되었습니다. 필요할 때 다시 조회해 주세요.
  'provider.invalidQuery': undefined // 조회 조건과 날짜를 확인해 주세요.
  // server/flights.ts · 비즈니스·비즈니스석·왕복·이코노미·일등석·일반석·편도·프리미엄 이코노미·프리미엄 일반석은 공급자 입력 비교 전용
  'flights.quoteChanged': undefined // 선택 정보나 사용 횟수가 변경되었습니다. 조회 조건을 다시 확인해 주세요.
  // server/index.ts · 앱 기동 안내. 예: {url:'http://127.0.0.1:43170'}
  'launcher.edgeFailed': {url:string} // Edge 창을 열 수 없습니다. 브라우저에서 {url} 주소를 열어 주세요.
  'launcher.edgeMissing': {url:string} // Microsoft Edge 설치를 확인해 주세요. 앱 주소 {url}
  'launcher.startUnknown': undefined // 기존 서버의 기동 상태를 확인할 수 없습니다. 잠시 후 다시 실행해 주세요.
  'launcher.incomplete': undefined // 프로그램 파일이 모두 있는지 확인한 뒤 다시 실행해 주세요.
  'launcher.buildMismatch': undefined // 실행 중인 앱과 배포 버전이 다릅니다. 작성 중인 내용을 보존하고 기존 앱을 종료한 뒤 다시 실행해 주세요.
  'launcher.startFailed': undefined // 여행 기록을 열 수 없습니다. 폴더 접근 권한과 Node.js 설치를 확인해 주세요.
  'launcher.packageFailed': undefined // 여행 기록을 열 수 없습니다. 패키지 파일과 폴더 접근 권한을 확인해 주세요.
  'launcher.browserFailed': {url:string} // 브라우저 창이 열렸는지 확인하지 못했습니다. Chrome 또는 Edge에서 이 주소를 열어 주세요. {url}
  'launcher.portsBusy': undefined // 여행 기록의 포트 43170~43174가 모두 사용 중입니다. 다른 프로그램을 확인해 주세요.
  // server/io.ts
  'archive.idExists': undefined // 같은 ID의 자료가 이미 있습니다.
  'archive.missing': undefined // 보관소가 없습니다. 동기화를 확인하거나 새 보관소를 만들어 주세요.
  'file.invalidJson': undefined // 손상된 JSON 파일입니다.
  'request.notFound': undefined // 요청한 자료를 찾을 수 없습니다.
  'archive.alreadyCreated': undefined // 이미 보관소가 있습니다. 다시 불러와 주세요.
  'request.invalidInput': undefined // 입력값을 확인해 주세요.
  'archive.checkFolder': undefined // 자료 폴더를 확인해 주세요.
  'archive.checkSync': undefined // 자료 폴더와 접근 권한, 동기화 상태를 확인해 주세요.
  'archive.revisionConflict': undefined // 자료가 변경되었습니다. 현재본을 확인해 주세요.
  'file.writeFailed': undefined // 자료를 처리하지 못했습니다. 내용을 유지하고 다시 시도해 주세요.
  'file.noSpace': undefined // 저장 공간을 확인해 주세요.
  'file.inUse': undefined // 파일 사용 중입니다. 다시 저장해 주세요.
  'file.invalid': undefined // 허용되지 않은 파일입니다.
  // server/local.ts · 입력 오류와 메서드 오류는 request.invalidInput, request.method를 재사용
  'request.invalidJson': undefined // JSON을 확인해 주세요.
  'request.tooLarge': undefined // 본문이 너무 큽니다.
  // server/media.ts
  'media.derivativeMissing': undefined // 사진 표시본을 다시 만들어 주세요.
  'media.unsupported': undefined // 사진 형식과 내용을 확인해 주세요. JPEG, PNG, WebP만 지원합니다.
  'media.tooLarge': undefined // 사진은 64MiB, 64메가픽셀 이하여야 합니다.
  'media.invalidUpload': undefined // 업로드한 파일을 확인해 주세요.
  'media.syncPending': undefined // 원본 사진의 동기화를 확인해 주세요.
  'media.sizeMismatch': undefined // 원본 사진의 크기가 다릅니다.
  'media.hashMismatch': undefined // 원본 사진의 해시가 다릅니다.
  // server/services.ts
  'source.wiki': undefined // Wikipedia 기여자 · CC BY-SA 4.0 · 원문과 문서 역사 참조
  'provider.badResponse': undefined // 공급자 응답의 형식을 확인할 수 없습니다.
  'key.invalid': undefined // 등록한 키와 서비스 이용 권한을 확인하세요.
  'alerts.checkOriginal': undefined // 외교부 여행경보 원문 확인 필요
  'provider.failed': undefined // 외부 서비스 조회에 실패했습니다.
  'provider.quotaExceeded': undefined // 조회 한도를 모두 사용했습니다.
  'provider.rateLimited': undefined // 조회가 많습니다. 잠시 후 다시 시도하세요.
  // server/settings.ts
  'settings.invalidFile': undefined // 설정 파일을 확인해 주세요.
  'key.decryptFailed': undefined // 이 PC에서 저장된 키를 열 수 없습니다. 다시 등록해 주세요.
  'key.memoryOnly': undefined // 키를 보호해 저장하지 못해 이번 실행 동안만 기억합니다.
  // shared/planning.ts · 예: {label:'어린이날·부처님오신날'}
  'holidays.substitute': {label:string} // {label} 대체공휴일 (규칙 계산)
}
export type MessageId = keyof MessageParams
type DynamicId = { [K in MessageId]: MessageParams[K] extends undefined ? never : K }[MessageId]
export type MessageRef =
  | {messageId: Exclude<MessageId,DynamicId>, params?:never}
  | { [K in DynamicId]: {messageId:K, params:MessageParams[K]} }[DynamicId]

export type SourceMeta = {
  source: string, fetchedAt: Instant, expiresAt?: Instant, cached: boolean
  detail?: MessageRef, language?: Language | 'de'
  sourceDate?: string, attributionUrl?: string, stale?: boolean, warning?: string, warningDetail?: MessageRef
}
export type Result<T> =
  | { ok: true, status: 'ok' | 'empty', data: T, meta?: SourceMeta, issues?: RecoveryIssue[], warning?: string, warningDetail?: MessageRef }
  | { ok: false, status: 'error', error: {
      code: ErrorCode, message: string, fields?: Record<string, string>
      detail?: MessageRef, fieldDetails?: Record<string, MessageRef>
      current?: Version, retryAfterSec?: number, requestId?: string
    }}

export type Ping = { appId: 'TravelAtlas', archiveId: string, buildId: string, ready: boolean }
export type Runtime = {
  platform:'windows'|'macos', distribution:'folder'|'packaged'|'dev',
  keyStorage:'dpapi'|'session', release:string, buildId:string, dataVersion:typeof import('./version.ts').dataVersion
}
export type ArchiveLocation = {
  path: string | null, defaultPath: string, archiveId: string, isDefault: boolean,
  status: 'ready' | 'missing' | 'unavailable', reload?:true
}
export type LocationCandidate =
  | {path:string, status:'archive', latestUpdatedAt:Instant|null, counts:{trips:number, wishes:number, goals:number, issues:number}}
  | {path:string, status:'empty'|'absent'|'foreign'|'unwritable'|'rejected'}
export type LocationSwitch = {path:string|null, mode:'open'|'copy'|'empty', from:string}
export type LocationApplied = {path:string, archiveId:string, reload:true}
export type Lifecycle = { action: 'heartbeat' | 'close' | 'shutdown', windowId: ID }
export type WindowState = { activeWindows: number, busy: boolean, buildMismatch?: boolean }
export type Documents = { trips: Trip, wishes: Wish, goals: Goal }
export type Kind = keyof Documents
export type ArchiveIssue = { kind: Kind, id: ID, code: string, message: string, detail?: MessageRef, copyIds?: ID[] }
export type RecoveryIssue = ArchiveIssue & { snapshotId?: string, trashId?: ID, windowId?: ID }
export type ArchiveIndex = { [K in Kind]: Stored<Documents[K]>[] } & { issues: ArchiveIssue[] }
export type Snapshot = Version & { snapshotId: string, savedAt: Instant, title: string }
export type TrashItem = { kind: Kind, id: ID, trashId: ID, deletedAt: Instant, title: string }
export type Trashed = Stored<Documents[Kind]>
export type ConflictRef = { copyId: ID, version: Version }
export type Conflict<T> = ConflictRef & { data: T, modifiedAt: Instant }
export type ResolveConflict = { chosenCopyId: ID, copies: ConflictRef[] }
export type DraftSummary = Omit<Draft,'data'|'was'> & { title: string }
export type Variant = 'thumb' | 'view'
export type Original = Omit<Photo, 'caption' | 'originalName'> & { reused: boolean }
export type Derivative = Pick<Photo, 'bytes' | 'hash'> & { variant: Variant }
export type Provider = 'serpapi' | 'travelAlarm'
export type KeyState = {
  registered: boolean, validation: 'unchecked' | 'valid' | 'invalid'
  storage: 'dpapi' | 'memory' | 'none', warning?: string, warningDetail?: MessageRef
}
export type CheckReport = { checked: number, issues: { code: string, id: string, message: string, detail?: MessageRef }[] }
export type Quota = {
  monthlyLimit?: number, planLeft?: number, totalLeft?: number, hourlyLimit?: number
  hourUsed?: number, renewAt?: Instant, renewDate?: Day, checkedAt: Instant
}
export type FareBase = {
  origin: string, destination: string, tripType: 'oneWay' | 'roundTrip'
  adults: number, cabin: 'economy' | 'premium' | 'business' | 'first'
  directOnly: boolean, currency: string
}
export type FareQuery = FareBase & { outbound: Day, returnDate?: Day }
export type Segment = {
  from: string, to: string, departLocal: string, arriveLocal: string
  carrier?: string, flightNo?: string, durationMinutes?: number
}
export type Offer = {
  id: ID, legs: Segment[][], stops: number, price?: Money
  basis: 'oneWay' | 'roundTripEstimate' | 'roundTripTotal' | 'unknown'
  passengerCount?: number, taxesIncluded?: boolean, baggage?: string
  choiceId?: ID, comparable: boolean
}
export type SearchMode = 'cacheOnly' | 'search' | 'refresh'
export type CacheMiss = { needsSearch: true, maxCalls: 1 }
export type Flights = { offers: Offer[], comparableCount: number, lowest?: Money }
export type FareDay = { outbound: Day, returnDate?: Day, price: number, currency: string }
export type Destination = {
  destinationId: string, name: string, point?: Point, airport?: string
  start?: Day, end?: Day, flightPrice?: Money, stops?: number, durationMinutes?: number
}
export type GeoResult = { name: string, admin?: string, region?: Region, point: Point, zone?: string, sourceId: string, kind?: 'city'|'country' }
export type Weather = { zone: string, days: WeatherDay[] }
export type Climate = {
  model: string, firstYear: number, lastYear: number, zone: string
  months: { month: number, meanC?: number, meanMonthlyRainMm?: number, yearsUsed: number }[]
}
export type Rate = { base: string, quote: string, rate: number, date: Day }
export type HolidayId = 'newYear'|'seollal'|'marchFirst'|'labour'|'children'|'buddha'|'memorial'|'constitution'|
  'liberation'|'chuseok'|'foundation'|'hangul'|'christmas'
export type Holiday = {
  date: Day, name: string, national: boolean, subdivisions: string[], types: string[], computed?: boolean
  holidayId?: HolidayId, holidayIds?: HolidayId[], detail?: MessageRef
}
export type WikiPlace = { pageId: number, title: string, point: Point, distanceM: number, url: string }
export type WikiSummary = { title: string, extract?: string, url: string, language: string, attribution: string, detail?: MessageRef }
export type TravelAlert = { region: Region, area?: string, level?: string, notice: string, effectiveDate?: Day, officialUrl: string, detail?: MessageRef }

// Every outbound operation has one URL and a pair of wire types. No arbitrary URL endpoint.
export type Queries = {
  'flights/quota': [undefined, Quota]
  'flights/search': [FareQuery & { mode: SearchMode, choiceId?: ID, maxCalls?: 0|1 }, Flights | CacheMiss]
  'flights/calendar': [FareBase & { start: Day, end: Day, roundTripDays?: number, mode: SearchMode, maxCalls?: 0|1 }, FareDay[] | CacheMiss]
  'flights/explore': [{ origin: string, currency: string, mode: SearchMode, maxCalls?: 0|1 }, Destination[] | CacheMiss]
  'geo/search': [{ query: string, language?: Language, count?: number }, GeoResult[]]
  'weather/forecast': [{ point: Point, start: Day, end: Day, zone?: string }, Weather]
  'weather/history': [{ point: Point, day: Day, zone?: string }, Weather]
  'weather/climate': [{ point: Point, zone?: string }, Climate]
  'fx/rates': [{ base: string, quotes: string[] }, Rate[]]
  'holidays': [{ region: Region, year: number }, Holiday[]]
  'wiki/nearby': [{ point: Point, radiusM?: number, language: string }, WikiPlace[]]
  'wiki/summary': [{ title: string, language: string }, WikiSummary]
  'alerts': [{ region: Region }, TravelAlert[]]
}

export type KeyInput = { key: string, remember: boolean }
export type ArchiveCheck = { scope: 'index' | 'originals' }
export type SettingsInput = Save<Settings>
