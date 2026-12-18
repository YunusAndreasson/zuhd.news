/**
 * Where everything in a Daily briefing widget goes, for one exact size.
 * Both platforms draw from this, so a size never clips: the action row is
 * reserved first, then the edition, the market close, the newest headlines
 * and the cover take what is left, in that order.
 */
export function briefingFrame(
  width: number,
  height: number,
  fontScale: number,
  hasMarket: boolean,
  hasCover: boolean,
  headlines = 0,
) {
  'widget';
  const scale = Math.max(1, Math.min(2, fontScale));
  // Source Sans sets a line at 1.326 of its size.
  const line = (size: number) => Math.ceil(size * scale * 1.326);
  // Give the native action its own row before allocating space elsewhere.
  const footer = Math.min(height, 48 + Math.ceil(12 * (scale - 1)));
  const available = Math.max(0, height - footer - 1);
  const compact = width < 235;
  const inset = compact ? 14 : 16;
  const top = 14;
  const kicker = line(11.5);
  const gap = compact ? 2 : 6;
  const heroSize = compact || height < 260 ? 22 : 24;
  // The edition, from most to least generous: weekday over date, one dated
  // line, the widget's name over the date, the name alone.
  const full = top + kicker + gap + line(heroSize) + line(15);
  const levels = [full, top + kicker + gap + line(20), top + line(15) + line(13), top + line(15)];
  let level = levels.findIndex((needed) => needed <= available);
  if (level < 0) level = 3;
  const edition = levels[level] ?? full;
  const calm = scale <= 1.45;
  const art = hasCover && level < 2 && calm;
  const marketHeight = line(12) + line(26);
  const inner = width - 2 * inset;
  let row = line(15) + 8;
  let market = false;
  let stacked = false;
  let rich = false;
  let thumb = 0;
  let rows = 0;
  // The cover is the edition's own, set into the paper like a record sleeve:
  // beside the date where the widget is wide, over it where it is narrow.
  if (compact) {
    const spare = available - edition;
    if (art && level === 0 && spare >= 50) thumb = Math.min(96, inner, spare - 10);
    else if (art && top + 50 + kicker + gap + line(20) <= available) {
      thumb = 40;
      level = 1;
    }
  } else {
    const lockup = top + kicker + gap + marketHeight;
    market = hasMarket && scale < 1.9 && lockup <= available;
    const stack = full + (market ? 12 + marketHeight : 0);
    // Beside the cover the words keep at least this much of the line.
    const widest = inner - 12 - 150;
    if (level === 0 && stack + 8 <= available) {
      stacked = true;
      // Headlines under their own section and age where there is room, on one
      // line each where there is not, and as a pair or more or not at all.
      const kickered = kicker + 2 + line(15) + 12;
      let list = 0;
      if (calm)
        for (let count = Math.min(3, headlines); count >= 2 && !rows; count--)
          for (const kind of [1, 0]) {
            const tall = kind ? kickered : row;
            const head = kind ? 21 : 25 + kicker;
            if (!rows && stack + head + count * tall + 8 <= available) {
              rows = count;
              rich = kind === 1;
              list = head + count * tall;
              row = tall;
            }
          }
      // What is left goes between the headlines, a little at most, then to the cover.
      let left = available - stack - list - 8;
      if (rows) {
        const ease = Math.max(0, Math.min(10, Math.floor(left / rows)));
        row += ease;
        left -= ease * rows;
      }
      // Alone with the date, the cover takes the height and keeps even margins.
      const alone = !rows && !market;
      if (art && widest >= 48)
        thumb = Math.min(
          rows ? 144 : 104 + (alone ? 96 : 0),
          widest,
          full - top + left - (alone ? 6 : 0),
        );
    } else {
      const room = available - top;
      if (art && (width >= 300 || !market) && widest >= 48 && room >= 62)
        thumb = Math.min(104, widest, room - 14);
    }
  }
  return {
    compact,
    inset,
    top,
    gap,
    footer,
    body: available,
    thumb,
    level,
    market,
    stacked,
    rows,
    row,
    rich,
    kicker,
    heroSize,
    marketHeight,
  };
}
