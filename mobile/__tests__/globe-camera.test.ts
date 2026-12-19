import { geoDistance, geoInterpolate, geoOrthographic } from 'd3-geo';
import {
  anchorZoom,
  arcDegrees,
  arrivalOpacity,
  selectionFlightMs,
  dragDelta,
  FLIGHT_MAX_MS,
  FLIGHT_MIN_MS,
  flingVelocity,
  FLY_RHO,
  flyCurve,
  flyMs,
  flyPeak,
  flyPosition,
  flySpanClip,
  GLIDE_MS,
  glideAxis,
  glideEase,
  longitudeGlide,
  invertOrthographic,
  MAX_CLIP,
  MAX_FLING_PX_S,
  MAX_LAT,
  MIN_CLIP,
  PINCH_HAND_BACK_SPREAD,
  pinchClip,
  pinchHandsBack,
  projScaleFor,
  projScaleFor as projScale,
  reachFor,
  slerpLatLng,
  SPAN_PER_CLIP,
  SWIPE_OUT_MAX,
  takeCamera,
  viewAngleFor,
} from '../lib/globe-camera';

const R = 180;
const CX = 200;
const CY = 320;

function projection(lng: number, lat: number, scale: number) {
  return geoOrthographic()
    .clipAngle(90)
    .precision(0)
    .rotate([-lng, -lat, 0])
    .scale(scale)
    .translate([CX, CY]);
}

describe('dragDelta', () => {
  // The whole point: the ground at the centre of the disc moves with the finger.
  it.each([
    [0, 0, 90],
    [30, 45, 90],
    [-120, -20, 18],
    [45, 60, 10],
  ])('keeps the centre under the finger at lng %p lat %p clip %p', (lng, lat, clip) => {
    const scale = projScaleFor(clip, R);
    const dx = 2;
    const dy = -1.5;
    const { dLng, dLat } = dragDelta(dx, dy, clip, R, lat);
    const moved = projection(lng + dLng, lat + dLat, scale)([lng, lat]);
    expect(moved).not.toBeNull();
    expect(moved?.[0]).toBeCloseTo(CX + dx, 1);
    expect(moved?.[1]).toBeCloseTo(CY + dy, 1);
  });

  it('turns less for the same finger travel when zoomed in', () => {
    const wide = dragDelta(10, 0, 90, R, 0).dLng;
    const tight = dragDelta(10, 0, 18, R, 0).dLng;
    expect(Math.abs(tight)).toBeLessThan(Math.abs(wide));
  });

  it('does not spin near the pole', () => {
    const atPole = dragDelta(10, 0, 90, R, MAX_LAT).dLng;
    const at78 = dragDelta(10, 0, 90, R, 78.5).dLng;
    expect(atPole).toBeCloseTo(at78, 6);
  });
});

describe('flingVelocity', () => {
  it('treats a slow release as a stop', () => {
    expect(flingVelocity(60, 40, 90, R, 0)).toEqual({ vLng: 0, vLat: 0 });
  });

  it('caps the speed along the direction of travel', () => {
    const capped = flingVelocity(8000, 6000, 90, R, 0);
    const atCap = dragDelta(MAX_FLING_PX_S * 0.8, MAX_FLING_PX_S * 0.6, 90, R, 0);
    expect(capped.vLng).toBeCloseTo(atCap.dLng, 9);
    expect(capped.vLat).toBeCloseTo(atCap.dLat, 9);
  });

  it('continues the off-centre drag in the direction of the release', () => {
    const scale = projScaleFor(30, R);
    const target = projection(20, 35, scale).invert?.([CX + 100, CY - 80]);
    if (!target) throw new Error('expected a visible point');
    const v = flingVelocity(600, 0, 30, R, 35, 100, -80);
    const after = projection(20 + v.vLng / 1000, 35 + v.vLat / 1000, scale)(target);
    expect(after?.[0]).toBeCloseTo(CX + 100.6, 6);
    expect(after?.[1]).toBeCloseTo(CY - 80, 6);
  });

  it('matches the drag conversion under the cap', () => {
    const v = flingVelocity(600, 0, 18, R, 30);
    expect(v.vLng).toBeCloseTo(dragDelta(600, 0, 18, R, 30).dLng, 9);
    expect(v.vLat).toBe(0);
  });
});

