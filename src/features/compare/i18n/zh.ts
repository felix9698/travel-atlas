import { type Words } from '../../../i18n/index.ts'
import type { ko } from './ko.ts'

export default {
  'cmp.title':'同一地点，不同年份',
  'cmp.two':'两条记录',
  'cmp.same':'同一地点',
  'cmp.width':'较早照片的可见宽度',
  'cmp.shown':({date,n})=>`${date}的照片 ${n}%`,
  'cmp.photosOf':({date})=>`${date}的照片`,
  'cmp.nth':({n})=>`第 ${n} 张照片`,
  'cmp.close':'关闭',
  'cmp.lost':'找不到要比较的记录',
  'cmp.lostMeta':'可能已被删除，或在其他窗口中做了更改。',
  'cmp.none':'还没有可比较的照片组合',
  'cmp.noneMeta':'在不同年份重访同一地点并留下照片，即可并排查看。',
  'cmp.back':'返回',
  'apart.days':({n})=>`${n} 天后`,
  'apart.sameDay':'同一天',
  'apart.aboutYears':({n})=>`约 ${n} 年后`,
  'apart.sameYear':'同一年',
  'apart.years':({n})=>`${n} 年`,
  'apart.months':({n})=>`${n} 个月`,
  'apart.both':({years,months})=>`${years} ${months}`,
  'apart.after':({span})=>`${span}后`
} satisfies Words<typeof ko>
