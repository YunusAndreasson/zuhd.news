import { useCallback, useEffect, useEffectEvent, useRef } from 'react';
import { AppState } from 'react-native';
import { getSnapshot, markRead } from '../lib/read-store';

/**
 * Long enough to take in a title and start the hook; a story swiped straight
 * past is not read, and the dock's track keeps it at full weight so the
 * reader can see what they skipped.
 *
 * It was 15 s of the *open* story until 2026-09-22, when the track began
 * drawing read stories: the resting card is the title and the hook, most of
 * the day is read that way, and a rule that only counted opened stories
 * would have left the track looking unread after a whole morning of reading.
 */
export const READ_DWELL_MS = 2_000;

/**
 * Count only an uninterrupted view of the story in front, unobscured.
 *
 * Returns `restart`, which begins the dwell again. For a swipe let go: the
 * screen learns of the next story only when its card lands, so the story being
 * left is still `slug` through the landing, and its two seconds could run out
 * in the middle of it. A restart, not a cancel: a swipe there and back that
 * React batches into no change of `slug` must still read the story.
 */
export function useReadTracking(slug: string | null, visible: boolean): () => void {
  const focused = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cancel = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
  }, []);
  const start = useCallback(() => {
    cancel();
    if (!slug || !visible || !focused.current || AppState.currentState !== 'active') return;
    if (getSnapshot().has(slug)) return;
    timer.current = setTimeout(() => {
      if (focused.current && AppState.currentState === 'active') markRead(slug);
    }, READ_DWELL_MS);
  }, [cancel, slug, visible]);

  // Keep tracking window focus even while a sheet covers the card. A new
  // story or a restart during Android's notification shade is still hidden.
  const resume = useEffectEvent(start);
  useEffect(() => {
    const change = AppState.addEventListener('change', (state) => {
      if (state === 'active') resume();
      else cancel();
    });
    const blur = AppState.addEventListener('blur', () => {
      focused.current = false;
      cancel();
    });
    const focus = AppState.addEventListener('focus', () => {
      focused.current = true;
      resume();
    });
    return () => {
      change.remove();
      blur.remove();
      focus.remove();
    };
  }, [cancel]);
  useEffect(() => {
    start();
    return cancel;
  }, [start, cancel]);
  return start;
}
