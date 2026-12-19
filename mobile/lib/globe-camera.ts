/**
 * The camera arithmetic a finger needs, in the globe's own projection.
 *
 * The web's map feels like a map because the ground under the finger stays
 * under the finger, a released drag glides, and a pinch zooms around the
 * fingers. Each of those is a statement about `geoOrthographic`, so each is
 * written here once, as a worklet, and pinned against d3 in
 * `__tests__/globe-camera.test.ts` — the failure mode is a globe that turns a
 * little too fast or zooms toward the wrong place, which nobody reports.
 *
 * Conventions match `MiniGlobe`: the camera is `[lng, lat]` in degrees and the
 * projection is `rotate([-lng, -lat, 0])`, `scale(radius / sin(clip))`,
 * `translate([cx, cy])`.
 */

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

/** The tightest clip a pinch reaches. It was 10°, the old closest zoom level,
 *  and the user asked to be able to go a little closer (2026-09-23): 7° is
 *  1.4× the scale, still inside what the detail coastline holds up to. */
export const MIN_CLIP = 7;
/** A hemisphere: an orthographic projection cannot show more. */
export const MAX_CLIP = 90;
/** Past this the pole is under the finger and the projection has no up. */
export const MAX_LAT = 82;
/**
 * The fastest a released drag may leave the finger, in points per second —
 * MapLibre's `dragPan` default. A flick on a phone reports far more, and
 * handing that straight to a decay sends the earth round twice.
 */
export const MAX_FLING_PX_S = 1400;
/** Below this a release is a stop, not a throw. */
const MIN_FLING_PX_S = 180;
/** Longitude turns faster near the poles; past this it would spin. */
const MIN_COS_LAT = 0.2;

/** The orthographic scale at a clip angle: the disc radius over sin(clip). */
export function projScaleFor(clip: number, radius: number): number {
  'worklet';
  return radius / Math.sin(clip * DEG2RAD);
}

/**
 * Camera change for a finger movement, so the point under the finger moves
 * with it. At the centre of the disc a longitude step of `Δλ` moves the ground
 * `scale · cos φ · Δλ` points and a latitude step moves it `scale · Δφ`.
 */
export function dragDelta(
  changeX: number,
  changeY: number,
  clip: number,
  radius: number,
  lat: number,
): { dLng: number; dLat: number } {
  'worklet';
  const scale = projScaleFor(clip, radius);
  const cosLat = Math.max(MIN_COS_LAT, Math.cos(lat * DEG2RAD));
  return {
    dLng: (-changeX / (scale * cosLat)) * RAD2DEG,
    dLat: (changeY / scale) * RAD2DEG,
  };
}

/**
 * Match the old 60 Hz throw (192 points per 1000 pt/s) at every refresh
 * rate. A cubic ease-out starts at slope 3, so travelling v * duration / 3
 * picks up the exact release velocity. Shorten the trip at a latitude
 * limit to preserve that initial speed and finish with zero velocity.
 */
export const GLIDE_MS = 576;

export function glideEase(t: number): number {
  'worklet';
  const remaining = 1 - t;
  return 1 - remaining * remaining * remaining;
}

export function glideAxis(start: number, velocity: number, limit = Infinity) {
  'worklet';
  const end = start + (velocity * GLIDE_MS) / 3000;
  const target = Math.max(-limit, Math.min(limit, end));
  const duration = velocity === 0 ? 0 : Math.min(GLIDE_MS, (3000 * (target - start)) / velocity);
  return { target, duration };
}

// Integral of sec(latitude). Once a throw crosses the equator, hold
// its equatorial angular speed rather than spinning up at the other pole.
function meridianDistance(angle: number) {
  'worklet';
  return angle > 0 ? Math.asinh(Math.tan(angle)) : angle;
}

/** One degree of longitude covers more ground as a fling leaves a pole.
 * Integrate the changing conversion along the latitude glide so both
 * screen velocities ease out together. A constant angular velocity here
 * could accelerate the earth after release and carry it a full turn. */
