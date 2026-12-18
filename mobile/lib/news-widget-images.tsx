import { geoDistance, geoGraticule10, geoOrthographic, geoPath } from 'd3-geo';
import { Directory, File } from 'expo-file-system';
import { widgetsDirectory } from 'expo-widgets';
import { Circle, Group, Path } from 'react-native-skia';
import { countries } from '../components/globe/shared';
import { bakeSprite } from '../components/globe/sprite-bake';
import { globePlaces, type NewsWidgetProps } from './news-widget';
import { publishWidgetImage, validWidgetImage } from './widget-images';

const SIZE = 320;
const CENTER = SIZE / 2;
const RADIUS = CENTER - 6;
/** A city returns to the news. The native refresh finds its seal by name. */
const RETENTION = 30 * 86_400_000;
const grid = geoGraticule10();
// One ink at several strengths. The widget tints the whole image with its
// title colour, so the same file serves light, dark and a tinted Home Screen.
const ink = (alpha: number) => `rgba(255,255,255,${alpha})`;

/** The native decoders compose the same name from a story's place. */
export function sealName(place: readonly [number, number]) {
  return `news-seal-v1-${Math.round(place[0])}-${Math.round(place[1])}.png`;
}

async function saveSeal(directory: Directory, place: readonly [number, number]) {
  const file = new File(directory, sealName(place));
  if (await validWidgetImage(file)) return file.uri;
  const path = geoPath(
    geoOrthographic()
      .rotate([-Math.round(place[0]), -Math.round(place[1]), 0])
      .clipAngle(90)
      .translate([CENTER, CENTER])
      .scale(RADIUS),
  );
  const land = path(countries);
  const graticule = path(grid);
  if (!land || !graticule) return;
  const image = await bakeSprite(
    <Group>
      <Circle cx={CENTER} cy={CENTER} r={RADIUS} color={ink(0.07)} />
      <Path path={graticule} style="stroke" strokeWidth={1.25} color={ink(0.1)} />
      <Path path={land} color={ink(0.4)} />
      <Circle cx={CENTER} cy={CENTER} r={RADIUS} style="stroke" strokeWidth={2} color={ink(0.34)} />
      <Circle cx={CENTER} cy={CENTER} r={24} blendMode="clear" color="black" />
      <Circle cx={CENTER} cy={CENTER} r={22.5} style="stroke" strokeWidth={2.5} color={ink(0.9)} />
      <Circle cx={CENTER} cy={CENTER} r={10} color={ink(1)} />
    </Group>,
    { width: SIZE, height: SIZE },
  );
  if (!image) return;
  try {
    publishWidgetImage(file, await image.encodeToBytes());
    return file.uri;
  } finally {
    image.dispose();
  }
}

export async function newsWidgetImages(props: NewsWidgetProps) {
  if (!widgetsDirectory) return props;
  const directory = new Directory(widgetsDirectory);
  directory.create({ idempotent: true, intermediates: true });
  const keep = new Set<string>();
  for (const rows of Object.values(props.stories ?? {})) {
    const lead = rows?.[0];
    if (!lead?.place) continue;
    try {
      lead.art = await saveSeal(directory, lead.place);
      if (lead.art) keep.add(lead.art);
    } catch {
      // Stories still work when their illustration can't be drawn or written.
    }
  }
  for (const file of directory.list()) {
    if (!(file instanceof File) || keep.has(file.uri)) continue;
    // The dark square maps of the earlier design have no reader left.
    if (file.name.startsWith('news-map-')) file.delete();
    else if (
      file.name.startsWith('news-seal-') &&
      file.lastModified &&
      file.lastModified < Date.now() - RETENTION
    )
      file.delete();
  }
  return props;
}

const GLOBE = 480;
const MIDDLE = GLOBE / 2;
const REACH = MIDDLE - 8;
/** As far round the globe as a dot still reads: short of the limb. */
const VISIBLE = (78 * Math.PI) / 180;

