#!/usr/bin/env node
// Run npm run icons to export the launchers from the Icon Composer vector.
// android-icon-monochrome.png is also bundled in the widgets and notifications.
// Keep its larger framing independent of launcher masks.
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const assets = resolve(root, 'assets');
const mark = readFileSync(resolve(assets, 'Zuhd.icon/Assets/Z.svg'));
const { android } = JSON.parse(readFileSync(resolve(root, 'app.json'), 'utf8')).expo;
const background = android.adaptiveIcon.backgroundColor;

// The Z occupies 640 of 1024 units in the vector. A 44 dp square has a
// 62.23 dp diagonal, leaving all three corners inside the 66 dp safe circle.
const side = 1024;
const scaled = 2 * Math.round((side * (44 / 108)) / (2 * (640 / side)));
const inset = (side - scaled) / 2;
await sharp(mark)
  .resize(scaled, scaled)
  .extend({ top: inset, bottom: inset, left: inset, right: inset, background: '#00000000' })
  .png()
  .toFile(resolve(root, android.adaptiveIcon.foregroundImage));

// Expo's square fallback also supplies the briefing player artwork.
const tile = sharp(mark).flatten({ background });
await tile.clone().png().toFile(resolve(assets, 'icon.png'));
const play = resolve(root, 'store/google');
mkdirSync(play, { recursive: true });
await tile.resize(512).ensureAlpha().png().toFile(resolve(play, 'play-icon-512.png'));