describe('glideAxis', () => {
  it.each([30, 60, 90, 120])('preserves the throw at %p Hz', (hz) => {
    const { target, duration } = glideAxis(20, -100);
    expect(duration).toBe(GLIDE_MS);
    const position = (ms: number) => 20 + (target - 20) * glideEase(Math.min(ms / duration, 1));
    expect((position(0.001) - 20) * 1e6).toBeCloseTo(-100, 2);
    expect((position(duration) - position(duration - 0.001)) * 1e6).toBeCloseTo(0, 4);
    let time = 0;
    while (time < duration) time += 1000 / hz;
    expect(position(time)).toBeCloseTo(0.8, 8);
  });

  it('shortens the trip as it approaches a pole and skips stationary axes', () => {
    expect(glideAxis(80, 100, MAX_LAT)).toEqual({ target: MAX_LAT, duration: 60 });
    expect(glideAxis(-80, -100, MAX_LAT)).toEqual({ target: -MAX_LAT, duration: 60 });
    expect(glideAxis(15, 0)).toEqual({ target: 15, duration: 0 });
  });
});

describe('longitudeGlide', () => {
  it.each([-82, -65, 65, 82])('slows a diagonal throw towards the equator from %p°', (lat) => {
    const { vLng, vLat } = flingVelocity(1100, -Math.sign(lat) * 1000, 90, R, lat);
    const start = 173;
    const x = longitudeGlide(start, vLng, lat, vLat);
    const y = glideAxis(lat, vLat, MAX_LAT);
    const position = (t: number) => start + (x.target - start) * x.easing(t);
    expect(x.duration).toBeCloseTo(GLIDE_MS);
    expect(position(0)).toBeCloseTo(start);
    expect(position(1)).toBeCloseTo(x.target);
    expect(Math.abs(x.target - start)).toBeLessThan(150);
    expect(((position(1e-7) - start) * 1e10) / x.duration).toBeCloseTo(vLng, 2);
    for (const hz of [30, 60, 90, 120]) {
      let lastSpeed = MAX_FLING_PX_S;
      const steps = Math.ceil((hz * GLIDE_MS) / 1000);
      for (let i = 0; i < steps; i++) {
        const a = i / steps;
        const b = (i + 1) / steps;
        const point = (t: number): [number, number] => [
          position(t),
          lat + (y.target - lat) * glideEase(t),
        ];
        const speed = (geoDistance(point(a), point(b)) * R * steps * 1000) / GLIDE_MS;
        expect(speed).toBeLessThanOrEqual(lastSpeed + 1e-5);
        lastSpeed = speed;
      }
    }
  });

  it('keeps horizontal and poleward throws unchanged', () => {
    for (const vLat of [0, 10, 200]) {
      const glide = longitudeGlide(12, -180, 65, vLat);
      expect(glide).toEqual({ ...glideAxis(12, -180), easing: glideEase });
    }
  });

  it.each([-1400, 1400])('limits a polar spin while matching the release at %p pt/s', (vx) => {
    const { vLng, vLat } = flingVelocity(vx, 0, 90, R, MAX_LAT);
    const x = longitudeGlide(120, vLng, MAX_LAT, vLat);
    const distance = x.target - 120;
    expect(distance).toBeCloseTo(-Math.sign(vx) * 180);
    expect(x.duration).toBeLessThan(GLIDE_MS);
    expect((distance * x.easing(1e-7) * 1e10) / x.duration).toBeCloseTo(vLng, 2);
    expect(x.easing(1)).toBe(1);
  });

  it('passes through the equator without reversing or wrapping longitude', () => {
    const glide = longitudeGlide(179, 130, 12, -220);
    expect(glide.target).toBeGreaterThan(180);
    let last = 0;
    for (let i = 1; i <= 100; i++) {
      const progress = glide.easing(i / 100);
      expect(progress).toBeGreaterThan(last);
      last = progress;
    }
    expect(last).toBeCloseTo(1);
  });
});

