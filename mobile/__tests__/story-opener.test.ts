import type { GroupedArticles } from '@shared/types';
import { act, renderHook } from '@testing-library/react';
import { dehydrate, hydrate, onlineManager } from '@tanstack/react-query';
import { queryClient } from '../lib/query-client';
import { storyKey } from '../lib/story-cache';
import { DAY_MS } from '../lib/time';
import { useStoryOpener } from '../hooks/useStoryOpener';
import { fetchJson, HttpError } from '../lib/fetchJson';
import { articleFromStory } from '../lib/story-payload';

jest.mock('../lib/query-client', () => ({
  queryClient: new (jest.requireActual('@tanstack/react-query').QueryClient)(),
}));
jest.mock('../lib/fetchJson', () => ({
  ...jest.requireActual('../lib/fetchJson'),
  fetchJson: jest.fn(),
}));
jest.mock('../lib/bookmark-store', () => ({ getSnapshot: () => [] }));
const fetchStory = jest.mocked(fetchJson);
const grouped = { current: { politics: [], economy: [], science: [], tech: [] } };
const payload = (slug: string) => ({
  slug,
  title: slug,
  category: 'science',
  date: '2026-09-27',
  bodyHtml: '<p>The exact story.</p>',
  location: null,
});
beforeEach(() => {
  jest.clearAllMocks();
  queryClient.clear();
  onlineManager.setOnline(true);
});
afterEach(() => onlineManager.setOnline(true));

it('fetches and opens the notification article absent from the cached feed', async () => {
  fetchStory.mockResolvedValue(payload('notified-story'));
  const open = jest.fn();
  const error = jest.fn();
  const { result } = renderHook(() => useStoryOpener(grouped, open, error));
  await act(() => result.current.open('notified-story'));
  expect(fetchStory).toHaveBeenCalledWith(
    expect.stringContaining('/api/story/notified-story.json'),
    expect.any(Function),
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  );
  expect(open).toHaveBeenCalledWith(
    'notified-story',
    expect.objectContaining({ slug: 'notified-story', sentences: ['The exact story.'] }),
    'science',
  );
  expect(error).not.toHaveBeenCalled();
});

it('does not open a different article returned by the endpoint', async () => {
  fetchStory.mockResolvedValue(payload('wrong-story'));
  const open = jest.fn();
  const error = jest.fn();
  const { result } = renderHook(() => useStoryOpener(grouped, open, error));
  await act(() => result.current.open('requested-story'));
  expect(open).not.toHaveBeenCalled();
  expect(error).toHaveBeenCalledTimes(1);
  expect(error).toHaveBeenCalledWith('requested-story', false);
});

it('keeps the latest tap when an older request finishes afterwards', async () => {
  let finish!: (value: unknown) => void;
  fetchStory.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  fetchStory.mockResolvedValueOnce(payload('second'));
  const open = jest.fn();
  const error = jest.fn();
  const { result } = renderHook(() => useStoryOpener(grouped, open, error));
  const first = result.current.open('first');
  await act(() => result.current.open('second'));
  expect(fetchStory.mock.calls[0]?.[2]?.signal?.aborted).toBe(true);
  await act(async () => {
    finish(payload('first'));
    await first;
  });
  expect(open).toHaveBeenCalledTimes(1);
  expect(open).toHaveBeenCalledWith(
    'second',
    expect.objectContaining({ slug: 'second' }),
    'science',
  );
});

it('reports a fetch failure instead of opening an unrelated story', async () => {
  fetchStory.mockRejectedValue(new Error('offline'));
  const open = jest.fn();
  const error = jest.fn();
  const { result } = renderHook(() => useStoryOpener(grouped, open, error));
  await act(() => result.current.open('requested-story'));
  expect(open).not.toHaveBeenCalled();
  expect(error).toHaveBeenCalledTimes(1);
  expect(error).toHaveBeenCalledWith('requested-story', false);
});

it('resolves a colliding URL from one authoritative article instead of the first feed row', async () => {
  const slug = 'same-link';
  const known = articleFromStory({ ...payload(slug), location: 'Lagos' });
  if (!known) throw new Error('Invalid fixture');
  const collision: GroupedArticles = {
    politics: [{ ...known.article, lat: 6.52, lng: 3.38 }],
    economy: [],
    science: [{ ...known.article, title: 'From Sapporo', location: 'Sapporo', lat: 43.06 }],
    tech: [],
  };
  const official = {
    ...payload(slug),
    title: 'The Lagos report',
    location: 'Lagos',
    bodyHtml: '<p>Nine executives were wanted in Lagos.</p>',
  };
  fetchStory.mockResolvedValue(official);
  const open = jest.fn();
  const error = jest.fn();
  const { result } = renderHook(() => useStoryOpener({ current: collision }, open, error));
  await act(() => result.current.open(slug));
  expect(fetchStory).toHaveBeenCalledTimes(1);
  expect(open).toHaveBeenCalledWith(
    slug,
    expect.objectContaining({
      slug,
      title: official.title,
      location: official.location,
      lat: null,
      lng: null,
      sentences: ['Nine executives were wanted in Lagos.'],
    }),
    'science',
  );
  expect(error).not.toHaveBeenCalled();
});

