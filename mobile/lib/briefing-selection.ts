import type { FeedResponse } from '@shared/types';
import type { Edition } from './daily-widget';

export type PlaybackRequest =
  | {
      source: 'widget' | 'widget_preview';
      revision: string;
      audio: NonNullable<Edition['audio']>;
      close?: Edition['close'];
      localOnly: boolean;
      serial: number;
    }
  | { source: 'withdrawn'; date: string; recorded: string }
  | {
      source: 'briefing_push';
      date: string;
      recorded?: string;
      serial: number;
    };

export function briefingSelection(
  live: FeedResponse['briefing'],
  request: PlaybackRequest | null,
  edition: string | null,
  archiveAvailable = true,
) {
  const selected = request && 'audio' in request ? request : null;
  const audio = selected?.audio;
  const sameEdition = audio && (audio.date === edition || audio.date === live?.date);
  const stillLive =
    live?.available && live.date === audio?.date && live.generated === audio.generated;
  const withdrawn =
    audio && (!archiveAvailable || (sameEdition && !stillLive))
      ? { source: 'withdrawn' as const, date: audio.date, recorded: audio.generated }
      : null;
  const widget = withdrawn ? null : selected;
  // The archive can revoke a download before the foreground query replaces
  // the old live feed. Keep that identity off the player across both commits.
  const revoked = withdrawn ?? (request?.source === 'withdrawn' ? request : null);
  const liveAvailable =
    live?.available && !(revoked?.date === live.date && revoked.recorded === live.generated);
  const date = widget?.audio.date ?? (liveAvailable ? live.date : undefined);
  const recorded = widget?.audio.generated ?? live?.generated;
  const addressed =
    request?.source === 'briefing_push'
      ? date === request.date && recorded === request.recorded
      : !!widget;
  return {
    withdrawn,
    date,
    recorded,
    duration: widget?.audio.durationSeconds ?? live?.duration,
    localOnly: widget?.localOnly ?? false,
    playbackRequest: addressed && request && 'serial' in request ? request.serial : undefined,
    playbackSource: request?.source === 'withdrawn' ? undefined : request?.source,
  };
}

/** The recording the player was on at the last commit, kept while it plays. */
export interface HeldRecording {
  date: string;
  recorded?: string;
  duration?: number;
  /** The playback request that stood when it was taken. */
  request?: number;
  /** A widget's recording: `briefingSelection` pins those itself, and drops
   *  them when they are withdrawn. */
  fromWidget: boolean;
}

/**
 * Whether the player stays on `held` although the feed now offers another
 * recording: only for a newer day's, and until the reader asks for something
 * else. A recording made again under the same date, one the feed rolled back
 * from, or no recording at all means the held one was withdrawn, and stops.
 */
export function keepsRecording(
  held: HeldRecording | null,
  date: string | undefined,
  request: number | undefined,
): held is HeldRecording {
  return (
    !!held &&
    !held.fromWidget &&
    !!date &&
    date > held.date &&
    (request === undefined || request === held.request)
  );
}

/**
 * What to hold after this render, `held` itself when nothing changed. A
 * recording is taken while it plays or prepares, and then kept through a pause
 * and its end, until the bar goes. One already paused when a newer one arrives
 * is not taken: the next play is the new one.
 */
export function nextHeld(
  held: HeldRecording | null,
  player: {
    /** The feed has moved on and the player is still on `held`. */
    holding: boolean;
    visible: boolean;
    state: 'idle' | 'preparing' | 'playing' | 'paused';
    date?: string;
    recorded?: string;
    duration?: number;
    request?: number;
    source?: 'widget' | 'widget_preview' | 'briefing_push';
  },
): HeldRecording | null {
  const { holding, visible, state, date, recorded, duration, request, source } = player;
  if (holding) return visible ? held : null;
  if (!visible || !date || (state !== 'playing' && state !== 'preparing')) return null;
  const fromWidget = source === 'widget' || source === 'widget_preview';
  const same =
    held &&
    held.date === date &&
    held.recorded === recorded &&
    held.duration === duration &&
    held.request === request &&
    held.fromWidget === fromWidget;
  return same ? held : { date, recorded, duration, request, fromWidget };
}
