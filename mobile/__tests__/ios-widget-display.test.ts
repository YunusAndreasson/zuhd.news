import DailyBriefing from '../widgets/DailyBriefing.ios';
import LatestNews from '../widgets/LatestNews.ios';

jest.mock('expo-widgets', () => ({ createWidget: (_name: string, source: string) => source }));
jest.mock('@expo/ui/swift-ui', () => ({}));
jest.mock('@expo/ui/swift-ui/modifiers', () => ({}));

// Exercise the serialized layout with lightweight stand-ins for SwiftUI nodes.
function render(source: unknown, props: object, env: object) {
  const jsx = (type: string, attributes: object) => ({ type, ...attributes });
  const modifiers =
    'font lineLimit minimumScaleFactor allowsTightening foregroundStyle containerBackground widgetURL padding frame accessibilityLabel accessibilityElement privacySensitive background layoutPriority resizable aspectRatio clipped cornerRadius colorInvert'.split(
      ' ',
    );
  const globals = {
    _jsx: jsx,
    _jsxs: jsx,
    _jsxDEV: jsx,
    _Fragment: 'Fragment',
    ...Object.fromEntries(
      'Text Image Spacer VStack HStack Link'.split(' ').map((name) => [name, name]),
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
      image: 'map.png',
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
    expect(headlines).not.toMatch(/Second story|map.png/);
    const edition = render(DailyBriefing, briefing, env);
    expect(edition).toContain('"6"');
    expect(edition).toContain('"Listen"');
    expect(edition).not.toMatch(/chart.png|Market close|Listened|checkmark/);
  },
);

it('reserves the native play button for a playable edition and retains the title link', () => {
  const url = 'zuhd-news:///widget/briefing/2026-12-13/test';
  const props = { ...briefing, action: 'Daily briefing', cover: 'orbit.jpg', url };
  const home = render(DailyBriefing, props, { directPlayback: true });
  expect(home).toContain(url);
  expect(home).toContain('orbit.jpg');
  expect(home).not.toContain('play.circle.fill');
  expect(render(DailyBriefing, props, {})).toContain('play.circle.fill');
  expect(render(DailyBriefing, props, { widgetRenderingMode: 'vibrant' })).not.toContain(
    'orbit.jpg',
  );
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
