export const W = 1000
export const H = 680
export const FROM = 1990
export const TO = 2024
export const x = (v: number) => ((Math.log2(v) - Math.log2(400)) / (Math.log2(160000) - Math.log2(400))) * W
export const r = (v: number) => Math.max(3, Math.sqrt(v / 1.45e9) * 66)
export const sides = {
  life: {
    col: 5,
    label: 'Life expectancy (years)',
    lo: 10,
    hi: 90,
    ticks: [20, 30, 40, 50, 60, 70, 80],
    of: (v: number) => v,
    say: (v: number) => v.toFixed(1) + ' years',
  },
  child: {
    col: 6,
    label: 'Alive at age 5 (per 100)',
    lo: 50,
    hi: 106,
    ticks: [50, 60, 70, 80, 90, 100],
    of: (v: number) => 100 - v / 10,
    say: (v: number) => v.toFixed(1) + ' of 100 survive',
  },
  births: {
    col: 7,
    label: 'Births per woman',
    lo: 0,
    hi: 9,
    ticks: [2, 4, 6, 8],
    of: (v: number) => v,
    say: (v: number) => v.toFixed(1) + ' births',
  },
} as const

export const y = (v: number, axis: (typeof sides)[keyof typeof sides] = sides.life) =>
  H - ((v - axis.lo) / (axis.hi - axis.lo)) * H