export function longitudeGlide(start: number, vLng: number, lat: number, vLat: number) {
  'worklet';
  const axis = glideAxis(start, vLng);
  const travel = (Math.abs(vLat) * GLIDE_MS * DEG2RAD) / 3000;
  let distance = axis.target - start;
  let easing = glideEase;
  if (vLng !== 0 && lat * vLat < 0 && travel >= 1e-6) {
    const from = Math.abs(lat) * DEG2RAD;
    const origin = meridianDistance(from);
    const span = origin - meridianDistance(from - travel);
    distance *= Math.cos(from) * (span / travel);
    easing = (t: number) => {
      'worklet';
      return (origin - meridianDistance(from - travel * glideEase(t))) / span;
    };
  }
  // At high latitudes even a short horizontal flick can rotate the globe
  // all the way back to its starting point. Stop at the opposite meridian,
  // shortening time in proportion to distance to keep the release speed.
  const fraction = Math.abs(distance) > 180 ? 180 / Math.abs(distance) : 1;
  return { target: start + distance * fraction, duration: axis.duration * fraction, easing };
}

/**
 * The clip after a pinch step. The disc's apparent scale is `1 / sin(clip)`,
 * so a pinch that spreads the fingers by `scaleChange` divides `sin(clip)` by
 * it. Clamped to `[MIN_CLIP, MAX_CLIP]`.
 */
export function pinchClip(clip: number, scaleChange: number): number {
  'worklet';
  if (!(scaleChange > 0)) return clip;
  const s = Math.sin(clip * DEG2RAD) / scaleChange;
  const lo = Math.sin(MIN_CLIP * DEG2RAD);
  const next = Math.asin(Math.min(1, Math.max(s, lo))) * RAD2DEG;
  return Math.max(MIN_CLIP, Math.min(next, MAX_CLIP));
}

/** How far past the story's own framing, as a factor on the disc's scale, a
 *  pinch may end and still be "back out to the story": the overshoot of a
 *  reader pinching back to where they started. */
export const PINCH_HAND_BACK_SPREAD = 1.15;
/** A pinch ending this many degrees inside the story's framing is on it. */
const PINCH_HAND_BACK_SLACK = 0.5;

/**
 * Whether a pinch that ends at `zoomClip` gives zoom back to the story in
 * front, whose own framing is `storyClip`.
 *
 * Only a pinch that ends *near* the story's framing does. It was every pinch
 * that ended at the framing or wider, so pinching out to see the whole planet
 * sprang back to the story the moment the fingers lifted, and the whole disc
 * could be seen only while it was being held (2026-09-22). A pinch out past
 * this band stays where it was left, as a pinch in always has; the story's
 * framing comes back when the reader moves to a story, which flies there.
 */
export function pinchHandsBack(zoomClip: number, storyClip: number): boolean {
  'worklet';
  if (!(storyClip > 0)) return false;
  if (zoomClip < storyClip - PINCH_HAND_BACK_SLACK) return false;
  // The disc's scale is `1 / sin(clip)`: this is the story's scale over the
  // pinch's, which grows as the pinch zooms out.
  return Math.sin(zoomClip * DEG2RAD) <= Math.sin(storyClip * DEG2RAD) * PINCH_HAND_BACK_SPREAD;
}

/**
 * The `[lng, lat]` under a screen point, or null off the disc. The same answer
 * as `geoOrthographic().rotate([-camLng, -camLat, 0]).invert`, written out so
 * it can run in a gesture worklet.
 */
export function invertOrthographic(
  x: number,
  y: number,
  camLng: number,
  camLat: number,
  scale: number,
  cx: number,
  cy: number,
): [number, number] | null {
  'worklet';
  const px = (x - cx) / scale;
  const py = (cy - y) / scale;
  // Orthographic screen coordinates already supply two components of
  // the rotated unit vector. The visible hemisphere has positive depth.
  const depth2 = 1 - px * px - py * py;
  // Roundoff at the limb can put an on-circle tap just outside the unit disc.
  if (depth2 < -1e-14) return null;
  const vx = Math.sqrt(Math.max(0, depth2));
  const vy = px;
  const vz = py;
  const dPhi = -camLat * DEG2RAD;
  const cosD = Math.cos(dPhi);
  const sinD = Math.sin(dPhi);
  let lng = Math.atan2(vy, vx * cosD + vz * sinD) * RAD2DEG + camLng;
  const lat = Math.asin(Math.max(-1, Math.min(1, vz * cosD - vx * sinD))) * RAD2DEG;
  lng = ((((lng + 180) % 360) + 360) % 360) - 180;
  return [lng, lat];
}

