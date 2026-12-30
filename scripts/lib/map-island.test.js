// Mount/teardown smoke test for the situational-map island.
//
// The geometry is covered by map-geo.test.js; this covers the wiring — that
// the island builds its DOM, survives a render frame, responds to input, and
// removes everything it created on teardown. Without it, a typo in the mount
// path only shows up as a blank homepage.
//
// The map engine is MapLibre, which needs WebGL that jsdom does not have, so
// the bundle is built with a stub aliased in its place. That keeps this suite
// focused on what it can actually verify — the DOM wiring, the controls, the
// feed, and that teardown removes everything — while the rendering itself is
// checked visually via scripts/shoot.mjs.

import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { findPackageJSON } from 'node:module'
import { bundleIsland, scratchDir } from './island-bundle.js'
import { printedFeed } from '../build/printed-feed.js'

const dir = scratchDir('map-island')

// A MapLibre stand-in: records what the island asks of it, resolves 'load'
// asynchronously like the real thing, and needs no GPU.
const stubPath = join(dir, 'maplibre-stub.mjs')
writeFileSync(
  stubPath,
  `export class Map {
    constructor(opts) {
      this.opts = opts
      // Every instance, so a test can inspect what the island actually asked
      // the engine to draw. The stub is bundled *into* the island, so a global
      // is the only channel out of it.
      ;(globalThis.__zuhdMaps ||= []).push(this)
      // NB: Map here is this stub class, not the global — use a plain object.
      this.sources = Object.create(null)
      this.layers = []
      this.images = {}
      this.handlers = {}
      this.filters = Object.create(null)
      this.layout = Object.create(null)
      this.featureState = Object.create(null)
      this.padding = null
      // The gesture handlers, recorded rather than merely tolerated: which
      // point a wheel zooms about is a decision this island makes and a test
      // below reads back off \`zoomAnchors\`.
      this.zoomAnchors = []
      this.touchZoomRotate = {
        disableRotation: () => { this.rotationDisabled = true },
        enable: (o) => this.zoomAnchors.push(['touch', o?.around ?? null]),
      }
      // Modelled with MapLibre's own guard, because the guard is the bug: the
      // real enable() begins if (this.isEnabled()) return, so an option passed
      // to a live map sets nothing and the anchor silently stays on the
      // pointer. A stub that always accepted would let that regression back in
      // with a green test.
      this.scrollZoomEnabled = true
      this.scrollZoom = {
        enable: (o) => {
          if (this.scrollZoomEnabled) return
          this.scrollZoomEnabled = true
          this.zoomAnchors.push(['scroll', o?.around ?? null])
        },
        disable: () => { this.scrollZoomEnabled = false },
      }
      // The third zoom gesture, and the only one with nowhere to put an anchor:
      // \`ClickZoomHandler\` has no options object and always eases to
      // \`around: unproject(point)\`, which the globe camera helper answers with
      // a warning and a \`setLocationAtPoint\` — so the island turns the handler
      // off on the sphere and does the centred zoom itself. Whether it is
      // enabled *is* that decision, so the stub records it, not swallows it.
      this.doubleClickZoomEnabled = true
      this.doubleClickZoom = {
        enable: () => { this.doubleClickZoomEnabled = true },
        disable: () => { this.doubleClickZoomEnabled = false },
      }
      queueMicrotask(() => {
        for (const f of this.styleLoaded || []) f()
      })
    }
    on(ev, a, b) { (this.handlers[ev] ||= []).push(b || a) }
    once(ev, a, b) {
      if (ev === 'style.load') (this.styleLoaded ||= []).push(b || a)
      else this.on(ev, a, b)
    }
    off(ev, fn) {
      const list = this.handlers[ev]
      if (!list) return
      const i = list.indexOf(fn)
      if (i >= 0) list.splice(i, 1)
    }
    // Writes are counted: a range press may rebuild two sources once each, and
    // nothing else may rebuild them at all.
    addSource(id, cfg) {
      this.sources[id] = {
        cfg, writes: 0, diffs: [],
        loaded() { return true },
        setData(d) { this.data = d; this.writes++ },
        updateData(diff) { this.diffs.push(diff); this.writes++ },
      }
    }
    // beforeId is recorded, because for two layers it is the whole design and
    // not a detail: the density wash has to go under the borders so a coastline
    // draws through it, and the prayer lines have to go under them for the same
    // reason. Insertion order into this array is not the style order, so the
    // anchor is the only thing a test can hold.
    addLayer(l, before) { this.layers.push(l); l.__before = before }
    // Sprite registration for the no-data hatch. The stub lacked it, and the
    // island calls it partway through addDataLayers -- so every layer after
    // the hatch (stories, disasters, conflict, genocide) silently never got
    // added. That is the shape of the bug the guard in the island now covers,
    // and the stub has to be able to reach the code past it.
    // (No backticks in here: this class is itself inside a template literal.)
    addImage(id, img) { this.images[id] = img }
    hasImage(id) { return id in this.images }
    getLayer(id) { return this.layers.find((l) => l.id === id) }
    getSource(id) { return this.sources[id] }
    getCanvas() { return (this.canvas ??= { style: {} }) }
    getContainer() { return this.opts.container }
    setPaintProperty() {}
    setLayoutProperty(id, k, v) { (this.layout[id] ||= {})[k] = v }
    setFilter(id, f) { this.filters[id] = f }
    // MapLibre's own check, thrown rather than fired: on a vector source a
    // state call without sourceLayer fires an error and writes nothing, so the
    // coastline would never take the metric's tone.
    checkStateTarget(ref) {
      const cfg = this.sources[ref.source]?.cfg ?? this.opts.style?.sources?.[ref.source]
      if (cfg?.type === 'vector' && !ref.sourceLayer) {
        throw new Error('The sourceLayer parameter must be provided for vector source types.')
      }
    }
    setFeatureState(ref, state) {
      this.checkStateTarget(ref)
      this.stateWrites = (this.stateWrites || 0) + 1
      Object.assign((this.featureState[ref.id] ||= {}), state)
    }
    // The island clears the whole source's state before every setData and only
    // writes it back once the source is settled -- feature state left across a
    // reload is replayed onto the rebuilt tiles by feature *position*, which is
    // how an ordinary scrub-while-hovering ended in "feature index out of
    // bounds" from inside MapLibre. The stub has to model both calls, and
    // isSourceLoaded, or the island throws here instead.
    // (No backticks in here either -- see the note above.)
    // Counted, not just applied. In MapLibre both of these end in _update(),
    // which dirties the source and schedules a render whether or not anything
    // actually changed -- so a handler on 'idle' that clears unconditionally
    // re-triggers 'idle' forever. What a test has to be able to see is the
    // *call*, not its effect, because the effect of the redundant call is
    // nil by definition.
    removeFeatureState(ref) {
      this.checkStateTarget(ref)
      this.stateWrites = (this.stateWrites || 0) + 1
      if (ref && ref.id != null) delete this.featureState[ref.id]
      else this.featureState = {}
    }
    // Read on 'moveend' to re-ask the hit test where the pointer ended up. The
    // answer only has to be a LngLat: nothing here checks that the inverse of
    // project above is exact, and a stub that threw would take the whole
    // settle path with it.
    unproject() { return { lng: 12, lat: 22 } }
    isSourceLoaded(id) { return id in this.sources }
    setPadding(p) { this.padding = p }
    queryRenderedFeatures() { return [] }
    getZoom() { return 2 }
    getPadding() { return { top: 0, right: 0, bottom: 0, left: 0 } }
    getCenter() { return { lng: 12, lat: 22 } }
    getBearing() { return 0 }
    getPitch() { return 0 }
    resize() {}
    setMinZoom() {}
    // A real perspective-sphere projection, and it has to be real.
    //
    // The sky solves the camera from this and nothing else -- it deliberately
    // does not read MapLibre's transform internals -- and it refuses to draw
    // at all when the three-point check says the answer is not a sphere
    // camera. So a stub returning zeros, or a linear one, would leave the
    // whole painter silently unexercised: no stars, no halo, no bodies, and a
    // passing test. f and d are a desktop-shaped camera.
    project(lngLat) {
      var D = Math.PI / 180
      var f = 1369, d = 3.17, cx = 600, cy = 300
      var unit = function (lng, lat) {
        var a = lng * D, b = lat * D, k = Math.cos(b)
        return [k * Math.cos(a), k * Math.sin(a), Math.sin(b)]
      }
      var dot = function (u, v) { return u[0] * v[0] + u[1] * v[1] + u[2] * v[2] }
      var c = this.getCenter()
      var C = unit(c.lng, c.lat)
      var n = [-C[2] * C[0], -C[2] * C[1], 1 - C[2] * C[2]]
      var nl = Math.hypot(n[0], n[1], n[2]) || 1
      n = [n[0] / nl, n[1] / nl, n[2] / nl]
      var e = [
        n[1] * C[2] - n[2] * C[1],
        n[2] * C[0] - n[0] * C[2],
        n[0] * C[1] - n[1] * C[0],
      ]
      var p = unit(lngLat[0], lngLat[1])
      var th = Math.acos(Math.max(-1, Math.min(1, dot(p, C))))
      var r = f * Math.sin(th) / (d - Math.cos(th))
      var pe = dot(p, e), pn = dot(p, n)
      var l = Math.hypot(pe, pn) || 1
      return { x: cx + pe / l * r, y: cy - pn / l * r }
    }
    // As MapLibre: flyTo stops what is under way, and stopping a flight fires
    // moveend synchronously.
    flyTo() { this.stop(); this.flight = true }
    stop() {
      if (!this.flight) return
      this.flight = false
      for (const f of [...(this.handlers.moveend || [])]) f({ type: 'moveend' })
    }
    easeTo() {}
    isStyleLoaded() { return true }
    addControl() {}
    remove() { this.removed = true }
  }
  export class NavigationControl {}
  // The open story's ring (\`ringStory\`): an element placed on the map.
  export class Marker {
    constructor(opts) { this.element = opts?.element ?? document.createElement('div') }
    setLngLat(at) { this.at = at; return this }
    addTo() { return this }
    remove() { this.element.remove(); return this }
    getElement() { return this.element }
  }
  const makeStubPopupEl = () => {
    const root = document.createElement('div')
    root.className = 'maplibregl-popup'
    const content = document.createElement('div')
    content.className = 'maplibregl-popup-content'
    root.append(content)
    return root
  }

  export class Popup {
    constructor(opts) { this.opts = opts; this.open = false; this.handlers = {} }
    // MapLibre's Popup extends Evented and fires 'close' when it is removed —
    // including by its own × button, which is the only way the island can hear
    // about a reader dismissing a story card.
    on(ev, fn) { (this.handlers[ev] ||= []).push(fn); return this }
    off(ev, fn) {
      const list = this.handlers[ev]
      if (list) list.splice(list.indexOf(fn) >>> 0, 1)
      return this
    }
    fire(ev) { for (const f of this.handlers[ev] || []) f({ type: ev }) }
    setLngLat() { return this }
    setDOMContent(node) { this.content = node; return this }
    addTo() { this.open = true; return this }
    remove() {
      const was = this.open
      this.open = false
      if (was) this.fire('close')
      return this
    }
    isOpen() { return this.open }
    // The container MapLibre writes \`locationOccludedOpacity\` onto. Null until
    // the card is open, which is what the real one does too — and the island
    // reads it on every \`move\` to keep a card hidden behind the planet from
    // going on hit-testing, so a stub without it throws on the first pan.
    getElement() { return this.open ? (this.container ||= makeStubPopupEl()) : null }
  }
  // The worker-pool lifecycle. Recorded rather than ignored, because the pair
  // has to stay a pair: \`prewarm\` without \`clearPrewarmedResources\` leaves a
  // worker running for a page that no longer has a map on it.
  export function prewarm() { globalThis.__zuhdPrewarm = (globalThis.__zuhdPrewarm || 0) + 1 }
  export function clearPrewarmedResources() {
    globalThis.__zuhdPrewarm = (globalThis.__zuhdPrewarm || 0) - 1
  }
  `,
)

