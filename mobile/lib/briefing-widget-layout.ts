export function briefingFrame(
  width: number,
  height: number,
  fontScale: number,
  hasMarket: boolean,
  hasCover: boolean,
) {
  'widget';
  const scale = Math.max(1, Math.min(2, fontScale));
  // Give the native action its own row before allocating space elsewhere.
  const footer = Math.min(height, 48 + Math.ceil(12 * (scale - 1)));
  const available = Math.max(0, height - footer - 1);
  const wide = width >= 280 && scale < 1.9 && hasMarket && available >= 96 * scale;
  const heading = 10 + Math.ceil(37 * scale);
  const duration = heading + Math.ceil(40 * scale);
  const roomForArt = available - heading;
  const artwork = !wide && hasCover && roomForArt >= 24 ? Math.min(100, roomForArt) : 0;
  const body = available - artwork;
  return {
    wide,
    footer,
    artwork,
    body,
    showHeading: body >= heading,
    showDuration: !artwork && body >= duration,
  };
}
