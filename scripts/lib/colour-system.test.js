// The colour system: that it is a system, and that it holds.
//
// style.css once carried 180 raw hex literals across 61 distinct values, with
// nine near-black surfaces inside three points of each other and four greens
// for one idea. Nothing was wrong in isolation; the file simply had no way to
// tell an intentional step from a typo, and two of the accidents were real
// accessibility failures (`--text-dim` at 4.48:1, the map's focus ring at
// 2.63:1 against its own ground).
//
// Three invariants, each pinning one of those failure modes:
//
//   1. Colour is declared once. No literal outside the two token blocks.
//   2. Every ink/surface pair the system defines clears WCAG AA, in both
//      schemes and on every surface it can land on. This is a claim the
//      comments in style.css make; here it is checked.
//   3. The values shared with `_map/style.ts` agree. MapLibre paints the
//      canvas and CSS paints the chrome sitting on it — they cannot import
//      each other, so the only thing keeping the seam invisible is this.

import { themeFor } from './og-image.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { AA, channels, composite, contrast, luminance, luminanceOf, NON_TEXT } from './contrast.js'

const ROOT = new URL('../..', import.meta.url).pathname
const css = readFileSync(join(ROOT, 'public/style.css'), 'utf8')
const mapStyle = readFileSync(join(ROOT, 'public/islands/_map/style.ts'), 'utf8')

// --- token access ----------------------------------------------------------

const token = (name) => {
  const m = css.match(new RegExp(`\\n\\s*${name}:\\s*([^;]+);`))
  assert.ok(m, `token ${name} is not declared`)
  return m[1].trim().replace(/var\((--[\w-]+)\)/g, (_, alias) => token(alias))
}

/** `light-dark(a, b)` → [a, b]; anything else → [v, v]. */
const scheme = (value) => {
  const m = value.match(/^light-dark\(\s*(.+?),\s*(.+)\)$/)
  return m ? [m[1].trim(), m[2].trim()] : [value, value]
}

// --- contrast --------------------------------------------------------------