// The site writes no file for a story without a place, and none for a slug
// since removed: trying again cannot open either.
it('reports a story the site has no file for as missing', async () => {
  fetchStory.mockRejectedValue(new HttpError(404));
  const open = jest.fn();
  const error = jest.fn();
  const { result } = renderHook(() => useStoryOpener(grouped, open, error));
  await act(() => result.current.open('placeless-story'));
  expect(open).not.toHaveBeenCalled();
  expect(error).toHaveBeenCalledWith('placeless-story', true);
});

it('shares a double tap and opens the persisted story offline after a restart', async () => {
  fetchStory.mockResolvedValue(payload('outside'));
  const open = jest.fn();
  const error = jest.fn();
  const { result } = renderHook(() => useStoryOpener(grouped, open, error));
  await act(async () => {
    await Promise.all([result.current.open('outside'), result.current.open('outside')]);
  });
  expect(open).toHaveBeenCalledTimes(1);
  const saved = dehydrate(queryClient);
  queryClient.clear();
  hydrate(queryClient, saved);
  onlineManager.setOnline(false);
  await act(() => result.current.open('outside'));
  expect(open).toHaveBeenCalledTimes(2);
  expect(fetchStory).toHaveBeenCalledTimes(1);
  expect(error).not.toHaveBeenCalled();
});

it('expires each story independently and never opens a paused tap on reconnect', async () => {
  queryClient.setQueryData(storyKey('older'), articleFromStory(payload('older')), {
    updatedAt: Date.now() - DAY_MS,
  });
  onlineManager.setOnline(false);
  const open = jest.fn();
  const error = jest.fn();
  const { result } = renderHook(() => useStoryOpener(grouped, open, error));
  await act(() => result.current.open('older'));
  expect(error).toHaveBeenCalledWith('older', false);
  expect(fetchStory).not.toHaveBeenCalled();
  onlineManager.setOnline(true);
  expect(open).not.toHaveBeenCalled();
  fetchStory.mockResolvedValue(payload('older'));
  await act(() => result.current.open('older'));
  expect(open).toHaveBeenCalledTimes(1);
});

it('evicts the oldest download when a 31st story opens', async () => {
  for (let i = 0; i < 30; i++) {
    queryClient.setQueryData(storyKey(String(i)), articleFromStory(payload(String(i))), {
      updatedAt: Date.now() - 100 + i,
    });
  }
  fetchStory.mockResolvedValue(payload('latest'));
  const { result } = renderHook(() => useStoryOpener(grouped, jest.fn(), jest.fn()));
  await act(() => result.current.open('latest'));
  expect(queryClient.getQueryData(storyKey('0'))).toBeUndefined();
  expect(queryClient.getQueryData(storyKey('latest'))).toEqual(articleFromStory(payload('latest')));
  expect(queryClient.getQueryCache().getAll()).toHaveLength(30);
});

it('says it is fetching until the reader moves on to something else', async () => {
  let finish!: (value: unknown) => void;
  fetchStory.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const open = jest.fn();
  const error = jest.fn();
  const waiting = jest.fn();
  const { result } = renderHook(() => useStoryOpener(grouped, open, error, waiting));
  const pending = result.current.open('first');
  expect(waiting.mock.calls).toEqual([[true]]);
  result.current.cancel();
  expect(waiting.mock.calls).toEqual([[true], [false]]);
  expect(fetchStory.mock.calls[0]?.[2]?.signal?.aborted).toBe(true);
  await act(async () => {
    finish(payload('first'));
    await pending;
  });
  expect(open).not.toHaveBeenCalled();
  expect(error).not.toHaveBeenCalled();
});

it.each(['opens', 'fails'])('stops saying so once the story %s', async (outcome) => {
  if (outcome === 'opens') fetchStory.mockResolvedValue(payload('slow'));
  else fetchStory.mockRejectedValue(new Error('timeout'));
  const waiting = jest.fn();
  const { result } = renderHook(() => useStoryOpener(grouped, jest.fn(), jest.fn(), waiting));
  await act(() => result.current.open('slow'));
  expect(waiting.mock.calls).toEqual([[true], [false]]);
});

it('says nothing for a story it already holds', async () => {
  queryClient.setQueryData(storyKey('held'), articleFromStory(payload('held')));
  const waiting = jest.fn();
  const open = jest.fn();
  const { result } = renderHook(() => useStoryOpener(grouped, open, jest.fn(), waiting));
  await act(() => result.current.open('held'));
  expect(open).toHaveBeenCalledTimes(1);
  expect(waiting).not.toHaveBeenCalledWith(true);
});
