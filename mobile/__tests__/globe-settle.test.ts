import {
  cameraProjection,
  FAST_PROJECTION_STREAK,
  isStorySettled,
  projectionStreak,
  requestGlobeSettle,
} from '../lib/globe-settle';

it('keeps detail off through the first and last quarter of a moving story', () => {
  for (const fraction of [0.0001, 0.003, 0.04, 0.24, 0.5, 0.76, 0.96, 0.997, 0.9999]) {
    expect(isStorySettled(fraction)).toBe(false);
  }
});

it.each(['drag', 'story navigation', 'second pinch'])(
  'ignores a delayed pinch settle after %s',
  () => {
    jest.useFakeTimers();
    try {
      const epoch = { value: 1 };
      const retick = { value: 0 };
      setTimeout(() => requestGlobeSettle(1, epoch, retick), 350);
      epoch.value = 2;
      jest.advanceTimersByTime(350);
      expect(retick.value).toBe(0);
      requestGlobeSettle(2, epoch, retick);
      expect(retick.value).toBe(1);
      jest.advanceTimersByTime(10_000);
      expect(retick.value).toBe(1);
    } finally {
      jest.useRealTimers();
    }
  },
);

it('restores detail at either landing, including cancellation back to the start', () => {
  for (const fraction of [0, 1]) {
    expect(isStorySettled(fraction)).toBe(true);
  }
});

it('detects restoration even when the final movement is below the reaction epsilon', () => {
  expect(isStorySettled(0.0001)).not.toBe(isStorySettled(0));
  expect(isStorySettled(0.9999)).not.toBe(isStorySettled(1));
  expect(isStorySettled(Number.NaN)).toBe(false);
});

it('takes the first movement immediately even just after a completed landing', () => {
  expect(cameraProjection(false, false, 1, true, false)).toBe('idle');
  expect(cameraProjection(true, false, 2, false, false)).toBe('motion');
});

it('does not sharpen between samples when JS clears busy before the next input', () => {
  expect(cameraProjection(false, true, 16, true, false)).toBe('wait');
  expect(cameraProjection(true, true, 24, false, false)).toBe('wait');
  expect(cameraProjection(true, true, 33, false, false)).toBe('motion');
  expect(cameraProjection(false, true, 32, false, false)).toBe('sharpen');
  expect(cameraProjection(false, false, 48, true, false)).toBe('idle');
});

it('publishes the latest pending motion on release and never delays a selection', () => {
  expect(cameraProjection(true, true, 20, true, false)).toBe('motion');
  expect(cameraProjection(true, true, 10, false, true)).toBe('motion');
});

it('earns full cadence on cheap frames and backs off on the first expensive projection', () => {
  let streak = 0;
  const actions = [5, 6, 7, 6, 11, 6].map((cost) => {
    streak = projectionStreak(streak, cost);
    return cameraProjection(true, true, 16, false, false, streak === FAST_PROJECTION_STREAK);
  });
  expect(actions).toEqual(['wait', 'wait', 'motion', 'motion', 'wait', 'wait']);
});

it('limits fast projections on high refresh screens and still waits for a quiet camera', () => {
  expect(cameraProjection(true, true, 8, false, false, true)).toBe('wait');
  expect(cameraProjection(false, true, 16, false, false, true)).toBe('wait');
  expect(cameraProjection(false, true, 33, false, false, true)).toBe('sharpen');
});
