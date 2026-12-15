import type { Article, FeedResponse } from '@shared/types';
import { articleTime, formatTimeAgo } from '../lib/article-utils';
import { NEWS_STALE_AFTER, newsTimelineTimes, selectNewsWidget } from '../lib/news-widget';
import { newsLayoutModel, newsWidgetDesign } from '../lib/news-widget-layout';
import options from '../widgets/news-options.json';

const renderNewsModel =
  typeof newsLayoutModel === 'function'
    ? newsLayoutModel
    : (new Function(`return (${newsLayoutModel})`)() as typeof newsLayoutModel);

const generated = '2026-11-25T10:00:00Z';
const now = Date.parse(generated);
const article = (slug: string, publishedAt: number, addedAt = now): Article => ({
  slug,
  title: slug,
  date: '2026-11-25',
  publishedAt,
  addedAt,
  sources: [],
  source: null,
  sourceUrl: null,
  concepts: [],
  eventCoverage: null,
  location: null,
  lat: null,
  lng: null,
  sentences: [],
});
const feed = (categories: FeedResponse['categories']): FeedResponse => ({
  generated,
  briefing: null,
  categories,
});
it('selects newest by publication, removes duplicate links and caps each section separately', () => {
  const first = { ...article('first', now - 100), lng: 0, lat: 6.5 };
  const result = selectNewsWidget(
    feed({
      science: [article('older', now - 2_000), first],
      economy: [
        first,
        ...Array.from({ length: 8 }, (_, i) => article(`market-${i}`, now - 200 - i)),
      ],
      tech: [article('empty', Number.NaN), { ...first, slug: '../bad' }],
    }),
  );
  expect(result?.stories?.latest?.map((row) => row.title)).toEqual([
    'first',
    'market-0',
    'market-1',
    'market-2',
    'market-3',
    'market-4',
  ]);
  expect(result?.stories?.science?.[0]).toMatchObject({
    place: [0, 6.5],
    url: 'zuhd-news:///a/first',
  });
  expect(result?.stories?.tech).toEqual([]);
});

it('supports every platform configuration choice, including sections with an empty feed', () => {
  const result = selectNewsWidget(feed({}));
  for (const { value } of options.section.values) expect(result?.stories).toHaveProperty(value, []);
  expect(options.images.default).toBe(true);
  expect(options.appearance.values.map(({ value }) => value)).toEqual(['system', 'light', 'dark']);
});

it('does not publish a widget link for two different articles sharing a slug', () => {
  const first = { ...article('same-link', now - 60_000), title: 'Report from Lagos', lat: 6.52 };
  const second = { ...first, title: 'Report from Sapporo', lat: 43.06, publishedAt: now };
  const result = selectNewsWidget(feed({ politics: [first], science: [second] }));
  expect(result?.stories?.latest).toEqual([]);
  expect(result?.stories?.politics).toEqual([]);
  expect(result?.stories?.science).toEqual([]);
});

it('schedules the stale boundary once and skips times that already passed', () => {
  const fresh = newsTimelineTimes(now + 5 * 60_000, now);
  expect(fresh[0]).toBe(now + 5 * 60_000);
  expect(fresh[1]).toBe(now + 15 * 60_000);
  expect(fresh.filter((time) => time === now + NEWS_STALE_AFTER)).toHaveLength(1);
  expect(fresh.slice().sort((a, b) => a - b)).toEqual(fresh);
  expect(newsTimelineTimes(now + NEWS_STALE_AFTER, now)[0]).toBe(now + NEWS_STALE_AFTER);
  expect(newsTimelineTimes(now)).toEqual([now]);
});

it('uses each instance’s settings and stays readable as space and text size change', () => {
  const data = selectNewsWidget(
    feed({
      politics: Array.from({ length: 6 }, (_, i) =>
        article(`politics-${i}`, now - 12 * 60_000 - i),
      ),
      science: [article('science-0', now - 12 * 60_000)],
    }),
  );
  if (!data) throw new Error('Expected a headline snapshot');
  const layout = (widthDp: number, heightDp: number, fontScale: number) =>
    renderNewsModel(
      data,
      { configuration: {}, widthDp, heightDp, fontScale, timestamp: now },
      newsWidgetDesign,
    );
  const medium = layout(360, 228, 1);
  expect(layout(170, 228, 1).android.count).toBe(1);
  expect(medium.android.count).toBe(3);
  expect(layout(360, 480, 1).android.count).toBe(6);
  expect(layout(360, 228, 2).android.count).toBeLessThan(medium.android.count);
  expect(medium.stories[0]?.metadata).toBe('Politics · 12 min');
  expect(layout(170, 228, 2).android.splitMetadata).toBe(true);
  expect(layout(170, 228, 2).stories[0]?.ageLabel).toBe('12 min');

  const configuration = { section: 'science', images: false, appearance: 'dark' } as const;
  const other = renderNewsModel(
    data,
    { configuration, colorScheme: 'light', timestamp: now },
    newsWidgetDesign,
  );
  expect(other.stories.map((story) => story.title)).toEqual(['science-0']);
  expect(other.colors).toBe(newsWidgetDesign.ink.dark);
  expect(other.maps).toBe(false);
  expect(medium.stories[0]?.title).toBe('politics-0');
});