describe('pinchClip', () => {
  it('is the identity at scale 1', () => {
    expect(pinchClip(37, 1)).toBeCloseTo(37, 9);
  });

  it('zooms in when the fingers spread and out when they close', () => {
    expect(pinchClip(40, 1.1)).toBeLessThan(40);
    expect(pinchClip(40, 0.9)).toBeGreaterThan(40);
  });

  it('scales the disc by exactly the pinch', () => {
    const before = projScaleFor(40, R);
    const after = projScaleFor(pinchClip(40, 1.25), R);
    expect(after / before).toBeCloseTo(1.25, 9);
  });

  it('clamps to the hemisphere and the tightest zoom', () => {
    expect(pinchClip(80, 0.5)).toBe(MAX_CLIP);
    expect(pinchClip(12, 4)).toBeCloseTo(MIN_CLIP, 9);
  });

  it('ignores a degenerate scale', () => {
    expect(pinchClip(30, 0)).toBe(30);
    expect(pinchClip(30, Number.NaN)).toBe(30);
  });
});

describe('pinchHandsBack', () => {
  it('holds a pinch out to the whole planet', () => {
    // The bug: every release at the story's framing or wider handed zoom back,
    // so the whole disc sprang back to the story as the fingers lifted.
    for (const story of [18, 21, 24]) {
      expect(pinchHandsBack(MAX_CLIP, story)).toBe(false);
      expect(pinchHandsBack(60, story)).toBe(false);
    }
  });

  it('gives zoom back to a pinch that ends near the story’s framing', () => {
    expect(pinchHandsBack(20, 20)).toBe(true);
    expect(pinchHandsBack(19.6, 20)).toBe(true);
    expect(pinchHandsBack(22, 20)).toBe(true);
  });

  it('draws the band on the disc’s scale, not on degrees', () => {
    for (const story of [18, 24]) {
      const scale = projScaleFor(story, R);
      const inside = Math.asin(Math.sin((story * Math.PI) / 180) * 1.14) * (180 / Math.PI);
      const outside = Math.asin(Math.sin((story * Math.PI) / 180) * 1.16) * (180 / Math.PI);
      expect(pinchHandsBack(inside, story)).toBe(true);
      expect(pinchHandsBack(outside, story)).toBe(false);
      expect(scale / projScaleFor(outside, R)).toBeGreaterThan(PINCH_HAND_BACK_SPREAD);
    }
  });

  it('holds a pinch in, as it always has', () => {
    expect(pinchHandsBack(15, 20)).toBe(false);
    expect(pinchHandsBack(MIN_CLIP, 20)).toBe(false);
  });

  it('never hands back to a missing framing', () => {
    expect(pinchHandsBack(20, 0)).toBe(false);
    expect(pinchHandsBack(20, Number.NaN)).toBe(false);
  });
});

describe('invertOrthographic', () => {
  it.each([
    [0, 0, 150, 140],
    [39.8, 21.4, 260, 300],
    [-100, 55, 90, 420],
    [170, -35, 330, 250],
  ])('matches d3 at camera (%p, %p), point (%p, %p)', (lng, lat, x, y) => {
    const scale = projScaleFor(40, R);
    const d3 = projection(lng, lat, scale).invert?.([x, y]);
    const ours = invertOrthographic(x, y, lng, lat, scale, CX, CY);
    expect(ours).not.toBeNull();
    expect(d3).toBeTruthy();
    // Compare as unit vectors so ±180 wrapping cannot fail an equal point.
    const toUnit = (p: [number, number]) => {
      const la = (p[1] * Math.PI) / 180;
      const lo = (p[0] * Math.PI) / 180;
      return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
    };
    const a = toUnit(ours as [number, number]);
    const b = toUnit(d3 as [number, number]);
    for (let i = 0; i < 3; i++) expect(a[i]).toBeCloseTo(b[i] as number, 6);
  });

  it('keeps taps exactly on the limb despite floating-point roundoff', () => {
    for (let i = 0; i < 360; i++) {
      const angle = (i * Math.PI) / 180;
      const x = CX + R * Math.cos(angle);
      const y = CY + R * Math.sin(angle);
      expect(invertOrthographic(x, y, 179, -67, R, CX, CY)).not.toBeNull();
    }
  });

  it('returns null off the disc', () => {
    expect(invertOrthographic(CX + R + 5, CY, 0, 0, R, CX, CY)).toBeNull();
  });
});

