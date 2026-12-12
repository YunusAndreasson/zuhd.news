import { DARK_COLORS, FONT_SOURCE, makeTypography, RADIUS } from '../constants/theme';
import {
  BAND_MIN,
  BLOCK_GAP_RATIO,
  computeDeckLayout,
  type DeckLayoutInput,
  globeCanvasHeight,
  LEDE_GAP_RATIO,
  lineCharsBound,
  openHeightNeedsMeasuring,
  openStoryHeight,
  PULL_RESISTANCE,
  readingWidth,
  sheetTranslation,
} from '../lib/deck-layout';
import { makeMarkdownStyles } from '../lib/markdown';

// Line heights for a 360-wide window (type scale 0.96: caption 12, labelXs 11,
// title 20, body 16) and a 430-wide one (scale 1.1: 14, 12, 23, 19), at the
// 1.55 body leading. The arithmetic under test takes the lines as given, so
// the fixtures stand however the variants' leading moves.
const SMALL_LINES = { caption: 18.6, labelXs: 17.05, title: 24, body: 24.8 };
const LARGE_LINES = { caption: 21.7, labelXs: 18.6, title: 27.6, body: 29.45 };
const CAPS = { caption: 1.5, labelXs: 1.4, title: 1.3, body: 1.5 };

function tall(overrides: Partial<DeckLayoutInput> = {}): DeckLayoutInput {
  return {
    width: 430,
    height: 932,
    chromeHeight: 171,
    bottomInset: 34,
    fontScale: 1,
    bodySize: 19,
    lines: LARGE_LINES,
    caps: CAPS,
    ...overrides,
  };
}

function small(overrides: Partial<DeckLayoutInput> = {}): DeckLayoutInput {
  return {
    width: 360,
    height: 640,
    chromeHeight: 128,
    bottomInset: 24,
    fontScale: 1,
    bodySize: 16,
    lines: SMALL_LINES,
    caps: CAPS,
    ...overrides,
  };
}

describe('globe under the opaque sheet', () => {
  it.each([small(), tall(), wide(), small({ opening: true, fontScale: 2 })])(
    'covers the rounded corners through open, close and refresh at $width × $height',
    (input) => {
      const { full, peek, centerY, storyCenterY } = computeDeckLayout(input);
      const travel = Math.max(1, full - peek);
      const canvas = globeCanvasHeight(input.height, peek);
      expect(canvas).toBeLessThan(input.height);
      const maxDrag = travel + peek * PULL_RESISTANCE;
      for (const offset of [0, travel / 2, travel, maxDrag, maxDrag + 1, maxDrag + 10000]) {
        const shift = sheetTranslation(offset, travel, peek);
        if (offset <= maxDrag) expect(shift).toBe(offset);
        const lift = (centerY - storyCenterY) * Math.max(0, 1 - offset / travel);
        const sheetTop = input.height - full + shift;
        expect(canvas - lift).toBeGreaterThanOrEqual(sheetTop + RADIUS.floating);
      }
    },
  );

  it('keeps the whole canvas when the sheet cannot hide a strip', () => {
    expect(globeCanvasHeight(320, 24)).toBe(320);
  });
});

