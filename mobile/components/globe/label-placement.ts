export interface LabelBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

// A padded one- or two-line label usually occupies one or two of these rows.
const ROW_HEIGHT = 32;

function overlaps(boxes: LabelBox[], x0: number, y0: number, x1: number, y1: number) {
  for (const box of boxes) {
    if (x0 < box.x1 && x1 > box.x0 && y0 < box.y1 && y1 > box.y0) return true;
  }
  return false;
}

/**
 * Reserve labels in priority order, starting with the frame's fixed marks.
 * Every pair of overlapping boxes shares a row. Check exact bounds there
 * so touching edges stay legal, even across a row boundary. Include negative
 * rows because the motion picture extends beyond the visible canvas.
 */
export function createLabelPlacement(fixed: LabelBox[], candidates: number) {
  if (candidates < 32) {
    const boxes = fixed.slice();
    return (x0: number, y0: number, x1: number, y1: number) => {
      if (overlaps(boxes, x0, y0, x1, y1)) return false;
      boxes.push({ x0, y0, x1, y1 });
      return true;
    };
  }

  const rows = new Map<number, LabelBox[]>();
  function insert(box: LabelBox, first: number, last: number) {
    for (let i = first; i <= last; i++) {
      const row = rows.get(i);
      if (row) row.push(box);
      else rows.set(i, [box]);
    }
  }

  for (const box of fixed) {
    insert(box, Math.floor(box.y0 / ROW_HEIGHT), Math.floor(box.y1 / ROW_HEIGHT));
  }
  return (x0: number, y0: number, x1: number, y1: number) => {
    const first = Math.floor(y0 / ROW_HEIGHT);
    const last = Math.floor(y1 / ROW_HEIGHT);
    for (let i = first; i <= last; i++) {
      const row = rows.get(i);
      if (row && overlaps(row, x0, y0, x1, y1)) return false;
    }
    insert({ x0, y0, x1, y1 }, first, last);
    return true;
  };
}

export function boxesMeet(a: LabelBox, b: LabelBox, gap: number): boolean {
  return a.x0 - gap < b.x1 && a.x1 + gap > b.x0 && a.y0 - gap < b.y1 && a.y1 + gap > b.y0;
}

/** Where a strait's or an exchange's name may go, as its baseline below the
 *  mark: under the 22pt glyph first, then over it. */
const MARK_LABEL_DY = [20, -14] as const;
/**
 * Every slot a mark's name may take, as its first baseline's offset from the
 * mark, in the order they are tried: clear under the glyph, clear over it,
 * then tucked close (`MARK_LABEL_DY`). One list for the packer and for the
 * markets' layout, which keeps a slot free for each market it sets apart.
 */
export const MARK_LABEL_SLOTS = [32, -24, ...MARK_LABEL_DY] as const;
/** The clear space a mark's name keeps from every label placed before it. */
export const MARK_LABEL_GAP = 2;
/** A label's box above and below its first baseline, for collisions. */
export const MARK_LABEL_ASCENT = 10;
export const MARK_LABEL_DESCENT = 3;

/** A name's first baseline and box in the slot `dy` from a mark at `y`,
 *  centred on `x`. Two lines where there is a move: over the mark, the block
 *  rises by its second line, so the line nearest the mark sits where a
 *  one-line label's did. */
export function markLabelAt(
  x: number,
  y: number,
  dy: number,
  width: number,
  depth: number,
): { baseline: number; box: LabelBox } {
  const baseline = y + dy - (dy < 0 ? depth : 0);
  return {
    baseline,
    box: {
      x0: x - width / 2,
      x1: x + width / 2,
      y0: baseline - MARK_LABEL_ASCENT,
      y1: baseline + depth + MARK_LABEL_DESCENT,
    },
  };
}

interface MarkRoom {
  top: number;
  bottom: number;
  taken: LabelBox[];
  counts: LabelBox[];
  glyphs: { x: number; y: number; r: number; ox: number; oy: number }[];
}

function blockedByLabel(box: LabelBox, others: LabelBox[]) {
  for (const other of others) {
    if (boxesMeet(box, other, MARK_LABEL_GAP)) return true;
  }
  return false;
}

function blockedByGlyph(box: LabelBox, glyphs: MarkRoom['glyphs'], self: { x: number; y: number }) {
  for (const g of glyphs) {
    const dx = Math.max(0, box.x0 - g.x, g.x - box.x1);
    if (dx >= g.r) continue;
    const dy = Math.max(0, box.y0 - g.y, g.y - box.y1);
    if (dx * dx + dy * dy >= g.r * g.r) continue;
    // A name can sit beside its own mark, including the offset traffic arrow.
    if (Math.abs(g.ox - self.x) < 1 && Math.abs(g.oy - self.y) < 1) continue;
    return true;
  }
  return false;
}

/** Check each slot once. A priority strait prefers a completely clear slot,
 * then one that displaces a count, then one that overlaps a glyph. */
export function chooseMarkLabel(
  room: MarkRoom,
  x: number,
  self: { x: number; y: number },
  width: number,
  depth: number,
  priority: boolean,
  kept?: number,
) {
  let overCount: ReturnType<typeof markLabelAt> | null = null;
  let overGlyph: ReturnType<typeof markLabelAt> | null = null;
  for (let i = kept === undefined ? 0 : -1; i < MARK_LABEL_SLOTS.length; i++) {
    const dy = i < 0 ? kept : MARK_LABEL_SLOTS[i];
    if (dy === undefined || (i >= 0 && dy === kept)) continue;
    const candidate = markLabelAt(x, self.y, dy, width, depth);
    const box = candidate.box;
    if (box.y0 < room.top || box.y1 > room.bottom || blockedByLabel(box, room.taken)) continue;
    const count = blockedByLabel(box, room.counts);
    if (count && (!priority || overCount)) continue;
    if (blockedByGlyph(box, room.glyphs, self)) {
      if (priority) overGlyph ??= candidate;
    } else if (count) {
      overCount = candidate;
    } else {
      return candidate;
    }
  }
  return overCount ?? overGlyph;
}

/** The farthest corner must clear the horizon as well as both chrome edges. */
export function labelFits(
  box: LabelBox,
  view: { width: number; top: number; bottom: number },
  cx: number,
  cy: number,
  radius: number,
) {
  if (box.x0 < 4 || box.x1 > view.width - 4 || box.y0 < view.top + 4 || box.y1 > view.bottom - 4)
    return false;
  const dx = Math.max(Math.abs(box.x0 - cx), Math.abs(box.x1 - cx));
  const dy = Math.max(Math.abs(box.y0 - cy), Math.abs(box.y1 - cy));
  return dx * dx + dy * dy <= radius * radius;
}