/**
 * Hold the geographic point under a moving pinch or drag. In the rotated
 * frame, x is east and y is north. Undo camera tilt to get the point's
 * horizontal and vertical components. Changing longitude preserves height,
 * so the new horizontal component follows from the new x alone. The angular
 * differences then give the camera rotation without iterative inversion.
 */
export function anchorZoom(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  camLng: number,
  camLat: number,
  fromScale: number,
  toScale: number,
  cx: number,
  cy: number,
): { lng: number; lat: number } | null {
  'worklet';
  const x = (fromX - cx) / fromScale;
  const y = (cy - fromY) / fromScale;
  const u = (toX - cx) / toScale;
  const v = (cy - toY) / toScale;
  const depth2 = 1 - x * x - y * y;
  const nextDepth2 = 1 - u * u - v * v;
  if (depth2 < 0 || nextDepth2 < 0) return null;
  const depth = Math.sqrt(depth2);
  const nextDepth = Math.sqrt(nextDepth2);
  const theta = camLat * DEG2RAD;
  const h = depth * Math.cos(theta) - y * Math.sin(theta);
  const height = depth * Math.sin(theta) + y * Math.cos(theta);
  const nextH2 = h * h + x * x - u * u;
  // At a pole the requested horizontal displacement may be impossible.
  // Avoid switching hemispheres or spinning the camera around the pole.
  const flatLng = (x - u) / Math.max(MIN_COS_LAT, Math.cos(theta));
  const flatLat = y - v;
  // Ease toward centre-based motion where the inverse becomes singular.
  // This also bounds a drag across the horizon or directly over a pole.
  const margin = Math.min(h, Math.sqrt(Math.max(0, nextH2)), depth, nextDepth);
  const weight = Math.max(0, Math.min(1, (margin - MIN_COS_LAT) / 0.2));
  let dLng = flatLng;
  let dLat = flatLat;
  if (weight > 0) {
    const nextH = Math.sqrt(nextH2);
    const exactLng = Math.atan2(x, h) - Math.atan2(u, nextH);
    const exactLat = Math.atan2(height, nextH) - Math.atan2(v, nextDepth) - theta;
    dLng += weight * (exactLng - flatLng);
    dLat += weight * (exactLat - flatLat);
  }
  return {
    lng: camLng + dLng * RAD2DEG,
    lat: Math.max(-MAX_LAT, Math.min(MAX_LAT, camLat + dLat * RAD2DEG)),
  };
}

/**
 * Release velocity in degrees per second, capped at `MAX_FLING_PX_S` along the
 * direction of travel. Zero when the release was slower than a throw.
 */
export function flingVelocity(
  velocityX: number,
  velocityY: number,
  clip: number,
  radius: number,
  lat: number,
  offsetX = 0,
  offsetY = 0,
): { vLng: number; vLat: number } {
  'worklet';
  const speed = Math.hypot(velocityX, velocityY);
  if (speed < MIN_FLING_PX_S) return { vLng: 0, vLat: 0 };
  const k = speed > MAX_FLING_PX_S ? MAX_FLING_PX_S / speed : 1;
  if (offsetX || offsetY) {
    // Follow the same tangent as the last drag update. Project one
    // millisecond forward at the capped speed, including the same blend
    // near the limb. The calculation is independent of camera longitude.
    const scale = projScaleFor(clip, radius);
    const step = anchorZoom(
      offsetX,
      offsetY,
      offsetX + (velocityX * k) / 1000,
      offsetY + (velocityY * k) / 1000,
      0,
      lat,
      scale,
      scale,
      0,
      0,
    );
    if (step) {
      // The centre can move faster than the finger near the horizon.
      // Cap that speed too, keeping the direction of the release.
      const speedAtCentre =
        scale *
        DEG2RAD *
        1000 *
        Math.hypot(step.lng * Math.max(MIN_COS_LAT, Math.cos(lat * DEG2RAD)), step.lat - lat);
      const factor = 1000 * Math.min(1, MAX_FLING_PX_S / speedAtCentre);
      return { vLng: step.lng * factor, vLat: (step.lat - lat) * factor };
    }
  }
  const d = dragDelta(velocityX * k, velocityY * k, clip, radius, lat);
  return { vLng: d.dLng, vLat: d.dLat };
}

