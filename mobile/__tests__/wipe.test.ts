let mockFiles: Map<string, string>;
let mockKv: Map<string, string>;
let mockSecure: Map<string, string>;

jest.mock('expo-file-system', () => {
  class MockFile {
    path: string;
    constructor(dir: string, name: string) {
      this.path = `${dir}/${name}`;
    }
    get exists() {
      return mockFiles.has(this.path);
    }
    get name() {
      return this.path.slice(this.path.lastIndexOf('/') + 1);
    }
    get uri() {
      return `file://${this.path}`;
    }
    textSync() {
      const value = mockFiles.get(this.path);
      if (value == null) throw new Error(`missing file ${this.path}`);
      return value;
    }
    text() {
      return Promise.resolve(mockFiles.get(this.path) ?? '');
    }
    write(value: string) {
      mockFiles.set(this.path, value);
    }
    delete() {
      if (this.path === '/cache/briefing-locked.mp3') throw new Error('locked');
      mockFiles.delete(this.path);
    }
  }
  // `cache` is a directory too: the erase lists it for the briefing's audio.
  const cache = Object.assign(new String('/cache'), {
    list: () =>
      [...mockFiles.keys()]
        .filter((path) => path.startsWith('/cache/'))
        .map((path) => new MockFile('/cache', path.slice('/cache/'.length))),
  });
  return { Paths: { document: '/doc', cache }, File: MockFile };
});

jest.mock('expo-sqlite/kv-store', () => ({
  __esModule: true,
  default: {
    getItemSync: jest.fn((key: string) => mockKv.get(key) ?? null),
    setItemSync: jest.fn((key: string, value: string) => {
      mockKv.set(key, value);
    }),
    getItem: jest.fn((key: string) => Promise.resolve(mockKv.get(key) ?? null)),
    setItem: jest.fn((key: string, value: string) => {
      mockKv.set(key, value);
      return Promise.resolve();
    }),
    multiSet: jest.fn(async (pairs: [string, string][]) => {
      for (const [key, value] of pairs) mockKv.set(key, value);
    }),
    multiRemove: jest.fn(async (keys: string[]) => {
      for (const key of keys) mockKv.delete(key);
    }),
    removeItemSync: jest.fn((key: string) => mockKv.delete(key)),
    removeItem: jest.fn((key: string) => {
      mockKv.delete(key);
      return Promise.resolve();
    }),
  },
}));

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn((key: string) => Promise.resolve(mockSecure.get(key) ?? null)),
  setItemAsync: jest.fn((key: string, value: string) => {
    mockSecure.set(key, value);
    return Promise.resolve();
  }),
  deleteItemAsync: jest.fn((key: string) => {
    mockSecure.delete(key);
    return Promise.resolve();
  }),
}));

jest.mock('expo-notifications', () => ({
  getPermissionsAsync: jest.fn(() => Promise.resolve({ status: 'undetermined' })),
}));

// query-client.ts wires RN focus/network state at import; neither has a jsdom
// implementation. The real QueryClient is kept — the erase path has to prove it
// actually empties the cache, not that it called a spy.
jest.mock('expo-network', () => ({
  addNetworkStateListener: jest.fn(() => ({ remove: jest.fn() })),
  getNetworkStateAsync: jest.fn(() => Promise.resolve({ isConnected: true })),
}));

jest.mock('expo-store-review', () => ({
  hasAction: jest.fn(() => Promise.resolve(false)),
  requestReview: jest.fn(() => Promise.resolve()),
}));

// Mixpanel, in the order the erase reached it.
const mockAnalyticsCalls: string[] = [];
jest.mock('../lib/analytics', () => ({
  analytics: {
    track: async (event: string) => {
      mockAnalyticsCalls.push(event);
    },
    reset: async () => {
      mockAnalyticsCalls.push('reset');
    },
  },
}));

import Storage from 'expo-sqlite/kv-store';
import type { Article, Category } from '@shared/types';
import { dehydrate, QueryClient } from '@tanstack/react-query';
import { API_SNAPSHOTS } from '../lib/api-snapshots';
import { getSnapshot as getBookmarks, toggle as toggleBookmark } from '../lib/bookmark-store';
import { getSnapshot as getDataUsage, recordBytes } from '../lib/data-usage';
import { immediatePersister, persister, queryClient } from '../lib/query-client';
import { getLastSeenAt } from '../lib/storage';
import { eraseLocalData } from '../lib/wipe';

