import type { Article, FeedResponse } from '@shared/types';
import { articleTime, formatTimeAgo } from '../lib/article-utils';
import {
  globePlaces,
  NEWS_STALE_AFTER,
  newsTimelineTimes,
  selectNewsWidget,
} from '../lib/news-widget';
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
  expect(layout(170, 228, 1).stories).toHaveLength(1);
  expect(layout(170, 228, 1).frame.tier).toBe('compact');
  expect(medium.frame.tier).toBe('standard');
  expect(medium.stories).toHaveLength(3);
  expect(layout(360, 480, 1).frame.tier).toBe('tall');
  expect(layout(360, 480, 1).stories).toHaveLength(6);
  expect(layout(720, 340, 1).frame.columns).toBe(2);
  expect(layout(360, 160, 2).stories.length).toBeLessThan(layout(360, 160, 1).stories.length);
  expect(medium.stories[0]?.metadata).toBe('Politics · 12m');
  expect(medium.stories[0]?.kicker).toBe('Politics · 12m');

  const configuration = { section: 'science', images: false, appearance: 'dark' } as const;
  const other = renderNewsModel(
    data,
    { configuration, colorScheme: 'light', timestamp: now },
    newsWidgetDesign,
  );
  expect(other.stories.map((story) => story.title)).toEqual(['science-0']);
  expect(other.stories[0]?.kicker).toBe('Science · 12m');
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
    const layout = renderNewsModel(
      data,
      { configuration: {}, widthDp: 360, heightDp: 480, timestamp: now },
      newsWidgetDesign,
    );
    expect(layout.stories.map((row) => row.published)).toEqual(stories.map(articleTime));
    expect(layout.stories.map((row) => row.ageLabel)).toEqual(['35m', '35m', '52m']);
    expect(stories.map((row) => formatTimeAgo(articleTime(row)))).toEqual([
      '35m ago',
      '35m ago',
      '52m ago',
    ]);
  } finally {
    jest.restoreAllMocks();
  }
});

it('draws the locator globe only where it has room, and never the retired map', () => {
  const props = selectNewsWidget(feed({ politics: [article('lead', now - 60_000)] }));
  const lead = props?.stories?.latest?.[0];
  if (!props || !lead) throw new Error('Expected a lead story');
  const seal = (widthDp: number, heightDp: number, fontScale = 1, images = true) =>
    renderNewsModel(
      props,
      { configuration: { images }, widthDp, heightDp, fontScale, timestamp: now },
      newsWidgetDesign,
    ).frame.seal;
  // A layout stored by an earlier version carried a dark square under `image`.
  (lead as { image?: string }).image = 'file:///widget-map.png';
  expect(seal(360, 160)).toBe(0);
  lead.art = 'file:///news-seal.png';
  expect(seal(360, 160)).toBe(52);
  expect(seal(360, 480)).toBe(72);
  expect(seal(720, 340)).toBe(128);
  // A tall column still has room for a standalone locator.
  expect(seal(170, 228)).toBeGreaterThanOrEqual(56);
  expect(seal(148, 110)).toBe(0);
  expect(seal(360, 160, 2)).toBe(0);
  expect(seal(360, 160, 1, false)).toBe(0);
  expect(
    renderNewsModel(
      props,
      { configuration: {}, widthDp: 360, heightDp: 160, isLuminanceReduced: true, timestamp: now },
      newsWidgetDesign,
    ).frame.seal,
  ).toBe(0);
});

it('says nothing about a failed refresh or a tunnel while the edition is current', () => {
  const props = selectNewsWidget(feed({ politics: [article('cached-lead', now - 60_000)] }));
  const env = { configuration: {}, widthDp: 170, heightDp: 228, timestamp: now + 60_000 };
  const model = (extra: object, at = env.timestamp) =>
    renderNewsModel({ ...props, ...extra }, { ...env, timestamp: at }, newsWidgetDesign);
  expect(model({}).status).toBe('');
  expect(model({ error: true }).status).toBe('');
  expect(model({ offline: true }).status).toBe('');
  expect(model({ offline: true }).stories[0]?.kicker).toBe('Politics · 2m');
  const later = now + NEWS_STALE_AFTER;
  expect(model({}, later).status).toBe('Updated 8h ago');
  expect(model({ offline: true }, later).status).toBe('Offline · 8h');
  // The stale edition stays on screen, and its status takes the kicker's place.
  expect(model({ offline: true }, later).stories[0]).toMatchObject({
    title: 'cached-lead',
    kicker: 'Offline · 8h',
  });
  expect(renderNewsModel({ offline: true }, env, newsWidgetDesign).empty).toBe(
    'Connect to load headlines',
  );
});

