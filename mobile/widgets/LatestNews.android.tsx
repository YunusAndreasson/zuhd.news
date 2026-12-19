import { Box, Column, Image, Row, Spacer, Text } from '@expo/ui/jetpack-compose';
import {
  background,
  fillMaxSize,
  fillMaxWidth,
  height,
  padding,
  width,
} from '@expo/ui/jetpack-compose/modifiers';
import type { NewsWidgetProps } from '../lib/news-widget';
import { latestNewsWidget, type NewsEnvironment, type newsLayoutModel } from './news-layout';

type Design = Parameters<typeof newsLayoutModel>[2];

function LatestNews(
  _p: NewsWidgetProps,
  env: NewsEnvironment,
  d: Design,
  m: ReturnType<typeof newsLayoutModel>,
) {
  'widget';
  const { colors, stories, frame: f } = m;
  type Ink = 'title' | 'accent' | 'quiet';
  type Role = 'kicker' | 'headline' | 'body';
  // A widget that follows the system is drawn once for both themes: the
  // launcher picks the colour, so a theme change needs no new render.
  const tone = (role: Ink | 'paper' | 'rule') =>
    m.followsSystem ? { light: d.ink.light[role], dark: d.ink.dark[role] } : {};
  const surface = (role: 'paper' | 'rule') =>
    m.followsSystem ? { $type: 'newsWidgetBackground', ...tone(role) } : background(colors[role]);
  const tint = (role: Ink) => (m.followsSystem ? [{ $type: 'newsWidgetTint', ...tone(role) }] : []);
  // A launcher sets a TextView in its own face. A text that states its width
  // is typeset by the provider in Source Sans instead.
  const txt = (
    value: string,
    size: number,
    lines: number,
    ink: Ink,
    role: Role,
    measure: number,
  ) => (
    <Text
      color={colors[ink]}
      maxLines={lines}
      modifiers={[
        fillMaxWidth(),
        {
          $type: 'newsWidgetText',
          role,
          strong: role !== 'body',
          width: Math.floor(measure),
          ...tone(ink),
        },
      ]}
      style={{ fontSize: size, fontWeight: role === 'body' ? 'normal' : 'bold' }}
    >
      {value}
    </Text>
  );
  const rule = () => <Spacer modifiers={[fillMaxWidth(), height(1), surface('rule')]} />;
  const link = (url: string, label: string) =>
    env.preview ? { $type: 'previewLabel', label } : { $type: 'newsWidgetLink', url, label };
  const spoken = (story: (typeof stories)[number]) => `${story.title}, ${story.metadata}`;
  const mark = Math.round(d.type.mark * Math.min(f.scale, 1.3));
  const kickerLine = (label: string, room: number) => (
    <Row verticalAlignment="center" modifiers={[fillMaxWidth(), height(f.kickerHeight)]}>
      <Row
        verticalAlignment="center"
        modifiers={[
          width(room - f.editWidth),
          height(f.kickerHeight),
          link(d.home, ['zuhd.news', m.sectionName].join(', ')),
        ]}
      >
        <Image
          source={{ uri: 'zuhd_widget_mark' }}
          tint={colors.title}
          modifiers={[width(mark), height(mark), ...tint('title')]}
        />
        <Spacer modifiers={[width(6)]} />
        <Column modifiers={[width(room - f.editWidth - mark - 6)]}>
          {txt(label, d.type.kicker, 1, 'quiet', 'kicker', room - f.editWidth - mark - 6)}
        </Column>
      </Row>
      {env.editWidgetId ? (
        <Column
          verticalArrangement="center"
          modifiers={[
            width(f.editWidth),
            height(f.kickerHeight),
            { $type: 'newsWidgetEdit', label: m.edit, id: String(env.editWidgetId) },
          ]}
        >
          {txt(m.edit, d.type.kicker, 1, 'accent', 'kicker', f.editWidth)}
        </Column>
      ) : null}
    </Row>
  );
  const paper = [fillMaxSize(), surface('paper')];
  const inset = padding(f.inset, f.inset, f.inset, f.inset);
  const root = [...paper, inset];
  const first = stories[0];
  if (!first)
    return (
      <Column modifiers={root}>
        {kickerLine(m.sectionName, f.column)}
        <Spacer modifiers={[height(d.space.sm)]} />
        <Column modifiers={[fillMaxWidth(), link(d.home, m.empty)]}>
          {txt(m.empty, d.type.row, 4, 'title', 'headline', f.column)}
        </Column>
      </Column>
    );
  const headline = (
    <>
      {txt(first.title, f.leadSize, first.lines, 'title', 'headline', f.leadWidth)}
      {f.dekLines && first.summary ? (
        <>
          <Spacer modifiers={[height(f.gap.dek)]} />
          {txt(first.summary, f.dekSize, f.dekLines, 'accent', 'body', f.leadWidth)}
        </>
      ) : null}
    </>
  );
  const locator = (size: number, faded = false) =>
    size && first.art ? (
      <Image
        source={{ uri: first.art }}
        tint={colors.title}
        alpha={faded ? d.backdropOpacity : 1}
        contentScale="fit"
        modifiers={[width(size), height(size), ...tint('title')]}
      />
    ) : null;
  const seal = locator(f.seal);
  if (f.compact) {
    const above = f.showKicker ? f.kickerHeight : 0;
    const globe = seal ? 10 + f.seal : 0;
    const copy = (
      <Column modifiers={f.backdrop ? [fillMaxSize(), inset] : root}>
        {f.showKicker ? kickerLine(first.kicker, f.column) : null}
        {seal ? <Spacer modifiers={[height(10)]} /> : null}
        {seal}
        <Box
          contentAlignment="bottomStart"
          modifiers={[
            fillMaxWidth(),
            height(f.avail - above - globe),
            link(first.url, spoken(first)),
          ]}
        >
          <Column modifiers={[width(f.column)]}>{headline}</Column>
        </Box>
      </Column>
    );
    if (!f.backdrop) return copy;
    return (
      <Box contentAlignment="topEnd" modifiers={paper}>
        {locator(f.backdrop, true)}
        {copy}
      </Box>
    );
  }
  const lead = (
    <Column modifiers={[width(f.leadWidth)]}>
      {kickerLine(first.kicker, f.leadWidth)}
      <Spacer modifiers={[height(f.gap.kicker)]} />
      <Column modifiers={[width(f.leadWidth), link(first.url, spoken(first))]}>{headline}</Column>
    </Column>
  );
  const rows = stories.slice(1).map((story, index) => (
    <Column key={story.url} modifiers={[width(f.column)]}>
      {f.columns === 2 && !index ? null : (
        <>
          <Spacer modifiers={[height(f.rowPad)]} />
          {rule()}
          <Spacer modifiers={[height(f.rowPad)]} />
        </>
      )}
      {f.rowStyle === 'gutter' ? (
        <Row
          verticalAlignment="bottom"
          modifiers={[width(f.column), height(story.height), link(story.url, spoken(story))]}
        >
          {/* The smaller figures sit on the headline's baseline. */}
          <Column modifiers={[width(f.gutter), padding(0, 0, 0, 1)]}>
            {txt(story.ageLabel, d.type.meta, 1, 'quiet', 'body', f.gutter)}
          </Column>
          <Column modifiers={[width(f.rowWidth)]}>
            {txt(story.title, d.type.row, 1, 'title', 'headline', f.rowWidth)}
          </Column>
        </Row>
      ) : (
        <Column modifiers={[width(f.column), height(story.height), link(story.url, spoken(story))]}>
          {txt(story.kicker, d.type.kicker, 1, 'quiet', 'kicker', f.column)}
          <Spacer modifiers={[height(f.gap.kicker)]} />
          {txt(story.title, d.type.row, story.lines, 'title', 'headline', f.rowWidth)}
        </Column>
      )}
    </Column>
  ));
  if (f.columns === 2)
    return (
      <Row modifiers={root}>
        <Column modifiers={[width(f.column)]}>
          {seal}
          {seal ? <Spacer modifiers={[height(f.gap.seal)]} /> : null}
          {lead}
        </Column>
        <Spacer modifiers={[width(f.gap.column)]} />
        <Column modifiers={[width(f.column)]}>{rows}</Column>
      </Row>
    );
  return (
    <Column modifiers={root}>
      <Row modifiers={[fillMaxWidth(), height(first.height)]}>
        {lead}
        {seal ? <Spacer modifiers={[width(f.gap.seal)]} /> : null}
        {seal}
      </Row>
      {rows}
    </Column>
  );
}
export default latestNewsWidget(LatestNews);
