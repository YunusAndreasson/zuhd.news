import type { FeedResponse } from '@shared/types';
import type * as Expo from 'expo';
import type KvStore from 'expo-sqlite/kv-store';
import { Platform } from 'react-native';
import { ANALYTICS_EVENTS } from '../constants/analytics';
import { API_BASE } from '../constants/theme';
import { analytics } from './analytics';
import {
  type Edition,
  type WidgetFace,
  widgetEdition,
  widgetFace,
  widgetRoute,
  widgetTap,
} from './daily-widget';
import { type NewsWidgetProps, selectNewsWidget } from './news-widget';
import { createListeners, finishCleanup } from './store-plumbing';
import { DAY_MS, HOUR_MS, utcDay } from './time';

type Observation = { home: boolean; accessory: boolean; observed?: number; sequence?: number };
type Presence = Observation & { history?: Observation[] };
interface Bridge {
  claimBriefing?: (token: number) => boolean;
  briefingPresence: () => Presence | Promise<Presence>;
  canPinBriefing?: () => boolean;
  pinBriefing?: () => boolean;
}
const bridge = () =>
  (require('expo') as typeof Expo).requireOptionalNativeModule<Bridge>('ExpoWidgets');
export function widgetSupported() {
  try {
    return !!bridge()?.briefingPresence;
  } catch {
    return false;
  }
}
export function canPinWidget() {
  try {
    return !!bridge()?.canPinBriefing?.();
  } catch {
    return false;
  }
}
export function pinWidget() {
  try {
    return !!bridge()?.pinBriefing?.();
  } catch {
    return false;
  }
}
const storage = () => (require('expo-sqlite/kv-store') as { default: typeof KvStore }).default;
const STORE = 'daily-briefing-widget-v1',
  PLACEMENT = 'daily-briefing-placement-v1';
interface State {
  stamp: number;
  verified: number;
  offline: boolean;
  editions: Edition[];
  current?: string;
  complete?: string;
  wallpaper?: boolean;
  news?: NewsWidgetProps;
  newsError?: boolean;
}
const EMPTY_STATE = JSON.stringify({ stamp: 0, verified: 0, offline: false, editions: [] });
function decodeState(raw: string | null): State {
  try {
    const r = JSON.parse(raw ?? 'null');
    if (
      r &&
      Number.isFinite(r.stamp) &&
      Number.isFinite(r.verified) &&
      Array.isArray(r.editions) &&
      r.editions.every(
        (e: Edition | null) => e && typeof e.edition === 'string' && typeof e.revision === 'string',
      )
    )
      return r;
  } catch {}
  return JSON.parse(EMPTY_STATE);
}
function read(): State {
  try {
    return decodeState(storage().getItemSync(STORE));
  } catch {
    return decodeState(null);
  }
}
export function widgetAudioUrl(date: string, generated?: string) {
  return `${API_BASE}/audio/briefing-${date}.mp3${generated ? `?v=${encodeURIComponent(generated)}` : ''}`;
}
export function savedWidgetAudio(e: Edition) {
  if (!e.audio) return false;
  const { briefingAudioFile, validBriefingAudio } =
    require('./briefing-audio') as typeof import('./briefing-audio');
  try {
    const file = briefingAudioFile(widgetAudioUrl(e.edition, e.audio.generated));
    return validBriefingAudio(file);
  } catch {
    // Protected or evicted files cannot be promised to an offline reader.
    return false;
  }
}
export function widgetDetail(date: string, revision: string) {
  return read().editions.find(
    (e) =>
      e.edition === date && e.revision === revision && Date.now() - Date.parse(date) < 8 * DAY_MS,
  );
}
export function currentWidgetEdition() {
  const s = read();
  return s.editions.find((e) => e.revision === s.current);
}
// A widget can outlive an edition or even a corrected recording. The native
// button sends only its displayed address, never an arbitrary audio URL.
export function directBriefing(
  address: string,
  live: FeedResponse['briefing'] | undefined,
  offline: boolean,
) {
  const route = widgetRoute(address);
  if (route?.target !== 'briefing') return;
  const edition = widgetDetail(route.date, route.revision);
  if (!edition?.audio) return;
  const current = currentWidgetEdition();
  const now = Date.now();
  const localOnly = widgetTap(edition, current, live, offline, false, now) !== 'briefing';
  if (
    localOnly &&
    widgetTap(edition, current, live, offline, savedWidgetAudio(edition), now) !== 'briefing'
  )
    return;
  return { audio: edition.audio, revision: route.revision, close: edition.close, localOnly };
}

