import { globeCanvasHeight } from '../lib/deck-layout';
import {
  atmosphereCutout,
  coverRaster,
  GlobeFrameHistory,
  globeTransform,
  IDENTITY_GLOBE_TRANSFORM,
  inverseGlobePoint,
} from '../lib/globe-display';
import { type GlobeHitGeometry, hitGlobeMarks } from '../lib/globe-hit-test';
import { countryTap, markTap } from '../lib/tap-result';

const empty: GlobeHitGeometry = {
  storyMarks: [],
  readMarks: [],
  chokepoints: [],
  marketMarks: [],
  gdacsMarks: [],
  conflictMarks: [],
  famineMarks: [],
  thermalMarks: [],
  genocideMarks: [],
  hotspotGlows: [],
  dot: null,
  makkah: null,
  discRadius: 600,
};
const context = {
  hotspot: () => markTap({ isHotspot: true }),
  dot: () => countryTap('Sweden'),
  makkah: () => countryTap('Saudi Arabia'),
};
const story = { x: 200, y: 300, slug: 'story', color: 'story-color' };

it('maps a tap on a moving and zooming picture back to its recorded mark', () => {
  const cam = { lat: 50, lng: 20, k: 600 };
  const live = { lat: 51, lng: 24, clip: 17 };
  const transform = globeTransform(cam, live, 200, 350, 400, 800, 180);
  expect(transform).not.toEqual(IDENTITY_GLOBE_TRANSFORM);
  const point = inverseGlobePoint(
    story.x * transform.scale + transform.x,
    story.y * transform.scale + transform.y,
    transform,
  );
  expect(point.x).toBeCloseTo(story.x);
  expect(point.y).toBeCloseTo(story.y);
  expect(
    hitGlobeMarks({ ...empty, storyMarks: [story] }, point.x, point.y, transform.scale, context)
      ?.storySlug,
  ).toBe('story');
});

it.each([0.5, 1, 2])('keeps a story target at 32 screen points at scale %s', (scale) => {
  const frame = { ...empty, storyMarks: [story] };
  expect(hitGlobeMarks(frame, story.x + 32 / scale, story.y, scale, context)?.storySlug).toBe(
    'story',
  );
  expect(hitGlobeMarks(frame, story.x + 33 / scale, story.y, scale, context)).toBeNull();
});

it.each([0.5, 1, 2])('keeps a hazard target at 36 screen points at scale %s', (scale) => {
  const frame = { ...empty, gdacsMarks: [{ x: 200, y: 300, eventid: 'flood' }] };
  expect(hitGlobeMarks(frame, 200 + 36 / scale, 300, scale, context)?.gdacsEventId).toBe('flood');
  expect(hitGlobeMarks(frame, 200 + 37 / scale, 300, scale, context)).toBeNull();
});

it('keeps story priority unless a reference mark is closer', () => {
  const frame = {
    ...empty,
    storyMarks: [story],
    gdacsMarks: [{ x: 220, y: 300, eventid: 'flood' }],
  };
  expect(hitGlobeMarks(frame, 201, 300, 1, context)?.storySlug).toBe('story');
  expect(hitGlobeMarks(frame, 220, 300, 1, context)?.gdacsEventId).toBe('flood');
});

it('keeps unread stories ahead of read rings and coverage', () => {
  const frame = {
    ...empty,
    storyMarks: [story],
    readMarks: [{ ...story, x: 205, slug: 'read' }],
    hotspotGlows: [{ x: 205, y: 300, lat: 50, lng: 20, countryName: 'Poland', labels: [] }],
  };
  expect(hitGlobeMarks(frame, 205, 300, 1, context)?.storySlug).toBe('story');
  expect(hitGlobeMarks({ ...frame, storyMarks: [] }, 205, 300, 1, context)?.storySlug).toBe('read');
});

it('keeps every overlapping reference and market cluster member selectable', () => {
  const frame = {
    ...empty,
    marketMarks: [{ x: 200, y: 300, ids: ['one', 'two'] }],
    gdacsMarks: [{ x: 200, y: 300, eventid: 'flood' }],
  };
  expect(hitGlobeMarks(frame, 200, 300, 1, context)?.candidates).toEqual([
    markTap({ marketSignalId: 'one' }),
    markTap({ marketSignalId: 'two' }),
    markTap({ gdacsEventId: 'flood' }),
  ]);
  expect(hitGlobeMarks(frame, 10, 10, 1, context)).toBeNull();
});

