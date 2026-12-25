// Chromium이 아닌 브라우저(맥의 Safari 등)에서 다른 것을 한곳에 모은다. main.tsx가 가장 먼저 읽는다.
import { t } from './i18n/index.ts'

/** 유리의 굴절(backdrop-filter 속의 SVG 변위)은 Chromium만 그린다. 다른 브라우저는 지원한다고 답하고 그리지 않으므로 이름으로 가른다. */
export const chromium = /Chrom(e|ium)\//.test(navigator.userAgent)
if (!chromium) globalThis.document?.documentElement.toggleAttribute('data-frosted',true)

/** 서버는 사진 표시본을 WebP로만 받는다. WebP로 내보내지 못하면 이 창에서는 표시본을 만들 수 없어 원본을 대신 보인다. */
let encodes:boolean|undefined
export const canEncode = () => encodes ??= typeof OffscreenCanvas !== 'undefined' && document.createElement('canvas').toDataURL('image/webp').startsWith('data:image/webp')
/** 이 브라우저에서 다른 것. 알림과 설정의 출처 탭이 함께 쓴다. */
export const browserLimits = () => [t('notice.browserMeta'),!canEncode() && t('notice.browserPhotos')].filter(Boolean).join(' ')

// Safari에는 requestIdleCallback이 없다. 지도와 사진 카드가 한가할 때 할 일에 쓴다.
if (!globalThis.requestIdleCallback) {
  globalThis.requestIdleCallback = fn => setTimeout(()=>{ const start = performance.now(); fn({didTimeout:false,timeRemaining:()=>Math.max(0,50-(performance.now()-start))}) },60) as unknown as number
  globalThis.cancelIdleCallback = id => clearTimeout(id)
}
