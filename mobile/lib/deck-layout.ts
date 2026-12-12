import { LAYOUT, RADIUS, SPACING } from '../constants/theme';

export const PULL_RESISTANCE = 0.35;
const SPRING_ROOM = 16;

/** A finger can travel the whole height of the resting card on a pull.
 * Beyond that, ease any remaining spring momentum into the extra space.
 * This affects presentation only, never the refresh or detent thresholds. */
export function sheetTranslation(offset: number, travel: number, peek: number): number {
  'worklet';
  const end = travel + peek * PULL_RESISTANCE;
  if (offset <= end) return offset;
  const excess = offset - end;
  return end + (SPRING_ROOM * excess) / (SPRING_ROOM + excess);
}

/** The sheet rises twice as far as the globe when opened. Its lowest
 * edge relative to the canvas is therefore at maximum pull. Leave both
 * rounded corners and two points for layout rounding and minimum travel. */
export function globeCanvasHeight(height: number, peek: number): number {
  const covered = peek * (1 - PULL_RESISTANCE) - SPRING_ROOM - RADIUS.floating - 2;
  return height - Math.max(0, Math.floor(covered));
}

/**
 * How tall the story card is at rest and open, and what that leaves the earth.
 *
 * The sheet used to rest at a fixed 38% of the window. A fraction knows
 * nothing about type: on a small phone it cut the card's lead in half, and on
 * a tall one it spent a third of the screen on white space under a two-line
 * headline. So both heights are computed from what the card has to show, at
 * the reader's own type size, and the globe takes what is left.
 *
 * **At rest the card is a kicker, a two-line title and the hook** — the first
 * sentence, 43–91 characters, so three lines at most. It carried the hook and
 * the why-it-matters sentence until 2026-09-19, which was half of every
 * article: the reader read each story to get past it, and forty of them felt
 * like an obligation rather than a choice.
 *
 * Three guarantees, in the order they give way:
 *
 *   1. **The globe keeps at least `PEEK_BAND_FRACTION` of the window** at rest.
 *      Past that the card stops growing and its hook continues under the dock,
 *      where opening the card reveals it — never an ellipsis.
 *   2. **The card always shows kicker, title and one line of hook**, even if
 *      that squeezes the globe below the fraction above.
 *   3. **The globe never gets less than `BAND_MIN` points.** On a phone where
 *      even (2) does not fit, the card yields.
 *
 * **Open, the card is one height for every story: today's typical long one.**
 * `StoryMeasure` renders the day's cards off screen and `openStoryHeight`
 * takes the height three in four of them fit inside whole; until they are
 * measured, `STORY_LINES` estimates the longest story that could arrive —
 * the writer's hard ceiling is 560 visible characters (`scripts/write-prompt.md`
 * §format), and the type scale tracks the window's width, so a line holds about
 * 43 characters on every phone, and up to about 70 in a wide window's column
 * (`readingWidth`): the phone's count is the most lines a story can take. The
 * sheet used to stop at each story's own
 * height, and reading meant watching the text, the globe and the controls jump
 * by three or four lines on every swipe. Sized for the worst case it left four or five blank lines under a
 * typical story; sized for today's tallest, a single long card with a market
 * line held every other story two to four lines short.
 *
 * Since 2026-09-20 the cap binds on a real phone and most open stories scroll:
 * the writer's budget rose to 480/560 characters and every block draws its own
 * paragraph again, which is about 5 lines past `storyCap` on a 393×852 window.
 * That is a chosen trade, not a regression — the globe, dock and controls all
 * sit outside the scrolling area, so only the prose moves.
 *
 * Both are computed once per window, font preference and system font scale —
 * never per card.
 */

/** How much of the band between the chrome and the sheet the disc fills. */
const GLOBE_FILL = 0.46;
/** Lines of hook the resting card is sized to show. */
const HOOK_LINES = 3;
/** Title lines the card is sized for. Titles never clamp; a third line pushes
 *  the hook down under the dock instead. */