describe('anchorZoom', () => {
  it.each([
    [179, 25, 300, 300, 75, -55],
    [-179, -25, 350, 350, -85, 40],
    [40, 35, 300, 550, 20, -35],
  ])(
    'holds an off-centre point through a large update at (%p, %p)',
    (lng, lat, from, to, dx, dy) => {
      const x = CX + 60;
      const y = CY - 50;
      const target = projection(lng, lat, from).invert?.([x, y]);
      const cam = anchorZoom(x, y, x + dx, y + dy, lng, lat, from, to, CX, CY);
      if (!target || !cam) throw new Error('expected a visible anchor');
      const point = projection(cam.lng, cam.lat, to)(target);
      expect(point?.[0]).toBeCloseTo(x + dx, 6);
      expect(point?.[1]).toBeCloseTo(y + dy, 6);
    },
  );

  it('keeps motion bounded across a pole and near the limb', () => {
    for (const lat of [-MAX_LAT, 0, MAX_LAT]) {
      for (let x = -179; x < 179; x++) {
        const cam = anchorZoom(CX + x, CY, CX + x + 1, CY, 40, lat, R, R, CX, CY);
        if (!cam) throw new Error('expected an on-disc anchor');
        expect(Math.abs(cam.lng - 40)).toBeLessThan(2);
        expect(Math.abs(cam.lat)).toBeLessThanOrEqual(MAX_LAT);
      }
    }
  });

  it('keeps the ground under the fingers through a pinch', () => {
    let lng = 20;
    let lat = 30;
    let clip = 60;
    const fx = CX + 70;
    const fy = CY - 40;
    const target = invertOrthographic(fx, fy, lng, lat, projScaleFor(clip, R), CX, CY);
    expect(target).not.toBeNull();
    // Twenty small steps, as a gesture delivers them.
    for (let i = 0; i < 20; i++) {
      const next = pinchClip(clip, 1.04);
      const cam = anchorZoom(
        fx,
        fy,
        fx,
        fy,
        lng,
        lat,
        projScaleFor(clip, R),
        projScaleFor(next, R),
        CX,
        CY,
      );
      expect(cam).not.toBeNull();
      lng = cam?.lng ?? lng;
      lat = cam?.lat ?? lat;
      clip = next;
    }
    const where = projection(lng, lat, projScaleFor(clip, R))(target as [number, number]);
    expect(where?.[0]).toBeCloseTo(fx, -0.5);
    expect(where?.[1]).toBeCloseTo(fy, -0.5);
  });

  it('turns the earth with a two-finger drag', () => {
    let lng = -40;
    let lat = 10;
    const scale = projScaleFor(30, R);
    let fx = CX - 50;
    const fy = CY + 20;
    const target = invertOrthographic(fx, fy, lng, lat, scale, CX, CY);
    for (let i = 0; i < 12; i++) {
      const cam = anchorZoom(fx, fy, fx + 6, fy, lng, lat, scale, scale, CX, CY);
      expect(cam).not.toBeNull();
      lng = cam?.lng ?? lng;
      lat = cam?.lat ?? lat;
      fx += 6;
    }
    const where = projection(lng, lat, scale)(target as [number, number]);
    expect(where?.[0]).toBeCloseTo(fx, -0.5);
    expect(where?.[1]).toBeCloseTo(fy, -0.5);
  });

  it('declines when the fingers are off the disc', () => {
    expect(anchorZoom(CX + 400, CY, CX + 400, CY, 0, 0, R, R * 1.1, CX, CY)).toBeNull();
  });
});

