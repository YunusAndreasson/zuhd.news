import { CHOKEPOINT_DISRUPTED } from '@shared/chokepoint-thresholds';
import { UMM_AL_QURA } from '@shared/prayer';
import { memo, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Canvas, Circle, DashPathEffect, Line, Path, vec } from 'react-native-skia';
import { BLACK, type ColorPalette } from '../constants/theme';
import { useTheme } from '../hooks/useTheme';
import { canvasPalette } from '../lib/wide-color';
import { NIGHT_DEPTHS } from './globe/night';
import { ListRow, ROW_LEADING } from './ListRow';
import { type Mark, MarkGlyph } from './MarkGlyph';
import { SectionLabel } from './MenuRow';
import { Text } from './primitives';

/**
 * What each mark on the globe means.
 *
 * The globe had no key. The web map has one beside its filter chips; on the
 * phone the only way to learn a mark was to tap it and read the sheet it
 * opened, which works for a reader who already believes the dots are
 * addressable and for nobody else. It is also the accessible path the globe's
 * gesture layer cannot be: every mark is described here in words.
 *
 * **Drawn from the globe's own vocabulary.** The glyph paths are the ones
 * `MiniGlobe` stamps (`disaster-glyphs.ts`, `overlay-glyphs.ts`) and the
 * colours are its `mark*` tokens, so the key cannot show a shape or a hue the
 * globe does not. Sizes are the globe's; nothing here is a picture of a mark.
 * The strait threshold is printed from the constant the globe tests against.
 */

const BOX = ROW_LEADING;
const C = BOX / 2;

/** A mark the globe stamps from a glyph (`MarkGlyph`), or one it draws as
 *  circles, which only the key draws again. */
type KeyEntry = { label: string; meaning: string } & (
  | { mark: Mark }
  | { draw: (colors: ColorPalette) => ReactNode }
);

const STORIES: readonly KeyEntry[] = [
  {
    label: 'coverage',
    meaning:
      'A glow where reporting is concentrated. Tap a place to open its story or choose from several stories, newest first. Older coverage opens the country when no current story matches.',
    draw: (colors) => (
      <>
        <Circle cx={C} cy={C} r={11} color={colors.textEmphasis} opacity={0.08} />
        <Circle cx={C} cy={C} r={7} color={colors.textEmphasis} opacity={0.16} />
      </>
    ),
  },
  {
    label: 'story',
    meaning:
      'A place in the news, in its category’s colour: politics, economy, science, tech. Larger the more it was reported, fainter as it ages. A white number beside it is how many stories there you have not read yet.',
    draw: (colors) => (
      <>
        <Circle cx={C} cy={C} r={6.7} color={colors.bg} />
        <Circle cx={C} cy={C} r={5.5} color={colors.markPolitics} />
      </>
    ),
  },
  {
    // `read`, the dock's word: the track's hairlines and this ring are one set.
    label: 'read',
    meaning: 'A place whose stories you have all read. Tap it to open the newest again.',
    draw: (colors) => (
      <Circle
        cx={C}
        cy={C}
        r={3.5}
        color={colors.markEconomy}
        style="stroke"
        strokeWidth={1.2}
        opacity={0.7}
      />
    ),
  },
  {
    label: 'contested',
    meaning: 'A story its sources disagree sharply about.',
    draw: (colors) => (
      <>
        <Circle cx={C} cy={C} r={5.5} color={colors.markScience} />
        <Circle
          cx={C}
          cy={C}
          r={8.5}
          color={colors.markContested}
          style="stroke"
          strokeWidth={1.2}
          opacity={0.85}
        />
      </>
    ),
  },
  {
    label: 'sources',
    meaning:
      'Dashed lines to the story in front from where its sources are based. None is drawn for a source in the same place.',
    // The globe's dash, drawn a step stronger: at the globe's weight the key
    // showed an empty square.
    draw: (colors) => (
      <Path
        path={`M 2 ${C + 6} Q ${C} ${C - 10} ${BOX - 2} ${C + 6}`}
        color={colors.accent}
        style="stroke"
        strokeWidth={1}
        opacity={0.7}
      >
        <DashPathEffect intervals={[6, 3]} />
      </Path>
    ),
  },
];

const SHIPPING: readonly KeyEntry[] = [
  {
    label: 'strait',
    // The two rows under it say what its colours mean. This one used to say
    // "red when squeezed, slate otherwise", beside a squeezed mark drawn gold
    // and a busier one drawn teal.
    meaning:
      'A shipping strait. The arrow and the figure are its ships over the past week, as in the strip: green ↑ more, red ↓ fewer. Its shape and colour are its traffic against its 90-day average. Ships are counted from the positions they broadcast: one with its transponder off is not counted.',
    mark: { kind: 'strait', state: 'rest' },
  },
  {
    label: 'strait, squeezed',
    meaning: `Traffic ${Math.round(CHOKEPOINT_DISRUPTED * 100)}% or more below that average: the shores close in.`,
    mark: { kind: 'strait', state: 'pinch' },
  },
  {
    label: 'strait, busier',
    meaning: `Traffic more than ${Math.round(CHOKEPOINT_DISRUPTED * 100)}% above that average, usually ships rerouted from a strait that is not: the shores open.`,
    mark: { kind: 'strait', state: 'surge' },
  },
  {
    label: 'exchange',
    meaning:
      'A stock exchange over the past week, as in the strip: green ↑ up, red ↓ down, − unchanged. * marks an older quote. A numbered circle is several exchanges close together; tap it for all of them, or zoom in to separate them.',
    mark: { kind: 'market', direction: 'up' },
  },
  {
    label: 'selected',
    meaning: 'The place of the market, strait or currency whose card is open.',
    draw: (colors) => (
      <Circle
        cx={C}
        cy={C}
        r={11}
        color={colors.textEmphasis}
        style="stroke"
        strokeWidth={1.5}
        opacity={0.9}
      />
    ),
  },
];