// `@shared` comes from the harness and mirrors the island bundler's own alias
// (scripts/build/islands.js) — the map island pulls the GDACS severity parser
// from shared/ so the app and the web sheet reduce `severityText` to the same
// focal number.
const bundlePath = await bundleIsland(dir, 'public/islands/situation-map.ts', 'island.mjs', {
  'maplibre-gl': stubPath,
})

/** A no-op 2D context that records which operations were attempted. */
function stubContext() {
  const calls = []
  const target = {
    calls,
    canvas: null,
    setTransform: () => calls.push('setTransform'),
    clearRect: () => calls.push('clearRect'),
    fillRect: () => calls.push('fillRect'),
    fill: () => calls.push('fill'),
    stroke: () => calls.push('stroke'),
    beginPath: () => {},
    closePath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    quadraticCurveTo: () => {},
    arc: () => {},
    // The sky's own calls. Without these the Proxy hands back `undefined` and
    // the painter dies on the first frame — which, since the island swallows
    // nothing, would surface as a mount failure rather than a missing sky.
    ellipse: () => {},
    rotate: () => {},
    createRadialGradient: () => ({ addColorStop: () => {} }),
    save: () => {},
    restore: () => {},
    scale: () => {},
    translate: () => {},
    drawImage: () => calls.push('drawImage'),
    fillText: () => calls.push('fillText'),
    measureText: () => ({ width: 10 }),
  }
  // Style properties are assigned freely by the renderer.
  return new Proxy(target, {
    get: (t, k) => (k in t ? t[k] : typeof k === 'string' ? undefined : undefined),
    set: (t, k, v) => {
      t[k] = v
      return true
    },
  })
}

function setupDom() {
  const dom = new JSDOM('<!doctype html><html><body><div id="host"></div></body></html>', {
    pretendToBeVisual: true,
    url: 'https://zuhd.news/',
  })
  const { window } = dom

  window.HTMLCanvasElement.prototype.getContext = function () {
    if (!this.__ctx) this.__ctx = stubContext()
    return this.__ctx
  }
  // jsdom reports a zero box for everything, and the sky sizes its buffer from
  // one — so without this it measures 0×0, returns before it has drawn
  // anything, and every assertion about it passes against a canvas that never
  // ran. `clientWidth`/`clientHeight` below are stubbed for the same reason;
  // this is the same lie told to the one caller that asks a different way.
  window.HTMLCanvasElement.prototype.getBoundingClientRect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 1200, bottom: 600, width: 1200, height: 600, toJSON() {} })
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  window.matchMedia = () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  })
  // jsdom's <dialog> support varies; make open/close observable either way.
  window.HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  window.HTMLDialogElement.prototype.show = function () {
    this.setAttribute('open', '')
  }
  window.HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
    // The spec *queues* this event rather than firing it synchronously, and
    // the difference is load-bearing here: the map sheet promotes a hover peek
    // to a pinned modal by closing and re-showing, so a synchronous `close`
    // runs the handler before the promotion and hides a real ordering bug. See
    // map-sheet.test.js.
    queueMicrotask(() => this.dispatchEvent(new window.Event('close')))
  }
  // The island measures its container; jsdom reports zero for everything.
  Object.defineProperty(window.HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get() {
      return 1200
    },
  })
  Object.defineProperty(window.HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get() {
      return 600
    },
  })

  // `Element` is here because the island narrows event targets with
  // `instanceof` — a real document has every one of these and a harness that
  // omits one turns a correct guard into a ReferenceError jsdom swallows.
  // `location`, `history` and `History`: the open story and the range live
  // in the address (`syncAddress`).
  const globals = ['window', 'self', 'document', 'Element', 'HTMLElement', 'Event', 'CustomEvent', 'Node', 'location', 'history', 'History']
  const saved = {}
  for (const k of globals) {
    saved[k] = globalThis[k]
    globalThis[k] = k === 'window' ? window : window[k]
  }
  // Frames are pumped by hand. Backing rAF with setTimeout would let the
  // island's self-rescheduling render loop run forever and hang the runner.
  const pending = []
  globalThis.requestAnimationFrame = (cb) => pending.push(cb)
  globalThis.cancelAnimationFrame = () => {
    pending.length = 0
  }
  const pump = (n = 3) => {
    for (let i = 0; i < n; i++) {
      const batch = pending.splice(0)
      for (const cb of batch) cb(i)
    }
  }
  globalThis.matchMedia = window.matchMedia
  globalThis.getComputedStyle = window.getComputedStyle.bind(window)
  globalThis.localStorage = window.localStorage
  globalThis.ResizeObserver = window.ResizeObserver
  // jsdom ships no Path2D; the renderer only builds and hands them to the
  // (stubbed) context, so a shape that swallows path commands is enough.
  globalThis.Path2D = /** @type {any} */ (class {
    moveTo() {}
    lineTo() {}
    closePath() {}
    arc() {}
    quadraticCurveTo() {}
  })
  globalThis.devicePixelRatio = 2
  globalThis.fetch = /** @type {typeof fetch} */ (/** @type {unknown} */ (async () => ({ ok: false, json: async () => ({}) })))

  return {
    window,
    pump,
    host: window.document.getElementById('host'),
    restore() {
      for (const k of globals) globalThis[k] = saved[k]
      dom.window.close()
    },
  }
}

/** Let pending promises (the data loads) settle. */
const settle = () => new Promise((r) => setTimeout(r, 5))

