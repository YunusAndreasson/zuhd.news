import Storage from 'expo-sqlite/kv-store';
import { readMigrated } from './legacy-store';
import { createListeners, orderStorageWork } from './store-plumbing';

const POSITION_KEY = 'zuhd_briefing_pos';
const DATE_KEY = 'zuhd_briefing_date';
const SAVED_AT_KEY = 'zuhd_briefing_saved_at';
export function resumePosition(seconds: number, savedAt: number) {
  return savedAt > 0 && Date.now() - savedAt >= 60000 ? Math.max(0, seconds - 4) : seconds;
}
const HEARD_KEY = 'zuhd_heard_recording';
export function noteBriefingHeard(recording: string) {
  void orderStorageWork(() => Storage.setItem(HEARD_KEY, recording)).catch(() => {});
}
const resets = createListeners();

export const subscribeToBriefingReset = resets.subscribe;

export function readSavedPlace(): Promise<[string | null, string | null, string | null, number]> {
  return orderStorageWork(async () => [
    await readMigrated(POSITION_KEY, { secureKey: POSITION_KEY }),
    await readMigrated(DATE_KEY, { secureKey: DATE_KEY }),
    await Storage.getItem(HEARD_KEY),
    Number(await Storage.getItem(SAVED_AT_KEY)),
  ]);
}

export function saveSavedPlace(
  position: number,
  recording: string,
  savedAt = Date.now(),
): Promise<void> {
  return orderStorageWork(() =>
    Storage.multiSet([
      [POSITION_KEY, String(Math.floor(position))],
      [DATE_KEY, recording],
      [SAVED_AT_KEY, String(savedAt)],
    ]),
  );
}

export function clearBriefingProgress(): Promise<void> {
  resets.emit();
  return orderStorageWork(() =>
    Storage.multiRemove([POSITION_KEY, DATE_KEY, HEARD_KEY, SAVED_AT_KEY]),
  );
}