export function listenForBriefing(onRequest: (address: string, claim: () => boolean) => void) {
  if (!widgetSupported()) return;
  const native = bridge();
  const widgets = require('expo-widgets') as typeof import('expo-widgets');
  const subscription = widgets.addUserInteractionListener(({ source, target, timestamp }) => {
    if (source !== 'DailyBriefingPlay' || Math.abs(Date.now() - timestamp) > 8000) return;
    onRequest(
      target,
      () => Platform.OS === 'android' || native?.claimBriefing?.(timestamp) === true,
    );
  });
  return () => subscription.remove();
}
export function widgetPreview() {
  const s = read(),
    e = s.editions.find((x) => x.revision === s.current);
  return widgetFace(
    e,
    Date.now(),
    s.verified,
    s.offline,
    !!e && savedWidgetAudio(e),
    s.complete ?? null,
  );
}
let queue = Promise.resolve(),
  generation = 0,
  lastWrite = '';
let lastNewsWrite: { key: string; artwork: (string | undefined)[] } | undefined;
function enqueue(work: () => void | Promise<void>) {
  queue = queue.catch(() => {}).then(work);
  return queue;
}
async function render(s: State, token: number) {
  const widget = (require('../widgets/DailyBriefing') as typeof import('../widgets/DailyBriefing'))
    .default;
  const now = Date.now(),
    today = utcDay(now);
  const e = s.editions.find((x) => x.revision === s.current);
  const saved = !!e && savedWidgetAudio(e);
  const at = (t: number, offline = s.offline) =>
    !e && fetchCount > 0
      ? { loading: true }
      : widgetFace(e, t, s.verified, offline, saved, s.complete ?? null);
  const face = at(now);
  let assets: Partial<WidgetFace> = {};
  if (face.date && e) {
    try {
      assets = await (require('./widget-images') as typeof import('./widget-images')).widgetImages(
        e,
      );
    } catch {}
    try {
      const { briefingGlobe } =
        require('./news-widget-images') as typeof import('./news-widget-images');
      const globe = await briefingGlobe(s.news);
      if (globe) assets.globe = globe;
    } catch {
      // The briefing reads without its globe.
    }
  }
  if (token !== generation) return;
  const times = [now];
  if (e && face.date) {
    const end = Math.min(s.verified + 7 * DAY_MS, Date.parse(e.edition) + 8 * DAY_MS);
    for (const t of [
      Date.parse(today) + 5 * HOUR_MS,
      Date.parse(today) + DAY_MS,
      Date.parse(today) + DAY_MS + 5 * HOUR_MS,
      end,
    ]) {
      if (t > now && t <= end && !times.includes(t)) times.push(t);
    }
  }
  const withArt = (f: WidgetFace) =>
    f.date ? { ...f, ...assets, wallpaper: s.wallpaper === true } : f;
  times.sort((a, b) => a - b);
  // The launcher selects either connectivity state later. Key both faces by
  // their inputs, before formatting any of the future timeline entries.
  const ios = Platform.OS === 'ios';
  const key = JSON.stringify(
    face.date
      ? [today, times.slice(1), e, saved, s.complete, ios ? s.offline : null, assets, !!s.wallpaper]
      : face,
  );
  if (key === lastWrite) return;
  if (ios) {
    widget.updateTimeline(
      times.map((t, i) => ({ date: new Date(t), props: withArt(i ? at(t) : face) })),
    );
  } else if (face.date) {
    widget.updateSnapshot({
      timeline: times.map((t, i) => ({
        timestamp: i === 0 && e ? Math.min(t, Date.parse(e.edition)) : t,
        face: withArt(!i && !s.offline ? face : at(t, false)),
        offlineFace: withArt(!i && s.offline ? face : at(t, true)),
      })),
    });
  } else widget.updateSnapshot(face);
  lastWrite = key;
}
async function renderNews(s: State, token: number) {
  const widget = (require('../widgets/LatestNews') as typeof import('../widgets/LatestNews'))
    .default;
  const props: NewsWidgetProps = { ...s.news, offline: s.offline, error: s.newsError };
  const key = JSON.stringify([props, !s.news && fetchCount > 0]);
  const leads = Object.values(props.stories ?? {}).flatMap((rows) =>
    rows?.[0]?.place ? [rows[0]] : [],
  );
  const previous = lastNewsWrite?.key === key ? lastNewsWrite.artwork : undefined;
  if (previous && !previous.length) return;
  if (leads.length) {
    try {
      const { newsWidgetImages, locatorsAvailable } =
        require('./news-widget-images') as typeof import('./news-widget-images');
      if (previous && (await locatorsAvailable(previous))) return;
      if (token !== generation) return;
      await newsWidgetImages(props);
    } catch {}
  }
  if (token !== generation) return;
  const artwork = leads.map((lead) => lead.art);
  // Retry missing locators without reloading identical text on every failure.
  // Repaired files need a reload even when their paths are unchanged.
  if (previous && artwork.some((uri) => !uri) && artwork.every((uri, i) => uri === previous[i]))
    return;
  props.loading = !props.generated && fetchCount > 0;
  // NewsRefresh.swift reads just the first entry and builds the age
  // timeline itself, including when a native download wins the race.
  widget.updateSnapshot(props);
  lastNewsWrite = { key, artwork };
}