test('the island mounts, renders, and tears down cleanly', async () => {
  const env = setupDom()
  try {
    const { mount } = await import(bundlePath)
    const teardown = mount(env.host)

    assert.equal(env.host.classList.contains('map-root'), true, 'container should be marked')
    assert.ok(env.host.querySelector('.map-canvas-host'), 'map container present')
    assert.ok(env.host.querySelector('.map-hud'), 'HUD present')
    assert.ok(env.host.querySelector('.map-status'), 'status readout present')
    assert.ok(env.host.querySelector('.map-feed'), 'event rail present')

    // Five time-range presets, and the map opens on neither end of them. Not the
    // widest, because that is the one view where nothing stands out — mostly
    // cold stories burying the dozen that broke today. And not 24h either,
    // which measured at 29 stories against a real payload and about seven
    // twelve hours after a build: a near-empty world under a rail reading
    // "29 STORIES", and far too few points to raise a density field from.
    // 3d is 135.
    //
    // `14d` is gone and `30d`/`90d` contain it. The ladder is shared with the
    // money block's sparklines since 2026-08-03 — one range for everything in
    // the rail below it — and those are daily closes going back a quarter, so
    // the two steps past the fortnight are the money's and the story layer
    // reaches them through its own archive.
    const rangeBtns = [...env.host.querySelectorAll('.map-range')]
    assert.deepEqual(
      rangeBtns.map((b) => b.textContent),
      ['24h', '3d', '7d', '30d', '90d'],
    )
    const pressed = rangeBtns.filter((b) => b.getAttribute('aria-pressed') === 'true')
    assert.equal(pressed.length, 1, 'exactly one range is selected')
    assert.equal(pressed[0].textContent, '3d', '3d is the default')

    // Four category filters, all lit by default.
    const cats = env.host.querySelectorAll('.map-filter[data-kind="category"]')
    assert.equal(cats.length, 4)
    for (const f of cats) assert.equal(f.getAttribute('aria-pressed'), 'true')

    // Layer toggles exist alongside the category filters. Conflict is the one
    // that was built and served but never wired to the map, so its presence
    // here is the regression guard. The order is the order they are drawn in,
    // and is asserted rather than sorted so that adding a layer is a deliberate
    // edit to this line — `thermal` sits next to `disasters` because it shares
    // that layer's hue one step lighter, and the pair is only legible adjacent.
    //
    // `prayers` left this group on 2026-08-03 and did not leave the map: it is
    // a geometry rather than a feed, so it has no switch at all and its note
    // moved to the key panel.
    //
    // `markets` and `straits` are still here and are **hidden on the desktop**
    // by the stylesheet, because there they are rows of the money block and
    // carry their switch on it — the same control twice in one column is what
    // that move existed to stop. They stay in the markup because the phone has
    // no money block to put them in, and this panel has to pass the test it
    // has always had: nothing hidden that the reader cannot get to. Asserted
    // on the markup rather than on what is visible, since jsdom resolves no
    // media query and both layouts ship the same DOM.
    //
    // `genocide` joined the group on 2026-08-03 and is last, which is where it
    // was as a caption — beside `conflict`'s far end, which is the whole point
    // of its colour. It was a `<span>` for eight days on the argument that a
    // determination must not wear the affordance of a control; it wore it
    // anyway, being a chip-shaped thing in the chip column, so readers pressed
    // it and nothing happened. The half of that argument that still holds is
    // about the *scrubber*, and the test for it is `no time filter reaches a
    // determination` below — this line is not that test and must not be read
    // as relaxing it.
    /**
     * The layer group, and the one control that reveals it.
     *
     * It configures the map rather than reading it, so it does not stand open in
     * a column whose job is what the world is doing — seven blank toggles were
     * 223px of the rail. It spent four days behind a `showModal()` and is a
     * **disclosure in place** since 2026-08-07: a backdrop over the whole page
     * for seven switches is ceremony this codebase rejects for a ticker glance,
     * and a layer switch is watched *on the map*, which a modal is precisely the
     * arrangement that prevents.
     *
     * So the chips are in the tree from mount and the press changes `is-open`
     * rather than a parent — which is why this queries **`env.host`** and not
     * `document`. It read `env.window.document` while the group was moved into a
     * dialog on `<body>`; against a host that is not attached to that document,
     * the same line finds nothing and reports it as seven missing switches.
     *
     * The press stays, because the button is still the only route to the group
     * on both surfaces, so a button that stops working is the whole feature
     * gone — and `aria-expanded` is what says it worked.
     */
    const layersOpen = env.host.querySelector('.map-layers-open')
    assert.ok(layersOpen, 'the layers group has a control that opens it')
    assert.equal(layersOpen.getAttribute('aria-expanded'), 'false', 'shut at rest')
    layersOpen.dispatchEvent(new env.window.MouseEvent('click', { bubbles: true }))
    assert.equal(layersOpen.getAttribute('aria-expanded'), 'true', 'and the press opens it')
    const layers = [...env.host.querySelectorAll('.map-filter[data-kind="layer"]')]
    assert.deepEqual(
      layers.map((b) => b.textContent),
      ['disasters', 'thermal', 'conflict', 'markets', 'straits', 'famine', 'outbreak', 'genocide'],
    )
    for (const f of layers) assert.equal(f.getAttribute('aria-pressed'), 'true')

    // The two switches the money block took, and the rule that governs them:
    // a mark means there is something to switch. They are siblings of their
    // summaries, never inside them — a `<button>` in a `<button>` is invalid
    // and browsers drop the inner one.
    // The two switches the money block took — `markets` and `straits` — are
    // deliberately *not* asserted here: this harness mounts without the market
    // payload, so `.map-markets` never enters `env.host` and the assertion
    // would pass by finding nothing whichever way the code went. They are
    // checked by driving the built page instead. A test that cannot see its
    // subject is worse than no test, because it reports green.

    /**
     * The map's controls moved onto the map, and the phone did not (2026-08-07).
     *
     * `layers`, the ground picker and the key left the instrument rail for a
     * cluster in the canvas's top-left corner, because every one of them
     * configures or explains the *map* while the rail's job is what the world is
     * doing — the fault a reader named about the time range, committed three
     * more times. `placeMapControls` re-parents them, and **below 900px it
     * re-parents them straight back**, because a 390px screen has no canvas to
     * spare and the phone reaches all three through `.map-hud-more`.
     *
     * This harness stubs `matchMedia` to `matches: false`, so it *is* the phone,
     * and the assertion is the one it can honestly make: the narrow route is
     * unchanged and nothing has been hidden that a phone reader cannot get to —
     * the test `.map-hud-more` has had to pass since it existed. The desktop
     * placement is measured by driving the built page, for the reason stated
     * where the money block's switches are deliberately not asserted here: a
     * test that cannot see its subject reports green.
     */
    const ctl = env.host.querySelector('.map-mapctl')
    assert.ok(ctl, 'the canvas keeps a home for the map’s own controls')
    assert.equal(ctl.children.length, 0, 'and on a phone it holds none of them')
    const morePanel = env.host.querySelector('.map-hud-more')
    for (const sel of ['.map-layers-open', '.map-ground-select', '.map-hud-legend']) {
      assert.ok(morePanel.querySelector(sel), `${sel} stays reachable from the phone panel`)
    }

    // The prayer lines lost their chip and kept their claim. The method is not
    // optional detail — the lines are drawn to one school's angles and no
    // single method is right everywhere — so it moved to the key panel, which
    // is where this rail puts an explanation rather than a control.
    const prayerNote = [...env.host.querySelectorAll('.map-key-item.is-layer-note')]
      .find((n) => /prayer/i.test(n.textContent))
    assert.ok(prayerNote, 'the prayer note survives the chip')
    assert.match(prayerNote.title, /Umm al-Qura/, 'and still names its method')

    await settle()
    assert.equal(typeof teardown, 'function', 'mount must return a teardown')
    teardown()
    assert.equal(env.host.children.length, 0, 'teardown must remove created DOM')
    assert.equal(env.host.classList.contains('map-root'), false)
    assert.equal(
      env.window.document.querySelectorAll('dialog.map-sheet').length,
      0,
      'teardown must remove the sheet from <body>',
    )
    // The market strip's panel is the *other* dialog on `<body>`, and it was
    // leaking for as long as the strip existed: `marketStrip.destroy()` was
    // never called, so every teardown left the panel in the document along with
    // three listeners — `keydown`, a capture-phase `pointerdown` and `resize`.
    // Nothing caught it because this block only ever asked about `.map-sheet`,
    // which is exactly the shape of bug an assertion naming one instance of a
    // class of thing produces.
    assert.equal(
      env.window.document.querySelectorAll('dialog.map-markets-panel').length,
      0,
      'teardown must remove the market panel from <body>',
    )
  } finally {
    env.restore()
  }
})

/**
 * Every mark the alphabet registers is drawn by a layer.
 *
 * This is the guard whose absence let the mark alphabet ship half-built.
 * `glyphs.ts` authored `hazard`, `strait-rest/pinch/surge` and `conflict-mark`,
 * `addImage` registered all four, and the HUD chips rendered them as SVG — while
 * `gdacs-marks`, `chokepoint-marks` and `conflict-marks` stayed `circle` layers
 * that never referenced them. So each of those chips promised a silhouette its
 * own layer did not draw: the legend-drifting-from-the-mark failure the module
 * exists to prevent, running backwards. Nothing failed, because the images were
 * valid and the chips were right, and nothing asked whether anything used them.
 *
 * Asserted against what the island actually handed the engine, rather than by
 * reading the source, because the question is not whether a name appears in the
 * file — it did — but whether a layer draws it.
 */
test('every registered glyph is drawn by a layer, not only by its chip', async () => {
  const env = setupDom()
  globalThis.__zuhdMaps = []
  try {
    const { mount } = await import(bundlePath)
    const teardown = mount(env.host)
    env.pump()
    await settle()

    const map = globalThis.__zuhdMaps.at(-1)
    assert.ok(map, 'the island should have constructed a map')

    // Which glyphs reach `icon-image`, walking the expression rather than
    // assuming a bare string: three of these layers pick their mark with a
    // `['case', …]`.
    const used = new Set()
    const walk = (v) => {
      if (typeof v === 'string') used.add(v)
      else if (Array.isArray(v)) for (const x of v) walk(x)
    }
    for (const layer of map.layers) walk(layer.layout?.['icon-image'])

    // `dot` and `prayer-line` are chip-only by design — a circle layer whose
    // hover reads feature-state, and a line layer MapLibre dashes natively.
    for (const id of Object.keys(map.images)) {
      if (id === 'nodata-hatch') continue
      assert.ok(used.has(id), `glyph '${id}' is registered as an image but no layer draws it`)
    }
    assert.ok(used.has('thermal'), 'the thermal mark should be drawn')
    assert.ok(used.has('hazard'), 'the disaster mark should be the hazard triangle')
    assert.ok(used.has('conflict-mark'), 'the conflict mark should be the square')
    assert.ok(used.has('strait-pinch'), 'a pinched strait should narrow its channel')

    teardown()
  } finally {
    delete globalThis.__zuhdMaps
    env.restore()
  }
})

