// A hunger assessment is not over because it is old.
//
// The newsroom drops a country from its list when the last assessment is a year old. Nobody has eaten for that
// reason, so here the last one stands, with its date, until a newer one comes or two years have passed.
const MOST = 24
const months = (vintage, now) => {
  const then = new Date(`1 ${vintage} UTC`)
  return (now.getUTCFullYear() - then.getUTCFullYear()) * 12 + now.getUTCMonth() - then.getUTCMonth()
}
export const standing = (before, next, now) => {
  const has = new Set(next.map((t) => t.iso2))
  return [
    ...next,
    ...(before ?? []).filter((t) => t?.iso2 && !has.has(t.iso2) && months(t.vintage, now) < MOST),
  ]
}