it('gives Arabic lines the taller pitch its fallback face needs', () => {
  const title = 'تستأنف القطارات رحلاتها بعد العاصفة';
  const env = { configuration: {}, widthDp: 170, heightDp: 228, timestamp: now };
  const frame = (props: ReturnType<typeof selectNewsWidget>, language?: string) =>
    renderNewsModel(props ?? {}, { ...env, language }, newsWidgetDesign).frame;
  const arabic = selectNewsWidget(feed({ politics: [{ ...article('arabic', now), title }] }));
  const latin = selectNewsWidget(feed({ politics: [article('latin', now)] }));
  expect(frame(arabic, 'ar').kickerHeight).toBeGreaterThan(frame(latin).kickerHeight);
  expect(frame(arabic, 'ar').leadText).toBeGreaterThan(frame(latin).leadText);
  expect(
    renderNewsModel(arabic ?? {}, { ...env, language: 'ar' }, newsWidgetDesign).stories[0]?.kicker,
  ).toContain('الآن');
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
  expect(roomy.frame.dekLines).toBeGreaterThan(0);
  expect(layout(112, 110).frame.dekLines).toBe(0);
  expect(layout(350, 160, 2).frame.dekLines).toBe(0);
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

it('publishes a dateline and a running day only when they are safe to print', () => {
  const story = (extra: Partial<Article>, slug: string) => ({ ...article(slug, now), ...extra });
  const result = selectNewsWidget(
    feed({
      politics: [
        story({ location: '  São Paulo ', threadDay: 4, threadArticleCount: 3 }, 'a'),
        story({ location: 'Xi’an', threadDay: 4, threadArticleCount: 1 }, 'b'),
        story({ location: '<b>Rome</b>', threadDay: 1, threadArticleCount: 5 }, 'c'),
        story({ location: 'x'.repeat(33), threadDay: 1000, threadArticleCount: 5 }, 'd'),
        story({ location: '12 Downing', threadDay: 2.5, threadArticleCount: 5 }, 'e'),
      ],
    }),
  );
  const rows = Object.fromEntries((result?.stories?.politics ?? []).map((row) => [row.title, row]));
  expect(rows.a).toMatchObject({ location: 'São Paulo', day: 4 });
  expect(rows.b).toMatchObject({ location: 'Xi’an' });
  for (const key of ['b', 'c', 'd', 'e']) expect(rows[key]).not.toHaveProperty('day');
  for (const key of ['c', 'd', 'e']) expect(rows[key]).not.toHaveProperty('location');
});

it('puts the dateline in the kicker and drops the middle before either end', () => {
  const lead = {
    ...article('lead', now - 2 * 3600_000),
    location: 'Buenos Aires',
    threadDay: 3,
    threadArticleCount: 4,
  };
  const props = selectNewsWidget(feed({ science: [lead] }));
  const kicker = (widthDp: number, heightDp: number, fontScale = 1) =>
    renderNewsModel(
      props ?? {},
      { configuration: {}, widthDp, heightDp, fontScale, timestamp: now },
      newsWidgetDesign,
    ).stories[0]?.kicker;
  expect(kicker(360, 160)).toBe('Science · Buenos Aires · Day 3 · 2h');
  expect(kicker(120, 160)).toBe('Science · 2h');
  // At the largest type a narrow widget names the section and nothing else.
  expect(kicker(170, 228, 2)).toBe('Science');
});

it('gathers the day’s places for the briefing globe, newest first and each once', () => {
  const at = (slug: string, [lng, lat]: [number, number]) => ({
    ...article(slug, now),
    lng,
    lat,
  });
  const props = selectNewsWidget(
    feed({
      politics: [at('a', [-74.01, 40.7]), at('b', [-73.6, 40.9])],
      science: [at('c', [114.06, 22.54])],
    }),
  );
  const places = globePlaces(props ?? undefined);
  expect(places).toContainEqual([-74, 41]);
  expect(places).toContainEqual([114, 23]);
  expect(places).toHaveLength(2);
  expect(globePlaces()).toEqual([]);
});

describe('at every size, text size and script', () => {
  const titles = [
    'Rates held',
    'Myeloma Gets Cure Definition After Five Years Treatment',
    'تستأنف القطارات رحلاتها بعد العاصفة التي ضربت الساحل',
  ];
  const dek = 'Miami — Myeloma now has a cure definition: five years treatment-free.';
  it.each(titles)('never allots more than the widget holds: %s', (title) => {
    const items = Array.from({ length: 6 }, (_, i) => ({
      ...article(`story-${i}`, now - i * 60_000),
      title,
      sentences: [dek],
      location: 'Miami',
    }));
    const props = selectNewsWidget(feed({ science: items }));
    if (!props?.stories?.latest?.[0]) throw new Error('Expected news');
    props.stories.latest[0].art = 'file:///seal.png';
    for (const widthDp of [110, 148, 170, 234, 235, 321, 360, 480, 715])
      for (const heightDp of [56, 110, 148, 170, 228, 259, 260, 324, 382, 480])
        for (const fontScale of [0.82, 1, 1.3, 1.41, 1.85, 3.12])
          for (const language of ['en', 'ar']) {
            const { frame, stories } = renderNewsModel(
              props,
              { configuration: {}, widthDp, heightDp, fontScale, language, timestamp: now },
              newsWidgetDesign,
            );
            const [first, ...rows] = stories;
            const at = JSON.stringify({ widthDp, heightDp, fontScale, language });
            expect([at, first?.height]).toEqual([at, expect.any(Number)]);
            const leadHeight = first?.height ?? 0;
            const list = rows.reduce(
              (sum, row, index) =>
                sum + row.height + (frame.columns === 2 && !index ? 0 : 2 * frame.rowPad + 1),
              0,
            );
            for (const value of [frame.avail, frame.column, frame.leadWidth, frame.rowWidth])
              expect([at, value > 0]).toEqual([at, true]);
            for (const value of [leadHeight, list, frame.spare, frame.seal, frame.dekLines])
              expect([at, value >= 0]).toEqual([at, true]);
            for (const story of stories) expect([at, story.lines >= 1]).toEqual([at, true]);
            expect([at, leadHeight <= frame.avail]).toEqual([at, true]);
            expect([at, (frame.columns === 2 ? list : leadHeight + list) <= frame.avail]).toEqual([
              at,
              true,
            ]);
            if (frame.seal && frame.columns === 1)
              expect([
                at,
                frame.compact
                  ? frame.kickerHeight + 10 + frame.seal + 10 + leadHeight - frame.kickerHeight <=
                    frame.avail
                  : frame.seal <= leadHeight,
              ]).toEqual([at, true]);
          }
  });
});

it('keeps the same headline measure with or without a square globe', () => {
  const props = selectNewsWidget(
    feed({ economy: [{ ...article('hormuz', now), title: 'Supertanker Burns in Hormuz' }] }),
  );
  const lead = props?.stories?.latest?.[0];
  if (!props || !lead) throw new Error('Expected a lead story');
  const layout = (size: number, images = true) =>
    renderNewsModel(
      props,
      {
        widthDp: size,
        heightDp: size,
        configuration: { images },
        timestamp: now,
      },
      newsWidgetDesign,
    );
  expect(layout(148).frame.backdrop).toBe(0);
  lead.art = 'file:///news-seal.png';
  for (const size of [148, 170, 186]) {
    const plain = layout(size, false);
    const illustrated = layout(size);
    expect(plain.frame.backdrop).toBe(0);
    expect(illustrated.frame).toEqual({
      ...plain.frame,
      backdrop: Math.round(size * 0.8),
      seal: 0,
    });
    expect(illustrated.stories).toEqual(plain.stories);
  }
});
