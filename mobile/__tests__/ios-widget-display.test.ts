import AndroidBriefing from '../widgets/DailyBriefing.android';
import AndroidNews from '../widgets/LatestNews.android';
import DailyBriefing from '../widgets/DailyBriefing.ios';
import LatestNews from '../widgets/LatestNews.ios';

jest.mock('expo-widgets', () => ({ createWidget: (_name: string, source: string) => source }));
jest.mock('@expo/ui/jetpack-compose', () => ({}));
jest.mock('@expo/ui/jetpack-compose/modifiers', () => ({}));
jest.mock('@expo/ui/swift-ui', () => ({}));
jest.mock('@expo/ui/swift-ui/modifiers', () => ({}));

// Exercise the serialized layout with lightweight stand-ins for SwiftUI and Compose nodes.
function render(source: unknown, props: object, env: object) {
  const jsx = (type: string, attributes: object) => ({ type, ...attributes });
  const modifiers =
    'font lineLimit minimumScaleFactor allowsTightening foregroundStyle containerBackground widgetURL padding frame accessibilityLabel accessibilityElement privacySensitive background layoutPriority resizable aspectRatio clipped cornerRadius kerning monospacedDigit renderingMode opacity fillMaxSize fillMaxWidth width height'.split(
      ' ',
    );
  const globals = {
    _jsx: jsx,
    _jsxs: jsx,
    _jsxDEV: jsx,
    _Fragment: 'Fragment',
    ...Object.fromEntries(
      'Text Image Spacer VStack ZStack HStack Link Box Column Row'
        .split(' ')
        .map((name) => [name, name]),
    ),
    ...Object.fromEntries(modifiers.map((name) => [name, (value: unknown) => ({ name, value })])),
  };
  const layout = new Function(...Object.keys(globals), `return (${source})`)(
    ...Object.values(globals),
  );
  return JSON.stringify(layout(props, { widgetFamily: 'systemMedium', ...env }));
}

const news = {
  stories: {
    latest: ['Lead', 'Second story'].map((title) => ({
      title,
      url: `app://${title}`,
      category: 'science',
      published: 0,
      art: 'seal.png',
    })),
  },
};
const briefing = {
  date: '13 Dec',
  subject: 'Market close',
  chartLight: 'chart.png',
  action: 'Listened',
  publicAction: 'Daily briefing',
  playable: true,
  minutes: '6 min',
};

it('retains the normal news list and market chart and protects compact listening state', () => {
  expect(render(LatestNews, news, {})).toContain('Second story');
  expect(render(LatestNews, news, {})).toContain('seal.png');
  // Tinted and clear Home Screens take the accent group from the kicker and the globe.
  expect(render(LatestNews, news, { widgetRenderingMode: 'accented' })).toContain(
    'widgetAccentable',
  );
  expect(render(LatestNews, news, {})).not.toContain('widgetAccentable');
  for (const widgetFamily of ['systemSmall', 'systemLarge', 'systemExtraLarge'])
    expect(render(LatestNews, news, { widgetFamily })).toContain('app://Lead');
  const large = render(
    DailyBriefing,
    { ...briefing, weekday: 'Sunday', longDate: '13 December' },
    {
      widgetFamily: 'systemLarge',
      heightDp: 354,
      widthDp: 338,
      timestamp: 1000,
      headlines: {
        generated: 0,
        stories: ['One', 'Two'].map((title) => ({ title, url: `app://${title}`, published: 0 })),
      },
    },
  );
  expect(large).toMatch(/Sunday.*13 December.*Market close.*app:\/\/One.*app:\/\/Two/);
  expect(render(DailyBriefing, briefing, {})).toContain('chart.png');
  expect(render(DailyBriefing, briefing, { widgetFamily: 'systemSmall' })).toContain(
    '"name":"privacySensitive","value":true',
  );
});
it.each([{ levelOfDetail: 'simplified' }, { isLuminanceReduced: true }])(
  'reduces clutter and keeps public actions in %j',
  (env) => {
    const headlines = render(LatestNews, news, env);
    expect(headlines).toContain('app://Lead');
    expect(headlines).not.toMatch(/Second story|seal.png/);
    const edition = render(DailyBriefing, briefing, env);
    expect(edition).toContain('6 min');
    expect(edition).toContain('"Listen"');
    expect(edition).not.toMatch(/chart.png|Market close|Listened|checkmark/);
  },
);