const TITLE_LINES = 2;
/** Body lines the open card is sized for, at ~43 characters a line.
 *
 *  Keyed to the writer's hard ceiling, not to its target: this number is the
 *  worst case that can arrive before `StoryMeasure` has measured anything, and
 *  a card that overshoots it on the first frame is a card whose globe band
 *  jumps once it is measured.
 *
 *  **Counted per block, not over the whole body**, because every block is its
 *  own paragraph and each one's last line is part-empty. At the writer's word
 *  ceilings (10/16/22/20/18, `scripts/write-prompt.md` §rhythm) a maxed story
 *  is roughly 64/102/141/128/115 characters, which is 2+3+4+3+3 = 15 lines —
 *  where the same 560 characters set as one paragraph would take 14. That one
 *  line is what paragraph separation costs in *text*; `STORY_GAPS` is what it
 *  costs in *space*. */
const STORY_LINES = 15;
/** Blocks the open card is sized for: the four required, plus the optional
 *  counterpoint-or-quote. */
const STORY_BLOCKS = 5;
/** The gap under every block, as a fraction of a body line.
 *
 *  `mdStyles.sentence` (`lib/markdown.tsx`) sets `marginBottom: sizeBase × 0.5`
 *  and its line is `sizeBase × leadingBody`, so the gap is `0.5 / leadingBody`
 *  of a line and scales with the reader's type without either file knowing the
 *  other's numbers. `__tests__/deck-layout.test.ts` pins them together — change
 *  the margin there and this estimate is wrong everywhere until it is updated. */
export const BLOCK_GAP_RATIO = 0.5 / 1.45;
/** The gap under the lede — the first block — which is twice a paragraph's
 *  (`mdStyles.lede`), so the title and the lede group apart from the blocks
 *  that explain them. Pinned to the renderer by the same test. */
export const LEDE_GAP_RATIO = 1 / 1.45;
/** The globe's share of the window at rest, before the card yields. */
const PEEK_BAND_FRACTION = 0.34;
/** The globe's share of the window while a story is open. */
const STORY_BAND_FRACTION = 0.2;
/** The smallest globe band in any state, in points. */
export const BAND_MIN = 140;

/** A row of 48pt touch targets: the gauges and the menu above the earth, and
 *  the story track in the dock. */
export const CONTROL_ROW = 48;

/** The row of words under an open story — sources, save, share
 *  (`StoryFooter`). Not part of the card: a measured card height is the story
 *  alone, and the sheet adds this row to it. */
export const ACTIONS_ROW = CONTROL_ROW - SPACING.sm;

/** The space `StoryCard` puts between the prose and what follows it — the
 *  story's chart or odds, the thread line, the row of words. With the last
 *  block's own gap it is about `SPACING.lg`, the section tier, so the exhibit
 *  reads as an exhibit and not as one more paragraph. */
export const AFTER_PROSE_GAP = SPACING.md;

/** The share of today's cards the open sheet fits whole; the rest scroll. */
const STORY_FIT_SHARE = 0.75;

/**
 * The card height the open sheet is sized for: the smallest that fits
 * `STORY_FIT_SHARE` of today's cards whole (nearest rank). Undefined until
 * there is a card to measure.
 */
export function openStoryHeight(heights: readonly number[]): number | undefined {
  if (heights.length === 0) return undefined;
  const sorted = [...heights].sort((a, b) => a - b);
  const rank = Math.max(0, Math.ceil(STORY_FIT_SHARE * sorted.length) - 1);
  return Math.ceil(sorted[rank] ?? 0);
}

/** Handle row: padding above, the indicator, padding below. */
const HANDLE = SPACING.sm + LAYOUT.handleHeight + SPACING.xs;

/** Line heights as `makeTextVariants` resolves them, before the system scale. */
interface DeckLines {
  caption: number;
  labelXs: number;
  title: number;
  body: number;
}

