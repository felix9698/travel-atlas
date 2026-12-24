import { plural, type Words } from '../../../i18n/index.ts'
import type { ko } from './ko.ts'

export default {
  'cmp.title':'Même lieu, autre année',
  'cmp.two':'Deux entrées',
  'cmp.same':'Même lieu',
  'cmp.width':'Largeur visible de la photo la plus ancienne',
  'cmp.shown':({date,n})=>`Photo (${date}), ${n} %`,
  'cmp.photosOf':({date})=>`Photos (${date})`,
  'cmp.nth':({n})=>`Photo ${n}`,
  'cmp.close':'Fermer',
  'cmp.lost':'Entrées à comparer introuvables',
  'cmp.lostMeta':'Elles ont peut-être été supprimées ou modifiées dans une autre fenêtre.',
  'cmp.none':'Rien à comparer pour l’instant',
  'cmp.noneMeta':'Photographiez un même lieu à des années différentes pour voir les deux photos côte à côte.',
  'cmp.back':'Retour',
  'apart.days':({n})=>`${n} ${plural('fr',n,{one:'jour',other:'jours'})} plus tard`,
  'apart.sameDay':'Même jour',
  'apart.aboutYears':({n})=>`Env. ${n} ${plural('fr',n,{one:'an',other:'ans'})} plus tard`,
  'apart.sameYear':'Même année',
  'apart.years':({n})=>`${n} ${plural('fr',n,{one:'an',other:'ans'})}`,
  'apart.months':({n})=>`${n} mois`,
  'apart.both':({years,months})=>`${years} et ${months}`,
  'apart.after':({span})=>`${span} plus tard`
} satisfies Words<typeof ko>
