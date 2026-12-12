import type { OrthoLayer, PathSink } from './ortho-stream';
import type { OrthoView } from './sphere-circles';

/** Build a neighbour's paths on a dedicated sink. Every draw restores its
 * camera, so a foreground turn can use the very same layer between slices.
 * Only finished snapshots escape the job, together, in layer order. */
export function preparePaths<T>(
  layers: OrthoLayer[],
  view: OrthoView,
  angle: number,
  sink: PathSink,
  finish: () => T,
) {
  const paths: T[] = [];
  let start = 0;
  return (shouldYield: () => boolean): T[] | null => {
    while (paths.length < layers.length) {
      const layer = layers[paths.length] as OrthoLayer;
      // Check the budget between groups, never inside a polygon. Its
      // clipped rings may have to be joined across the horizon.
      const end = Math.min(start + 16, layer.partCount);
      layer.draw(view, angle, 0.25, sink, start, end);
      start = end;
      if (end === layer.partCount) {
        paths.push(finish());
        start = 0;
      }
      if (paths.length < layers.length && shouldYield()) return null;
    }
    return paths;
  };
}
