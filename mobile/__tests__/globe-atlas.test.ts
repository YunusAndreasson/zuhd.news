import type { SkRect, SkRSXform } from 'react-native-skia';
import { createAtlasBuffer } from '../components/globe/atlas-buffer';

const cell = { x: 0, y: 0, width: 10, height: 10 } as SkRect;

function setup() {
  const make = jest.fn(
    (scos: number, ssin: number, tx: number, ty: number) =>
      ({
        scos,
        ssin,
        tx,
        ty,
        set(scale: number, sin: number, x: number, y: number) {
          Object.assign(this, { scos: scale, ssin: sin, tx: x, ty: y });
        },
      }) as SkRSXform,
  );
  return { make, atlas: createAtlasBuffer(make) };
}

it('keeps marks distinct within one draw and rewrites every field across draws', () => {
  const { make, atlas } = setup();
  atlas.add(cell, 1, 5, 6, [1, 0, 0], 0.25);
  atlas.add(cell, 2, 8, 10, [0, 1, 0], 0.5);
  const [first, second] = atlas.transforms;
  const [color] = atlas.colors;
  expect(first).not.toBe(second);
  expect(color).toEqual(Float32Array.of(1, 0, 0, 0.25));
  expect(atlas.colors[1]).toEqual(Float32Array.of(0, 1, 0, 0.5));

  atlas.reset();
  atlas.add(cell, 0.5, 20, -40);
  expect(atlas.transforms).toHaveLength(1);
  expect(atlas.transforms[0]).toBe(first);
  expect(first).toMatchObject({ scos: 0.5, ssin: 0, tx: 20, ty: -40 });
  expect(atlas.colors).toHaveLength(0);

  atlas.reset();
  const next = { ...cell, x: 10 } as SkRect;
  atlas.add(next, 3, 0, 0, [0, 0, 1], 0.75);
  expect(atlas.sprites).toEqual([next]);
  expect(atlas.colors[0]).toBe(color);
  expect(color).toEqual(Float32Array.of(0, 0, 1, 0.75));
  expect(make).toHaveBeenCalledTimes(2);
});

it('draws every mark in an unusually large feed without retaining the excess', () => {
  const { make, atlas } = setup();
  for (let i = 0; i < 2; i++) {
    atlas.reset();
    for (let j = 0; j < 300; j++) atlas.add(cell, 1, j, 0, [1, 1, 1]);
    expect(atlas.sprites).toHaveLength(300);
    expect(atlas.transforms[299]?.tx).toBe(299);
    expect(atlas.colors[299]).toEqual(Float32Array.of(1, 1, 1, 1));
  }
  expect(make).toHaveBeenCalledTimes(300 + 44);
});
