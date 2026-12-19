#!/usr/bin/env node
// Draws the locator globe the widget gallery and the Android picker show
// before the app has baked one. Keep the recipe in step with
// lib/news-widget-images.tsx, which draws the same seal with Skia on the device.
//   node scripts/generate-widget-art.mjs [longitude latitude [output.png [ink]]]
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { geoGraticule10, geoOrthographic, geoPath } from 'd3-geo';
import sharp from 'sharp';
import { feature } from 'topojson-client';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const topology = JSON.parse(
  readFileSync(resolve(root, '../shared/data/countries-110m.json'), 'utf8'),
);
const countries = feature(topology, topology.objects.countries);
const [
  longitude = 39.8,
  latitude = 21.4,
  output = 'assets/widget/sample-seal.png',
  tone = '255,255,255',
] = process.argv.slice(2);
const SIZE = 320;
const CENTER = SIZE / 2;
const RADIUS = CENTER - 6;
const ink = (alpha) => `rgba(${tone},${alpha})`;
const path = geoPath(
  geoOrthographic()
    .rotate([-Math.round(longitude), -Math.round(latitude), 0])
    .clipAngle(90)
    .translate([CENTER, CENTER])
    .scale(RADIUS),
);
const earth = `<circle cx="${CENTER}" cy="${CENTER}" r="${RADIUS}" fill="${ink(0.07)}"/>
    <path d="${path(geoGraticule10())}" fill="none" stroke="${ink(0.1)}" stroke-width="1.25"/>
    <path d="${path(countries)}" fill="${ink(0.4)}"/>
    <circle cx="${CENTER}" cy="${CENTER}" r="${RADIUS}" fill="none" stroke="${ink(0.34)}" stroke-width="2"/>`;
const canvas = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}">`;
if (output === 'assets/widget/sample-seal.png')
  await sharp(Buffer.from(`${canvas}${earth}</svg>`))
    .png()
    .toFile(resolve(root, 'assets/widget/widget-earth.png'));
const svg = `${canvas}
  <defs><mask id="ring"><rect width="${SIZE}" height="${SIZE}" fill="white"/><circle cx="${CENTER}" cy="${CENTER}" r="24" fill="black"/></mask></defs>
  <g mask="url(#ring)">
    ${earth}
  </g>
  <circle cx="${CENTER}" cy="${CENTER}" r="22.5" fill="none" stroke="${ink(0.9)}" stroke-width="2.5"/>
  <circle cx="${CENTER}" cy="${CENTER}" r="10" fill="${ink(1)}"/>
</svg>`;
await sharp(Buffer.from(svg)).png().toFile(resolve(root, output));

// The Daily briefing's globe, with a sample day's news as dots. Keep it in
// step with briefingGlobe in lib/news-widget-images.tsx.
const GLOBE = 480;
const MIDDLE = GLOBE / 2;
const REACH = MIDDLE - 8;
const projection = geoOrthographic()
  .rotate([-40, -25, 0])
  .clipAngle(90)
  .translate([MIDDLE, MIDDLE])
  .scale(REACH);
const draw = geoPath(projection);
const dots = [
  [46.7, 24.7],
  [31.2, 30],
  [29, 41],
  [0, 51.5],
  [36.8, -1.3],
  [67, 24.9],
  [77.2, 28.6],
  [37.6, 55.8],
  [3.4, 6.5],
].map((place) => projection(place));
const globe = `<svg xmlns="http://www.w3.org/2000/svg" width="${GLOBE}" height="${GLOBE}">
  <defs><mask id="dots"><rect width="${GLOBE}" height="${GLOBE}" fill="white"/>${dots
    .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="13" fill="black"/>`)
    .join('')}</mask></defs>
  <g mask="url(#dots)">
    <circle cx="${MIDDLE}" cy="${MIDDLE}" r="${REACH}" fill="${ink(0.07)}"/>
    <path d="${draw(geoGraticule10())}" fill="none" stroke="${ink(0.1)}" stroke-width="1.5"/>
    <path d="${draw(countries)}" fill="${ink(0.36)}"/>
    <circle cx="${MIDDLE}" cy="${MIDDLE}" r="${REACH}" fill="none" stroke="${ink(0.34)}" stroke-width="2.5"/>
  </g>
  ${dots.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="8.5" fill="${ink(1)}"/>`).join('')}
</svg>`;
if (output === 'assets/widget/sample-seal.png')
  await sharp(Buffer.from(globe)).png().toFile(resolve(root, 'assets/widget/sample-globe.png'));