describe('computeDeckLayout', () => {
  it('sizes the resting card from its type on a small phone', () => {
    const layout = computeDeckLayout(small());
    // 16 handle + 17 kicker + 4 + 48 title + 8 + 3×25 hook + 16 + 72 dock (48 row + 24 inset)
    expect(layout.dock).toBe(72);
    expect(layout.peek).toBe(256);
    expect(layout.band).toBe(256);
    expect(layout.radius).toBe(118);
    expect(layout.centerY).toBe(256);
  });

  it('keeps the globe its share of the window when the type grows', () => {
    const layout = computeDeckLayout(small({ fontScale: 1.3 }));
    // The card wants 296; the globe's 34% floor caps it, and the hook runs
    // on under the dock.
    expect(layout.peek).toBe(294);
    expect(layout.band).toBe(218);
  });

  it('never lets the globe band drop under the absolute minimum', () => {
    const layout = computeDeckLayout(small({ height: 480, fontScale: 1.5 }));
    expect(layout.band).toBeGreaterThanOrEqual(BAND_MIN);
  });

  it('spends a tall phone on the globe, not on white space', () => {
    const layout = computeDeckLayout(tall());
    // 16 + 19 + 4 + 56 + 8 + 3×29 + 16 + 82
    expect(layout.peek).toBe(288);
    expect(layout.band).toBe(473);
    expect(layout.radius).toBe(198);
  });

  it('opens every story to one height, leaving the globe a band under the bar', () => {
    const layout = computeDeckLayout(small());
    // The longest story wants 657; the 140pt band caps it.
    expect(layout.full).toBe(640 - 128 - BAND_MIN);
    expect(layout.storyBand).toBe(BAND_MIN);
    expect(layout.storyRadius).toBe(64);
    expect(layout.storyCenterY).toBe(128 + BAND_MIN / 2);
  });

  it('stops at the longest story when the window has room to spare', () => {
    // 1300, not 1100: once every block draws its own paragraph gap the
    // estimate outgrew a 1100pt window, where `storyCap` — not the story —
    // decided the height and this test stopped testing what it says.
    const layout = computeDeckLayout(tall({ height: 1300 }));
    // 16 + 19 + 4 + 56 + 8 + 15×29 story + 50 block gaps + 16 section gap
    // + 16 + 22 odds + 40 actions + 82 dock
    //
    // 15 is STORY_LINES: the writer's 560-character ceiling counted per block
    // at ~43 characters a line. 50 is the four gaps between five blocks: the
    // lede's (`mdStyles.lede`, 20) and three paragraphs' (`mdStyles.sentence`,
    // 10 each). STORY_LINES moves with the writer's budget;
    // `scripts/lib/article-budget.test.js` is what holds them together.
    expect(layout.full).toBe(764);
    expect(layout.storyBand).toBe(1300 - 171 - 764);
  });

  it('lets the globe band cap the estimate on a real phone', () => {
    // The stand-in estimate no longer fits a 932pt window — it is the worst
    // case the writer's ceiling allows, set as five separate paragraphs — so
    // `storyCap` binds and the globe keeps its 20%. This is the first frame
    // only: `StoryMeasure` replaces it with the day's measured cards.
    const layout = computeDeckLayout(tall());
    expect(layout.full).toBe(932 - 171 - Math.round(0.2 * 932));
    expect(layout.storyBand).toBe(Math.round(0.2 * 932));
  });

  it('opens to the measured card height once there is one, not the estimate', () => {
    const estimated = computeDeckLayout(tall({ height: 1100 }));
    // 16 handle + a 300pt card + the footer's 40pt row + 82 dock
    const measured = computeDeckLayout(tall({ height: 1100, storyContent: 300 }));
    expect(measured.full).toBe(438);
    expect(measured.full).toBeLessThan(estimated.full);
    // The peek does not depend on it.
    expect(measured.peek).toBe(estimated.peek);
  });

  it('never opens shorter than the resting card, however short today is', () => {
    const layout = computeDeckLayout(small({ storyContent: 40 }));
    expect(layout.full).toBe(layout.peek);
  });

  it('keeps the globe a fifth of a tall window with a story open', () => {
    const layout = computeDeckLayout(tall());
    expect(layout.full).toBe(932 - 171 - Math.round(0.2 * 932));
  });
});

describe('openStoryHeight', () => {
  it('fits three in four of the day whole, not the one tallest card', () => {
    // Today's 22 cards as measured on a 411dp emulator, one of them carrying a
    // market line.
    const day = [
      353, 353, 353, 383, 383, 384, 384, 414, 414, 414, 414, 414, 414, 414, 444, 444, 444, 444, 445,
      445, 445, 475,
    ];
    expect(openStoryHeight(day)).toBe(444);
  });

  it('fits the only card whole, and waits for one', () => {
    expect(openStoryHeight([401.5])).toBe(402);
    expect(openStoryHeight([])).toBeUndefined();
  });
});

// A short, wide window: a tablet in landscape, an unfolded phone.
function wide(overrides: Partial<DeckLayoutInput> = {}): DeckLayoutInput {
  return {
    width: 1280,
    height: 800,
    chromeHeight: 96,
    bottomInset: 24,
    fontScale: 1,
    bodySize: 19,
    lines: LARGE_LINES,
    caps: CAPS,
    ...overrides,
  };
}

describe('a wide window', () => {
  it('sets the story in a column no wider than a reading line wants', () => {
    expect(readingWidth(360)).toBe(360);
    expect(readingWidth(430)).toBe(430);
    for (const width of [700, 900, 1280]) expect(readingWidth(width)).toBe(560);
  });

  it('sizes the sheet from the type and the height, not the width', () => {
    const at = (width: number) => computeDeckLayout(wide({ width }));
    for (const width of [700, 1280]) {
      expect(at(width).peek).toBe(at(430).peek);
      expect(at(width).full).toBe(at(430).full);
      expect(at(width).band).toBe(at(430).band);
    }
  });

  it('sizes the globe by its band when the window is short, by its width when narrow', () => {
    const landscape = computeDeckLayout(wide());
    expect(landscape.radius).toBe(Math.round(0.46 * landscape.band));
    const portrait = computeDeckLayout(wide({ width: 800, height: 1280 }));
    expect(portrait.radius).toBe(Math.round(0.46 * Math.min(800, portrait.band)));
    const square = computeDeckLayout(wide({ width: 900, height: 900 }));
    expect(square.radius).toBe(Math.round(0.46 * Math.min(900, square.band)));
  });

  it('bounds a line at no more characters than the widest column holds', () => {
    for (let width = 320; width <= 1400; width += 20) {
      expect(lineCharsBound(wide({ width }))).toBeLessThanOrEqual(70);
    }
    for (const phone of [tall(), small()]) {
      expect(lineCharsBound(phone)).toBeGreaterThanOrEqual(48);
      expect(lineCharsBound(phone)).toBeLessThanOrEqual(55);
    }
  });
});

