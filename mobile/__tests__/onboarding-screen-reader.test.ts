import { act, renderHook } from '@testing-library/react';
import { AccessibilityInfo } from 'react-native';
import { useOnboardingHints } from '../hooks/useOnboardingHints';

const mockState = { snapCount: 0, hints: { swipe: { status: 'pending', showCount: 0 } } };
jest.mock('../lib/onboarding-store', () => ({
  subscribe: () => () => {},
  getSnapshot: () => mockState,
  MAX_HINT_SHOWS: 3,
  onboardingReplayGeneration: () => 0,
  recordHintShown: jest.fn(),
}));
jest.mock('expo-notifications', () => ({ useLastNotificationResponse: () => null }));

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
});
afterEach(() => jest.useRealTimers());

function setup() {
  const initial = Promise.withResolvers<boolean>();
  AccessibilityInfo.isScreenReaderEnabled = jest.fn(() => initial.promise);
  const hook = renderHook(() => useOnboardingHints({ ready: true, suppressed: false }));
  const change = jest.mocked(AccessibilityInfo.addEventListener).mock.lastCall?.[1] as (
    value: boolean,
  ) => void;
  return { initial, change, result: hook.result };
}

it('waits for accessibility and ignores an older reading after a native event', async () => {
  const { initial, change, result } = setup();
  act(() => jest.advanceTimersByTime(5000));
  expect(result.current.activeHint).toBeNull();
  act(() => change(true));
  await act(async () => initial.resolve(false));
  act(() => jest.advanceTimersByTime(5000));
  expect(result.current.activeHint).toBeNull();
});

it('withdraws an active gesture hint when a screen reader starts', async () => {
  const { initial, change, result } = setup();
  await act(async () => initial.resolve(false));
  act(() => jest.advanceTimersByTime(5000));
  expect(result.current.activeHint).toBe('swipe');
  act(() => change(true));
  expect(result.current.activeHint).toBeNull();
});
