import type { DateValue, Day, Goal, ID, Region, Trip } from './model.ts'

export type DateRange = { start?: Day, end?: Day }
export type Stats = {
  regions: Set<Region>, tripIds: Set<ID>, days: Set<Day>, fulfilledWishIds: Set<ID>
  stamps: Map<Region, { date: DateValue, uncertain: boolean }>
}

// Bounds are used only to compare partial dates. They never become recorded dates.
function bounds(date: DateValue): [string,string] {
  if (date.precision === 'unknown') return ['', '9999-12-31']
  if (date.precision === 'day') return [date.value, date.value]
  if (date.precision === 'year') return [date.value + '-01-01', date.value + '-12-31']
  const [year, month] = date.value.split('-').map(Number)
  const end = new Date(0)
  end.setUTCFullYear(year, month, 0)
  const last = end.getUTCDate()
  return [date.value + '-01', date.value + '-' + last]
}
export function summarize(trips: readonly Trip[], range: DateRange = {}): Stats {
  const stats: Stats = {
    regions: new Set(), tripIds: new Set(), days: new Set(), fulfilledWishIds: new Set(), stamps: new Map()
  }
  const dates = new Map<Region,DateValue[]>()
  for (const trip of trips) {
    const places = new Map(trip.places.map(p => [p.id, p.region]))
    const wishes = new Map(trip.plan.map(item => [item.id,item.wishId]))
    for (const e of trip.entries) {
      const date = e.when.date
      const [first,last] = bounds(date)
      if ((range.start || range.end) && date.precision === 'unknown') continue
      if ((range.start && first < range.start) || (range.end && last > range.end)) continue
      if (date.precision === 'day') stats.days.add(date.value)
      if (e.kind !== 'visit') continue
      stats.tripIds.add(trip.id)
      const wishId = e.planItemId && wishes.get(e.planItemId)
      if (wishId) stats.fulfilledWishIds.add(wishId)
      const region = e.placeId && places.get(e.placeId)
      if (!region) continue
      stats.regions.add(region)
      if (!dates.has(region)) dates.set(region,[])
      dates.get(region)!.push(date)
    }
  }
  // An undated visit still makes the earliest known date uncertain even when
  // the user adds an older dated trip later. The answer is independent of file order.
  for (const [region,visits] of dates) {
    const date = visits.reduce((best,next) => {
      const [from,to] = bounds(best), [start,end] = bounds(next)
      return end < to || (end === to && start > from) ? next : best
    })
    const uncertain = date.precision !== 'day' ||
      visits.some(other => other.precision !== 'day' && bounds(other)[0] <= date.value)
    stats.stamps.set(region,{date,uncertain})
  }
  return stats
}

export function goalProgress(goal: Goal, trips: readonly Trip[]) {
  if (goal.metric === 'manual') return { value: Number(goal.done), target: 1, done: goal.done }
  const stats = summarize(trips, goal)
  const value = goal.metric === 'wishes' ?
    [...stats.fulfilledWishIds].filter(id => goal.wishIds.includes(id)).length :
    goal.metric === 'regions' ? stats.regions.size : stats.days.size
  return { value, target: goal.target, done: value >= goal.target }
}
