jest.mock('../lib/widget-store', () => ({ syncWidget: jest.fn() }));
import { syncWidget } from '../lib/widget-store';
jest.mock('../lib/fresh-store', () => ({ noteFeed: jest.fn() }));
jest.mock('../lib/feed-source', () => ({
  downloadFeed: jest.fn(),
  saveFeed: jest.fn(),
  fetchFeed: jest.fn(),
}));
jest.mock('../lib/api-snapshots', () => ({ fetchAllSnapshots: jest.fn() }));

import type { Article, FeedResponse } from '@shared/types';
import { notifyManager, QueryClient, QueryObserver } from '@tanstack/react-query';
import { applyArrival, cancelArrivals, FEED_QUERY_KEY, retryFailedSnapshots } from '../lib/arrival';
import { fetchAllSnapshots } from '../lib/api-snapshots';
import { noteFeed } from '../lib/fresh-store';

function feed(generated: string, slugs: string[]): FeedResponse {
  return {
    generated,
    categories: {
      politics: slugs.map((slug) => ({ slug, addedAt: 0 }) as unknown as Article),
      economy: [],
      science: [],
      tech: [],
    },
  } as unknown as FeedResponse;
}

it('does not let a slow layer retry replace data recovered by a concurrent arrival', async () => {
  const client = new QueryClient();
  const key = ['heatmap'];
  const otherKey = ['fetch-json', 'trends'];
  client.setQueryData(key, { version: 'cached' });
  client.setQueryData(otherKey, { version: 'cached' });
  let finish!: (value: Awaited<ReturnType<typeof fetchAllSnapshots>>) => void;
  jest.mocked(fetchAllSnapshots).mockImplementationOnce((cached) => {
    cached(key);
    cached(otherKey);
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  const retry = retryFailedSnapshots(client);
  client.setQueryData(key, { version: 'newer-arrival' });
  finish([
    { queryKey: key, data: { version: 'slow-retry' } },
    { queryKey: otherKey, data: { version: 'recovered' } },
  ]);
  await retry;
  expect(client.getQueryData(key)).toEqual({ version: 'newer-arrival' });
  expect(client.getQueryData(otherKey)).toEqual({ version: 'recovered' });
});

describe('applyArrival', () => {
  it('does not announce a superseded arrival when a newer build lands before its queued flush', () => {
    const queued: (() => void)[] = [];
    notifyManager.setScheduler((callback) => {
      queued.push(callback);
    });
    const client = new QueryClient();
    const olderReport = jest.fn();
    const latestReport = jest.fn();
    jest.mocked(noteFeed).mockClear();
    applyArrival(
      client,
      { feed: feed('2026-10-14T12:00:00Z', ['old']), snapshots: [] },
      { lastSeenAt: 0, alsoInFlush: olderReport },
    );
    applyArrival(
      client,
      { feed: feed('2026-10-15T12:00:00Z', ['new']), snapshots: [] },
      { lastSeenAt: 0, alsoInFlush: latestReport },
    );
    for (const callback of queued) callback();
    expect(olderReport).not.toHaveBeenCalled();
    expect(latestReport).toHaveBeenCalledTimes(1);
    expect(noteFeed).toHaveBeenCalledTimes(1);
    expect(jest.mocked(noteFeed).mock.calls[0]?.[0]).toBe('2026-10-15T12:00:00Z');
  });
  it('keeps the newer feed and layers when an older arrival was delayed by a slow snapshot', () => {
    notifyManager.setScheduler((callback) => callback());
    const client = new QueryClient();
    const latest = feed('2026-10-15T12:00:00Z', ['current']);
    client.setQueryData(FEED_QUERY_KEY, latest);
    client.setQueryData(['heatmap'], { generation: 'current' });
    const report = jest.fn();
    jest.mocked(noteFeed).mockClear();
    expect(
      applyArrival(
        client,
        {
          feed: feed('2026-10-14T12:00:00Z', ['old']),
          snapshots: [{ queryKey: ['heatmap'], data: { generation: 'old' } }],
        },
        { lastSeenAt: 0, alsoInFlush: report },
      ),
    ).toEqual([]);
    expect(client.getQueryData(FEED_QUERY_KEY)).toEqual(latest);
    expect(client.getQueryData(['heatmap'])).toEqual({ generation: 'current' });
    expect(noteFeed).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();
  });

  afterEach(() => {
    notifyManager.setScheduler((cb) => setTimeout(cb, 0));
  });

  it('puts the feed, every snapshot and the new-story note on screen in one flush', () => {
    const flushes: (() => void)[] = [];
    notifyManager.setScheduler((cb) => {
      flushes.push(cb);
    });
    const client = new QueryClient();
    client.setQueryData(FEED_QUERY_KEY, feed('a', ['one']));
    const seen: string[] = [];
    for (const key of [FEED_QUERY_KEY, ['fetch-json', 'trends'], ['heatmap']]) {
      // How `useQuery` subscribes: through `batchCalls`, so a change reaches
      // React on the notify flush, not when the cache changes.
      new QueryObserver(client, { queryKey: key, enabled: false }).subscribe(
        notifyManager.batchCalls(() => {
          seen.push(String(key[0]));
        }),
      );
    }
    flushes.length = 0;

    const order: string[] = [];
    jest.mocked(noteFeed).mockImplementation(() => {
      order.push('note');
    });
    const added = applyArrival(
      client,
      {
        feed: feed('b', ['two', 'one']),
        snapshots: [
          { queryKey: ['fetch-json', 'trends'], data: { t: 1 } },
          { queryKey: ['heatmap'], data: { h: 1 } },
        ],
      },
      { lastSeenAt: 0, alsoInFlush: () => order.push('report') },
    );

    expect(added.map((a) => a.slug)).toEqual(['two']);
    // Nothing has reached a subscriber yet, and everything waits on one flush.
    expect(seen).toEqual([]);
    expect(order).toEqual([]);
    expect(flushes).toHaveLength(1);
    flushes[0]?.();
    expect(order).toEqual(['note', 'report']);
    expect(seen.sort()).toEqual(['feed', 'fetch-json', 'heatmap']);
    expect(client.getQueryData(['fetch-json', 'trends'])).toEqual({ t: 1 });
  });

  it('leaves the note to useArticles while lastSeenAt is still loading', () => {
    notifyManager.setScheduler((cb) => cb());
    jest.mocked(noteFeed).mockClear();
    const client = new QueryClient();
    applyArrival(client, { feed: feed('c', ['x']), snapshots: [] }, { lastSeenAt: null });
    expect(noteFeed).not.toHaveBeenCalled();
    expect(client.getQueryData<FeedResponse>(FEED_QUERY_KEY)?.generated).toBe('c');
  });
});

it('does not apply an arrival completed before an erase, or a queued pre-erase note', async () => {
  const { cancelArrivals, fetchArrival } = jest.requireActual(
    '../lib/arrival',
  ) as typeof import('../lib/arrival');
  const { downloadFeed } = require('../lib/feed-source') as typeof import('../lib/feed-source');
  const { fetchAllSnapshots } =
    require('../lib/api-snapshots') as typeof import('../lib/api-snapshots');
  jest.mocked(downloadFeed).mockResolvedValue(feed('new', ['story']));
  jest.mocked(fetchAllSnapshots).mockResolvedValue([]);
  const client = new QueryClient();
  const arrival = await fetchArrival(client);
  cancelArrivals();
  applyArrival(client, arrival, { lastSeenAt: 0 });
  expect(client.getQueryData(FEED_QUERY_KEY)).toBeUndefined();

  const queued: (() => void)[] = [];
  notifyManager.setScheduler((callback) => {
    queued.push(callback);
  });
  jest.mocked(noteFeed).mockClear();
  applyArrival(client, { feed: feed('other', ['story']), snapshots: [] }, { lastSeenAt: 0 });
  cancelArrivals();
  client.clear();
  for (const callback of queued) callback();
  expect(noteFeed).not.toHaveBeenCalled();
  notifyManager.setScheduler((callback) => setTimeout(callback, 0));
});

it('shares an in-flight background build with a returning reader even if iOS then expires the task', async () => {
  const { fetchArrival } = jest.requireActual('../lib/arrival') as typeof import('../lib/arrival');
  const { downloadFeed } = require('../lib/feed-source') as typeof import('../lib/feed-source');
  jest.mocked(downloadFeed).mockClear().mockResolvedValue(feed('build', []));
  jest.mocked(fetchAllSnapshots).mockClear().mockResolvedValue([]);
  const client = new QueryClient();
  const background = new AbortController();
  const download = fetchArrival(client, 'build', background.signal);
  const foreground = fetchArrival(client, 'build');
  background.abort();
  expect(jest.mocked(downloadFeed).mock.calls[0]?.[0]?.signal?.aborted).toBe(false);
  expect(await foreground).toBe(await download);
  expect(downloadFeed).toHaveBeenCalledTimes(1);
  expect(fetchAllSnapshots).toHaveBeenCalledTimes(1);
});

it('an expired partial transfer cannot advance the feed file past its layers', async () => {
  const { fetchArrival } = jest.requireActual('../lib/arrival') as typeof import('../lib/arrival');
  const { downloadFeed, saveFeed } =
    require('../lib/feed-source') as typeof import('../lib/feed-source');
  jest.mocked(downloadFeed).mockResolvedValue(feed('partial', []));
  let finish!: () => void;
  jest.mocked(fetchAllSnapshots).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve([]);
      }),
  );
  jest.mocked(saveFeed).mockClear();
  const expiry = new AbortController();
  jest.mocked(syncWidget).mockClear();
  const pending = fetchArrival(new QueryClient(), 'partial', expiry.signal);
  await Promise.resolve();
  expect(saveFeed).not.toHaveBeenCalled();
  expect(syncWidget).toHaveBeenCalledWith(feed('partial', []));
  expiry.abort();
  finish();
  await expect(pending).rejects.toThrow('cancelled');
  expect(saveFeed).not.toHaveBeenCalled();
});