export const widgetEditionChanges = createListeners();
function update(change: (s: State) => void) {
  if (!widgetSupported()) return Promise.resolve();
  const token = generation;
  return enqueue(async () => {
    if (token !== generation) return;
    // A failed read must abort this pass. Treating it as a new installation
    // could overwrite the user's archive and clear both native surfaces.
    const store = storage();
    const before = store.getItemSync(STORE);
    const s = decodeState(before);
    change(s);
    // Most passes change nothing: every return to the app asks for one, and a
    // launch for two. A synchronous commit is the dearest thing here.
    const after = JSON.stringify(s);
    if (after !== (before ?? EMPTY_STATE)) store.setItemSync(STORE, after);
    widgetEditionChanges.emit();
    // Independent native surfaces. An unavailable extension or slow chart
    // must not delay the other widget or invalidate its successful write.
    await Promise.all([
      render(s, token).catch(() => {
        lastWrite = '';
      }),
      renderNews(s, token).catch(() => {
        lastNewsWrite = undefined;
      }),
    ]);
  }).catch(() => {
    lastWrite = '';
    lastNewsWrite = undefined;
  });
}
export function syncWidget(feed: FeedResponse) {
  return update((s) => {
    const stamp = Date.parse(feed.generated);
    if (!Number.isFinite(stamp) || stamp < s.stamp) return;
    const edition = feed.widgetCandidate?.edition ?? utcDay(stamp);
    s.stamp = stamp;
    if (stamp >= (s.news?.generated ?? 0)) {
      s.news = selectNewsWidget(feed);
      s.newsError = false;
    }
    const e = widgetEdition(feed.widgetCandidate, stamp);
    const previous = s.editions.find((x) => x.revision === s.current);
    if (e) {
      s.current = e.revision;
      s.verified = stamp;
    } else if (previous?.edition === edition) {
      s.current = undefined;
    }
    // An edition may roll before its first close or recording. Retain the last
    // dated snapshot and its original verification deadline in that interval.
    for (const archived of s.editions) {
      if (archived.edition === edition && archived.audio?.generated !== e?.audio?.generated)
        delete archived.audio;
    }
    s.editions = s.editions.filter(
      (x) => Date.now() - Date.parse(x.edition) < 8 * DAY_MS && x.revision !== e?.revision,
    );
    if (e) s.editions.unshift(e);
    s.editions = s.editions.slice(0, 64);
  });
}
let fetchCount = 0;
export function checkingWidgetEdition(active: boolean) {
  const wasFetching = fetchCount > 0;
  fetchCount = Math.max(0, fetchCount + (active ? 1 : -1));
  const isFetching = fetchCount > 0;
  if (wasFetching === isFetching) return;
  if (!widgetSupported()) return;
  const { current, news } = read();
  if (current && news) return;
  void update(() => {});
}
export const widgetFeedError = () =>
  update((s) => {
    s.newsError = true;
  });

