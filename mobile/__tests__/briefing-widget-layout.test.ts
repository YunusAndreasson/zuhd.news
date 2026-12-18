import { briefingFrame } from '../lib/briefing-widget-layout';

const layout =
  typeof briefingFrame === 'function'
    ? briefingFrame
    : (new Function(`return (${briefingFrame})`)() as typeof briefingFrame);

it.each([1, 1.3, 2])('reserves the action at font scale %s across sizes', (scale) => {
  for (const [width, height] of [
    [144, 110],
    [172, 234],
    [360, 234],
    [360, 480],
  ] as const) {
    const withCover = layout(width, height, scale, false, true);
    const withoutCover = layout(width, height, scale, false, false);
    expect(withCover.footer).toBe(withoutCover.footer);
    expect(withCover.footer).toBeGreaterThanOrEqual(40);
    expect(withCover.body + 1 + withCover.footer).toBe(height);
    expect(withoutCover.thumb).toBe(0);
  }
});

it('sets the cover into the paper, beside the date or over it, and never across the top', () => {
  // A phone's small, medium and large widgets.
  expect(layout(158, 158, 1, false, true)).toMatchObject({ thumb: 40, level: 1 });
  expect(layout(148, 148, 1, false, true)).toMatchObject({ thumb: 0, level: 0 });
  expect(layout(338, 158, 1, true, true)).toMatchObject({ thumb: 81, market: true });
  expect(layout(250, 158, 1, true, true)).toMatchObject({ thumb: 0, market: true });
  const large = layout(338, 354, 1, true, true, 3);
  expect(large).toMatchObject({ stacked: true, market: true, rows: 3 });
  expect(large.thumb).toBeGreaterThanOrEqual(72);
  // A launcher's sizes in between.
  const narrow = layout(172, 234, 1, false, true);
  expect(narrow.thumb).toBeGreaterThanOrEqual(72);
  expect(narrow.thumb).toBeLessThanOrEqual(96);
  expect(layout(360, 234, 1, true, true)).toMatchObject({ stacked: true, market: true });
  // Alone with the date it takes the height, with the same margin above and below.
  expect(layout(360, 234, 1, false, true).thumb).toBe(234 - 49 - 14 - 14);
  expect(layout(360, 234, 2, true, true)).toMatchObject({ thumb: 0, market: false });
  for (const size of [layout(338, 354, 1, true, true, 3), narrow, layout(360, 480, 1, false, true)])
    expect(size).not.toHaveProperty('band');
});

it('lists headlines only as a pair or more, under their sections where there is room', () => {
  expect(layout(338, 354, 1, true, false, 3)).toMatchObject({
    stacked: true,
    rows: 3,
    rich: false,
  });
  expect(layout(338, 354, 1, false, false, 3)).toMatchObject({ rows: 3, rich: true });
  expect(layout(338, 354, 1, true, false, 1).rows).toBe(0);
  expect(layout(338, 354, 1.6, true, false, 3).rows).toBe(0);
  const tall = layout(360, 480, 1, true, true, 3);
  expect(tall).toMatchObject({ rows: 3, rich: true });
  expect(tall.thumb).toBeGreaterThanOrEqual(96);
  expect(layout(338, 158, 1, true, false, 3).rows).toBe(0);
});

it('never allots more than the widget holds', () => {
  for (const width of [110, 148, 170, 234, 235, 299, 300, 338, 364, 480])
    for (const height of [40, 56, 110, 148, 158, 170, 234, 259, 260, 324, 354, 382, 480, 640])
      for (const scale of [0.82, 1, 1.3, 1.45, 1.46, 1.9, 3.12])
        for (const market of [true, false])
          for (const cover of [true, false])
            for (const headlines of [0, 1, 3]) {
              const f = layout(width, height, scale, market, cover, headlines);
              const at = JSON.stringify({ width, height, scale, market, cover, headlines });
              const line = (size: number) =>
                Math.ceil(size * Math.max(1, Math.min(2, scale)) * 1.326);
              const edition =
                f.level === 0
                  ? f.kicker + f.gap + line(f.heroSize) + line(15)
                  : f.level === 1
                    ? f.kicker + f.gap + line(20)
                    : line(15) + (f.level === 2 ? line(13) : 0);
              const used = f.compact
                ? (f.thumb ? f.thumb + 10 : 0) + edition
                : f.stacked
                  ? Math.max(f.thumb, edition) +
                    (f.market ? 12 + f.marketHeight : 0) +
                    (f.rows ? (f.rich ? 21 : 25 + f.kicker) + f.rows * f.row : 0)
                  : Math.max(f.thumb, f.market ? f.kicker + f.gap + f.marketHeight : edition);
              expect([at, f.body + 1 + f.footer]).toEqual([at, Math.max(height, f.footer + 1)]);
              for (const value of [f.thumb, f.rows, f.body])
                expect([at, value >= 0]).toEqual([at, true]);
              // The name alone is the floor: below it the launcher's own minimum applies.
              if (f.level < 3) expect([at, f.top + used <= f.body]).toEqual([at, true]);
              if (f.thumb) expect([at, cover && f.thumb >= 40]).toEqual([at, true]);
              // Beside the cover the words keep a line worth reading.
              if (f.thumb && !f.compact)
                expect([at, width - 2 * f.inset - f.thumb - 12 >= 150]).toEqual([at, true]);
              if (f.rows) expect([at, f.stacked && f.rows >= 2]).toEqual([at, true]);
            }
});
