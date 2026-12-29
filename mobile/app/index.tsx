import type { CountryData } from '@shared/countries/country-data';
import type {
  Article,
  ArticleSource,
  Category,
  ConflictEvent,
  Entity,
  GdacsAlert,
} from '@shared/types';
import { useIsRestoring } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  AppState,
  type LayoutChangeEvent,
  Platform,
  Share,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  type SharedValue,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import {
  BriefingChrome,
  type BriefingChromeRef,
  type BriefingStatus,
} from '../components/BriefingChrome';
import { CardSheet } from '../components/CardSheet';
import { ConflictSheet } from '../components/ConflictSheet';
import { type CountryHazard, CountrySheet } from '../components/CountrySheet';
import { DisambiguationSheet } from '../components/DisambiguationSheet';
import { DisasterSheet } from '../components/DisasterSheet';
import { EmptyState } from '../components/EmptyState';
import { EntitySheet } from '../components/EntitySheet';
import { ErrorState } from '../components/ErrorState';
import { COLLECT_MS, MiniGlobe, type MiniGlobeRef } from '../components/globe/MiniGlobe';
import { FRAMING_WIDEST } from '../components/globe/projection';
import { HintOverlay } from '../components/HintOverlay';
import { MenuSheet } from '../components/MenuSheet';
import { ALERT_ROW, AlertPill } from '../components/map/AlertPill';
import { GlobeGestureLayer } from '../components/map/GlobeGestureLayer';
import { GlobeLayer } from '../components/map/GlobeLayer';
import { MapHeader, mapHeaderHeight } from '../components/map/MapHeader';
import { MapSheet, type MapSheetDetent, type MapSheetRef } from '../components/map/MapSheet';
import { EndCard, StoryCard, StoryFooter } from '../components/map/StoryCard';
import { StoryDeck, type StoryDeckRef } from '../components/map/StoryDeck';
import { StoryDock } from '../components/map/StoryDock';
import { StoryMeasure } from '../components/map/StoryMeasure';
import { NotificationPrimerSheet } from '../components/NotificationPrimerSheet';
import { OverlaySheet } from '../components/OverlaySheet';
import { OfferContext, type PrimerAction } from '../components/PublisherOffer';
import { Pressable, Screen, Stack, Text } from '../components/primitives';
import type { BottomSheetMethodsRef } from '../components/SheetLayout';
import { SourcesSheet } from '../components/SourcesSheet';
import { Toast, type ToastRef } from '../components/Toast';
import { ANALYTICS_EVENTS, type StoryOpenVia } from '../constants/analytics';
import { CATEGORIES, categoryMarkColor, EDITORIAL, VARIANT_CAP } from '../constants/theme';
import { useAiModels } from '../hooks/useAiModels';
import { useAnalysis } from '../hooks/useAnalysis';
import type { AppReturn } from '../hooks/useArticles';
import { useArticles } from '../hooks/useArticles';
import { type DeckDestination, useCameraFlight } from '../hooks/useCameraFlight';
import { useChokepoints } from '../hooks/useChokepoints';
import { useCompanies } from '../hooks/useCompanies';
import { useConflictEvents } from '../hooks/useConflictEvents';
import { useGdacsAlerts } from '../hooks/useGdacsAlerts';
import { useHeatmap } from '../hooks/useHeatmap';
import { useLinkedStory } from '../hooks/useLinkedStory';
import { useMapStories } from '../hooks/useMapStories';
import { useMarketSignals } from '../hooks/useMarketSignals';
import { useMarkets } from '../hooks/useMarkets';
import { useOffline } from '../hooks/useOffline';
import { useOnboardingHints } from '../hooks/useOnboardingHints';
import {
  useFamineAreas,
  useFamineTotals,
  useGenocideSituations,
  useThermalEvents,
} from '../hooks/useOverlays';
import { usePendingNotification } from '../hooks/usePendingNotification';
import { useReadTracking } from '../hooks/useReadTracking';
import { useSheetHandoff } from '../hooks/useSheetHandoff';
import { useStoryOpener } from '../hooks/useStoryOpener';
import { useHardwareBack } from '../hooks/useSwipeBack';
import { useTheme } from '../hooks/useTheme';
import { useTrendsSnapshot } from '../hooks/useTrendsSnapshot';
import { analytics } from '../lib/analytics';
import { announce } from '../lib/announce';
import { articleTime, formatTimeAgo } from '../lib/article-utils';
import {
  getSnapshot as getBookmarks,
  restore as restoreBookmark,
  toggle as toggleBookmark,
} from '../lib/bookmark-store';
import { briefingSelection, type PlaybackRequest } from '../lib/briefing-selection';
import { markMove } from '../lib/cards/format';
import { buildInstrumentCards, straitCardFor } from '../lib/cards/markets';
import type { SwipeCard } from '../lib/cards/rank';
import { buildRankedInstruments } from '../lib/cards/sections';
import type { CardDelta } from '../lib/cards/types';
import { exchangeMove } from '../lib/cards/week-move';
import { companyGauges } from '../lib/companies';
import { conflictWeekOf } from '../lib/conflict-week';
import { alertsInCountry, countryFacts, marksInCountry } from '../lib/country-hazards';
import { datedCard, widgetRoute, widgetTap } from '../lib/daily-widget';
import {
  ACTIONS_ROW,
  computeDeckLayout,
  globeCanvasHeight,
  openHeightNeedsMeasuring,
  openStoryHeight,
  readingWidth,
} from '../lib/deck-layout';
import { markLanded, spendNew, useFreshSlugs } from '../lib/fresh-store';
import { globeGdacsAlerts } from '../lib/gdacs';
import { arcDegrees, crossingFlies } from '../lib/globe-camera';
import { type GlobeTapFrame, IDENTITY_GLOBE_TRANSFORM } from '../lib/globe-display';
import { hapticError, hapticImpact, hapticNotification, hapticSwipe } from '../lib/haptics';
import { openingVisit } from '../lib/install-record';
import {
  buildInstrumentCatalog,
  type CatalogGroup,
  type CatalogRow,
  type GroupKey,
  holdGroups,
} from '../lib/instrument-catalog';
import type { StoryRow } from '../lib/map-feed';
import { coverageStory, mapCandidates } from '../lib/map-selection';
import { exchangeCard, exchangeIsStale, exchangesOf, stockMarketPlace } from '../lib/markets';
import type { MenuHazards } from '../lib/menu-hazards';
import { orderNewsRiver, type RiverArticle, recentRiver, riverAnchor } from '../lib/news-order';
import {
  buildNowSurfaces,
  type LatLng,
  linkedGaugeIds,
  type NowItem,
  STRIP_SLOTS,
  type StripItem,
  stripLabel,
} from '../lib/now';
import { firstRun, markHintDone, recordArticleSnap } from '../lib/onboarding-store';
import { openExternal } from '../lib/open-link';
import { hasOpeningReading, type Starter } from '../lib/opening-story';
import type { OverlaySelection } from '../lib/overlays';
import { displayLocation } from '../lib/place-names';
import { oddsByStory, oddsLabels, type StoryOdds } from '../lib/predictions';
import { getSnapshot as getReadSlugs, markRead, pruneRead } from '../lib/read-store';
import { refreshFailedToast } from '../lib/refresh-toast';
import { resumeLanding, unreadNewBehind } from '../lib/resume-landing';
import { trackReading } from '../lib/sentry';
import { maybeRequestReview, recordStorySwipe } from '../lib/store-review';
import { storyCharts } from '../lib/story-chart';
import { storyShare } from '../lib/story-share';
import { countryTap, type TapResult } from '../lib/tap-result';
import {
  currentWidgetEdition,
  directBriefing,
  listenForBriefing,
  savedWidgetAudio,
  widgetDetail,
  widgetEditionChanges,
} from '../lib/widget-store';

/**
 * One screen.
 *
 * There used to be four, on a horizontal rail: a river of stories and three
 * decks of data cards, with a globe living behind the first as a backdrop.
 * That shape asked the reader to hold a taxonomy — to remember that chokepoint
 * traffic was filed under "shipping" — and it left the app's best surface,
 * a live earth with every story and hazard already plotted on it, looking like
 * wallpaper. It was tappable the whole time. Nothing said so.
 *
 * What replaced it:
 *
 *   **the strip**   every mover, largest first, swiped sideways above the earth
 *   **the earth**   one canvas, mounted here, turned to the story in front
 *   **the sheet**   one story at a time, swiped sideways; pulled up, it is
 *                   the whole story, with the earth still above it
 *
 * The first version of this screen put a list of headlines in the sheet and a
 * full-screen reader over everything. Both were wrong the same way: a list of
 * three-to-five-word titles gives nobody a reason to open one, and a reader
 * that covers the map loses the one thing this screen is for. A list-first
 * front door had already been tried once and abandoned for swipe-first news.
 */

/** How long a story asked for by name may take to grow before the next open
 *  of the sheet no longer counts as it (`Story Opened`'s `via`). */
const STORY_OPEN_VIA_MS = 5_000;

/** The handlers a measured card is given: it is never shown or touched. */
const noop = () => {};

/** The shortest a pull's `checking for new stories` stays up: long enough to
 *  read four words. */
const REFRESH_MIN_MS = 1000;
/** Longer than either fetch it covers can take: it is taken down when the
 *  fetch ends, this is only the backstop. */
const WAITING_TOAST_MS = 20_000;

/** How long the menu keeps the reader's place after it closes. Long enough to
 *  look at the map and come back; after it, the menu opens at its root. */
const MENU_RESUME_MS = 5 * 60_000;

interface FocusOptions {
  /** The scrubber already committed the deck on the UI thread. */
  deckMoved?: boolean;
  cameraEpoch?: number;
  /** A mark was tapped: the camera waits for its burst before it flies. */
  afterBurst?: boolean;
  /** Start of the tap, carried through a pending focus until its row arrives. */
  started?: number;
  /** Grow the card into the whole story. */
  grow?: boolean;
  /** Where the grown story was asked for, for its `Story Opened`. */
  via?: StoryOpenVia;
  /** A coverage glow was tapped: read as a tapped light is, with no burst
   *  to wait for. */
  read?: boolean;
}

/**
 * Whether the swipe from story `from` to story `to` flies rather than riding
 * the card (`crossingFlies`) — asked once per river for every claim
 * (`ridesFinger`) and again for a release without a prepared destination. A story with
 * no place has no crossing to fly; a framing the globe cannot say yet is the
 * widest.
 */
function swipeFlies(
  rows: readonly StoryRow[],
  from: number,
  to: number,
  framingFor: (index: number) => number,
): boolean {
  const a = rows[from]?.coords;
  const b = rows[to]?.coords;
  if (!a || !b) return false;
  const toClip = framingFor(to) || FRAMING_WIDEST;
  return crossingFlies(framingFor(from) || toClip, toClip, arcDegrees(a[0], a[1], b[0], b[1]));
}

