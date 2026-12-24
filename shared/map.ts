import type { ID, Language, Point, Region, TravelMode } from './model.ts'

export type Projection = 'mercator' | 'globe'
export type Camera = { center: Point, zoom: number, bearing: number, pitch: number }
export type Insets = { top: number, right: number, bottom: number, left: number }
export type MapPin = {
  key: string, tripId?: ID, placeId?: ID, wishId?: ID, entryIds: ID[]
  point: Point, kind: 'visit' | 'transit' | 'plan' | 'wish', label: string
  color?: string, thumbnailUrl?: string, badge?: string
}
export type Selection = { region?: Region, pinKey?: string, entryId?: ID }
export type MapTokens = {
  sea: string, land: string, border: string, water: string, road: string
  label: string, halo: string, visited: string, focus: string
  pin: string, planned: string, route: string, background: string
  transit?: string, wish?: string, park?: string, building?: string, rail?: string, arterial?: string
  shoals?: readonly [string,string,string,string], graticule?: string, coast?: string, coastGlow?: string
  visitedLabel?: string, visitedOpacity?: number, cityLand?: string, cityLabel?: string, roadCasing?: string
}
export type RegionPart = { region: Region, part: string, label: string }
export type RouteProgress = { index: number, fraction: number }
export type RoutePart = {
  from: Point, to: Point, kind: 'actual' | 'planned', mode?: TravelMode, color?: string
}
export type MapEvent =
  | { type: 'ready', camera: Camera }
  | { type: 'cameraStart', camera: Camera, userInitiated: boolean }
  | { type: 'cameraIdle', camera: Camera, userInitiated: boolean }
  | { type: 'region', region: Region, part: string, point: Point }
  | { type: 'pin', pinKey: string }
  | { type: 'point', point: Point, region?: Region }
  | { type: 'cluster', handle: string, count: number, point: Point,
      intent?: 'expand' | 'list', coincident?: boolean }
  | { type: 'anchor', pinKey: string, x: number, y: number, visible: boolean, clustered?: boolean, radius?: number }
  | { type: 'compareAnchor', pinKey: string, x: number, y: number, visible: boolean, clustered: boolean, radius: number }
  | { type: 'pinHover', pinKey: string, entered: boolean, x: number, y: number }
  | { type: 'thumbnailError', pinKey: string, url: string }
  | { type: 'projectionEnd', projection: Projection }
  | { type: 'status', state: 'local' | 'loading' | 'detail' | 'offline'
                              | 'error' | 'localError' | 'noWebGL', message?: string }
export type AtlasMapProps = {
  /** Defaults to Korean. Prepare the language before switching an existing map. */
  language?: Language
  pins: MapPin[], visited: Region[], route: RoutePart[], selected: Selection
  projection: Projection, tokens: MapTokens, insets: Insets
  offline: boolean, reduceMotion: boolean, pickPoint: boolean
  comparePinKey?: string, breathePinKey?: string, dayNight?: boolean, routeProgress?: RouteProgress
  visitedColors?: Readonly<Record<Region,string>>
  onClusterInvalidated?: () => void
  onEvent: (event: MapEvent) => void
}
export type AtlasMapHandle = {
  /** Fit the world facing north, with no tilt. */
  world(): void
  move(camera: Camera, durationMs: number): void
  /** Center a point using the live bearing, pitch and at least the current zoom. */
  focus(point: Point, minZoom: number): void
  /** Pan only if outside the unobscured map. True when started, retargeted or queued during a morph. */
  reveal(point: Point): boolean
  fit(points: Point[]): void
  focusCountry(region: Region, part?: string): void
  focusPin(key: string): void
  morph(target: Projection): void
  expand(handle: string): void
  members(handle: string, offset: number, limit: number): Promise<MapPin[]>
  openCluster(pinKey: string): void
  celebrateRegion(region: Region): void
  ripple(pinKey: string): void
  retryDetail(): void
  retryThumbnail(url: string): void
  stop(): void
}
