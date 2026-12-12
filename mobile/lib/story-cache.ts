import { hashKey, type QueryClient } from '@tanstack/react-query';
import type { PersistedClient } from '@tanstack/react-query-persist-client';
import { DAY_MS } from './time';
import { isArticle, isCategory } from './validate';

const LIMIT = 30;
const prefix = ['story'] as const;
export const storyKey = (slug: string) => [...prefix, slug] as const;

type Entry = { state: { dataUpdatedAt: number } };

// An unrelated feed refresh advances the timestamp of the entire persisted
// client. Each story must still expire relative to its own download.
function retained<T extends Entry>(entries: T[]) {
  const now = Date.now();
  return new Set(
    entries
      .filter(({ state }) => state.dataUpdatedAt <= now && state.dataUpdatedAt > now - DAY_MS)
      .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)
      .slice(0, LIMIT),
  );
}

export function pruneStories(client: QueryClient) {
  const cache = client.getQueryCache();
  const stories = cache.findAll({ queryKey: prefix, fetchStatus: 'idle' });
  const keep = retained(stories);
  for (const story of stories) {
    if (!keep.has(story)) cache.remove(story);
  }
}

export function limitStoryCache(client: PersistedClient, restoring: boolean): PersistedClient {
  const { clientState } = client;
  const stories = clientState.queries.filter((q) => q.queryKey?.[0] === prefix[0]);
  if (!stories.length) return client;
  const keep = retained(
    stories.filter(({ queryKey, queryHash, state }) => {
      if (!restoring) return true;
      const story = state.data;
      return (
        state.status === 'success' &&
        !!story &&
        typeof story === 'object' &&
        'category' in story &&
        isCategory(story.category) &&
        'article' in story &&
        isArticle(story.article) &&
        story.article.sentences.length > 0 &&
        queryKey.length === 2 &&
        queryKey[1] === story.article.slug &&
        queryHash === hashKey(storyKey(story.article.slug))
      );
    }),
  );
  const queries = clientState.queries.filter((q) => q.queryKey?.[0] !== prefix[0] || keep.has(q));
  return { ...client, clientState: { ...clientState, queries } };
}