export interface DeckLayoutInput {
  opening?: boolean;
  width: number;
  height: number;
  leftInset?: number;
  rightInset?: number;
  /** The bar above the earth (`MapHeader`), measured. */
  chromeHeight: number;
  /** The safe-area inset under the dock. */
  bottomInset: number;
  /** `useWindowDimensions().fontScale`. */
  fontScale: number;
  /** The body's size before the system scale (`typography.sizeBase`). */
  bodySize: number;
  lines: DeckLines;
  /** `VARIANT_CAP` for the same four variants. */
  caps: DeckLines;
  /** The card height the open sheet is sized for, from today's cards as
   *  rendered (`openStoryHeight`) — the story alone; the footer's row is added
   *  here. Until they are measured, the type estimate for the longest possible
   *  story stands in. */
  storyContent?: number;
}

export interface DeckLayout {
  width: number;
  /** The bar's height — the top of the globe's band, at rest and open. */
  header: number;
  /** The dock pinned under the sheet: its row and the safe-area inset. */
  dock: number;
  /** Sheet height at rest, dock included. */
  peek: number;
  /** Sheet height with a story open, dock included — the same for every story. */
  full: number;
  /** The globe at rest. */
  band: number;
  radius: number;
  centerY: number;
  /** The globe while a story is open. */
  storyBand: number;
  storyRadius: number;
  storyCenterY: number;
}

function lineHeight(input: DeckLayoutInput, key: keyof DeckLines): number {
  return Math.round(input.lines[key] * Math.min(input.fontScale, input.caps[key]));
}

export function computeDeckLayout(input: DeckLayoutInput): DeckLayout {
  const { width, height, chromeHeight: topChrome, bottomInset } = input;

  const dock = CONTROL_ROW + bottomInset;
  const above =
    HANDLE +
    lineHeight(input, 'labelXs') +
    SPACING.xs +
    TITLE_LINES * lineHeight(input, 'title') +
    SPACING.sm;
  const body = lineHeight(input, 'body');

  // The lede's gap is not counted, on purpose: it lies under the hook, and
  // under a two-line hook the veiled line still clears the dock — about 1pt of
  // its fading foot does not. Counting it would take ~8pt from every globe.
  const content = above + HOOK_LINES * body + SPACING.md + dock;
  const floor = above + body + dock;
  const bandCap = height - topChrome - Math.round(PEEK_BAND_FRACTION * height);
  // A short landscape window still needs a handle, a scrollable line and the
  // footer above the dock. Leave a real drag between the two stops there.
  const room = Math.max(0, height - topChrome);
  const storyCap = storyCapOf(input);
  const largeOpening = input.opening && input.fontScale > 1.5;
  const cap = largeOpening ? room - CONTROL_ROW : Math.min(room - BAND_MIN, storyCap - CONTROL_ROW);
  const peekCap = Math.min(room, Math.max(HANDLE + dock, cap));

  const openingPeek = input.opening ? height * (input.fontScale > 1.5 ? 0.84 : 0.43) : 0;
  const peek = Math.round(
    Math.min(Math.max(Math.min(content, bandCap), floor, openingPeek), peekCap),
  );
  const band = room - peek;

  // The whole story — its lines and the gaps between its blocks, the lede's
  // twice the rest — then the section gap, the odds or thread line and the row
  // of words above the dock. Measured where it can be; this arm is only the
  // first frame's stand-in.
  const story =
    input.storyContent !== undefined
      ? HANDLE + input.storyContent + ACTIONS_ROW + dock
      : above +
        STORY_LINES * body +
        Math.round(((STORY_BLOCKS - 2) * BLOCK_GAP_RATIO + LEDE_GAP_RATIO) * body) +
        AFTER_PROSE_GAP +
        SPACING.md +
        lineHeight(input, 'caption') +
        ACTIONS_ROW +
        dock;
  const full = Math.round(Math.max(peek, Math.min(story, storyCap)));
  const storyBand = room - full;

  return {
    width,
    header: topChrome,
    dock,
    peek,
    full,
    band,
    radius: Math.round(GLOBE_FILL * Math.min(width, band)),
    centerY: Math.round(topChrome + band / 2),
    storyBand,
    storyRadius: Math.round(GLOBE_FILL * Math.min(width, storyBand)),
    storyCenterY: Math.round(topChrome + storyBand / 2),
  };
}

