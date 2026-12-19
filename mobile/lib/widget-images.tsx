import { Directory, File } from 'expo-file-system';
import { widgetsDirectory } from 'expo-widgets';
import { Circle, Group, Path, Skia } from 'react-native-skia';
import { bakeSprite } from '../components/globe/sprite-bake';
import { DARK_COLORS, LIGHT_COLORS } from '../constants/theme';
import { sparkPoints } from './cards/spark';
import type { Edition, WidgetFace } from './daily-widget';
import { DAY_MS } from './time';

// Only retain metadata for successfully decoded, app-owned files. The
// widget queue serializes publication, validation and erasure.
const validated = new Map<string, { size: number; modified: number }>();
const MAX_VALIDATED = 32;

export async function validWidgetImage(file: File) {
  try {
    const { exists, size, modificationTime: modified } = file.info();
    const known = validated.get(file.uri);
    if (exists && known && known.size === size && known.modified === modified) return true;
    validated.delete(file.uri);
    if (!exists || !size || size > 1_048_576) return false;
    const data = Skia.Data.fromBytes(await file.bytes());
    const encoded = Skia.Image.MakeFromEncoded(data);
    if (!encoded) return false;
    try {
      const raster = await encoded.makeRasterImage();
      if (raster !== encoded) raster.dispose();
      if (modified && modified > 0) {
        if (validated.size >= MAX_VALIDATED) validated.clear();
        validated.set(file.uri, { size, modified });
      }
      return true;
    } finally {
      encoded.dispose();
    }
  } catch {
    validated.delete(file.uri);
    return false;
  }
}

export function publishWidgetImage(file: File, bytes: Uint8Array) {
  const part = new File(file.parentDirectory, `${file.name}.part`);
  part.writeSync(bytes);
  part.moveSync(file, { overwrite: true });
  validated.delete(file.uri);
}
// Cleanup is best effort. A listing or deletion failure must never drop
// a valid image from the snapshot that is about to be published.
const lastSweep = new Map<string, number>();
export function pruneWidgetImages(
  dir: Directory,
  family: 'close' | 'briefing' | 'news',
  keep: Set<string>,
) {
  const now = Date.now();
  const previous = lastSweep.get(family);
  if (previous !== undefined && now >= previous && now - previous < DAY_MS) return;
  const prefix = { close: 'close-', briefing: 'briefing-globe-', news: 'news-seal-' }[family];
  const obsolete = { close: null, briefing: 'briefing-orbit-', news: 'news-map-' }[family];
  const cutoff = now - (family === 'news' ? 30 : 8) * DAY_MS;
  try {
    for (const file of dir.list()) {
      if (!(file instanceof File) || keep.has(file.uri)) continue;
      if (!obsolete || !file.name.startsWith(obsolete)) {
        if (!file.name.startsWith(prefix)) continue;
        const modified = file.lastModified;
        if (!modified || modified >= cutoff) continue;
      }
      validated.delete(file.uri);
      file.delete();
    }
    lastSweep.set(family, now);
  } catch {
    // Retry on the next pass.
  }
}

export async function widgetImages(edition: Edition): Promise<Partial<WidgetFace>> {
  if (!widgetsDirectory) return {};
  const assets: Partial<WidgetFace> = {};
  const c = edition.close,
    obs = c?.observations;
  if (!c || !obs?.[0]) return assets;
  const dir = new Directory(widgetsDirectory);
  dir.create({ idempotent: true, intermediates: true });
  const first = obs[0].value;
  let points: ReturnType<typeof sparkPoints> | undefined;
  const chart = () =>
    sparkPoints(
      {
        days: obs.map((p) => Date.parse(p.date) / 86400000),
        values: obs.map((p) => (p.value / first - 1) * 100),
      },
      279,
      126,
      7,
    );
  const down = c.value < first;
  for (const [key, color] of [
    ['chartLight', down ? LIGHT_COLORS.toneUnfavorableText : LIGHT_COLORS.toneFavorableText],
    ['chartDark', down ? DARK_COLORS.toneUnfavorableText : DARK_COLORS.toneFavorableText],
    ['chartMono', DARK_COLORS.accent],
  ] as const) {
    const file = new File(dir, `close-${c.sourceRevision}-${key}.png`);
    if (!(await validWidgetImage(file))) {
      points ??= chart();
      const last = points.at(-1);
      if (!last) continue;
      const path = points.map((point, i) => `${i ? 'L' : 'M'}${point.x} ${point.y}`).join(' ');
      const image = await bakeSprite(
        <Group>
          <Path
            path={path}
            color={color}
            style="stroke"
            strokeWidth={4}
            strokeJoin="round"
            strokeCap="round"
          />
          <Circle cx={last.x} cy={last.y} r={5} color={color} />
        </Group>,
        { width: 279, height: 126 },
      );
      if (!image) continue;
      try {
        publishWidgetImage(file, await image.encodeToBytes());
      } finally {
        image.dispose();
      }
    }
    assets[key] = file.uri;
  }
  pruneWidgetImages(
    dir,
    'close',
    new Set(Object.values(assets).filter((value): value is string => typeof value === 'string')),
  );
  return assets;
}
export function removeWidgetImages() {
  validated.clear();
  lastSweep.clear();
  if (!widgetsDirectory) return;
  const dir = new Directory(widgetsDirectory);
  if (dir.exists)
    for (const f of dir.list())
      if (
        f instanceof File &&
        /^(close-|briefing-orbit-|briefing-globe-|news-map-|news-seal-)/.test(f.name)
      )
        f.delete();
}
