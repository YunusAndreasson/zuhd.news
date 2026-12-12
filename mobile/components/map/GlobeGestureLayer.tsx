import { memo, useCallback, useEffect, useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  GestureDetector,
  type PanGestureConfig,
  type PinchGestureConfig,
  type TapGestureConfig,
  useCompetingGestures,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  type SharedValue,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { ANIMATION, EASING, WHITE } from '../../constants/theme';
import {
  anchorZoom,
  dragDelta,
  flingVelocity,
  glideAxis,
  glideEase,
  longitudeGlide,
  MAX_LAT,
  pinchClip,
  pinchHandsBack,
  projScaleFor,
  takeCamera,
} from '../../lib/globe-camera';
import type { GlobeTapFrame } from '../../lib/globe-display';
import type { TapResult } from '../../lib/tap-result';
import type { MiniGlobeRef } from '../globe/MiniGlobe';

/**
 * The earth, as something you can touch.
 *
 * The globe canvas is `pointerEvents="none"` — it always has been — and a
 * sibling view collects the touches and asks the renderer what is under them.
 *
 * ## It moves the way the web's map moves
 *
 * The website's globe felt more natural than this one for three reasons, none
 * of them the renderer: the ground drifted out from under the finger, a released
 * drag stopped dead, and a pinch jumped between three zoom levels. MapLibre does
 * none of that, so neither does this:
 *
 * - **The ground stays under the finger.** A pan and a pinch both anchor
 *   the touched point. Outside the globe a pan turns it at centre speed.
 * - **A release glides.** An elapsed-time curve starts at the release velocity,
 *   capped at 1400 pt/s. A touch stops it. Reduce Motion drops the
 *   glide: it is momentum the reader did not ask for, where the drag itself is
 *   direct manipulation and is not gated.
 * - **A pinch zooms continuously, about the fingers.** It writes the clip
 *   override `MiniGlobe` already reads, and turns the camera so the ground under
 *   the fingers stays there (`anchorZoom`), which also makes a two-finger drag
 *   turn the earth. A pinch holds where it is left — out to the whole planet
 *   too — and only one that ends back near the story's own framing hands zoom
 *   back to it (`pinchHandsBack`).
 *
 * All three feed the same reprojection pipeline the deck does, under the same
 * throttle and latest-only backpressure — see `MiniGlobe`.
 *
 * ## Where a gesture picks the camera up
 *
 * `cameraLat` / `cameraLng` only mean something while a target owns the camera.
 * While the deck owns it they keep whatever the last flight left, so a gesture
 * that took the camera from them snapped the earth back to a story the reader
 * had already swiped past. A gesture starts from `viewLat` / `viewLng` instead:
 * where the globe last drew the camera, whoever was moving it.
 *
 * Latitude is clamped short of the poles: an orthographic projection at ±90°
 * has no defined "up", and the graticule tears.
 */

/** The sheet's rise, as a share of its travel, below which it counts as at
 *  rest and the gesture surface reaches down to peek. */
const SHEET_AT_REST = 0.01;

interface GlobeGestureLayerProps {
  globeRef: React.RefObject<MiniGlobeRef | null>;
  /** Distance from the top of the window to the top of the globe canvas. */
  canvasTop: number;
  /** The gesture surface starts below the header and ends at the sheet's
   *  stop: peek at rest, the open sheet's top once it has left rest. */
  topChromeHeight: number;
  sheetPeekHeight: number;
  sheetFullHeight: number;
  sheetProgress: SharedValue<number>;
  cameraOwner: SharedValue<number>;
  cameraLat: SharedValue<number>;
  cameraLng: SharedValue<number>;
  /** Where the globe last drew the camera, whoever owned it. */
  viewLat: SharedValue<number>;
  viewLng: SharedValue<number>;
  /** `MiniGlobe`'s zoom override: 0 follows the story, 1 holds `zoomAngle`. */
  zoomActive: SharedValue<number>;
  zoomAngle: SharedValue<number>;
  /** Stop a flight *and* let go of the zoom it was holding
   *  (`useCameraFlight.cancelFlight`). A finger — one or two — stops a
   *  flight through this, never by stopping its tween alone. */
  cancelFlight: () => void;
  requestEpoch: SharedValue<number>;
  stripExploring?: SharedValue<boolean>;
  tapFrame: SharedValue<GlobeTapFrame>;
  /** The clip in effect at the live camera, in degrees. */
  clip: SharedValue<number>;
  /** The clip the story in front would take on its own. */
  storyClip: SharedValue<number>;
  /** The globe disc, in canvas points. */
  radius: number;
  centerX: number;
  centerY: number;
  reduceMotion: boolean;
  onTap: (result: TapResult, epoch?: number) => void;
  /** A pinch has ended; redraw at full detail once `delayMs` has passed. */
  onZoomSettle: (delayMs: number, epoch: number) => void;
  onExplore?: () => void;
  onImpact: () => void;
  enabled?: boolean;
  /**
   * A story is open over the globe, and what shows of the earth is the strip
   * above it — on most phones the story's own place is under the sheet. Nothing
   * is hit-tested and nothing rotates, so the reader never turns the earth out
   * from under the story they are reading: a tap anywhere on it puts the story
   * back down.
   */
  collapseMode?: boolean;
  onCollapse?: () => void;
}

export const GlobeGestureLayer = memo(function GlobeGestureLayer({
  globeRef,
  canvasTop,
  topChromeHeight,
  sheetPeekHeight,
  sheetFullHeight,
  sheetProgress,
  cameraOwner,
  cameraLat,
  cameraLng,
  viewLat,
  viewLng,
  zoomActive,
  zoomAngle,
  cancelFlight,
  requestEpoch,
  tapFrame,
  stripExploring,
  clip,
  storyClip,
  radius,
  centerX,
  centerY,
  reduceMotion,
  onTap,
  onZoomSettle,
  onImpact,
  onExplore,
  enabled = true,
  collapseMode = false,
  onCollapse,
}: GlobeGestureLayerProps) {
  const turnable = enabled && !collapseMode;
  // **Open and closed reach the gestures as shared values, not config**
  // (2026-09-24, profiled). Every open and close of the story changes
  // `enabled`/`collapseMode`, and a config that changes identity is pushed to
  // the native side whole — three of them, one per gesture:
  // `setGestureHandlerConfig` was 23 ms of an open's commit on the emulator.
  // RNGH 3 takes `enabled` as a `SharedValue` and updates it on the UI thread
  // with no push; the tap reads collapse mode from a ref, on JS, where it runs.
  const turnableSV = useSharedValue(turnable);
  // The parent commits the detent only after landing. During the rise the
  // canvas is already translated, so the exposed band means collapse then
  // too; it must not accept a second finger's map drag in that interval.
  const restingTurnable = useDerivedValue(
    () => turnableSV.value && sheetProgress.value <= SHEET_AT_REST,
  );
  const tapEnabledSV = useSharedValue(enabled || collapseMode);
  const collapseRef = useRef(collapseMode);
  useEffect(() => {
    turnableSV.value = turnable;
    tapEnabledSV.value = enabled || collapseMode;
    collapseRef.current = collapseMode;
  }, [turnable, enabled, collapseMode, turnableSV, tapEnabledSV]);
  // Header buttons and the story have their own gesture owners. Restrict the
  // native hit surface itself so their touches never reach the globe's pan,
  // pinch or tap recognizers (including the pan's flight-cancelling onBegin).
  //
  // **The bottom edge jumps between the two stops; it does not ride the
  // sheet** (2026-10-03). `bottom` is a layout prop, and following the sheet
  // it re-ran layout on every frame of every story opening and closing — the
  // pattern Reanimated's performance guide warns against, on the frames the
  // iPhone already found hardest. Nothing needs the edge in between: a finger
  // moving the sheet is on the sheet, and while it springs the globe between
  // the open sheet's top and the sheet's is untouchable for half a second.
  // Reanimated updates the view only when the edge changes, so twice a trip.
  const boundsStyle = useAnimatedStyle(() => ({
    top: topChromeHeight,
    bottom: sheetProgress.value > SHEET_AT_REST ? sheetFullHeight : sheetPeekHeight,
  }));

  const handleTap = useCallback(
    (x: number, y: number, epoch: number, frame: GlobeTapFrame, sheetRaised: boolean) => {
      if (epoch !== requestEpoch.value) return;
      if (sheetRaised || collapseRef.current) {
        onCollapse?.();
        return;
      }
      // Tap coordinates are window-relative, independent of which native
      // view RNGH attaches to through its display:contents detector.
      const localY = y - canvasTop;
      const result = globeRef.current?.hitTest(x, localY, frame);
      // Nothing under the finger: no pulse. The ring is a confirmation that
      // something was hit, and drawing it over empty ocean would claim there
      // had been.
      if (!result) return;
      // A story is opened, not selected: its own hue bursts where the mark
      // was, in place of the neutral selection ring every other mark gets.
      if (result.storySlug) globeRef.current?.collect(x, localY, result.storyColor ?? WHITE);
      else globeRef.current?.showPulse(x, localY);
      onImpact();
      onTap(result, epoch);
    },
    [canvasTop, globeRef, onCollapse, onImpact, onTap, requestEpoch],
  );

  // Each config is its builder's return type rather than the `useMemo`'s
  // type argument: only the first checks an object literal for keys it does
  // not know, so a v2 callback name (`onEnd`, `onStart`, `onChange`) beside
  // valid ones fails the typecheck instead of compiling and never firing. The
  // events are typed by it too.
  // A short two-finger contact may end before either navigation
  // recognizer activates. It must not select a country on lift.
  const multiTouch = useSharedValue(false);
  // All three recognizers share the detector's coordinate space. Record
  // its offset on the first touch, before a pan cancels the tap. Requesting
  // raw touches on the simultaneous pinch would keep the native pointer
  // stream alive for the entire drag, even with just one finger down.
  const touchOffsetX = useSharedValue(0);
  const touchOffsetY = useSharedValue(0);
  const tapConfig = useMemo(
    (): TapGestureConfig => ({
      enabled: tapEnabledSV,
      maxDistance: 10,
      onTouchesDown: ({ allTouches }) => {
        'worklet';
        multiTouch.value = allTouches.length > 1;
        const touch = allTouches[0];
        if (!touch) return;
        touchOffsetX.value = touch.absoluteX - touch.x;
        touchOffsetY.value = touch.absoluteY - touch.y;
      },
      onDeactivate: ({ absoluteX, absoluteY, canceled }) => {
        'worklet';
        if (canceled || multiTouch.value) return;
        scheduleOnRN(
          handleTap,
          absoluteX,
          absoluteY,
          requestEpoch.value,
          tapFrame.value,
          sheetProgress.value > SHEET_AT_REST,
        );
      },
    }),
    [
      tapEnabledSV,
      handleTap,
      requestEpoch,
      tapFrame,
      sheetProgress,
      multiTouch,
      touchOffsetX,
      touchOffsetY,
    ],
  );

  // Native pan velocity can include the pinch or the change of pointer.
  // Require a fresh drag before admitting momentum from the remaining finger.
  const panThreshold = 6;
  const resumedDistance = useSharedValue(panThreshold);
  const panConfig = useMemo(
    (): PanGestureConfig => ({
      enabled: restingTurnable,
      // Enough travel that a slightly imprecise tap is still a tap.
      minDistance: panThreshold,
      onBegin: () => {
        'worklet';
        resumedDistance.value = panThreshold;
        // A finger on the earth stops a glide or a flight, as it does on the
        // web. Stopping the flight's tween is not enough on its own: the zoom
        // override is the flight's, and a touch at the top of a long crossing
        // left the globe stranded at the height the curve had risen to until
        // the next pinch or settle. `cancelFlight` eases it back down.
        cancelFlight();
        cancelAnimation(cameraLat);
        cancelAnimation(cameraLng);
      },
      onActivate: () => {
        'worklet';
        if (stripExploring) stripExploring.value = true;
        takeCamera(cameraOwner, cameraLat, cameraLng, viewLat, viewLng);
      },
      onUpdate: ({ changeX, changeY, absoluteX, absoluteY, numberOfPointers }) => {
        'worklet';
        if (numberOfPointers > 1) {
          resumedDistance.value = -1;
          return;
        }
        if (numberOfPointers === 0) return;
        const distance = resumedDistance.value;
        if (distance < 0) {
          // The first single-pointer delta can still include two-finger
          // travel. Rebase here, then follow this finger normally.
          resumedDistance.value = 0;
          return;
        }
        if (distance < panThreshold) {
          resumedDistance.value = distance + Math.hypot(changeX, changeY);
        }
        const lat = cameraLat.value;
        const lng = cameraLng.value;
        const scale = projScaleFor(clip.value, radius);
        const y = absoluteY - canvasTop;
        const held = anchorZoom(
          absoluteX - changeX,
          y - changeY,
          absoluteX,
          y,
          lng,
          lat,
          scale,
          scale,
          centerX,
          centerY,
        );
        // A gesture may start outside the disc or cross its edge.
        let nextLng: number;
        if (held) {
          nextLng = held.lng;
          cameraLat.value = held.lat;
        } else {
          const d = dragDelta(changeX, changeY, clip.value, radius, lat);
          nextLng = lng + d.dLng;
          cameraLat.value = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat + d.dLat));
        }
        cameraLng.value = nextLng > 180 ? nextLng - 360 : nextLng < -180 ? nextLng + 360 : nextLng;
      },
      onDeactivate: ({ velocityX, velocityY, absoluteX, absoluteY, canceled }) => {
        'worklet';
        if (canceled || reduceMotion || resumedDistance.value < panThreshold) return;
        const v = flingVelocity(
          velocityX,
          velocityY,
          clip.value,
          radius,
          cameraLat.value,
          absoluteX - centerX,
          absoluteY - canvasTop - centerY,
        );
        if (v.vLng === 0 && v.vLat === 0) return;
        const x = longitudeGlide(cameraLng.value, v.vLng, cameraLat.value, v.vLat);
        const y = glideAxis(cameraLat.value, v.vLat, MAX_LAT);
        if (x.duration > 0) {
          cameraLng.value = withTiming(x.target, { duration: x.duration, easing: x.easing });
        }
        if (y.duration > 0) {
          cameraLat.value = withTiming(y.target, { duration: y.duration, easing: glideEase });
        }
      },
    }),
    [
      cameraLat,
      cameraLng,
      cameraOwner,
      canvasTop,
      centerX,
      centerY,
      cancelFlight,
      clip,
      radius,
      reduceMotion,
      resumedDistance,
      restingTurnable,
      stripExploring,
      viewLat,
      viewLng,
    ],
  );

  // The focus the last pinch update held, so the next one can keep that ground
  // under the fingers wherever they have moved.
  const focusX = useSharedValue(0);
  const focusY = useSharedValue(0);
  const pinchConfig = useMemo(
    (): PinchGestureConfig => ({
      enabled: restingTurnable,
      onActivate: ({ focalX, focalY }) => {
        'worklet';
        resumedDistance.value = -1;
        if (stripExploring) stripExploring.value = true;
        // Through `cancelFlight`, as the pan does: stopping the tween alone
        // left the flight's plan standing, so the deck read a flight still
        // under way. Any zoom release it starts is cancelled just below — the
        // pinch takes the zoom from what is on screen.
        cancelFlight();
        cancelAnimation(cameraLat);
        cancelAnimation(cameraLng);
        cancelAnimation(zoomActive);
        cancelAnimation(zoomAngle);
        takeCamera(cameraOwner, cameraLat, cameraLng, viewLat, viewLng);
        // Start the override at the clip already on screen, so taking zoom
        // from the story — or from a hand-back still easing — moves nothing.
        zoomAngle.value = clip.value;
        zoomActive.value = 1;
        focusX.value = focalX + touchOffsetX.value;
        focusY.value = focalY + touchOffsetY.value - canvasTop;
      },
      onUpdate: ({ scaleChange, focalX, focalY, numberOfPointers }) => {
        'worklet';
        // The frames while a finger lifts carry one pointer: the focal point
        // snaps to the finger that stayed and the scale collapses (0.47 was
        // observed), which read as a lurch of the earth at the end of every
        // pinch. Only a two-finger frame is a pinch.
        if (numberOfPointers < 2) return;
        const from = zoomAngle.value;
        const to = pinchClip(from, scaleChange);
        const x = focalX + touchOffsetX.value;
        const y = focalY + touchOffsetY.value - canvasTop;
        const cam = anchorZoom(
          focusX.value,
          focusY.value,
          x,
          y,
          cameraLng.value,
          cameraLat.value,
          projScaleFor(from, radius),
          projScaleFor(to, radius),
          centerX,
          centerY,
        );
        zoomAngle.value = to;
        if (cam) {
          cameraLng.value = cam.lng;
          cameraLat.value = cam.lat;
        }
        focusX.value = x;
        focusY.value = y;
      },
      onDeactivate: () => {
        'worklet';
        // Pinched back out to the story's own framing: give zoom back to it.
        // Anything further out holds, so the whole planet can be looked at
        // with the fingers off the glass.
        const release = pinchHandsBack(zoomAngle.value, storyClip.value);
        // Reanimated snaps the hand-back itself under Reduce Motion; the
        // redraw timer below has to be told.
        const duration = reduceMotion ? 0 : ANIMATION.zoomRelease;
        if (release) {
          zoomActive.value = withTiming(0, {
            duration: ANIMATION.zoomRelease,
            easing: EASING.camera,
          });
        }
        // A JS timer, never an animation callback: `scheduleOnRN` from a
        // completion worklet aborts the app (worklets 0.10).
        scheduleOnRN(onZoomSettle, release ? duration + 50 : 0, requestEpoch.value);
      },
    }),
    [
      cameraLat,
      cameraLng,
      cameraOwner,
      canvasTop,
      touchOffsetX,
      touchOffsetY,
      centerX,
      centerY,
      cancelFlight,
      clip,
      focusX,
      focusY,
      onZoomSettle,
      requestEpoch,
      radius,
      reduceMotion,
      resumedDistance,
      storyClip,
      restingTurnable,
      stripExploring,
      viewLat,
      viewLng,
      zoomActive,
      zoomAngle,
    ],
  );

  const tap = useTapGesture(tapConfig);
  const pan = usePanGesture(panConfig);
  const pinch = usePinchGesture(pinchConfig);
  // A second finger can join a drag and one can stay after a pinch.
  // Only the pinch writes the camera while both fingers are down.
  const navigation = useSimultaneousGestures(pinch, pan);
  const gesture = useCompetingGestures(navigation, tap);

  return (
    <Animated.View
      style={[styles.layer, boundsStyle]}
      onTouchEnd={onExplore}
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <GestureDetector gesture={gesture}>
        <View style={styles.surface} collapsable={false} />
      </GestureDetector>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  layer: { position: 'absolute', left: 0, right: 0 },
  surface: { flex: 1 },
});