it('rejects a feed behind the advertised build before it can change the widget or disk cache', async () => {
  const { fetchArrival } = jest.requireActual<typeof import('../lib/arrival')>('../lib/arrival');
  const { downloadFeed, saveFeed } =
    require('../lib/feed-source') as typeof import('../lib/feed-source');
  jest.mocked(downloadFeed).mockResolvedValue(feed('2026-11-23T04:00:00Z', []));
  jest.mocked(fetchAllSnapshots).mockResolvedValue([]);
  jest.mocked(saveFeed).mockClear();
  await expect(fetchArrival(new QueryClient(), '2026-11-23T05:00:00Z')).rejects.toThrow(
    'advertised build',
  );
  expect(saveFeed).not.toHaveBeenCalled();
});

it('an older observer fetch cannot overwrite a layer delivered with a new feed', async () => {
  const client = new QueryClient();
  const key = ['heatmap'];
  const old = Promise.withResolvers<string>();
  const request = client.query({ queryKey: key, queryFn: () => old.promise }).catch(() => {});
  applyArrival(
    client,
    {
      feed: feed('2026-12-19T12:00:00Z', []),
      snapshots: [{ queryKey: key, data: 'fresh' }],
    },
    { lastSeenAt: null },
  );
  old.resolve('old');
  await request;
  expect(client.getQueryData(key)).toBe('fresh');
  expect(client.getQueryState(key)?.fetchStatus).toBe('idle');
  client.clear();
});

it('aborts in-flight retries when the local data is cleared', async () => {
  const client = new QueryClient();
  const layers = Promise.withResolvers<Awaited<ReturnType<typeof fetchAllSnapshots>>>();
  jest.mocked(fetchAllSnapshots).mockImplementationOnce(() => layers.promise);
  const retry = retryFailedSnapshots(client);
  const signal = jest.mocked(fetchAllSnapshots).mock.lastCall?.[2];
  cancelArrivals();
  expect(signal?.aborted).toBe(true);
  layers.resolve([{ queryKey: ['heatmap'], data: 'late' }]);
  await retry;
  expect(client.getQueryData(['heatmap'])).toBeUndefined();
});