/**
 * Every layer the island asks for is one MapLibre will accept.
 *
 * A rejected layer is not a missing layer. `addLayer` throws, `addDataLayers`
 * stops there, and every layer after it is never added: a `['zoom']` nested
 * inside a `case` once took the stories, the disasters and the genocide marks
 * off the map in one go, and nothing short of a browser could see it. So the
 * style the island builds, and every source and layer it adds after `load`,
 * goes through MapLibre's own validator, the one `setStyle` runs.
 */
test('every source and layer the island adds passes the style spec', async () => {
  const env = setupDom()
  globalThis.__zuhdMaps = []
  try {
    const { mount } = await import(bundlePath)
    const teardown = mount(env.host)
    env.pump()
    await settle()

    const map = globalThis.__zuhdMaps.at(-1)
    const base = map.opts.style
    // The stub stamps `__before` on each layer it records; it is the test's
    // note, not part of the spec.
    const strip = (l) => Object.fromEntries(Object.entries(l).filter(([k]) => !k.startsWith('__')))
    const style = {
      ...base,
      sources: {
        ...base.sources,
        ...Object.fromEntries(Object.entries(map.sources).map(([id, s]) => [id, s.cfg])),
      },
      layers: [...base.layers, ...map.layers.filter((l) => l.type !== 'custom').map(strip)],
    }
    // A custom layer is a shader, which the spec has no words for. Two, by name:
    // a third would be a layer nobody validates.
    assert.deepEqual(map.layers.filter((l) => l.type === 'custom').map((l) => l.id).sort(), ['relief', 'sea-light'])
    assert.ok(map.layers.length > 20, 'the data layers should have been added')

    const errors = validateStyleMin(style).map((e) => e.message)
    assert.deepEqual(errors, [], 'MapLibre would reject these')

    teardown()
  } finally {
    delete globalThis.__zuhdMaps
    env.restore()
  }
})

/**
 * Symbols collide where circles never did, and both flags are load-bearing.
 *
 * `icon-allow-overlap` because `queryRenderedFeatures` only returns *placed*
 * symbols — a collided conflict mark is not merely invisible, it is unhoverable,
 * and its card can never open. `icon-ignore-placement` because a circle layer
 * was never in the collision index at all: without it several thousand conflict
 * marks would begin deleting the country and city names beneath them.
 *
 * Both are silent failures on a live map and neither shows up in a screenshot of
 * a quiet day, which is why they are pinned here.
 */
test('every symbol mark layer opts out of collision, both ways', async () => {
  const env = setupDom()
  globalThis.__zuhdMaps = []
  try {
    const { mount } = await import(bundlePath)
    const teardown = mount(env.host)
    env.pump()
    await settle()

    const map = globalThis.__zuhdMaps.at(-1)
    const MARKS = [
      'gdacs-marks',
      'thermal-marks',
      'volcano-marks',
      'outbreak-marks',
      'chokepoint-marks',
      'conflict-marks',
      'market-marks',
      'famine-marks',
    ]
    for (const id of MARKS) {
      const layer = map.getLayer(id)
      assert.ok(layer, `${id} should be added`)
      assert.equal(layer.type, 'symbol', `${id} should draw a glyph, not a circle`)
      assert.equal(layer.layout['icon-allow-overlap'], true, `${id} may be suppressed on collision`)
      assert.equal(
        layer.layout['icon-ignore-placement'],
        true,
        `${id} would push the basemap's own labels out of the way`,
      )
    }

    // The dated overlays move with the scrub head. A satellite pass happened at
    // a moment, so thermal is one of them — leaving it pinned to the present
    // while the stories rewind is the quiet lie the time filters exist to stop.
    for (const id of ['gdacs-marks', 'volcano-marks', 'conflict-marks', 'thermal-marks']) {
      assert.ok(map.filters[id], `${id} should carry a time filter`)
    }
    // Chokepoints and markets are statements about now; genocide and famine are
    // conditions rather than events. None of them may be filtered by time — an
    // IPC classification was as true on Tuesday as it is at the live edge, so
    // scrubbing back must not take a district out of Emergency.
    for (const id of ['chokepoint-marks', 'market-marks', 'genocide-marks', 'famine-marks', 'outbreak-marks']) {
      assert.equal(map.filters[id], undefined, `${id} must not be filtered by time`)
    }

    teardown()
  } finally {
    delete globalThis.__zuhdMaps
    env.restore()
  }
})

/**
 * No layer aggregates stories across places.
 *
 * The guard against reintroduction. Supercluster's `clusterRadius: 30` is screen
 * pixels, which at the zoom this map opens at is about nine degrees of longitude
 * — measured, that put **92% of the corpus inside a merged disc**, and the
 * largest of them read `116` while standing at a coordinate no story held,
 * merging Washington with New York, Atlanta and 23 more datelines. Another merged
 * Gaza with Cairo, Beirut and Damascus.
 *
 * It could not be escaped either: coordinates here are city-level and 445 of 705
 * stories share one exactly, so `expandCluster` offered a descent that no amount
 * of zooming could deliver.
 *
 * Cheap to re-enable by accident — one key on one source — so it is asserted from
 * three directions rather than one.
 */
test('no layer aggregates stories across places', async () => {
  const env = setupDom()
  globalThis.__zuhdMaps = []
  try {
    const { mount } = await import(bundlePath)
    const teardown = mount(env.host)
    env.pump()
    await settle()

    const map = globalThis.__zuhdMaps.at(-1)
    const stories = map.sources.stories
    assert.ok(stories, 'the stories source should exist')
    assert.ok(!stories.cfg.cluster, 'stories must not be clustered')
    assert.equal(stories.cfg.clusterProperties, undefined, 'no cluster aggregation')
    assert.equal(stories.cfg.clusterRadius, undefined)
    for (const l of map.layers) {
      assert.ok(!/cluster/.test(l.id), `${l.id} should not be a cluster layer`)
      assert.ok(
        !JSON.stringify(l.filter ?? null).includes('point_count'),
        `${l.id} should not filter on point_count`,
      )
    }

    teardown()
  } finally {
    delete globalThis.__zuhdMaps
    env.restore()
  }
})

/**
 * The wash is a ground and the numeral is a mark.
 *
 * Two layers replaced the discs and each has one property doing the load-bearing
 * work, neither of which shows up in a screenshot of a quiet day.
 *
 * The field's is its **anchor**. Inserted under `borders`, a coastline draws
 * straight through a patch, which is what makes the wash the only thing on this
 * map with no edge — and an edge is how a reader separates it from a country
 * shaded by the ground metric, which is the same neutral blue-grey family. Move
 * it above the borders and that distinction of *kind* silently becomes a
 * distinction of degree.
 *
 * The numeral's is that it **may be dropped**. That is the exact inverse of the
 * cluster count's policy, which had to be `allow-overlap` because a disc with no
 * numeral was an empty container saying nothing — and being kept out of the
 * collision index entirely is how a market tick's "1.6%" once landed flush
 * against a "3" and rendered "31.6%". A stack of dots with no numeral is still a
 * complete mark, so this one queues like any other label.
 *
 * Also pinned: the threshold lives in `text-field`, never in a layer `filter`. A
 * filter would delete the feature, and the feature is what raises the wash.
 */
test('the density wash is a ground, and the place numeral is a droppable mark', async () => {
  const env = setupDom()
  globalThis.__zuhdMaps = []
  try {
    const { mount } = await import(bundlePath)
    const teardown = mount(env.host)
    env.pump()
    await settle()

    const map = globalThis.__zuhdMaps.at(-1)

    // The source the field reads is ours, and is not the basemap's. `places` is
    // already taken by the world's own cities; overwriting it would replace them
    // with our datelines.
    assert.ok(map.sources['story-places'], 'the places source should exist')
    assert.notEqual(
      map.sources['story-places'],
      map.sources.places,
      'the field must not be reading the basemap place labels',
    )

    const field = map.getLayer('story-density')
    assert.ok(field, 'story-density should be added')
    assert.equal(field.type, 'heatmap')
    assert.equal(field.source, 'story-places')
    assert.equal(field.__before, 'borders', 'the wash goes under the frontiers and the labels')
    assert.equal(field.filter, undefined, 'the wash is filtered by its data, never by a layer')

    // The land's tone is the metric's value: a lighting layer over it moved a
    // country past the terminator down the ramp (India, the top of population,
    // drew darker than Algeria).
    assert.equal(map.getLayer('sea-light')?.__before, 'land', 'the light falls on the sea, never the land')

    // The wash is the one layer whose kernels are sized in *screen* pixels, so
    // on the sphere they compress toward the limb. Every figure it is calibrated
    // against — GAUSS_COEF, `placeDensity(1) = 0.085`, the 1.20 top stop — was
    // measured on the globe, so it has to have faded out by the time the
    // projection reaches the plane. Otherwise the tail of the scale is being
    // read on a projection nothing tuned it for, and a wash is exactly the kind
    // of layer that goes subtly wrong without going visibly wrong.
    // Read off the style the island actually handed the engine, rather than
    // imported — this way the assertion is against what ships, and it fails if
    // the projection stops and the layer ever stop being derived from the same
    // constant.
    const projection = map.opts.style.projection.type
    const plane = projection[projection.length - 2]
    const opacity = field.paint['heatmap-opacity']
    const fadeOut = opacity[opacity.length - 2]
    assert.equal(projection[projection.length - 1], 'mercator', 'the plane is the far stop')
    assert.equal(opacity[opacity.length - 1], 0, 'the wash must end fully transparent')
    // Past its range the worker builds no buckets for it on a scrub frame.
    assert.equal(field.maxzoom, fadeOut, 'the layer stops where its opacity reaches 0')
    assert.ok(
      fadeOut <= plane,
      `the wash fades out at ${fadeOut}, after the plane arrives at ${plane}`,
    )

    // The old glow and the discs are gone, not merely unused.
    for (const id of ['story-glow', 'story-clusters', 'story-cluster-count']) {
      assert.equal(map.getLayer(id), undefined, `${id} should be gone`)
    }

    // The genocide name is always drawn and occupies space, so a country name
    // yields to it instead of printing through it ("EG'GAZA", 2026-09-25).
    const gname = map.getLayer('genocide-labels')
    assert.ok(gname, 'genocide-labels should be added')
    assert.equal(gname.layout['text-allow-overlap'], true, 'the genocide name is never dropped')
    assert.equal(gname.layout['text-ignore-placement'], false, 'and other labels must avoid it')

    const numeral = map.getLayer('story-place-count')
    assert.ok(numeral, 'story-place-count should be added')
    assert.equal(numeral.type, 'symbol')
    assert.equal(numeral.source, 'story-places')
    assert.equal(numeral.layout['text-allow-overlap'], false, 'the numeral may be dropped')
    assert.equal(numeral.layout['text-ignore-placement'], false, 'and it occupies space')
    // `text-optional` is a no-op on a text-only layer — it means "draw the icon
    // even if the text does not fit", and there is no icon here. Shipping it
    // would be config promising something it does not do, which is the same
    // defect class as a glyph registered and drawn by nothing.
    assert.equal(numeral.layout['text-optional'], undefined, 'no no-op collision config')
    assert.equal(numeral.filter, undefined, 'the count threshold belongs in text-field')
    assert.ok(
      JSON.stringify(numeral.layout['text-field']).includes('zoom'),
      'the threshold steps with zoom inside text-field',
    )

    teardown()
  } finally {
    delete globalThis.__zuhdMaps
    env.restore()
  }
})

