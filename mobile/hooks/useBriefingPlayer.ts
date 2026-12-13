import { useEventListener } from 'expo';
import { Asset } from 'expo-asset';
// The managed player starts with a null source; native media loading remains
// lazy while Expo owns subscription and unmount cleanup.
import {
  type AudioPlayer,
  type AudioStatus,
  setAudioModeAsync,
  setIsAudioActiveAsync,
  useAudioPlayer,
} from 'expo-audio';
import { File } from 'expo-file-system';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { ANALYTICS_EVENTS, type BriefingOpenSource } from '../constants/analytics';
import type { BriefingSpeed } from '../constants/theme';
import { analytics } from '../lib/analytics';
import { heardPct } from '../lib/analytics-buckets';
import { resolveAudioDuration } from '../lib/audio-duration';
import { resolveDownloadedAudioSource } from '../lib/audio-source';
import {
  briefingAudioFile,
  briefingPartialFile,
  deleteBriefingAudio,
  validBriefingAudio,
} from '../lib/briefing-audio';
import {
  noteBriefingHeard,
  readSavedPlace,
  resumePosition,
  saveSavedPlace,
  subscribeToBriefingReset,
} from '../lib/briefing-progress';
import { recordBytes } from '../lib/data-usage';
import { claimFirst } from '../lib/firsts';
import { noteActivation } from '../lib/install-record';
import { completedWidgetAudio, refreshWidget, widgetAudioUrl } from '../lib/widget-store';

const PLAYBACK_STATUS_UPDATE = 'playbackStatusUpdate';
// The CDN currently answers byte-range requests with the complete MP3, which
// lets AVPlayer play while duration remains unknown. Give a local cache write
// a short head start; fall back to streaming on a genuinely slow connection.
const SOURCE_DOWNLOAD_WAIT_MS = 8_000;
// Hard cap on how long we'll wait for an AVPlayer to report `isLoaded: true`
// after a play() request before giving up and tearing it down. Replaces the
// older 100ms x 15 polling loop and the 300ms verify-after-resume timer
// with a single status-driven path.
const PLAY_GIVE_UP_MS = 10_000;

const icon = require('../assets/icon.png');

// Module-scoped artwork resolution. The icon never changes during a session,
// and Asset.loadAsync runs an async I/O probe — caching the URI once
// eliminates the per-write redundancy when we activate the lock-screen card,
// refresh metadata after duration is known, or recreate the player.
let cachedArtworkUrl: string | undefined;
async function getArtworkUrl(): Promise<string | undefined> {
  if (cachedArtworkUrl !== undefined) return cachedArtworkUrl;
  try {
    const assets = await Asset.loadAsync(icon);
    cachedArtworkUrl = assets[0]?.localUri ?? assets[0]?.uri;
  } catch {
    cachedArtworkUrl = undefined;
  }
  return cachedArtworkUrl;
}

let downloadSequence = 0;
function resolveBriefingSource(
  url: string,
  controller: AbortController,
  localOnly: boolean,
): Promise<string> {
  try {
    const file = briefingAudioFile(url);
    if (validBriefingAudio(file)) return Promise.resolve(file.uri);
    if (localOnly) return Promise.reject(new Error('Saved recording unavailable'));
    // Only completed files use the cache name. Cancellation or process death
    // can leave a partial file behind; it must never be mistaken for audio.
    const partial = briefingPartialFile(++downloadSequence);
    const download = File.downloadFileAsync(url, partial, {
      idempotent: true,
      signal: controller.signal,
    })
      .then((downloaded) => {
        if (controller.signal.aborted) throw new Error('Audio download cancelled');
        // Fetched whether it is kept or not: the data figure in settings
        // counts the briefing, the largest thing the app downloads.
        const bytes = downloaded.size;
        if (bytes) recordBytes(bytes);
        if (!validBriefingAudio(downloaded)) throw new Error('Invalid briefing download');
        // Both files are in the cache directory. Finish the rename in this
        // turn so an erase or a new recording cannot run ahead of it.
        if (validBriefingAudio(file)) downloaded.delete();
        else downloaded.moveSync(file, { overwrite: true });
        // One recording on the device: the one just saved.
        deleteBriefingAudio({ keep: file });
        void refreshWidget();
        return { localUri: file.uri };
      })
      .catch((error: unknown) => {
        try {
          if (partial.exists) partial.delete();
        } catch {}
        throw error;
      });
    return resolveDownloadedAudioSource(url, download, SOURCE_DOWNLOAD_WAIT_MS, () =>
      controller.abort(),
    );
  } catch (error) {
    return localOnly ? Promise.reject(error) : Promise.resolve(url);
  }
}