/**
 * The farthest the canvas reaches from the globe's centre: the distance to its
 * farthest corner. Anything the projection places further out is off screen.
 */
export function reachFor(cx: number, cy: number, width: number, height: number): number {
  'worklet';
  const dx = Math.max(cx, width - cx);
  const dy = Math.max(cy, height - cy);
  return Math.hypot(dx, dy);
}

/**
 * How far from the camera, in degrees, the ground can be and still land on the
 * canvas. A point θ from the camera is drawn `scale · sin θ` from the centre,
 * so this is `asin(reach / scale)` once the planet outgrows the screen, and the
 * whole hemisphere — the real limb — until then.
 *
 * It is what the globe clips to. Zooming used to clip at the zoom's own angle
 * and stretch that cap across a fixed disc, which drew a patch of the ground
 * with a horizon painted around it; clipping at what the canvas can show lets
 * the planet grow past the screen's edges instead.
 */
export function viewAngleFor(scale: number, reach: number): number {
  'worklet';
  if (!(scale > reach)) return MAX_CLIP;
  return Math.asin(reach / scale) * RAD2DEG;
}

/** A flight between neighbours, and one to the far side of the planet. */
export const FLIGHT_MIN_MS = 450;
export const FLIGHT_MAX_MS = 1000;
/** The perceived length of the curve the deck's landing spring draws. */
export const DECK_CURVE_MS = 350;

/**
 * How long that curve takes to settle, run to its end.
 *
 * Reanimated's `duration` is *perceptual*: `withSpring` documents the actual
 * settling as 1.5× it, so 350 ms is about 525 ms of travel.
 * `ANIMATION.springSettle` draws this curve and ends it early, once the card
 * has arrived; this is still the whole of it, because it is a bar and not a
 * timer: every flight runs 450 ms or more (`FLIGHT_MIN_MS`), so a bar at the
 * spring's shortened end would send every crossing off on its own.
 * `__tests__/motion-tokens.test.ts` holds the three together.
 *
 * It is the bar a landed swipe is measured against. The spring carried the
 * camera whatever the distance, so a quarter of the planet crossed in the same
 * half second as a neighbouring city — and that is the *common* case, because
 * consecutive stories are ordered by time and can be anywhere on earth. A
 * card is text and wants to snap; the earth is a place and wants the time the
 * distance asks for. Where the crossing's own `flyMs` is longer than this, the
 * camera leaves the deck at the finger's lift and flies the rest itself: the
 * same curve, the same landing on the story's framing. Where it is shorter,
 * nothing changes and the earth stays welded to the card, which is what makes
 * a short swipe feel direct. Comparing the two durations rather than picking
 * an arc is what guarantees the hand-off only ever *lengthens* a crossing —
 * one arc could not, because the same distance flies at different speeds from
 * an 18° framing and a 24° one.
 */
export const DECK_SETTLE_MS = Math.round(DECK_CURVE_MS * 1.5);

/** The most a camera move zooms out on its way between two places, as a factor
 *  of the wider of the two framings. Never past the whole planet. */
export const SWIPE_OUT_MAX = 1.25;
/**
 * Ground degrees across the screen, per degree of clip.
 *
 * The projection draws a point θ from the camera at `scale · sin θ`, so the
 * ground the screen's width covers is `2 · asin(halfWidth / scale)`. Over the
 * framings a story ever rests at that is very nearly three times the clip angle
 * on every phone the app ships to: 3.02 at 18°, 3.04 at 21° and 3.11 at 26° on
 * a 393×852 screen; 2.94 to 3.01 on a 360×800 one.
 *
 * `flyCurve` needs it for one ratio only — how many screenfuls of ground a
 * journey is — so it is a calibration constant, not a projection, and the
 * exact figure lives in `viewAngleFor`. `__tests__/globe-camera.test.ts` holds
 * the approximation against it across the band.
 */
export const SPAN_PER_CLIP = 3;
/**
 * Van Wijk's ρ: how far a crossing bows out of its way. 1.35 is the web map's
 * own `flyTo({ curve: 1.35 })` (`public/islands/situation-map.ts`), so the app
 * and the site bend a crossing by the same amount.
 */
export const FLY_RHO = 1.35;
/**
 * Van Wijk's V, in screenfuls of ground per second. Set so a 90° crossing still
 * takes the 839 ms the square-root law it replaced took: that one figure was
 * tuned, the rest of the curve was not, and now follows from it.
 */
