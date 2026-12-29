import './i18n/index.ts'
import { archiveHeaders } from './window.ts'
import { preferredLocale } from '../../shared/model.ts'
import type { ArchiveLocation, LocationApplied, LocationCandidate, LocationSwitch, Runtime } from '../../shared/api.ts'
import type {
  ArchiveIndex, ArchiveCheck, CheckReport, Conflict, Derivative, Documents, Draft, DraftSummary,
  ErrorCode, Hash, ID, KeyInput, KeyState, Kind, Lifecycle, Original, Ping, Provider, Queries,
  ResolveConflict, Result, Save, Settings, Snapshot, Stored, Trashed, TrashItem, Variant, Version, WindowState
} from '../../shared/index.ts'

declare const __TRAVEL_BUILD_ID__: string
export { windowId, archiveHeaders } from './window.ts'
const encode = encodeURIComponent
const fail = (code: ErrorCode, message: string): Result<never> => ({ ok: false, status: 'error', error: {code, message} })

async function request<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<Result<T>> {
  const headers = archiveHeaders()
  if (method !== 'GET') headers['X-Travel-Client'] = __TRAVEL_BUILD_ID__
  const binary = body instanceof Blob
  if (body !== undefined) headers['Content-Type'] = binary ? body.type : 'application/json'
  try {
    const res = await fetch('/api/' + path, {
      method, headers, signal, redirect: 'error', cache: 'no-store',
      body: binary ? body : JSON.stringify(body)
    })
    if (res.ok && method === 'GET' && path.startsWith('media/'))
      return { ok:true, status:'ok', data:await res.blob() as T }
    const data = await res.json()
    if (res.ok && path === 'ping') return { ok:true, status:'ok', data }
    if (typeof data?.ok === 'boolean' && (data.ok || data.error?.code)) return data
    return fail('BAD_RESPONSE', '응답 형식을 확인할 수 없습니다.')
  } catch (error) {
    if (signal?.aborted) return fail('ABORTED','요청을 취소했습니다.')
    if (error instanceof SyntaxError) return fail('BAD_RESPONSE','잘못된 JSON 응답입니다.')
    return fail('NETWORK','로컬 서버 연결을 확인해 주세요.')
  }
}

function collection<K extends Kind>(kind: K) {
  type T = Documents[K]
  return {
    get: (id: ID) => request<Stored<T>>(kind + '/' + encode(id)),
    save: (input: Save<T>) => request<Stored<T>>(kind + '/' + encode(input.data.id), 'PUT', input),
    remove: (id: ID, base: Version) => request<{trashId: ID, id: ID}>(kind + '/' + encode(id), 'DELETE', {base}),
    history: (id: ID) => request<Snapshot[]>('history/' + kind + '/' + encode(id)),
    snapshot: (id: ID, snapshotId: string) =>
      request<Stored<T>>(['history',kind,encode(id),encode(snapshotId)].join('/')),
    conflicts: (id: ID) => request<Conflict<T>[]>('conflicts/' + kind + '/' + encode(id)),
    resolve: (id: ID, input: ResolveConflict) =>
      request<Stored<T>>('conflicts/' + kind + '/' + encode(id) + '/resolve','POST',input)
  }
}
const draftPath = (windowId: ID, tripId: ID) => ['drafts',encode(windowId),encode(tripId)].join('/')
const query = <P extends keyof Queries>(path: P) =>
  (input: Queries[P][0], signal?: AbortSignal) => request<Queries[P][1]>(path, 'POST', input, signal)

export const api = {
  runtime: () => request<Runtime>('runtime'),
  location: {
    current: () => request<ArchiveLocation>('location'),
    choose: () => request<{path:string|null}>('location/choose','POST'),
    inspect: (path:string|null) => request<LocationCandidate>('location/inspect','POST',{path}),
    apply: (input:LocationSwitch) => request<LocationApplied>('location/apply','POST',input)
  },
  ping: () => request<Ping>('ping'),
  lifecycle: (input: Lifecycle) => request<WindowState>('lifecycle','POST',input),
  index: () => request<ArchiveIndex>('index'),
  trips: collection('trips'),
  wishes: collection('wishes'),
  goals: collection('goals'),
  trash: {
    list: () => request<TrashItem[]>('trash'),
    get: (trashId: ID) => request<Trashed>('trash/' + encode(trashId)),
    restore: (trashId: ID, base: Version | null) =>
      request<Stored<Documents[Kind]>>('trash/' + encode(trashId) + '/restore','POST',{base})
  },
  drafts: {
    list: () => request<DraftSummary[]>('drafts'),
    get: (windowId: ID, tripId: ID) => request<Draft>(draftPath(windowId,tripId)),
    save: (draft: Draft) => request<Draft>(draftPath(draft.windowId,draft.tripId),'PUT',draft),
    remove: (windowId: ID, tripId: ID, sequence: number) =>
      request<{tripId:ID}>(draftPath(windowId,tripId),'DELETE',{sequence})
  },
  media: {
    upload: (file: Blob, signal?: AbortSignal) => request<Original>('media','POST',file,signal),
    get: (hash: Hash, variant: Variant | 'original', signal?: AbortSignal) =>
      request<Blob>('media/' + encode(hash) + '/' + variant,'GET',undefined,signal),
    put: (hash: Hash, variant: Variant, file: Blob, version = 1, signal?: AbortSignal) =>
      request<Derivative>('media/' + encode(hash) + '/' + variant + '?version=' + version,'PUT',file,signal)
  },
  settings: {
    get: () => {
      const locale = preferredLocale(globalThis.navigator?.languages ?? [])
      const motion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? '&reduceMotion=1' : ''
      return request<Stored<Settings>>('settings?locale='+locale+motion)
    },
    save: (input: Save<Settings>) => request<Stored<Settings>>('settings','PUT',input)
  },
  keys: {
    list: () => request<Record<Provider,KeyState>>('keys'),
    save: (provider: Provider, input: KeyInput) => request<KeyState>('keys/' + provider,'PUT',input),
    remove: (provider: Provider) => request<KeyState>('keys/' + provider,'DELETE')
  },
  maintenance: {
    initArchive: () => request<{created:true}>('maintenance/init-archive','POST'),
    check: (input: ArchiveCheck) => request<CheckReport>('maintenance/check','POST',input),
    openArchive: () => request<{opened:boolean}>('maintenance/open-archive','POST')
  },
  flights: {
    quota: (signal?: AbortSignal) => request<Queries['flights/quota'][1]>('flights/quota','POST',undefined,signal),
    search: query('flights/search'), calendar: query('flights/calendar'), explore: query('flights/explore')
  },
  geo: { search: query('geo/search') },
  weather: {
    forecast: query('weather/forecast'), history: query('weather/history'), climate: query('weather/climate')
  },
  fx: { rates: query('fx/rates') },
  holidays: query('holidays'),
  wiki: { nearby: query('wiki/nearby'), summary: query('wiki/summary') },
  alerts: query('alerts')
}

// Snapshot the draft and its sequence together before starting the request.
// A cleanup failure never turns an acknowledged save into a failed save.
export async function saveDraftAsTrip(draft: Draft) {
  const {windowId,tripId,sequence,data,base} = draft
  const saved = await api.trips.save({base,data})
  if (!saved.ok) return {saved}
  const cleanup = await api.drafts.remove(windowId,tripId,sequence)
  return {saved,cleanup}
}
