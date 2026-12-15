import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';

const TASK = 'news-widget-publication-v1';
const Result = Notifications.BackgroundNotificationTaskResult;

export function refreshPublishedNews(payload: Notifications.NotificationTaskPayload) {
  if (!payload || 'actionIdentifier' in payload || !payload.data) return Result.NoData;
  const raw = payload.data;
  let signal = raw;
  try {
    if (typeof raw.dataString === 'string') signal = JSON.parse(raw.dataString);
  } catch {
    return Result.NoData;
  }
  const stamp = signal?.generated;
  if (
    signal?.kind !== 'widget-news' ||
    typeof stamp !== 'number' ||
    !Number.isSafeInteger(stamp) ||
    stamp > Date.now() + 300_000 ||
    stamp < Date.now() - 2 * 3600_000
  )
    return Result.NoData;
  // Only request a native refresh. Never render content from the push.
  (require('../widgets/LatestNews') as typeof import('../widgets/LatestNews')).default.reload();
  return Result.NewData;
}

TaskManager.defineTask<Notifications.NotificationTaskPayload>(TASK, ({ data, error }) => {
  try {
    return Promise.resolve(error ? Result.Failed : refreshPublishedNews(data));
  } catch {
    return Promise.resolve(Result.Failed);
  }
});
void Notifications.registerTaskAsync(TASK).catch(() => {});
