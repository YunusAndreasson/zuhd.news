// The country under the pointer: its border comes up and goes down, never in
// one frame.
//
// The whole country was lifted 6% the moment the pointer entered it and
// dropped the moment it left, so a pointer crossing Europe flashed a dozen
// areas in a second. MapLibre eases no value that comes from feature state,
// so the strength is written a frame at a time, and only while one is moving.

/** Short enough to answer the pointer, long enough that a country merely crossed barely shows. */
export const BORDER_IN_MS = 160
/** Slower going than coming, so neighbours pass the light on. */
export const BORDER_OUT_MS = 260

export interface BorderLightOptions {
  /** How lit a country's border is, 0 to 1; null takes the value away. */
  write(iso: string, strength: number | null): void
  /** Reduced motion: lit and unlit at once. */
  still(): boolean
}

export interface BorderLight {
  show(iso: string | null): void
  /** What was written has been cleared from outside: write it again. */
  rewrite(): void
  destroy(): void
}

export const createBorderLight = (opts: BorderLightOptions): BorderLight => {
  const lit = new Map<string, number>()
  let on: string | null = null
  let frame = 0
  let last = 0

  const step = (now: number) => {
    frame = 0
    const dt = opts.still() ? Infinity : Math.max(0, now - last)
    last = Math.max(last, now)
    let moving = false
    for (const [iso, was] of lit) {
      const next = iso === on ? Math.min(1, was + dt / BORDER_IN_MS) : Math.max(0, was - dt / BORDER_OUT_MS)
      if (next === 0 && iso !== on) {
        lit.delete(iso)
        opts.write(iso, null)
        continue
      }
      // Every write is a frame drawn: none where nothing changed.
      if (next !== was) {
        lit.set(iso, next)
        opts.write(iso, next)
      }
      moving ||= next !== (iso === on ? 1 : 0)
    }
    if (moving) frame = requestAnimationFrame(step)
  }

  return {
    show(iso) {
      if (iso === on) return
      on = iso
      if (iso && !lit.has(iso)) lit.set(iso, 0)
      if (opts.still()) return step(last)
      if (frame) return
      last = performance.now()
      frame = requestAnimationFrame(step)
    },
    rewrite() {
      for (const [iso, strength] of lit) if (strength > 0) opts.write(iso, strength)
    },
    destroy() {
      if (frame) cancelAnimationFrame(frame)
      lit.clear()
    },
  }
}
