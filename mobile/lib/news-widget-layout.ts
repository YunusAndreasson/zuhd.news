import type { WidgetEnvironment } from 'expo-widgets';
import { DARK_PAPER, LIGHT_PAPER, SPACING, WIDGET_TYPE } from '../constants/paper';
import options from '../widgets/news-options.json';
import {
  NEWS_HOME,
  NEWS_SECTION_NAMES,
  NEWS_STALE_AFTER,
  type NewsConfiguration,
  type NewsWidgetProps,
} from './news-widget';

export interface NewsEnvironment extends WidgetEnvironment<NewsConfiguration> {
  /** The widget's own bounds, in points. Both platforms supply them. */
  widthDp?: number;
  heightDp?: number;
  fontScale?: number;
  largeText?: boolean;
  timestamp?: number;
  language?: string;
  editWidgetId?: number;
  brandMark?: string;
  preview?: boolean;
}

export const newsWidgetDesign = {
  ink: {
    light: {
      paper: LIGHT_PAPER.bg,
      title: LIGHT_PAPER.textEmphasis,
      accent: LIGHT_PAPER.accent,
      quiet: LIGHT_PAPER.textSecondary,
      rule: LIGHT_PAPER.rule,
    },
    dark: {
      paper: DARK_PAPER.sheetBg,
      title: DARK_PAPER.textEmphasis,
      accent: DARK_PAPER.accent,
      quiet: DARK_PAPER.textSecondary,
      rule: DARK_PAPER.rule,
    },
  },
  space: SPACING,
  backdropOpacity: 0.24,
  type: WIDGET_TYPE,
  /** Design sizes for a family whose bounds the host did not report. The
   *  smallest phone that runs the widget, so nothing is promised that it lacks. */
  families: {
    systemSmall: [148, 148],
    systemMedium: [321, 148],
    systemLarge: [321, 324],
    systemExtraLarge: [715, 345],
  } as Record<string, readonly [number, number]>,
  sectionNames: NEWS_SECTION_NAMES,
  arabicSections: Object.fromEntries(
    options.section.values.map(({ value, nameAr }) => [value, nameAr]),
  ),
  /** The masthead word for each section: `Latest news` is the widget's name. */
  kickers: { latest: 'Latest' } as Record<string, string>,
  staleAfter: NEWS_STALE_AFTER,
  home: NEWS_HOME,
};

type Design = typeof newsWidgetDesign;

/**
 * Everything both renderers need: the words, and how much of them the widget's
 * bounds hold. One engine measures for SwiftUI and for Glance, so a headline
 * that fits on one platform is not cut on the other.
 */