const article = (slug: string): Article => ({
  slug,
  title: 'T',
  date: '2026-07-25',
  addedAt: 1,
  source: null,
  sourceUrl: null,
  sources: [],
  concepts: [],
  eventCoverage: null,
  location: null,
  lat: null,
  lng: null,
  sentences: ['One.'],
});

beforeEach(() => {
  mockFiles = new Map();
  mockKv = new Map();
  mockSecure = new Map();
});

describe('eraseLocalData', () => {
  it('waits for the exclusive briefing transaction before deleting the other keys', async () => {
    let finish!: () => void;
    const transaction = new Promise<void>((resolve) => {
      finish = resolve;
    });
    jest.mocked(Storage.multiRemove).mockImplementationOnce(() => transaction);
    jest.mocked(Storage.multiRemove).mockClear();
    const erase = eraseLocalData();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const overlappingDeletes = jest
      .mocked(Storage.multiRemove)
      .mock.calls.filter(([keys]) => keys.includes('zuhd_review_count')).length;
    finish();
    await erase;
    expect(overlappingDeletes).toBe(0);
    expect(Storage.multiRemove).toHaveBeenCalledWith(expect.arrayContaining(['zuhd_review_count']));
  });

  it.each([
    ['zuhd_review_count', 'zuhd_review_count'],
    ['zuhd_lastSeenAt', 'zuhd_last_seen'],
  ])('cannot migrate %s back to SQLite after erasure', async (legacyKey, activeKey) => {
    await jest.isolateModulesAsync(async () => {
      const secure = require('expo-secure-store') as typeof import('expo-secure-store');
      const review = require('../lib/store-review') as typeof import('../lib/store-review');
      const storage = require('../lib/storage') as typeof import('../lib/storage');
      const wipe = require('../lib/wipe') as typeof import('../lib/wipe');
      let finishRead!: (value: string) => void;
      const legacyValue = new Promise<string>((resolve) => {
        finishRead = resolve;
      });
      jest
        .mocked(secure.getItemAsync)
        .mockImplementationOnce(async (key) => (key === legacyKey ? legacyValue : null));
      const read =
        legacyKey === 'zuhd_review_count' ? review.recordStorySwipe() : storage.getLastSeenAt();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(secure.getItemAsync).toHaveBeenCalledWith(legacyKey);
      const erase = wipe.eraseLocalData();
      await new Promise((resolve) => setTimeout(resolve, 0));
      finishRead('19');
      await Promise.all([read, erase]);
      expect(mockKv.has(activeKey)).toBe(false);
    });
  });

  it('clears every kind of stored state it promises to', async () => {
    // Something of each kind: a bookmark, the persisted keys, a cached feed
    // file, a live query, and a non-zero data meter.
    toggleBookmark(article('a'), 'politics' as Category);
    mockKv.set('zuhd_card_history_v1', '{"outlook:event":"x"}');
    mockKv.set('zuhd_last_seen', '123');
    mockKv.set('zuhd_briefing_pos', '42');
    mockKv.set('zuhd_briefing_date', '2026-07-25');
    mockKv.set('zuhd_review_count', '19');
    mockKv.set('zuhd_review_prompted', '1700000000');
    mockKv.set('REACT_QUERY_OFFLINE_CACHE', '{"clientState":{}}');
    mockKv.set('REACT_QUERY_LAUNCH_HEAT', '{"clientState":{}}');
    mockKv.set('zuhd_firsts_v1', '["read"]');
    mockFiles.set('/cache/zuhd-feed.json', '{"generated":"x"}');
    mockFiles.set('/cache/briefing-https%3A%2F%2Fzuhd.news%2Fa.mp3', 'audio');
    mockFiles.set('/cache/briefing-1-1.part', 'half');
    queryClient.setQueryData(['feed'], { generated: 'x' });
    recordBytes(4096);

    expect(getBookmarks()).toHaveLength(1);
    expect(getDataUsage()).toBe(4096);

    await eraseLocalData();

    expect(getBookmarks()).toEqual([]);
    expect(getDataUsage()).toBe(0);
    expect(queryClient.getQueryData(['feed'])).toBeUndefined();
    expect(mockFiles.has('/cache/zuhd-feed.json')).toBe(false);
    // The briefing's audio, finished or not: about 4 MB a recording.
    expect([...mockFiles.keys()].filter((p) => p.startsWith('/cache/briefing-'))).toEqual([]);
    for (const key of [
      'zuhd_last_seen',
      'zuhd_briefing_pos',
      'zuhd_briefing_date',
      'zuhd_review_count',
      'zuhd_review_prompted',
      'REACT_QUERY_OFFLINE_CACHE',
      'REACT_QUERY_LAUNCH_HEAT',
      'zuhd_card_history_v1',
      'zuhd_firsts_v1',
    ]) {
      expect(mockKv.has(key)).toBe(false);
    }
  });

  it('says so under the old anonymous id, then starts a new one', async () => {
    mockAnalyticsCalls.length = 0;
    await eraseLocalData();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mockAnalyticsCalls).toEqual(['Local Data Erased', 'reset']);
  });

  // The privacy page promises the erase gives usage events a new random ID; a
  // kept install_id would join the old one to the new. The record of what the
  // install sent once stays, so an erased install is never counted again.
  it('replaces install_id before the reset, and keeps the once-per-install record', async () => {
    const old = '3f2c1d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
    const record = '{"version":1,"kind":"new","firstOpenSent":true}';
    mockKv.set('zuhd_install_id_v1', old);
    mockKv.set('zuhd_install_v1', record);
    await eraseLocalData();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mockKv.get('zuhd_install_id_v1')).toMatch(/^[0-9a-f-]{36}$/);
    expect(mockKv.get('zuhd_install_id_v1')).not.toBe(old);
    expect(mockKv.get('zuhd_install_v1')).toBe(record);
  });

  // The erase copy promises display settings survive. Wiping someone's text
  // size because they asked about privacy would be a hostile reading of the
  // request, so it's pinned here rather than left to a future refactor.
  it('leaves display preferences and the notification choice alone', async () => {
    mockKv.set('zuhd_preferences_v2', '{"fontSize":"large","appearance":"light"}');
    mockKv.set('zuhd_notif_asked', '1');

    await eraseLocalData();

    expect(mockKv.get('zuhd_preferences_v2')).toBe('{"fontSize":"large","appearance":"light"}');
    expect(mockKv.get('zuhd_notif_asked')).toBe('1');
  });

  it('erases what older builds left behind, so the next launch cannot move it back', async () => {
    // Migrated by an older build and never deleted: the erase emptied the kv
    // store, and the next launch's migration moved these straight back.
    mockFiles.set('/doc/zuhd-last-seen', '1751970000000');
    mockFiles.set('/doc/zuhd-bookmarks.json', '[]');
    mockFiles.set('/doc/zuhd-onboarding.json', '{}');
    mockFiles.set('/cache/query-cache.json', '{}');
    for (const key of [
      'zuhd_lastSeenAt',
      'zuhd_review_count',
      'zuhd_review_prompted',
      'zuhd_briefing_pos',
      'zuhd_briefing_date',
    ]) {
      mockSecure.set(key, '42');
    }
    // What the erase promises to leave: the notification prompt's history
    // and the display preferences.
    mockSecure.set('zuhd_notif_asked', '1');
    mockSecure.set('zuhd_preferences', '{}');

    await eraseLocalData();

    expect([...mockFiles.keys()]).toEqual([]);
    expect([...mockSecure.keys()].sort()).toEqual(['zuhd_notif_asked', 'zuhd_preferences']);
    await expect(getLastSeenAt()).resolves.toBe(0);
  });

  it('is safe to run twice', async () => {
    await eraseLocalData();
    await expect(eraseLocalData()).resolves.toBeUndefined();
    expect(getBookmarks()).toEqual([]);
  });
});