describe('openHeightNeedsMeasuring', () => {
  // A typical story at the writer's budget: ~480 characters over five blocks.
  const typical = [
    'Kyiv — A machine gun, not a missile, sank a Russian drone boat on Monday.',
    "Until now only a warship's guns could counter a drone boat, which made each one a costly target to defend.",
    'Ukraine says a Sargan drone boat carried the gun and sank a Russian boat of the same kind near Crimea, a first for either navy in the war.',
    'Russia has not confirmed the loss, and no independent footage has been released to verify the claim so far.',
    'Both navies are expected to arm more unmanned boats with guns in the coming months, analysts said.',
  ];
  const short = ['A short hook.', 'Why it matters.', 'How.', 'Next.'];

  it('skips the measurement on a phone, where the cap decides the height anyway', () => {
    // Measuring every card was 742ms of a 1,365ms arrival commit (dev build).
    const stories = Array.from({ length: 44 }, () => typical);
    expect(openHeightNeedsMeasuring(tall(), stories)).toBe(false);
    expect(computeDeckLayout(tall()).full).toBe(
      computeDeckLayout(tall({ storyContent: 10_000 })).full,
    );
  });

  it('measures when a day of short stories could fit under the cap', () => {
    const stories = Array.from({ length: 44 }, () => short);
    expect(openHeightNeedsMeasuring(tall(), stories)).toBe(true);
  });

  it('measures on a tall window, where the cap leaves room for a whole story', () => {
    const stories = Array.from({ length: 44 }, () => typical);
    expect(openHeightNeedsMeasuring(tall({ width: 1024, height: 1366 }), stories)).toBe(true);
  });

  it('measures in a wide window, whose column holds more of a story on a line', () => {
    const stories = Array.from({ length: 44 }, () => typical);
    expect(openHeightNeedsMeasuring(wide(), stories)).toBe(true);
    expect(openHeightNeedsMeasuring(wide({ width: 430 }), stories)).toBe(false);
  });

  it('counts a link as the words it prints, not its markdown', () => {
    const linked = typical.map((t) => `[${t}](country:UA)`);
    const stories = Array.from({ length: 44 }, () => linked);
    expect(openHeightNeedsMeasuring(tall(), stories)).toBe(false);
    expect(openHeightNeedsMeasuring(tall(), [])).toBe(false);
  });
});

// The estimate counts the renderer's gaps as fractions of a body line, and
// neither file reads the other's numbers: this is what keeps them one.
describe('the gaps the estimate counts', () => {
  const typography = makeTypography(1);
  const md = makeMarkdownStyles(DARK_COLORS, FONT_SOURCE, typography);
  const line = typography.sizeBase * typography.leadingBody;

  it('are the paragraph gap the renderer draws', () => {
    expect(Number(md.sentence.marginBottom) / line).toBeCloseTo(BLOCK_GAP_RATIO, 6);
  });

  it('are the lede’s gap, twice a paragraph’s', () => {
    expect(Number(md.lede.marginBottom) / line).toBeCloseTo(LEDE_GAP_RATIO, 6);
    expect(LEDE_GAP_RATIO).toBeCloseTo(2 * BLOCK_GAP_RATIO, 6);
  });
});

it('measures the same reading column shown between either side bar', () => {
  expect(readingWidth(600, 0, 72)).toBe(528);
  expect(readingWidth(600, 72, 0)).toBe(528);
  expect(readingWidth(1200, 40, 72)).toBe(560);
  expect(lineCharsBound(wide({ width: 600, leftInset: 20, rightInset: 52 }))).toBe(
    lineCharsBound(wide({ width: 528 })),
  );
});

it('leaves a reachable footer and scrollable story in short landscape windows at large type', () => {
  const layout = computeDeckLayout(wide({ height: 320, chromeHeight: 90, fontScale: 2 }));
  expect(layout.full - layout.peek).toBeGreaterThanOrEqual(40);
  expect(layout.full - layout.dock - 16 - 40).toBeGreaterThanOrEqual(48);
  expect(layout.storyBand).toBeGreaterThan(0);
});

it('gives an enlarged opener a scrollable resting card and a reachable expanded stop', () => {
  for (const fontScale of [2, 3.12]) {
    const normal = computeDeckLayout(small({ fontScale }));
    const opened = computeDeckLayout(small({ fontScale, opening: true }));
    expect(opened.peek).toBeGreaterThan(normal.peek);
    expect(opened.full).toBeGreaterThan(opened.peek);
    expect(opened.full).toBeLessThanOrEqual(640 - 128);
  }
});
