/** Allow a projection per 60 Hz frame after three inexpensive moving
 * frames. Leave more than half of each frame for input and other JS work.
 * One expensive projection immediately restores the normal interval. */
export const FAST_PROJECTION_STREAK = 3;

export function projectionStreak(previous: number, durationMs: number): number {
  return durationMs >= 0 && durationMs <= 7 ? Math.min(previous + 1, FAST_PROJECTION_STREAK) : 0;
}

/** A free camera may finish a projection between touch samples. Keep
 * moving on the latest input as soon as JS catches up, but require one
 * full projection interval of stillness before sharpening the ground. */
export function cameraProjection(
  changed: boolean,
  wasMoving: boolean,
  elapsed: number,
  justReleased: boolean,
  priority: boolean,
  fast = false,
): 'idle' | 'wait' | 'motion' | 'sharpen' {
  'worklet';
  if (!changed) {
    if (!wasMoving) return 'idle';
    return elapsed < 32 ? 'wait' : 'sharpen';
  }
  if (wasMoving && elapsed < (fast ? 15 : 32) && !justReleased && !priority) return 'wait';
  return 'motion';
}

/** Springs finish on their exact target, including Reduce Motion jumps.
 * Waiting for it avoids recording a costly near-final frame and then another
 * at the endpoint. Share this boundary with reaction invalidation so numeric
 * epsilon and frame-rate throttling cannot swallow the final detailed frame. */
export function isStorySettled(fraction: number): boolean {
  'worklet';
  return fraction === 0 || fraction === 1;
}

/** A delayed pinch release may wake the normal camera reaction, never force
 * a detailed frame. A newer gesture or flight invalidates that release. */
export function requestGlobeSettle(
  expectedEpoch: number,
  epoch: { value: number },
  retick: { value: number },
): void {
  'worklet';
  if (expectedEpoch === epoch.value) retick.value += 1;
}