/**
 * Every hit-testable layer has exactly one stated precedence.
 *
 * This pins the fix for a bug that had been live and unreported. Handlers were
 * registered per layer, and MapLibre gives each registration its own
 * `queryRenderedFeatures` over its own layers — so two could both find a feature
 * under one pointer and both fire. Clicking the story aggregate over London flew
 * the camera *and* pinned the London Stock Exchange, because `market-marks` draws
 * above the stories and exchanges sit in exactly the cities that generate the
 * most stories.
 *
 * There is one handler now, resolving through `HIT_ORDER`. A layer in one list
 * and not the other is a bug in either direction: hittable with no stated
 * precedence, or ranked but never queried.
 */
/**
 * The famine layer's own invariants.
 *
 * Three of these pin decisions that a later edit would find perfectly reasonable
 * to undo, and each was a live finding rather than a precaution. The layer is
 * absent from the time filters because a classification is a condition; it draws
 * above the stories because IPC areas sit in exactly the places that generate the
 * most coverage; and its phase-to-glyph mapping is a `match` in the layer rather
 * than a property on the feature, because a `['get', …]` image is invisible to
 * the walk that guards the whole alphabet.
 */
test('the famine layer draws a phase, above the stories, outside the scrubber', async () => {
  const env = setupDom()
  globalThis.__zuhdMaps = []
  try {
    const { mount } = await import(bundlePath)
    const teardown = mount(env.host)
    env.pump()
    await settle()

    const map = globalThis.__zuhdMaps.at(-1)
    const layer = map.getLayer('famine-marks')
    assert.ok(layer, 'famine-marks should be added')

    // The three silhouettes the publication bar can produce, and no others: the
    // bar admits Phase 3 only for an area with a Catastrophe caseload, so a
    // reader can meet any of 3, 4 or 5 and must not meet 1 or 2.
    const image = JSON.stringify(layer.layout['icon-image'])
    for (const id of ['famine-3', 'famine-4', 'famine-5']) {
      assert.ok(image.includes(id), `famine-marks should draw ${id}`)
    }
    for (const id of ['famine-1', 'famine-2']) {
      assert.ok(!image.includes(id), `${id} is below the publication bar and must not be drawn`)
    }

    // Draw order. Above the stories for the reason `market-marks` is: a story
    // pile survives a glyph crossing it and a single famine mark, covered, is
    // simply absent. Below genocide, the one mark nothing may cover.
    const ids = map.layers.map((l) => l.id)
    assert.ok(
      ids.indexOf('famine-marks') > ids.indexOf('story-points'),
      'famine marks must draw above the story beacons',
    )
    assert.ok(
      ids.indexOf('famine-marks') < ids.indexOf('genocide-marks'),
      'nothing may draw over the genocide mark',
    )

    teardown()
  } finally {
    delete globalThis.__zuhdMaps
    env.restore()
  }
})

test('the hit test and its precedence describe the same set of layers', async () => {
  const { MARKER_LAYERS, HIT_ORDER } = await import(bundlePath)
  assert.equal(
    new Set(HIT_ORDER).size,
    HIT_ORDER.length,
    'a layer may not appear twice in the precedence',
  )
  assert.deepEqual(
    [...HIT_ORDER].sort(),
    [...MARKER_LAYERS].sort(),
    'every hittable layer is ranked, and every ranked layer is hittable',
  )
})

test('toggling a category filter never blanks the map', async () => {
  const env = setupDom()
  try {
    const { mount } = await import(bundlePath)
    const teardown = mount(env.host)
    const cats = [...env.host.querySelectorAll('.map-filter[data-kind="category"]')]

    // Turning every category off in turn must leave the last one lit.
    for (const f of cats) f.dispatchEvent(new env.window.Event('click', { bubbles: true }))
    const lit = cats.filter((f) => f.getAttribute('aria-pressed') === 'true')
    assert.equal(lit.length, 1, 'the final category must stay on')

    teardown()
  } finally {
    env.restore()
  }
})

test('a failed data fetch degrades to an empty map rather than throwing', async () => {
  const env = setupDom()
  globalThis.fetch = async () => {
    throw new Error('offline')
  }
  try {
    const { mount } = await import(bundlePath)
    const teardown = mount(env.host)
    env.pump()
    await settle()
    env.pump()
    // Still standing: the rail and map container survive a failed fetch.
    assert.ok(env.host.querySelector('.map-canvas-host'))
    assert.ok(env.host.querySelector('.map-feed'))
    teardown()
  } finally {
    env.restore()
  }
})

/**
 * Country hover is feature state, not a filter.
 *
 * It was a filter, rewritten inside the `mousemove` handler, for as long as the
 * layer had existed. A filter change ends in `Style._updateLayer`, which marks
 * the layer's whole source `'reload'` — so moving the pointer across Africa
 * re-bucketed `countries`, which is 1.6 MB and 99k points, once per country.
 *
 * The rule was already written down one layer up, for the story beacons: hover
 * is `promoteId` + `setFeatureState`, "not a `setPaintProperty` rewrite per
 * pointer move". It had simply never been applied here, and nothing could
 * notice — a filter rewrite is correct, just expensive, so the map looked right
 * the whole time.
 *
 * Asserting the *absence* of a filter rather than the presence of an expression,
 * because the failure being guarded against is the cheap fix coming back: a
 * `global-state` expression looks modern and would be just as bad, since
 * `global-state` inside a paint property that also reads `['get', …]` is
 * data-driven, and `setPaintProperty` returns `isDataDriven` as its
 * `requiresRelayout` flag.
 */
test('the border under the pointer paints from feature state, and the land does not light', async () => {
  const env = setupDom()
  globalThis.__zuhdMaps = []
  try {
    const { mount } = await import(bundlePath)
    const teardown = mount(env.host)
    env.pump()
    await settle()

    const map = globalThis.__zuhdMaps.at(-1)
    const outline = map.getLayer('country-outline')
    assert.ok(outline, 'country-outline should be added')
    assert.equal(map.getLayer('country-hover'), undefined, 'the whole country no longer lights up')
    // The one filter it carries is set once: rewriting one per pointer move
    // reloaded the whole source.
    assert.equal(map.filters['country-outline'], undefined, 'nothing may setFilter it afterwards')

    const opacity = JSON.stringify(outline.paint['line-opacity'])
    assert.match(opacity, /"feature-state","hover"/, 'the light has to come from feature state')
    assert.doesNotMatch(
      opacity,
      /global-state/,
      'global-state here is data-driven and would reload the source exactly like the filter did',
    )

    teardown()
  } finally {
    delete globalThis.__zuhdMaps
    env.restore()
  }
})

test('an idle tick with nothing to change writes nothing to the map', async () => {
  // The map is a static picture until someone touches it, and MapLibre only
  // draws a frame when something has told it to. Both `idle` handlers cleared
  // their source's feature state unconditionally, and in MapLibre
  // `removeFeatureState` ends in `_update()` whether or not it removed
  // anything -- so each idle tick dirtied a source, scheduled a render, and
  // fired `idle` again. Measured on hardware that was 56.8 renders/second and
  // ~57% of a core, indefinitely, on a map showing no animation at all.
  //
  // The assertion is deliberately about *writes attempted*, not about the
  // resulting state: a redundant clear leaves the state identical, which is
  // exactly why nothing caught this.
  globalThis.__zuhdMaps = []
  const env = setupDom()
  try {
    const { mount } = await import(bundlePath)
    const teardown = mount(env.host)
    env.pump()
    await settle()
    env.pump()

    const map = globalThis.__zuhdMaps.at(-1)
    const idle = map.handlers.idle || []
    assert.ok(idle.length >= 2, 'the island should sync hover state on idle')

    // Let the first tick do whatever setting-up it needs, then hold still.
    for (const f of idle) f({ type: 'idle' })
    map.stateWrites = 0
    for (let i = 0; i < 25; i++) for (const f of idle) f({ type: 'idle' })

    assert.equal(
      map.stateWrites,
      0,
      `25 idle ticks with an unmoved pointer wrote ${map.stateWrites} times; ` +
        'each write re-dirties the source and schedules the next frame',
    )

    teardown()
  } finally {
    env.restore()
    delete globalThis.__zuhdMaps
  }
})