export default function HomeScreen() {
  const { colors, font, typography, textVariants } = useTheme();
  const [firstLaunch] = useState(() => firstRun || openingVisit());
  const [explored, setExplored] = useState(false);
  const reduceMotion = useReducedMotion();
  const insets = useSafeAreaInsets();
  const { width: screenWidth, height: screenHeight, fontScale } = useWindowDimensions();
  // A story is set in its column, up to `LAYOUT.readingMax` wide: what is
  // measured is what is drawn. The deck, the globe and its centre stay on the
  // window.
  const readingColumn = readingWidth(screenWidth, insets.left, insets.right);

  const menuSheetRef = useRef<BottomSheetMethodsRef>(null);
  const primerSheetRef = useRef<BottomSheetMethodsRef>(null);
  const sourcesSheetRef = useRef<BottomSheetMethodsRef>(null);
  const countrySheetRef = useRef<BottomSheetMethodsRef>(null);
  const disasterSheetRef = useRef<BottomSheetMethodsRef>(null);
  const conflictSheetRef = useRef<BottomSheetMethodsRef>(null);
  const disambiguationSheetRef = useRef<BottomSheetMethodsRef>(null);
  const entitySheetRef = useRef<BottomSheetMethodsRef>(null);
  const cardSheetRef = useRef<BottomSheetMethodsRef>(null);
  const overlaySheetRef = useRef<BottomSheetMethodsRef>(null);
  const mapSheetRef = useRef<MapSheetRef>(null);
  const deckRef = useRef<StoryDeckRef>(null);
  /** `handleReturn`, below, for `useArticles` to call inside an arrival. */
  const returnHandlerRef = useRef<((ret: AppReturn) => void) | null>(null);
  /** Says a launch could not check for news; made with the refresh below. */
  const staleHandlerRef = useRef<(() => void) | null>(null);
  const globeRef = useRef<MiniGlobeRef>(null);
  const { widget: widgetIntent, widgetPreview } = useLocalSearchParams<{
    widget?: string;
    widgetPreview?: string;
  }>();
  const [playbackRequest, setPlaybackRequest] = useState<PlaybackRequest | null>(null);
  const widgetPlayback = playbackRequest && 'audio' in playbackRequest ? playbackRequest : null;
  const widgetSerial = useRef(0);
  const consumedWidget = useRef<string | null>(null);
  const briefingChromeRef = useRef<BriefingChromeRef>(null);

  const { chokepoints } = useChokepoints();
  const { alerts: gdacsAlerts, details: gdacsDetails } = useGdacsAlerts();
  const { events: conflictEvents, snapshot: conflictSnapshot } = useConflictEvents();
  /** The source's whole week. The globe draws `conflictEvents`, its last day;
   *  the menu's list and a country's page read the week. */
  const conflictWeek = useMemo(() => conflictWeekOf(conflictSnapshot), [conflictSnapshot]);
  const famineAreas = useFamineAreas();
  const famineTotals = useFamineTotals();
  const thermalEvents = useThermalEvents();
  const genocideSituations = useGenocideSituations();
  const { byId: indicatorsById, snapshot: trends } = useTrendsSnapshot();
  const { byId: analysis } = useAnalysis();
  const { cards: marketSignals, signals: rawSignals } = useMarketSignals();
  const marketsSnapshot = useMarkets();
  // Each with its currency's rates beside it, from the snapshot's one table.
  const exchanges = useMemo(() => exchangesOf(marketsSnapshot), [marketsSnapshot]);
  const companiesSnapshot = useCompanies();
  const companies = useMemo(() => companiesSnapshot?.companies ?? [], [companiesSnapshot]);
  const aiModels = useAiModels();
  const openingSeries = useCallback(
    (story: Starter) =>
      hasOpeningReading(
        storyCharts([story], {
          ranked: marketSignals,
          trends,
          chokepoints,
          analysis,
          articles: [story],
          exchanges,
          companies,
          aiModels,
        }).get(story.slug),
      ),
    [marketSignals, trends, chokepoints, analysis, exchanges, companies, aiModels],
  );
  const {
    starter,
    grouped,
    verifyNotificationFeed,
    briefing,
    loading,
    error,
    refresh,
    retry,
    tick,
    generated,
    injectArticle,
  } = useArticles(returnHandlerRef, firstLaunch, openingSeries, staleHandlerRef);
  const archiveAvailable = useSyncExternalStore(
    widgetEditionChanges.subscribe,
    () =>
      !widgetPlayback ||
      widgetDetail(widgetPlayback.audio.date, widgetPlayback.revision)?.audio?.generated ===
        widgetPlayback.audio.generated,
  );
  const { withdrawn, ...playerSelection } = briefingSelection(
    briefing,
    playbackRequest,
    generated?.slice(0, 10) ?? null,
    archiveAvailable,
  );
  if (withdrawn) setPlaybackRequest(withdrawn);
  const { points: heatmapPoints, ready: heatmapReady } = useHeatmap(generated);
  const offline = useOffline();

  const [briefingVisible, setBriefingVisible] = useState(false);
  const [briefingStatus, setBriefingStatus] = useState<BriefingStatus>({
    available: false,
    resumable: false,
    heard: 0,
  });
  const [refreshing, setRefreshing] = useState(false);
  /** Where the sheet has settled. The globe only turns and hit-tests at peek:
   *  with a story open, the strip of earth above it puts the story down. */
  const [sheetDetent, setSheetDetent] = useState<MapSheetDetent>('peek');
  const sheetDetentRef = useRef<MapSheetDetent>('peek');
  /** Where the story growing now was asked for, until the sheet is open
   *  (`handleDetentChange`). An open with none is the reader's own, on the
   *  map: `card`. */
  const openViaRef = useRef<{ via: StoryOpenVia; at: number; started: number } | null>(null);
  /** The opener of the story last asked for by name (`handleCardStoryPress`),
   *  read when it resolves (`openResolvedStory`). */
  const requestedAt = useRef(0);
  const pressViaRef = useRef<{ slug: string; via: StoryOpenVia } | null>(null);
  /** The story in front of the deck. The end card is `storyRows.length`. */
  const [deckIndex, setDeckIndex] = useState(0);
  const deckIndexRef = useRef(0);
  /** A swipe let go whose card has not landed: where it is heading.
   *  `deckIndexRef` is already there; `deckIndex` follows at the landing
   *  (`handleDeckLanded`). */
  const releasedRef = useRef<{ index: number } | null>(null);
  /** `useReadTracking`'s restart, for a handler declared before the hook. */
  const restartDwellRef = useRef<() => void>(() => {});
  /** The slug in front, so a refresh that inserts stories keeps the reader on
   *  the story they were reading rather than on whatever moved into its slot.
   *  Null until the reader has moved the deck: an untouched deck stays on the
   *  newest story. */
  const currentSlugRef = useRef<string | null>(null);
  /** The first story the deck showed: a launch whose reader is still on it
   *  has not started reading (`resumeLanding`). */
  const launchFrontSlugRef = useRef<string | null>(null);
  /** A story asked for before it was in the river — a bookmark that has
   *  rotated out of the feed is injected, and its row exists a render later. */
  const pendingFocusRef = useRef<({ slug: string } & FocusOptions) | null>(null);

  // Sheet payloads
  const [sheetSources, setSheetSources] = useState<ArticleSource[]>([]);
  const [sheetDivergence, setSheetDivergence] = useState<number | null>(null);
  const [countrySheet, setCountrySheet] = useState<TapResult | null>(null);
  const [activeAlert, setActiveAlert] = useState<GdacsAlert | null>(null);
  const [activeConflict, setActiveConflict] = useState<ConflictEvent | null>(null);
  const [chooserCandidates, setChooserCandidates] = useState<TapResult[]>([]);
  const [activeEntity, setActiveEntity] = useState<Entity | null>(null);
  const [activeCard, setActiveCard] = useState<SwipeCard | 'archive-gold' | null>(null);
  const [activeOverlay, setActiveOverlay] = useState<OverlaySelection | null>(null);
  // The payload-less sheets need explicit open flags so the hint overlay can
  // yield the airspace; every other sheet's openness is derived from its
  // payload state above.
  const [menuOpen, setMenuOpen] = useState(false);
  const menuOpenRef = useRef(false);
  menuOpenRef.current = menuOpen;
  const [primerOpen, setPrimerOpen] = useState(false);

  // ---------------------------------------------------------------------
  // The camera
  //
  // One position in the river, in stories. The deck writes it under a finger
  // on the UI thread; a jump writes it directly. `cameraOwner` says whether it
  // or a target (a drag on the globe, a flight) is moving the earth.
  // ---------------------------------------------------------------------
  const storyProgress = useSharedValue(0);
  const storyCommitted = useSharedValue(0);
  const cameraOwner = useSharedValue(0);
  const cameraLat = useSharedValue(0);
  const cameraLng = useSharedValue(0);
  /** Where the globe last drew the camera, whoever owned it — what a gesture
   *  that takes the camera starts from. */
  const viewLat = useSharedValue(0);
  const viewLng = useSharedValue(0);
  /** The pinch's zoom override, and the clips the globe published with it. */
  const zoomActive = useSharedValue(0);
  const zoomAngle = useSharedValue(90);
  const globeTapFrame = useSharedValue<GlobeTapFrame>({ ...IDENTITY_GLOBE_TRANSFORM, revision: 0 });
  const globeClip = useSharedValue(90);
  const storyClip = useSharedValue(90);
  const zoomSettleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const sheetProgress = useSharedValue(0);
  /** Set the first time the reader moves the camera or the deck themselves. */
  const cameraClaimedRef = useRef(false);
  /** Per story, whether the swipe to the next rides the finger — see
   *  `claimForDeck`. Filled once the globe can say each story's framing. */
  const ridesFinger = useSharedValue<boolean[]>([]);
  const destinations = useSharedValue<(DeckDestination | null)[]>([]);
  /** Flights: a jump travels the way a swipe does, and lands handing the
   *  camera back to the deck (`hooks/useCameraFlight.ts`). */
  const {
    setFront: setCameraFront,
    claimForDeck,
    commitForDeck,
    releaseForDeck,
    cancelFlight,
    hold: holdCamera,
    toStory: flyToStory,
    remapStory,
    landingAt,
    requestEpoch,
    toStoryIfHeld: flyToStoryIfHeld,
    toPlace: flyToPlace,
  } = useCameraFlight({
    cameraOwner,
    cameraLat,
    cameraLng,
    viewLat,
    viewLng,
    zoomActive,
    zoomAngle,
    clip: globeClip,
    storyProgress,
    ridesFinger,
    destinations,
  });

  const toastRef = useRef<ToastRef>(null);
  const menuToastRef = useRef<ToastRef>(null);

  // ---------------------------------------------------------------------
  // One platform sheet at a time
  // ---------------------------------------------------------------------
  const { handOffSheet, runSheetHandOff } = useSheetHandoff();

  // ---------------------------------------------------------------------
  // Layout
  // ---------------------------------------------------------------------
  // Position the first map before the native header reports its layout.
  const [topChromeHeight, setTopChromeHeight] = useState(
    () => insets.top + mapHeaderHeight(textVariants, fontScale),
  );
  const onTopChromeLayout = useCallback((e: LayoutChangeEvent) => {
    setTopChromeHeight(e.nativeEvent.layout.height);
  }, []);

  // The card height the open sheet is sized for, from today's cards measured
  // off screen (`StoryMeasure` → `openStoryHeight`), and which set of cards
  // it was measured for. The last height stands until a
  // new measurement finishes, so a refresh does not drop the open story to
  // the estimate and back.
  const [measuredStory, setMeasuredStory] = useState<{ height: number } | null>(null);

  // The sheet at rest and open is sized from the card's type, not a fraction
  // of the window or the story in front, and the globe takes what is left —
  // see `lib/deck-layout.ts`.
  const opening = !!starter && !explored;
  const deckInput = useMemo(
    () => ({
      opening,
      width: screenWidth,
      leftInset: insets.left,
      rightInset: insets.right,
      height: screenHeight,
      chromeHeight: topChromeHeight,
      bottomInset: insets.bottom,
      fontScale,
      bodySize: typography.sizeBase,
      lines: {
        caption: textVariants.caption.lineHeight ?? 0,
        labelXs: textVariants.labelXs.lineHeight ?? 0,
        title: textVariants.title.lineHeight ?? 0,
        body: textVariants.body.lineHeight ?? 0,
      },
      caps: {
        caption: VARIANT_CAP.caption,
        labelXs: VARIANT_CAP.labelXs,
        title: VARIANT_CAP.title,
        body: VARIANT_CAP.body,
      },
    }),
    [
      opening,
      screenWidth,
      screenHeight,
      topChromeHeight,
      insets.bottom,
      insets.left,
      insets.right,
      fontScale,
      typography.sizeBase,
      textVariants,
    ],
  );
  const layout = useMemo(
    () => computeDeckLayout({ ...deckInput, storyContent: measuredStory?.height }),
    [deckInput, measuredStory?.height],
  );
  // Reserve the ordinary reading viewport from the first draw. Switching
  // from the taller opening card must not resize the Android texture halfway
  // through the first flight and discard the buffer under the moving marker.
  const canvasPeek = useMemo(
    () =>
      opening
        ? Math.min(layout.peek, computeDeckLayout({ ...deckInput, opening: false }).peek)
        : layout.peek,
    [opening, layout.peek, deckInput],
  );
  // The briefing's player hangs under the top bar while it is up (it sat on
  // the dock until 2026-09-22), so the cards end above the dock alone, and a
  // top toast starts under the player.
  const [playerHeight, setPlayerHeight] = useState(0);
  // Keyed on its two numbers. Written inline in the JSX, the object was
  // rebuilt whenever the compiler's cached block around `<MiniGlobe>` was, so
  // a swipe landing handed the globe a fresh object with the same two numbers
  // — the only prop that changed — and the memoized globe re-rendered for it
  // (5–13 ms a landing in a dev build, profiled 2026-09-22).
  // An open story's place stays in sight. The sheet covers the resting
  // centre, where the story's place is drawn, so the globe layer rises with
  // the sheet until that centre sits in the band left above it. A view
  // translate — the compositor moves the canvas; nothing reprojects or
  // replays — which the shrink it replaced could not say (2026-09-21).
  const globeLift = layout.storyCenterY - layout.centerY;
  const globeLiftStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: globeLift * Math.min(1, Math.max(0, sheetProgress.value)) }],
  }));

  const marketBottom = screenHeight - layout.peek;

  // ---------------------------------------------------------------------
  // Derived content
  // ---------------------------------------------------------------------
  // The last day of news, plus any older story a reader asked for by name
  // (`pinStory`) — see `recentRiver`.
  const [pinnedSlugs, setPinnedSlugs] = useState<ReadonlySet<string>>(() => new Set());
  const pinStory = useCallback((slug: string) => {
    setPinnedSlugs((prev) => (prev.has(slug) ? prev : new Set(prev).add(slug)));
  }, []);
  // **Time order, newest run first — no top-stories lead** (2026-09-24, the
  // user's request). For a day the most reported stories were moved to the
  // front of the whole river, but the track places every story at its own
  // time, so swiping through them sent the playhead leaping across the day
  // and back. Every swipe is one step on the track; inside a run the most
  // reported come first (`compareHeat`), which moves no cell out of its run.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `tick` re-measures the window as stories age past a day while the app is open
  const river = useMemo(
    () =>
      recentRiver(
        orderNewsRiver(grouped),
        Date.now(),
        starter ? new Set([...pinnedSlugs, starter.slug]) : pinnedSlugs,
      ),
    [grouped, pinnedSlugs, tick, starter],
  );

  const columns = useMemo(
    () => buildInstrumentCards({ trends, chokepoints, analysis, articles: river }),
    [trends, chokepoints, analysis, river],
  );

  /** One ranked list across every instrument family. The three desks used to
   *  rank each pool against itself, which could only ever compare a strait
   *  with other straits. */
  const rankedInstruments = useMemo(
    () => [
      ...buildRankedInstruments(columns, marketSignals, river),
      ...exchanges.map(exchangeCard),
      // The largest companies, as gauges like any other (2026-10-03, the
      // user's request).
      ...companyGauges(companies),
    ],
    [columns, marketSignals, river, exchanges, companies],
  );

  /** Every instrument, in the menu's groups: every published series, the
   *  ranked pool's own cards where it has them (`lib/instrument-catalog.ts`).
   *  Built only while the menu is open — it is opened a few times a week, and
   *  forty-odd extra cards do not belong in every arrival's commit. Closed,
   *  it keeps what it last showed, so the rows do not vanish from a menu
   *  still sliding away. */
  const lastCatalogRef = useRef<CatalogGroup[]>([]);
  // The groups the menu opened with. While it is open its rows refresh but
  // none appears or leaves (DESIGN Rows); a group that arrives late is there
  // the next time it opens.
  const heldGroupsRef = useRef<readonly GroupKey[] | null>(null);
  const catalog = useMemo(() => {
    if (!menuOpen) {
      heldGroupsRef.current = null;
      return lastCatalogRef.current;
    }
    const built = buildInstrumentCatalog({
      ranked: rankedInstruments,
      trends,
      chokepoints,
      analysis,
      articles: river,
      exchanges,
      companies,
      aiModels,
    });
    heldGroupsRef.current ??= built.map((group) => group.key);
    lastCatalogRef.current = holdGroups(built, heldGroupsRef.current);
    return lastCatalogRef.current;
  }, [
    menuOpen,
    rankedInstruments,
    trends,
    chokepoints,
    analysis,
    river,
    exchanges,
    companies,
    aiModels,
  ]);

  /** The series each story's prose cites, as the card a press opens — built
   *  only for the few ids the river names, not the whole catalog. */
  const charts = useMemo(
    () =>
      storyCharts(river, {
        ranked: rankedInstruments,
        trends,
        chokepoints,
        analysis,
        articles: river,
        exchanges,
        companies,
        aiModels,
      }),
    [rankedInstruments, trends, chokepoints, analysis, river, exchanges, companies, aiModels],
  );

  /** The alerts the globe draws, chosen once for the globe and for the
   *  menu's list of them, so the list holds exactly the marks. */
  const globeAlerts = useMemo(() => globeGdacsAlerts(gdacsAlerts), [gdacsAlerts]);

  /** The hazard marks as the globe draws them, for the menu's lists — one
   *  object, kept stable, or the memoised menu re-renders on every commit. */
  const menuHazards = useMemo<MenuHazards>(
    () => ({
      disasters: globeAlerts,
      conflict: conflictEvents,
      famine: famineAreas,
      genocide: genocideSituations,
      fires: thermalEvents,
      famineTotals,
      conflictWeek,
    }),
    [
      globeAlerts,
      conflictEvents,
      famineAreas,
      genocideSituations,
      thermalEvents,
      famineTotals,
      conflictWeek,
    ],
  );

  const { strip, now } = useMemo(
    () =>
      buildNowSurfaces({
        ranked: rankedInstruments,
        chokepoints,
        // The card view of a signal carries no geometry — a `Card` never
        // does. Placement reads the raw payload, where the exchange's
        // coordinates are.
        signals: rawSignals,
        exchanges,
        gdacsAlerts,
      }),
    [rankedInstruments, chokepoints, rawSignals, gdacsAlerts, exchanges],
  );

  // What the row shows; `strip` stays whole for the lookups below.
  const stripSlots = useMemo(() => strip.slice(0, STRIP_SLOTS), [strip]);
  // Each strait's seven-day move, for its label on the globe (`straitMoves`):
  // from the whole strip, not the ten slots, so a strait past the tenth still
  // reads the number its row in the menu's lists does.
  const straitMoves = useMemo(() => {
    const moves: Record<string, CardDelta> = {};
    for (const item of strip) {
      if (item.id.startsWith('strait-')) moves[item.id.slice('strait-'.length)] = item.delta;
    }
    return moves;
  }, [strip]);
  const stripRef = useRef(strip);
  stripRef.current = strip;
  const mapMarkets = useMemo(
    () =>
      exchanges.map((exchange) => {
        const card = exchangeCard(exchange);
        return {
          id: card.id,
          // The card's title, not the raw field: it carries the display name
          // (`S&P/BMV IPC`, never the hunger scale's `IPC`). The mark prints
          // `short`, the strip's words (`Turkey stocks`): an index's name is a
          // code a reader can read only if they already know it.
          label: card.title,
          short: stripLabel(card, stockMarketPlace(exchange.iso2)),
          reading: card.reading,
          // The strip's number, the past seven days: the mark the strip's slot
          // flies to reads what the slot read (`exchangeMove`).
          delta: exchangeMove(exchange, card),
          stale: exchangeIsStale(exchange),
          coords: [exchange.lat, exchange.lng] as LatLng,
          card,
        };
      }),
    [exchanges],
  );
  const mapMarketsRef = useRef(mapMarkets);
  mapMarketsRef.current = mapMarkets;
  const marketMarks = useMemo(
    () =>
      mapMarkets.map((item) => ({
        id: item.id,
        // Two lines on the globe: the name, then the move under it, larger.
        label: item.short,
        // As a strait's does (`markMove`), an asterisk on an older quote.
        move: `${markMove(item.delta)}${item.stale ? '*' : ''}`,
        direction: item.delta.direction,
        lat: item.coords[0],
        lng: item.coords[1],
      })),
    [mapMarkets],
  );

  const odds = useMemo(() => oddsByStory(trends, analysis), [trends, analysis]);
  const oddsLabelBySlug = useMemo(() => oddsLabels(odds), [odds]);

  // ---------------------------------------------------------------------
  // The news on the globe
  //
  // Every story is a light until the reader has read it, and a place whose
  // stories are all read keeps a hollow ring. Read is the one notion of seen
  // the screen has: the dock's hairlines, `caught up` and the globe's rings
  // all come from `lib/read-store.ts`, so no two of them can disagree. The
  // globe subscribes to it itself (`MiniGlobe`); `lib/story-places.ts`
  // groups the river into the places the marks stand for.
  // ---------------------------------------------------------------------
  const fresh = useFreshSlugs();
  const { storyRows, cameraTrack, places } = useMapStories({ river, fresh, odds: oddsLabelBySlug });
  const openingArticles = useMemo(
    () => (opening && starter ? [starter] : river),
    [opening, starter, river],
  );
  const openingPlaces = useMemo(
    () =>
      opening && starter
        ? places
            .filter((place) => place.slugs.includes(starter.slug))
            .map((place) => ({
              ...place,
              slugs: [starter.slug],
              lat: starter.lat ?? place.lat,
              lng: starter.lng ?? place.lng,
            }))
        : places,
    [opening, places, starter],
  );

  const resolvableEntityIds = useMemo(() => new Set(indicatorsById.keys()), [indicatorsById]);
  const activeIndicator = useMemo(
    () => (activeEntity ? (indicatorsById.get(activeEntity.indicatorId) ?? null) : null),
    [activeEntity, indicatorsById],
  );

  // Against the loaded river only: pruning against an empty one is exactly the
  // partial-payload wipe the store's age guard exists to refuse.
  useEffect(() => {
    if (river.length === 0) return;
    pruneRead(new Set(river.map((a) => a.slug)));
  }, [river]);

  useEffect(
    () => () => {
      if (zoomSettleTimerRef.current) clearTimeout(zoomSettleTimerRef.current);
    },
    [],
  );

  // ---------------------------------------------------------------------
  // Refs for stable callbacks
  // ---------------------------------------------------------------------
  const groupedRef = useRef(grouped);
  groupedRef.current = grouped;
  const generatedRef = useRef(generated);
  generatedRef.current = generated;
  const offlineRef = useRef(offline);
  offlineRef.current = offline;
  const chokepointsRef = useRef(chokepoints);
  chokepointsRef.current = chokepoints;
  const trendsRef = useRef(trends);
  trendsRef.current = trends;
  const gdacsAlertsRef = useRef(gdacsAlerts);
  gdacsAlertsRef.current = gdacsAlerts;
  const conflictEventsRef = useRef(conflictEvents);
  conflictEventsRef.current = conflictEvents;
  const famineAreasRef = useRef(famineAreas);
  famineAreasRef.current = famineAreas;
  const thermalEventsRef = useRef(thermalEvents);
  thermalEventsRef.current = thermalEvents;
  const genocideRef = useRef(genocideSituations);
  genocideRef.current = genocideSituations;
  const storyRowsRef = useRef(storyRows);
  storyRowsRef.current = storyRows;
  const rankedRef = useRef(rankedInstruments);
  rankedRef.current = rankedInstruments;
  // A live Red alert is one line under the gauges (`AlertPill`), below the
  // player when it is up; a top toast and the globe's market marks start
  // under it, so neither lands on it.
  const alertTitle = now[0]?.title ?? null;
  const alertTop = topChromeHeight + (briefingVisible ? playerHeight : 0);
  const topToastOffset = alertTop + (alertTitle ? ALERT_ROW : 0);
  const marketTop = alertTop + (alertTitle ? ALERT_ROW : 0);
  const marketViewport = useMemo(
    () => ({ top: marketTop, bottom: marketBottom }),
    [marketTop, marketBottom],
  );

  const nowRef = useRef(now);
  nowRef.current = now;

  // ---------------------------------------------------------------------
  // Camera control
  // ---------------------------------------------------------------------
  /** Send the camera to a place that is not a story — a gauge, an alert —
   *  and hold it there until the deck takes it back. */
  const flyTo = useCallback(
    (coords: LatLng | null) => {
      if (coords) flyToPlace(coords);
    },
    [flyToPlace],
  );

  /** The clip story `index` rests at, for a flight to land on. */
  const framingFor = useCallback((index: number) => globeRef.current?.framingFor(index) ?? 0, []);

  // Prepare both decisions for the UI thread. The pan reads the crossing
  // when claimed and the destination when released, even while JS is busy.
  useEffect(() => {
    // The opening globe only knows the starter's framing. Let JS resolve
    // the first swipe until the full article list has mounted.
    if (opening) {
      destinations.value = [];
      ridesFinger.value = [];
      return;
    }
    const targets = storyRows.map(({ coords }, i) =>
      coords ? { lat: coords[0], lng: coords[1], framing: framingFor(i) } : null,
    );
    const framing = (i: number) => targets[i]?.framing ?? 0;
    ridesFinger.value = storyRows.map((_, i) => !swipeFlies(storyRows, i, i + 1, framing));
    destinations.value = targets;
  }, [destinations, framingFor, opening, ridesFinger, storyRows]);

  // The story in front, for a swipe to decide whether the camera is still on
  // it. Read from the ref, which a swipe sets as it is let go: `deckIndex`
  // follows a landing later, and a feed arriving in between would write the
  // story being left back as the front.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `deckIndex` is when to run; the ref is what to read
  useEffect(() => {
    setCameraFront(storyRows[deckIndexRef.current]?.coords ?? null);
  }, [deckIndex, setCameraFront, storyRows]);

  /** A pinch has ended: redraw at full detail once any hand-back has eased. */
  const handleZoomSettle = useCallback((delayMs: number, epoch: number) => {
    if (zoomSettleTimerRef.current) clearTimeout(zoomSettleTimerRef.current);
    zoomSettleTimerRef.current = setTimeout(() => {
      zoomSettleTimerRef.current = null;
      globeRef.current?.settle(epoch);
    }, delayMs);
  }, []);

  // ---------------------------------------------------------------------
  // The deck
  // ---------------------------------------------------------------------
  // The story or briefing still being fetched for an alert or a link is let go
  // when the reader moves to something else, not at any touch of the screen.
  // Both are made further down, so the moves reach them through refs.
  const cancelPendingOpenRef = useRef<() => void>(() => {});
  const cancelBriefingTapRef = useRef<() => void>(() => {});
  const movedOn = useCallback(() => cancelPendingOpenRef.current(), []);
  /** The sheet is being put down by a return, not by the reader: an alert just
   *  tapped is still wanted. */
  const returnCollapseRef = useRef(false);

  /**
   * Forget a swipe whose landing will not be reported, because the deck is
   * being moved again first (a jump, a scrub, a feed that shifted the
   * indices).
   */
  const dropRelease = useCallback(() => {
    releasedRef.current = null;
  }, []);

  /**
   * Put a story in front of the deck — a tap on its light, a row in the list,
   * a notification, a related story in another sheet.
   *
   * A jump, never an animated swipe: an animated pass from the first story to
   * the thirtieth would send the camera through twenty-nine datelines. The
   * camera is held where it is (`cameraOwner = 1`) the instant the position
   * jumps, then flies. For a tapped light the order is the interaction: the
   * story is read first — opening a story is reading it, without the dwell —
   * so the next reprojection drops the mark on the frame the burst starts
   * over it; the card swaps at once, so the words arrive with the burst; and
   * the camera waits for the burst to finish, so the colour plays where the
   * mark was instead of being dragged across the earth.
   */
  const focusStory = useCallback(
    (slug: string, options: FocusOptions = {}) => {
      const ownsCamera =
        options.cameraEpoch === undefined || options.cameraEpoch === requestEpoch.value;
      // A scrub already moved the cards on UI. A newer globe gesture keeps
      // its camera, while React still needs that card's committed selection.
      if (!ownsCamera && !options.deckMoved) return;
      setExplored(true);
      const index = storyRowsRef.current.findIndex((r) => r.slug === slug);
      if (index < 0) {
        pendingFocusRef.current = { slug, ...options };
        // Older than the day but still in the feed: keep it in the river, and
        // the pending focus lands once the river includes it.
        if (CATEGORIES.some((c) => groupedRef.current[c].some((a) => a.slug === slug))) {
          pinStory(slug);
        }
        return;
      }
      pendingFocusRef.current = null;
      const row = storyRowsRef.current[index];
      dropRelease();
      if (options.afterBurst || options.grow || options.read) markRead(slug);
      cameraClaimedRef.current = true;

      const coords = row?.coords ?? null;
      // Held before the deck jumps, so the jump cannot drag the camera
      // through every dateline between; the flight hands it back on landing.
      if (coords && ownsCamera) holdCamera(options.cameraEpoch);
      deckIndexRef.current = index;
      currentSlugRef.current = slug;
      // `storyCommitted` too, not left to the deck's own sync: that runs when
      // `deckIndex` changes, and with a swipe still landing React can already
      // hold this very story — the one just left — so nothing would change.
      if (!options.deckMoved) {
        storyProgress.value = index;
        storyCommitted.value = index;
      }
      setDeckIndex(index);

      if (coords && ownsCamera) {
        const framing = framingFor(index);
        flyToStory(
          coords,
          index,
          framing,
          options.afterBurst && !reduceMotion ? COLLECT_MS - 120 : 0,
          options.cameraEpoch,
        );
      }
      if (options.grow) {
        const via = options.via ?? 'card';
        // Already open, the sheet does not move, and nothing else would say so.
        const started = options.started ?? Date.now();
        if (sheetDetentRef.current === 'full') {
          trackReading('story.open', started);
          void analytics.track(ANALYTICS_EVENTS.STORY_OPENED, { via });
        } else {
          openViaRef.current = { via, at: Date.now(), started };
        }
        mapSheetRef.current?.expand();
      }
    },
    [
      dropRelease,
      flyToStory,
      framingFor,
      holdCamera,
      pinStory,
      reduceMotion,
      requestEpoch,
      storyCommitted,
      storyProgress,
    ],
  );

  const placedStarter = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!starter || loading || placedStarter.current === starter.slug || explored) return;
    const index = storyRows.findIndex((row) => row.slug === starter.slug);
    if (index < 0 || cameraClaimedRef.current || pendingFocusRef.current) return;
    placedStarter.current = starter.slug;
    deckIndexRef.current = index;
    currentSlugRef.current = starter.slug;
    launchFrontSlugRef.current = starter.slug;
    storyProgress.value = index;
    storyCommitted.value = index;
    setDeckIndex(index);
    setCameraFront(storyRows[index]?.coords ?? null);
  }, [starter, loading, explored, storyRows, setCameraFront, storyProgress, storyCommitted]);

  // A focus that arrived before its story did.
  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (pending && storyRows.some((r) => r.slug === pending.slug)) {
      focusStory(pending.slug, pending);
    }
  }, [storyRows, focusStory]);

  // Keep the selected slug across feed reordering. Only remap indices: a
  // refresh is not a camera action, and must preserve the reader's exploration.
  useLayoutEffect(() => {
    const slug = currentSlugRef.current;
    let index = slug ? storyRows.findIndex((r) => r.slug === slug) : -1;
    const sameStory = index >= 0;
    if (index < 0) index = Math.min(deckIndexRef.current, storyRows.length);
    if (index === deckIndexRef.current && (sameStory || !slug)) return;
    const previousIndex = deckIndexRef.current;
    deckIndexRef.current = index;
    currentSlugRef.current = storyRows[index]?.slug ?? null;
    dropRelease();
    // The camera's front too. The effect that sets it ran before this one, on
    // the ref this has just corrected, and runs again only when `deckIndex`
    // changes, which it does not when React already held this index.
    setCameraFront(storyRows[index]?.coords ?? null);
    remapStory(previousIndex, index, sameStory);
    storyCommitted.value = index;
    setDeckIndex(index);
  }, [storyRows, dropRelease, remapStory, setCameraFront, storyCommitted]);

  const handleSelectArticle = useCallback(
    (slug: string, category: Category, via: StoryOpenVia = 'card') => {
      const started = Date.now();
      movedOn();
      menuSheetRef.current?.dismiss();
      // `category` is still in the signature because callers (bookmarks,
      // notification payloads, related-story rows) know it and the feed is
      // still grouped by it underneath.
      const actual = CATEGORIES.find((c) => groupedRef.current[c].some((a) => a.slug === slug));
      if (!actual) {
        const bookmark = getBookmarks().find((b) => b.article.slug === slug);
        if (bookmark) {
          // A saved story is usually older than the day's window.
          pinStory(slug);
          injectArticle(bookmark.article, category);
        } else {
          trackReading('story.open', started, 'missing');
          toastRef.current?.show('That story is no longer available');
          return;
        }
      }
      focusStory(slug, { grow: true, via, started });
    },
    [focusStory, injectArticle, movedOn, pinStory],
  );
  /** A saved story, from the menu. */
  const handleMenuSelectArticle = useCallback(
    (slug: string, category: Category) => handleSelectArticle(slug, category, 'menu'),
    [handleSelectArticle],
  );

  // The gauge whose card is open: its slot is marked and the globe rings its
  // place until the card closes, so a ring on the planet always has a gauge.
  const [selectedGauge, setSelectedGauge] = useState<StripItem | null>(null);

  const openCard = useCallback((card: SwipeCard | 'archive-gold') => {
    setActiveCard(card);
    cardSheetRef.current?.present();
  }, []);

  const handleStripPress = useCallback(
    (item: StripItem) => {
      markHintDone('globe');
      flyTo(item.coords);
      setSelectedGauge(item);
      openCard(item.card);
    },
    [flyTo, openCard],
  );

  const handleNowPress = useCallback(
    (item: NowItem) => {
      flyTo(item.coords);
      const alert = gdacsAlertsRef.current.find((a) => a.eventid === item.gdacsEventId);
      if (alert) {
        setActiveAlert(alert);
        disasterSheetRef.current?.present();
      }
    },
    [flyTo],
  );

  /** The contract's own card where the deck admitted it; otherwise the market
   *  itself — a price is only worth printing if the reader can check it. */
  const handleOddsPress = useCallback(
    (value: StoryOdds) => {
      const card = rankedRef.current.find((c) => c.id === value.id);
      if (card) openCard(card);
      else if (value.marketUrl) openExternal(value.marketUrl);
    },
    [openCard],
  );

  /** The gauge a menu row stands for: its slot or its mark, where the globe
   *  can find it. A market signal stands in for its exchange's row under the
   *  signal's id; with no slot, the exchange's mark is still where it is. */
  const gaugeForRow = useCallback(
    (row: CatalogRow): StripItem | null =>
      mapMarkets.find((item) => item.id === row.id) ??
      strip.find((item) => item.id === row.id) ??
      (row.exchange
        ? mapMarkets.find((item) => item.id === `mkt:${row.exchange?.id}`)
        : undefined) ??
      null,
    [strip, mapMarkets],
  );

  /** A strait with nothing to chart has no page: it closes the menu, finds
   *  the strait on the globe, and says its name, as a tap on its mark does.
   *  It is the one row that moves the globe. A row that opens as a page of
   *  the menu leaves the globe alone: the menu covers it, and a reader who
   *  closed the menu came back to an earth turned somewhere they had not
   *  asked for (the user, 2026-10-10). */
  const handleMenuRowSelect = useCallback(
    (row: CatalogRow) => {
      const gauge = gaugeForRow(row);
      if (gauge) flyTo(gauge.coords);
      else if (row.chokepoint) flyTo([row.chokepoint.lat, row.chokepoint.lng]);
      handOffSheet(menuSheetRef, () => toastRef.current?.show(row.chokepoint?.name ?? row.short));
    },
    [flyTo, gaugeForRow, handOffSheet],
  );

  const openOverlay = useCallback((selection: OverlaySelection) => {
    setActiveOverlay(selection);
    overlaySheetRef.current?.present();
  }, []);

  /**
   * Open a hazard mark's sheet — a genocide determination, a famine area, a
   * thermal anomaly, a disaster, a conflict event — from the tap the globe
   * produced on it, or from a row in the menu's `world hazards` that carries
   * the same tap. True when the tap was one of these.
   */
  const openMark = useCallback(
    (result: TapResult): boolean => {
      if (result.genocideId) {
        const situation = genocideRef.current.find((g) => g.id === result.genocideId);
        if (situation) openOverlay({ kind: 'genocide', situation });
        return true;
      }
      if (result.famineAreaId) {
        const area = famineAreasRef.current.find((a) => a.id === result.famineAreaId);
        if (area) openOverlay({ kind: 'famine', area });
        return true;
      }
      if (result.thermalEventId) {
        const event = thermalEventsRef.current.find((e) => e.id === result.thermalEventId);
        if (event) openOverlay({ kind: 'thermal', event });
        return true;
      }
      if (result.gdacsEventId) {
        const alert = gdacsAlertsRef.current.find((a) => a.eventid === result.gdacsEventId);
        if (alert) {
          setActiveAlert(alert);
          disasterSheetRef.current?.present();
        }
        return true;
      }
      if (result.conflictEventId) {
        const evt = conflictEventsRef.current.find((e) => e.id === result.conflictEventId);
        if (evt) {
          setActiveConflict(evt);
          conflictSheetRef.current?.present();
        }
        return true;
      }
      return false;
    },
    [openOverlay],
  );

  // ---------------------------------------------------------------------
  // Globe taps
  // ---------------------------------------------------------------------
  const handleCountryPress = useCallback(
    (result: TapResult, cameraEpoch?: number) => {
      // No haptic here: a press never gives one, and a globe tap has already
      // had its hit (`onImpact` on the tap layer).
      // Any path here — globe tap, marker tap, or inline country link — proves
      // the reader has met the map layer; the globe hint retires on all of them.
      markHintDone('globe');
      cameraClaimedRef.current = true;
      const candidates = mapCandidates(result.candidates ?? [result], {
        stories: storyRowsRef.current,
        markets: rankedRef.current,
        chokepoints: chokepointsRef.current,
        alerts: gdacsAlertsRef.current,
        conflicts: conflictEventsRef.current,
        famine: famineAreasRef.current,
        thermal: thermalEventsRef.current,
        genocide: genocideRef.current,
      });
      if (candidates.length === 0) {
        toastRef.current?.show('This map item is no longer available');
        return;
      }
      if (candidates.length > 1) {
        setChooserCandidates(candidates);
        disambiguationSheetRef.current?.present();
        return;
      }
      result = candidates[0] as TapResult;
      if (result.storySlug) {
        movedOn();
        focusStory(result.storySlug, { afterBurst: true, cameraEpoch });
        return;
      }
      if (openMark(result)) return;
      if (result.marketSignalId) {
        const card = rankedRef.current.find((c) => c.id === result.marketSignalId);
        if (card) {
          const gauge = mapMarketsRef.current.find((item) => item.id === card.id) ?? null;
          setSelectedGauge(gauge);
          openCard(card);
        }
        return;
      }
      if (result.chokepointId) {
        // The strait's card, the same one its gauge opens. The mark opened a
        // sheet of its own with a different chart, and a strait read one way
        // from the top of the screen and another from the globe.
        const id = `strait-${result.chokepointId}`;
        const cp = chokepointsRef.current.find((c) => c.id === result.chokepointId);
        // Built from the strait alone when the deck has none: the marks come
        // from `chokepoints.json`, the deck waits for `trends.json`.
        const card =
          rankedRef.current.find((c) => c.id === id) ??
          (cp ? straitCardFor(cp, trendsRef.current, new Date()) : null);
        if (card) {
          setSelectedGauge(stripRef.current.find((item) => item.id === id) ?? null);
          openCard(card);
        } else if (cp) {
          toastRef.current?.show(cp.name);
        }
        return;
      }
      // A coverage glow opens its newest unread story just like a beacon.
      // Heatmap history can outlive the river: in that case the country is
      // still useful, but a toast must never promise a story it cannot open.
      if (result.isHotspot) {
        const slug = coverageStory(result, storyRowsRef.current, getReadSlugs());
        if (slug) {
          // Read at once, or the next tap on the glow would pick this story
          // again and never reach the one under it.
          movedOn();
          focusStory(slug, { cameraEpoch, read: true });
          return;
        }
        if (!result.countryName) {
          toastRef.current?.show('No current story');
          return;
        }
        result = countryTap(result.countryName);
      }
      setCountrySheet(result);
      countrySheetRef.current?.present();
    },
    [focusStory, movedOn, openCard, openMark],
  );

  // ---------------------------------------------------------------------
  // The rest of the handlers, carried over
  // ---------------------------------------------------------------------
  const handleArticleBookmark = useCallback((article: RiverArticle) => {
    const category = article.category;
    const removed = getBookmarks().find((b) => b.article.slug === article.slug);
    const added = toggleBookmark(article, category);
    markHintDone('bookmark');
    hapticNotification();
    if (added) {
      toastRef.current?.show('Saved');
      void analytics.track(ANALYTICS_EVENTS.STORY_SAVED);
    } else {
      toastRef.current?.show('Removed · Undo', {
        onPress: () => {
          if (removed) restoreBookmark(removed);
          hapticNotification();
        },
        hint: 'Puts the story back in saved stories',
      });
    }
  }, []);

  /**
   * Open the menu. It opens where the reader left it when they come back
   * within `MENU_RESUME_MS` (2026-09-26: closing it from a card to glance at
   * the map used to cost the way back), and at its root after longer.
   */
  const menuClosedAtRef = useRef(0);
  const [menuRootKey, setMenuRootKey] = useState(0);
  const handleMenuPress = useCallback(() => {
    if (Date.now() - menuClosedAtRef.current > MENU_RESUME_MS) {
      setMenuRootKey((k) => k + 1);
    }
    setMenuOpen(true);
    menuSheetRef.current?.present();
  }, []);

  const handleBriefingPress = useCallback(() => {
    markHintDone('masthead');
    cancelBriefingTapRef.current();
    briefingChromeRef.current?.toggle();
  }, []);
  /** A briefing push: it plays, and one already playing goes on. A toggle
   *  here paused the briefing the reader was listening to. */
  const handleBriefingPush = useCallback((audio: NonNullable<typeof briefing>) => {
    markHintDone('masthead');
    setPlaybackRequest({
      source: 'briefing_push',
      date: audio.date,
      recorded: audio.generated,
      serial: ++widgetSerial.current,
    });
  }, []);
  const handleBriefingUnavailable = useCallback((retry?: () => void) => {
    hapticError();
    if (!retry) {
      toastRef.current?.show('Briefing unavailable', undefined, 'top');
      return;
    }
    toastRef.current?.show(
      'Briefing unavailable · Retry',
      { onPress: retry, hint: 'Opens the briefing' },
      'top',
    );
  }, []);
  /** Up while an alert or a link is being fetched, taken down when it is not. */
  const showWaiting = useCallback((message: string, waiting: boolean, position?: 'top') => {
    if (waiting) {
      const toast = (menuOpenRef.current ? menuToastRef.current : null) ?? toastRef.current;
      toast?.show(message, undefined, position, WAITING_TOAST_MS);
    } else {
      menuToastRef.current?.hide(message);
      toastRef.current?.hide(message);
    }
  }, []);
  const handleStoryWaiting = useCallback(
    (waiting: boolean) => showWaiting('Opening story…', waiting),
    [showWaiting],
  );
  const handleBriefingWaiting = useCallback(
    (waiting: boolean) => showWaiting('Opening briefing…', waiting, 'top'),
    [showWaiting],
  );
  const handleBriefingPlaybackError = useCallback(() => {
    hapticError();
    if (widgetPlayback?.close) {
      const close = widgetPlayback.close;
      briefingChromeRef.current?.dismiss();
      openCard(datedCard(close));
      toastRef.current?.show('Audio unavailable for this edition', undefined, 'top');
      return;
    }
    toastRef.current?.show(
      'Briefing playback failed · Retry',
      { onPress: handleBriefingPress, hint: 'Plays today’s briefing' },
      'top',
    );
  }, [handleBriefingPress, widgetPlayback, openCard]);

  const handleSourcesPress = useCallback((article: Article) => {
    markHintDone('sources');
    setSheetSources(article.sources);
    setSheetDivergence(article.sentimentDivergence ?? null);
    sourcesSheetRef.current?.present();
  }, []);

  const handleShare = useCallback((article: RiverArticle) => {
    const { content, options } = storyShare(article, Platform.OS);
    // Where it went (iOS's `activityType`) is not sent.
    Share.share(content, options)
      .then((result) =>
        analytics.track(ANALYTICS_EVENTS.STORY_SHARED, {
          completed: result.action === Share.sharedAction,
        }),
      )
      .catch(() => {});
  }, []);

  const countryAlerts = useMemo<GdacsAlert[]>(
    () => (countrySheet?.countryName ? alertsInCountry(countrySheet.countryName, gdacsAlerts) : []),
    [countrySheet?.countryName, gdacsAlerts],
  );

  /** The hazard marks in the open country, as rows — see `CountrySheet.hazards`. */
  const countryHazards = useMemo<CountryHazard[]>(() => {
    const name = countrySheet?.countryName;
    if (!name) return [];
    return marksInCountry(name, genocideSituations, famineAreas).map(({ selection, ...mark }) => ({
      ...mark,
      onPress: () => handOffSheet(countrySheetRef, () => openOverlay(selection)),
    }));
  }, [countrySheet?.countryName, famineAreas, genocideSituations, handOffSheet, openOverlay]);

  /** What the hazard sources count in the open country — see `CountrySheet.facts`. */
  const countryFactRows = useMemo(
    () =>
      countrySheet?.countryName
        ? countryFacts(countrySheet.countryName, famineTotals, conflictWeek)
        : [],
    [countrySheet?.countryName, famineTotals, conflictWeek],
  );

  const handleCountryAlertPress = useCallback(
    (alert: GdacsAlert) => {
      handOffSheet(countrySheetRef, () => {
        setActiveAlert(alert);
        disasterSheetRef.current?.present();
      });
    },
    [handOffSheet],
  );

  const openCountry = useCallback((countryName: string, data?: CountryData | null) => {
    setCountrySheet(countryTap(countryName, data));
    countrySheetRef.current?.present();
  }, []);

  const handleEntityPress = useCallback(
    (entity: Entity) => {
      if (!indicatorsById.get(entity.indicatorId)) return;
      setActiveEntity(entity);
      entitySheetRef.current?.present();
    },
    [indicatorsById],
  );

  const sheetOpen =
    menuOpen ||
    primerOpen ||
    sheetSources.length > 0 ||
    countrySheet !== null ||
    activeAlert !== null ||
    activeConflict !== null ||
    activeCard !== null ||
    activeOverlay !== null ||
    chooserCandidates.length > 0 ||
    activeEntity !== null;
  const sheetOpenRef = useRef(sheetOpen);
  sheetOpenRef.current = sheetOpen;

  // A platform sheet coming up is a screen: `/sheet/<sheet>`, by the sheet
  // and never by what it shows. A hand-off opens the next before the last
  // has closed, so each is told as it joins what is open.
  const openSheets = [
    menuOpen && 'menu',
    primerOpen && 'primer',
    sheetSources.length > 0 && 'sources',
    countrySheet !== null && 'country',
    activeAlert !== null && 'disaster',
    activeConflict !== null && 'conflict',
    activeCard !== null && 'card',
    activeOverlay !== null && 'overlay',
    chooserCandidates.length > 0 && 'chooser',
    activeEntity !== null && 'entity',
  ]
    .filter((name): name is string => typeof name === 'string')
    .join(' ');
  const viewedSheetsRef = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const open = new Set(openSheets ? openSheets.split(' ') : []);
    for (const name of open) {
      if (!viewedSheetsRef.current.has(name)) {
        void analytics.track(ANALYTICS_EVENTS.SCREEN_VIEWED, { screen: `/sheet/${name}` });
      }
    }
    viewedSheetsRef.current = open;
  }, [openSheets]);

  const { activeHint, dismissActiveHint } = useOnboardingHints({
    ready: !loading && heatmapReady,
    // Not on the end card either: every lesson there points at a next story
    // or a story to open, and the end card has neither.
    suppressed: opening || sheetOpen || briefingVisible || deckIndex >= storyRows.length,
  });

  /** The pill itself was tapped away. */
  const handleHintTap = useCallback(() => dismissActiveHint('tap'), [dismissActiveHint]);

  const primerTriedRef = useRef(false);
  const primerAction = useRef<PrimerAction | null>(null);
  const presentPrimer = useCallback((action: PrimerAction) => {
    if (primerAction.current || sheetOpenRef.current) return;
    primerAction.current = action;
    primerTriedRef.current = true;
    setPrimerOpen(true);
    primerSheetRef.current?.present();
    void analytics.track(ANALYTICS_EVENTS.PERMISSION_PROMPT_SHOWN, {
      permission: 'notifications',
      primed: true,
      source: action.source,
    });
  }, []);
  const enableFromPrimer = useCallback(async () => {
    await primerAction.current?.enable();
  }, []);
  const offerContext = useMemo(
    () => ({
      present: presentPrimer,
      edition: briefing?.date ?? generated?.slice(0, 10) ?? '',
      obscured: sheetOpen,
      storyTop: screenHeight - layout.full,
      storyBottom: screenHeight - layout.dock - ACTIONS_ROW,
    }),
    [presentPrimer, briefing?.date, generated, sheetOpen, screenHeight, layout.full, layout.dock],
  );

  const caughtUpFiredRef = useRef(false);

  /** The reader has swiped onto the first story they had already seen. Said
   *  once a session, with the haptic the old reader gave the same boundary;
   *  returns whether it did. */
  const handleCaughtUp = useCallback((): boolean => {
    if (caughtUpFiredRef.current) return false;
    caughtUpFiredRef.current = true;
    hapticNotification();
    return true;
  }, []);

  /**
   * A finger has started a swipe on the deck. Whether the camera follows it is
   * decided on the UI thread as the pan claims it (`claimForDeck`); this is
   * the JS half. It used to read the camera from here, and a JS read of a
   * value the UI thread is writing blocks until the UI thread answers.
   */
  const handleDeckDragStart = useCallback(() => {
    setExplored(true);
    cameraClaimedRef.current = true;
    dismissActiveHint('swipe');
  }, [dismissActiveHint]);

  /**
   * A swipe has been let go toward another story: the half of a landing that
   * belongs to the hand. Nothing here sets React state. A commit now would
   * fall in the first frames of the card's spring, and Reanimated holds its
   * frames back until a commit has mounted (`StoryDeck`); the screen is told
   * by `handleDeckLanded`.
   */
  const handleDeckRelease = useCallback(
    (index: number, cameraHandled = false) => {
      movedOn();
      const leavingIndex = deckIndexRef.current;
      deckIndexRef.current = index;
      const row = storyRowsRef.current[index];
      currentSlugRef.current = row?.slug ?? null;
      releasedRef.current = { index };
      // The next swipe's claim reads the front before `deckIndex` has moved.
      if (!cameraHandled) setCameraFront(row?.coords ?? null);
      // The story being left is still the one in front until the landing, and
      // its dwell must not run out on the way.
      restartDwellRef.current();
      // A screen reader moves the deck through the card's next/previous
      // actions, and the card that replaces the one it was reading has no
      // focus to announce itself.
      if (row?.title) announce(row.title);
      // One landing, one haptic: caught up says more than the swipe does, so
      // it takes its place.
      const said = row?.mark === 'earlier' && handleCaughtUp();
      if (!said) hapticSwipe();
      // Accessibility steps and releases before the first framing is
      // available still use the JS path. A swipe already started on UI
      // must not be replayed after the reader has touched the globe.
      if (!cameraHandled && row?.coords) {
        const framing = framingFor(index);
        if (swipeFlies(storyRowsRef.current, leavingIndex, index, framingFor)) {
          // Longer than the card's own landing: the camera leaves the deck
          // here, at the lift, and flies the rest from wherever the finger got
          // it to, at the pace the distance asks for. The landing hands it
          // back.
          flyToStory(row.coords, index, framing);
        } else {
          // The earth was left somewhere else (a drag, a gauge): fly it to the
          // story the swipe landed on. Otherwise the spring is already
          // carrying it and this is a no-op.
          flyToStoryIfHeld(row.coords, index, framing);
        }
      }
    },
    [flyToStory, flyToStoryIfHeld, framingFor, handleCaughtUp, movedOn, setCameraFront],
  );

  /**
   * The card is on the story a swipe released it toward, or a finger came
   * down before it was: now the screen is told. Only for a release still
   * waiting, and only while the deck is still heading there. A landing can
   * reach JS after a tap has jumped the deck elsewhere, and its index set
   * then would put React on one story with the cards on another; a jump or a
   * scrub also lands the deck, and neither is a swipe.
   */
  const handleDeckLanded = useCallback((index: number) => {
    const released = releasedRef.current;
    if (released?.index !== index || deckIndexRef.current !== index) return;
    releasedRef.current = null;
    setDeckIndex(index);
    recordArticleSnap();
    void recordStorySwipe();
    // The rating ask waits for the end of the day's stories, where reading
    // has stopped by itself, and never in a session that already asked
    // about notifications.
    if (index >= storyRowsRef.current.length && !primerTriedRef.current && !sheetOpenRef.current)
      void maybeRequestReview();
  }, []);

  const goToStory = useCallback(
    (index: number) => {
      const row = storyRowsRef.current[index];
      if (!row) return;
      movedOn();
      focusStory(row.slug);
    },
    [focusStory, movedOn],
  );
  const goToScrubbedStory = useCallback(
    (index: number, slug?: string, cameraEpoch?: number) => {
      const rows = storyRowsRef.current;
      const target = slug === undefined ? index : rows.findIndex((row) => row.slug === slug);
      const row = rows[target];
      if (!row) return;
      // A newer swipe has already committed another card. A globe gesture
      // leaves the card in place and only supersedes the scrub's camera.
      if (
        cameraEpoch !== undefined &&
        cameraEpoch !== requestEpoch.value &&
        storyCommitted.value !== index
      )
        return;
      movedOn();
      focusStory(row.slug, { deckMoved: target === index, cameraEpoch });
    },
    [focusStory, movedOn, requestEpoch, storyCommitted],
  );
  // The card's accessibility actions slide the deck one story, exactly as a
  // swipe would; `goToStory` is a jump, for the scrubber.
  const handleNextStory = useCallback(() => deckRef.current?.step(1), []);
  const handlePreviousStory = useCallback(() => deckRef.current?.step(-1), []);

  const expandSheet = useCallback(() => {
    mapSheetRef.current?.expand();
  }, []);
  const collapseSheet = useCallback(() => {
    mapSheetRef.current?.collapse();
  }, []);
  const handleDetentChange = useCallback(
    (detent: MapSheetDetent) => {
      const returning = returnCollapseRef.current && detent === 'peek';
      returnCollapseRef.current = false;
      if (!returning && detent !== sheetDetentRef.current) movedOn();
      sheetDetentRef.current = detent;
      setSheetDetent(detent);
      const asked = openViaRef.current;
      openViaRef.current = null;
      if (detent !== 'full') return;
      // Asked for by name a moment ago, or the reader's own open on the map.
      const recent = asked && Date.now() - asked.at < STORY_OPEN_VIA_MS;
      if (recent) {
        trackReading('story.open', asked.started);
        trackReading('story.expand', asked.at);
      }
      const via = recent ? asked.via : 'card';
      void analytics.track(ANALYTICS_EVENTS.STORY_OPENED, { via });
      dismissActiveHint('swipe');
      // Opening a story is reading it, without waiting out the dwell.
      const row = storyRowsRef.current[deckIndexRef.current];
      if (row) markRead(row.slug);
    },
    [dismissActiveHint, movedOn],
  );

  const handleMastheadAlertPress = useCallback(() => {
    const item = nowRef.current[0];
    if (item) handleNowPress(item);
  }, [handleNowPress]);

  const handleExplore = useCallback(() => setExplored(true), []);
  const handleWidgetDismiss = useCallback(() => setPlaybackRequest(null), []);
  const handleMenuDismiss = useCallback(() => {
    menuClosedAtRef.current = Date.now();
    setMenuOpen(false);
    runSheetHandOff();
  }, [runSheetHandOff]);
  const handleCountryDismiss = useCallback(() => {
    setCountrySheet(null);
    runSheetHandOff();
  }, [runSheetHandOff]);
  const handleDisasterDismiss = useCallback(() => {
    setActiveAlert(null);
    runSheetHandOff();
  }, [runSheetHandOff]);
  const handleConflictDismiss = useCallback(() => {
    setActiveConflict(null);
    runSheetHandOff();
  }, [runSheetHandOff]);
  const handleChooserDismiss = useCallback(() => {
    setChooserCandidates([]);
    runSheetHandOff();
  }, [runSheetHandOff]);
  const handleEntityDismiss = useCallback(() => setActiveEntity(null), []);
  const handlePrimerDismiss = useCallback(() => {
    setPrimerOpen(false);
    primerAction.current?.restore();
    primerAction.current = null;
  }, []);
  const handleCardDismiss = useCallback(() => {
    setActiveCard(null);
    setSelectedGauge(null);
  }, []);
  const explicitStoryRef = useRef(false);
  const frontFlightRef = useRef(false);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') explicitStoryRef.current = false;
    });
    return () => subscription.remove();
  }, []);
  const openResolvedStory = useCallback(
    (slug: string, article?: Article, category?: Category) => {
      pinStory(slug);
      if (article && category) injectArticle(article, category);
      // Every platform sheet, not only the card and the menu: a link that
      // arrives over the country sheet, say, grew its story behind it, and
      // looked as if it had done nothing. A closed sheet ignores the call.
      for (const sheet of [
        cardSheetRef,
        menuSheetRef,
        primerSheetRef,
        sourcesSheetRef,
        countrySheetRef,
        disasterSheetRef,
        conflictSheetRef,
        disambiguationSheetRef,
        entitySheetRef,
        overlaySheetRef,
      ]) {
        sheet.current?.dismiss();
      }
      const pressed = pressViaRef.current;
      focusStory(slug, {
        grow: true,
        started: requestedAt.current,
        via: pressed?.slug === slug ? pressed.via : 'card',
      });
    },
    [focusStory, injectArticle, pinStory],
  );
  // The opener is made before the press that uses it, so its retry reaches
  // the press through a ref.
  const storyPressRef = useRef<(slug: string) => void>(() => {});
  const reportStoryError = useCallback((slug: string, missing: boolean) => {
    trackReading('story.open', requestedAt.current, missing ? 'missing' : 'retry');
    const toast = (menuOpenRef.current ? menuToastRef.current : null) ?? toastRef.current;
    // A story the site has no file for (one without a place, or a slug since
    // removed) cannot be fetched by trying again.
    if (missing) {
      toast?.show('That story is no longer available');
      return;
    }
    toast?.show('Story unavailable · Retry', {
      onPress: () => storyPressRef.current(slug),
      hint: 'Opens the story',
    });
  }, []);
  const { open: resolveStory, cancel: cancelArchive } = useStoryOpener(
    groupedRef,
    openResolvedStory,
    reportStoryError,
    handleStoryWaiting,
  );
  const handleCardStoryPress = useCallback(
    (slug: string) => {
      // A notification/link takes precedence over this foreground session's
      // delayed refresh, including a front flight already queued by it.
      cancelBriefingTapRef.current();
      explicitStoryRef.current = true;
      frontFlightRef.current = false;
      pendingFocusRef.current = null;
      requestedAt.current = Date.now();
      void resolveStory(slug);
    },
    [resolveStory],
  );
  storyPressRef.current = handleCardStoryPress;
  /** `handleCardStoryPress`, saying where the story was asked for. */
  const storyPressFrom = useCallback(
    (via: StoryOpenVia) => (slug: string) => {
      pressViaRef.current = { slug, via };
      handleCardStoryPress(slug);
    },
    [handleCardStoryPress],
  );
  const handleNotificationStory = useMemo(() => storyPressFrom('notification'), [storyPressFrom]);
  const handleLinkedStory = useMemo(() => storyPressFrom('link'), [storyPressFrom]);
  const handleMenuStoryPress = useMemo(() => storyPressFrom('menu'), [storyPressFrom]);
  const handleCardSheetStoryPress = useMemo(() => storyPressFrom('card'), [storyPressFrom]);
  const handleOverlayDismiss = useCallback(() => {
    setActiveOverlay(null);
    runSheetHandOff();
  }, [runSheetHandOff]);
  const handleSourcesDismiss = useCallback(() => {
    setSheetSources([]);
    setSheetDivergence(null);
  }, []);
  const handleDisasterCountryPress = useCallback(
    (countryName: string) => handOffSheet(disasterSheetRef, () => openCountry(countryName)),
    [handOffSheet, openCountry],
  );
  const handleConflictCountryPress = useCallback(
    (countryName: string) => handOffSheet(conflictSheetRef, () => openCountry(countryName)),
    [handOffSheet, openCountry],
  );
  const handleChooserSelect = useCallback(
    (candidate: TapResult) =>
      handOffSheet(disambiguationSheetRef, () => {
        const slug = candidate.storySlug;
        if (!slug) return handleCountryPress(candidate);
        movedOn();
        if (storyRowsRef.current.some((row) => row.slug === slug)) focusStory(slug, { read: true });
        else toastRef.current?.show('This story is no longer available');
      }),
    [handOffSheet, handleCountryPress, focusStory, movedOn],
  );
  const handleOverlayArticlePress = useCallback(
    (slug: string, category: Category) => {
      overlaySheetRef.current?.dismiss();
      handleSelectArticle(slug, category);
    },
    [handleSelectArticle],
  );
  const handleOverlayCountryPress = useCallback(
    (countryName: string) => handOffSheet(overlaySheetRef, () => openCountry(countryName)),
    [handOffSheet, openCountry],
  );
  const handleEntityArticlePress = useCallback(
    (slug: string, category: Category) => {
      entitySheetRef.current?.dismiss();
      handleSelectArticle(slug, category);
    },
    [handleSelectArticle],
  );

  // The failure toast tries again with the same refresh, through a ref: the
  // refresh is the toast's own caller.
  const handleRefreshRef = useRef<() => Promise<void>>(async () => {});
  const showRefreshFailed = useCallback(() => {
    toastRef.current?.show(
      refreshFailedToast(offlineRef.current, generatedRef.current),
      { onPress: () => void handleRefreshRef.current(), hint: 'Checks for new stories again' },
      'top',
    );
  }, []);
  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    const startedAt = Date.now();
    // The check is one conditional request, and an unchanged build answers
    // in a blink: `checking for new stories` flashed too fast to read (the
    // user's report, 2026-09-26). It holds for a second, and the answer
    // follows it rather than landing on top of it.
    const held = () =>
      new Promise<void>((resolve) =>
        setTimeout(resolve, Math.max(0, REFRESH_MIN_MS - (Date.now() - startedAt))),
      );
    try {
      const addedArticles = await refresh();
      await held();
      if (addedArticles.length > 0) {
        const words = addedArticles.reduce(
          (sum, article) => sum + article.sentences.join(' ').split(/\s+/).length,
          0,
        );
        const mins = Math.max(1, Math.ceil(words / EDITORIAL.readingWpm));
        toastRef.current?.show(`${addedArticles.length} new · ~${mins} min read`, undefined, 'top');
      }
    } catch {
      await held();
      showRefreshFailed();
    } finally {
      setRefreshing(false);
    }
  }, [refresh, showRefreshFailed]);
  handleRefreshRef.current = handleRefresh;
  staleHandlerRef.current = showRefreshFailed;

  // Android's back puts a grown story down before it leaves the app. The map
  // is the root screen, so without this the one key a reader reaches for to
  // get back down to the globe closed zuhd instead.
  useHardwareBack({ enabled: sheetDetent === 'full', onBack: collapseSheet });

  // The starter story can paint before SQLite has restored linked stories.
  const restoring = useIsRestoring();
  const cancelBriefingTap = usePendingNotification(
    loading || restoring,
    grouped,
    handleNotificationStory,
    {
      verify: verifyNotificationFeed,
      generated,
      play: handleBriefingPush,
      unavailable: handleBriefingUnavailable,
      waiting: handleBriefingWaiting,
    },
  );
  cancelBriefingTapRef.current = cancelBriefingTap;
  const cancelPendingOpen = useCallback(() => {
    cancelBriefingTap();
    cancelArchive();
  }, [cancelBriefingTap, cancelArchive]);
  cancelPendingOpenRef.current = cancelPendingOpen;
  const playFromWidget = useEffectEvent((address: string, claim: () => boolean) => {
    const request = directBriefing(address, briefing, offline);
    if (!request || !claim()) return;
    cancelPendingOpen();
    setPlaybackRequest({ ...request, source: 'widget', serial: ++widgetSerial.current });
  });
  useEffect(() => listenForBriefing(playFromWidget), []);
  useEffect(() => {
    if (!widgetIntent) {
      consumedWidget.current = null;
      return;
    }
    if (consumedWidget.current === widgetIntent) return;
    cancelPendingOpen();
    const route = widgetRoute(widgetIntent);
    const edition = route && widgetDetail(route.date, route.revision);
    if (loading) return;
    if (route && firstLaunch && !explored) {
      setExplored(true);
      return;
    }
    consumedWidget.current = widgetIntent;
    router.setParams({ widget: undefined, widgetPreview: undefined });
    const current = currentWidgetEdition();
    const target = route
      ? widgetTap(
          edition ?? undefined,
          current,
          briefing,
          offline,
          !!edition && savedWidgetAudio(edition),
          Date.now(),
        )
      : 'open';
    if (!widgetPreview) void analytics.track(ANALYTICS_EVENTS.WIDGET_OPENED, { target });
    for (const sheet of [
      menuSheetRef,
      primerSheetRef,
      sourcesSheetRef,
      countrySheetRef,
      disasterSheetRef,
      conflictSheetRef,
      disambiguationSheetRef,
      entitySheetRef,
      overlaySheetRef,
    ])
      sheet.current?.dismiss();
    if (!route) {
      cardSheetRef.current?.dismiss();
      return;
    }
    const audio = edition?.audio;
    if (target === 'briefing' && audio) {
      cardSheetRef.current?.dismiss();
      setPlaybackRequest({
        audio,
        revision: route.revision,
        close: edition?.close,
        source: widgetPreview ? 'widget_preview' : 'widget',
        localOnly:
          widgetTap(edition ?? undefined, current, briefing, offline, false, Date.now()) !==
          'briefing',
        serial: ++widgetSerial.current,
      });
    } else {
      if (edition?.close) openCard(datedCard(edition.close));
      else cardSheetRef.current?.dismiss();
      if (!edition?.close || route.target === 'briefing')
        toastRef.current?.show(
          edition
            ? 'Audio unavailable for this edition'
            : 'This saved edition is no longer available',
          undefined,
          'top',
        );
    }
  }, [
    cancelPendingOpen,
    widgetIntent,
    widgetPreview,
    firstLaunch,
    explored,
    loading,
    briefing,
    offline,
    openCard,
  ]);
  const openLinkedStory = useCallback(
    (slug: string) => {
      cancelBriefingTap();
      handleLinkedStory(slug);
    },
    [cancelBriefingTap, handleLinkedStory],
  );
  useLinkedStory(loading || restoring, grouped, openLinkedStory);

  const storyCount = storyRows.length;
  // While the opening report is pinned, the live feed may insert a whole
  // day ahead of it. Render the same slug in that commit, before effects run.
  const openingIndex = opening ? storyRows.findIndex((row) => row.slug === starter?.slug) : -1;
  const frontIndex = openingIndex >= 0 ? openingIndex : Math.min(deckIndex, storyCount);
  // Whatever story is in front has been had, however it got there — a swipe,
  // a jump, a mark on the globe, or the deck opening on it.
  const frontSlug = storyRows[frontIndex]?.slug;
  const [detached, setDetached] = useState(false);
  useAnimatedReaction(
    () => {
      if (cameraOwner.value !== 1 || landingAt.value) return false;
      const target = destinations.value[Math.round(storyProgress.value)];
      if (!target) return false;
      const distance = arcDegrees(viewLat.value, viewLng.value, target.lat, target.lng);
      return (
        distance > globeClip.value * 0.18 ||
        Math.abs(target.framing - globeClip.value) > target.framing * 0.2
      );
    },
    (away, previous) => {
      if (away !== previous) scheduleOnRN(setDetached, away);
    },
  );
  const handleReturnToStory = useCallback(() => {
    movedOn();
    if (frontSlug && currentSlugRef.current === frontSlug) focusStory(frontSlug);
  }, [frontSlug, focusStory, movedOn]);
  const returnLocation = displayLocation(storyRows[frontIndex]?.article.location ?? null);
  const leftSlugRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    // A feed insertion remaps the held slug in the effect above. This render
    // still has the old numeric index: do not mark its replacement as landed
    // or overwrite the anchor before the remapped render arrives.
    if (frontIndex !== deckIndexRef.current) return;
    // A story read and then left stops saying `new` (`fresh-store` `spent`) —
    // on leaving, so the word never goes off the card being read. The end
    // card has no slug, and leaving for it counts.
    const left = leftSlugRef.current;
    leftSlugRef.current = frontSlug;
    if (left && left !== frontSlug && getReadSlugs().has(left)) spendNew(left);
    if (!frontSlug) return;
    markLanded(frontSlug);
    // The anchor a feed arrival keeps the reader on. Only a swipe or a focus
    // set it, so until the first swipe it was null, and an arrival swapped the
    // story at index 0 in place — the card changed under the reader and the
    // globe snapped to the new story's place with no flight.
    currentSlugRef.current = frontSlug;
    launchFrontSlugRef.current ??= frontSlug;
  }, [frontSlug, frontIndex]);

  // Where a return lands the reader (`lib/resume-landing.ts`). Called inside
  // the arrival's flush, so what is set here renders with the stories:
  // staying needs nothing (the slug anchor above holds the story), a toast
  // appears with them, and the front is the deck's index 0 in that same
  // commit, with the camera held where the reader left it — then flown there
  // once the new front exists (`frontFlightRef`). Decided by an effect a
  // commit later, the old story sat under the new day's times for a second,
  // then the card jumped, then the globe followed.
  const showNewToast = useCallback(
    (added: number) => {
      toastRef.current?.show(
        `${added} new · View`,
        {
          hint: 'Goes to the first new story',
          onPress: () => {
            const rows = storyRowsRef.current;
            const readSlugs = getReadSlugs();
            const fresh = rows.map((row) => row.fresh);
            const read = rows.map((row) => readSlugs.has(row.slug));
            let { first } = unreadNewBehind(fresh, read, deckIndexRef.current);
            // All of them ahead of the reader: the first one there instead.
            if (first < 0) first = rows.findIndex((row, i) => row.fresh && !read[i]);
            if (first >= 0) goToStory(first);
          },
        },
        'top',
      );
    },
    [goToStory],
  );
  const handleReturn = useCallback(
    (ret: AppReturn) => {
      const added = ret.added.length;
      if (ret.coldStart && starter) return;
      const landing = resumeLanding({
        explicitStory: explicitStoryRef.current,
        awayMs: ret.awayMs,
        coldStart: ret.coldStart,
        added,
        readerMoved: currentSlugRef.current !== launchFrontSlugRef.current,
      });
      if (landing === 'toast') showNewToast(added);
      if (landing !== 'front') return;
      if (sheetDetentRef.current === 'full') {
        returnCollapseRef.current = true;
        collapseSheet();
      }
      if (deckIndexRef.current === 0 && added === 0) return;
      // Held first, so the deck's jump cannot drag the camera across the
      // stories between; no slug, so the anchor keeps index 0.
      holdCamera();
      deckIndexRef.current = 0;
      currentSlugRef.current = null;
      dropRelease();
      storyProgress.value = 0;
      storyCommitted.value = 0;
      setDeckIndex(0);
      frontFlightRef.current = true;
    },
    [collapseSheet, dropRelease, holdCamera, showNewToast, storyCommitted, storyProgress, starter],
  );
  useEffect(() => {
    returnHandlerRef.current = handleReturn;
  }, [handleReturn]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `deckIndex` too — a long return that brought nothing re-measures the river but might not change it
  useEffect(() => {
    if (!frontFlightRef.current) return;
    frontFlightRef.current = false;
    const front = storyRows[0];
    if (front) focusStory(front.slug);
  }, [storyRows, deckIndex, focusStory]);
  const storyFresh = useMemo(() => storyRows.map((row) => row.fresh), [storyRows]);
  // Read, and the `‹ n new` pill it decides, live in `StoryDock`: it
  // subscribes to the read store itself, so a story turning read does not
  // re-render this screen.
  const storySlugs = useMemo(() => storyRows.map((row) => row.slug), [storyRows]);
  const storyOpen = sheetDetent === 'full';
  // The gauges an open story is tied to: a screen reader hears it on the bar.
  const openArticle = storyOpen ? storyRows[frontIndex]?.article : undefined;
  const linkedGauges = useMemo(
    () => linkedGaugeIds(stripSlots, openArticle),
    [stripSlots, openArticle],
  );
  // Read at rest as well as open: the resting card is the title and the
  // hook, and most of the day is read that way. Only a platform sheet over
  // the map hides the card.
  restartDwellRef.current = useReadTracking(storyRows[frontIndex]?.slug ?? null, !sheetOpen);

  const keyOfDeck = useCallback(
    (index: number) => storyRows[index]?.slug ?? 'end-of-river',
    [storyRows],
  );
  const storyTimeAt = useCallback((index: number) => {
    const row = storyRowsRef.current[index];
    return row ? formatTimeAgo(articleTime(row.article)) : '';
  }, []);
  const storyCategoryAt = useCallback(
    (index: number) => storyRowsRef.current[index]?.article.category ?? '',
    [],
  );
  const storyTitleAt = useCallback(
    (index: number) => storyRowsRef.current[index]?.article.title ?? '',
    [],
  );
  const storyHues = useMemo(
    () => storyRows.map((row) => categoryMarkColor(row.article.category, colors)),
    [storyRows, colors],
  );
  // Where each story sits on the dock's day: how long before the river's day
  // ends it ran. Measured when the river is, so it moves with `tick`.
  const storyAges = useMemo(() => {
    const end = riverAnchor(river, Date.now());
    return storyRows.map((row) => end - articleTime(row.article));
  }, [storyRows, river]);
  const storyMostCovered = useMemo(() => storyRows.map((row) => row.mostCovered), [storyRows]);

  const renderStory = useCallback(
    (index: number) => {
      const row = storyRows[index];
      if (!row) return null;
      return (
        <StoryCard
          row={row}
          starter={starter?.slug === row.slug}
          archiveEdition={
            starter?.slug === row.slug &&
            (!generated ||
              offline ||
              new Date(articleTime(row.article)).toISOString().slice(0, 10) <
                generated.slice(0, 10))
          }
          archiveReady={!!generated || offline || !!error || heatmapReady}
          odds={odds.get(row.slug) ?? null}
          chart={charts.get(row.slug) ?? null}
          resolvableEntityIds={resolvableEntityIds}
          // Only the card in front is ever open. Handed to all three mounted
          // cards, every open and close re-rendered the two off-screen
          // neighbours with it (profiled 2026-09-24); a neighbour swiped in
          // while reading takes it on landing, which re-renders it anyway.
          open={storyOpen && index === frontIndex}
          progress={sheetProgress}
          onOpen={expandSheet}
          onNext={handleNextStory}
          onPrevious={index > 0 ? handlePreviousStory : undefined}
          onCountryPress={handleCountryPress}
          onEntityPress={handleEntityPress}
          onOddsPress={handleOddsPress}
          onChartPress={openCard}
        />
      );
    },
    [
      expandSheet,
      error,
      heatmapReady,
      generated,
      offline,
      starter,
      handleCountryPress,
      handleEntityPress,
      handleNextStory,
      handleOddsPress,
      handlePreviousStory,
      odds,
      charts,
      openCard,
      resolvableEntityIds,
      sheetProgress,
      storyOpen,
      frontIndex,
      storyRows,
    ],
  );

  // `sources · save · share`, under each card's scroll area (`DeckSlot`).
  const renderStoryFooter = useCallback(
    (index: number) => {
      const row = storyRows[index];
      if (!row) return null;
      return (
        <StoryFooter
          article={row.article}
          open={storyOpen && index === frontIndex}
          onSources={handleSourcesPress}
          onBookmark={handleArticleBookmark}
          onShare={handleShare}
        />
      );
    },
    [frontIndex, handleArticleBookmark, handleShare, handleSourcesPress, storyOpen, storyRows],
  );

  // Only when the measurement could change the open height at all
  // (`openHeightNeedsMeasuring`): on a shorter phone the cap decides it.
  const measureNeeded = useMemo(
    () =>
      openHeightNeedsMeasuring(
        deckInput,
        storyRows.map((row) => row.article.sentences),
      ),
    [deckInput, storyRows],
  );
  // Each card's measured height, by everything that can change it: its text
  // and what hangs off it, and the reader's type and width — never its time
  // or colours, so minute ticks and recolouring measure nothing. It measured
  // the whole river whenever any of it changed, ~44 cards laid out off screen
  // — 742ms of a 1,365ms arrival commit in a dev build (2026-09-23) — for an
  // arrival that brought three. Now only the cards it has no height for.
  const cardHeightsRef = useRef(new Map<string, number>());
  const [cardHeightsVersion, setCardHeightsVersion] = useState(0);
  const cardKeys = useMemo(
    () =>
      !measureNeeded
        ? []
        : storyRows.map((r) =>
            JSON.stringify([
              readingColumn,
              fontScale,
              font,
              typography,
              r.slug,
              r.title,
              r.article.sentences,
              r.article.location,
              r.article.entities,
              r.article.threadArticleCount,
              r.article.threadArc,
              r.article.threadDay,
              odds.has(r.slug),
              // A contract's chart carries two caption lines a reading's
              // does not, so the kind is part of the height.
              charts.get(r.slug)?.kind ?? null,
            ]),
          ),
    [measureNeeded, readingColumn, fontScale, font, typography, storyRows, odds, charts],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: `cardHeightsVersion` is when the ref's map gained heights
  const unmeasured = useMemo(
    () => cardKeys.flatMap((key, i) => (cardHeightsRef.current.has(key) ? [] : [i])),
    [cardKeys, cardHeightsVersion],
  );
  // Every card measured: the open height from them. A card still unmeasured
  // keeps the last height rather than dropping to the estimate and back.
  useEffect(() => {
    if (!measureNeeded) {
      setMeasuredStory(null);
      return;
    }
    if (unmeasured.length > 0 || cardKeys.length === 0) return;
    const heights = cardKeys.map((key) => cardHeightsRef.current.get(key) ?? 0);
    const height = openStoryHeight(heights);
    if (height !== undefined) {
      setMeasuredStory((prev) => (prev?.height === height ? prev : { height }));
    }
  }, [measureNeeded, unmeasured, cardKeys]);
  const renderMeasureCard = useCallback(
    (index: number) => {
      const row = storyRows[index];
      if (!row) return null;
      return (
        <StoryCard
          row={row}
          odds={odds.get(row.slug) ?? null}
          chart={charts.get(row.slug) ?? null}
          resolvableEntityIds={resolvableEntityIds}
          open={false}
          progress={sheetProgress}
          veil={false}
          onOpen={noop}
          onCountryPress={noop}
          onEntityPress={noop}
          onOddsPress={noop}
        />
      );
    },
    [odds, charts, resolvableEntityIds, sheetProgress, storyRows],
  );
  const unmeasuredRef = useRef(unmeasured);
  unmeasuredRef.current = unmeasured;
  const cardKeysRef = useRef(cardKeys);
  cardKeysRef.current = cardKeys;
  const renderUnmeasuredCard = useCallback(
    (j: number) => renderMeasureCard(unmeasuredRef.current[j] ?? -1),
    [renderMeasureCard],
  );
  const handleStoryMeasured = useCallback((heights: number[]) => {
    const cache = cardHeightsRef.current;
    heights.forEach((height, j) => {
      const key = cardKeysRef.current[unmeasuredRef.current[j] ?? -1];
      if (key) cache.set(key, height);
    });
    // Only today's cards: a story that left the river is not coming back
    // with the same width and type.
    const live = new Set(cardKeysRef.current);
    for (const key of cache.keys()) if (!live.has(key)) cache.delete(key);
    setCardHeightsVersion((v) => v + 1);
  }, []);

  const renderEnd = useCallback(
    () =>
      storyCount === 0 ? (
        <EmptyState message="no stories" />
      ) : (
        <EndCard fresh={storyFresh} slugs={storySlugs} />
      ),
    [storyCount, storyFresh, storySlugs],
  );

  const renderList = useCallback(
    ({
      scrollEnabled,
      onScrollOffset,
      sheetGesture,
    }: {
      scrollEnabled: boolean;
      onScrollOffset: SharedValue<number>;
      sheetGesture: Parameters<typeof StoryDeck>[0]['sheetGesture'];
    }) => (
      <StoryDeck
        ref={deckRef}
        count={storyCount}
        peekFade={sheetProgress}
        index={frontIndex}
        progress={storyProgress}
        committedPosition={storyCommitted}
        width={screenWidth}
        sheetGesture={sheetGesture}
        scrollEnabled={scrollEnabled}
        onScrollOffset={onScrollOffset}
        bottomInset={layout.dock}
        keyOf={keyOfDeck}
        renderStory={renderStory}
        renderFooter={!storyOpen && starter?.slug === frontSlug ? undefined : renderStoryFooter}
        renderEnd={renderEnd}
        onDragStart={handleDeckDragStart}
        onClaim={claimForDeck}
        onCommit={commitForDeck}
        onRollback={releaseForDeck}
        onRelease={handleDeckRelease}
        onSettle={handleDeckLanded}
      />
    ),
    [
      claimForDeck,
      commitForDeck,
      releaseForDeck,
      layout.dock,
      frontIndex,
      handleDeckDragStart,
      handleDeckLanded,
      handleDeckRelease,
      keyOfDeck,
      renderEnd,
      renderStory,
      renderStoryFooter,
      storyOpen,
      starter,
      frontSlug,
      sheetProgress,
      screenWidth,
      storyCount,
      storyProgress,
      storyCommitted,
    ],
  );

  const dock = useMemo(
    () => (
      <StoryDock
        onClaim={cancelFlight}
        requestEpoch={requestEpoch}
        refreshing={refreshing}
        index={frontIndex}
        count={storyCount}
        position={storyProgress}
        committedPosition={storyCommitted}
        onScrubSeek={goToScrubbedStory}
        onSeek={goToStory}
        timeAt={storyTimeAt}
        categoryAt={storyCategoryAt}
        titleAt={storyTitleAt}
        ages={storyAges}
        mostCovered={storyMostCovered}
        hues={storyHues}
        fresh={storyFresh}
        slugs={storySlugs}
        anchorSlug={currentSlugRef.current ?? undefined}
        open={storyOpen}
      />
    ),
    [
      cancelFlight,
      requestEpoch,
      goToStory,
      goToScrubbedStory,
      storyCommitted,
      storyTimeAt,
      storyCategoryAt,
      storyTitleAt,
      storyAges,
      storyMostCovered,
      storyHues,
      storyFresh,
      storySlugs,
      storyOpen,
      refreshing,
      frontIndex,
      storyCount,
      storyProgress,
    ],
  );

  if (loading)
    return (
      <Screen edges={['left', 'right']}>
        <EmptyState message="loading" />
      </Screen>
    );

  if (
    error &&
    !widgetIntent &&
    !widgetPlayback &&
    !activeCard &&
    Object.values(grouped).every((a) => a.length === 0)
  ) {
    return <ErrorState offline={offline} onRetry={retry} />;
  }

  if (firstLaunch && !starter && !explored && !briefingVisible) {
    return (
      <Screen>
        <Stack fill align="center" justify="center" gap="row">
          <Text variant="body">No opening report</Text>
          <Pressable accessibilityRole="button" onPress={handleExplore}>
            <Text variant="bodyEmphasis">Explore the globe</Text>
          </Pressable>
        </Stack>
      </Screen>
    );
  }

  return (
    <OfferContext value={offerContext}>
      <View style={[styles.screen, { backgroundColor: colors.bg }]}>
        {/* The one earth. Everything below is a layer over it — the open story
          too: the sheet rises over the globe, which slides up with it
          (`globeLiftStyle`) and is never redrawn for it. It used to
          step back as the sheet rose, scaled into the band above it by a
          transform inside the canvas, and that replayed every picture on the
          globe on the UI thread for each frame the sheet moved, with the
          projection carried past the screen for the ground the shrink
          uncovered. Opening a story was slow (2026-09-21); the sheet is
          opaque, so now the globe draws nothing while it moves. */}
        <GlobeLayer style={[styles.globeLayer, globeLiftStyle]}>
          <MiniGlobe
            obscured={sheetOpen}
            ref={globeRef}
            tapFrame={globeTapFrame}
            requestEpoch={requestEpoch}
            articles={openingArticles}
            heatmapPoints={opening ? undefined : heatmapPoints}
            chokepoints={opening ? undefined : chokepoints}
            straitMoves={straitMoves}
            landingAt={landingAt}
            selectedAt={selectedGauge?.coords ?? null}
            gdacsAlerts={opening ? undefined : globeAlerts}
            conflictEvents={opening ? undefined : conflictEvents}
            marketMarks={opening ? undefined : marketMarks}
            marketViewport={marketViewport}
            places={openingPlaces}
            famineAreas={opening ? undefined : famineAreas}
            thermalEvents={opening ? undefined : thermalEvents}
            genocideSituations={opening ? undefined : genocideSituations}
            storyProgress={storyProgress}
            cameraTrack={opening ? undefined : cameraTrack}
            cameraOwner={cameraOwner}
            cameraLat={cameraLat}
            cameraLng={cameraLng}
            width={screenWidth}
            height={screenHeight}
            canvasHeight={globeCanvasHeight(screenHeight, canvasPeek)}
            radius={layout.radius}
            centerY={layout.centerY}
            zoomActive={zoomActive}
            zoomAngle={zoomAngle}
            clipOut={globeClip}
            storyClipOut={storyClip}
            viewLat={viewLat}
            viewLng={viewLng}
            tick={tick}
          />
        </GlobeLayer>

        <GlobeGestureLayer
          globeRef={globeRef}
          tapFrame={globeTapFrame}
          canvasTop={0}
          topChromeHeight={topChromeHeight}
          sheetPeekHeight={layout.peek}
          sheetFullHeight={layout.full}
          sheetProgress={sheetProgress}
          cameraOwner={cameraOwner}
          cameraLat={cameraLat}
          cameraLng={cameraLng}
          viewLat={viewLat}
          viewLng={viewLng}
          zoomActive={zoomActive}
          zoomAngle={zoomAngle}
          cancelFlight={cancelFlight}
          requestEpoch={requestEpoch}
          clip={globeClip}
          storyClip={storyClip}
          radius={layout.radius}
          centerX={screenWidth / 2}
          centerY={layout.centerY}
          reduceMotion={reduceMotion}
          onExplore={opening ? handleExplore : undefined}
          onTap={handleCountryPress}
          onZoomSettle={handleZoomSettle}
          onImpact={hapticImpact}
          enabled={sheetDetent === 'peek'}
          collapseMode={sheetDetent === 'full'}
          onCollapse={collapseSheet}
        />

        {detached &&
        frontSlug &&
        !opening &&
        !sheetOpen &&
        !storyOpen &&
        !briefingVisible &&
        !activeHint ? (
          <Pressable
            accessibilityRole="button"
            onPress={handleReturnToStory}
            style={{
              position: 'absolute',
              alignSelf: 'center',
              bottom: layout.peek + 12,
              maxWidth: '80%',
              minHeight: 44,
              justifyContent: 'center',
              paddingHorizontal: 18,
              backgroundColor: colors.sheetBg,
              borderRadius: 24,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: colors.rule,
            }}
          >
            <Text variant="captionEmphasis" tone="emphasis" numberOfLines={1}>
              Back to {returnLocation || 'story'}
            </Text>
          </Pressable>
        ) : null}
        <View style={styles.topChrome} onLayout={onTopChromeLayout} pointerEvents="box-none">
          <MapHeader
            onMenuPress={handleMenuPress}
            items={stripSlots}
            onSelect={handleStripPress}
            selectedId={selectedGauge?.id ?? null}
            linkedIds={linkedGauges}
            // While the player bar is up it is the control. A second play button
            // over audio that was already playing said the opposite of what was
            // happening; it returns when the bar hides.
            offlineOpening={opening && offline}
            showBriefingLabel={firstLaunch}
            listenAvailable={briefingStatus.available && !briefingVisible}
            listenResumable={briefingStatus.resumable}
            listenDuration={briefingStatus.duration}
            listenHeard={briefingStatus.heard}
            onListenPress={handleBriefingPress}
          />
        </View>

        {alertTitle && !opening ? (
          <AlertPill title={alertTitle} top={alertTop} onPress={handleMastheadAlertPress} />
        ) : null}

        <MapSheet
          ref={mapSheetRef}
          scrollablePeek={!!starter && frontSlug === starter.slug && fontScale > 1.5}
          peek={layout.peek}
          full={layout.full}
          progress={sheetProgress}
          renderList={renderList}
          onDetentChange={handleDetentChange}
          onPullDown={handleRefresh}
        />

        {/* Pinned to the screen, not the sheet: the same place at rest and open. */}
        {firstLaunch && !generated && storyCount === 1 ? null : dock}

        {unmeasured.length > 0 ? (
          <StoryMeasure
            key={unmeasured.map((i) => cardKeys[i]).join('\n')}
            count={unmeasured.length}
            width={readingColumn}
            renderCard={renderUnmeasuredCard}
            onMeasured={handleStoryMeasured}
          />
        ) : null}

        {/* A top toast starts under the gauges, and under the player when it is
          up; "12 new · ~9 min read" landed on the strip's readings. A bottom
          one ends above the dock. */}
        <Toast ref={toastRef} topOffset={topToastOffset} bottomOffset={layout.dock} />

        <HintOverlay
          hint={activeHint}
          onDismiss={handleHintTap}
          bottomInset={insets.bottom}
          // Above whatever height the sheet has settled at, so the pill never
          // sits on the words it is pointing at.
          bottomOffset={sheetDetent === 'full' ? layout.full : layout.peek}
        />

        <BriefingChrome
          ref={briefingChromeRef}
          {...playerSelection}
          onWidgetDismiss={handleWidgetDismiss}
          onUnavailable={handleBriefingUnavailable}
          onPlaybackError={handleBriefingPlaybackError}
          onVisibilityChange={setBriefingVisible}
          onStatusChange={setBriefingStatus}
          topOffset={topChromeHeight}
          onHeightChange={setPlayerHeight}
        />

        <MenuSheet
          sheetRef={menuSheetRef}
          bottomInset={insets.bottom}
          onDismiss={handleMenuDismiss}
          grouped={grouped}
          onSelectArticle={handleMenuSelectArticle}
          catalog={catalog}
          hazards={menuHazards}
          gdacsDetails={gdacsDetails}
          articles={river}
          onSelectRow={handleMenuRowSelect}
          onStoryPress={handleMenuStoryPress}
          rootKey={menuRootKey}
          toastRef={menuToastRef}
        />

        <CardSheet
          sheetRef={cardSheetRef}
          bottomInset={insets.bottom}
          card={activeCard}
          peekHeight={layout.peek}
          onDismiss={handleCardDismiss}
          onStoryPress={handleCardSheetStoryPress}
        />

        <CountrySheet
          sheetRef={countrySheetRef}
          country={countrySheet}
          activeAlerts={countryAlerts}
          onAlertPress={handleCountryAlertPress}
          hazards={countryHazards}
          facts={countryFactRows}
          bottomInset={insets.bottom}
          onDismiss={handleCountryDismiss}
        />

        <DisasterSheet
          sheetRef={disasterSheetRef}
          alert={activeAlert}
          details={gdacsDetails}
          bottomInset={insets.bottom}
          onDismiss={handleDisasterDismiss}
          onCountryPress={handleDisasterCountryPress}
        />

        <ConflictSheet
          sheetRef={conflictSheetRef}
          event={activeConflict}
          bottomInset={insets.bottom}
          onDismiss={handleConflictDismiss}
          onCountryPress={handleConflictCountryPress}
        />

        <OverlaySheet
          sheetRef={overlaySheetRef}
          overlay={activeOverlay}
          articles={river}
          bottomInset={insets.bottom}
          onDismiss={handleOverlayDismiss}
          onArticlePress={handleOverlayArticlePress}
          onCountryPress={handleOverlayCountryPress}
        />

        <DisambiguationSheet
          sheetRef={disambiguationSheetRef}
          candidates={chooserCandidates}
          storyRows={storyRows}
          currentSlug={frontSlug}
          chokepoints={chokepoints}
          straitMoves={straitMoves}
          alerts={gdacsAlerts}
          conflictEvents={conflictEvents}
          instruments={rankedInstruments}
          famineAreas={famineAreas}
          thermalEvents={thermalEvents}
          genocideSituations={genocideSituations}
          bottomInset={insets.bottom}
          onDismiss={handleChooserDismiss}
          onSelect={handleChooserSelect}
        />

        <EntitySheet
          sheetRef={entitySheetRef}
          entity={activeEntity}
          indicator={activeIndicator}
          articles={river}
          bottomInset={insets.bottom}
          onDismiss={handleEntityDismiss}
          onArticlePress={handleEntityArticlePress}
        />

        <SourcesSheet
          sheetRef={sourcesSheetRef}
          sources={sheetSources}
          divergence={sheetDivergence}
          bottomInset={insets.bottom}
          onDismiss={handleSourcesDismiss}
        />

        <NotificationPrimerSheet
          sheetRef={primerSheetRef}
          bottomInset={insets.bottom}
          onDismiss={handlePrimerDismiss}
          onContinue={enableFromPrimer}
        />
      </View>
    </OfferContext>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  globeLayer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  topChrome: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10 },
});
