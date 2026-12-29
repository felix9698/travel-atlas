// 언어와 유리 투명도. 설정 화면은 chooseLocale, previewGlass, saveGlass, cancelGlass만 부른다.
import { languageOf, type Language, type Locale } from '../../shared/index.ts'
import { getLocale, prepareWords, showLocale } from '../i18n/index.ts'
import { prepareMapLanguage } from '../map/language.ts'
import { demoArchive } from './demo.ts'
import { markLanguage, systemLocale } from './early.ts'
import { t } from './i18n/index.ts'
import { getState, readRuntime, saveSettings, savedSettings, set, settingsRead, subscribe, type State } from './state.ts'

const demo = () => getState().view.mode === 'demo'

// ── 언어. 보이는 언어는 확정된 값(저장된 설정, 데모에서는 이 창에서 고른 값)만 따라간다. 저장 중인 값은 따라가지 않는다.
/** 전환 전에 함께 기다리는 것. 자료를 캐시에 올리기만 하고 화면을 바꾸지 않는다. */
const preparers:((language:Language)=>Promise<unknown>)[] = [prepareWords,prepareMapLanguage]
const prepare = (locale:Locale) => Promise.all(preparers.map(fn=>fn(languageOf(locale))))
const wanted = ():Locale => (demo() ? getState().demo.locale : undefined) ?? savedSettings()?.locale ?? systemLocale
/** 마지막 선택만 이긴다. goal은 이미 따라갔거나 실패해 다시 시도하지 않을 값. 처음에는 비어 있어 한국어도 show()를 거친다 */
let turn = 0, choosing = false, shown = false, goal:Locale|undefined, going:Promise<void> = Promise.resolve()
const failed = () => set({notice:{id:'language',tone:'warn',title:()=>t('language.failed')}})
/** 언어가 맞춰졌으면 앞의 실패 안내를 치운다. 다른 안내는 그대로 둔다. */
const passed = () => { if (getState().notice?.id === 'language') set({notice:null}) }
function show(locale:Locale) {
  // 고르기에 실패한 뒤에도 지금 언어로 다시 맞추러 온다. 그때는 성공이 아니므로 정말 바뀔 때만 치운다.
  const moved = locale !== getLocale()
  shown = true
  showLocale(locale)
  if (moved) passed()
  // 데모의 지어낸 글도 같은 순간에 바뀐다. ID가 같아 고른 핀과 열린 화면은 그대로다.
  const data = demo() && getState().data && demoArchive()
  if (data) set({data})
  markLanguage(locale)
  document.title = t('app.title')
}
/** 확정된 언어로 맞춘다. 다른 창에서 바꾼 설정, 데모를 나갈 때, 시작할 때도 이 길이다. */
function follow() {
  const to = wanted()
  if (choosing || to === goal) return going
  const mine = ++turn
  goal = to
  return going = prepare(to).then(()=>{ if (mine === turn) show(to) },()=>{ if (mine === turn) failed() })
}
/** 언어를 고른다: 읽기 → 저장 → 전환. 데모는 저장하지 않는다. 읽기나 저장에 실패하면 직전 언어로 남고 알림이 뜬다.
 *  고른 언어가 화면에 나왔으면 true. 그 사이 다른 언어를 고르면 먼저 것은 false로 끝난다. */
export async function chooseLocale(locale:Locale):Promise<boolean> {
  const mine = ++turn, {mode} = getState().view
  choosing = true
  const read = await prepare(locale).then(()=>true,()=>false)
  if (mine !== turn) return false
  if (!read) failed()
  else if (mode !== getState().view.mode) { /* 읽는 사이 데모를 드나들었다. 앞 자리에서 고른 것은 버린다 */ }
  else if (demo()) set({demo:{...getState().demo,locale}})
  else if (savedSettings()?.locale !== locale || getState().settings?.data.locale !== locale) await saveSettings({locale})
  if (mine !== turn) return false
  choosing = false
  // 읽지 못한 언어는 곧바로 다시 읽지 않는다. 그 밖에는 확정된 값으로 맞춘다
  goal = read ? getLocale() : locale
  await follow()
  const ok = getLocale() === locale
  // 지금 언어를 그대로 고른 것도 성공이다
  if (read && ok) passed()
  return ok
}

// ── 유리 투명도. 루트의 --glass-transparency(0~100, 단위 없음) 하나만 바꾼다. 표면별 계산은 glass.css가 한다.
const glassDefault = 80
/** 저장된(또는 보내는 중인) 투명도. 끄는 동안의 값은 들어 있지 않다. */
export const glassOf = (s:State) => (s.view.mode === 'demo' ? s.demo.glassTransparency : undefined) ?? s.settings?.data.glassTransparency ?? glassDefault
let held = false, painted = NaN, mode = getState().view.mode
function paint(value:number) {
  if (value === painted) return
  document.documentElement.style.setProperty('--glass-transparency',String(painted = value))
  document.documentElement.toggleAttribute('data-clear',value > 80)
}
const whole = (value:number) => Math.min(100,Math.max(0,Math.round(value)))
/** 끄는 동안. 변수만 바꾸고 상태도 저장도 건드리지 않는다. */
export function previewGlass(value:number) { held = true; paint(whole(value)) }
/** 놓거나 키 조작이 끝났을 때. 값이 그대로면 저장하지 않으므로 여러 번 불러도 된다. 저장에 실패하면 마지막 확정값으로 돌아간다. */
export async function saveGlass(value:number):Promise<boolean> {
  const glassTransparency = whole(value)
  held = false
  const ok = glassTransparency === glassOf(getState()) || await saveSettings({glassTransparency})
  if (!held) paint(glassOf(getState()))
  return ok
}
/** Esc, pointercancel, 화면을 닫을 때. 마지막 확정값으로 되돌린다. */
export function cancelGlass() { held = false; paint(glassOf(getState())) }

const within = (ms:number,job:Promise<unknown>) => Promise.race([job,new Promise<void>(done=>setTimeout(done,ms))])
/** 첫 화면 앞에서 한 번. 언어가 정해지고 그 사전이 준비된 뒤에 그려 다른 언어가 먼저 비치지 않게 한다. */
export async function ready() {
  const follows = () => {
    void follow()
    if (mode !== getState().view.mode) { mode = getState().view.mode; held = false }
    if (!held) paint(glassOf(getState()))
  }
  // ponytail: 설정이 4초 넘게 늦으면 시스템 언어로 먼저 열고, 읽히는 대로 저장된 언어로 바꾼다
  await Promise.allSettled([within(4000,settingsRead()),within(1500,readRuntime())])
  subscribe(follows)
  follows()
  // 사전을 읽지 못했거나 8초 안에 오지 않으면 번들에 든 한국어로 연다. 제목과 lang도 화면을 따른다
  for (let seen:Promise<void>|undefined; seen !== going;) await within(8000,seen = going) // 기다리는 사이 설정이 와서 언어가 바뀌었으면 그 언어까지
  if (!shown) show(getLocale())
}
