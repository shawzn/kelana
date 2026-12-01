#!/usr/bin/env node
'use strict';
/**
 * Pre-downloads keyless ArcGIS Canvas Surabaya map tiles (light + dark, base + labels)
 * into server/data/tiles/arcgis/ so KELANA renders 100% offline during local tests/demos.
 *
 * Usage: node tools/prefetch-tiles.js [--light-only] [--max-zoom=15]
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const TILES_DIR = path.join(ROOT, 'server', 'data', 'tiles', 'arcgis');

const args = process.argv.slice(2);
const styles = args.includes('--light-only')
  ? ['light', 'light-ref']
  : ['light', 'light-ref', 'dark', 'dark-ref'];
const maxRouteZoom = Number((args.find((a) => a.startsWith('--max-zoom=')) || '').split('=')[1]) || 15;

const SERVICES = {
  light: 'Canvas/World_Light_Gray_Base',
  'light-ref': 'Canvas/World_Light_Gray_Reference',
  dark: 'Canvas/World_Dark_Gray_Base',
  'dark-ref': 'Canvas/World_Dark_Gray_Reference',
};

// Surabaya bounding box (padded slightly for widescreen zoom 12 viewports)
const BBOX = { minLat: -7.38, maxLat: -7.17, minLon: 112.56, maxLon: 112.86 };

function latLonToTile(lat, lon, z) {
  const n = 2 ** z;
  const x = Math.floor(((lon + 180) / 360) * n);
  const rad = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n);
  return [x, y];
}

function collectTiles() {
  const keys = new Set();
  // Full Surabaya coverage from zoom 11 to maxRouteZoom (default 15) so zooming anywhere offline never shows empty grid tiles
  const maxFullZ = Math.min(15, maxRouteZoom);
  for (let z = 11; z <= maxFullZ; z++) {
    const pad = z <= 12 ? 1 : 0;
    const [x1, y1] = latLonToTile(BBOX.maxLat, BBOX.minLon, z);
    const [x2, y2] = latLonToTile(BBOX.minLat, BBOX.maxLon, z);
    for (let x = x1 - pad; x <= x2 + pad; x++) {
      for (let y = y1 - pad; y <= y2 + pad; y++) keys.add(`${z}/${x}/${y}`);
    }
  }
  return Array.from(keys);
}

async function downloadTile(style, key) {
  const [z, x, y] = key.split('/');
  const out = path.join(TILES_DIR, style, z, x, `${y}.tile`);
  if (fs.existsSync(out) && fs.statSync(out).size > 200) return 'cached';
  const url = `https://server.arcgisonline.com/ArcGIS/rest/services/${SERVICES[style]}/MapServer/tile/${z}/${y}/${x}`;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10000);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'KELANA-PBL-StudentProject/1.0' },
      signal: ctrl.signal,
    });
    clearTimeout(t);
    if (!res.ok) return 'fail';
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 100) return 'fail';
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, buf);
    return 'ok';
  } catch {
    clearTimeout(t);
    return 'fail';
  }
}

async function main() {
  const tiles = collectTiles();
  const jobs = [];
  for (const st of styles) for (const k of tiles) jobs.push([st, k]);
  console.log(`[TILES] Preparing ${jobs.length} ArcGIS tiles (${styles.join(', ')}) -> ${TILES_DIR}`);

  let idx = 0, ok = 0, cached = 0, fail = 0;
  const CONCURRENCY = 8;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (idx < jobs.length) {
      const [st, k] = jobs[idx++];
      const res = await downloadTile(st, k);
      if (res === 'ok') ok++;
      else if (res === 'cached') cached++;
      else fail++;
    }
  }));
  console.log(`[TILES] Done: ${ok} downloaded, ${cached} already cached, ${fail} failed.`);
}

main();
