import { HStack, Image, Link, Spacer, Text, VStack, ZStack } from '@expo/ui/swift-ui';
import {
  accessibilityLabel,
  aspectRatio,
  background,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  kerning,
  layoutPriority,
  lineLimit,
  monospacedDigit,
  opacity,
  padding,
  renderingMode,
  resizable,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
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
  const { colors, status, frame: f } = m;
  const full = !env.widgetRenderingMode || env.widgetRenderingMode === 'fullColor';
  const first = m.stories[0];
  type Ink = 'title' | 'accent' | 'quiet';
  type Face = 'regular' | 'strong' | 'kicker';
  // Tinted and clear Home Screens draw every view in one colour. The accent
  // group keeps the kicker and the mark apart from the headlines there.
  const accent = full ? [] : [{ $type: 'widgetAccentable' }];
  const ink = (role: Ink) => (full ? [foregroundStyle(colors[role])] : []);
  const txt = (value: string, size: number, lines: number, role: Ink, face: Face) => (
    <Text
      modifiers={[
        font({ family: d.type.faces[face], size }),
        lineLimit(lines),
        ...(face === 'kicker' ? [kerning(0.4), ...accent] : size >= 18 ? [kerning(-0.2)] : []),
        ...ink(role),
      ]}
    >
      {value}
    </Text>
  );
  if (env.widgetFamily === 'accessoryInline' || env.widgetFamily === 'accessoryRectangular') {
    const headline = first?.title ?? m.empty;
    const target = [
      widgetURL(first?.url ?? d.home),
      accessibilityLabel([headline, first?.metadata, status].filter(Boolean).join(', ')),
    ];
    if (env.widgetFamily === 'accessoryInline')
      return (
        <Text modifiers={target}>
          {[status || first?.ageLabel, headline].filter(Boolean).join(' · ')}
        </Text>
      );
    return (
      <VStack alignment="leading" spacing={1} modifiers={target}>
        {first ? (
          <Text
            modifiers={[
              font({ size: 12, weight: 'semibold' }),
              lineLimit(1),
              kerning(0.3),
              ...accent,
            ]}
          >
            {status || first.metadata}
          </Text>
        ) : null}
        <Text modifiers={[font({ size: 14, weight: 'semibold' }), lineLimit(first ? 2 : 3)]}>
          {headline}
        </Text>
      </VStack>
    );
  }
  const rule = () => (
    <Spacer
      modifiers={[
        frame({ maxWidth: 10000, minHeight: 0.5, maxHeight: 0.5 }),
        background(colors.rule),
      ]}
    />
  );
  const space = (height: number) => (
    <Spacer modifiers={[frame({ minHeight: height, maxHeight: height })]} />
  );
  const mark = d.type.mark * Math.min(f.scale, 1.3);
  const kickerLine = (label: string) => (
    <HStack spacing={6}>
      {env.brandMark ? (
        <Image
          uiImage={env.brandMark}
          modifiers={[
            resizable(),
            renderingMode('template'),
            aspectRatio({ contentMode: 'fit' }),
            frame({ width: mark, height: mark }),
            ...ink('title'),
            ...accent,
          ]}
        />
      ) : null}
      {txt(label, d.type.kicker, 1, 'quiet', 'kicker')}
      <Spacer minLength={0} />
    </HStack>
  );
  const outer = [
    containerBackground(colors.paper, 'widget'),
    widgetURL(f.compact ? (first?.url ?? d.home) : d.home),
  ];
  const content = [
    padding({ all: f.inset }),
    frame({ maxWidth: 10000, maxHeight: 10000, alignment: 'topLeading' }),
  ];
  const root = [...outer, ...content];
  if (!first)
    return (
      <VStack alignment="leading" spacing={d.space.sm} modifiers={root}>
        {kickerLine(m.sectionName)}
        {txt(m.empty, d.type.row, 4, 'title', 'strong')}
        <Spacer minLength={0} />
      </VStack>
    );
  const headline = (
    <>
      {txt(first.title, f.leadSize, first.lines, 'title', 'strong')}
      {f.dekLines && first.summary
        ? txt(first.summary, f.dekSize, f.dekLines, 'accent', 'regular')
        : null}
    </>
  );
  const label = (story: (typeof m.stories)[number]) =>
    accessibilityLabel(`${story.title}, ${story.metadata}`);
  const locator = (size: number, faded = false) =>
    size && first.art ? (
      <Image
        uiImage={first.art}
        modifiers={[
          resizable(),
          renderingMode('template'),
          aspectRatio({ contentMode: 'fit' }),
          frame({ width: size, height: size }),
          ...ink('title'),
          ...accent,
          ...(faded ? [opacity(d.backdropOpacity)] : []),
        ]}
      />
    ) : null;
  const seal = locator(f.seal);
  if (f.compact) {
    const copy = (
      <VStack
        alignment="leading"
        spacing={f.gap.kicker}
        modifiers={f.backdrop ? content : [...root, label(first)]}
      >
        {f.showKicker ? kickerLine(first.kicker) : null}
        {seal ? space(7) : null}
        {seal}
        <Spacer minLength={0} />
        {headline}
      </VStack>
    );
    if (!f.backdrop) return copy;
    return (
      <ZStack alignment="topTrailing" modifiers={[...outer, label(first)]}>
        {locator(f.backdrop, true)}
        {copy}
      </ZStack>
    );
  }
  const lead = (
    <VStack alignment="leading" spacing={f.gap.kicker} modifiers={[layoutPriority(1)]}>
      {kickerLine(first.kicker)}
      {headline}
    </VStack>
  );
  const rows = m.stories.slice(1).map((story, index) => (
    <VStack key={story.url} alignment="leading" spacing={0}>
      {f.columns === 2 && !index ? null : (
        <>
          {space(f.rowPad)}
          {rule()}
          {space(f.rowPad)}
        </>
      )}
      <Link destination={story.url} modifiers={[label(story)]}>
        {f.rowStyle === 'gutter' ? (
          <HStack alignment="firstTextBaseline" spacing={0}>
            <Text
              modifiers={[
                font({ family: d.type.faces.regular, size: d.type.meta }),
                lineLimit(1),
                monospacedDigit(),
                frame({ width: f.gutter, alignment: 'leading' }),
                ...ink('quiet'),
                ...accent,
              ]}
            >
              {story.ageLabel}
            </Text>
            {txt(story.title, d.type.row, 1, 'title', 'strong')}
            <Spacer minLength={0} />
          </HStack>
        ) : (
          <VStack alignment="leading" spacing={f.gap.kicker}>
            {txt(story.kicker, d.type.kicker, 1, 'quiet', 'kicker')}
            <HStack spacing={0}>
              {txt(story.title, d.type.row, story.lines, 'title', 'strong')}
              <Spacer minLength={0} />
            </HStack>
          </VStack>
        )}
      </Link>
    </VStack>
  ));
  if (f.columns === 2)
    return (
      <HStack alignment="top" spacing={f.gap.column} modifiers={root}>
        <Link destination={first.url} modifiers={[label(first)]}>
          <VStack
            alignment="leading"
            spacing={f.gap.seal}
            modifiers={[frame({ width: f.column, alignment: 'topLeading' })]}
          >
            {seal}
            {lead}
            <Spacer minLength={0} />
          </VStack>
        </Link>
        <VStack
          alignment="leading"
          spacing={0}
          modifiers={[frame({ width: f.column, alignment: 'topLeading' })]}
        >
          {rows}
          <Spacer minLength={0} />
        </VStack>
      </HStack>
    );
  return (
    <VStack alignment="leading" spacing={0} modifiers={root}>
      <Link destination={first.url} modifiers={[label(first)]}>
        <HStack alignment="top" spacing={f.gap.seal}>
          {lead}
          {seal ? <Spacer minLength={0} /> : null}
          {seal}
        </HStack>
      </Link>
      {rows}
      <Spacer minLength={0} />
    </VStack>
  );
}
export default latestNewsWidget(LatestNews);