it('rejects when a required asynchronous deletion fails', async () => {
  jest.mocked(Storage.multiRemove).mockRejectedValueOnce(new Error('disk unavailable'));
  await expect(eraseLocalData()).rejects.toThrow('disk unavailable');
});

it('drops an invalid restored snapshot while keeping the feed and valid snapshots', async () => {
  const cache = new QueryClient();
  const trends = { fetchedAt: '2026-11-24', asOf: '2026-11-24', indicators: [] };
  const feed = { generated: '2026-11-24', categories: {}, briefing: null };
  const restore = async (snapshot: unknown) => {
    cache.setQueryData(['feed'], feed);
    cache.setQueryData(API_SNAPSHOTS.trends.queryKey, snapshot);
    await immediatePersister.persistClient({
      timestamp: Date.now(),
      buster: 'b',
      clientState: dehydrate(cache),
    });
    return (await immediatePersister.restoreClient())?.clientState.queries.map(
      (query) => query.state.data,
    );
  };
  try {
    expect(await restore({ snapshot: { ...trends, indicators: {} }, etag: 'bad' })).toEqual([feed]);
    expect(await restore(trends)).toEqual([feed, trends]);
    const tagged = { snapshot: trends, etag: 'good' };
    expect(await restore(tagged)).toEqual([feed, tagged]);
  } finally {
    cache.clear();
  }
});

