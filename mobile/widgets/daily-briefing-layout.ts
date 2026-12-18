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

export function dailyBriefingWidget(
  layout: (
    p: WidgetFace,
    env: BriefingEnvironment,
    tokens: typeof briefingWidgetDesign,
    frame: typeof briefingFrame,
  ) => React.JSX.Element,
) {
  // Widget functions are serialized without their JS closures.
  const source = `function(props, env) {
    return (${String(layout)})(props, env, ${JSON.stringify(briefingWidgetDesign)}, ${String(briefingFrame)});
  }`;
  return createWidget(
    'DailyBriefing',
    source as unknown as (p: WidgetFace) => React.JSX.Element,
    {},
  );
}
