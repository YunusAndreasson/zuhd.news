import { createWidget, type WidgetEnvironment } from 'expo-widgets';
import { DARK_PAPER, LIGHT_PAPER, SPACING, WIDGET_TYPE } from '../constants/paper';
import { briefingFrame } from '../lib/briefing-widget-layout';
import type { WidgetFace } from '../lib/daily-widget';

export type BriefingEnvironment = WidgetEnvironment & {
  widthDp?: number;
  heightDp?: number;
  fontScale?: number;
  largeText?: boolean;
  directPlayback?: boolean;
  language?: string;
  timestamp?: number;
  brandMark?: string;
  /** The newest headlines, from the news widget's store, for a tall briefing. */
  headlines?: {
    generated?: number;
    stories?: { title: string; url: string; category: string; published: number }[];
  };
};

export const briefingWidgetDesign = {
  light: { ...LIGHT_PAPER, widgetPaper: LIGHT_PAPER.bg },
  dark: { ...DARK_PAPER, widgetPaper: DARK_PAPER.sheetBg },
  space: SPACING,
  type: WIDGET_TYPE,
};

export function briefingStories(env: BriefingEnvironment, now: number) {
  'widget';
  const stamp = env.headlines?.generated;
  if (typeof stamp !== 'number' || !Number.isFinite(stamp) || now - stamp >= 86_400_000) return [];
  return (env.headlines?.stories ?? [])
    .filter((story) => story?.title && story.url)
    .slice(0, 3)
    .map((story) => ({
      ...story,
      title: story.title.replace(/(\p{L})'(?=\p{L}|\s|$)/gu, '$1’'),
    }));
}

export function dailyBriefingWidget(
  layout: (
    p: WidgetFace,
    env: BriefingEnvironment,
    tokens: typeof briefingWidgetDesign,
    frame: typeof briefingFrame,
    headlines: typeof briefingStories,
  ) => React.JSX.Element,
) {
  // Widget functions are serialized without their JS closures.
  const source = `function(props, env) {
    return (${String(layout)})(props, env, ${JSON.stringify(briefingWidgetDesign)}, ${String(briefingFrame)}, ${String(briefingStories)});
  }`;
  return createWidget(
    'DailyBriefing',
    source as unknown as (p: WidgetFace) => React.JSX.Element,
    {},
  );
}