const CRISES: readonly KeyEntry[] = [
  {
    label: 'disaster',
    meaning:
      'An earthquake, cyclone, flood or other natural hazard on the UN–EU disaster alert system.',
    mark: { kind: 'gdacs', eventtype: 'EQ' },
  },
  {
    label: 'hunger',
    meaning: 'An area in food crisis or worse on the IPC scale. The column fills with the phase.',
    mark: { kind: 'famine', blocks: 2 },
  },
  {
    label: 'fire',
    meaning: 'Heat a satellite saw where a story is: a fire, a strike, a flare.',
    mark: { kind: 'thermal' },
  },
  {
    label: 'conflict',
    meaning:
      'Fighting or unrest on the latest day the conflict data covers. Larger where more people were killed. A red number beside it is how many events are close together.',
    mark: { kind: 'conflict' },
  },
  {
    label: 'genocide',
    meaning: 'A situation a UN body has determined to be genocide.',
    mark: { kind: 'genocide' },
  },
];

const [CIVIL, NAUTICAL] = NIGHT_DEPTHS;

const TIME: readonly KeyEntry[] = [
  {
    label: 'night',
    meaning: `The dark side, deepening where the sun is ${CIVIL}°, ${NAUTICAL}° and ${UMM_AL_QURA.fajrAngle}° below the horizon. The last is where Fajr begins. The lights on it are capitals.`,
    // Ground, then the steps the globe stacks on it, darker toward the middle.
    draw: (colors) => (
      <>
        <Circle cx={C} cy={C} r={11} color={colors.textSecondary} opacity={0.45} />
        <Circle cx={C} cy={C} r={11} color={BLACK} opacity={0.2} />
        <Circle cx={C} cy={C} r={8} color={BLACK} opacity={0.2} />
        <Circle cx={C} cy={C} r={5} color={BLACK} opacity={0.2} />
      </>
    ),
  },
  {
    label: 'prayer lines',
    meaning: `Where Fajr, Dhuhr, Asr, Maghrib and Isha are entering now, by Umm al-Qura: Fajr at ${UMM_AL_QURA.fajrAngle}° below the horizon, Isha ${UMM_AL_QURA.ishaIntervalMin} minutes after Maghrib, Asr at a shadow length of ${UMM_AL_QURA.shadowLength}. A line stops where the prayer has no time: there the sun never reaches that angle.`,
    draw: (colors) => (
      <Line p1={vec(1, C)} p2={vec(BOX - 1, C)} color={colors.markPrayer} strokeWidth={1.4}>
        <DashPathEffect intervals={[4, 3]} />
      </Line>
    ),
  },
  {
    label: 'Makkah',
    meaning: 'The Kaaba, which every prayer faces. A small gold light, never a story.',
    // The globe's glow, in the layers it stacks (`MAKKAH_GLOW_LAYERS`).
    draw: (colors) => (
      <>
        <Circle cx={C} cy={C} r={10} color={colors.dome} opacity={0.08} />
        <Circle cx={C} cy={C} r={5} color={colors.dome} opacity={0.2} />
        <Circle cx={C} cy={C} r={1.6} color={colors.dome} opacity={0.9} />
      </>
    ),
  },
];

/** Four groups, so a reader looking for one mark scans a heading, not a
 *  column of rows: what the news is, what moves goods and money, what befalls
 *  people, and the time of day the globe shows. */
const SECTIONS: readonly { label: string; entries: readonly KeyEntry[] }[] = [
  { label: 'stories', entries: STORIES },
  { label: 'shipping & markets', entries: SHIPPING },
  { label: 'crises', entries: CRISES },
  { label: 'time of day', entries: TIME },
];

const KeyRow = memo(function KeyRow({ entry, first }: { entry: KeyEntry; first: boolean }) {
  const colors = canvasPalette(useTheme().colors);
  return (
    <ListRow
      title={entry.label}
      first={first}
      accessibilityLabel={`${entry.label}: ${entry.meaning}`}
      leading={
        <Canvas style={styles.glyph} pointerEvents="none">
          {'mark' in entry ? <MarkGlyph mark={entry.mark} colors={colors} /> : entry.draw(colors)}
        </Canvas>
      }
    >
      <Text variant="caption">{entry.meaning}</Text>
    </ListRow>
  );
});

export const SheetMapKeyPage = memo(function SheetMapKeyPage() {
  return (
    <View>
      {SECTIONS.map((section, s) => (
        <View key={section.label}>
          <SectionLabel label={section.label} first={s === 0} />
          {section.entries.map((entry, i) => (
            <KeyRow key={entry.label} entry={entry} first={i === 0} />
          ))}
        </View>
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  glyph: { width: BOX, height: BOX },
});