// Avoid reopening the durable feed when we have headlines. A restored query
// already in memory can also repair a missed widget write.
export function seedWidgetNews(load: () => FeedResponse | null, generated?: string) {
  if (!widgetSupported()) return;
  const previous = read().news?.generated;
  if (previous && (!generated || Date.parse(generated) <= previous)) return;
  const feed = load();
  if (!feed) return;
  return update((s) => {
    const stamp = Date.parse(feed.generated);
    if (stamp > (s.news?.generated ?? 0) && stamp >= s.stamp) {
      s.news = selectNewsWidget(feed);
      s.newsError = false;
    }
  });
}

export const refreshWidget = (offline?: boolean) =>
  update((s) => {
    if (offline !== undefined) {
      s.offline = offline;
    }
  });
export const completedWidgetAudio = (generated: string) =>
  update((s) => {
    s.complete = generated;
  });
export function eraseWidget() {
  generation++;
  lastWrite = '';
  lastNewsWrite = undefined;
  fetchCount = 0;
  if (!widgetSupported()) return Promise.resolve();
  return enqueue(() =>
    finishCleanup([
      () => storage().removeItemSync(STORE),
      () => widgetEditionChanges.emit(),
      () =>
        (
          require('../widgets/DailyBriefing') as typeof import('../widgets/DailyBriefing')
        ).default.updateSnapshot({}),
      () =>
        (
          require('../widgets/LatestNews') as typeof import('../widgets/LatestNews')
        ).default.updateSnapshot({}),
      () => (require('./widget-images') as typeof import('./widget-images')).removeWidgetImages(),
    ]),
  );
}
let placing = Promise.resolve();
export function observeWidget() {
  if (!widgetSupported()) return Promise.resolve();
  placing = placing
    .catch(() => {})
    .then(async () => {
      let result: Presence | undefined;
      try {
        const observed = await bridge()?.briefingPresence();
        if (typeof observed?.home === 'boolean' && typeof observed.accessory === 'boolean')
          result = observed;
      } catch {}
      let last: {
        state: string;
        accessory: string;
        sequence: number;
        providerSequence?: number;
      } | null = null;
      try {
        last = JSON.parse(storage().getItemSync(PLACEMENT) ?? 'null');
      } catch {}

      const history = result?.history;
      const unseen = history?.filter(
        (row) => row.sequence !== undefined && row.sequence > (last?.providerSequence ?? 0),
      );
      // A failed query can recover with the same provider sequence. Its new
      // observation time is now, while a callback keeps the time the OS saw it.
      const observations = unseen?.length ? unseen : [result];
      for (const row of observations) {
        const state = row ? (row.home ? 'present' : 'absent') : 'unknown';
        const accessory = row ? (row.accessory ? 'present' : 'absent') : 'unknown';
        const providerSequence = row?.sequence ?? last?.providerSequence;
        if (
          last?.state === state &&
          last?.accessory === accessory &&
          providerSequence === last?.providerSequence
        )
          continue;
        const observation = {
          state,
          accessory,
          via: Platform.OS === 'ios' ? 'ios_configurations' : 'android_provider_ids',
          observed_at: history && !unseen?.length ? Date.now() : (row?.observed ?? Date.now()),
          sequence: (Number(last?.sequence) || 0) + 1,
        } as const;
        await analytics.track(ANALYTICS_EVENTS.WIDGET_PRESENCE_VERIFIED, observation);
        last = { ...observation, providerSequence };
        storage().setItemSync(PLACEMENT, JSON.stringify(last));
      }
    });
  return placing.catch(() => {});
}

export function widgetWallpaper() {
  return read().wallpaper === true;
}
export const setWidgetWallpaper = (value: boolean) =>
  update((s) => {
    s.wallpaper = value;
  });