describe('viewAngleFor', () => {
  it('draws the whole hemisphere while the planet fits the canvas', () => {
    expect(viewAngleFor(projScaleFor(90, R), 400)).toBe(MAX_CLIP);
    // A story's tight framing on a tall canvas still shows the real limb.
    expect(viewAngleFor(projScaleFor(25, R), reachFor(CX, CY, 400, 900))).toBe(MAX_CLIP);
  });

  it('stops where the ground leaves the farthest corner', () => {
    const reach = reachFor(CX, CY, 400, 640);
    const scale = projScaleFor(MIN_CLIP, R);
    const angle = viewAngleFor(scale, reach);
    expect(angle).toBeLessThan(MAX_CLIP);
    // A point that far north of the camera lands exactly `reach` from the centre.
    const pt = projection(0, 0, scale)([0, angle]);
    expect(pt).not.toBeNull();
    if (pt) expect(Math.hypot(pt[0] - CX, pt[1] - CY)).toBeCloseTo(reach, 6);
  });

  it('measures to the farthest corner, wherever the centre sits', () => {
    expect(reachFor(100, 100, 400, 500)).toBeCloseTo(Math.hypot(300, 400));
    expect(reachFor(350, 450, 400, 500)).toBeCloseTo(Math.hypot(350, 450));
  });
});