test('a market’s and a strait’s name are layers of their own, and only a range press rebuilds them', async () => {
  // Three things about the names beside the ticks, each of which fails with
  // nothing thrown.
  //
  // **Text only, in a layer apart from the mark.** The tick must never lose a
  // collision and a name must be allowed to, and a layer has one policy. If the
  // text went back onto `market-marks` the numeral would drop the tick with it,
  // or the tick would drag a label through the stories.
  //
  // **Last for the pointer.** A name is 90px of type over a city, which on this
  // map is a dozen stories. Ranked with its mark it would take their hover.
  //
  // **Rebuilt by a range press and nothing else.** The figure is a move over
  // the timeline's range, so a press has to write. A scrub frame, a tick or an
  // idle that also wrote would be forty-one features re-laid out for nothing.
  globalThis.__zuhdMaps = []
  const env = setupDom()
  // The ranges must have different readings to warrant writing the sources.
  const strait = straitFixture()
  strait.series.total = strait.series.total.map((_, i) => 10 + i)
  const exchange = {
    id: 'test', name: 'Exchange', indexName: 'Index', city: 'London', iso2: 'GB',
    lat: 51, lng: 0, tz: 'Europe/London', sessionStart: '08:00', sessionEnd: '16:30',
    currency: 'GBP', level: 30, changePct: 4, days: [1, 2, 3, 4, 5], asOf: strait.asOf,
    series: { periods: strait.series.periods, values: strait.series.total },
  }
  globalThis.fetch = /** @type {typeof fetch} */ (/** @type {unknown} */ (async (url) => {
    const data = String(url).endsWith('/chokepoints.json') ? { chokepoints: [strait] }
      : String(url).endsWith('/markets.json') ? { exchanges: [exchange] } : null
    return { ok: Boolean(data), json: async () => data }
  }))
  try {
    const { mount, MARKER_LAYERS, HIT_ORDER } = await import(bundlePath)
    const teardown = mount(env.host)
    env.pump()
    await settle()
    env.pump()

    const map = globalThis.__zuhdMaps.at(-1)
    const byId = Object.fromEntries(map.layers.map((l) => [l.id, l]))
    for (const [label, mark, source] of [
      ['market-labels', 'market-marks', 'markets'],
      ['chokepoint-labels', 'chokepoint-marks', 'chokepoints'],
    ]) {
      const layer = byId[label]
      assert.ok(layer, `${label} is in the style`)
      assert.equal(layer.source, source, `${label} reads its mark’s own source`)
      assert.equal(layer.layout['icon-image'], undefined, `${label} is text only`)
      // `['zoom']` is legal only as the direct input of a top-level `step` or
      // `interpolate`; nested, MapLibre drops the layer and every one after it.
      assert.equal(layer.layout['text-field'][0], 'step')
      assert.deepEqual(layer.layout['text-field'][1], ['zoom'])
      assert.equal(layer.layout['text-allow-overlap'], false, 'a name may lose a collision')
      assert.equal(byId[mark].layout['text-field'], undefined, `${mark} carries no text of its own`)
      assert.equal(byId[mark].layout['icon-allow-overlap'], true, 'and its mark never does')
      assert.ok(MARKER_LAYERS.includes(label), `${label} opens its mark’s card`)
    }
    // A callout is the same name set further out, so it ranks with them.
    assert.deepEqual(
      HIT_ORDER.slice(-6, -2),
      ['market-labels', 'chokepoint-labels', 'market-callouts', 'strait-callouts'],
      'names rank last for the pointer among the marks',
    )
    // Below them only Makkah, which is always there and takes the pointer
    // only where nothing else stands.
    assert.deepEqual(HIT_ORDER.slice(-2), ['makkah-label', 'makkah-glow'])

    // Names under the stories, ticks over them.
    const order = map.layers.map((l) => l.id)
    assert.ok(order.indexOf('market-labels') < order.indexOf('story-points'))
    assert.ok(order.indexOf('market-marks') > order.indexOf('story-points'))

    const writes = () => [map.sources.markets.writes, map.sources.chokepoints.writes]
    const ranges = [...env.host.querySelectorAll('.map-range')]
    const off = ranges.find((b) => !b.classList.contains('is-on'))
    const [m0, c0] = writes()
    off.click()
    assert.deepEqual(writes(), [m0 + 1, c0 + 1], 'a range press rebuilds each source once')
    assert.deepEqual(map.sources.markets.diffs.at(-1).update.map((f) => f.id), ['test'])
    assert.deepEqual(map.sources.chokepoints.diffs.at(-1).update.map((f) => f.id), [strait.id])
    off.click()
    assert.deepEqual(writes(), [m0 + 1, c0 + 1], 'and a press on the range already showing writes nothing')
    for (let i = 0; i < 25; i++) for (const f of map.handlers.idle || []) f({ type: 'idle' })
    for (const f of map.handlers.move || []) f({ type: 'move' })
    assert.deepEqual(writes(), [m0 + 1, c0 + 1], 'nor does idle, or a move')

    teardown()
  } finally {
    env.restore()
    delete globalThis.__zuhdMaps
  }
})

test('the sky is painted behind MapLibre, and paints nothing into it', async () => {
  // Three separate claims, and the first one is the whole design.
  //
  // **Paint order.** `.map-sky` and MapLibre's canvas container are both
  // `position: absolute` with no `z-index`, so tree order alone decides which
  // paints over which — and the island appends the sky *before* constructing
  // the map so MapLibre lands after it. That is what makes the globe occlude
  // the sky in hardware, at the true edge and at the true moment, including
  // the partial clip while a body is halfway over the limb. Move the append
  // after `new MapLibreMap` and the sky draws over the earth, with nothing
  // thrown and nothing logged. Hence: assert the *position*, not the presence.
  //
  // **Nothing reaches MapLibre.** No source, no layer, no image, no feature
  // state. The sky is a 2D canvas and a `move` listener; if it ever starts
  // writing to the engine it inherits every constraint this file pins about
  // idle quiet, collision flags and hit ordering.
  //
  // **It is not in the hit path.** `MARKER_LAYERS` and `HIT_ORDER` must stay
  // the same set (asserted elsewhere in this file), and the sky has no layer to
  // rank — it is queried by geometry inside the one `click`/`mousemove` pair.
  globalThis.__zuhdMaps = []
  const env = setupDom()
  try {
    const { mount, MARKER_LAYERS, HIT_ORDER } = await import(bundlePath)
    const teardown = mount(env.host)
    env.pump()
    await settle()
    env.pump()

    const host = env.host.querySelector('.map-canvas-host')
    const sky = host.querySelector('canvas.map-sky')
    assert.ok(sky, 'the sky canvas is mounted')
    assert.equal(host.firstElementChild, sky, 'the sky is the first child of the canvas host')
    assert.ok(
      sky.compareDocumentPosition(host.querySelector('.maplibregl-canvas-container') ?? host) &
        4 /* DOCUMENT_POSITION_FOLLOWING */ ||
        !host.querySelector('.maplibregl-canvas-container'),
      'MapLibre’s canvas comes after the sky in tree order',
    )
    // It painted. The harness gives canvases a real box precisely so this can
    // be true — with jsdom's zero box the painter returns before drawing and
    // every assertion here would pass against a canvas that never ran.
    assert.ok(sky.width > 0 && sky.height > 0, 'the sky sized its drawing buffer')
    assert.ok(sky.getContext('2d').calls.includes('fill'), 'the sky drew something')

    const map = globalThis.__zuhdMaps.at(-1)
    assert.ok(!('sky' in map.sources) && !('stars' in map.sources), 'the sky adds no source')
    assert.ok(
      !map.layers.some((l) => /sky|star|moon|sun|halo|airglow/i.test(l.id)),
      'the sky adds no layer',
    )
    assert.ok(
      !Object.keys(map.images).some((id) => /sky|star|moon|sun/i.test(id)),
      'the sky registers no image',
    )
    assert.ok(
      !MARKER_LAYERS.some((l) => /sky|star/i.test(l)) && !HIT_ORDER.some((l) => /sky|star/i.test(l)),
      'the sky is not in the layer hit path',
    )

    // Repainting is free of the engine: a `move` must not write feature state.
    map.stateWrites = 0
    for (const f of map.handlers.move || []) f({ type: 'move' })
    assert.equal(map.stateWrites, 0, 'a move repaints the sky and writes nothing to the map')

    teardown()
    assert.equal(env.host.querySelector('canvas.map-sky'), null, 'teardown removes the sky')
  } finally {
    env.restore()
    delete globalThis.__zuhdMaps
  }
})

