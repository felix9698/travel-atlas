// 화면 묶음에서 가장 먼저 도는 모듈(index.html의 첫 스크립트). lifetime.ts의 안내도 <html lang>을 보므로 그보다 앞서 언어를 적는다.
import { languageOf, preferredLocale, type Locale } from '../../shared/model.ts'

/** 설정을 읽기 전과 읽지 못했을 때의 언어. 새 프로필의 설정에도 서버가 같은 값을 적는다. */
export const systemLocale = preferredLocale(navigator.languages)
export const markLanguage = (locale:Locale) => { document.documentElement.lang = locale === 'zh-CN' ? locale : languageOf(locale) }
markLanguage(systemLocale)
