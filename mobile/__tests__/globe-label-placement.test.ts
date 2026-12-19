import {
  chooseMarkLabel,
  createLabelPlacement,
  labelFits,
  type LabelBox,
} from '../components/globe/label-placement';

it.each([5, 400])('preserves priority, touching edges and overscan with %i candidates', (count) => {
  const fixed = [{ x0: 0, y0: -33, x1: 20, y1: 32 }];
  const reserve = createLabelPlacement(fixed, count);
  expect(reserve(10, -70, 30, -32)).toBe(false);
  expect(reserve(10, 32, 30, 96)).toBe(true);
  expect(reserve(20, -40, 40, 32)).toBe(true);
  expect(reserve(19, -80, 29, 100)).toBe(false);
  expect(reserve(10, 96, 30, 110)).toBe(true);
  expect(fixed).toHaveLength(1);
});

it('matches a full scan for every candidate across dense and sparse frames', () => {
  let seed = 913;
  const random = (span: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed / 2 ** 32) * span;
  };
  const makeBox = (): LabelBox => {
    const x0 = random(1300) - 450;
    const y0 = random(1800) - 500;
    return { x0, y0, x1: x0 + random(125) + 4, y1: y0 + random(75) + 10 };
  };
  for (const n of [0, 20, 31, 32, 100, 461, 1024]) {
    const fixed = Array.from({ length: 24 }, makeBox);
    const all = fixed.slice();
    const reserve = createLabelPlacement(fixed, n);
    for (let i = 0; i < n; i++) {
      const box = makeBox();
      const { x0, y0, x1, y1 } = box;
      const free = !all.some((o) => x0 < o.x1 && x1 > o.x0 && y0 < o.y1 && y1 > o.y0);
      expect(reserve(x0, y0, x1, y1)).toBe(free);
      if (free) all.push(box);
    }
  }
});

describe('market and strait names', () => {
  const self = { x: 100, y: 100 };
  const above = { x0: 80, x1: 110, y0: 60, y1: 90 };
  const below = { x0: 80, x1: 110, y0: 110, y1: 140 };
  const glyph = { x: 100, y: 122, r: 10, ox: 100, oy: 122 };
  const empty = { top: 0, bottom: 200, counts: [], taken: [], glyphs: [] };

  it('tries a reserved market slot first and adjusts a two-line baseline above the mark', () => {
    expect(chooseMarkLabel(empty, 100, self, 50, 15, false, -14)?.baseline).toBe(71);
    const room = { ...empty, taken: [above] };
    expect(chooseMarkLabel(room, 100, self, 50, 15, false, -14)?.baseline).toBe(132);
  });

  it('prefers a clear slot to hiding counts, and hiding counts to covering another glyph', () => {
    const room = { ...empty, counts: [below] };
    expect(chooseMarkLabel(room, 100, self, 50, 0, true)?.baseline).toBe(76);
    const crowded = { ...empty, counts: [above], glyphs: [glyph] };
    expect(chooseMarkLabel(crowded, 100, self, 50, 0, false)).toBeNull();
    expect(chooseMarkLabel(crowded, 100, self, 50, 0, true)?.baseline).toBe(76);
    const lastResort = { ...crowded, taken: [above] };
    expect(chooseMarkLabel(lastResort, 100, self, 50, 0, true)?.baseline).toBe(132);
    expect(chooseMarkLabel({ ...lastResort, bottom: 109 }, 100, self, 50, 0, true)).toBeNull();
  });

  it('lets a label sit beside its own offset arrow after horizontal clamping', () => {
    const room = { ...empty, glyphs: [{ ...glyph, ox: self.x, oy: self.y }] };
    expect(chooseMarkLabel(room, 115, self, 60, 0, false)?.baseline).toBe(132);
  });
});

it('keeps the whole label clear of the header, story sheet, sides and limb', () => {
  const view = { width: 200, top: 40, bottom: 160 };
  const fits = (bounds: Partial<LabelBox>) =>
    labelFits({ x0: 90, x1: 110, y0: 90, y1: 110, ...bounds }, view, 100, 100, 100);
  expect(fits({})).toBe(true);
  for (const edge of [{ x0: 2 }, { x1: 198 }, { y0: 40 }, { y1: 159 }, { x0: 10, y0: 45 }])
    expect(fits(edge)).toBe(false);
});