it('uses the story list’s publication clock for both a batch and a separate story', () => {
  jest.spyOn(Date, 'now').mockReturnValue(now);
  try {
    const stories = [
      article('lead', now - 35 * 60_000 - 2_000),
      article('same-edition', now - 35 * 60_000 - 12_000),
      article('earlier', now - 52 * 60_000),
    ];
    const data = selectNewsWidget(feed({ politics: stories }));
    if (!data) throw new Error('Expected a headline snapshot');
    const layout = renderNewsModel(data, { configuration: {}, timestamp: now }, newsWidgetDesign);
    expect(layout.stories.map((row) => row.published)).toEqual(stories.map(articleTime));
    expect(layout.stories.map((row) => row.ageLabel)).toEqual(['35 min', '35 min', '52 min']);
    expect(stories.map((row) => formatTimeAgo(articleTime(row)))).toEqual([
      '35m ago',
      '35m ago',
      '52m ago',
    ]);
  } finally {
    jest.restoreAllMocks();
  }
});

it('gives the compact lead the full width and reserves three lines before adding a map', () => {
  const props = selectNewsWidget(feed({ politics: [article('lead', now - 60_000)] }));
  const lead = props?.stories?.latest?.[0];
  if (!props || !lead) throw new Error('Expected a lead story');
  lead.image = 'file:///widget-map.png';
  const layout = (heightDp: number, fontScale: number, images = true) =>
    renderNewsModel(
      props,
      { configuration: { images }, widthDp: 170, heightDp, fontScale, timestamp: now },
      newsWidgetDesign,
    ).android;
  const compact = layout(228, 1);
  expect(compact.compactHeadline).toBeGreaterThan(newsWidgetDesign.size.lead);
  expect(compact.compactMap).toBeGreaterThan(0);
  const textHeight = compact.lead - compact.compactMap - newsWidgetDesign.space.sm;
  expect(
    compact.lines(textHeight, compact.compactHeadline, true, lead.title),
  ).toBeGreaterThanOrEqual(3);
  expect(layout(228, 1.3).compactMap).toBeGreaterThan(0);
  expect(layout(112, 1).compactMap).toBe(0);
  expect(layout(228, 2).compactMap).toBe(0);
  expect(layout(228, 1, false).compactMap).toBe(0);
  delete lead.image;
  expect(layout(228, 1).compactMap).toBe(0);
});

it('reserves a separate compact status row and retains the cached lead offline', () => {
  const props = selectNewsWidget(feed({ politics: [article('cached-lead', now - 60_000)] }));
  const env = { configuration: {}, widthDp: 170, heightDp: 228, timestamp: now };
  const online = renderNewsModel(props ?? {}, env, newsWidgetDesign);
  const offline = renderNewsModel({ ...props, offline: true }, env, newsWidgetDesign);
  expect(offline.status).toBe('Offline');
  expect(offline.android.statusHeight).toBeGreaterThan(0);
  expect(offline.android.lead + offline.android.statusHeight).toBe(online.android.lead);
  expect(offline.stories[0]?.title).toBe('cached-lead');
});

it('reserves the taller Arabic fallback lines before adding a compact map', () => {
  const title = 'تستأنف القطارات رحلاتها بعد العاصفة';
  const props = selectNewsWidget(feed({ politics: [{ ...article('arabic', now), title }] }));
  const lead = props?.stories?.latest?.[0];
  if (!props || !lead) throw new Error('Expected a lead story');
  lead.image = 'file:///widget-map.png';
  const { android } = renderNewsModel(
    props,
    { configuration: {}, widthDp: 170, heightDp: 228, language: 'ar', timestamp: now },
    newsWidgetDesign,
  );
  expect(android.compactMap).toBe(0);
  expect(android.hasMetadata(android.lead, android.compactHeadline, title)).toBe(true);
  expect(android.lines(android.lead, android.compactHeadline, true, title)).toBe(3);
});

it('uses a complete, plain opening fact only when it fits the selected widget', () => {
  const opening = 'Berlin — [Germany](country:DE) eased **AI** rules for public services.';
  const item = { ...article('news', now), sentences: [opening, 'Second sentence.'] };
  const props = selectNewsWidget(feed({ tech: [item] }));
  if (!props) throw new Error('Expected news');
  const layout = (widthDp: number, heightDp: number, fontScale = 1) =>
    renderNewsModel(
      props,
      { configuration: { section: 'tech' }, widthDp, heightDp, fontScale, timestamp: now },
      newsWidgetDesign,
    );
  const roomy = layout(350, 160);
  expect(roomy.stories[0]?.summary).toBe('Berlin — Germany eased AI rules for public services.');
  expect(roomy.android.showSummary).toBe(true);
  expect(layout(112, 110).android.showSummary).toBe(false);
  expect(layout(350, 160, 2).android.showSummary).toBe(false);
  expect(roomy.stories[0]?.url).toBe('zuhd-news:///a/news');
});

it.each(['news', 'x'.repeat(121), '<b>unsafe</b>', ''])(
  'keeps the headline fallback for %s',
  (opening) => {
    const props = selectNewsWidget(
      feed({ tech: [{ ...article('news', now), sentences: [opening] }] }),
    );
    expect(props?.stories?.latest?.[0]?.summary).toBeUndefined();
  },
);

it('labels the edition time separately from the age of the story', () => {
  const props = selectNewsWidget(feed({ politics: [article('lead', now - 3600_000)] }));
  const env = { configuration: {}, timestamp: now + 60_000 };
  const fresh = renderNewsModel(props ?? {}, env, newsWidgetDesign);
  expect(fresh.heading).toMatch(/^Updated \d\d:\d\d$/);
  expect(fresh.stories[0]?.ageLabel).toBe('1h');
  expect(renderNewsModel({ ...props, error: true }, env, newsWidgetDesign).status).toBe(
    'Saved · 1 min',
  );
  expect(
    renderNewsModel(props ?? {}, { ...env, language: 'ar' }, newsWidgetDesign).heading,
  ).toContain('تحديث');
});