describe('flyCurve', () => {
  const rise = (from: number, to: number, travel: number) => flyPeak(flyCurve(from, to, travel));

  it('lands exactly on each framing', () => {
    const c = flyCurve(25, 45, 80);
    expect(flySpanClip(c, 0)).toBeCloseTo(25, 6);
    expect(flySpanClip(c, 1)).toBeCloseTo(45, 6);
  });

  it('does not leave the ground between two stories in one place', () => {
    const c = flyCurve(25, 45, 0);
    const mid = flySpanClip(c, 0.5);
    expect(mid).toBeGreaterThan(25);
    expect(mid).toBeLessThan(45);
    // Nowhere to travel, so the position never moves off the one place.
    expect(flyPosition(c, 0.5)).toBe(0.5);
  });

  it('rises further the longer the crossing', () => {
    const hop = rise(21, 21, 10);
    const near = rise(21, 21, 25);
    const far = rise(21, 21, 60);
    expect(hop).toBeGreaterThan(1);
    expect(near).toBeGreaterThan(hop);
    expect(far).toBeGreaterThan(near);
  });

  it('gives a mid-range hop a rise a reader can see', () => {
    // The law this replaced was linear in travel to a 90° saturation, so a
    // 40° crossing — most of them — rose 10% and read as no zoom at all.
    expect(rise(21, 21, 40)).toBeGreaterThan(1.14);
  });

  it('holds the ceiling exactly once the uncapped path would pass it', () => {
    for (const travel of [60, 90, 120, 180]) {
      expect(rise(21, 21, travel)).toBeCloseTo(SWIPE_OUT_MAX, 6);
      // Held by bending ρ down, never by clipping the top off the curve.
      expect(flyCurve(21, 21, travel).rho).toBeLessThan(FLY_RHO);
    }
    // Under the ceiling the path is the paper's own.
    expect(flyCurve(21, 21, 20).rho).toBe(FLY_RHO);
  });

  it('never zooms out past the whole planet', () => {
    expect(flySpanClip(flyCurve(80, 80, 180), 0.5)).toBe(MAX_CLIP);
  });

  it('covers the ground while it is furthest out', () => {
    // The point of the curve: the middle half of a long crossing, where the
    // camera is highest, carries more than half the distance — which is what
    // holds the ground to one speed across the screen. A linear pass would
    // carry exactly half.
    const c = flyCurve(21, 21, 90);
    const middle = flyPosition(c, 0.75) - flyPosition(c, 0.25);
    expect(middle).toBeGreaterThan(0.5);
  });

  it('is monotone along the arc and exact at both ends', () => {
    const c = flyCurve(18, 24, 70);
    expect(flyPosition(c, 0)).toBeCloseTo(0, 9);
    expect(flyPosition(c, 1)).toBeCloseTo(1, 9);
    let last = -1;
    for (let t = 0; t <= 1.0001; t += 0.05) {
      const at = flyPosition(c, t);
      expect(at).toBeGreaterThanOrEqual(last);
      last = at;
    }
  });

  // An independent transcription of van Wijk & Nuij (2003) — the formulation
  // MapLibre's `flyTo` flies — so a typo in the port is a failing number
  // rather than a globe that swings oddly and nobody reports.
  it.each([
    [21, 21, 20],
    [18, 24, 40],
    [24, 18, 55],
    [19, 22, 8],
  ])('matches the paper for %p° → %p° over %p°', (from, to, travelDeg) => {
    const c = flyCurve(from, to, travelDeg);
    const rho = c.rho;
    const u1 = travelDeg / SPAN_PER_CLIP;
    const r = (i: 0 | 1) => {
      const b =
        (to * to - from * from + (i ? -1 : 1) * rho ** 4 * u1 * u1) /
        (2 * (i ? to : from) * rho * rho * u1);
      return Math.log(Math.sqrt(b * b + 1) - b);
    };
    const r0 = r(0);
    const S = (r(1) - r0) / rho;
    expect(c.S).toBeCloseTo(S, 9);
    for (const t of [0, 0.2, 0.5, 0.8, 1]) {
      const s = t * S;
      const w = (from * Math.cosh(r0)) / Math.cosh(r0 + rho * s);
      const u =
        (from * (Math.cosh(r0) * Math.tanh(r0 + rho * s) - Math.sinh(r0))) / (rho * rho) / u1;
      expect(flySpanClip(c, t)).toBeCloseTo(w, 9);
      expect(flyPosition(c, t)).toBeCloseTo(u, 9);
    }
  });

  it('measures a journey in screenfuls of ground', () => {
    // `SPAN_PER_CLIP` stands in for the exact span the projection shows, which
    // is what `viewAngleFor` computes. Over the framings a story rests at, on
    // the screens the app ships to, the approximation is within a few percent.
    const screens: [number, number][] = [
      [393, 852],
      [360, 800],
      [430, 932],
    ];
    for (const [width, height] of screens) {
      const radius = Math.round(0.46 * Math.min(width, Math.round(0.34 * height)));
      for (const clip of [18, 21, 24, 26]) {
        const exact = 2 * viewAngleFor(projScale(clip, radius), width / 2);
        expect(exact / clip).toBeCloseTo(SPAN_PER_CLIP, 0.6);
      }
    }
  });
});

describe('flyMs', () => {
  const ms = (travel: number) => flyMs(flyCurve(21, 21, travel));

  it('runs from a brisk hop to a long crossing, and no further', () => {
    expect(ms(0)).toBe(FLIGHT_MIN_MS);
    expect(ms(180)).toBe(FLIGHT_MAX_MS);
    expect(ms(400)).toBe(FLIGHT_MAX_MS);
    let last = 0;
    for (const deg of [0, 5, 20, 45, 90, 135, 180]) {
      const each = ms(deg);
      expect(each).toBeGreaterThanOrEqual(last);
      last = each;
    }
  });

  it('keeps the one pacing that was tuned by hand', () => {
    // The square-root law it replaced gave a 90° crossing 839 ms; `FLY_SPEED`
    // is set so the curve still does, and everything either side of it now
    // follows from the same arithmetic as the rise.
    expect(ms(90)).toBeGreaterThan(800);
    expect(ms(90)).toBeLessThan(880);
  });
});

