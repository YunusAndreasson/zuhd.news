import { renderHook } from '@testing-library/react';
import { hide } from 'expo-splash-screen';
import { useLaunchSplash } from '../hooks/useLaunchSplash';

jest.mock('expo-splash-screen', () => ({ hide: jest.fn() }));

it('reveals the first committed shell without waiting for a feed or globe layer', () => {
  const { rerender } = renderHook(() => useLaunchSplash());
  expect(hide).toHaveBeenCalledTimes(1);
  rerender();
  expect(hide).toHaveBeenCalledTimes(1);
});