interface BriefingPlayer {
  buffering: boolean;
  state: 'idle' | 'preparing' | 'playing' | 'paused';
  elapsed: number;
  duration: number;
  date: string;
  resumable: boolean;
  /** Where a saved position resumes, in seconds, read at launch before any
   *  playback — `elapsed` stays 0 until the player is restored. */
  resumeAt: number;
  /** Monotonic signal: increments once for each terminal playback failure. */
  failureCount: number;
  /** Monotonic signal: increments once for each briefing heard to its end. */
  finishCount: number;
  finished: boolean;
  audible: boolean;
  /** False when the feed didn't surface a briefing date — typically because
   *  the latest mp3 has aged out of the 7-day server retention window or
   *  generation has been broken longer than that. Consumers should toast
   *  rather than calling toggle, since toggle() is a no-op in this state. */
  available: boolean;
  toggle: () => void;
  /** Play, or go on playing: a toggle that never pauses. A briefing push's tap. */
  play: (source?: BriefingOpenSource) => void;
  seek: (seconds: number) => void;
  dismiss: () => void;
}

// Resolve true once AVPlayer has a real duration, or false at the deadline.
// The caller uses the result to prefer a complete timeline without allowing a
// slow/indefinite native duration read to remove lock-screen controls entirely.
function waitForLoaded(player: AudioPlayer, timeoutMs = 5000): Promise<boolean> {
  if (player.isLoaded && player.duration > 0) return Promise.resolve(true);
  return new Promise<boolean>((resolve) => {
    let done = false;
    const finish = (loadedWithDuration: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        sub.remove();
      } catch {}
      resolve(loadedWithDuration);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    const sub = player.addListener(PLAYBACK_STATUS_UPDATE, (status: AudioStatus) => {
      if (status.isLoaded && status.duration > 0) finish(true);
    });
  });
}

/**
 * Which recording a saved place belongs to: the date, and when the recording
 * was made where the feed says (`#` between). A briefing recorded again under
 * the same date — 2026-09-26 was, with a new voice — is a different file: a
 * place in the first is not a place in the second.
 */
function recordingOf(date: string, recorded: string | undefined): string {
  return date && recorded ? `${date}#${recorded}` : date;
}

/** The date a recording key is for — the lock screen's album line. */
const dateOfRecording = (key: string): string => key.split('#')[0] ?? key;
// Many media surfaces omit the album. Keep the UTC edition in the title.
async function recordingMetadata(recording: string | null) {
  const artworkUrl = await getArtworkUrl();
  const day = recording && dateOfRecording(recording);
  const date = day && new Date(day);
  const label =
    date && Number.isFinite(date.getTime())
      ? date.toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'short',
          timeZone: 'UTC',
        })
      : null;
  return {
    title: label ? `Daily Briefing · ${label}` : 'Daily Briefing',
    artist: 'zuhd.news',
    ...(day && { albumTitle: day }),
    ...(artworkUrl && { artworkUrl }),
  };
}

/** Whether a stored place is in this recording. One saved before recordings
 *  were told apart carries the date alone, and still counts for its date. */
function isSameRecording(stored: string | null, date: string, recording: string): boolean {
  if (stored === null) return false;
  return stored === recording || (!stored.includes('#') && stored === date);
}

