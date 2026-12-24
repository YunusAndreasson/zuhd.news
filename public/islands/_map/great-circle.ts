// The shortest way between two places on a sphere: how far, which way, and the
// places along it. Shared by the hover chevron, which points along one, and a
// story's path, which is drawn along several.

const RAD = Math.PI / 180

/** A place as MapLibre has it: longitude, then latitude. */
export type At = [lng: number, lat: number]

/** Degrees of arc between two places. */
export const arc = (a: At, b: At): number => {
  const [l1, p1] = [a[0] * RAD, a[1] * RAD]
  const [l2, p2] = [b[0] * RAD, b[1] * RAD]
  const h = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin((l2 - l1) / 2) ** 2
  return (2 * Math.asin(Math.min(1, Math.sqrt(h)))) / RAD
}

/** Initial great-circle bearing from `a` to `b`, radians clockwise from north. */
export const bearingTo = (a: At, b: At): number => {
  const [l1, p1] = [a[0] * RAD, a[1] * RAD]
  const [l2, p2] = [b[0] * RAD, b[1] * RAD]
  const y = Math.sin(l2 - l1) * Math.cos(p2)
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(l2 - l1)
  return Math.atan2(y, x)
}

/** The place `deg` degrees along bearing `theta` from `a`. */
export const along = (a: At, theta: number, deg: number): At => {
  const [l1, p1] = [a[0] * RAD, a[1] * RAD]
  const d = deg * RAD
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(theta))
  const l2 = l1 + Math.atan2(Math.sin(theta) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2))
  return [((((l2 / RAD + 540) % 360) + 360) % 360) - 180, p2 / RAD]
}
