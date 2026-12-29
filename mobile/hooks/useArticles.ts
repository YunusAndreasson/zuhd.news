import type { Article, Category, FeedResponse, GroupedArticles } from '@shared/types';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { STALE_THRESHOLD } from '../constants/theme';
import {
  applyArrival,
  arrivalGeneration,
  FEED_QUERY_KEY,
  feedQuery,
  feedSlugs,
  feedStories,
  fetchArrival,
  probeGenerated,
  retryFailedSnapshots,
} from '../lib/arrival';
import { withoutAmbiguousArticles } from '../lib/article-identity';
import { collectNewArticles, isOlderFeed } from '../lib/feed-diff';
import { feedCache, readStarter } from '../lib/feed-source';
import { flushStores } from '../lib/flush-stores';
import { noteFeed } from '../lib/fresh-store';
import { subscribeConnectivity } from '../lib/network';
import { archiveStory, openingStory, type Starter, selectStarter } from '../lib/opening-story';
import { getLastSeenAt, saveLastSeenAt } from '../lib/storage';
import { HOUR_MS } from '../lib/time';
import { seedWidgetNews } from '../lib/widget-store';
import { useAppResume } from './useAppResume';
import { useClockChange } from './useClockChange';

const emptyGrouped: GroupedArticles = {
  politics: [],
  economy: [],
  science: [],
  tech: [],
};

interface BriefingInfo {
  date: string;
  available: boolean;
  duration?: number;
  /** When the recording was made — see `FeedResponse.briefing`. */
  generated?: string;
}

/**
 * What a return to the app brought, for the screen to decide where the reader
 * lands (`resumeLanding`). Handed over *inside* the arrival's flush, so
 * whatever the screen sets in answer — the deck back at the front, a toast —
 * renders in the same commit as the stories. As state read by an effect it
 * was a commit later: the old story sat under the new day's times for a
 * second before the deck jumped. Also called on a return that brought
 * nothing, so the screen can still act on the time away.
 */
export interface AppReturn {
  /** How long the app was away; `Infinity` for a launch. */
  awayMs: number;
  coldStart: boolean;
  /** Stories in the feed now that were not in it when the reader left. */
  added: Article[];
}

interface ArticlesState {
  verifyNotificationFeed: () => Promise<FeedResponse>;
  starter: Starter | null;
  grouped: GroupedArticles;
  briefing: BriefingInfo | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<Article[]>;
  retry: () => Promise<void>;
  tick: number;
  generated: string | null;
  injectArticle: (article: Article, category: Category) => void;
}

/** Bumped at most once a minute (formatTimeAgo's finest granularity), so
 *  resumes within a minute don't re-render every visible cell. */
const TICK_GRANULARITY_MS = 60_000;

/** The one second try of a launch's failed check for news. */
const LAUNCH_RETRY_MS = 20_000;
/** A feed this old that could not be checked is worth telling the reader. */
const STALE_FEED_MS = 4 * HOUR_MS;

