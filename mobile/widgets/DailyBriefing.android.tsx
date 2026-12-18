import { Box, Column, getMaterialColors, Image, Row, Spacer, Text } from '@expo/ui/jetpack-compose';
import {
  background,
  fillMaxSize,
  fillMaxWidth,
  height,
  padding,
  width,
} from '@expo/ui/jetpack-compose/modifiers';
import type { briefingFrame } from '../lib/briefing-widget-layout';
import type { WidgetFace } from '../lib/daily-widget';
import {
  type BriefingEnvironment,
  type briefingWidgetDesign,
  dailyBriefingWidget,
} from './daily-briefing-layout';

function DailyBriefing(
  p: WidgetFace,
  env: BriefingEnvironment,
  d: typeof briefingWidgetDesign,
  frame: typeof briefingFrame,
) {
  'widget';
  const w = env.widthDp ?? 156;
  const h = env.heightDp ?? 156;
  const scale = Math.max(1, Math.min(2, env.fontScale ?? 1));
  const dark = env.colorScheme === 'dark';
  const palette = p.wallpaper ? getMaterialColors({ scheme: dark ? 'dark' : 'light' }) : undefined;
  const ink = dark ? d.dark : d.light;
  const fg = palette?.onSurface ?? ink.textEmphasis;
  type Ink = 'textEmphasis' | 'textSecondary' | 'accent';
  // Paper colours are sent as a day and a night pair: the launcher picks, so
  // a change of theme needs no new render. Wallpaper colours come resolved.
  const pair = (role: Ink | 'widgetPaper' | 'rule') =>
    palette ? {} : { light: d.light[role], dark: d.dark[role] };
  const tint = (role: Ink) => (palette ? [] : [{ $type: 'newsWidgetTint', ...pair(role) }]);
  const surface = (role: 'widgetPaper' | 'rule') =>
    palette
      ? background(role === 'rule' ? palette.outline : palette.surface)
      : { $type: 'newsWidgetBackground', ...pair(role) };
  const arabic = env.language === 'ar';
  type Role = 'kicker' | 'headline' | 'body' | 'figure' | 'trailing';
  // Each role is a native text layout with its own face, tracking and digits.
  // A launcher sets a TextView in its own face. A text that states its width
  // is typeset by the provider in Source Sans instead.
  const txt = (
    value: string,
    fontSize: number,
    role: Role,
    measure: number,
    tone: Ink = 'textEmphasis',
    lines = 1,
  ) => {
    const strong = role !== 'body' && role !== 'trailing';
    return (
      <Text
        color={palette?.onSurface ?? ink[tone]}
        style={{ fontSize, fontWeight: strong ? 'bold' : 'normal' }}
        maxLines={lines}
        modifiers={[
          { $type: 'newsWidgetText', role, strong, width: Math.floor(measure), ...pair(tone) },
        ]}
      >
        {value}
      </Text>
    );
  };
  if (!p.date) {
    const title = arabic ? 'الموجز اليومي' : 'Daily briefing';
    const status = p.loading
      ? arabic
        ? 'جارٍ البحث عن الموجز'
        : 'Checking for briefing'
      : arabic
        ? 'لا يوجد موجز بعد'
        : 'No edition yet';
    const inset = w < 235 ? 14 : d.space.md;
    return (
      <Column modifiers={[fillMaxSize(), surface('widgetPaper'), padding(inset, 14, inset, 8)]}>
        <Row verticalAlignment="center">
          <Image
            source={{ uri: 'zuhd_widget_mark' }}
            tint={fg}
            modifiers={[width(d.type.mark), height(d.type.mark), ...tint('textEmphasis')]}
          />
          <Spacer modifiers={[width(6)]} />
          {txt(title, d.type.kicker, 'kicker', w - 2 * inset - d.type.mark - 6, 'textSecondary')}
        </Row>
        <Spacer modifiers={[height(d.space.sm)]} />
        {txt(status, d.type.row, 'headline', w - 2 * inset, 'textEmphasis', 3)}
      </Column>
    );
  }
  const chart = palette ? p.chartMono : dark ? p.chartDark : p.chartLight;
  const cover = p.globe;
  const now = Date.now();
  const stories =
    typeof env.headlines?.generated === 'number' && now - env.headlines.generated < 86_400_000
      ? (env.headlines.stories ?? [])
          .filter((story) => story?.title && story.url)
          .slice(0, 3)
          // The feed types a straight apostrophe. Print sets a curved one.
          .map((story) => ({
            ...story,
            title: story.title.replace(/(\p{L})'(?=\p{L}|\s|$)/gu, '$1’'),
          }))
      : [];
  const f = frame(w, h, scale, !!p.subject, !!cover, stories.length);
  const inner = w - 2 * f.inset;
  const name = 'Daily briefing';
  const day = p.shortDate ?? p.date;
  const dated = [p.weekdayShort, day].filter(Boolean).join(' ');
  const action =
    p.playable && (!p.action || p.action === 'Daily briefing')
      ? 'Listen'
      : (p.action ?? 'Open edition');
  const direct = p.playable && p.url && !p.example;
  const listen = p.playable && (action === 'Listen' || action === 'Listened');
  const label = f.compact && listen && p.minutes ? p.minutes : action;
  const time = !f.compact && scale <= 1.45 && p.minutes ? Math.ceil(72 * scale) : 0;
  const rule = () => <Spacer modifiers={[fillMaxWidth(), height(1), surface('rule')]} />;
  const kickerLine = (room: number, trailing?: string, showMark = true) => {
    const markWidth = showMark ? d.type.mark + 6 : 0;
    const side = trailing ? Math.ceil(78 * scale) : 0;
    return (
      <Row verticalAlignment="center" modifiers={[height(f.kicker)]}>
        {showMark ? (
          <>
            <Image
              source={{ uri: 'zuhd_widget_mark' }}
              tint={fg}
              modifiers={[width(d.type.mark), height(d.type.mark), ...tint('textEmphasis')]}
            />
            <Spacer modifiers={[width(6)]} />
          </>
        ) : null}
        <Box modifiers={[width(room - markWidth - side)]}>
          {txt(name, d.type.kicker, 'kicker', room - markWidth - side, 'textSecondary')}
        </Box>
        {trailing ? (
          <Box modifiers={[width(side)]}>
            {txt(trailing, d.type.meta, 'trailing', side, 'textSecondary')}
          </Box>
        ) : null}
      </Row>
    );
  };
  // The edition at the size the frame found room for.
  const edition = (room: number, showMark = true) => (
    <Column modifiers={[width(room)]}>
      {f.level < 2 ? (
        <>
          {kickerLine(room, undefined, showMark)}
          <Spacer modifiers={[height(f.gap)]} />
        </>
      ) : null}
      {f.level === 0 ? (
        <>
          {txt(p.weekday ?? dated, f.heroSize, 'headline', room)}
          {p.weekday ? txt(p.longDate ?? day ?? '', 15, 'body', room, 'accent') : null}
        </>
      ) : f.level === 1 ? (
        txt(dated, 20, 'headline', room)
      ) : (
        <>
          {txt(name, 15, 'headline', room)}
          {f.level === 2 ? txt(day ?? '', 13, 'body', room, 'textSecondary') : null}
        </>
      )}
    </Column>
  );
  const close = (room: number) => {
    const showChart = !!chart && w >= 320 && scale <= 1.3;
    const side = p.move || showChart ? Math.min(Math.ceil(100 * scale), Math.floor(room / 2)) : 0;
    return (
      <Row verticalAlignment="bottom" modifiers={[width(room), height(f.marketHeight)]}>
        <Column modifiers={[width(room - side)]}>
          {txt(p.subject ?? '', d.type.meta, 'body', room - side, 'textSecondary')}
          {txt(p.value ?? '', 26, 'figure', room - side)}
        </Column>
        {side ? (
          <Column modifiers={[width(side)]}>
            {showChart && chart ? (
              <Box contentAlignment="centerEnd" modifiers={[width(side), height(30)]}>
                <Image source={{ uri: chart }} modifiers={[width(66), height(30)]} />
              </Box>
            ) : null}
            {p.move ? txt(p.move, d.type.meta, 'trailing', side, 'textSecondary') : null}
          </Column>
        ) : null}
      </Row>
    );
  };
  const age = (published: number) => {
    const minutes = Math.max(0, Math.floor((now - published) / 60_000));
    const hours = Math.floor(minutes / 60);
    if (minutes < 1) return 'Now';
    if (minutes < 60) return `${minutes}m`;
    return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
  };
  const gutter = Math.ceil(30 * scale);
  const details = inner - (f.thumb && !f.compact ? f.thumb + 12 : 0);
  // The day's news on a globe, inked like the text beside it.
  const sleeve =
    cover && f.thumb ? (
      <Image
        source={{ uri: cover }}
        tint={fg}
        modifiers={[width(f.thumb), height(f.thumb), ...tint('textEmphasis')]}
      />
    ) : null;
  const section = (category?: string) =>
    category ? category.charAt(0).toUpperCase() + category.slice(1) : '';
  return (
    <Column modifiers={[fillMaxSize(), surface('widgetPaper')]}>
      <Column modifiers={[fillMaxWidth(), height(f.body), padding(f.inset, f.top, f.inset, 0)]}>
        {f.compact && sleeve ? (
          <>
            {sleeve}
            <Box
              contentAlignment="bottomStart"
              modifiers={[fillMaxWidth(), height(f.body - f.top - f.thumb - 10)]}
            >
              {edition(inner, false)}
            </Box>
          </>
        ) : f.compact ? (
          edition(inner)
        ) : f.stacked ? (
          <>
            <Row verticalAlignment="center">
              {sleeve}
              {sleeve ? <Spacer modifiers={[width(12)]} /> : null}
              {edition(details)}
            </Row>
            {f.market ? (
              <>
                <Spacer modifiers={[height(12)]} />
                {close(inner)}
              </>
            ) : null}
            {f.rows ? (
              <>
                <Spacer modifiers={[height(12)]} />
                {rule()}
                <Spacer modifiers={[height(f.rich ? 8 : 12)]} />
                {f.rich ? null : (
                  <Box contentAlignment="centerStart" modifiers={[height(f.kicker)]}>
                    {txt('Latest', d.type.kicker, 'kicker', inner, 'textSecondary')}
                  </Box>
                )}
                {stories.slice(0, f.rows).map((story) =>
                  f.rich ? (
                    <Column
                      key={story.url}
                      verticalArrangement="center"
                      modifiers={[
                        fillMaxWidth(),
                        height(f.row),
                        { $type: 'newsWidgetLink', url: story.url, label: story.title },
                      ]}
                    >
                      {txt(
                        [section(story.category), age(story.published)].filter(Boolean).join(' · '),
                        d.type.kicker,
                        'kicker',
                        inner,
                        'textSecondary',
                      )}
                      <Spacer modifiers={[height(2)]} />
                      {txt(story.title, d.type.row, 'headline', inner)}
                    </Column>
                  ) : (
                    <Row
                      key={story.url}
                      verticalAlignment="center"
                      modifiers={[
                        fillMaxWidth(),
                        height(f.row),
                        { $type: 'newsWidgetLink', url: story.url, label: story.title },
                      ]}
                    >
                      <Box modifiers={[width(gutter)]}>
                        {txt(age(story.published), d.type.meta, 'body', gutter, 'textSecondary')}
                      </Box>
                      <Box modifiers={[width(inner - gutter)]}>
                        {txt(story.title, d.type.row, 'headline', inner - gutter)}
                      </Box>
                    </Row>
                  ),
                )}
              </>
            ) : null}
          </>
        ) : (
          <Row verticalAlignment="center">
            {sleeve}
            {sleeve ? <Spacer modifiers={[width(12)]} /> : null}
            {f.market ? (
              <Column modifiers={[width(details)]}>
                {kickerLine(details, dated)}
                <Spacer modifiers={[height(f.gap)]} />
                {close(details)}
              </Column>
            ) : (
              edition(details)
            )}
          </Row>
        )}
      </Column>
      <Row modifiers={[fillMaxWidth(), padding(f.inset, 0, f.inset, 0)]}>{rule()}</Row>
      <Row
        verticalAlignment="center"
        modifiers={[
          fillMaxWidth(),
          height(f.footer),
          padding(f.inset, 0, f.inset, 0),
          ...(direct ? [{ $type: 'briefingPlay', url: p.url }] : []),
        ]}
      >
        <Box modifiers={[width(inner - 32 - time)]}>
          {txt(label, 15, 'headline', inner - 32 - time)}
        </Box>
        {time && p.minutes ? (
          <>
            {/* A spacer, not padding: Glance turns start and end padding by the
                app's language, and the launcher lays rows out by the system's. */}
            <Box modifiers={[width(time - 10)]}>
              {txt(p.minutes, d.type.meta, 'trailing', time - 10, 'textSecondary')}
            </Box>
            <Spacer modifiers={[width(10)]} />
          </>
        ) : null}
        <Image
          source={{ uri: p.playable ? 'briefing_play' : 'briefing_book' }}
          tint={fg}
          modifiers={[width(32), height(32), ...tint('textEmphasis')]}
        />
      </Row>
    </Column>
  );
}
export default dailyBriefingWidget(DailyBriefing);
