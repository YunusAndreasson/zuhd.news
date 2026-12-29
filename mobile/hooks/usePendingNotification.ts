import type { Category, FeedResponse, GroupedArticles } from '@shared/types';
import * as Notifications from 'expo-notifications';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { ANALYTICS_EVENTS } from '../constants/analytics';
import { CATEGORIES } from '../constants/theme';
import { analytics } from '../lib/analytics';
import { getSnapshot as getBookmarks } from '../lib/bookmark-store';
import { isIsoDate } from '../lib/data-freshness';

interface BriefingTap {
  verify: () => Promise<FeedResponse>;
  generated: string | null;
  play: (audio: NonNullable<FeedResponse['briefing']>) => void;
  /** `retry` is handed over when the alert's edition could not be fetched in
   *  time, not when the publisher has no recording for it. */
  unavailable: (retry?: () => void) => void;
  /** True while the alert's edition is being fetched. */
  waiting?: (waiting: boolean) => void;
}

/** A briefing alert addresses the publisher’s UTC edition. The clock used to
 * paint the splash and the cached feed cannot decide the fate of that tap. */
export function usePendingNotification(
  loading: boolean,
  grouped: GroupedArticles,
  onSelectArticle: (slug: string, category: Category) => void,
  briefing?: BriefingTap,
): () => void {
  const latest = Notifications.useLastNotificationResponse();
  // A failed alert has been cleared from the system; Retry hands it back.
  const [again, setAgain] = useState<typeof latest>(null);
  if (latest && again) setAgain(null);
  const response = latest ?? again;
  const handled = useRef<typeof response>(null);
  const undated = useRef<{ response: typeof response; day: string | null } | null>(null);
  const pending = useRef<{ response: typeof response; until: number } | null>(null);
  const waitingSign = useEffectEvent(() => briefing?.waiting);
  /** Takes the sign down; set while one is up. */
  const stopWaiting = useRef<(() => void) | null>(null);
  const cancelBriefing = useCallback(() => {
    if (!pending.current || pending.current.response !== response || handled.current === response)
      return;
    handled.current = response;
    pending.current = null;
    stopWaiting.current?.();
    Notifications.clearLastNotificationResponse();
  }, [response]);
  const verify = briefing?.verify;
  const generated = briefing?.generated;
  const deliver = useEffectEvent((audio: FeedResponse['briefing'], retry?: () => void) => {
    stopWaiting.current?.();
    if (audio) briefing?.play(audio);
    else briefing?.unavailable(retry);
  });

  useEffect(() => {
    if (!response || handled.current === response || !verify) return;
    const data = response.notification.request.content.data;
    if (data?.kind !== 'briefing') return;
    // A verification retry belongs to this interaction only. Re-rendering
    // with a newer feed must not restart the autoplay deadline.
    if (pending.current?.response !== response) {
      pending.current = { response, until: Date.now() + 15000 };
      const say = waitingSign();
      stopWaiting.current = () => {
        stopWaiting.current = null;
        say?.(false);
      };
      say?.(true);
    }
    const until = pending.current.until;
    let day = data.date;
    if (day === undefined) {
      if (undated.current?.response !== response) {
        // Expo supplies delivery time in seconds on iOS and milliseconds on
        // Android. Older responses can have only the edition visible at the tap.
        const stamp = response.notification.date;
        const delivered = new Date(stamp < 1e12 ? stamp * 1000 : stamp);
        const deliveredDay =
          stamp > 0 && Number.isFinite(delivered.getTime())
            ? delivered.toISOString().slice(0, 10)
            : null;
        undated.current = { response, day: deliveredDay ?? generated?.slice(0, 10) ?? null };
      }
      day = undated.current.day;
    }
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    const expire = () => {
      if (!current || handled.current === response) return;
      cancelBriefing();
      deliver(null, () => {
        handled.current = null;
        setAgain({ ...response });
      });
    };
    const deadline = setTimeout(expire, Math.max(0, until - Date.now()));
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') cancelBriefing();
    });
    const retryDelay = 5000;
    let retried = false;
    const resolve = async () => {
      if (!current || handled.current === response) return;
      if (Date.now() >= until) return expire();
      try {
        const feed = await verify();
        if (!current || handled.current === response) return;
        if (Date.now() >= until) return expire();
        if (generated && Date.parse(feed.generated) < Date.parse(generated)) {
          throw new Error('An older feed cannot resolve this notification');
        }
        const edition = feed.generated.slice(0, 10);
        const audio = feed.briefing;
        const matches = audio?.available && day === audio.date;
        if (
          matches ||
          typeof day !== 'string' ||
          day <= edition ||
          day.length !== 10 ||
          !isIsoDate(day)
        ) {
          handled.current = response;
          void analytics.track(ANALYTICS_EVENTS.NOTIFICATION_OPENED, { type: 'briefing' });
          deliver(matches ? audio : null);
          Notifications.clearLastNotificationResponse();
          return;
        }
      } catch {
        // Network failure leaves the addressed response pending.
      }
      // Only the first retry fits inside the 15-second interaction window.
      if (current && !retried && handled.current !== response && Date.now() + retryDelay < until) {
        retried = true;
        timer = setTimeout(resolve, retryDelay);
      }
    };
    void resolve();
    return () => {
      current = false;
      clearTimeout(timer);
      clearTimeout(deadline);
      subscription.remove();
    };
  }, [response, verify, generated, cancelBriefing]);

  useEffect(() => {
    if (loading || !response || handled.current === response) return;
    const data = response.notification.request.content.data;
    if (data?.kind === 'briefing') return;
    const slug = typeof data?.slug === 'string' ? data.slug : null;
    if (slug) {
      handled.current = response;
      void analytics.track(ANALYTICS_EVENTS.NOTIFICATION_OPENED, { type: 'breaking' });
      onSelectArticle(slug, categoryOf(slug, grouped) ?? 'politics');
      Notifications.clearLastNotificationResponse();
    } else {
      handled.current = response;
      void analytics.track(ANALYTICS_EVENTS.NOTIFICATION_OPENED, { type: 'other' });
      // The response is not routable by this app; consume it so it cannot be
      // replayed on a later launch.
      Notifications.clearLastNotificationResponse();
    }
  }, [loading, grouped, onSelectArticle, response]);
  return cancelBriefing;
}

/** The live feed's category for `slug`, else a saved story's, else null.
 *  Try the live feed first; if the article rotated out, fall back to the
 *  bookmark store (which carries its own category and lets `onSelectArticle`
 *  inject it). Without this fallback, taps on older breaking-news pushes
 *  silently did nothing once the article scrolled out of the feed window. */
export function categoryOf(slug: string, grouped: GroupedArticles): Category | null {
  for (const cat of CATEGORIES) {
    if (grouped[cat].some((a) => a.slug === slug)) return cat;
  }
  return getBookmarks().find((b) => b.article.slug === slug)?.category ?? null;
}