/**
 * The Daily briefing's globe: the day's news as dots on one face of the
 * Earth, turned to the side where most of it happened. An alpha mask, like
 * the locator globe, so the widget inks it for its own theme.
 */
export async function briefingGlobe(news?: NewsWidgetProps) {
  if (!widgetsDirectory) return;
  const places = globePlaces(news);
  const lead = places[0];
  if (!lead) return;
  const facing = (center: readonly [number, number]) =>
    places.filter((place) => geoDistance([...center], [...place]) < VISIBLE);
  let busiest = lead;
  for (const place of places) if (facing(place).length > facing(busiest).length) busiest = place;
  // Turn the globe to the middle of that side's stories, and keep it upright:
  // a view from over a pole reads as a different planet.
  let x = 0;
  let y = 0;
  let z = 0;
  for (const [longitude, latitude] of facing(busiest)) {
    const lambda = (longitude * Math.PI) / 180;
    const phi = (latitude * Math.PI) / 180;
    x += Math.cos(phi) * Math.cos(lambda);
    y += Math.cos(phi) * Math.sin(lambda);
    z += Math.sin(phi);
  }
  const middle = [
    Math.round((Math.atan2(y, x) * 180) / Math.PI),
    Math.round((Math.atan2(z, Math.hypot(x, y)) * 180) / Math.PI),
  ] as const;
  const center =
    Math.hypot(x, y, z) > 0.2
      ? ([middle[0], Math.max(-20, Math.min(30, middle[1]))] as const)
      : busiest;
  const projection = geoOrthographic()
    .rotate([-center[0], -center[1], 0])
    .clipAngle(90)
    .translate([MIDDLE, MIDDLE])
    .scale(REACH);
  // Stories from one city, or from neighbours, share a dot: two that touch
  // read as a smudge.
  const points: [number, number][] = [];
  for (const place of facing(center)) {
    const point = projection([...place]);
    if (point && points.every((other) => Math.hypot(other[0] - point[0], other[1] - point[1]) > 30))
      points.push([Math.round(point[0]), Math.round(point[1])]);
  }
  const directory = new Directory(widgetsDirectory);
  directory.create({ idempotent: true, intermediates: true });
  const file = new File(
    directory,
    `briefing-globe-v1-${[center, ...points].map((point) => point.join('_')).join('-')}.png`,
  );
  for (const other of directory.list())
    if (
      other instanceof File &&
      other.uri !== file.uri &&
      // Timeline entries age out after seven days. The photograph has no reader left.
      (other.name.startsWith('briefing-orbit-') ||
        (other.name.startsWith('briefing-globe-') &&
          other.lastModified &&
          other.lastModified < Date.now() - 8 * 86_400_000))
    )
      other.delete();
  if (await validWidgetImage(file)) return file.uri;
  const path = geoPath(projection);
  const land = path(countries);
  const graticule = path(grid);
  if (!land || !graticule) return;
  const image = await bakeSprite(
    <Group>
      <Circle cx={MIDDLE} cy={MIDDLE} r={REACH} color={ink(0.07)} />
      <Path path={graticule} style="stroke" strokeWidth={1.5} color={ink(0.1)} />
      <Path path={land} color={ink(0.36)} />
      <Circle
        cx={MIDDLE}
        cy={MIDDLE}
        r={REACH}
        style="stroke"
        strokeWidth={2.5}
        color={ink(0.34)}
      />
      {points.map(([x, y]) => (
        <Circle key={`${x}-${y}`} cx={x} cy={y} r={13} blendMode="clear" color="black" />
      ))}
      {points.map(([x, y]) => (
        <Circle key={`${x}-${y}`} cx={x} cy={y} r={8.5} color={ink(1)} />
      ))}
    </Group>,
    { width: GLOBE, height: GLOBE },
  );
  if (!image) return;
  try {
    publishWidgetImage(file, await image.encodeToBytes());
    return file.uri;
  } finally {
    image.dispose();
  }
}
