import { type Words } from '../../../i18n/index.ts'
import type { ko } from './ko.ts'

export default {
  'cmp.title':'同じ場所、別の年',
  'cmp.two':'2つの記録',
  'cmp.same':'同じ場所',
  'cmp.width':'古い方の写真が見える幅',
  'cmp.shown':({date,n})=>`${date}の写真${n}%`,
  'cmp.photosOf':({date})=>`${date}の写真`,
  'cmp.nth':({n})=>`写真${n}`,
  'cmp.close':'閉じる',
  'cmp.lost':'比べる記録が見つかりません',
  'cmp.lostMeta':'削除されたか、別のウィンドウで変更された可能性があります。',
  'cmp.none':'比べられる組み合わせがまだありません',
  'cmp.noneMeta':'同じ場所を別の年にも訪れて写真を残すと、2枚を並べて見られます。',
  'cmp.back':'戻る',
  'apart.days':({n})=>`${n}日後`,
  'apart.sameDay':'同じ日',
  'apart.aboutYears':({n})=>`約${n}年後`,
  'apart.sameYear':'同じ年',
  'apart.years':({n})=>`${n}年`,
  'apart.months':({n})=>`${n}か月`,
  'apart.both':({years,months})=>`${years}${months}`,
  'apart.after':({span})=>`${span}後`
} satisfies Words<typeof ko>