const FLY_SPEED = 1.6125;
/** Below this a journey is no journey: `b` would divide by zero. */
const FLY_DEGENERATE_U = 2e-6;
/** Halvings that fit a path under `SWIPE_OUT_MAX`. 24 puts ρ within 1e-7, and
 *  it runs once per crossing, not once per frame. */
const RHO_FIT_STEPS = 24;

/**
 * A camera crossing, worked out once: how far out it rises, how far along it is
 * at a given moment, and how long it should take.
 *
 * **Out, across, in** — the shape of a map's `flyTo`, and now literally that
 * shape: van Wijk & Nuij's *Smooth and efficient zooming and panning* (2003),
 * the path MapLibre's `flyTo` flies. One ρ sets the rise and the pacing
 * together, and the ground crosses the screen at a constant speed — which is
 * the whole point of the paper and the whole point here.
 *
 * It replaced two laws that could not be reconciled because nothing coupled
 * them: a rise linear in travel to a hard ceiling (`ln(1.25) · travel/90 ·
 * sin²(πt)`, which gave an 8° hop 2% and a 40° hop 10%, so most swipes had no
 * zoom at all) and a duration that was a square root of the same travel. At
 * ~500 ms a long crossing rushed the ground past at close range whatever the
 * rise did.
 *
 * Spans are kept in **clip degrees**, so `flySpanClip` reads straight off `w`
 * and both ends of a crossing are exact; the journey is converted into the same
 * units by `SPAN_PER_CLIP`. `u1 === 0` marks the degenerate path — two stories
 * in one place — where the position never moves and the span is a plain
 * exponential between the two framings.
 */
export type FlyCurve = {
  r0: number;
  rho: number;
  /** Path length in van Wijk's `s`; the duration is this over a speed. */
  S: number;
  w0: number;
  w1: number;
  u1: number;
};

/** Van Wijk's `r(i)` — the zoom-out factor at one end of the path. */
function flyR(w0: number, w1: number, u1: number, rho: number, descent: boolean): number {
  'worklet';
  const rho2 = rho * rho;
  const b =
    (w1 * w1 - w0 * w0 + (descent ? -1 : 1) * rho2 * rho2 * u1 * u1) /
    (2 * (descent ? w1 : w0) * rho2 * u1);
  return Math.log(Math.sqrt(b * b + 1) - b);
}

/** The span at path distance `s`, in clip degrees. */
function flySpanAt(c: FlyCurve, s: number): number {
  'worklet';
  if (c.u1 === 0) return c.w0 * Math.exp((c.w1 < c.w0 ? -1 : 1) * c.rho * s);
  return (c.w0 * Math.cosh(c.r0)) / Math.cosh(c.r0 + c.rho * s);
}

function flyBuild(w0: number, w1: number, u1: number, rho: number): FlyCurve {
  'worklet';
  const r0 = flyR(w0, w1, u1, rho, false);
  const r1 = flyR(w0, w1, u1, rho, true);
  return { r0, rho, S: (r1 - r0) / rho, w0, w1, u1 };
}

/** How far out of its way a path bows, as a factor of the wider framing. The
 *  top of the arc is where `r0 + ρs` reaches zero, if that falls inside it. */
export function flyPeak(c: FlyCurve): number {
  'worklet';
  const top = -c.r0 / c.rho;
  const s = Math.max(0, Math.min(top, c.S));
  return flySpanAt(c, s) / Math.max(c.w0, c.w1);
}

/**
 * The crossing from one framing to another over a given arc.
 *
 * Uncapped, the paper's path is steep: two stories 90° apart at a 21° framing
 * bow out to 1.61×, which is the swell that was tried and rejected twice. The
 * ceiling is held by **bisecting ρ down until the path just touches it** —
 * still a true van Wijk path, only a flatter one. MapLibre bounds ρ instead by
 * `√(2·wMax/u1)`, which at these framings still lands near 1.6×, so it is not
 * enough on a globe.
 */