it('tracks every zoom step from the whole planet while keeping its centre fixed', () => {
  const cam = { lat: 20, lng: 5, k: 180 };
  for (const clip of [89, 80, 70, 60, 45]) {
    const live = { lat: 22, lng: 10, clip };
    const t = globeTransform(cam, live, 200, 350, 400, 800, 180);
    expect(t.scale).toBeCloseTo(1 / Math.sin((clip * Math.PI) / 180), 8);
    expect(t.x + t.scale * 200).toBeCloseTo(200, 8);
    expect(t.y + t.scale * 350).toBeCloseTo(350, 8);
    expect(inverseGlobePoint(200 + 180 * t.scale, 350, t).x).toBeCloseTo(380, 8);
  }
});

it('uses no translation for a whole planet, missing camera or a far-side camera', () => {
  const live = { lat: 0, lng: 20, clip: 90 };
  for (const cam of [
    null,
    { lat: 0, lng: 0, k: 0 },
    { lat: 0, lng: 0, k: 180 },
    { lat: 0, lng: 180, k: 600 },
  ]) {
    expect(globeTransform(cam, live, 200, 350, 400, 800, 180)).toEqual(IDENTITY_GLOBE_TRANSFORM);
  }
});

it('retains a tapped frame while JS publishes newer frames, then releases consumed history', () => {
  const history = new GlobeFrameHistory<GlobeHitGeometry>();
  const tapped = history.publish({ ...empty, storyMarks: [story] });
  // JS can outrun UI publication. No acknowledgement means no eviction.
  let latest = tapped;
  for (let i = 0; i < 20; i++) latest = history.publish(empty);
  expect(
    hitGlobeMarks(history.get(tapped) as GlobeHitGeometry, 200, 300, 1, context)?.storySlug,
  ).toBe('story');
  history.acknowledge(latest);
  expect(history.get(tapped)).toBeUndefined();
  expect(history.get(latest)).toBe(empty);
  expect(history.get(latest - 1)).toBe(empty);
  expect(history.get(latest - 2)).toBeUndefined();
});

it('preserves both atmosphere ramps when the horizon is in view', () => {
  expect(atmosphereCutout(195, 345, 390, 846, 500)).toBeUndefined();
});

it('skips transparent atmosphere when only the covered sheet area exceeds the clear disc', () => {
  expect(atmosphereCutout(195, 345, 390, 846, 560)).toBeUndefined();
  expect(atmosphereCutout(195, 345, 390, globeCanvasHeight(846, 254), 560)).toBeDefined();
});
it.each([
  [390, 846, 195, 345],
  [844, 390, 360, 232],
  [700, 700, 350, 350],
])('skips only transparent atmosphere pixels on a %d × %d view', (width, height, cx, cy) => {
  const disc = 900;
  const rect = atmosphereCutout(cx, cy, width, height, disc);
  if (!rect) throw new Error('Expected the horizon beyond all four corners');
  expect(rect.x).toBeLessThan(0);
  expect(rect.y).toBeLessThan(0);
  expect(rect.x + rect.width).toBeGreaterThan(width);
  expect(rect.y + rect.height).toBeGreaterThan(height);
  for (const x of [rect.x, rect.x + rect.width]) {
    for (const y of [rect.y, rect.y + rect.height]) {
      expect(Math.hypot(x - cx, y - cy)).toBeLessThan(disc * 0.9);
    }
  }
});

it('keeps the previous raster beneath the whole viewport while the next frame is pending', () => {
  const local = { x: 18, y: -27, scale: 1 };
  expect(coverRaster(local, 400, 700, 48)).toEqual(local);
  for (const scale of [0.35, 1, 1.8]) {
    for (const sign of [-1, 1]) {
      const t = coverRaster({ x: sign * 800, y: -sign * 900, scale }, 400, 700, 48);
      for (const [x, y] of [
        [0, 0],
        [400, 700],
      ] as const) {
        const point = inverseGlobePoint(x, y, t);
        expect(point.x).toBeGreaterThanOrEqual(-48.001);
        expect(point.x).toBeLessThanOrEqual(448.001);
        expect(point.y).toBeGreaterThanOrEqual(-48.001);
        expect(point.y).toBeLessThanOrEqual(748.001);
      }
    }
  }
});