// Hairlines are translucent; contrast belongs to the pixel on each surface.
const painted = (value, bg) => {
  const alpha = value.match(/^rgb\((\d+) (\d+) (\d+) \/ (\d+)%\)$/)
  if (alpha) return composite(alpha.slice(1, 4).map(Number), Number(alpha[4]) / 100, channels(bg))
  assert.match(value, /^#(?:[\da-f]{3}|[\da-f]{6})$/i)
  return channels(value)
}

const assertContrast = (fgName, fg, bgName, bg, min) => {
  const r = contrast(painted(fg, bg), bg)
  assert.ok(
    r >= min,
    `${fgName} (${fg}) on ${bgName} (${bg}) is ${r.toFixed(2)}:1, needs ${min}:1`,
  )
}

// --- 1. colour is declared once -------------------------------------------

test('no colour literal lives outside the two token blocks', () => {
  const rootStart = css.indexOf(':root {')
  const rootEnd = css.indexOf('\n}\n', rootStart)
  const darkStart = css.indexOf('body.map-page,\nbody.doc-page {\n  --map-ground:')
  assert.ok(darkStart > 0, 'the dark-surface token block should be findable')
  const darkEnd = css.indexOf('\n}\n', darkStart)

  const outside = css.slice(0, rootStart) + css.slice(rootEnd, darkStart) + css.slice(darkEnd)
  const code = outside.replace(/\/\*[\s\S]*?\*\//g, '')

  const hex = [...code.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => m[0])
  // `#000` in a mask-image is an alpha channel, not a colour: a mask reads
  // luminance, so black means "hide" and nothing else. It is not part of the
  // palette and has no theme.
  const palette = hex.filter((h) => !/^#0{3,6}$/.test(h))
  assert.deepEqual(
    palette,
    [],
    `these should be tokens: ${[...new Set(palette)].join(', ')}`,
  )

  // Legacy `rgba(r, g, b, a)` alongside modern `rgb(r g b / a)` is two
  // notations for one thing.
  assert.equal(
    [...code.matchAll(/rgba\(/g)].length,
    0,
    'use the space/slash form: rgb(r g b / a)',
  )
})

// --- 2. the contrast the comments promise ---------------------------------

const SITE_INK = ['--ink-heading', '--ink-prose', '--ink-quiet', '--ink-inactive']
const SITE_SURFACE = ['--bg', '--bg-soft']

test('every site ink clears AA on every site surface, in both schemes', () => {
  for (const [i, name] of ['light', 'dark'].entries()) {
    for (const ink of SITE_INK) {
      for (const surface of SITE_SURFACE) {
        assertContrast(
          `${name} ${ink}`, scheme(token(ink))[i],
          surface, scheme(token(surface))[i],
          AA,
        )
      }
    }
  }
})

test('a signed change is legible in both schemes', () => {
  for (const [i, name] of ['light', 'dark'].entries()) {
    for (const mark of ['--pos', '--neg']) {
      for (const surface of SITE_SURFACE) {
        assertContrast(
          `${name} ${mark}`, scheme(token(mark))[i],
          surface, scheme(token(surface))[i],
          AA,
        )
      }
    }
  }
})

const MAP_INK = ['--map-ink-heading', '--map-ink-prose', '--map-ink-quiet', '--map-ink-inactive']
const MAP_SURFACE = ['--map-ground', '--map-row-hover', '--map-panel', '--map-row-active']

test('compatibility names resolve to the inks, surfaces and lines the palette measures', () => {
  const aliases = {
    '--ink-heading': ['--text-emphasis'],
    '--ink-prose': ['--text'],
    '--ink-quiet': ['--text-secondary', '--text-dim'],
    '--line-divider': ['--rule', '--rule-soft'],
    '--map-ink-heading': ['--map-ink', '--map-ink-strong'],
    '--map-ink-prose': ['--map-ink-body'],
    '--map-ink-quiet': ['--map-ink-soft', '--map-ink-muted', '--map-ink-dim', '--map-stale'],
    '--map-ground': ['--map-inset', '--map-sunken'],
    '--map-row-active': ['--map-raised'],
    '--map-line-divider': ['--map-line', '--map-line-soft'],
    '--map-line-edge': ['--map-line-card'],
  }
  for (const [role, names] of Object.entries(aliases)) {
    for (const name of names) assert.equal(token(name), token(role), name)
  }
})

test('every dark-surface ink clears AA on every dark surface', () => {
  // Including combinations no rule currently makes. The point of a scale is
  // that any step may be used on any surface without a second thought; a token
  // that fails somewhere inside its own system is a trap for the next edit.
  for (const ink of [...MAP_INK, '--map-pos', '--map-neg']) {
    for (const surface of MAP_SURFACE) {
      assertContrast(ink, token(ink), surface, token(surface), AA)
    }
  }
})

test('focus rings meet the non-text threshold wherever they land', () => {
  for (const [i, name] of ['light', 'dark'].entries()) {
    for (const surface of SITE_SURFACE) {
      assertContrast(
        `${name} --focus`, scheme(token('--focus'))[i],
        surface, scheme(token(surface))[i],
        NON_TEXT,
      )
    }
  }
  for (const surface of MAP_SURFACE) {
    assertContrast('--map-focus', token('--map-focus'), surface, token(surface), NON_TEXT)
  }
})

/**
 * The one control on the map that is only reachable by finding it.
 *
 * This file's whole method is reading colour *literals*, and an alpha is not
 * one — which `design-system.md` states as a rule ("quiet is an ink step, never
 * opacity") and this suite has no way to enforce. The pane seam's fold button
 * was the rule's own counter-example: `opacity: 0.5` over `--map-ink-dim`,
 * measured off the rendered page at **2.97:1**, under the `NON_TEXT` floor
 * every other control here is held to, on the only handle either rail has —
 * with a comment above it asserting that a control nobody can see is a control
 * nobody has.
 *
 * So the assertion is structural rather than numeric: the resting state must be
 * expressed in tokens this suite can read. It cannot check what `opacity` does
 * to it, which is exactly why `opacity` may not be what says it.
 */
/**
 * The same guard, on the switch the money block borrows.
 *
 * `.map-range` is now two controls — the map's story window and the money
 * rail's — so an `opacity` added to it to quieten an unpressed position would
 * dim both, and this suite cannot see it happen. The unlit state is
 * `--map-ink-inactive` and the lit one `--map-ink` on `--map-raised`; both are
 * measured below, and neither means anything if an alpha is composited over
 * them afterwards.
 */
test('the range switch is quiet by ink, not by alpha', () => {
  const block = css.match(/(?:^|\n)\.map-range\s*\{[^}]*\}/)
  assert.ok(block, '.map-range should exist — it is the window switch on two controls')
  assert.ok(
    !/\bopacity\s*:/.test(block[0]),
    'a range position is dimmed with opacity, which this suite cannot measure — use an ink step',
  )
  assertContrast(
    '--map-ink-inactive', token('--map-ink-inactive'),
    '--map-sunken', token('--map-sunken'),
    NON_TEXT,
  )
  assertContrast(
    '--map-ink', token('--map-ink'),
    '--map-raised', token('--map-raised'),
    NON_TEXT,
  )
})

/**
 * The two caveats the money rows print, and the reason they are structural.
 *
 * `.map-markets-age` says how old a reading is and `.map-markets-level` says
 * what the instrument costs. Both are *quieter* than the figure beside them by
 * design — an age is a footnote and a level is not a signed quantity — and
 * "quieter" is exactly the instruction that has been carried out with `opacity`
 * three times on this surface: the filter chips at 2.33:1, the scrubber track's
 * day labels at 1.51:1, the seam toggle at 2.97:1. Each survived because this
 * suite reads colour *literals* and an alpha is not one.
 *
 * So the assertion is what it can be — that the resting state is expressed in
 * tokens — plus the measurement of the tokens themselves. The rail sits on
 * `--map-sunken`; the rows also open a panel over `--map-raised`.
 */
test('a story row’s hook is quiet by ink, not by alpha', () => {
  // The sentence under a headline sits a step below it and steps again on a
  // read row. Both steps are tokens, which the ink-by-surface test above
  // measures; an `opacity` here would be a third step it cannot see.
  // Anchored to the line: the read row's own override of this colour is nested
  // inside `.map-feed-item.is-read` and comes first in the file.
  const block = css.match(/^\.map-feed-sub\s*\{[^}]*\}/m)
  assert.ok(block, '.map-feed-sub should exist — it is the hook under a headline')
  assert.ok(
    !/\bopacity\s*:/.test(block[0]),
    '.map-feed-sub is dimmed with opacity, which this suite cannot measure — use an ink step',
  )
  assert.match(block[0], /color:\s*var\(--map-ink-soft\)/)
})

test('the money rows’ caveats are quiet by ink, not by alpha', () => {
  for (const cls of ['map-markets-age', 'map-markets-level']) {
    const block = css.match(new RegExp(`\\.${cls}\\s*\\{[^}]*\\}`))
    assert.ok(block, `.${cls} should exist — it is what a stale or unpriced row says`)
    assert.ok(
      !/\bopacity\s*:/.test(block[0]),
      `.${cls} is dimmed with opacity, which this suite cannot measure — use an ink step`,
    )
  }
  // The age is the quietest of the two and is still text on the rail.
  for (const surface of ['--map-sunken', '--map-raised', '--map-panel']) {
    assertContrast('--map-ink-muted', token('--map-ink-muted'), surface, token(surface), AA)
    assertContrast('--map-ink-body', token('--map-ink-body'), surface, token(surface), AA)
  }
})

/**
 * The controls that stand on the canvas, and why they get their own assertion.
 *
 * `.map-mapctl` holds the layer trigger, the ground picker and the key — the
 * three things that decide what the map draws — and it is the only chrome on
 * this site that sits over a surface the *reader* moves. Whatever the globe is
 * panned to is behind it, and the land ramp's brightest stop is a long way from
 * `--map-ground`, so an `opacity` here would dim its contents against a ground
 * that is not fixed and cannot be measured from a token.
 *
 * The translucency of the box itself is deliberate and is not what this checks:
 * it is a `color-mix` over `--map-panel`, a *colour*, which the literal scan
 * above already covers and which says the map continues underneath. What must
 * not appear is `opacity` on the box or on anything in it — the failure mode
 * that has already put a filter chip at 2.33:1, the scrubber's day labels at
 * 1.51:1 and the seam toggle at 2.97:1, each time invisibly to this suite.
 */
test('the map’s own controls are quiet by ink, not by alpha', () => {
  const block = css.match(/body\.map-wide \.map-mapctl\s*\{(?:[^{}]|\{[^{}]*\})*\}/)
  assert.ok(block, 'body.map-wide .map-mapctl should exist — it is the map’s control cluster')
  assert.ok(
    !/\bopacity\s*:/.test(block[0]),
    'the map control cluster is dimmed with opacity, which this suite cannot measure — use an ink step',
  )
  // Its own edge, and the quietest label in it, against the ground it floats on
  // and against the panel tone it is mixed from.
  for (const surface of ['--map-ground', '--map-panel']) {
    assertContrast('--map-line-card', token('--map-line-card'), surface, token(surface), 1.2)
    assertContrast('--map-ink-dim', token('--map-ink-dim'), surface, token(surface), NON_TEXT)
    assertContrast('--map-ink-strong', token('--map-ink-strong'), surface, token(surface), AA)
  }
})

test('the seam control is quiet by ink, not by alpha', () => {
  const block = css.match(/\.map-seam-toggle\s*\{[^}]*\}/)
  assert.ok(block, '.map-seam-toggle should exist — it is the only way to unfold a pane')
  assert.ok(
    !/\bopacity\s*:/.test(block[0]),
    'the seam toggle is dimmed with opacity, which this suite cannot measure — use an ink step',
  )
  assertContrast(
    '--map-ink-dim', token('--map-ink-dim'),
    '--map-panel', token('--map-panel'),
    NON_TEXT,
  )
  assertContrast(
    '--map-ink-dim', token('--map-ink-dim'),
    '--map-ground', token('--map-ground'),
    NON_TEXT,
  )
})

test('decoration and data marks meet the non-text threshold', () => {
  for (const surface of ['--map-ground', '--map-panel']) {
    assertContrast('--map-underline', token('--map-underline'), surface, token(surface), NON_TEXT)
  }
  for (const mark of ['--map-straits', '--map-straits-surge']) {
    assertContrast(mark, token(mark), '--map-ground', token('--map-ground'), NON_TEXT)
  }
})

test('the ink scale actually descends', () => {
  // The four roles must remain distinguishable, even at the AA floor.
  for (const i of [0, 1]) {
    const lums = SITE_INK.map(n => luminance(scheme(token(n))[i]))
    for (let j = 1; j < lums.length; j++) {
      assert.ok(i === 0 ? lums[j] > lums[j - 1] : lums[j] < lums[j - 1], SITE_INK[j])
    }
  }
  const lums = MAP_INK.map((n) => luminance(token(n)))
  for (let i = 1; i < lums.length; i++) {
    assert.ok(
      lums[i] < lums[i - 1],
      `${MAP_INK[i]} is not quieter than ${MAP_INK[i - 1]}`,
    )
  }
  const surfaces = MAP_SURFACE.map((n) => luminance(token(n)))
  for (let i = 1; i < surfaces.length; i++) {
    assert.ok(
      surfaces[i] > surfaces[i - 1],
      `${MAP_SURFACE[i]} is not higher than ${MAP_SURFACE[i - 1]}`,
    )
  }
})

// --- 3. the seam with the map engine --------------------------------------

test('the values shared with _map/style.ts agree', () => {
  const ts = (path) => {
    const m = mapStyle.match(new RegExp(`${path}:\\s*'(#[0-9a-fA-F]{3,8})'`))
    assert.ok(m, `${path} is not declared in _map/style.ts`)
    return m[1]
  }
  // The HUD and scrubber gradients fade into the canvas's space. A drift here
  // is a visible seam between the map and the chrome on top of it.
  assert.equal(token('--map-ground'), ts('space'), '--map-ground must equal MAP_COLOURS.space')
  assert.equal(scheme(token('--bg'))[1], ts('space'), 'dark pages share the map ground')
  assert.equal(scheme(token('--bg-soft'))[1], token('--map-panel'), 'floating panels share a tone')
  // Makkah on the map is the site's gold, as on the page and in the app.
  assert.equal(scheme(token('--brand'))[1], ts('makkah'), 'MAP_COLOURS.makkah must equal --brand on dark')
  // The chokepoint sparkline is CSS, and is tinted with the same two colours
  // as the marker the reader clicked to open it.
  assert.equal(token('--map-straits'), ts('straits'), '--map-straits must equal OVERLAY_COLOUR.straits')
  assert.equal(
    token('--map-straits-surge'),
    ts('straitsSurge'),
    '--map-straits-surge must equal OVERLAY_COLOUR.straitsSurge',
  )
  // The exchange marker is drawn by MapLibre from OVERLAY_COLOUR; its sparkline
  // is drawn by CSS from these tokens. They are the same two colours saying the
  // same thing, and the whole argument for reusing the site's signed-change
  // pair rather than inventing a market green is that there is one vocabulary
  // — which only holds while these agree.
  assert.equal(token('--map-pos'), ts('marketUp'), '--map-pos must equal OVERLAY_COLOUR.marketUp')
  assert.equal(
    token('--map-neg'),
    ts('marketDown'),
    '--map-neg must equal OVERLAY_COLOUR.marketDown',
  )
})

test('the brand mark is the only chromatic token on the site palette', () => {
  // Every other site token is a neutral. If a second hue appears here it is
  // either a mistake or a decision that deserves its own name and comment.
  const chromatic = (hex) => {
    const [r, g, b] = painted(hex, '#fff')
    return Math.max(r, g, b) - Math.min(r, g, b) > 12
  }
  for (const name of [...SITE_INK, ...SITE_SURFACE, '--line-divider', '--line-edge', '--accent', '--focus']) {
    for (const v of scheme(token(name))) {
      assert.ok(!chromatic(v), `${name} (${v}) carries a hue; only --brand may`)
    }
  }
  for (const v of scheme(token('--brand'))) assert.ok(chromatic(v), `--brand (${v}) should be the chromatic one`)
})

test('the brand gold is a mark in both schemes', () => {
  // The reading-progress bar and the blockquote rule are drawn in it, and a
  // one-value gold measured 2.29:1 on white.
  for (const [i, name] of ['light', 'dark'].entries()) {
    for (const surface of SITE_SURFACE) {
      assertContrast(
        `${name} --brand`, scheme(token('--brand'))[i],
        surface, scheme(token(surface))[i],
        NON_TEXT,
      )
    }
  }
})

test('a rule is seen on both surfaces and never underlines a link', () => {
  // Dark mode's rule was 1.13:1 on --bg and darker than --bg-soft, and it was
  // the only underline on the source links.
  for (const [i, name] of ['light', 'dark'].entries()) {
    const ink = luminance(scheme(token('--text'))[i])
    for (const surface of SITE_SURFACE) {
      const bg = scheme(token(surface))[i]
      const rule = painted(scheme(token('--rule'))[i], bg)
      assert.ok(contrast(rule, bg) >= 1.1, `${name} --rule is ${contrast(rule, bg).toFixed(2)}:1 on ${surface}`)
      assert.ok(
        Math.abs(luminanceOf(rule) - ink) < Math.abs(luminance(bg) - ink),
        `${name} --rule sits beyond ${surface}, away from the ink`,
      )
    }
  }
  assert.ok(!/text-decoration-color:\s*var\(--rule/.test(css), 'a link is underlined in --rule; use an ink')
})

test('a played briefing is quiet by ink, not by alpha', () => {
  const block = css.match(/\n\.audio-briefing\s*\{(?:[^{}]|\{[^{}]*\})*\}/)
  assert.ok(block, '.audio-briefing should exist')
  assert.ok(!/\bopacity\s*:/.test(block[0]), '.audio-briefing is dimmed with opacity, which this suite cannot measure')
})

test('share card text clears AA on the rendered card background', () => {
  for (const variant of ['light', 'dark']) {
    const { fg, dim, bg } = themeFor(variant)
    for (const ink of [fg, dim]) assert.ok(contrast(ink, bg) >= AA, `${variant} ${ink}`)
  }
})