export function flyCurve(fromClip: number, toClip: number, travelDeg: number): FlyCurve {
  'worklet';
  const u1 = travelDeg > 0 ? travelDeg / SPAN_PER_CLIP : 0;
  if (u1 < FLY_DEGENERATE_U) {
    return {
      r0: 0,
      rho: FLY_RHO,
      S: Math.abs(Math.log(toClip / fromClip)) / FLY_RHO,
      w0: fromClip,
      w1: toClip,
      u1: 0,
    };
  }
  const full = flyBuild(fromClip, toClip, u1, FLY_RHO);
  if (flyPeak(full) <= SWIPE_OUT_MAX) return full;
  let lo = 1e-4;
  let hi = FLY_RHO;
  for (let i = 0; i < RHO_FIT_STEPS; i += 1) {
    const mid = (lo + hi) / 2;
    if (flyPeak(flyBuild(fromClip, toClip, u1, mid)) > SWIPE_OUT_MAX) hi = mid;
    else lo = mid;
  }
  return flyBuild(fromClip, toClip, u1, lo);
}

/** The clip angle partway through a crossing. `t` is 0 at the place left and 1
 *  at the one landed on, and both ends come back exact. */
export function flySpanClip(c: FlyCurve, t: number): number {
  'worklet';
  const k = Math.max(0, Math.min(t, 1));
  const clip = flySpanAt(c, k * c.S);
  return Math.min(clip, MAX_CLIP);
}

/**
 * How far along the great circle a crossing has got at `t`, from 0 to 1.
 *
 * Not `t` itself: the path covers most of its ground while it is furthest out,
 * which is exactly what holds the ground to one speed across the screen. Feed
 * it to `slerpLatLng` in place of the raw fraction.
 */
export function flyPosition(c: FlyCurve, t: number): number {
  'worklet';
  const k = Math.max(0, Math.min(t, 1));
  if (c.u1 === 0) return k;
  const s = k * c.S;
  const u =
    (c.w0 * (Math.cosh(c.r0) * Math.tanh(c.r0 + c.rho * s) - Math.sinh(c.r0))) /
    (c.rho * c.rho) /
    c.u1;
  return Math.max(0, Math.min(u, 1));
}

/** How long a flight along this crossing takes: its own length over a speed,
 *  held between a brisk hop and the far side of the planet. */
export function flyMs(c: FlyCurve): number {
  'worklet';
  const ms = (1000 * c.S) / FLY_SPEED;
  return Math.round(Math.max(FLIGHT_MIN_MS, Math.min(ms, FLIGHT_MAX_MS)));
}

/**
 * Whether a crossing flies rather than rides the card: its own flight outlasts
 * the deck's landing spring (`DECK_SETTLE_MS`). One rule for a swipe's claim
 * (`ridesFinger`, decided once per river so the pan can read it on the UI
 * thread) and for its release (`handleDeckRelease`), which made it twice.
 */
export function crossingFlies(fromClip: number, toClip: number, travelDeg: number): boolean {
  return flyMs(flyCurve(fromClip, toClip, travelDeg)) > DECK_SETTLE_MS;
}

// At opposite ends of the earth, dividing by sin(π) makes the camera
// and the source arc jump. Use an orthogonal tangent for that case only.
// For exact opposites there is no unique route. Project a fixed axis onto
// the tangent plane so the return trip follows the same path backwards.
export const OPPOSITE_DOT = -0.99999999;
export function oppositeArcPoint(
  from: readonly [number, number, number],
  to: readonly [number, number, number],
  dot: number,
  t: number,
): readonly [number, number, number] {
  'worklet';
  if (t === 0) return from;
  if (t === 1) return to;
  const [x, y, z] = from;
  let dx = to[0] - dot * x;
  let dy = to[1] - dot * y;
  let dz = to[2] - dot * z;
  let length = Math.hypot(dx, dy, dz);
  const angle = t * Math.atan2(length, dot);
  if (length < 1e-12) {
    const axisX = Math.abs(x) < 0.8;
    const projection = axisX ? x : y;
    dx = (axisX ? 1 : 0) - projection * x;
    dy = (axisX ? 0 : 1) - projection * y;
    dz = -projection * z;
    length = Math.hypot(dx, dy, dz);
  }
  const a = Math.cos(angle);
  const b = Math.sin(angle) / length;
  return [a * x + b * dx, a * y + b * dy, a * z + b * dz];
}

