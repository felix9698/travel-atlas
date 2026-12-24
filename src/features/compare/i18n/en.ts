import { plural, type Words } from '../../../i18n/index.ts'
import type { ko } from './ko.ts'

export default {
  'cmp.title':'Same place, another year',
  'cmp.two':'Two entries',
  'cmp.same':'Same place',
  'cmp.width':'Visible width of the earlier photo',
  'cmp.shown':({date,n})=>`Photo from ${date}, ${n}%`,
  'cmp.photosOf':({date})=>`Photos from ${date}`,
  'cmp.nth':({n})=>`Photo ${n}`,
  'cmp.close':'Close',
  'cmp.lost':'The entries to compare couldn’t be found',
  'cmp.lostMeta':'They may have been deleted or changed in another window.',
  'cmp.none':'Nothing to compare yet',
  'cmp.noneMeta':'Take photos at the same place in different years to see them side by side.',
  'cmp.back':'Back',
  'apart.days':({n})=>`${n} ${plural('en',n,{one:'day',other:'days'})} later`,
  'apart.sameDay':'Same day',
  'apart.aboutYears':({n})=>`About ${n} ${plural('en',n,{one:'year',other:'years'})} later`,
  'apart.sameYear':'Same year',
  'apart.years':({n})=>`${n} ${plural('en',n,{one:'year',other:'years'})}`,
  'apart.months':({n})=>`${n} ${plural('en',n,{one:'month',other:'months'})}`,
  'apart.both':({years,months})=>`${years}, ${months}`,
  'apart.after':({span})=>`${span} later`
} satisfies Words<typeof ko>
