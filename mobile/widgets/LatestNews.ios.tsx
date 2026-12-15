import { HStack, Image, Link, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  accessibilityLabel,
  aspectRatio,
  background,
  clipped,
  colorInvert,
  containerBackground,
  cornerRadius,
  font,
  foregroundStyle,
  frame,
  layoutPriority,
  lineLimit,
  padding,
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
  const small = env.widgetFamily === 'systemSmall';
  const large = env.widgetFamily === 'systemLarge' || env.widgetFamily === 'systemExtraLarge';
  const full = !env.widgetRenderingMode || env.widgetRenderingMode === 'fullColor';
  const accessible = !!env.largeText;
  const simplified = env.levelOfDetail === 'simplified' || env.isLuminanceReduced;
  const first = m.stories[0];
  const summary = first?.summary;
  const detail =
    !accessible && !simplified && summary && summary.length <= (small ? 46 : 88)
      ? summary
      : undefined;
  const count =
    small || simplified
      ? 1
      : large
        ? accessible
          ? 3
          : detail
            ? 4
            : 5
        : detail || accessible
          ? 1
          : 2;
  const { colors, status } = m;
  const head = status || (small ? m.updated : m.heading);
  const txt = (
    value: string,
    size: number,
    lines: number,
    ink: 'title' | 'accent' | 'quiet',
    strong = false,
  ) => (
    <Text
      modifiers={[
        font({
          family: strong ? 'SourceSans3-SemiBold' : 'SourceSans3-Regular',
          size,
          textStyle: strong ? 'headline' : 'caption',
        }),
        lineLimit(lines),
        ...(full ? [foregroundStyle(colors[ink])] : []),
      ]}
    >
      {value}
    </Text>
  );
  if (env.widgetFamily === 'accessoryInline' || env.widgetFamily === 'accessoryRectangular') {
    const inline = env.widgetFamily === 'accessoryInline';
    const label = status || first?.ageLabel;
    const headline = first?.title ?? m.empty;
    const target = [
      widgetURL(first?.url ?? d.home),
      accessibilityLabel([headline, first?.metadata, status].filter(Boolean).join(', ')),
    ];
    if (inline)
      return <Text modifiers={target}>{[label, headline].filter(Boolean).join(' · ')}</Text>;
    return (
      <VStack alignment="leading" spacing={1} modifiers={target}>
        {first ? (
          <Text modifiers={[font({ size: 12 }), lineLimit(1)]}>{status || first.metadata}</Text>
        ) : null}
        <Text modifiers={[font({ size: 14, weight: 'semibold' }), lineLimit(2)]}>{headline}</Text>
      </VStack>
    );
  }
  const rule = () => (
    <Spacer
      modifiers={[frame({ maxWidth: 10000, minHeight: 1, maxHeight: 1 }), background(colors.rule)]}
    />
  );
  return (
    <VStack
      alignment="leading"
      spacing={small ? d.space.xs : d.space.sm}
      modifiers={[
        containerBackground(colors.paper, 'widget'),
        widgetURL(small ? (m.stories[0]?.url ?? d.home) : d.home),
        padding({ horizontal: small ? d.space.smPlus : d.space.md, vertical: d.space.sm }),
        frame({ maxWidth: 10000, maxHeight: 10000, alignment: 'topLeading' }),
      ]}
    >
      <Link
        destination={d.home}
        modifiers={[accessibilityLabel(['zuhd.news', head].filter(Boolean).join(', '))]}
      >
        <HStack spacing={d.space.xs}>
          {env.brandMark ? (
            <Image
              uiImage={env.brandMark}
              modifiers={[
                resizable(),
                aspectRatio({ contentMode: 'fit' }),
                frame({ width: d.size.mark, height: d.size.mark }),
                ...(full && !m.dark ? [colorInvert()] : []),
              ]}
            />
          ) : null}
          {small && !status && m.updated
            ? txt(accessible ? m.clock : m.updated, d.size.meta, 1, 'quiet')
            : !small || !accessible || !env.brandMark
              ? txt('zuhd.news', d.size.brand, 1, 'title', true)
              : null}
          <Spacer />
          {!small && head ? txt(head, d.size.meta, 1, status ? 'quiet' : 'accent') : null}
        </HStack>
      </Link>
      {rule()}
      {small && status ? txt(status, d.size.meta, 1, 'quiet') : null}
      {small ? <Spacer minLength={0} /> : null}
      {m.stories.length === 0 ? txt(m.empty, d.size.headline, 3, 'title', true) : null}
      {m.stories.slice(0, count).map((story, index) => {
        const lead = index === 0;
        const map = lead && !detail && m.maps && full && !accessible && !simplified && story.image;
        const side = large ? 80 : 50;
        if (small) {
          return (
            <Link key={story.url} destination={story.url}>
              <VStack alignment="leading" spacing={d.space.xxs}>
                {map && !status ? (
                  <Image
                    uiImage={map}
                    modifiers={[
                      resizable(),
                      aspectRatio({ contentMode: 'fill' }),
                      frame({ maxWidth: 10000, minHeight: d.size.mark, maxHeight: d.size.mark }),
                      clipped(),
                      cornerRadius(d.space.xs),
                    ]}
                  />
                ) : null}
                <VStack alignment="leading" spacing={0} modifiers={[layoutPriority(1)]}>
                  {txt(
                    detail ?? story.title,
                    detail ? d.size.headline : accessible ? d.size.lead : d.size.compactLead,
                    4,
                    'title',
                    true,
                  )}
                  {accessible ? (
                    <>
                      {txt(story.sectionLabel, d.size.meta, 1, 'accent')}
                      {txt(story.ageLabel, d.size.meta, 1, 'quiet')}
                    </>
                  ) : (
                    txt(story.metadata, d.size.meta, 1, 'accent')
                  )}
                </VStack>
              </VStack>
            </Link>
          );
        }
        return (
          <VStack key={story.url} spacing={large ? d.space.xs : d.space.xxs}>
            {index ? rule() : null}
            <Link destination={story.url}>
              <HStack
                spacing={d.space.sm}
                modifiers={[frame({ maxWidth: 10000, alignment: 'leading' })]}
              >
                <VStack alignment="leading" spacing={0}>
                  {lead && detail ? (
                    <>
                      {txt(story.title, d.size.lead, 2, 'title', true)}
                      {txt(detail, d.size.headline, 3, 'title')}
                    </>
                  ) : (
                    txt(
                      story.title,
                      lead ? d.size.lead : d.size.headline,
                      simplified ? 3 : 2,
                      'title',
                      lead,
                    )
                  )}
                  {txt(story.metadata, d.size.meta, 1, 'accent')}
                </VStack>
                <Spacer />
                {map ? (
                  <Image
                    uiImage={map}
                    modifiers={[
                      resizable(),
                      aspectRatio({ contentMode: 'fill' }),
                      frame({ width: side, height: side }),
                      clipped(),
                      cornerRadius(d.space.xs),
                    ]}
                  />
                ) : null}
              </HStack>
            </Link>
          </VStack>
        );
      })}
      <Spacer minLength={0} />
    </VStack>
  );
}
export default latestNewsWidget(LatestNews);
