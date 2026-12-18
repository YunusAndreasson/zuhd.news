import paper from './paper-colors.json';

/** Ground, inks and space shared by the app and the embedded widget renderer. */
export const DARK_PAPER = paper.dark;
export const LIGHT_PAPER = paper.light;

export const SPACING = {
  xxs: 2,
  xs: 4,
  sm: 8,
  smPlus: 10,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
  screenPadding: 18,
  /** The reading column's inset: the story card, the dock, the gauges and
   *  the cards. A few pixels wider a column than `screenPadding`, which the
   *  platform sheets keep. */
  articlePadding: 14,
} as const;

/** The widgets' type scale, in points before the reader's text size. Both
 *  widgets serialize it into their layouts, which have no access to the theme. */
export const WIDGET_TYPE = {
  /** Small-caps line above a headline: section, dateline, age. */
  kicker: 11.5,
  meta: 12,
  /** The opening fact under a lead headline. */
  dek: 14,
  /** A headline in the list under the lead. */
  row: 15,
  /** Lead headline by tier. */
  lead: { compact: 18, standard: 20, tall: 22, expansive: 24 },
  mark: 15,
  /** Source Sans 3 sets 1000/−326 on a 1000 em: its natural line pitch. */
  leading: 1.326,
  /** Mean advance per character, in em, with room for the longest headlines. */
  advance: { strong: 0.5, plain: 0.46 },
  /** The Arabic fallback faces need a deeper line. */
  arabicLeading: { ios: 1.6, android: 1.92 },
  faces: {
    regular: 'SourceSans3-Regular',
    strong: 'SourceSans3-SemiBold',
    kicker: 'SourceSans3SC-SemiBold',
  },
} as const;