/** The open sheet's ceiling: the window less the bar and the globe's floor. */
function storyCapOf(input: DeckLayoutInput): number {
  const { height, chromeHeight } = input;
  const room = Math.max(0, height - chromeHeight);
  if (input.opening && input.fontScale > 1.5) return room;
  const controls =
    HANDLE +
    ACTIONS_ROW +
    CONTROL_ROW +
    input.bottomInset +
    Math.max(CONTROL_ROW, lineHeight(input, 'body'));
  return Math.min(
    room,
    Math.max(controls, room - Math.max(BAND_MIN, Math.round(STORY_BAND_FRACTION * height))),
  );
}

/** The story column's width in a window: the window, up to `LAYOUT.readingMax`.
 *  The sheet, the swipe's pitch and the deck's slots stay the window's. */
export function readingWidth(width: number, left = 0, right = 0): number {
  return Math.max(0, Math.min(width - left - right, LAYOUT.readingMax));
}

/** Characters an em of body type is assumed to hold when bounding a story
 *  from below: a little over Source Sans's measured 2.38 (the last 400
 *  stories, wrapped with its real glyph widths), so lines are undercounted. */
const CHARS_PER_EM_BOUND = 2.5;

/** The characters a body line of the story's column is assumed to hold when
 *  bounding a story from below: about 50 on a phone, where one really holds
 *  ~43, and at most 70 in the widest column. */
export function lineCharsBound(input: DeckLayoutInput): number {
  const width = readingWidth(input.width, input.leftInset, input.rightInset);
  const line = Math.max(1, width - 2 * SPACING.articlePadding);
  return (
    (line / (input.bodySize * Math.min(input.fontScale, input.caps.body))) * CHARS_PER_EM_BOUND
  );
}

/**
 * Whether measuring today's cards (`StoryMeasure`) could change the open
 * sheet's height at all.
 *
 * Measuring lays out every card in the river off screen — ~44 of them, 742ms
 * of a 1,365ms arrival commit in a dev build on the emulator (2026-09-23) —
 * and it ran at every launch and every new build. On a phone its answer was
 * nearly always thrown away: since 2026-09-20 a typical story is several
 * lines past `storyCap`, so `full` is the cap whatever the measurement says.
 * So bound each card's height from *below*, from its characters — one title
 * line, lines counted at `lineCharsBound`, link syntax stripped — and
 * measure only when the bound for the card at `STORY_FIT_SHARE` could still
 * land under the cap: a tablet, small type, a day of short stories.
 */
export function openHeightNeedsMeasuring(
  input: DeckLayoutInput,
  stories: readonly (readonly string[])[],
): boolean {
  if (stories.length === 0) return false;
  const body = lineHeight(input, 'body');
  const perLine = lineCharsBound(input);
  const least =
    HANDLE +
    lineHeight(input, 'labelXs') +
    SPACING.xs +
    lineHeight(input, 'title') +
    SPACING.sm +
    // The footer's row under every story (`StoryFooter`), whatever its length.
    ACTIONS_ROW +
    CONTROL_ROW +
    input.bottomInset;
  const bounds = stories.map((sentences) => {
    let lines = 0;
    for (const sentence of sentences) {
      // `[China](country:CN)` prints as `China`.
      const shown = sentence.replace(/\]\([^)]*\)/g, '').replace(/[[\]*_]/g, '');
      lines += Math.max(1, Math.ceil(shown.length / perLine));
    }
    const gaps = Math.round(Math.max(0, sentences.length - 1) * BLOCK_GAP_RATIO * body);
    return least + lines * body + gaps;
  });
  const sorted = [...bounds].sort((a, b) => a - b);
  const rank = Math.max(0, Math.ceil(STORY_FIT_SHARE * sorted.length) - 1);
  return (sorted[rank] ?? 0) < storyCapOf(input);
}
