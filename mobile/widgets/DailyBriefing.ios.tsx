import { HStack, Image, Link, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  accessibilityElement,
  accessibilityLabel,
  allowsTightening,
  aspectRatio,
  background,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  kerning,
  layoutPriority,
  lineLimit,
  minimumScaleFactor,
  monospacedDigit,
  padding,
  privacySensitive,
  renderingMode,
  resizable,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import type { briefingFrame } from '../lib/briefing-widget-layout';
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
  frameFor: typeof briefingFrame,
) {
  'widget';
  const family = env.widgetFamily;
  const dark = env.colorScheme === 'dark';
  const full = !env.widgetRenderingMode || env.widgetRenderingMode === 'fullColor';
  const simplified = env.levelOfDetail === 'simplified' || env.isLuminanceReduced;
  const theme = dark ? d.dark : d.light;
  const compact = family === 'systemSmall';
  const market = !compact && !!props.subject && !env.largeText && !simplified;
  const publicAction = props.publicAction ?? 'Open zuhd.news';
  const arabic = env.language === 'ar';
  const name = arabic && !props.date ? 'الموجز اليومي' : 'Daily briefing';
  const date = props.example && !market ? 'Example · 22 Nov 2026' : props.date;
  const title = props.loading
    ? arabic
      ? 'جارٍ البحث عن الموجز'
      : 'Checking for briefing'
    : arabic
      ? 'لا يوجد موجز بعد'
      : 'No edition yet';
  const modifiers = [
    containerBackground(theme.widgetPaper, 'widget'),
    ...(!props.example ? [widgetURL(props.url ?? 'zuhd-news:///widget/open')] : []),
    accessibilityElement('ignore'),
    accessibilityLabel(
      (market
        ? (props.closeLabel ?? '') +
          ' ' +
          (publicAction === 'Daily briefing' && props.action !== publicAction
            ? (props.publicLabel ?? '')
            : (props.privateLabel ?? ''))
        : props.publicLabel) || `${name}, ${title}`,
    ),
  ];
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
  type Ink = 'textEmphasis' | 'accent' | 'textSecondary';
  type Face = 'regular' | 'strong' | 'kicker';
  const accent = full ? [] : [{ $type: 'widgetAccentable' }];
  const ink = (role: Ink) => (full ? [foregroundStyle(theme[role])] : []);
  const txt = (value: string, size: number, face: Face, role: Ink = 'textEmphasis', lines = 1) => (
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
  const scale = Math.max(0.8, Math.min(env.fontScale ?? 1, 1.6));
  const inset = compact ? 14 : d.space.md;
  const mark = d.type.mark * Math.min(scale, 1.3);
  const rule = () => (
    <Spacer
      modifiers={[
        frame({ maxWidth: 10000, minHeight: 0.5, maxHeight: 0.5 }),
        background(theme.rule),
      ]}
    />
  );
  const kickerLine = (label: string, trailing?: string, showMark = true) => (
    <HStack spacing={6}>
      {showMark && env.brandMark ? (
        <Image
          uiImage={env.brandMark}
          modifiers={[
            resizable(),
            renderingMode('template'),
            aspectRatio({ contentMode: 'fit' }),
            frame({ width: mark, height: mark }),
            ...ink('textEmphasis'),
            ...accent,
          ]}
        />
      ) : null}
      {txt(label, d.type.kicker, 'kicker', 'textSecondary')}
      <Spacer minLength={0} />
      {trailing ? txt(trailing, d.type.meta, 'regular', 'textSecondary') : null}
    </HStack>
  );
  if (!date)
    return (
      <VStack
        alignment="leading"
        spacing={d.space.sm}
        modifiers={[
          ...modifiers,
          padding({ all: inset }),
          frame({ maxWidth: 10000, maxHeight: 10000, alignment: 'topLeading' }),
        ]}
      >
        {kickerLine(name)}
        {txt(title, d.type.row, 'strong', 'textEmphasis', 3)}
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
  const cover = !simplified && !env.largeText ? props.globe : undefined;
  const listen = props.playable && (action === 'Listen' || action === 'Listened');
  const day = props.example ? 'Example' : (props.shortDate ?? date);
  const dated = props.example ? 'Example' : [props.weekdayShort, day].filter(Boolean).join(' ');
  const now = env.timestamp ?? Date.now();
  const stories =
    !simplified &&
    !env.largeText &&
    typeof env.headlines?.generated === 'number' &&
    now - env.headlines.generated < 86_400_000
      ? (env.headlines.stories ?? [])
          .filter((story) => story?.title && story.url)
          .slice(0, 3)
          // The feed types a straight apostrophe. Print sets a curved one.
          .map((story) => ({
            ...story,
            title: story.title.replace(/(\p{L})'(?=\p{L}|\s|$)/gu, '$1’'),
          }))
      : [];
  const f = frameFor(
    env.widthDp ?? (compact ? 148 : 321),
    env.heightDp ?? (family === 'systemLarge' ? 324 : 148),
    env.fontScale ?? 1,
    market,
    !!cover,
    stories.length,
  );
  const footerHeight = 48;
  const gap = (size: number) => (
    <Spacer modifiers={[frame({ minHeight: size, maxHeight: size })]} />
  );
  // The native play button is laid over this row: keep its height and its
  // trailing inset in step with plugins/with-briefing-playback.js.
  const footer = (
    <VStack alignment="leading" spacing={0} modifiers={[layoutPriority(1)]}>
      <HStack spacing={0} modifiers={[padding({ horizontal: inset })]}>
        {rule()}
      </HStack>
      <HStack
        spacing={8}
        modifiers={[
          padding({ horizontal: inset }),
          frame({ minHeight: footerHeight, maxHeight: footerHeight }),
        ]}
      >
        {txt(compact && listen && props.minutes ? props.minutes : action, 15, 'strong')}
        <Spacer minLength={0} />
        {!compact && props.minutes ? (
          <Text
            modifiers={[
              font({ family: d.type.faces.regular, size: d.type.meta }),
              lineLimit(1),
              monospacedDigit(),
              ...ink('textSecondary'),
            ]}
          >
            {props.minutes}
          </Text>
        ) : null}
        {direct ? (
          <Spacer modifiers={[frame({ width: 32 })]} />
        ) : (
          <Image
            systemName={props.playable ? 'play.circle.fill' : 'book.circle'}
            size={30}
            modifiers={ink('textEmphasis')}
          />
        )}
      </HStack>
    </VStack>
  );
  // The edition at the size the frame found room for.
  const edition = (showMark = true) => (
    <VStack alignment="leading" spacing={0}>
      {f.level < 2 ? kickerLine(name, undefined, showMark) : null}
      {f.level < 2 ? gap(f.gap) : null}
      {f.level === 0 ? (
        <>
          {txt(props.weekday ?? dated, f.heroSize, 'strong')}
          {props.weekday ? txt(props.longDate ?? day ?? '', 15, 'regular', 'accent') : null}
        </>
      ) : f.level === 1 ? (
        txt(dated, 20, 'strong')
      ) : (
        <>
          {txt(name, 15, 'strong')}
          {f.level === 2 ? txt(day ?? '', 13, 'regular', 'textSecondary') : null}
        </>
      )}
    </VStack>
  );
  const close = () => (
    <HStack alignment="bottom" spacing={d.space.sm}>
      <VStack alignment="leading" spacing={0}>
        {txt(props.subject ?? '', d.type.meta, 'regular', 'textSecondary')}
        <Text
          modifiers={[
            font({ family: d.type.faces.strong, size: 26 }),
            lineLimit(1),
            monospacedDigit(),
            kerning(-0.3),
            minimumScaleFactor(0.8),
            ...ink('textEmphasis'),
          ]}
        >
          {props.value ?? ''}
        </Text>
      </VStack>
      <Spacer minLength={0} />
      <VStack alignment="trailing" spacing={2}>
        {chart ? (
          <Image uiImage={chart} modifiers={[resizable(), frame({ width: 66, height: 30 })]} />
        ) : null}
        {props.move ? txt(props.move, d.type.meta, 'regular', 'textSecondary') : null}
      </VStack>
    </HStack>
  );
  const age = (published: number) => {
    const minutes = Math.max(0, Math.floor((now - published) / 60_000));
    const hours = Math.floor(minutes / 60);
    if (minutes < 1) return 'Now';
    if (minutes < 60) return `${minutes}m`;
    return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
  };
  // The day's news on a globe, inked like the text beside it.
  const sleeve =
    cover && f.thumb ? (
      <Image
        uiImage={cover}
        modifiers={[
          resizable(),
          renderingMode('template'),
          aspectRatio({ contentMode: 'fit' }),
          frame({ width: f.thumb, height: f.thumb }),
          ...ink('textEmphasis'),
          ...accent,
        ]}
      />
    ) : null;
  const section = (category?: string) =>
    category ? category.charAt(0).toUpperCase() + category.slice(1) : '';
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
      <VStack
        alignment="leading"
        spacing={0}
        modifiers={[padding({ horizontal: inset, top: f.top })]}
      >
        {f.compact && sleeve ? (
          sleeve
        ) : f.compact ? (
          edition()
        ) : f.stacked ? (
          <>
            <HStack alignment="center" spacing={12}>
              {sleeve}
              {edition()}
            </HStack>
            {f.market ? gap(12) : null}
            {f.market ? close() : null}
            {f.rows ? (
              <>
                {gap(12)}
                {rule()}
                {gap(f.rich ? 8 : 12)}
                {f.rich ? null : txt('Latest', d.type.kicker, 'kicker', 'textSecondary')}
                {stories.slice(0, f.rows).map((story) => (
                  <Link key={story.url} destination={story.url}>
                    {f.rich ? (
                      <VStack
                        alignment="leading"
                        spacing={2}
                        modifiers={[
                          frame({
                            maxWidth: 10000,
                            minHeight: f.row,
                            maxHeight: f.row,
                            alignment: 'leading',
                          }),
                        ]}
                      >
                        {txt(
                          [section(story.category), age(story.published)]
                            .filter(Boolean)
                            .join(' · '),
                          d.type.kicker,
                          'kicker',
                          'textSecondary',
                        )}
                        {txt(story.title, d.type.row, 'strong')}
                      </VStack>
                    ) : (
                      <HStack
                        alignment="firstTextBaseline"
                        spacing={0}
                        modifiers={[frame({ minHeight: f.row, maxHeight: f.row })]}
                      >
                        <Text
                          modifiers={[
                            font({ family: d.type.faces.regular, size: d.type.meta }),
                            lineLimit(1),
                            monospacedDigit(),
                            frame({ width: 30 * scale, alignment: 'leading' }),
                            ...ink('textSecondary'),
                          ]}
                        >
                          {age(story.published)}
                        </Text>
                        {txt(story.title, d.type.row, 'strong')}
                        <Spacer minLength={0} />
                      </HStack>
                    )}
                  </Link>
                ))}
              </>
            ) : null}
          </>
        ) : (
          <HStack alignment="center" spacing={12}>
            {sleeve}
            {f.market ? (
              <VStack alignment="leading" spacing={f.gap}>
                {kickerLine(name, dated)}
                {close()}
              </VStack>
            ) : (
              edition()
            )}
          </HStack>
        )}
      </VStack>
      <Spacer minLength={0} />
      {f.compact && sleeve ? (
        <VStack
          alignment="leading"
          spacing={0}
          modifiers={[padding({ horizontal: inset, bottom: 10 })]}
        >
          {edition(false)}
        </VStack>
      ) : null}
      {footer}
    </VStack>
  );
}
export default dailyBriefingWidget(DailyBriefing);