test('the camera has one pose, and the wheel zooms to the planet, never to space', async () => {
  // Four claims, and every one of them is a bug this map has actually had.
  //
  // **The zoom anchor.** Over the planet MapLibre keeps the spot under the
  // pointer where it is (since 6.3). Over space there is no spot: `unproject`
  // answers with the nearest point of the visible limb and holding that under
  // the pointer slides the planet toward it, about 200px in three notches on
  // the built page. A disc inscribed in a 16:9 frame leaves 39–60% of this
  // canvas empty *by design*, so that is the ordinary case, not the corner
  // one. `around: 'center'` there makes the disc scale about itself.
  //
  // **The pose.** `dragRotate: false` and `pitchWithRotate: false` turn off the
  // mouse paths only. `touchPitch` defaults on, the keyboard rotated on
  // Shift+Arrow, and `maxPitch` defaults to 60 — and `calibrate` refuses any
  // camera with a bearing or a pitch, so one keypress used to take the stars,
  // the sun, the moon and the airglow off the map until `resetView`. The
  // globe takes no keys at all now.
  //
  // **Antialiasing.** MapLibre defaults it off. The limb is a circle made of
  // tile-mesh triangles, so without MSAA the one edge this whole design is
  // built around is a stepped polygon that jumps by whole pixels while the
  // analytic airglow drawn against it moves continuously. That holds below a
  // device pixel ratio of 2; at 2 the step is half a CSS pixel and MSAA halved
  // the drag's frame rate, so it is off there.
  globalThis.__zuhdMaps = []
  const env = setupDom()
  try {
    const { mount } = await import(bundlePath)
    const teardown = mount(env.host)
    env.pump()
    await settle()
    env.pump()

    const map = globalThis.__zuhdMaps.at(-1)
    assert.equal(map.opts.maxPitch, 0, 'the camera cannot be pitched')
    assert.equal(map.opts.touchPitch, false, 'two fingers cannot pitch it either')
    assert.equal(map.opts.dragRotate, false, 'and it cannot be rotated')
    // The harness runs at a device pixel ratio of 2, where the pixels are fine
    // enough that MSAA buys no visible edge and costs half the frame rate.
    assert.equal(globalThis.devicePixelRatio, 2)
    assert.equal(
      map.opts.canvasContextAttributes?.antialias,
      false,
      'at ratio 2 the canvas is not multisampled',
    )
    assert.ok(map.rotationDisabled, 'touch rotation is off')
    assert.equal(map.opts.keyboard, false, 'the globe takes no keys')
    assert.equal(map.getCanvas().tabIndex, -1, 'and is no Tab stop')

    // The map opens with both anchored on the centre.
    const anchored = Object.fromEntries(map.zoomAnchors)
    assert.equal(anchored.scroll, 'center', 'the wheel opens anchored on the planet')
    assert.equal(anchored.touch, 'center', 'and so does a pinch, which stays so')

    // The stub's disc is centred at (600, 300) with a radius of about 455px.
    // Each wheel sets its anchor before MapLibre reads it.
    const wheelAt = (x, y) => {
      map.opts.container.dispatchEvent(
        new env.window.WheelEvent('wheel', { clientX: x, clientY: y, deltaY: -100, bubbles: true }),
      )
      return map.zoomAnchors.filter(([k]) => k === 'scroll').at(-1)[1]
    }
    assert.equal(wheelAt(700, 250), null, 'over the planet the wheel zooms to the pointer')
    assert.equal(wheelAt(1150, 40), 'center', 'over space it zooms about the centre')
    assert.equal(wheelAt(1040, 300), 'center', 'and so it does at the limb, where unproject turns steeply')

    // And so does a double-click, by being switched off and replaced. The
    // anchor it could not be given is the whole reason: measured on the built
    // page from the home view at 1896x969, one double-click on empty canvas
    // 1.3 disc-radii west of centre moved the centre from Makkah (39.8E) to
    // about 7W — ~47 degrees, near 5,000km — because `unproject` answers a
    // point off the sphere with the nearest point of the limb and the ease then
    // tries to pin that under a cursor no camera can put it under. The map
    // opens on the sphere, so the handler must be off here.
    assert.equal(
      map.doubleClickZoomEnabled,
      false,
      'double-click does not zoom about the pointer while the map is a globe',
    )

    teardown()
  } finally {
    env.restore()
    delete globalThis.__zuhdMaps
  }
})

const straitFixture = () => {
  const day = (i) => new Date(Date.now() - (20 - i) * 86_400_000)
  return {
    id: 'hormuz',
    name: 'Strait of Hormuz',
    blurb: 'A strait.',
    lat: 26.3,
    lng: 56.9,
    topicTags: [],
    primaryField: 'n_tanker',
    last7Avg: { n_total: 3, n_tanker: 1 },
    baseline90Avg: { n_total: 4, n_tanker: 1.5 },
    delta7vs90: { n_total: -0.3, n_tanker: -0.4 },
    series: {
      periods: Array.from({ length: 21 }, (_, i) =>
        day(i).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
      ),
      total: Array.from({ length: 21 }, (_, i) => 4 + (i % 3)),
    },
    asOf: day(20).toISOString().slice(0, 10),
  }
}

test('a strait row’s flight hands the pointer back when it lands', async () => {
  // A rail row flies the camera, and `flying` pauses hover for the flight. The
  // row handlers once set it and never cleared it, so after one press the
  // globe stopped answering the pointer until a story happened to be opened.
  globalThis.__zuhdMaps = []
  const env = setupDom()
  const strait = straitFixture()
  globalThis.fetch = /** @type {typeof fetch} */ (
    /** @type {unknown} */ (
      async (url) =>
        String(url).includes('/api/chokepoints.json')
          ? { ok: true, json: async () => ({ chokepoints: [strait] }) }
          : { ok: false, json: async () => ({}) }
    )
  )
  // The wide layout, where the rail holds the strait rows.
  globalThis.matchMedia = env.window.matchMedia = /** @type {typeof matchMedia} */ (
    /** @type {unknown} */ (
      (q) => ({ matches: q.includes('min-width'), addEventListener() {}, removeEventListener() {} })
    )
  )
  try {
    const { mount } = await import(bundlePath)
    const teardown = mount(env.host)
    env.pump()
    await settle()
    env.pump()

    const map = globalThis.__zuhdMaps.at(-1)
    let queries = 0
    const query = map.queryRenderedFeatures.bind(map)
    map.queryRenderedFeatures = (...args) => {
      queries++
      return query(...args)
    }
    const hover = () => {
      const before = queries
      for (const f of map.handlers.mousemove || []) {
        f({ type: 'mousemove', point: { x: 600, y: 300 }, lngLat: { lng: 12, lat: 22 } })
      }
      return queries > before
    }
    assert.ok(hover(), 'the pointer is answered before any flight')

    // With no `map.json` there is no scrubber to seat the rail; a resize
    // places it the way a layout change does.
    env.window.dispatchEvent(new env.window.Event('resize'))
    const row = [...env.host.querySelectorAll('button')].find((b) => b.textContent?.includes('Hormuz'))
    assert.ok(row, 'the strait has a row in the rail')
    row.click()
    assert.equal(hover(), false, 'mid-flight, hover waits')

    // A second press stops the first flight, which fires its moveend. That one
    // must not land the second.
    row.click()
    assert.equal(hover(), false, 'a second flight still holds hover')

    for (const f of [...(map.handlers.moveend || [])]) f({ type: 'moveend' })
    assert.ok(hover(), 'and once the camera lands the pointer is answered again')

    teardown()
  } finally {
    env.restore()
    delete globalThis.__zuhdMaps
  }
})

test('Escape on a docked card shuts the card and nothing else', async () => {
  // Every Escape listener is on `document`, so `stopPropagation` stopped none of
  // them: with the camera moved, the key shut the card and reset the view too.
  const env = setupDom()
  const strait = straitFixture()
  globalThis.fetch = /** @type {typeof fetch} */ (
    /** @type {unknown} */ (
      async (url) =>
        String(url).includes('/api/chokepoints.json')
          ? { ok: true, json: async () => ({ chokepoints: [strait] }) }
          : { ok: false, json: async () => ({}) }
    )
  )
  globalThis.matchMedia = env.window.matchMedia = /** @type {typeof matchMedia} */ (
    /** @type {unknown} */ (
      (q) => ({ matches: q.includes('min-width'), addEventListener() {}, removeEventListener() {} })
    )
  )
  try {
    const { mount } = await import(bundlePath)
    const teardown = mount(env.host)
    env.pump()
    await settle()
    env.pump()
    env.window.dispatchEvent(new env.window.Event('resize'))
    const row = [...env.host.querySelectorAll('button')].find((b) => b.textContent?.includes('Hormuz'))
    row.click()
    const card = env.window.document.querySelector('dialog.map-sheet')
    assert.ok(card.hasAttribute('open') && card.classList.contains('is-docked'), 'a docked card is up')
    assert.equal(
      env.window.document.getElementById(card.getAttribute('aria-labelledby'))?.textContent,
      strait.name,
      'and it is named by its title',
    )

    // Registered after the island's, so it hears the key only if the island did.
    let heard = 0
    const later = () => heard++
    env.window.document.addEventListener('keydown', later)
    const press = () =>
      env.window.document.body.dispatchEvent(
        new env.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      )
    press()
    assert.equal(card.hasAttribute('open'), false, 'the card shuts')
    assert.equal(heard, 0, 'and the key stops there')
    press()
    assert.equal(heard, 1, 'with no card up it reaches the island again')
    env.window.document.removeEventListener('keydown', later)
    teardown()
  } finally {
    env.restore()
  }
})

/** The host as the homepage prints it: the newest stories already in the rail. */
const printRail = (host) => {
  host.innerHTML = printedFeed(
    [{ slug: 's', title: 'A Story', cat: 'politics', loc: 'Somewhere', t: Date.now() - 3_600_000 }],
    () => '#e77b60',
  )
}

test('the printed rail is the one the map keeps, and it stays last', async () => {
  const env = setupDom()
  try {
    printRail(env.host)
    const rail = env.host.querySelector('.map-feed')
    const { mount } = await import(bundlePath)
    const teardown = mount(env.host)
    env.pump()
    await settle()
    env.pump()
    assert.deepEqual([...env.host.querySelectorAll('.map-feed')], [rail], 'one rail, and the page’s own')
    // The rail follows the map's controls and the instrument rail in the tab order.
    const at = (sel) => [...env.host.children].indexOf(env.host.querySelector(sel))
    assert.ok(at('.map-canvas-host') < at('.map-feed') && at('.map-hud') < at('.map-feed'))
    // Every fetch failed here, and the reader still has the story.
    assert.ok(rail.querySelector('a[href="/a/s"]'), 'a failed load took the printed stories away')
    teardown()
  } finally {
    env.restore()
  }
})

