"""Writes `public/basemap/relief-{2k,4k}.webp`: the slopes of the land, for the
map's relief (`public/islands/_map/relief.ts`).

Run by hand and checked in, like the glyphs and the sea floor:

    python3 scripts/build/relief.py SR_LR.tif

`SR_LR.tif` is Natural Earth's 1:10m shaded relief (public domain):
https://naciscdn.org/naturalearth/10m/raster/SR_LR.zip. Needs numpy and Pillow.

Its flat ground is one exact value, 206, and that is what the layer rests on.
Here it becomes 128, the grey that leaves the tone under it as it was, so the sea
and every plain are untouched and only a slope moves. The picture is the whole
world in Web Mercator, which is the square MapLibre's own tile 0/0/0 covers.
"""

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

Image.MAX_IMAGE_PIXELS = None

FLAT = 206
# How far a source value can fall below FLAT. One scale for both sides: which
# of light and shade speaks louder is the shader's to say.
SPAN = 152
SIZES = {"4k": 4096, "2k": 2048}
ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "basemap"

WIDTH = SIZES["4k"]
source = Image.open(sys.argv[1])
rows = source.height
slope = np.asarray(source.resize((WIDTH, rows), Image.BOX), np.float32) - FLAT

# Each Mercator row is the average of the source between its two latitudes, so
# a ridge near the equator, where the rows are thinned, is not dropped.
edge = np.arange(WIDTH + 1) / WIDTH
lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * edge))))
at = np.clip((90 - lat) / 180 * rows, 0, rows)
total = np.vstack([np.zeros((1, WIDTH)), np.cumsum(slope, 0, dtype=np.float64)])
i = np.minimum(at.astype(int), rows - 1)
part = (at - i)[:, None]
upto = total[i] * (1 - part) + total[i + 1] * part
world = (upto[1:] - upto[:-1]) / (at[1:] - at[:-1])[:, None]

# The source shades more than it lights: the Himalaya average 30 below flat, and
# drawn as they come Nepal lost 26% of its tone and Bhutan 40%, two and three
# steps of the ramp that says how many people live there. So each mountain pixel
# is measured against the mountains within about 30 km of it, and light and
# shade cancel over any country: Bhutan now keeps its tone to 4%, and a step is
# 13%. A radius of 5 kept it to 11%, 8 to 16%. Flat ground takes no part and
# stays flat.
RADIUS = 3


def spread(field):
    """Three running means each way, which is a Gaussian to the eye."""
    for axis in (0, 1) * 3:
        wide = np.concatenate([np.take(field, range(-RADIUS - 1, 0), axis), field, np.take(field, range(RADIUS), axis)], axis)
        run = np.cumsum(wide, axis, dtype=np.float64)
        n = run.shape[axis]
        width = 2 * RADIUS + 1
        field = (np.take(run, range(width, n), axis) - np.take(run, range(n - width), axis)) / width
    return field


steep = np.clip((np.abs(world) - 1) / 3, 0, 1)
around = spread(world * steep) / np.maximum(spread(steep), 1e-3)
world = world - around * steep

OUT.mkdir(parents=True, exist_ok=True)
for name, size in SIZES.items():
    n = WIDTH // size
    small = world.reshape(size, n, size, n).mean((1, 3))
    grey = np.clip(np.round(small / SPAN * 127 + 128), 0, 255).astype(np.uint8)
    path = OUT / f"relief-{name}.webp"
    Image.fromarray(grey).save(path, quality=62, method=6)
    print(path.name, path.stat().st_size // 1024, "KB")


def countries(size):
    """Each country's pixels in a Mercator square of this size."""
    topo = json.loads((ROOT / "shared" / "data" / "countries-50m.json").read_text())
    (sx, sy), (tx, ty) = topo["transform"]["scale"], topo["transform"]["translate"]
    arcs = []
    for arc in topo["arcs"]:
        steps = np.cumsum(np.asarray(arc, float), 0)
        lat = np.radians(np.clip(steps[:, 1] * sy + ty, -85.05, 85.05))
        x = (steps[:, 0] * sx + tx + 180) / 360 * size
        arcs.append(list(zip(x, (0.5 - np.log(np.tan(np.pi / 4 + lat / 2)) / (2 * np.pi)) * size)))
    for shape in topo["objects"]["countries"]["geometries"]:
        mask = Image.new("1", (size, size))
        polygons = [shape["arcs"]] if shape["type"] == "Polygon" else shape.get("arcs", [])
        for polygon in polygons:
            for hole, ring in enumerate(polygon):
                line = [p for i in ring for p in (arcs[i] if i >= 0 else arcs[~i][::-1])]
                ImageDraw.Draw(mask).polygon(line, fill=0 if hole else 1)
        yield shape["properties"]["name"], np.asarray(mask)


# The promise the layer makes: a country averages the tone its number gave it.
# `reliefFactor` in relief.ts at its deepest, against half a step of the ramp.
HALF_STEP = 0.065
DEEPEST = 2 * 1.35
s = (np.asarray(Image.open(OUT / "relief-2k.webp").convert("L"), float) - 128) / 255
factor = np.clip(1 + 2 * np.sign(s) * np.maximum(np.abs(s) - 0.014, 0) * DEEPEST, 0, 2)
moved = sorted((abs(factor[m].mean() - 1), name) for name, m in countries(SIZES["2k"]) if m.sum() > 25)
print("moved most:", ", ".join(f"{name} {by:.1%}" for by, name in moved[:-5:-1]))
if moved[-1][0] > HALF_STEP:
    sys.exit(f"{moved[-1][1]} would be drawn half a step off its number")