export function useArticles(
  /** Where the screen answers a return; read when one happens. */
  onReturnRef?: { readonly current: ((ret: AppReturn) => void) | null },
  firstLaunch = false,
  seriesAvailable?: (story: Starter) => boolean,
  /** Called when the launch could not check for news and the feed on screen is
   *  old, for the screen to say so. */
  onStaleRef?: { readonly current: (() => void) | null },
): ArticlesState {
  const queryClient = useQueryClient();
  /** Null until read from storage: `noteFeed` waits for it. */
  const [lastSeenAt, setLastSeenAt] = useState<number | null>(null);
  const lastSeenAtRef = useRef<number | null>(null);
  lastSeenAtRef.current = lastSeenAt;
  const refreshingRef = useRef<Promise<{ added: Article[]; applied: boolean }> | null>(null);
  const refreshCallbacksRef = useRef<((added: Article[]) => void)[]>([]);
  /** The feed's slugs when the app last went to the background: what a return
   *  counts as new against, however the new feed got here — this return's
   *  arrival, or a background task that applied one while the app was away. */
  const seenAtBackgroundRef = useRef<Set<string> | null>(null);
  /** The load a return joined, so a reconnect sharing it leaves the report to
   *  the return. */
  const resumeLoadRef = useRef<Promise<unknown> | null>(null);
  const reconnectLoadRef = useRef<Promise<unknown> | null>(null);

  // The launch opens on the newest feed the device has — the one on disk,
  // which every successful fetch writes, the background task's included —
  // read before the first frame. It used to be seeded after it: the
  // persister's older copy painted, the disk's newer one replaced it a moment
  // later, and the network's replaced that, three rivers in the first seconds.
  // Stamped now, so the persister's restore (always older: the disk copy is
  // written on every fetch) never overwrites it.
  const query = useQuery({
    ...feedQuery,
    select: withoutAmbiguousArticles,
    initialData: () => feedCache.readSync() ?? undefined,
    initialDataUpdatedAt: Date.now,
    // Only when there is nothing to show. Once there is, a newer build
    // reaches the screen as an arrival (below), with everything else it
    // changed, never as a refetch of the feed alone.
    refetchOnMount: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });

  // Load lastSeenAt from storage on mount
  useEffect(() => {
    getLastSeenAt().then(setLastSeenAt);
  }, []);

  // Which stories are new to the reader (`fresh-store`). Every feed is noted
  // once, by its `generated` stamp; an arrival notes its own feed in its
  // flush, so this catches the launch's feed and a first install's fetch.
  // `lastSeenAt` only matters to an install that never noted a feed.
  useEffect(() => {
    const feed = query.data;
    if (feed) void seedWidgetNews(() => feed, feed.generated);
  }, [query.data]);

  useEffect(() => {
    if (!query.data || lastSeenAt === null) return;
    noteFeed(query.data.generated, feedStories(query.data), lastSeenAt);
  }, [query.data, lastSeenAt]);

  const [tick, setTick] = useState(0);
  const lastTickAtRef = useRef(0);
  const bumpTick = useCallback(() => {
    const now = performance.now();
    if (lastTickAtRef.current && now - lastTickAtRef.current < TICK_GRANULARITY_MS) return;
    lastTickAtRef.current = now;
    setTick((t) => t + 1);
  }, []);
  useClockChange(() => setTick((t) => t + 1));

  /** The build the site is on, when it is not the one on screen; null when
   *  it is. Throws when the site cannot be reached. */
  const newerBuild = useCallback(async (): Promise<string | null> => {
    const generated = await probeGenerated();
    // A background arrival may have finished while this probe waited.
    const current = queryClient.getQueryData(FEED_QUERY_KEY)?.generated;
    return generated === current ? null : generated;
  }, [queryClient]);

  // Every entry point joins the same operation. A manual pull waits for an
  // automatic check and receives its real result or failure.
  const loadLatest = useCallback(
    (alsoInFlush?: (added: Article[]) => void) => {
      if (alsoInFlush) refreshCallbacksRef.current.push(alsoInFlush);
      if (refreshingRef.current) return refreshingRef.current;
      const callbacks = refreshCallbacksRef.current;
      refreshingRef.current = (async () => {
        try {
          const generation = arrivalGeneration();
          const build = await newerBuild();
          if (generation !== arrivalGeneration()) return { added: [], applied: false };
          if (build === null) {
            await retryFailedSnapshots(queryClient);
            return { added: [], applied: false };
          }
          const arrival = await fetchArrival(queryClient, build);
          if (isOlderFeed(arrival.feed, queryClient.getQueryData(FEED_QUERY_KEY))) {
            return { added: [], applied: false };
          }
          const added = applyArrival(queryClient, arrival, {
            lastSeenAt: lastSeenAtRef.current,
            alsoInFlush: (added) => {
              for (const callback of callbacks) callback(added);
            },
          });
          return { added, applied: true };
        } finally {
          refreshingRef.current = null;
          refreshCallbacksRef.current = [];
        }
      })();
      return refreshingRef.current;
    },
    [newerBuild, queryClient],
  );

  // A tap needs the publisher's answer, even when cached news or the bundled
  // first-run story was ready to paint. The cold fetch can also lag the meta endpoint.
  const verifyNotificationFeed = useCallback(async () => {
    const generation = arrivalGeneration();
    if (!queryClient.getQueryData(FEED_QUERY_KEY)) await queryClient.query(feedQuery);
    await loadLatest();
    if (generation !== arrivalGeneration()) throw new Error('Feed verification cancelled');
    const feed = queryClient.getQueryData(FEED_QUERY_KEY);
    if (!feed) throw new Error('Feed unavailable');
    return feed;
  }, [loadLatest, queryClient]);

  // A launch that opened on a cached feed checks for a newer build once,
  // after the note above has run on the cached one — a first install fetches
  // through the query instead. The screen puts the reader on the new front.
  const launchCheckedRef = useRef(false);
  const launchRetryRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(launchRetryRef.current), []);
  const hasData = query.data !== undefined;
  useEffect(() => {
    if (launchCheckedRef.current || !hasData || lastSeenAt === null) return;
    launchCheckedRef.current = true;
    if (query.isFetchedAfterMount) return;
    const check = () =>
      loadLatest((added) => {
        onReturnRef?.current?.({ awayMs: Infinity, coldStart: true, added });
      });
    // A slow connection gets one more try, never a poll. The cached feed
    // stands either way; an old one says it could not be checked.
    check().catch(() => {
      launchRetryRef.current = setTimeout(() => {
        // Away, the return's own check takes over.
        if (AppState.currentState !== 'active') return;
        check().catch(() => {
          const built = Date.parse(queryClient.getQueryData(FEED_QUERY_KEY)?.generated ?? '');
          if (Date.now() - built >= STALE_FEED_MS) onStaleRef?.current?.();
        });
      }, LAUNCH_RETRY_MS);
    });
  }, [
    hasData,
    lastSeenAt,
    loadLatest,
    onReturnRef,
    onStaleRef,
    queryClient,
    query.isFetchedAfterMount,
  ]);

  // A return after more than STALE_THRESHOLD: one probe, and one arrival if
  // the site was rebuilt. The clock's tick and the return's report ride in
  // the arrival's flush, so the track is re-measured once, with the stories.
  // A plain function, as `handleBackground` is: `useAppResume` reads the
  // latest of each through its own effect events, and an effect event is not
  // handed from one hook to another.
  const handleResume = async (awayMs: number) => {
    const report = (feed: FeedResponse | undefined) => {
      bumpTick();
      const seen = seenAtBackgroundRef.current;
      const added = feed && seen ? collectNewArticles(feed, seen) : [];
      onReturnRef?.current?.({ awayMs, coldStart: false, added });
    };
    let applied = false;
    try {
      const load = loadLatest(() => {
        report(queryClient.getQueryData(FEED_QUERY_KEY));
      });
      resumeLoadRef.current = load;
      applied = (await load).applied;
    } catch {
      // Keep cached content when offline; a manual caller still sees failure.
    }
    if (!applied) report(queryClient.getQueryData(FEED_QUERY_KEY));
  };

  // A reconnect is not a return. It reports what its own arrival added (counted
  // against the feed just before it) and nothing when nothing arrived: the
  // resume path counts against the last background, so every reconnect after
  // one showed the same "N new" again.
  const reconnect = useEffectEvent(() => {
    // Network flaps share the download and its single new-story report.
    if (refreshingRef.current && reconnectLoadRef.current === refreshingRef.current) return;
    const load = loadLatest((added) => {
      if (resumeLoadRef.current === load) return;
      bumpTick();
      if (added.length) onReturnRef?.current?.({ awayMs: 0, coldStart: false, added });
    });
    reconnectLoadRef.current = load;
    load.catch(() => {
      // Offline again: the cached feed stands.
    });
  });
  useEffect(() => {
    let connected: boolean | null = null;
    return subscribeConnectivity((next, initial) => {
      const wasConnected = connected;
      connected = next;
      if (!initial && next && wasConnected !== true) reconnect();
    });
  }, []);

  const handleBackground = () => {
    seenAtBackgroundRef.current = feedSlugs(queryClient.getQueryData(FEED_QUERY_KEY));
    saveLastSeenAt(Date.now());
    flushStores();
  };

  useAppResume(handleResume, STALE_THRESHOLD, handleBackground);

  /** Pull to refresh: the same arrival, reporting what it added. */
  const refresh = useCallback(async () => (await loadLatest()).added, [loadLatest]);

  const retry = useCallback(async () => {
    await query.refetch();
  }, [query.refetch]);

  // Keep explicitly opened stories for this session independently of feed
  // replacements. A delayed arrival must not remove a notification's story.
  const [openedArticles, setOpenedArticles] = useState<
    Map<string, { article: Article; category: Category }>
  >(() => new Map());
  const injectArticle = useCallback((article: Article, category: Category) => {
    setOpenedArticles((previous) => {
      if (previous.get(article.slug)?.article === article) return previous;
      const next = new Map(previous);
      next.set(article.slug, { article, category });
      return next;
    });
  }, []);

  const categories = query.data?.categories;
  // Give the live feed a short head start over the bundled story. Once the first
  // card is visible, a late network reply can add neighbours but cannot replace it.
  const [graceEnded, setGraceEnded] = useState(false);
  // The same head start whenever there is no feed at all, the first visit or
  // not: a hanging connection otherwise held "loading" for three timeouts.
  const waiting = !categories && !graceEnded && query.fetchStatus !== 'paused' && !query.error;
  useEffect(() => {
    if (!waiting) return;
    const timeout = setTimeout(() => setGraceEnded(true), 1200);
    return () => clearTimeout(timeout);
  }, [waiting]);
  const [selection, setSelection] = useState<{
    story: Starter | null;
    categories: typeof categories;
  }>();
  const chosen = selection?.story;
  // After an interrupted first run, a second cold launch still has an
  // opening report to read. Hold it until a real feed arrives on reconnect.
  const needsFallback =
    !categories &&
    (graceEnded || query.fetchStatus === 'paused' || !!query.error || selection !== undefined);
  const starter = useMemo(() => {
    if (!firstLaunch && !needsFallback) return null;
    const fallback = readStarter();
    if (chosen) {
      // A correction can replace the text behind the pinned slug. A withdrawal
      // invalidates that choice even if the reader has not left the first run.
      for (const [category, rows] of Object.entries(categories ?? {})) {
        const current = rows.find((a) => a.slug === chosen.slug);
        if (!current) continue;
        const kept = selectStarter(
          { [category]: [current] },
          { ...fallback, previous: chosen },
          seriesAvailable,
        );
        if (kept?.slug === chosen.slug) return kept;
        return selectStarter(categories ?? {}, fallback, seriesAvailable);
      }
      if (
        openingStory({}, chosen, seriesAvailable) &&
        !(chosen.slug === archiveStory.slug && fallback.archiveWithdrawn)
      )
        return chosen;
    }
    return selectStarter(categories ?? {}, fallback, seriesAvailable);
  }, [firstLaunch, needsFallback, categories, chosen, seriesAvailable]);
  if (
    (firstLaunch || needsFallback) &&
    !waiting &&
    (!selection || selection.categories !== categories || chosen?.slug !== starter?.slug)
  )
    setSelection({ story: starter, categories });
  const grouped = useMemo<GroupedArticles>(() => {
    const result = { ...emptyGrouped, ...categories };
    if (starter) {
      result[starter.category] = [
        ...result[starter.category].filter((a) => a.slug !== starter.slug),
        starter,
      ];
    }
    const present = new Set(
      Object.values(result).flatMap((articles) => articles.map((a) => a.slug)),
    );
    for (const { article, category } of openedArticles.values()) {
      if (!present.has(article.slug)) result[category] = [...result[category], article];
    }
    return result;
  }, [categories, openedArticles, starter]);

  return {
    verifyNotificationFeed,
    grouped,
    starter,
    briefing: query.data?.briefing ?? null,
    // Surface loading only on the very first attempt — cache hydration from
    // the persister presents data instantly, so loading flips false as soon
    // as there's *anything* to render.
    loading: starter ? waiting : query.isPending && !query.data && query.fetchStatus !== 'paused',
    error: query.error
      ? (query.error.message ?? 'Unknown error')
      : query.fetchStatus === 'paused' && !query.data
        ? 'Offline'
        : null,
    refresh,
    retry,
    tick,
    generated: query.data?.generated ?? null,
    injectArticle,
  };
}
