import type { Article, Category, GroupedArticles } from '@shared/types';
import { CancelledError, onlineManager } from '@tanstack/react-query';
import { type RefObject, useCallback, useEffect, useRef } from 'react';
import { API_BASE, CATEGORIES } from '../constants/theme';
import { ambiguousArticleSlugs } from '../lib/article-identity';
import { getSnapshot as getBookmarks } from '../lib/bookmark-store';
import { fetchJson, HttpError } from '../lib/fetchJson';
import { queryClient } from '../lib/query-client';
import { pruneStories, storyKey } from '../lib/story-cache';
import { articleFromStory, isStoryPayload } from '../lib/story-payload';
import { DAY_MS } from '../lib/time';

/** Resolve the exact requested story, including stories outside the feed. */
export function useStoryOpener(
  groupedRef: RefObject<GroupedArticles>,
  onOpen: (slug: string, article?: Article, category?: Category) => void,
  /** Handed the slug, so the reader can be offered the same open again, and
   *  whether the site has no such story (a 404), when again would not help. */
  onError: (slug: string, missing: boolean) => void,
  /** True while a story is being fetched over the network, for the screen to
   *  say so; false once it has opened, failed or been cancelled. */
  onWaiting?: (waiting: boolean) => void,
) {
  const request = useRef<{ slug: string } | null>(null);
  const cancel = useCallback(() => {
    const active = request.current;
    request.current = null;
    if (!active) return;
    onWaiting?.(false);
    void queryClient.cancelQueries({ queryKey: storyKey(active.slug), exact: true });
  }, [onWaiting]);
  useEffect(() => cancel, [cancel]);
  const open = useCallback(
    async (slug: string) => {
      if (request.current?.slug === slug) return;
      cancel();
      const grouped = groupedRef.current;
      if (!ambiguousArticleSlugs(grouped, slug).has(slug)) {
        for (const category of CATEGORIES) {
          const article = grouped[category].find((a) => a.slug === slug);
          if (article) {
            onOpen(slug, article, category);
            return;
          }
        }
        const saved = getBookmarks().find((b) => b.article.slug === slug);
        if (saved) {
          onOpen(slug, saved.article, saved.category);
          return;
        }
      }
      const active = { slug };
      request.current = active;
      const kept = queryClient.getQueryState(storyKey(slug))?.dataUpdatedAt;
      if (!kept || Date.now() - kept >= DAY_MS) onWaiting?.(true);
      try {
        const resolved = await queryClient.query({
          queryKey: storyKey(slug),
          staleTime: DAY_MS,
          retry: false,
          // A paused tap could open a story much later on reconnect. An
          // offline miss should offer Retry immediately, just like a timeout.
          networkMode: 'offlineFirst',
          queryFn: async ({ signal }) => {
            if (!onlineManager.isOnline()) throw new Error('Offline');
            const payload = await fetchJson(
              `${API_BASE}/api/story/${encodeURIComponent(slug)}.json`,
              isStoryPayload,
              { signal },
            );
            const story = payload.slug === slug && articleFromStory(payload);
            if (!story) throw new Error('Unexpected story');
            return story;
          },
        });
        if (request.current !== active) return;
        onOpen(slug, resolved.article, resolved.category);
      } catch (error) {
        if (request.current === active && !(error instanceof CancelledError))
          onError(slug, error instanceof HttpError && error.status === 404);
      } finally {
        if (request.current === active) {
          request.current = null;
          onWaiting?.(false);
        }
        pruneStories(queryClient);
      }
    },
    [cancel, groupedRef, onOpen, onError, onWaiting],
  );
  return { open, cancel };
}