export function useBriefingPlayer(
  date: string | undefined,
  feedDuration?: number,
  /** When the recording was made (`FeedResponse.briefing.generated`). */
  recorded?: string,
  speed: BriefingSpeed = '1',
  localOnly = false,
): BriefingPlayer {
  // No synthetic fallback to today's UTC date — that path produced a
  // guaranteed 404 whenever the latest briefing was >36h old. The feed
  // exposes the date of the most recent mp3 still on disk; if that's
  // missing entirely we surface `available: false` instead of attempting
  // playback we know will fail.
  const effectiveDate = date ?? '';
  const recording = recordingOf(effectiveDate, recorded);
  const available = !!date;
  // A null source keeps initial mount cheap. Expo owns the native object's
  // lifetime; toggle() installs/removes sources with replace().
  const managedPlayer = useAudioPlayer(null, {
    updateInterval: 500,
    keepAudioSessionActive: true,
  });
  const [nativeDuration, setNativeDuration] = useState(0);
  const [buffering, setBuffering] = useState(false);
  const pausedAt = useRef<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [resumable, setResumable] = useState(false);
  const [resumeAt, setResumeAt] = useState(0);
  const [hasPlayer, setHasPlayer] = useState(false);
  const [failureCount, setFailureCount] = useState(0);
  const [finishedRecording, setFinishedRecording] = useState<string | null>(null);
  const [audibleRecording, setAudibleRecording] = useState<string | null>(null);
  const [finishCount, setFinishCount] = useState(0);
  const playerRef = useRef<AudioPlayer | null>(null);
  const speedRef = useRef(speed);
  useEffect(() => {
    speedRef.current = speed;
    playerRef.current?.setPlaybackRate(Number(speed));
  }, [speed]);
  const savedDate = useRef<string | null>(null);
  const lockScreenActive = useRef(false);
  const lockScreenDurationKnown = useRef(false);
  const lockScreenActivationPending = useRef(false);
  const lockScreenActivationToken = useRef(0);
  // Single timer reused by the status-driven start. Holds the give-up
  // deadline for a play() that hasn't taken yet — when status reports
  // `playing:true` we clear it; if the deadline fires, we tear down.
  const giveUpTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Set when a play() has been issued but `status.playing` hasn't reported
  // true yet. The status listener uses this to retry play() once `isLoaded`
  // flips to true (covers cold AVPlayer that silently no-ops the first call
  // while it's still buffering).
  const wantsToPlayRef = useRef(false);
  // User intent is tracked independently from native status. Native playback
  // updates lag taps, so deriving the next action from player.playing makes a
  // rapid even-numbered tap burst collapse into the wrong final state.
  const playingIntentRef = useRef(false);
  // Invalidates async toggle continuations. Audio-session setup and persisted
  // position reads may finish after a later tap or dismissal; only the newest
  // intent is allowed to publish state or call play().
  const toggleTokenRef = useRef(0);
  const sourcePreparingRef = useRef(false);
  const sourceLoadToken = useRef(0);
  const sourceAbort = useRef<AbortController | null>(null);
  const cachedRecordingUrl = useRef<string | null>(null);
  const progressGeneration = useRef(0);
  const closedRef = useRef(false);
  // A fresh load's play, armed until the player is heard playing: only then
  // is it a `Briefing Started`. A load that fails or gives up never is, so a
  // retry counts once; a pause and resume within one load is the same start.
  const startRef = useRef<{ resumed: boolean; source?: BriefingOpenSource } | null>(null);
  // Played to the end, or closed, with the player kept: the next play is a
  // start again, from the top or from where it was closed.
  const finishedRef = useRef(false);
  const stoppedRef = useRef(false);

  // Surface persisted progress before playback begins so the idle affordance
  // can say RESUME after a relaunch. Playback restoration remains lazy.
  useEffect(() => {
    let cancelled = false;
    const generation = progressGeneration.current;
    if (!effectiveDate) {
      setResumable(false);
      return;
    }
    readSavedPlace()
      .then(([savedPos, savedDateStr, heardRecording]) => {
        if (cancelled || generation !== progressGeneration.current) return;
        if (heardRecording === recording) setAudibleRecording(recording);
        const pos = savedPos ? Number.parseInt(savedPos, 10) : 0;
        const valid =
          isSameRecording(savedDateStr, effectiveDate, recording) &&
          Number.isFinite(pos) &&
          pos > 0;
        setResumable(valid);
        setResumeAt(valid ? pos : 0);
      })
      .catch(() => {
        if (!cancelled) setResumable(false);
      });
    return () => {
      cancelled = true;
    };
  }, [effectiveDate, recording]);

  // On app resume, save the last-known position and re-sync UI to the
  // player's actual state. We don't pre-emptively tear down stale players —
  // if iOS reclaimed native audio resources during the suspension, the
  // status-driven start in toggle() will detect it (no isLoaded → give-up
  // timeout) and tear down lazily. That removes the 30s wall-clock guess
  // and avoids dropping a perfectly healthy paused player.
  useEffect(() => {
    let disposed = false;
    const sub = AppState.addEventListener('change', async (state: AppStateStatus) => {
      const player = playerRef.current;
      if (!player || finishedRef.current) return;
      const token = toggleTokenRef.current;
      const isCurrent = () =>
        !disposed &&
        !finishedRef.current &&
        playerRef.current === player &&
        token === toggleTokenRef.current;

      // Save position for any cold-start that might happen next
      try {
        const pos = player.currentTime;
        if (pos > 0 && savedDate.current) {
          await saveSavedPlace(pos, savedDate.current, pausedAt.current ?? Date.now());
          if (!isCurrent()) return;
          setResumable(true);
        }
      } catch {}

      if (state !== 'active' || !isCurrent()) return;
      if (player.playing) {
        try {
          await setIsAudioActiveAsync(true);
        } catch {}
      }
      if (!isCurrent()) return;
      setPlaying(player.playing);
    });
    return () => {
      disposed = true;
      sub.remove();
    };
  }, []);

  // Audio is fetched when the reader presses listen — never before. Once
  // requested, cache the MP3 before playback when the connection can do so
  // promptly. A local file gives AVPlayer deterministic duration metadata for
  // elapsed time and progress in iOS Now Playing.
  //
  // This used to preload on every launch that had a briefing. Today's 12:25
  // briefing is 5.68 MB at 64 kbps, against ~15 KB for the day's news, so that
  // made audio the overwhelming majority of launch traffic even for readers
  // who never pressed LISTEN. Caching the same file only after the tap adds no
  // bytes to a complete listen, gives AVPlayer a dependable local timeline,
  // and preserves the lazy-data promise for everyone else.
  //
  // Keep it that way: "audio downloads only when you press listen" is a claim
  // the privacy page now makes in those words.

  const teardownPlayer = useCallback(() => {
    pausedAt.current = null;
    setBuffering(false);
    if (giveUpTimer.current) {
      clearTimeout(giveUpTimer.current);
      giveUpTimer.current = null;
    }
    sourceAbort.current?.abort();
    sourceAbort.current = null;
    cachedRecordingUrl.current = null;
    wantsToPlayRef.current = false;
    playingIntentRef.current = false;
    toggleTokenRef.current += 1;
    sourcePreparingRef.current = false;
    startRef.current = null;
    finishedRef.current = false;
    stoppedRef.current = false;
    const player = playerRef.current;
    playerRef.current = null;
    if (player) {
      try {
        player.clearLockScreenControls();
        player.pause();
        player.replace(null);
      } catch {}
    }
    setNativeDuration(0);
    setHasPlayer(false);
    sourceLoadToken.current += 1;
    lockScreenActivationToken.current += 1;
    lockScreenActivationPending.current = false;
    lockScreenActive.current = false;
    lockScreenDurationKnown.current = false;
  }, []);

  useEffect(
    () =>
      subscribeToBriefingReset(() => {
        progressGeneration.current++;
        setFinishedRecording(null);
        setAudibleRecording(null);
        closedRef.current = true;
        savedDate.current = null;
        teardownPlayer();
        setPreparing(false);
        setPlaying(false);
        setElapsed(0);
        setResumeAt(0);
        setResumable(false);
      }),
    [teardownPlayer],
  );

  const failPlayback = useCallback(
    (sourceRejected = false) => {
      const rejectedUrl = sourceRejected ? cachedRecordingUrl.current : null;
      teardownPlayer();
      // A nonempty cached file can still be undecodable. The next play must
      // fetch that recording again, while retaining the reader's saved place.
      if (rejectedUrl) {
        try {
          briefingAudioFile(rejectedUrl).delete();
        } catch {}
      }
      setPreparing(false);
      setPlaying(false);
      setFailureCount((count) => count + 1);
    },
    [teardownPlayer],
  );

  // A feed refresh can rotate to a new briefing while yesterday's player is
  // still paused in memory — or to a new recording of today's. Never label and
  // resume that old source as the new one: discard it, reset the visible
  // position, and let the next tap load it through the normal first-play path.
  useEffect(() => {
    if (!savedDate.current || savedDate.current === recording) return;
    teardownPlayer();
    savedDate.current = null;
    setPlaying(false);
    setPreparing(false);
    setElapsed(0);
    setResumable(false);
  }, [recording, teardownPlayer]);

  const savePosition = useCallback(() => {
    if (!playerRef.current || !savedDate.current || finishedRef.current) return;
    try {
      const pos = playerRef.current.currentTime;
      if (pos > 0) {
        void saveSavedPlace(pos, savedDate.current, pausedAt.current ?? Date.now()).catch(() => {});
      }
    } catch {}
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: cleanup-only effect — runs on unmount, refs capture current values
  useEffect(() => {
    return () => {
      savePosition();
      teardownPlayer();
      void setIsAudioActiveAsync(false).catch(() => {});
    };
  }, []);

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(savePosition, 15_000);
    return () => clearInterval(timer);
  }, [playing, savePosition]);

  // First-time activation of the lock-screen card. Prefer duration as a hard
  // gate: artwork and remote commands work without it, but iOS then omits the
  // timeline and may not repair it on a metadata edit. A bounded compatibility
  // fallback below still preserves controls if native metadata never resolves.
  const activateLockScreen = useCallback(
    async (player: AudioPlayer, allowUnknownDuration = false) => {
      const hasDuration = Number.isFinite(player.duration) && player.duration > 0;
      if (
        finishedRef.current ||
        lockScreenActive.current ||
        lockScreenActivationPending.current ||
        (!allowUnknownDuration && !hasDuration)
      )
        return;

      const activationToken = ++lockScreenActivationToken.current;
      lockScreenActivationPending.current = true;
      try {
        const metadata = await recordingMetadata(savedDate.current);
        if (
          activationToken !== lockScreenActivationToken.current ||
          closedRef.current ||
          playerRef.current !== player ||
          (!allowUnknownDuration && (!Number.isFinite(player.duration) || player.duration <= 0))
        )
          return;
        player.setActiveForLockScreen(true, metadata, {
          showSeekForward: true,
          showSeekBackward: true,
        });
        lockScreenActive.current = true;
        lockScreenDurationKnown.current = Number.isFinite(player.duration) && player.duration > 0;
      } catch {
        lockScreenDurationKnown.current = false;
      } finally {
        if (activationToken === lockScreenActivationToken.current) {
          lockScreenActivationPending.current = false;
        }
      }
    },
    [],
  );

  // Refresh the metadata on an already-active lock-screen card — used once
  // duration is known so the scrubber populates, and again if the system's
  // media services reset (the card may have been dropped during the crash).
  // updateLockScreenMetadata is a no-op on inactive players, so it's safe.
  const refreshLockScreenMetadata = useCallback(async (player: AudioPlayer) => {
    try {
      const token = lockScreenActivationToken.current;
      const metadata = await recordingMetadata(savedDate.current);
      if (
        token === lockScreenActivationToken.current &&
        playerRef.current === player &&
        lockScreenActive.current
      ) {
        player.updateLockScreenMetadata(metadata);
      }
    } catch {}
  }, []);

  // Arms (or re-arms) the give-up timer that detects a play() request that
  // never took — fired once `isLoaded` never becomes true within the budget.
  const armGiveUp = useCallback(() => {
    if (giveUpTimer.current) clearTimeout(giveUpTimer.current);
    giveUpTimer.current = setTimeout(() => {
      giveUpTimer.current = null;
      if (!wantsToPlayRef.current) return;
      // Player never started — assume native resources are dead. Teardown
      // so the next toggle creates a fresh player.
      failPlayback();
    }, PLAY_GIVE_UP_MS);
  }, [failPlayback]);

  // The error and finish flags last one native event. A later progress update
  // can replace either before React commits a snapshot from useAudioPlayerStatus.
  useEventListener(managedPlayer, PLAYBACK_STATUS_UPDATE, (status) => {
    const player = playerRef.current;
    // Rewinding after completion emits more native status events. Only an
    // explicit replay may restore progress or the finished media controls.
    if (player !== managedPlayer || closedRef.current || sourceAbort.current || finishedRef.current)
      return;
    if (status.error) {
      savePosition();
      failPlayback(true);
      return;
    }
    setNativeDuration(status.duration);
    // Android preserves play intent during a stall. AVPlayer reports waiting instead.
    const waiting =
      !!status.isBuffering &&
      (status.playing || status.timeControlStatus === 'waitingToPlayAtSpecifiedRate');
    setBuffering(waiting && playingIntentRef.current);

    if (status.mediaServicesDidReset && lockScreenActive.current) {
      void refreshLockScreenMetadata(player);
    }
    if (!lockScreenDurationKnown.current && status.duration > 0) {
      if (lockScreenActive.current) {
        // The card was created by the timeout fallback. Recreate it now that
        // AVPlayer has a duration; a metadata-only update does not reliably
        // make iOS add a timeline to an already-zero-length Now Playing card.
        try {
          player.clearLockScreenControls();
        } catch {}
        lockScreenActivationToken.current += 1;
        lockScreenActivationPending.current = false;
        lockScreenActive.current = false;
        void activateLockScreen(player);
      } else {
        void activateLockScreen(player);
      }
    }
    if (waiting && playingIntentRef.current && !status.didJustFinish) return;
    if (
      wantsToPlayRef.current &&
      !sourcePreparingRef.current &&
      status.isLoaded &&
      !status.playing
    ) {
      try {
        player.play();
      } catch {}
    }
    if (wantsToPlayRef.current && status.playing) {
      wantsToPlayRef.current = false;
      setPreparing(false);
      setPlaying(true);
      if (giveUpTimer.current) {
        clearTimeout(giveUpTimer.current);
        giveUpTimer.current = null;
      }
      const start = startRef.current;
      if (start) {
        startRef.current = null;
        void analytics.track(ANALYTICS_EVENTS.BRIEFING_STARTED, {
          ...start,
          first_time: claimFirst('briefing'),
        });
      }
    }

    if (!wantsToPlayRef.current && !sourcePreparingRef.current) {
      if (status.playing && pausedAt.current !== null) {
        // A system media control can resume without going through toggle().
        const target = resumePosition(status.currentTime, pausedAt.current);
        pausedAt.current = null;
        if (target < status.currentTime) void player.seekTo(target).catch(() => {});
      } else if (!status.playing && playingIntentRef.current) pausedAt.current = Date.now();
      playingIntentRef.current = status.playing;
      setPlaying(status.playing);
    }
    if (
      status.playing &&
      status.currentTime > 0 &&
      savedDate.current &&
      audibleRecording !== savedDate.current
    ) {
      setAudibleRecording(savedDate.current);
      noteBriefingHeard(savedDate.current);
    }
    if (status.currentTime >= 0) {
      setElapsed(Math.floor(status.currentTime));
      if (status.currentTime > 0) setResumable(true);
    }

    if (status.didJustFinish) {
      setFinishedRecording(recording);
      const finishedGeneration = savedDate.current?.split('#')[1];
      if (finishedGeneration) void completedWidgetAudio(finishedGeneration);
      finishedRef.current = true;
      startRef.current = null;
      void analytics.track(ANALYTICS_EVENTS.BRIEFING_COMPLETED);
      noteActivation('briefing_completed');
      setFinishCount((count) => count + 1);
      wantsToPlayRef.current = false;
      playingIntentRef.current = false;
      if (giveUpTimer.current) {
        clearTimeout(giveUpTimer.current);
        giveUpTimer.current = null;
      }
      setPreparing(false);
      setPlaying(false);
      setElapsed(0);
      setResumable(false);
      setHasPlayer(false);
      if (savedDate.current) void saveSavedPlace(0, savedDate.current).catch(() => {});
      // The presentation retains the edition. Release the completed source
      // and its audio session; Replay takes the normal fresh-load path.
      teardownPlayer();
      finishedRef.current = true;
      void setIsAudioActiveAsync(false).catch(() => {});
    }
  });

  const toggle = useCallback(
    async (source?: BriefingOpenSource) => {
      setFinishedRecording(null);
      closedRef.current = false;
      const toggleToken = ++toggleTokenRef.current;
      const nextPlaying = !playingIntentRef.current;
      playingIntentRef.current = nextPlaying;

      // No briefing available — refuse to attempt playback rather than fall
      // through to a 404. Consumers should also gate on `available` to show
      // a toast; this is the defensive layer.
      if (!effectiveDate && !playerRef.current) {
        playingIntentRef.current = false;
        return;
      }

      if (nextPlaying) setPreparing(true);

      try {
        // Pause/cancel is synchronous. It must not wait behind audio-session
        // setup from a prior play tap, otherwise a quick second tap cannot undo
        // the first one.
        if (!nextPlaying) {
          pausedAt.current = Date.now();
          setBuffering(false);
          sourceAbort.current?.abort();
          if (giveUpTimer.current) {
            clearTimeout(giveUpTimer.current);
            giveUpTimer.current = null;
          }
          // An armed start stays armed: a play before it was heard is still
          // this load's start when the reader plays again.
          wantsToPlayRef.current = false;
          if (playerRef.current) {
            if (!playerRef.current.isLoaded) {
              teardownPlayer();
            } else {
              savePosition();
              playerRef.current.pause();
            }
          }
          setPreparing(false);
          setPlaying(false);
          return;
        }

        // Resume existing player. Re-check intent after the async audio-session
        // hop so a newer pause tap wins.
        if (playerRef.current) {
          const player = playerRef.current;
          wantsToPlayRef.current = true;
          try {
            await setIsAudioActiveAsync(true);
          } catch {}
          if (
            toggleToken !== toggleTokenRef.current ||
            !playingIntentRef.current ||
            playerRef.current !== player
          )
            return;
          const position = player.currentTime;
          const target = resumePosition(position, pausedAt.current ?? 0);
          pausedAt.current = null;
          if (target < position) void player.seekTo(target).catch(() => {});
          // Heard to the end or closed, and played again: a start, from the
          // top or from the place it was closed at.
          if (source || finishedRef.current || stoppedRef.current) {
            startRef.current = { resumed: !finishedRef.current, ...(source && { source }) };
            finishedRef.current = false;
            stoppedRef.current = false;
          }
          player.play();
          armGiveUp();
          return;
        }

        // A feed refresh can replace this recording while audio-session setup is pending.
        savedDate.current = recording;
        try {
          await setAudioModeAsync({
            playsInSilentMode: true,
            shouldPlayInBackground: true,
            interruptionMode: 'doNotMix',
          });
          await setIsAudioActiveAsync(true);
        } catch {} // May fail in Expo Go
        if (toggleToken !== toggleTokenRef.current || !playingIntentRef.current) return;

        const player = managedPlayer;
        playerRef.current = player;
        setHasPlayer(true);
        const loadToken = ++sourceLoadToken.current;
        wantsToPlayRef.current = true;
        sourcePreparingRef.current = true;

        // The recording in the address: the download is kept by URL, so without
        // it a device that had the first recording of a date kept playing it.
        const remoteUrl = widgetAudioUrl(effectiveDate, recorded);
        const controller = new AbortController();
        sourceAbort.current = controller;
        const playbackSource = await resolveBriefingSource(remoteUrl, controller, localOnly);
        if (sourceAbort.current === controller) sourceAbort.current = null;
        if (
          toggleToken !== toggleTokenRef.current ||
          loadToken !== sourceLoadToken.current ||
          closedRef.current ||
          playerRef.current !== player ||
          !wantsToPlayRef.current ||
          !playingIntentRef.current
        )
          return;
        cachedRecordingUrl.current = playbackSource === remoteUrl ? null : remoteUrl;
        try {
          player.replace(playbackSource);
          // iOS applies pitch correction to the current item. Read the speed
          // after the download in case the listener changed it during loading.
          player.setPlaybackRate(Number(speedRef.current));
        } catch {
          failPlayback(true);
          return;
        }

        // Restore persisted progress only after the source exists; opening the
        // app remains free of audio I/O.
        let resumed = false;
        try {
          const [savedPos, savedDateStr, , savedAt] = await readSavedPlace();
          if (toggleToken !== toggleTokenRef.current || loadToken !== sourceLoadToken.current)
            return;
          if (isSameRecording(savedDateStr, effectiveDate, recording) && savedPos) {
            const pos = resumePosition(Number.parseInt(savedPos, 10), savedAt);
            if (pos > 0) {
              resumed = true;
              player.seekTo(pos).catch(() => {});
              setElapsed(pos);
              setResumable(true);
            }
          }
        } catch {}

        if (
          toggleToken !== toggleTokenRef.current ||
          loadToken !== sourceLoadToken.current ||
          closedRef.current ||
          playerRef.current !== player ||
          !playingIntentRef.current
        )
          return;

        // Kick off playback immediately so the first tap is responsive. play()
        // safely no-ops if AVPlayer is still buffering — the cold-start retry
        // in the status listener re-issues it once isLoaded flips true.
        sourcePreparingRef.current = false;
        finishedRef.current = false;
        stoppedRef.current = false;
        startRef.current = { resumed, ...(source && { source }) };
        player.play();
        armGiveUp();

        // Defer lock-screen activation until AVPlayer reports a real duration.
        // The first MPNowPlayingInfo write must carry it — if duration is 0 at
        // setActiveForLockScreen time, iOS pins the empty/wrong-duration
        // scrubber state for the lifetime of the card and later
        // updateLockScreenMetadata calls don't reliably reset it. play() above
        // is safe to call before activation: AudioPlayer.play() only writes
        // NowPlayingInfo when already active, so no duration=0 leaks through.
        // Prefer a complete card, but never trade all lock-screen controls for
        // a duration AVPlayer may not discover promptly on this MP3 response.
        const loadedWithDuration = await waitForLoaded(player, 5000);

        // Dismissal, a new recording or a failed load invalidates this wait.
        if (closedRef.current || loadToken !== sourceLoadToken.current) return;

        // The timeout fallback restores artwork/play/pause/skip immediately.
        // If native duration arrives later, the status listener recreates the card
        // so iOS receives duration on its first metadata write.
        await activateLockScreen(player, !loadedWithDuration);
      } catch {
        // A cancelled preparation must not tear down a newer playback request.
        if (toggleToken === toggleTokenRef.current) failPlayback();
      }
    },
    [
      effectiveDate,
      localOnly,
      recording,
      recorded,
      managedPlayer,
      savePosition,
      activateLockScreen,
      armGiveUp,
      failPlayback,
      teardownPlayer,
    ],
  );

  // Pure data operation: clamp, seek, publish. No haptic: this used to tick
  // once per crossed audio-second, and the caller drives it per gesture frame,
  // so on a long briefing the "tick" fired at frame rate. The scrubber has no
  // notches at all now — they stood for nothing in the audio.
  const seek = useCallback((seconds: number) => {
    if (!playerRef.current) return;
    pausedAt.current = null;
    const clamped = Math.max(0, Math.min(seconds, playerRef.current.duration || Infinity));
    playerRef.current.seekTo(clamped).catch(() => {});
    setElapsed(Math.floor(clamped));
  }, []);

  /** For a briefing push: a tap on it is never a pause (`usePendingNotification`). */
  const play = useCallback(
    (source: BriefingOpenSource = 'briefing_push') => {
      if (playingIntentRef.current) return;
      void toggle(source);
    },
    [toggle],
  );

  const dismiss = useCallback(() => {
    // How far the reader got before closing it, from the player when it has
    // the place, else from what the bar last showed.
    const player = playerRef.current;
    pausedAt.current ??= Date.now();
    setBuffering(false);
    const heardAt = player?.isLoaded ? player.currentTime : elapsed;
    void analytics.track(ANALYTICS_EVENTS.BRIEFING_STOPPED, {
      heard_pct: heardPct(heardAt, resolveAudioDuration(player?.duration, feedDuration)),
    });
    // Kept loaded, the player resumes on the next play, and that is a start
    // again — or still the one armed, if it was never heard playing.
    if (!startRef.current) stoppedRef.current = true;
    sourceAbort.current?.abort();
    closedRef.current = true;
    playingIntentRef.current = false;
    toggleTokenRef.current += 1;
    if (giveUpTimer.current) {
      clearTimeout(giveUpTimer.current);
      giveUpTimer.current = null;
    }
    wantsToPlayRef.current = false;
    sourcePreparingRef.current = false;
    if (playerRef.current) {
      if (playerRef.current.isLoaded) {
        savePosition();
        try {
          playerRef.current.pause();
        } catch {}
      } else {
        teardownPlayer();
      }
    }
    setPreparing(false);
    setPlaying(false);
    if (elapsed > 0) setResumable(true);
  }, [elapsed, feedDuration, savePosition, teardownPlayer]);

  // Native duration is authoritative once loaded. Feed duration keeps the
  // in-app timeline visible during startup instead of coupling it to AVPlayer's
  // metadata timing.
  const effectiveDuration = resolveAudioDuration(nativeDuration, feedDuration);

  const state: BriefingPlayer['state'] = preparing
    ? 'preparing'
    : playing
      ? 'playing'
      : hasPlayer || elapsed > 0 || resumable
        ? 'paused'
        : 'idle';

  return {
    state,
    buffering,
    elapsed,
    duration: effectiveDuration,
    date: effectiveDate,
    resumable,
    resumeAt,
    failureCount,
    finishCount,
    finished: finishedRecording === recording,
    audible: audibleRecording === recording,
    available,
    toggle,
    play,
    seek,
    dismiss,
  };
}