export function newsLayoutModel(p: NewsWidgetProps, env: NewsEnvironment, d: Design) {
  'widget';
  const config = env.configuration ?? {};
  const section =
    config.section && Object.hasOwn(d.sectionNames, config.section) ? config.section : 'latest';
  const followsSystem = !config.appearance || config.appearance === 'system';
  const dark = (followsSystem ? env.colorScheme : config.appearance) === 'dark';
  const now = env.timestamp ?? Date.now();
  const arabic = env.language === 'ar';
  const names = arabic ? d.arabicSections : d.sectionNames;
  const isArabic = (text: string) => /\p{Script=Arabic}/u.test(text);
  // The feed types a straight apostrophe. Print sets a curved one.
  const set = (text: string) => text.replace(/(\p{L})'(?=\p{L}|\s|$)/gu, '$1’');
  const age = (published: number) => {
    const minutes = Math.max(0, Math.floor((now - published) / 60_000));
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    if (minutes < 1) return arabic ? 'الآن' : 'Now';
    if (minutes < 60) return arabic ? `${minutes} د` : `${minutes}m`;
    if (hours < 24) return arabic ? `${hours} س` : `${hours}h`;
    return arabic ? `${days} ي` : `${days}d`;
  };
  const edition = p.generated ? new Date(p.generated) : null;
  const clock = edition
    ? `${String(edition.getHours()).padStart(2, '0')}:${String(edition.getMinutes()).padStart(2, '0')}`
    : '';
  // A reader is told about the edition only when it has gone stale. One failed
  // refresh or a tunnel is not news while the headlines are still current.
  const stale = p.generated !== undefined && now - p.generated >= d.staleAfter;
  const status =
    stale && p.generated !== undefined
      ? p.offline
        ? arabic
          ? `غير متصل · ${age(p.generated)}`
          : `Offline · ${age(p.generated)}`
        : arabic
          ? `آخر تحديث · ${age(p.generated)}`
          : `Updated ${age(p.generated)} ago`
      : '';
  const empty =
    p.generated !== undefined
      ? arabic
        ? 'لا أخبار في هذا القسم'
        : 'No stories in this section yet'
      : p.offline
        ? arabic
          ? 'اتصل بالإنترنت لتحميل الأخبار'
          : 'Connect to load headlines'
        : p.loading
          ? arabic
            ? 'جارٍ تحميل الأخبار'
            : 'Checking for headlines'
          : arabic
            ? 'افتح التطبيق لتحميل الأخبار'
            : 'Open zuhd.news to load headlines';
  const sectionName = (arabic ? undefined : d.kickers[section]) ?? names[section];

  // ── Bounds ────────────────────────────────────────────────────────────────
  const ios = !!env.widgetFamily;
  const family = d.families[env.widgetFamily ?? ''];
  const w = env.widthDp ?? family?.[0] ?? 300;
  const h = env.heightDp ?? family?.[1] ?? 160;
  const scale = Math.max(0.8, Math.min(env.fontScale ?? 1, 1.85));
  const simplified = env.levelOfDetail === 'simplified' || !!env.isLuminanceReduced;
  const compact = w < 235;
  const columns = !compact && w >= 480 && h >= 250 && scale <= 1.4 ? 2 : 1;
  const tall = !compact && h >= 260;
  const tier = compact ? 'compact' : columns === 2 ? 'expansive' : tall ? 'tall' : 'standard';
  const inset = compact ? 14 : d.space.md;
  const gap = { kicker: 3, dek: 3, seal: 12, column: 20 };
  const column = columns === 2 ? Math.floor((w - 2 * inset - gap.column) / 2) : w - 2 * inset;
  const avail = Math.max(1, h - 2 * inset);
  // Both platforms set Source Sans: SwiftUI directly, the Android provider by
  // typesetting each text itself.
  const advance = d.type.advance;
  const pitch = (size: number, text = '') =>
    Math.ceil(
      size *
        scale *
        (isArabic(text) ? d.type.arabicLeading[ios ? 'ios' : 'android'] : d.type.leading),
    );
  const wrap = (text: string, width: number, size: number, strong: boolean) => {
    const chars = Math.max(
      1,
      Math.floor(width / (size * scale * advance[strong ? 'strong' : 'plain'])),
    );
    let lines = 1;
    let used = 0;
    for (const word of text.split(' ')) {
      if (used && used + 1 + word.length > chars) {
        lines++;
        used = 0;
      }
      if (word.length > chars) {
        lines += Math.ceil(word.length / chars) - 1;
        used = word.length % chars || chars;
      } else used += word.length + (used ? 1 : 0);
    }
    return lines;
  };

  const source = p.stories?.[section] ?? [];
  const first = source[0];
  const maps = config.images !== false;
  const editWidth = env.editWidgetId ? 44 : 0;
  const kickerHeight = pitch(d.type.kicker, arabic ? 'ع' : '');
  const kickerChars = (width: number) =>
    Math.floor(width / (d.type.kicker * scale * advance.strong));
  // A kicker keeps its ends, the section and the age, and gives up the middle.
  const kicker = (parts: (string | false | undefined)[], width: number) => {
    const words = parts.filter(Boolean) as string[];
    while (words.length > 2 && words.join(' · ').length > kickerChars(width)) words.splice(1, 1);
    // At the largest type a narrow widget has room for the section alone.
    if (words.length === 2 && words.join(' · ').length > kickerChars(width)) words.pop();
    return words.join(' · ');
  };

  // ── The lead: try the richest arrangement that fits, then give things up ──
  const leadBase = Math.min(d.type.lead[tier], scale > 1.4 ? d.type.lead.standard : 99);
  const sealBase = { compact: 0, standard: 52, tall: 72, expansive: 128 }[tier];
  const maxLead = compact ? 4 : tall || columns === 2 ? 3 : 2;
  const maxDek = compact ? 4 : columns === 2 ? 4 : 3;
  const maxRows = simplified ? 0 : { compact: 0, standard: 2, tall: 5, expansive: 6 }[tier];
  const rowStyle = tier === 'standard' ? 'gutter' : 'kicker';
  const rowPad = rowStyle === 'gutter' ? 7 : 9;
  const gutter = Math.ceil((arabic ? 36 : 30) * scale);
  const rowWidth = rowStyle === 'gutter' ? column - gutter : column;
  const rowHeight = (title: string) => {
    const lines = rowStyle === 'gutter' ? 1 : Math.min(2, wrap(title, rowWidth, d.type.row, true));
    return {
      lines,
      height:
        lines * pitch(d.type.row, title) + (rowStyle === 'kicker' ? kickerHeight + gap.kicker : 0),
    };
  };
  const measured: ReturnType<typeof rowHeight>[] = [];
  const fill = (room: number, from: number) => {
    const rows: { lines: number; height: number }[] = [];
    let used = 0;
    for (let i = from; i < source.length && rows.length < maxRows; i++) {
      const row = measured[i] ?? rowHeight(source[i]?.title ?? '');
      measured[i] = row;
      // The first row of a column of its own needs no rule above it.
      const cost = row.height + (columns === 2 && !rows.length ? 0 : 2 * rowPad + 1);
      if (used + cost > room) break;
      rows.push(row);
      used += cost;
    }
    return { rows, used };
  };
  const arrange = (seal: number, withDek: boolean) => {
    if (!first) return;
    const stacked = columns === 2;
    const width = column - (seal && !stacked ? seal + gap.seal : 0);
    let size = leadBase;
    let lines = wrap(first.title, width, size, true);
    if (lines > maxLead) {
      size -= 2;
      lines = wrap(first.title, width, size, true);
    }
    const dekSize = compact ? d.type.dek - 1 : d.type.dek;
    const dekLines = withDek && first.summary ? wrap(first.summary, width, dekSize, false) : 0;
    if (withDek && (!dekLines || dekLines > maxDek)) return;
    const headline = Math.min(lines, maxLead) * pitch(size, first.title);
    const dek = dekLines ? gap.dek + dekLines * pitch(dekSize, first.summary) : 0;
    const text = kickerHeight + gap.kicker + headline + dek;
    const height = stacked ? (seal ? seal + gap.seal : 0) + text : Math.max(text, seal);
    if (height > avail) return;
    const list = stacked ? fill(avail, 1) : fill(avail - height, 1);
    return {
      seal,
      size,
      lines: Math.min(lines, maxLead),
      cut: lines > maxLead,
      width,
      dekSize,
      dekLines,
      height,
      text,
      rows: list.rows,
      used: list.used,
      spare: stacked ? avail - height : avail - height - list.used,
      score:
        (lines > maxLead ? -8 : 0) +
        (dekLines ? 4 : 0) +
        (seal ? 3 : 0) +
        Math.min(list.rows.length, 2) * 2 +
        list.rows.length * 0.1,
    };
  };
  const allowArt = maps && scale <= 1.4 && !simplified;
  const canDraw = allowArt && !!first?.art;
  const sealAllowed = canDraw && sealBase > 0;
  let best: ReturnType<typeof arrange>;
  for (const seal of sealAllowed ? [sealBase, 0] : [0])
    for (const withDek of simplified || scale > 1.4 || !first?.summary ? [false] : [true, false]) {
      const option = arrange(seal, withDek);
      if (option && (!best || option.score > best.score)) best = option;
    }
  // Nothing fits at this text size: a headline alone, as many lines as there are.
  const fallbackSize = d.type.row;
  const lead = best ?? {
    seal: 0,
    size: fallbackSize,
    lines: Math.max(
      1,
      Math.floor((avail - kickerHeight - gap.kicker) / pitch(fallbackSize, first?.title)),
    ),
    cut: true,
    width: column,
    dekSize: d.type.dek,
    dekLines: 0,
    height: avail,
    text: avail,
    rows: [] as { lines: number; height: number }[],
    used: 0,
    spare: 0,
  };
  const showKicker = !!best || avail >= kickerHeight + gap.kicker + pitch(fallbackSize);
  // On a square, keep the full text measure and float the locator behind it.
  // Taller columns can give the globe its own space above the headline.
  // Background refreshes can deliver a new place before the app has drawn
  // its locator. Keep the square backdrop, without implying a location.
  const earth = ios ? env.brandMark?.replace(/[^/]+$/, 'widget-earth.png') : 'zuhd_widget_earth';
  const compactArt = compact && allowArt && !!first && !env.largeText;
  const backdrop =
    compactArt && (first.art || earth) && Math.min(w, h) >= 110 && h <= w * 1.3
      ? Math.round(Math.min(w, h) * 0.8)
      : 0;
  const hole = compact && best ? lead.spare : 0;
  const compactSeal =
    compactArt && canDraw && !backdrop && hole >= 76
      ? Math.min(96, column, Math.floor(hole - 20))
      : 0;
  // Slack under a list goes into the air around its rules, a little at most.
  const seams = lead.rows.length - (columns === 2 ? 1 : 0);
  const slack = columns === 2 ? avail - lead.used : lead.spare;
  const ease = seams > 0 ? Math.max(0, Math.min(4, Math.floor(slack / (2 * seams + 1)))) : 0;

  const stories = source.slice(0, 1 + lead.rows.length).map((story, index) => {
    const sectionLabel = names[story.category];
    const ageLabel = age(story.published);
    const day = story.day ? (arabic ? `اليوم ${story.day}` : `Day ${story.day}`) : undefined;
    const head = section === 'latest' ? sectionLabel : undefined;
    const row = lead.rows[index - 1];
    return {
      title: set(story.title),
      summary: story.summary && set(story.summary),
      url: story.url,
      published: story.published,
      art: story.art ?? (index === 0 && backdrop ? earth : undefined),
      sectionLabel,
      ageLabel,
      metadata: `${sectionLabel} · ${ageLabel}`,
      kicker:
        index === 0
          ? status ||
            kicker(
              [head ?? sectionName, !lead.dekLines && story.location, day, ageLabel],
              lead.width - d.type.mark - 6 - editWidth,
            )
          : kicker([head, story.location, ageLabel], rowWidth) ||
            kicker([sectionLabel, ageLabel], rowWidth),
      lines: index === 0 ? lead.lines : (row?.lines ?? 1),
      height: index === 0 ? lead.height : (row?.height ?? 0),
    };
  });

  return {
    dark,
    followsSystem,
    edit: arabic ? 'تعديل' : 'Edit',
    colors: d.ink[dark ? 'dark' : 'light'],
    sectionName,
    clock,
    status,
    empty,
    maps,
    stories,
    frame: {
      tier,
      compact,
      columns,
      width: w,
      height: h,
      inset,
      column,
      avail,
      scale,
      gap,
      kickerHeight,
      showKicker,
      backdrop,
      seal: lead.seal || compactSeal,
      leadSize: lead.size,
      leadWidth: lead.width,
      leadText: lead.text,
      dekSize: lead.dekSize,
      dekLines: lead.dekLines,
      rowStyle,
      rowPad: rowPad + ease,
      rowWidth,
      gutter,
      spare: Math.max(0, lead.spare - (columns === 2 ? 0 : 2 * seams * ease)),
      editWidth,
      fits: !!best && !best.cut,
    },
  };
}
