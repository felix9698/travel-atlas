import { dictionary } from '../../../i18n/index.ts'
import { ko } from './ko.ts'

export const t = dictionary(ko,{
  en:()=>import('./en.ts'),
  ja:()=>import('./ja.ts'),
  zh:()=>import('./zh.ts'),
  fr:()=>import('./fr.ts'),
  es:()=>import('./es.ts')
})
