import { BottomSheetTextInput } from '@expo/ui/community/bottom-sheet';
import type { Article, Category, GroupedArticles } from '@shared/types';
import {
  type RefObject,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { type FlatList, Pressable, StyleSheet, type TextInputInstance, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import { IS_ANDROID } from '../constants/platform';
import {
  CATEGORIES,
  HIT_SLOP,
  LAYOUT,
  PRESSED_STYLE,
  SPACING,
  VARIANT_CAP,
} from '../constants/theme';
import type { useSwipeBackGesture } from '../hooks/useSwipeBack';
import { useTheme } from '../hooks/useTheme';
import { announce } from '../lib/announce';
import { articleTime } from '../lib/article-utils';
import { type Bookmark, getSnapshot, subscribe } from '../lib/bookmark-store';
import { buildSearchIndex, plainText, type SearchDoc, type SearchNote } from '../lib/search';
import { ArticleRow } from './ArticleRow';
import { EmptyState } from './EmptyState';
import { ListIntro, listStyles } from './ListRow';
import { Icon } from './primitives';
import { SheetFlatList } from './SheetContent';

interface SearchResult extends Article {
  category: Category;
  /** Why it is here, when its title does not say (`lib/search.ts`). */
  note?: SearchNote;
}

/** Search local copies once per slug. The feed has the latest edits to a saved story. */
function searchDocs(grouped: GroupedArticles, bookmarks: Bookmark[]): SearchDoc<SearchResult>[] {
  const docs: SearchDoc<SearchResult>[] = [];
  const seen = new Set<string>();
  function add(article: Article, category: Category) {
    if (seen.has(article.slug)) return;
    seen.add(article.slug);
    docs.push({
      item: { ...article, category },
      time: articleTime(article),
      title: article.title,
      place: article.location ?? '',
      topics: article.concepts,
      body: article.sentences.map(plainText),
    });
  }
  for (const category of CATEGORIES) {
    for (const article of grouped[category]) add(article, category);
  }
  for (const { article, category } of bookmarks) add(article, category);
  return docs;
}

export interface SearchPosition {
  query: string;
  offset: number;
  slug: string;
  index: number;
}

interface SheetSearchPageProps {
  positionRef: RefObject<SearchPosition | null>;
  backGesture: ReturnType<typeof useSwipeBackGesture>;
  grouped: GroupedArticles;
  bottomInset: number;
  /** The words searched for, held by the menu so they outlive this page. */
  query: string;
  onQueryChange: (query: string) => void;
  onSelectArticle: (slug: string, category: Category) => void;
}

export function SheetSearchPage({
  grouped,
  bottomInset,
  query,
  positionRef,
  backGesture,
  onQueryChange: setQuery,
  onSelectArticle,
}: SheetSearchPageProps) {
  const { colors, textVariants, resolvedAppearance } = useTheme();
  const deferredQuery = useDeferredValue(query.trim());
  const inputRef = useRef<TextInputInstance>(null);

  const bookmarks = useSyncExternalStore(subscribe, getSnapshot);
  // Leave the opening transition and keyboard free of indexing work.
  const searching = deferredQuery.length > 0;
  const searchIndex = useMemo(
    () => (searching ? buildSearchIndex(searchDocs(grouped, bookmarks)) : null),
    [grouped, bookmarks, searching],
  );
  const results = useMemo(
    () =>
      searchIndex
        ?.search(deferredQuery)
        .map((hit): SearchResult => ({ ...hit.item, note: hit.note })) ?? [],
    [searchIndex, deferredQuery],
  );

  const resultCount = results.length;
  useEffect(() => {
    if (!deferredQuery) return;
    // A different query deserves feedback even when its count is unchanged,
    // including the first search returning zero matches.
    const timer = setTimeout(() => {
      // Queued: it follows the letters VoiceOver is still echoing.
      announce(
        resultCount === 0 ? 'No results' : `${resultCount} result${resultCount === 1 ? '' : 's'}`,
        { queue: true },
      );
    }, 300);
    return () => clearTimeout(timer);
  }, [deferredQuery, resultCount]);

  // The keyboard comes up for a search still to be typed. Reopened on one
  // already made, the page is its results: a keyboard there covered half of
  // them, for a reader who came back to pick the next.
  const [startedEmpty] = useState(() => query.length === 0);
  useEffect(() => {
    if (!startedEmpty) return;
    const h = setTimeout(() => inputRef.current?.focus(), 50);
    return () => clearTimeout(h);
  }, [startedEmpty]);

  const list = useRef<FlatList<SearchResult>>(null);
  const viewport = useRef(0);
  const offset = useRef(0);
  const pending = useRef<SearchPosition | null>(null);
  const previousQuery = useRef(deferredQuery);
  useLayoutEffect(() => {
    if (previousQuery.current !== deferredQuery) {
      previousQuery.current = deferredQuery;
      positionRef.current = null;
      offset.current = 0;
      pending.current = null;
      list.current?.scrollToOffset({ offset: 0, animated: false });
    } else {
      const saved = positionRef.current;
      pending.current = saved?.query === deferredQuery ? saved : null;
    }
  }, [deferredQuery, positionRef]);

  const select = useCallback(
    (slug: string, category: Category) => {
      positionRef.current = {
        query: deferredQuery,
        offset: offset.current,
        slug,
        index: results.findIndex((row) => row.slug === slug),
      };
      onSelectArticle(slug, category);
    },
    [positionRef, deferredQuery, results, onSelectArticle],
  );

  // Variable-height rows are measured in batches. Move through the measured
  // content until the saved offset is reachable, yielding to a drag at once.
  const restore = useCallback(
    (_width: number, height: number) => {
      const saved = pending.current;
      if (!saved || !list.current) return;
      if (results[saved.index]?.slug !== saved.slug) {
        const index = results.findIndex((row) => row.slug === saved.slug);
        pending.current = null;
        if (index >= 0) list.current.scrollToIndex({ index, animated: false, viewPosition: 0.5 });
        return;
      }
      list.current.scrollToOffset({ offset: saved.offset, animated: false });
      if (viewport.current > 0 && height >= saved.offset + viewport.current) pending.current = null;
    },
    [results],
  );

  const renderItem = useCallback(
    ({ item, index }: { item: SearchResult; index: number }) => (
      <ArticleRow
        slug={item.slug}
        title={item.title}
        time={articleTime(item)}
        category={item.category}
        location={item.location}
        note={item.note}
        first={index === 0}
        onPress={select}
      />
    ),
    [select],
  );

  const keyExtractor = useCallback((item: SearchResult) => item.slug, []);

  const showAndroidClear = IS_ANDROID && query.length > 0;

  return (
    <>
      <View style={[styles.inputRow, { borderBottomColor: colors.rule }]}>
        <Icon name="search" tone="secondary" />
        <BottomSheetTextInput
          ref={inputRef}
          value={query}
          onChangeText={setQuery}
          placeholder="recent and saved stories"
          placeholderTextColor={colors.textSecondary}
          // Default caret is iOS system blue — the one off-brand pixel in a
          // monochrome-plus-gold app. Tint it to the single brand accent.
          selectionColor={colors.dome}
          // A TextInput is not the `Text` primitive, so it takes the body's
          // cap by hand, and grows in height with it; no line height, which
          // on iOS shifts a field's text and caret off centre.
          style={[styles.input, textVariants.body, styles.inputLine]}
          maxFontSizeMultiplier={VARIANT_CAP.body}
          accessibilityRole="search"
          accessibilityLabel="Search stories"
          accessibilityHint="Filter recent and saved stories by title, topic or place"
          autoCorrect={false}
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          returnKeyType="search"
          clearButtonMode="while-editing"
          textContentType="none"
          enablesReturnKeyAutomatically
          // Match the iOS keyboard chrome to the app theme — a light keyboard
          // over the dark search sheet is the giveaway that breaks the illusion.
          keyboardAppearance={resolvedAppearance}
        />
        {showAndroidClear && (
          <Pressable
            onPress={() => setQuery('')}
            hitSlop={HIT_SLOP}
            style={({ pressed }) => [styles.clearButton, pressed && PRESSED_STYLE]}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
          >
            <Icon name="close-circle" tone="secondary" />
          </Pressable>
        )}
      </View>

      <GestureDetector gesture={backGesture}>
        <View style={styles.results}>
          {deferredQuery.length === 0 ? null : results.length === 0 ? (
            <View style={styles.emptyFill}>
              <EmptyState message="no matching stories" />
            </View>
          ) : (
            <SheetFlatList
              ref={list}
              data={results}
              initialNumToRender={8}
              maxToRenderPerBatch={5}
              windowSize={5}
              onLayout={(event) => {
                viewport.current = event.nativeEvent.layout.height;
              }}
              onContentSizeChange={restore}
              onScrollBeginDrag={() => {
                pending.current = null;
              }}
              onScroll={(event) => {
                offset.current = Math.max(0, event.nativeEvent.contentOffset.y);
              }}
              onScrollToIndexFailed={({ index, averageItemLength }) => {
                pending.current = positionRef.current;
                list.current?.scrollToOffset({
                  offset: index * averageItemLength,
                  animated: false,
                });
              }}
              renderItem={renderItem}
              keyExtractor={keyExtractor}
              bottomInset={bottomInset}
              contentContainerStyle={listStyles.content}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              // iOS: the last results sit behind the keyboard in the fixed-height
              // menu. Android lifts the sheet over it (`useKeyboardTop`).
              automaticallyAdjustKeyboardInsets
              ListHeaderComponent={
                <ListIntro
                  note={`${results.length} ${results.length === 1 ? 'story' : 'stories'}`}
                  style={styles.resultCount}
                />
              }
            />
          )}
        </View>
      </GestureDetector>
    </>
  );
}

const styles = StyleSheet.create({
  results: { flex: 1 },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.screenPadding,
    paddingBottom: SPACING.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  input: {
    flex: 1,
    minHeight: LAYOUT.inputHeight,
    padding: 0,
  },
  inputLine: { lineHeight: undefined },
  clearButton: {
    // Spacing before the clear button comes from the row `gap`.
    paddingLeft: 0,
  },
  // `flexShrink`, not `flex`. Every sheet is content-sized now, so the box
  // these sit in has an auto height with a `maxHeight` cap — and `flex: 1`
  // carries `flexBasis: 0`, which measures to nothing in an auto-height column
  // and collapses the list to zero. `flexShrink: 1` fits the list to the cap
  // when the results overflow it and is inert when they don't.
  emptyFill: {
    flexShrink: 1,
  },
  resultCount: {
    paddingTop: SPACING.md,
  },
});