test('a shared link marks its story in the rail, whichever lands first', async () => {
  const env = setupDom()
  const now = Date.now()
  const at = (slug, hours) => ({ slug, title: slug, cat: 'politics', loc: 'Somewhere', t: now - hours * 3_600_000, lat: 1, lng: 1, c: 0, n: 1 })
  globalThis.fetch = /** @type {typeof fetch} */ (/** @type {unknown} */ (async (url) => ({
    ok: String(url).includes('/api/map.json'),
    json: async () => ({ window: { start: now - 14 * 86_400_000, end: now }, points: [at('new', 1), at('shared', 30)] }),
  })))
  try {
    const { mount } = await import(bundlePath)
    const teardown = mount(env.host, { story: 'shared' })
    // The style is up and the stories land with no frame between them.
    await settle()
    assert.equal(env.host.querySelector('.map-feed-item.is-active')?.getAttribute('data-slug'), 'shared')
    teardown()
  } finally {
    env.restore()
  }
})

test('a browser with no WebGL2 is told so, over the stories the page was printed with', async () => {
  const env = setupDom()
  env.window.HTMLCanvasElement.prototype.getContext = () => null
  try {
    printRail(env.host)
    const maps = globalThis.__zuhdMaps?.length ?? 0
    const { mount } = await import(bundlePath)
    const teardown = mount(env.host)
    assert.equal(globalThis.__zuhdMaps?.length ?? 0, maps, 'no map was built')
    assert.match(env.host.querySelector('.map-fallback-note').textContent, /WebGL2/)
    assert.ok(env.host.querySelector('.map-feed.is-open a[href="/a/s"]'), 'the drawer is open on the stories')
    teardown()
    assert.equal(env.host.querySelector('.map-fallback-note'), null)
  } finally {
    env.restore()
  }
})

test('a failed map.json says so, and Refresh recovers everything it was to build', async () => {
  // The rail said "No stories in this slice" over a failed fetch, and a later
  // Refresh filled the list but never built the scrubber or set `coreLoaded`, so
  // a shared link stayed shut.
  const env = setupDom()
  let online = false
  const now = Date.now()
  const requests = []
  globalThis.fetch = /** @type {typeof fetch} */ (
    /** @type {unknown} */ (
      async (url, init) => {
        if (!String(url).includes('/api/map.json')) return { ok: false, json: async () => ({}) }
        requests.push(init?.cache)
        if (!online) return { ok: false, json: async () => ({}) }
        return {
          ok: true,
          json: async () => ({
            window: { start: now - 86_400_000, end: now },
            points: [{ slug: 's', title: 'A Story', cat: 'politics', loc: 'Somewhere', t: now - 3_600_000, lat: 1, lng: 1, c: 0, n: 1 }],
          }),
        }
      }
    )
  )
  try {
    const { mount } = await import(bundlePath)
    const teardown = mount(env.host)
    env.pump()
    await settle()
    env.pump()
    const empty = () => env.host.querySelector('.map-feed-empty')?.textContent ?? ''
    const refresh = env.host.querySelector('.map-feed-refresh')
    const label = () => refresh.querySelector('.map-feed-refresh-label').textContent

    assert.equal(empty(), 'Stories unavailable')
    assert.equal(label(), 'Try again')
    assert.equal(env.host.querySelector('.map-timeline'), null)

    refresh.click()
    await settle()
    env.pump()
    assert.equal(empty(), 'Stories unavailable', 'a retry that fails says the same')
    assert.equal(requests.at(-1), 'no-cache', 'and a retry revalidates')

    online = true
    refresh.click()
    await settle()
    env.pump()
    assert.equal(empty(), '')
    assert.ok(env.host.querySelector('.map-feed-item'), 'the story is listed')
    assert.ok(env.host.querySelector('.map-timeline'), 'the scrubber is built')
    assert.equal(label(), '+1 new')
    const { stories, 'story-places': places } = globalThis.__zuhdMaps.at(-1).sources
    const placeId = places.diffs.at(-1).add[0].id
    assert.ok(placeId)
    const category = env.host.querySelector('.map-filter[data-key="politics"]')
    category.click()
    env.pump()
    assert.deepEqual(stories.diffs.at(-1).remove, ['s'])
    assert.deepEqual(places.diffs.at(-1).remove, [placeId])
    category.click()
    env.pump()
    assert.equal(stories.diffs.at(-1).add[0].id, 's')
    assert.equal(places.diffs.at(-1).add[0].id, placeId)
    teardown()
  } finally {
    env.restore()
  }
})

test('the ground select lands on the last metric picked, whatever order the answers come in', async () => {
  const env = setupDom()
  const answers = new Map()
  const metricOf = (key) => ({
    key,
    label: key,
    description: key,
    source: 'x',
    sourceUrl: 'https://x.example',
    ascending: false,
    scale: 'linear',
    ends: { low: '0', high: '1' },
    total: 0,
    values: {},
  })
  globalThis.fetch = /** @type {typeof fetch} */ (
    /** @type {unknown} */ (
      (url) => {
        const m = /\/api\/metric\/(pick-[ab])\.json/.exec(String(url))
        if (!m) return Promise.resolve({ ok: false, json: async () => ({}) })
        return new Promise((resolve) => {
          answers.set(m[1], () => resolve({ ok: true, json: async () => metricOf(m[1]) }))
        })
      }
    )
  )
  try {
    const { mount } = await import(bundlePath)
    const teardown = mount(env.host)
    env.pump()
    await settle()
    env.pump()
    const select = env.window.document.querySelector('.map-ground-select')
    for (const key of ['pick-a', 'pick-b']) {
      const opt = env.window.document.createElement('option')
      opt.value = key
      select.append(opt)
    }
    for (const key of ['pick-a', 'pick-b']) {
      select.value = key
      select.dispatchEvent(new env.window.Event('change'))
    }
    answers.get('pick-b')()
    await settle()
    answers.get('pick-a')()
    await settle()
    assert.equal(select.value, 'pick-b')
    teardown()
  } finally {
    env.restore()
  }
})

test('point updates move, restyle, remove and restore the same ids across timeline resets', async () => {
  const path = await bundleIsland(dir, 'public/islands/_map/point-source.ts', 'point-source.mjs')
  const write = (await import(path)).pointSourceWriter()
  const diffs = []
  const source = { loaded: () => true, updateData: (d) => diffs.push(d), setData: () => assert.fail('whole-source write') }
  const point = (id, x, properties) => ({
    type: 'Feature', id, geometry: { type: 'Point', coordinates: [x, 0] }, properties,
  })
  const first = point('slug', 1, { a: 1, old: 1 })
  const next = point('slug', 2, { a: 0.8 })
  const other = point('other', 0, { a: 1 })
  const apply = (...features) => write(source, { type: 'FeatureCollection', features })
  apply(first, other)
  apply(structuredClone(first), structuredClone(other))
  apply(next)
  apply()
  apply(first, other)
  assert.deepEqual(diffs, [
    { add: [first, other], update: [], remove: [] },
    { add: [], update: [{ id: 'slug', newGeometry: next.geometry, removeProperties: ['old'], addOrUpdateProperties: [{ key: 'a', value: 0.8 }] }], remove: ['other'] },
    { add: [], update: [], remove: ['slug'] },
    { add: [first, other], update: [], remove: [] },
  ])
})

test('overlapping marks keep full-collection order through rewind, filtering and restyling', async () => {
  const path = await bundleIsland(dir, 'public/islands/_map/point-source.ts', 'ordered-points.mjs')
  const write = (await import(path)).pointSourceWriter()
  // Use the same tiler version as MapLibre's worker, including when npm nests it.
  const manifest = findPackageJSON('@maplibre/geojson-vt', import.meta.resolve('maplibre-gl'))
  const entry = JSON.parse(readFileSync(manifest, 'utf8')).exports['.'].import
  const { GeoJSONVT } = await import(join(dirname(manifest), entry))
  const index = features => new GeoJSONVT({ type: 'FeatureCollection', features }, { updateable: true })
  const tile = idx => idx.getTile(0, 0, 0)?.features.map(f => [f.id, f.tags]) ?? []
  let actual = index([])
  let idle = true
  let writes = 0
  const source = {
    loaded: () => idle,
    updateData(diff) { actual.updateData(diff) },
    setData(collection) { actual = index(collection.features); writes++ },
  }
  const point = (id, weight = 0) => ({
    type: 'Feature', id, geometry: { type: 'Point', coordinates: [0, 0] }, properties: { weight },
  })
  const [a, b, c] = ['a', 'b', 'c'].map(id => point(id))
  const check = (...features) => {
    write(source, { type: 'FeatureCollection', features })
    assert.deepEqual(tile(actual), tile(index(features)))
  }
  check(a, b)
  check(a, b, c)
  check(b, c)
  assert.equal(writes, 0, 'tail appends and removals stay incremental')
  check(a, b, c) // Rewind puts a back under the other two.
  check(c, a, b) // Same ids, different publisher order.
  check(c, point('a', 1), b) // Editing an interior mark also moves it in the tile.
  check(c)
  idle = false // A second filter change while MapLibre can still merge diffs.
  const before = writes
  check(c, b)
  assert.equal(writes, before + 1)
})
