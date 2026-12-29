import { useSyncExternalStore } from 'react';

const MINUTE_MS = 60_000;
/** Looked at more often than it moves, so a label is never a minute late. */
const CHECK_MS = 15_000;

function subscribe(onChange: () => void) {
  const timer = setInterval(onChange, CHECK_MS);
  return () => clearInterval(timer);
}
const minute = () => Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS;

/**
 * The time, to the minute, rendering its caller again when the minute turns:
 * for an age printed on a screen that stays open. It is a value, not a tick,
 * because React Compiler keeps a `Date.now()` read inside a component with
 * the inputs it saw: a bare re-render left `12m ago` standing.
 */
export function useMinute(): number {
  return useSyncExternalStore(subscribe, minute);
}