// The deck and every flight share one great-circle path. d3 works in
// `[lng, lat]`; the camera in `[lat, lng]`.
const PLACES: [string, number, number, number, number][] = [
  ['Khartoum → Tokyo', 15.5, 32.5, 35.7, 139.7],
  ['Tokyo → San Francisco, over the Pacific', 35.7, 139.7, 37.8, -122.4],
  ['Oslo → Wellington, nearly antipodal', 59.9, 10.8, -41.3, 174.8],
  ['Kyiv → Kharkiv', 50.45, 30.52, 49.99, 36.23],
  ['one city, a street apart', 51.5, -0.12, 51.5001, -0.1201],
];

describe('slerpLatLng', () => {
  it.each(PLACES)('follows d3 geoInterpolate — %s', (_, lat0, lng0, lat1, lng1) => {
    const d3 = geoInterpolate([lng0, lat0], [lng1, lat1]);
    for (const t of [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1]) {
      const [lat, lng] = slerpLatLng(lat0, lng0, lat1, lng1, t);
      const [dLng, dLat] = d3(t);
      expect(lat).toBeCloseTo(dLat, 6);
      // Longitudes compare round the dateline.
      expect(((lng - dLng + 540) % 360) - 180).toBeCloseTo(0, 6);
    }
  });

  it('crosses the Pacific rather than going the long way round', () => {
    const [, lng] = slerpLatLng(35.7, 139.7, 37.8, -122.4, 0.5);
    expect(Math.abs(lng)).toBeGreaterThan(150);
  });
});

describe('arcDegrees', () => {
  it.each(PLACES)('matches d3 geoDistance — %s', (_, lat0, lng0, lat1, lng1) => {
    const expected = (geoDistance([lng0, lat0], [lng1, lat1]) * 180) / Math.PI;
    expect(arcDegrees(lat0, lng0, lat1, lng1)).toBeCloseTo(expected, 6);
  });
});

describe('takeCamera', () => {
  const v = (value: number) => ({ value });

  it('starts from where the globe last drew the camera', () => {
    const owner = v(0);
    const lat = v(-5);
    const lng = v(170);
    takeCamera(owner, lat, lng, v(12), v(34));
    expect([owner.value, lat.value, lng.value]).toEqual([1, 12, 34]);
  });

  it('leaves a camera a target already holds exactly where it is', () => {
    const owner = v(1);
    const lat = v(-5);
    const lng = v(170);
    takeCamera(owner, lat, lng, v(12), v(34));
    expect([owner.value, lat.value, lng.value]).toEqual([1, -5, 170]);
  });
});

it('skips identical selections, eases short hops and preserves long flight timing', () => {
  const ms = (travel: number) => selectionFlightMs(flyCurve(21, 21, travel));
  expect(ms(0)).toBe(0);
  expect(ms(1)).toBeLessThan(ms(10));
  expect(ms(10)).toBeLessThan(FLIGHT_MIN_MS);
  expect(ms(90)).toBe(flyMs(flyCurve(21, 21, 90)));
  expect(selectionFlightMs(flyCurve(18, 30, 0))).toBeGreaterThan(0);
});

it('brings the destination label and beacon in together near the story', () => {
  expect(arrivalOpacity(55, 20)).toBe(0);
  expect(arrivalOpacity(10, 20)).toBe(0);
  expect(arrivalOpacity(6, 20)).toBeCloseTo(0.5);
  expect(arrivalOpacity(2, 20)).toBe(1);
  expect(arrivalOpacity(0, 20)).toBe(1);
});

it.each([
  [0, 0, 0, 180],
  [38, 24, -38, -156],
  [90, 0, -90, 0],
  [-15, 130, 15.000001, -50],
])('takes a continuous reversible route from (%s, %s) to the opposite side', (a, b, c, d) => {
  const total = geoDistance([b, a], [d, c]);
  for (const t of [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1]) {
    const [lat, lng] = slerpLatLng(a, b, c, d, t);
    const [backLat, backLng] = slerpLatLng(c, d, a, b, 1 - t);
    expect(geoDistance([b, a], [lng, lat])).toBeCloseTo(t * total, 6);
    expect(geoDistance([lng, lat], [backLng, backLat])).toBeCloseTo(0, 6);
  }
});