it('rejects when clearing a synchronous store fails', async () => {
  mockAnalyticsCalls.length = 0;
  jest.mocked(Storage.setItemSync).mockImplementationOnce(() => {
    throw new Error('disk full');
  });
  await expect(eraseLocalData()).rejects.toThrow('Could not erase all local data');
  expect(mockAnalyticsCalls).not.toContain('reset');
});

it('orders background persistence behind an active save and discards delayed writes on erase', async () => {
  jest.useFakeTimers();
  try {
    const client = (timestamp: number) => ({
      timestamp,
      buster: 'b',
      clientState: { queries: [], mutations: [] },
    });
    const key = 'REACT_QUERY_OFFLINE_CACHE';
    let complete!: () => void;
    jest.mocked(Storage.multiSet).mockImplementationOnce(async (pairs) => {
      await new Promise<void>((resolve) => {
        complete = resolve;
      });
      for (const [key, value] of pairs) mockKv.set(key, value);
    });
    const first = immediatePersister.persistClient(client(1));
    await Promise.resolve();
    persister.persistClient(client(2));
    const completed = immediatePersister.persistClient(client(3));
    expect(mockKv.has(key)).toBe(false);
    expect(mockKv.has('REACT_QUERY_LAUNCH_HEAT')).toBe(false);
    complete();
    await Promise.all([first, completed]);
    await jest.advanceTimersByTimeAsync(1000);
    expect(mockKv.get(key)).toBe(JSON.stringify(client(3)));
    persister.persistClient(client(4));
    await eraseLocalData();
    await jest.advanceTimersByTimeAsync(1000);
    expect(mockKv.has(key)).toBe(false);
    expect(mockKv.has('REACT_QUERY_LAUNCH_HEAT')).toBe(false);
  } finally {
    jest.useRealTimers();
  }
});

it('closes the erase boundary before the old first session can follow the rotated identity', async () => {
  await jest.isolateModulesAsync(async () => {
    const { checkpoint } = jest.requireActual<typeof import('../lib/publisher-session')>(
      '../lib/publisher-session',
    );
    const { eraseLocalData: erase } =
      jest.requireActual<typeof import('../lib/wipe')>('../lib/wipe');
    mockAnalyticsCalls.length = 0;
    checkpoint(true, true, 1000);
    expect(mockAnalyticsCalls).toEqual(['First Session Checkpoint']);
    await erase();
    mockAnalyticsCalls.length = 0;
    checkpoint(false, false, 2000);
    checkpoint(true, true, 400000);
    expect(mockAnalyticsCalls).toEqual([]);
  });
});

it('reports failed audio erasure after completing the other deletions', async () => {
  mockFiles.set('/cache/briefing-locked.mp3', '');
  mockFiles.set('/cache/briefing-other.mp3', '');
  mockKv.set('zuhd_review_count', '3');
  await expect(eraseLocalData()).rejects.toThrow('Could not erase all briefing audio');
  expect(mockFiles.has('/cache/briefing-other.mp3')).toBe(false);
  expect(mockKv.has('zuhd_review_count')).toBe(false);
});
