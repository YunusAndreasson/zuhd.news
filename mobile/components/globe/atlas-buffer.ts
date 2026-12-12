import type { SkRect, SkRSXform } from 'react-native-skia';

// Keep the common case hot without retaining a whole exceptional feed.
const RETAINED_MARKS = 256;

/** The JS frame recorder draws one atlas at a time. Skia copies the
 * transforms and colors into the draw command before drawAtlas returns.
 * Never pass this scratch space to a later frame or the hit-test history. */
export function createAtlasBuffer(
  makeTransform: (scale: number, angle: number, x: number, y: number) => SkRSXform,
) {
  const transforms: SkRSXform[] = [];
  const sprites: SkRect[] = [];
  const colors: Float32Array[] = [];
  const transformPool: SkRSXform[] = [];
  const colorPool: Float32Array[] = [];

  return {
    sprites,
    transforms,
    colors,
    reset() {
      transforms.length = 0;
      sprites.length = 0;
      colors.length = 0;
    },
    add(
      source: SkRect,
      scale: number,
      x: number,
      y: number,
      rgb?: readonly [number, number, number],
      alpha = 1,
    ) {
      const i = sprites.length;
      let transform = transformPool[i];
      if (transform) transform.set(scale, 0, x, y);
      else {
        transform = makeTransform(scale, 0, x, y);
        if (i < RETAINED_MARKS) transformPool[i] = transform;
      }
      sprites.push(source);
      transforms.push(transform);
      if (!rgb) return;
      let color = colorPool[i];
      if (!color) {
        color = new Float32Array(4);
        if (i < RETAINED_MARKS) colorPool[i] = color;
      }
      color[0] = rgb[0];
      color[1] = rgb[1];
      color[2] = rgb[2];
      color[3] = alpha;
      colors.push(color);
    },
  };
}
