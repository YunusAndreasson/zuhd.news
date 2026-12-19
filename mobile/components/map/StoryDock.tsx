import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { type AccessibilityActionEvent, StyleSheet, View } from 'react-native';
import Animated, {
  type SharedValue,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { mixHex, SPACING, withAlpha } from '../../constants/theme';
import { useScrub } from '../../hooks/useScrub';
import { useStoryArrivals } from '../../hooks/useStoryArrivals';
import { useTheme } from '../../hooks/useTheme';
import { announce } from '../../lib/announce';
import { nearestIndex } from '../../lib/arrays';
import { CONTROL_ROW } from '../../lib/deck-layout';
import { largeContent } from '../../lib/large-content';
import { useReadSlugs } from '../../lib/read-store';
import { positionAt, runMarks, timeTrackLayout } from '../../lib/time-track';
import { Icon, IconButton, Text } from '../primitives';
import { MARK_LABEL_WIDTH, ScrubBar, ScrubTooltip } from '../ScrubBar';

/**
 * The dock: where the reader is in the day, in one row at the foot of the
 * screen, where a thumb already is.
 *
 * `[ story track ]`, with `‹ 3 new` floating over its left end — the track
 * scrubs the day's cycles, newest story at its left end (each segment is its
 * story's category hue). It is pinned to the
 * screen, not to the sheet, so it is in the same place whether a story is at
 * rest or open: the row used to sit on top of the sheet, which put it
 * mid-screen at rest and near the top when a story was open — nowhere a thumb
 * holding the phone could reach.
 *
 * **The swipe is the way through (2026-09-22, the user's request).** The row
 * ended in two circles until then: `⌃` opened the story and closed it again,
 * and `›` was the next story (`StoryDeck.step`). Both were copies of a gesture
 * the sheet already answers — the card swipes sideways to the next story, the
 * sheet pulls up to read and down to put the story back, and a tap on the
 * globe above an open story puts it down too — so the track has the row to
 * itself. Screen readers keep both moves: the card's `next story` / `previous
 * story` actions and the sheet handle's adjustable value.
 *
 * **What arrived is visible from the dock (2026-09-21).** When new stories sit
 * between the head of the river and the story in front — a refresh put them
 * ahead of where the reader was — `‹ 3 new` floats
 * over the track's left end and jumps to the newest of them. It is a pill in
 * the sheet's control material (`playerBg`, a hairline edge), not a badge: ink, no colour, no count
 * on the icon, and it goes when the reader reaches the arrivals. Merely
 * skipping unread stories does not create a notice. The track itself carries no mark for new stories: a dashed
 * rule over their segments was drawn for a day (2026-09-21) and removed at
 * the user's request (2026-09-22) — a second row that said what each card's
 * `· new` and this pill already say.
 *
 * There is no list of every story: one was tried (`IndexSheet`, twice) and
 * the reader did not want it — the track and the swipe are the way through.
 * The menu stays at the top right of the map: it is opened a few times a
 * week, and thumb reach is for what is used every session. The briefing's ▶
 * was the first of this row's circles until 2026-09-21, when the user asked
 * for it at the top beside the menu (`MapHeader`).
 */

/**
 * Which story a fraction of the track points at: the nearest one placed at
 * its time, or the equal segment under it before the track is measured.
 */
function storyAt(fraction: number, count: number, centers: readonly number[] | null): number {
  'worklet';
  if (centers && centers.length === count && count > 0) return nearestIndex(centers, fraction);
  return Math.max(0, Math.min(count - 1, Math.ceil(fraction * count) - 1));
}

const ADJUST_ACTIONS = [{ name: 'increment' }, { name: 'decrement' }];

export const StoryDock = memo(function StoryDock({
  refreshing = false,
  index,
  count,
  position,
  committedPosition,
  onScrubSeek,
  requestEpoch,
  onSeek,
  onClaim,
  timeAt,
  categoryAt,
  titleAt,
  ages,
  mostCovered,
  hues,
  fresh,
  slugs,
  anchorSlug,
  open = false,
}: {
  /** A pull on the resting sheet is checking for a new cycle. */
  refreshing?: boolean;
  /** The committed story. `count` is the end card. */
  index: number;
  /** Stories in the river. */
  count: number;
  /** The deck's live position, in stories. */
  position: SharedValue<number>;
  /** Shared with the deck: a swipe starts at the released scrub target. */
  committedPosition?: SharedValue<number>;
  onScrubSeek?: (index: number, slug?: string, cameraEpoch?: number) => void;
  requestEpoch?: SharedValue<number>;
  /** Jump to a story from the track. */
  onSeek?: (index: number) => void;
  /** UI worklet: a scrub supersedes pending camera input immediately. */
  onClaim?: () => void;
  /** When a story ran (`5h ago`): what the tooltip says, large, while the
   *  finger scrubs. */
  timeAt: (index: number) => string;
  /** A story's category, the tooltip's quieter second line. */
  categoryAt?: (index: number) => string;
  /** A story's headline, under them: which story the finger is on. */
  titleAt?: (index: number) => string;
  /** Per story, how long before the river's day ends it ran, in ms: which
   *  cycle it sits in on the track. Without it the track has no cycles. */
  ages?: readonly number[];
  /** Per story: over the most-covered bar — its cell stands taller while
   *  unread. No count is printed (2026-09-24). */
  mostCovered?: readonly boolean[];
  /** One category hue per story, for the track's segments. */
  hues?: readonly string[];
  /** Per story: arrived since the reader last had the feed — counted for a
   *  screen reader; the track draws nothing for it. */
  fresh?: readonly boolean[];
  /** Per story, its slug: what the read store is keyed on. */
  slugs?: readonly string[];
  /** The held story during a feed insertion, before its index is remapped. */
  anchorSlug?: string;
  /** A story is open: `save · share · sources` sit just over the dock, and
   *  the `‹ n new` pill is not shown beside them. (It also drew a rule over
   *  the dock until 2026-10-03; the user asked for the row's two rules gone.) */
  open?: boolean;
}) {
  const { colors, resolvedAppearance } = useTheme();
  // Read is subscribed here, not on the screen. A story turns read two
  // seconds into every landing (`useReadTracking`), and the only things that
  // change are this track and the pill below; subscribed in `HomeScreen`, each
  // read re-rendered the screen, the sheet and the header with it (profiled
  // 2026-09-22).
  const readSlugs = useReadSlugs();
  const read = useMemo(() => slugs?.map((slug) => readSlugs.has(slug)), [slugs, readSlugs]);
  const unreadNew = useStoryArrivals(slugs, index, anchorSlug);
  const { count: newCount } = unreadNew;
  const onNewPress = useMemo(
    () =>
      unreadNew.first >= 0 && onSeek
        ? () => {
            onSeek(unreadNew.first);
          }
        : undefined,
    [unreadNew.first, onSeek],
  );
  const insets = useSafeAreaInsets();
  // Only a refresh takes the track's row, and only for the second it runs. A
  // live Red alert took it too until 2026-09-30, for as long as it was live —
  // days, for a cyclone — and the reader lost the day's scrubber with it; the
  // alert is `AlertPill`, under the gauges, now.
  const status = refreshing ? 'checking for new stories' : null;
  // The status line is a live region, which only Android speaks.
  useEffect(() => {
    if (status) announce(status, { liveRegion: true });
  }, [status]);

  // The thumb's place: the right edge of the story in front's segment. The
  // deck writes it unless a finger is scrubbing the track itself. Nothing is
  // filled to it any more — the segments say what has been read.
  const fraction = useSharedValue(0);
  // The track is the day's cycles side by side (2026-10-12, the user's
  // request), newest at the left: no room goes to the hours between two
  // cycles, when nothing is published. It was the day to scale from
  // 2026-09-23. It is laid out in points, once the track is measured.
  const [trackWidth, setTrackWidth] = useState(0);
  const day = useMemo(
    () =>
      ages && ages.length === count && trackWidth > 0 ? timeTrackLayout(ages, trackWidth) : null,
    [ages, count, trackWidth],
  );
  const centers = useMemo(
    () => (day ? day.centers.map((c) => c / trackWidth) : null),
    [day, trackWidth],
  );
  // Each cycle says when it ran, in the kicker's own words less `ago`: the
  // distance along the track no longer says it. A date (a story pinned in
  // from another week) is wider than a word's room, so it goes unsaid.
  const marks = useMemo(() => {
    if (!day) return undefined;
    return runMarks(
      day.runs,
      trackWidth,
      (i) => {
        const when = timeAt(i);
        return when.endsWith(' ago') ? when.slice(0, -4) : when === 'now' ? when : '';
      },
      MARK_LABEL_WIDTH,
      SPACING.xs,
    );
  }, [day, trackWidth, timeAt]);
  const stepAt = useMemo(
    () =>
      centers
        ? (f: number) => {
            'worklet';
            return storyAt(f, count, centers);
          }
        : undefined,
    [centers, count],
  );
  // Preview the destination's full category hue on the same UI-thread frame
  // as the thumb moves, without waiting for a committed story or React render.
  const destinationHue = useDerivedValue(
    () => hues?.[storyAt(fraction.value, count, centers)] ?? colors.textEmphasis,
  );
  // The tooltip says when, large, and nothing else loud (2026-09-22, the
  // user's request). It led with `12 of 48` over `politics · 12h ago` in
  // 11pt secondary ink, and when is what a reader scrubbing a day in time
  // order is reading for: the position is on the track under the finger.
  // The words are the card's kicker's, so the tooltip and the card it lands
  // on agree.
  const labelFor = useCallback(
    (f: number) => timeAt(storyAt(f, count, centers)),
    [timeAt, count, centers],
  );
  const detailFor = useCallback(
    (f: number) => {
      const i = storyAt(f, count, centers);
      return categoryAt?.(i) ?? '';
    },
    [categoryAt, count, centers],
  );
  // **And which story** (2026-10-03). A run's stories share one time, so the
  // tooltip read `8h ago · politics` for sixteen stories in a row and the
  // finger chose among them blind; the headline is what a reader scrubbing
  // for a story is looking for. When still leads, at its size.
  const captionFor = useMemo(
    () => (titleAt ? (f: number) => titleAt(storyAt(f, count, centers)) : undefined),
    [titleAt, count, centers],
  );
  // Each segment in its story's category hue — the globe's beacons and the
  // card's category word, so a teal segment is a teal light — a touch below
  // full: at full strength the row was the loudest colour on the sheet after
  // the globe, and it pulled the eye off the headline. **A read story fades to a
  // hairline** (2026-09-22, the user's request): a far quieter step of its
  // hue at a third of the height, so what is left to read is the part of the
  // track with weight, and the difference is a shape as well as a colour.
  // It was a position fill until then — everything left of the story in front
  // a step quieter — which called a story read because the reader was past
  // it: new stories arriving at the head, and every story a scrub jumped
  // over, looked read. The raised current-story marker carries its full hue
  // separately.
  const tints = useMemo(() => {
    if (!hues || hues.length !== count) return null;
    const tint = (mix: number) => hues.map((hue) => mixHex(hue, colors.sheetBg, mix));
    const unread = tint(UNREAD_MIX[resolvedAppearance]);
    const faded = tint(READ_MIX[resolvedAppearance]);
    return read?.length === count ? unread.map((c, i) => (read[i] ? (faded[i] ?? c) : c)) : unread;
  }, [hues, count, read, colors.sheetBg, resolvedAppearance]);
  const handleCommit = useCallback(
    (f: number, cameraEpoch?: number) => {
      const i = storyAt(f, count, centers);
      if (onScrubSeek) onScrubSeek(i, slugs?.[i], cameraEpoch);
      else onSeek?.(i);
    },
    [onSeek, onScrubSeek, count, centers, slugs],
  );
  // Settle on UI at release, including taps on the already-selected story.
  // Doing this in the JS commit can pull a newer held drag to the old target.
  const snapTo = useCallback(
    (f: number) => {
      'worklet';
      return centers?.[storyAt(f, count, centers)] ?? f;
    },
    [count, centers],
  );
  const commitOnUI = useMemo(
    () => (f: number) => {
      'worklet';
      if (!committedPosition) return;
      const target = storyAt(f, count, centers);
      committedPosition.value = target;
      position.value = target;
    },
    [committedPosition, position, count, centers],
  );

  const scrub = useScrub({
    fraction,
    detents: count,
    steps: count,
    stepAt,
    labelFor,
    detailFor,
    captionFor,
    onCommit: handleCommit,
    requestEpoch,
    onCommitUI: commitOnUI,
    snapTo,
    onClaim,
    // Never wider than the track it rides: clamped at both ends, a box wider
    // than its track would hang off the screen.
    tooltipWidth: titleAt ? Math.min(PREVIEW_WIDTH, trackWidth || PREVIEW_WIDTH) : TOOLTIP_WIDTH,
    enabled: count > 0 && !!onSeek,
  });
  const holding = scrub.holding;
  // The pill steps aside while a finger scrubs: the preview hangs over the
  // track's left end, where the pill is, and the two crowded each other. A
  // switch, never a fade (a translucent view with children is drawn off
  // screen on iOS), and decided on the UI thread: the pill often mounts as a
  // scrub drops, while `holding` is still changing.
  const pillStyle = useAnimatedStyle(() => {
    if (globalThis.__RUNTIME_KIND === 1) return {};
    return { opacity: holding.value ? 0 : 1 };
  });
  useAnimatedReaction(
    () => ({ p: position.value, held: holding.value }),
    ({ p, held }, previous) => {
      if (held) return;
      // A drop: straight to the story the finger chose, the one the commit
      // is taking the deck to. From the deck's position instead, the playhead
      // went back to the story being left until the commit reached the deck.
      if (previous?.held && centers && centers.length === count) {
        fraction.value = centers[nearestIndex(centers, fraction.value)] ?? fraction.value;
        return;
      }
      const at = centers ? positionAt(centers, p) : count > 0 ? (p + 1) / count : 0;
      fraction.value = Math.min(1, Math.max(0, at));
    },
  );
  const handleAdjust = useCallback(
    (e: AccessibilityActionEvent) => {
      if (!onSeek || count <= 0) return;
      if (e.nativeEvent.actionName === 'increment') onSeek(Math.min(index + 1, count - 1));
      else if (e.nativeEvent.actionName === 'decrement') onSeek(Math.max(index - 1, 0));
    },
    [onSeek, index, count],
  );

  // A tick is a ruler's, quieter than the words under it.
  const markInk = mixHex(colors.textSecondary, colors.sheetBg, 0.45);
  const freshTotal = fresh?.reduce((n, isFresh) => (isFresh ? n + 1 : n), 0) ?? 0;
  const readTotal = read?.reduce((n, isRead) => (isRead ? n + 1 : n), 0) ?? 0;
  const when = index < count ? timeAt(index) : '';
  const spoken = `${index >= count ? `End of all ${count} stories` : `Story ${index + 1} of ${count}`}${when ? `, ${when}` : ''}${freshTotal > 0 ? `, ${freshTotal} new` : ''}${readTotal > 0 ? `, ${readTotal} read` : ''}`;

  const inset = Math.max(SPACING.articlePadding, insets.left);
  return (
    // **The pill floats above the track, never in its row.** In the row it
    // took its width from the track, so the day was laid out again whenever
    // it came or went — and it comes exactly when a scrub drops past new
    // stories: every cell and every `6h` tick moved under the finger that had
    // just aimed at one (2026-09-24, the user's report). The column is
    // anchored at the foot, so the pill grows it upward and the track keeps
    // its width. It sits over the track's left end, where the new stories are,
    // the way a feed's "new posts" pill floats over the list it jumps.
    // **It yields to an open story** (2026-09-27): a story's last lines and
    // its footer row scroll up to the dock, and the pill's touch box sat over
    // the row's words, then at the left — a tap on `1 source` jumped to
    // another story. The words are at the right since 2026-10-03, and the
    // pill still stays away: in the row's band it would read as a fourth
    // word of it. It is a way back into the day, and it returns when the
    // story is put down. The end card has nothing under it and says the count the pill
    // jumps to, so there it stays.
    <View style={styles.foot} pointerEvents="box-none">
      {newCount > 0 && onNewPress && !(open && index < count) ? (
        <Animated.View style={[styles.newSlot, pillStyle]}>
          <IconButton
            onPress={onNewPress}
            hitSlop={0}
            style={[styles.newAction, { marginLeft: inset }]}
            accessibilityLabel={`${newCount} new ${newCount === 1 ? 'story' : 'stories'}`}
            accessibilityHint="Goes to the newest story you have not seen"
            {...largeContent(`${newCount} new`)}
          >
            {/* Solid: it rests on the card's text, which `pillBg` lets through. */}
            <View
              style={[
                styles.newPill,
                { backgroundColor: colors.playerBg, borderColor: colors.rule },
              ]}
            >
              <Icon name="chevron-back" size="sm" tone="emphasis" />
              <Text variant="labelXs" tone="emphasis">
                {`${newCount} new`}
              </Text>
            </View>
          </IconButton>
        </Animated.View>
      ) : null}
      <View
        style={[
          styles.dock,
          {
            // The track runs to the same margin at both ends.
            paddingLeft: inset,
            paddingRight: Math.max(SPACING.articlePadding, insets.right),
            paddingBottom: insets.bottom,
            backgroundColor: colors.sheetBg,
          },
        ]}
      >
        {/* Fade clipped chart and text edges without changing card measurements. */}
        {!open && (
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              top: -24,
              left: 0,
              right: 0,
              height: 24,
              backgroundImage: `linear-gradient(to bottom, ${withAlpha(colors.sheetBg, 0)}, ${colors.sheetBg} 90%)`,
              backgroundRepeat: 'no-repeat',
            }}
          />
        )}
        {status ? (
          <View accessibilityLiveRegion="polite" style={styles.status}>
            <Text variant="caption" tone="secondary" numberOfLines={2}>
              {status}
            </Text>
          </View>
        ) : count > 0 ? (
          <ScrubBar
            scrub={scrub}
            fraction={fraction}
            interactive={!!onSeek}
            segments={count}
            activeSegment={index}
            // The loudest ink on the sheet, not the story's hue: a hue can match
            // the cells either side, and the reader could not find their place.
            activeSegmentColor={colors.textEmphasis}
            height={TRACK}
            trackColor={colors.rule}
            trackColors={tints ?? undefined}
            faded={read}
            cells={day?.cells}
            cellKeys={slugs}
            tall={mostCovered}
            marks={marks}
            markColor={markInk}
            onTrackWidth={setTrackWidth}
            thumbColor={destinationHue}
            style={styles.scrub}
            accessibilityRole="adjustable"
            // Where you are is the value, not the name, so VoiceOver reads the
            // new position after each adjustment.
            accessibilityLabel="Today’s stories"
            accessibilityValue={{
              min: 1,
              max: count,
              now: Math.min(index + 1, count),
              text: spoken,
            }}
            accessibilityHint="The newest stories are at the left and the oldest at the right. Drag along it to move through the day’s stories"
            accessibilityActions={ADJUST_ACTIONS}
            onAccessibilityAction={handleAdjust}
          >
            <ScrubTooltip
              scrub={scrub}
              // Solid, with the pill's edge: it rests on the card's own title
              // and hook, and `toastBg` let them through behind a headline.
              backgroundColor={colors.playerBg}
              borderColor={colors.rule}
              stemColor={destinationHue}
              labelScale={TIME_SCALE}
            />
          </ScrubBar>
        ) : (
          <View style={styles.shrink} />
        )}
      </View>
    </View>
  );
});

