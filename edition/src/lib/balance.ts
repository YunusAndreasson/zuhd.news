// Shares the movable parts of a page between two columns, so that they end close to each other.
export interface Movable {
  name: string
  /** Where it goes if both do as well. */
  home: 'left' | 'right'
  /** Its height in either column. */
  left: number
  right: number
  /** How many pixels of balance a move has to win. */
  loath: number
}
/** From the heights of what stays: who stands where, in the order given. */
export function balance(left: number, right: number, parts: Movable[]) {
  let best = { cost: Infinity, sides: 0 }
  // A page has seven such parts at most, so every way of sharing them is soon tried.
  for (let sides = 0; sides < 2 ** parts.length; sides++) {
    let [a, b, moves] = [left, right, 0]
    parts.forEach((part, i) => {
      const side = (sides >> i) & 1 ? 'right' : 'left'
      if (side === 'right') b += part.right
      else a += part.left
      if (side !== part.home) moves += part.loath
    })
    const cost = Math.abs(a - b) + moves
    if (cost < best.cost) best = { cost, sides }
  }
  const on = (side: number) => parts.filter((_, i) => ((best.sides >> i) & 1) === side).map((p) => p.name)
  return { left: on(0), right: on(1) }
}
