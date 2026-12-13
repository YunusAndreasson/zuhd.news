// Conflict-event display helpers. Mirrors lib/gdacs.ts in shape: eyebrow
// labels, sub-event names, focal-hero reduction, age-based opacity. Lives
// here (not in the hook) so MiniGlobe can import age math without pulling
// the full data layer.

import type { ConflictEvent, ConflictEventFamily, ConflictSubEvent } from '@shared/types';
import { formatNumber } from './cards/format';
import { displayCountryName } from './place-names';
import { ageDaysFromIso } from './time';

export interface ConflictVisualMark {
  x: number;
  y: number;
  recencyAlpha: number;
  scale: number;
}

export interface ConflictVisualCluster extends ConflictVisualMark {
  count: number;
}

/** Collapse only the painted conflict glow; hit testing still keeps every event. */
export function collapseConflictVisuals(
  marks: readonly ConflictVisualMark[],
  radius = 11,
): ConflictVisualCluster[] {
  const radius2 = radius * radius;
  const groups: ConflictVisualMark[][] = [];
  for (const mark of marks) {
    const touching = groups.filter((group) =>
      group.some((other) => (other.x - mark.x) ** 2 + (other.y - mark.y) ** 2 < radius2),
    );
    if (touching.length === 0) {
      groups.push([mark]);
      continue;
    }
    const first = touching[0];
    if (!first) continue;
    first.push(mark);
    for (const group of touching.slice(1)) {
      first.push(...group);
      groups.splice(groups.indexOf(group), 1);
    }
  }
  return groups.map((group) => ({
    x: group.reduce((sum, mark) => sum + mark.x, 0) / group.length,
    y: group.reduce((sum, mark) => sum + mark.y, 0) / group.length,
    recencyAlpha: Math.max(...group.map((mark) => mark.recencyAlpha)),
    scale: Math.max(...group.map((mark) => mark.scale)),
    count: group.length,
  }));
}

/**
 * Distinguish reports in a crowded map target without exposing feed IDs.
 *
 * The menu's conflict list uses it too, with `date: false`: every row there is
 * the same day, which its page says once, and rows carrying only a toll and a
 * country read alike — five `2 killed · armed clash` in Yemen on one day.
 */
export function conflictChooserDetails(
  events: ConflictEvent[],
  { date = true }: { date?: boolean } = {},
): Map<string, string> {
  const base = (e: ConflictEvent) =>
    [date ? e.eventDate : '', e.location || e.admin1, displayCountryName(e.country) ?? e.country]
      .filter(Boolean)
      .join(' · ');
  // Only repeated places need actors. Count again after adding them so
  // report numbers stay local to each group, even for interleaved rows.
  function frequencies(labels: string[]) {
    const counts = new Map<string, number>();
    for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1);
    return counts;
  }
  const labels = events.map(base);
  const places = frequencies(labels);
  const details = events.map((e, i) => {
    const label = labels[i] ?? '';
    if (places.get(label) === 1) return label;
    return [label, [e.actor1, e.actor2].filter(Boolean).join(' / ')].filter(Boolean).join(' · ');
  });
  const totals = frequencies(details);
  const seen = new Map<string, number>();
  const result = new Map<string, string>();
  events.forEach((event, i) => {
    const label = details[i] ?? '';
    const total = totals.get(label) ?? 1;
    if (total === 1) {
      result.set(event.id, label);
      return;
    }
    const number = (seen.get(label) ?? 0) + 1;
    seen.set(label, number);
    result.set(event.id, `${label} · report ${number} of ${total}`);
  });
  return result;
}

/** All-caps event-family label that anchors the sheet before the focal
 *  number — matches the EVENT_TYPE_EYEBROW pattern in lib/gdacs.ts so
 *  ConflictSheet and DisasterSheet read with the same typographic shape. */
export const FAMILY_EYEBROW: Record<ConflictEventFamily, string> = {
  kinetic: 'KINETIC EVENT',
  unrest: 'CIVIL UNREST',
};

export const CONFLICT_FAMILY_LABEL: Readonly<Record<ConflictEventFamily, string>> = {
  kinetic: 'Kinetic event',
  unrest: 'Civil unrest',
};

/** Sentence-case sub-event labels used in the sheet's secondary line and
 *  in DisambiguationSheet rows. ACLED's machine codes (snake_case) are
 *  unreadable in UI; this is the human form. */
export const SUB_EVENT_LABEL: Record<ConflictSubEvent, string> = {
  armed_clash: 'Armed clash',
  air_drone_strike: 'Air or drone strike',
  shelling_artillery: 'Shelling or artillery',
  remote_explosive_ied: 'Explosive or IED',
  attack_on_civilians: 'Attack on civilians',
  abduction_disappearance: 'Abduction or disappearance',
  sexual_violence: 'Sexual violence',
  peaceful_protest: 'Peaceful protest',
  protest_intervention: 'Protest intervention',
  violent_demonstration: 'Violent demonstration',
  mob_violence: 'Mob violence',
};

/** Focal hero pair — the same shape DisasterSheet uses. When fatalities
 *  are reported, that's the focal (numbers earn the visual weight); the
 *  sub-event becomes the supporting clause. When fatalities are zero
 *  (typical for peaceful_protest, sometimes for unrest interventions),
 *  the sub-event takes the focal slot and there's no secondary. */
export interface ConflictHero {
  focal: string;
  secondary: string;
}

export function parseConflictHero(event: ConflictEvent): ConflictHero {
  if (event.fatalities > 0) {
    return {
      focal: `${formatNumber(event.fatalities)} killed`,
      secondary: SUB_EVENT_LABEL[event.subEvent],
    };
  }
  return { focal: SUB_EVENT_LABEL[event.subEvent], secondary: '' };
}

/** Days since `eventDate`. Drives age fading on the globe, parallel to
 *  alertAgeDays for GDACS. The fixture window is 14 days so the marker
 *  layer naturally tapers; the recencyAlpha clamp in MiniGlobe still
 *  applies a floor so the oldest events stay visible. */
export function eventAgeDays(event: ConflictEvent, now: number = Date.now()): number {
  return ageDaysFromIso(event.eventDate, now);
}

/** Source display — UCDP rows carry the originating wire/outlet in
 *  `source` (e.g. "Reuters", "AFP", or a Telegram handle). When the
 *  field is empty we attribute the dataset itself: UCDP. */
export function displayConflictSource(source: string): string {
  return source.length > 0 ? source : 'UCDP';
}