/** The track's thickness: a rule you can see, not a control you can grab. */
const TRACK = 3;
/** The `‹ 3 new` pill's height, inside its 48pt touch target: sized to its
 *  11pt words. It was 40, the height of the dock's circles, and outlived
 *  them by four days — a capsule twice the height of what it said
 *  (2026-09-26). */
const PILL = 28;
/** The tooltip's time at body size: 11pt tabular × 17/11. The tabular
 *  variants do not follow Dynamic Type, so the fixed width below holds. */
const TIME_SCALE = 17 / 11;
/** Wide enough for `45m ago` at `TIME_SCALE`, and a category under it. */
const TOOLTIP_WIDTH = 112;
/** Wide enough for a headline in two lines at caption size: the writer's
 *  titles run to about forty characters. */
const PREVIEW_WIDTH = 264;
/** How far an unread segment's hue is mixed toward the sheet: still plainly
 *  its category, a touch under the globe's beacons. */
const UNREAD_MIX = { dark: 0.15, light: 0.15 } as const;
/**
 * How far a read segment's hue is mixed toward the sheet: a trace of its
 * category, far enough down that the unread stories carry the track. The old
 * position fill stopped at 0.45 / 0.6, and read as a second palette rather
 * than as done.
 */
const READ_MIX = { dark: 0.7, light: 0.75 } as const;
const styles = StyleSheet.create({
  foot: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  dock: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  shrink: { flex: 1 },
  status: { flex: 1, minHeight: CONTROL_ROW, justifyContent: 'center' },
  newSlot: { alignSelf: 'flex-start' },
  // A full-height target, sized to its words.
  newAction: {
    height: CONTROL_ROW,
    justifyContent: 'center',
  },
  // Hairline edge so the pill holds its shape on the sheet without a shadow.
  newPill: {
    height: PILL,
    borderRadius: PILL / 2,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: SPACING.smPlus,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xxs,
  },
  // The touch area is taller than the 3pt track it holds.
  scrub: { flex: 1, minHeight: CONTROL_ROW, justifyContent: 'center' },
});
