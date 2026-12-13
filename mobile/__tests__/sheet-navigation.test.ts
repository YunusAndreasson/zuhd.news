import { act, renderHook } from '@testing-library/react';
import { useSheetNavigation } from '../hooks/useSheetNavigation';

it('pops one page for a burst, then accepts a deliberate second Back', () => {
  jest.useFakeTimers();
  try {
    const { result } = renderHook(() => useSheetNavigation<'stocks' | 'detail'>());
    act(() => {
      result.current.push('stocks');
      result.current.push('detail');
    });
    const backFromDetail = result.current.pop;
    act(() => {
      expect(backFromDetail()).toBe(true);
      expect(backFromDetail()).toBe(false);
    });
    expect(result.current.current).toBe('stocks');
    jest.advanceTimersByTime(280);
    act(() => expect(result.current.pop()).toBe(false));
    jest.advanceTimersByTime(280);
    act(() => expect(result.current.pop()).toBe(false));
    jest.advanceTimersByTime(400);
    act(() => expect(result.current.pop()).toBe(true));
    expect(result.current.current).toBeNull();
  } finally {
    jest.useRealTimers();
  }
});

it('retains the active parent but releases each popped detail on long menu visits', () => {
  jest.useFakeTimers();
  try {
    type Page = 'stocks' | { key: string; detail: { title: string } };
    const { result } = renderHook(() => useSheetNavigation<Page>());
    const parent = { key: 'detail:1', detail: { title: 'Market' } };
    act(() => {
      result.current.push('stocks');
      result.current.push(parent);
    });
    for (let i = 0; i < 100; i++) {
      const child = { key: `detail:${i + 2}`, detail: { title: String(i) } };
      act(() => result.current.push(child));
      expect(result.current.current).toBe(child);
      jest.advanceTimersByTime(400);
      act(() => {
        result.current.pop();
      });
      expect(result.current.stack).toEqual(['stocks', parent]);
      expect(result.current.current).toBe(parent);
    }
    act(() => result.current.reset());
    expect(result.current.stack).toEqual([]);
  } finally {
    jest.useRealTimers();
  }
});