/**
 * A point partway along the great circle between two places, `[lat, lng]`.
 *
 * The globe turns along the surface of the sphere, the way a finger tracing a
 * route on a real globe would; interpolating latitude and longitude apart cuts
 * a rhumb line and swings wide near the poles. The deck and every flight use
 * this one path, pinned against d3's `geoInterpolate`. Points closer than a
 * few kilometres fall back to a straight step, where a slerp's `sin(ω)`
 * denominator vanishes.
 */
export function slerpLatLng(
  lat0: number,
  lng0: number,
  lat1: number,
  lng1: number,
  t: number,
): [number, number] {
  'worklet';
  const p0 = lat0 * DEG2RAD;
  const l0 = lng0 * DEG2RAD;
  const p1 = lat1 * DEG2RAD;
  const l1 = lng1 * DEG2RAD;
  const c0 = Math.cos(p0);
  const c1 = Math.cos(p1);
  const x0 = c0 * Math.cos(l0);
  const y0 = c0 * Math.sin(l0);
  const z0 = Math.sin(p0);
  const x1 = c1 * Math.cos(l1);
  const y1 = c1 * Math.sin(l1);
  const z1 = Math.sin(p1);
  const dot = x0 * x1 + y0 * y1 + z0 * z1;
  if (dot < OPPOSITE_DOT) {
    const [x, y, z] = oppositeArcPoint([x0, y0, z0], [x1, y1, z1], dot, t);
    return [Math.atan2(z, Math.hypot(x, y)) * RAD2DEG, Math.atan2(y, x) * RAD2DEG];
  }
  const omega = Math.acos(Math.min(1, dot));
  if (omega > 0.001) {
    const sinO = Math.sin(omega);
    const a = Math.sin((1 - t) * omega) / sinO;
    const b = Math.sin(t * omega) / sinO;
    const rx = a * x0 + b * x1;
    const ry = a * y0 + b * y1;
    const rz = a * z0 + b * z1;
    return [Math.asin(Math.min(1, Math.max(rz, -1))) * RAD2DEG, Math.atan2(ry, rx) * RAD2DEG];
  }
  let dLng = lng1 - lng0;
  if (dLng > 180) dLng -= 360;
  if (dLng < -180) dLng += 360;
  return [lat0 + (lat1 - lat0) * t, lng0 + dLng * t];
}

/** The angle between two places at the earth's centre, in degrees. */
export function arcDegrees(lat0: number, lng0: number, lat1: number, lng1: number): number {
  'worklet';
  const p0 = lat0 * DEG2RAD;
  const p1 = lat1 * DEG2RAD;
  const dLng = (lng1 - lng0) * DEG2RAD;
  const cos = Math.sin(p0) * Math.sin(p1) + Math.cos(p0) * Math.cos(p1) * Math.cos(dLng);
  return Math.acos(Math.min(1, Math.max(cos, -1))) * RAD2DEG;
}

/**
 * Take the camera for a gesture or a flight, starting from where the globe
 * last drew it. `cameraLat`/`cameraLng` only mean something while a target
 * owns the camera; while the deck owns it they keep whatever the last flight
 * left, and starting from them snapped the earth back to a story already
 * swiped past. `viewLat`/`viewLng` are where the globe is, whoever moved it.
 */
export function takeCamera(
  owner: { value: number },
  lat: { value: number },
  lng: { value: number },
  viewLat: { value: number },
  viewLng: { value: number },
): void {
  'worklet';
  if (owner.value === 1) return;
  lat.value = viewLat.value;
  lng.value = viewLng.value;
  owner.value = 1;
}

/** Direct selections have no card spring to keep pace with. At the same
 * framing a second story in the same city needs no camera animation. */
export function selectionFlightMs(curve: FlyCurve): number {
  'worklet';
  const travel = (1000 * curve.S) / FLY_SPEED;
  if (travel < 1) return 0;
  if (travel >= FLIGHT_MIN_MS) return flyMs(curve);
  return Math.round(180 + ((FLIGHT_MIN_MS - 180) * travel) / FLIGHT_MIN_MS);
}

/** Ease the destination in as it comes within the central half of the
 * visible radius. Measure against its final framing, so zooming out on a
 * long flight cannot reveal the destination prematurely. */
export function arrivalOpacity(distance: number, framing: number): number {
  'worklet';
  if (!(framing > 0)) return 1;
  const t = Math.max(0, Math.min(1, (0.5 - distance / framing) / 0.4));
  return t * t * (3 - 2 * t);
}
