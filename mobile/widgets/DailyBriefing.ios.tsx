import { HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  accessibilityElement,
  accessibilityLabel,
  allowsTightening,
  aspectRatio,
  background,
  clipped,
  containerBackground,
  cornerRadius,
  font,
  foregroundStyle,
  frame,
  layoutPriority,
  lineLimit,
  minimumScaleFactor,
  padding,
  privacySensitive,
  resizable,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import type { WidgetFace } from '../lib/daily-widget';
import {
  type BriefingEnvironment,
  type briefingWidgetDesign,
  dailyBriefingWidget,
} from './daily-briefing-layout';

function DailyBriefing(
  props: WidgetFace,
  env: BriefingEnvironment,
  d: typeof briefingWidgetDesign,
) {
  'widget';
  const family = env.widgetFamily;
  const dark = env.colorScheme === 'dark';
  const full = !env.widgetRenderingMode || env.widgetRenderingMode === 'fullColor';
  const simplified = env.levelOfDetail === 'simplified' || env.isLuminanceReduced;
  const photo = full && !simplified;
  const theme = dark ? d.dark : d.light;
  const { textEmphasis: ink, widgetPaper: paper, textSecondary: quiet, rule } = theme;
  const wide = family === 'systemMedium' && !!props.subject && !env.largeText && !simplified;
  const publicAction = props.publicAction ?? 'Open zuhd.news';
  const arabic = env.language === 'ar';
  const name = props.example
    ? 'Example'
    : arabic && !props.date
      ? 'الموجز اليومي'
      : 'Daily briefing';
  const date = props.example && !wide ? 'Example · 22 Nov 2026' : props.date;
  const title = props.loading
    ? arabic
      ? 'جارٍ البحث عن الموجز'
      : 'Checking for briefing'
    : arabic
      ? 'لا يوجد موجز بعد'
      : 'No edition yet';
  const modifiers = [
    containerBackground(paper, 'widget'),
    ...(!props.example ? [widgetURL(props.url ?? 'zuhd-news:///widget/open')] : []),
    accessibilityElement('ignore'),
    accessibilityLabel(
      (wide
        ? (props.closeLabel ?? '') +
          ' ' +
          (publicAction === 'Daily briefing' && props.action !== publicAction
            ? (props.publicLabel ?? '')
            : (props.privateLabel ?? ''))
        : props.publicLabel) || `${name}, ${title}`,
    ),
  ];
  const inkMods = full ? [foregroundStyle(ink)] : [];
  const txt = (s: string, size: number, bold = false, muted = false) => (
    <Text
      modifiers={[
        font({ family: bold ? 'SourceSans3-SemiBold' : 'SourceSans3-Regular', size }),
        lineLimit(1),
        ...(full ? [foregroundStyle(muted ? quiet : ink)] : []),
      ]}
    >
      {s}
    </Text>
  );
  if (
    family === 'accessoryInline' ||
    family === 'accessoryCircular' ||
    family === 'accessoryRectangular'
  ) {
    // The title and duration are public. Never expose listening or download history here.
    const play =
      props.playable && props.url?.startsWith('zuhd-news:///widget/briefing/') && !props.example;
    const heading = play
      ? arabic
        ? 'شغّل موجز الأخبار'
        : 'Play news briefing'
      : arabic
        ? 'موجز الأخبار'
        : 'News briefing';
    const day = props.shortDate ?? date;
    const detail = props.example
      ? 'Example'
      : !date
        ? title
        : play
          ? [day, props.minutes].filter(Boolean).join(' · ')
          : publicAction === 'Audio pending' || publicAction === 'Audio unavailable'
            ? publicAction
            : [publicAction, day].filter(Boolean).join(' · ');
    const symbol = play
      ? 'play.circle.fill'
      : props.loading || publicAction === 'Audio pending'
        ? 'clock'
        : 'newspaper';
    const fit = [lineLimit(1), allowsTightening(true), minimumScaleFactor(0.82)];
    if (family === 'accessoryInline')
      return (
        <Text modifiers={[...modifiers, ...fit]}>
          {[heading, detail].filter(Boolean).join(' · ')}
        </Text>
      );
    if (family === 'accessoryCircular')
      return (
        <VStack spacing={1} modifiers={modifiers}>
          <Image systemName={symbol} size={22} />
          <Text modifiers={[font({ size: 11, weight: 'semibold' }), ...fit]}>
            {props.example ? 'Example' : arabic ? 'أخبار' : 'News'}
          </Text>
        </VStack>
      );
    return (
      <VStack alignment="leading" spacing={3} modifiers={modifiers}>
        <HStack spacing={4}>
          <Image systemName={symbol} size={15} />
          <Text modifiers={[font({ size: 15, weight: 'semibold' }), ...fit]}>{heading}</Text>
        </HStack>
        <Text modifiers={[font({ size: 14 }), ...fit]}>{detail}</Text>
      </VStack>
    );
  }
  if (!date)
    return (
      <VStack
        alignment="leading"
        spacing={d.space.xs}
        modifiers={[
          ...modifiers,
          padding({ all: d.space.lg }),
          frame({ maxWidth: 10000, maxHeight: 10000, alignment: 'topLeading' }),
        ]}
      >
        <HStack spacing={d.space.xs}>
          {!env.largeText ? <Image systemName="headphones" size={16} modifiers={inkMods} /> : null}
          {txt(name, 14, true)}
        </HStack>
        <Spacer
          modifiers={[
            frame({ maxWidth: 10000, minHeight: 1, maxHeight: 1 }),
            background(dark ? d.dark.rule : d.light.rule),
          ]}
        />
        {txt(title, 14, false, true)}
      </VStack>
    );
  const displayAction = simplified ? publicAction : props.action;
  const privateAction = displayAction === 'Listened' || displayAction === 'Audio saved';
  const action = props.example
    ? 'Example'
    : props.playable && (!displayAction || displayAction === 'Daily briefing')
      ? 'Listen'
      : (displayAction ?? 'Open edition');
  const direct = env.directPlayback && props.playable && props.url && !props.example;
  const chart = full ? (dark ? props.chartDark : props.chartLight) : props.chartMono;
  const cover = photo && !env.largeText && props.cover;
  const compact = family === 'systemSmall';
  const listen = props.playable && (action === 'Listen' || action === 'Listened');
  const footerText = listen && props.minutes && compact ? props.minutes : action;
  return (
    <VStack
      alignment="leading"
      spacing={0}
      modifiers={[
        ...modifiers,
        privacySensitive(privateAction),
        frame({ maxWidth: 10000, maxHeight: 10000 }),
      ]}
    >
      {cover && !wide ? (
        <Image
          uiImage={cover}
          modifiers={[
            resizable(),
            aspectRatio({ contentMode: 'fill' }),
            frame({ maxWidth: 10000, minHeight: 42, maxHeight: 42 }),
            clipped(),
          ]}
        />
      ) : null}
      <HStack spacing={12} modifiers={[padding({ horizontal: 14, top: wide ? 10 : 8 })]}>
        {wide && cover ? (
          <Image
            uiImage={cover}
            modifiers={[
              resizable(),
              aspectRatio({ contentMode: 'fill' }),
              frame({ width: 72, height: 82 }),
              clipped(),
              cornerRadius(10),
            ]}
          />
        ) : null}
        <VStack alignment="leading" spacing={2}>
          <HStack spacing={4}>
            {txt('Daily briefing', compact ? 17 : 19, true)}
            {!compact ? (
              <>
                <Spacer minLength={0} />
                {txt(wide && cover ? (props.shortDate ?? date) : date, 13, false, true)}
              </>
            ) : null}
          </HStack>
          {compact
            ? txt(props.example ? 'Example · 22 Nov' : (props.shortDate ?? date), 14, false, true)
            : null}
          {wide ? (
            <HStack spacing={8}>
              <VStack alignment="leading" spacing={0}>
                {txt(props.subject ?? '', 13, false, true)}
                {txt(props.value ?? '', 27, true)}
                {props.move ? txt(props.move, 12, false, true) : null}
              </VStack>
              <Spacer minLength={0} />
              {chart ? (
                <Image
                  uiImage={chart}
                  modifiers={[resizable(), frame({ width: cover ? 68 : 88, height: 36 })]}
                />
              ) : null}
            </HStack>
          ) : !cover && props.minutes ? (
            <HStack alignment="firstTextBaseline" spacing={4}>
              {txt(props.minutes.split(' ')[0] ?? '', simplified ? 32 : 26, true)}
              {txt('min', 16, true)}
            </HStack>
          ) : null}
        </VStack>
      </HStack>
      <Spacer minLength={0} />
      <VStack alignment="leading" spacing={0} modifiers={[layoutPriority(1)]}>
        <Spacer
          modifiers={[frame({ maxWidth: 10000, minHeight: 1, maxHeight: 1 }), background(rule)]}
        />
        <HStack
          spacing={6}
          modifiers={[padding({ horizontal: 14 }), frame({ minHeight: 48, maxHeight: 48 })]}
        >
          {listen && !compact ? (
            <Image systemName="waveform" size={16} modifiers={inkMods} />
          ) : null}
          {txt(!cover && compact && listen ? action : footerText, 15, true)}
          {!compact && props.minutes && (wide || cover)
            ? txt(`· ${props.minutes}`, 14, false, true)
            : null}
          <Spacer minLength={0} />
          {direct ? (
            <Spacer modifiers={[frame({ width: 32 })]} />
          ) : (
            <Image
              systemName={props.playable ? 'play.circle.fill' : 'book.circle'}
              size={30}
              modifiers={inkMods}
            />
          )}
        </HStack>
      </VStack>
    </VStack>
  );
}
export default dailyBriefingWidget(DailyBriefing);
