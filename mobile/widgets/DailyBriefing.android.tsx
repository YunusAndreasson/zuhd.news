import { Box, Column, getMaterialColors, Image, Row, Spacer, Text } from '@expo/ui/jetpack-compose';
import {
  background,
  cornerRadius,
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
  const scale = env.fontScale ?? 1;
  const large = scale > 1.45;
  const dark = env.colorScheme === 'dark';
  const palette = p.wallpaper ? getMaterialColors({ scheme: dark ? 'dark' : 'light' }) : undefined;
  const ink = dark ? d.dark : d.light;
  const fg = palette?.onSurface ?? ink.textEmphasis;
  const muted = palette?.onSurface ?? ink.textSecondary;
  const paper = palette?.surface ?? ink.widgetPaper;
  const txt = (value: string, fontSize: number, bold = false, color: string = fg) => (
    <Text
      color={color}
      style={{ fontSize, fontWeight: bold ? 'bold' : 'normal' }}
      maxLines={large ? 2 : 1}
    >
      {value}
    </Text>
  );
  if (!p.date) {
    const arabic = env.language === 'ar';
    const title = arabic ? 'الموجز اليومي' : 'Daily briefing';
    const status = p.loading
      ? arabic
        ? 'جارٍ البحث عن الموجز'
        : 'Checking for briefing'
      : arabic
        ? 'لا يوجد موجز بعد'
        : 'No edition yet';
    const color = palette?.onSurface ?? ink.textEmphasis;
    const compactText = w < 220 && (env.fontScale ?? 1) > 1.15;
    const inset = large ? d.space.sm : compactText ? d.space.md : d.space.lg;
    return (
      <Column
        modifiers={[
          fillMaxSize(),
          palette
            ? background(palette.surface)
            : {
                $type: 'newsWidgetBackground',
                light: d.light.widgetPaper,
                dark: d.dark.widgetPaper,
              },
          padding(inset, d.space.sm, inset, d.space.sm),
        ]}
      >
        <Row verticalAlignment="center">
          {!compactText ? (
            <>
              <Image
                source={{ uri: 'zuhd_widget_mark' }}
                tint={color}
                modifiers={[width(22), height(22)]}
              />
              <Spacer modifiers={[width(d.space.xs)]} />
            </>
          ) : null}
          <Text
            color={color}
            style={{ fontSize: 14, fontWeight: 'bold' }}
            maxLines={compactText ? 2 : 1}
            modifiers={[
              palette
                ? { $type: 'newsWidgetText' }
                : {
                    $type: 'newsWidgetText',
                    light: d.light.textEmphasis,
                    dark: d.dark.textEmphasis,
                  },
            ]}
          >
            {title}
          </Text>
        </Row>
        <Spacer modifiers={[height(d.space.xs)]} />
        <Spacer
          modifiers={[
            fillMaxWidth(),
            height(1),
            palette
              ? background(color)
              : {
                  $type: 'newsWidgetBackground',
                  light: d.light.rule,
                  dark: d.dark.rule,
                },
          ]}
        />
        <Spacer modifiers={[height(d.space.sm)]} />
        <Text
          color={palette?.onSurface ?? ink.textSecondary}
          style={{ fontSize: 14 }}
          maxLines={2}
          modifiers={[
            fillMaxWidth(),
            palette
              ? { $type: 'newsWidgetText' }
              : {
                  $type: 'newsWidgetText',
                  light: d.light.textSecondary,
                  dark: d.dark.textSecondary,
                },
          ]}
        >
          {status}
        </Text>
      </Column>
    );
  }
  const chart = palette ? p.chartMono : dark ? p.chartDark : p.chartLight;
  const cover = palette ? undefined : p.cover;
  const { wide, body, footer, artwork, showHeading, showDuration } = frame(
    w,
    h,
    scale,
    !!p.subject,
    !!cover,
  );
  const inner = w - 2 * d.space.md;
  const thumbnail = wide && w >= 320 && scale <= 1.1 && cover;
  const details = inner - (thumbnail ? 84 : 0);
  const dateWidth = thumbnail ? 56 : 90;
  const chartWidth = wide && w >= 320 && !large && chart ? (thumbnail ? 66 : 82) : 0;
  const action =
    p.playable && (!p.action || p.action === 'Daily briefing')
      ? 'Listen'
      : (p.action ?? 'Open edition');
  const direct = p.playable && p.url && !p.example;
  const label = !wide && p.minutes && !showDuration && p.playable && w < 250 ? p.minutes : action;
  const showTime = !large && w >= 250 && !!p.minutes && (wide || !showDuration);
  return (
    <Column modifiers={[fillMaxSize(), background(paper)]}>
      {cover && artwork ? (
        <Image
          source={{ uri: cover }}
          contentScale="crop"
          modifiers={[width(w), height(artwork)]}
        />
      ) : null}
      <Column modifiers={[fillMaxWidth(), height(body), padding(d.space.md, 8, d.space.md, 0)]}>
        {wide ? (
          <Row verticalAlignment="center">
            {thumbnail ? (
              <>
                <Image
                  source={{ uri: thumbnail }}
                  contentScale="crop"
                  modifiers={[width(72), height(82), cornerRadius(10)]}
                />
                <Spacer modifiers={[width(12)]} />
              </>
            ) : null}
            <Column modifiers={[width(details)]}>
              <Row verticalAlignment="center">
                <Box contentAlignment="centerStart" modifiers={[width(details - dateWidth)]}>
                  {txt('Daily briefing', 18, true)}
                </Box>
                <Box contentAlignment="centerEnd" modifiers={[width(dateWidth)]}>
                  {txt(thumbnail ? (p.shortDate ?? p.date) : p.date, 12, false, muted)}
                </Box>
              </Row>
              <Row verticalAlignment="center">
                <Column modifiers={[width(details - chartWidth)]}>
                  {txt(p.subject ?? '', 13, false, muted)}
                  {txt(p.value ?? '', 26, true)}
                  {p.move && !large ? txt(p.move, 12, false, muted) : null}
                </Column>
                {chartWidth && chart ? (
                  <Image source={{ uri: chart }} modifiers={[width(chartWidth), height(40)]} />
                ) : null}
              </Row>
            </Column>
          </Row>
        ) : (
          <>
            {txt('Daily briefing', w < 165 ? 15 : 17, true)}
            {showHeading ? txt(p.shortDate ?? p.date, 13, false, muted) : null}
            {showDuration && p.minutes ? txt(p.minutes, 28, true) : null}
          </>
        )}
      </Column>
      <Spacer modifiers={[fillMaxWidth(), height(1), background(palette?.outline ?? ink.rule)]} />
      <Row
        verticalAlignment="center"
        modifiers={[
          fillMaxWidth(),
          height(footer),
          padding(d.space.md, 0, d.space.md, 0),
          ...(direct ? [{ $type: 'briefingPlay', url: p.url }] : []),
        ]}
      >
        <Row verticalAlignment="center" modifiers={[width(inner - 34)]}>
          {txt(label, 15, true)}
          {showTime ? txt(`  ·  ${p.minutes}`, 14, false, muted) : null}
        </Row>
        <Image
          source={{ uri: p.playable ? 'briefing_play' : 'briefing_book' }}
          tint={fg}
          modifiers={[width(32), height(32)]}
        />
      </Row>
    </Column>
  );
}
export default dailyBriefingWidget(DailyBriefing);
