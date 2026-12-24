import { plural, type Words } from '../../../i18n/index.ts'
import type { ko } from './ko.ts'

export default {
  'cmp.title':'Mismo lugar, otro año',
  'cmp.two':'Dos entradas',
  'cmp.same':'Mismo lugar',
  'cmp.width':'Anchura visible de la foto más antigua',
  'cmp.shown':({date,n})=>`Foto de ${date}, ${n} %`,
  'cmp.photosOf':({date})=>`Fotos de ${date}`,
  'cmp.nth':({n})=>`Foto ${n}`,
  'cmp.close':'Cerrar',
  'cmp.lost':'No se encontraron las entradas que quieres comparar',
  'cmp.lostMeta':'Puede que se hayan eliminado o cambiado en otra ventana.',
  'cmp.none':'Aún no hay nada que comparar',
  'cmp.noneMeta':'Haz fotos en el mismo lugar en años distintos para verlas una junto a otra.',
  'cmp.back':'Volver',
  'apart.days':({n})=>`${n} ${plural('es',n,{one:'día',other:'días'})} después`,
  'apart.sameDay':'Mismo día',
  'apart.aboutYears':({n})=>`Aprox. ${n} ${plural('es',n,{one:'año',other:'años'})} después`,
  'apart.sameYear':'Mismo año',
  'apart.years':({n})=>`${n} ${plural('es',n,{one:'año',other:'años'})}`,
  'apart.months':({n})=>`${n} ${plural('es',n,{one:'mes',other:'meses'})}`,
  'apart.both':({years,months})=>`${years} y ${months}`,
  'apart.after':({span})=>`${span} después`
} satisfies Words<typeof ko>