it('reserves the native play button for a playable edition and retains the title link', () => {
  const url = 'zuhd-news:///widget/briefing/2026-12-13/test';
  const props = { ...briefing, action: 'Daily briefing', globe: 'globe.png', url };
  const home = render(DailyBriefing, props, { directPlayback: true });
  expect(home).toContain(url);
  // The day's news on a globe, as a mask the widget inks: never a photograph.
  expect(home).toMatch(
    /"uiImage":"globe\.png","modifiers":\[\{"name":"resizable"\},\{"name":"renderingMode","value":"template"\}/,
  );
  expect(home).not.toContain('play.circle.fill');
  expect(render(DailyBriefing, props, {})).toContain('play.circle.fill');
  // A tinted Home Screen takes the globe into its accent group.
  expect(render(DailyBriefing, props, { widgetRenderingMode: 'accented' })).toMatch(
    /globe\.png.*widgetAccentable/,
  );
  expect(render(DailyBriefing, props, { levelOfDetail: 'simplified' })).not.toContain('globe.png');
});

describe.each(['accessoryInline', 'accessoryCircular', 'accessoryRectangular'])(
  '%s briefing',
  (widgetFamily) => {
    const env = { widgetFamily, widgetRenderingMode: 'vibrant' };
    const url = `zuhd-news:///widget/briefing/2026-12-13/${'a'.repeat(64)}`;
    const props = {
      ...briefing,
      shortDate: '13 Dec',
      url,
      publicLabel: 'Daily briefing. Open and play.',
      privateLabel: 'Listened',
    };
    it('identifies news audio and opens the exact edition without exposing listening state', () => {
      const result = render(DailyBriefing, props, env);
      expect(result).toContain(url);
      expect(result.match(/widgetURL/g)).toHaveLength(1);
      expect(result).toContain('Open and play.');
      expect(result).not.toMatch(/Listened|Audio saved|chart.png/);
      if (widgetFamily === 'accessoryCircular') {
        expect(result).toContain('play.circle.fill');
        expect(result).toContain('News');
      } else {
        expect(result).toContain('Play news briefing');
        expect(result).toContain('13 Dec · 6 min');
      }
    });
    it('never offers playback for an unavailable edition, loading state or example', () => {
      const pending = render(
        DailyBriefing,
        {
          ...props,
          playable: false,
          publicAction: 'Audio pending',
          publicLabel: 'Open saved edition.',
          url: url.replace('/briefing/', '/edition/'),
        },
        env,
      );
      expect(pending).toContain('/widget/edition/');
      expect(pending).toContain(widgetFamily === 'accessoryCircular' ? 'clock' : 'Audio pending');
      const example = render(DailyBriefing, { example: true, playable: true }, env);
      expect(example).not.toContain('widgetURL');
      for (const result of [pending, example, render(DailyBriefing, { loading: true }, env)])
        expect(result).not.toMatch(/play.circle.fill|Play news briefing/);
    });
  },
);

it('layers the locator under a small headline without losing the story link', () => {
  const env = { widgetFamily: 'systemSmall' };
  const small = render(LatestNews, news, env);
  expect(small).toMatch(/ZStack.*app:\/\/Lead.*seal.png.*opacity.*VStack.*Lead/);
  for (const setting of [
    { configuration: { images: false } },
    { largeText: true },
    { levelOfDetail: 'simplified' },
  ])
    expect(render(LatestNews, news, { ...env, ...setting })).not.toContain('seal.png');
});

it('keeps the square news globe when a refreshed lead has no cached locator', () => {
  const env = { widgetFamily: 'systemSmall', brandMark: 'file:///App/zuhd-widget-mark.png' };
  const missing = { stories: { latest: [{ ...news.stories.latest[0], art: undefined }] } };
  expect(render(LatestNews, missing, env)).toContain('file:///App/widget-earth.png');
  expect(render(LatestNews, news, env)).toContain('seal.png');
  expect(render(LatestNews, missing, { ...env, largeText: true })).not.toContain('widget-earth');
});

it('renders a globe at the minimum Android launcher size and respects the image setting', () => {
  const props = { stories: { latest: [{ ...news.stories.latest[0], art: undefined }] } };
  const env = { widgetFamily: undefined, widthDp: 112, heightDp: 110, editWidgetId: 1 };
  expect(render(AndroidNews, props, env)).toContain('zuhd_widget_earth');
  expect(render(AndroidNews, news, env)).toContain('seal.png');
  expect(render(AndroidNews, news, { ...env, configuration: { images: false } })).not.toContain(
    'seal.png',
  );
});

it.each([AndroidBriefing, DailyBriefing])(
  'expires tall briefing headlines at the same time on both platforms',
  (source) => {
    const env = {
      widgetFamily: source === AndroidBriefing ? undefined : 'systemLarge',
      widthDp: 360,
      heightDp: 420,
      headlines: { generated: 1000, stories: news.stories.latest },
    };
    expect(render(source, briefing, { ...env, timestamp: 1000 + 86_399_999 })).toContain(
      'app://Lead',
    );
    expect(render(source, briefing, { ...env, timestamp: 1000 + 86_400_000 })).not.toContain(
      'app://Lead',
    );
  },
);
