import { createLabelPlacement } from '../../components/globe/label-placement';
import { GlobeFrameHistory, globeTransform, inverseGlobePoint } from '../../lib/globe-display';
import { type GlobeHitGeometry, hitGlobeMarks } from '../../lib/globe-hit-test';
import { createMarketTracker, layoutMarketClusters } from '../../lib/market-map-layout';
import { markTap } from '../../lib/tap-result';
import { bench } from '../bench-utils';

const point = (i: number) => ({ x: (i * 73) % 400, y: (i * 137) % 800 });
const frame: GlobeHitGeometry = {
  storyMarks: Array.from({ length: 80 }, (_, i) => ({
    ...point(i),
    slug: `story-${i}`,
    color: 'story',
  })),
  readMarks: [],
  chokepoints: [],
  marketMarks: [],
  gdacsMarks: [],
  conflictMarks: Array.from({ length: 400 }, (_, i) => ({ ...point(i), id: `event-${i}` })),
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
  dot: () => null,
  makkah: () => markTap({}),
};

export const denseTap = bench({
  name: 'map.interaction.dense-tap-480-marks',
  iterations: 1000,
  run() {
    const transform = globeTransform(
      { lat: 50, lng: 20, k: 600 },
      { lat: 51, lng: 24, clip: 17 },
      200,
      350,
      400,
      800,
      180,
    );
    const tap = inverseGlobePoint(190, 300, transform);
    hitGlobeMarks(frame, tap.x, tap.y, transform.scale, context);
  },
});

export const history = bench({
  name: 'map.interaction.publish-acknowledge',
  iterations: 1000,
  setup: () => new GlobeFrameHistory<GlobeHitGeometry>(),
  run(frames) {
    const revision = frames.publish(frame);
    frames.acknowledge(revision);
    frames.get(revision);
  },
});

// One regional projection, including the offscreen labels in its overscan.
// Use a fixed scene so changes to the live feed do not affect comparisons.
export const denseLabels = bench({
  name: 'map.interaction.regional-461-labels',
  setup() {
    const fixed = Array.from({ length: 24 }, (_, i) => {
      const { x, y } = point(i);
      return { x0: x - 20, y0: y - 15, x1: x + 20, y1: y + 15 };
    });
    const labels = Array.from({ length: 461 }, (_, i) => {
      const x = ((i * 197) % 1201) - 400;
      const y = ((i * 359) % 1409) - 300;
      return { x, y, width: 40 + (i % 80) };
    });
    return { fixed, labels };
  },
  run({ fixed, labels }) {
    const reserve = createLabelPlacement(fixed, labels.length);
    for (const { x, y, width } of labels) reserve(x, y, x + width, y + 24);
  },
});

// One frame per iteration. Pan through the same 30 exchanges, keeping
// some behind the sheet and bringing others across the viewport edges.
export const marketDrag = bench({
  name: 'map.interaction.drag-30-markets',
  iterations: 720,
  warmup: 120,
  setup() {
    const points = Array.from({ length: 30 }, (_, i) => ({
      ...point(i),
      id: String(i),
      label: 'Market',
    }));
    return {
      track: createMarketTracker(),
      points,
      viewport: { width: 410, height: 880, top: 82, bottom: 595 },
      step: 0,
    };
  },
  run(ctx) {
    const offset = 240 * Math.sin((ctx.step * Math.PI) / 60);
    for (const [i, p] of ctx.points.entries()) p.x = ((i * 73) % 400) + offset;
    ctx.track(ctx.points, ctx.viewport, ctx.step === 0, (entering, carried) =>
      layoutMarketClusters(
        entering,
        [...frame.storyMarks, ...frame.conflictMarks, ...carried],
        ctx.viewport,
      ),
    );
    ctx.step = (ctx.step + 1) % 120;
  },
});
