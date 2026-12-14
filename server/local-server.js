#!/usr/bin/env node
'use strict';
/**
 * KELANA Node.js Backend Server (HTTP Portal + MQTT Spatial/Trust Engine + Simulator Orchestrator)
 * Serves `server/node-red/public` on http://0.0.0.0:1880, connects to Mosquitto TCP 1883,
 * and optionally dual-writes incident history to InfluxDB v2 when INFLUX_TOKEN is set.
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { spawn } = require('node:child_process');
const { createRequire } = require('node:module');

const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'server', 'node-red', 'public');
const SCENARIOS_PATH = path.join(ROOT, 'server', 'scenarios.json');
const SIM_SCRIPT = path.join(ROOT, 'tools', 'simulator', 'sim.js');
const ROUTES_PATH = path.join(ROOT, 'tools', 'simulator', 'routes.json');
const DATA_DIR = path.join(ROOT, 'server', 'data');
const CUSTOM_ROUTES_PATH = path.join(DATA_DIR, 'custom-routes.json');
const DELETED_ROUTES_PATH = path.join(DATA_DIR, 'deleted-routes.json');
const GEOCODE_CACHE_PATH = path.join(DATA_DIR, 'geocode-cache.json');
const TILES_DIR = path.join(DATA_DIR, 'tiles', 'arcgis');
const HISTORY_FILE = path.join(DATA_DIR, 'history.jsonl');

// Load mqtt from simulator's node_modules (no duplicate installs needed)
const simRequire = createRequire(path.join(ROOT, 'tools', 'simulator', 'package.json'));
const mqtt = simRequire('mqtt');

const HTTP_PORT = Number(process.env.PORT || 1880);
const MQTT_URL = process.env.KELANA_MQTT_URL || 'mqtt://127.0.0.1:1883';
const ADMIN_USER = process.env.ADMIN_USER || 'admin';
const ADMIN_PASS = process.env.ADMIN_PASS || 'kelana2026';
const DEVICE_API_KEY = process.env.DEVICE_API_KEY || 'kelana-dev-2026';
const INFLUX_URL = (process.env.INFLUX_URL || 'http://127.0.0.1:8086').replace(/\/$/, '');
const INFLUX_ORG = process.env.INFLUX_ORG || 'kelana';
const INFLUX_BUCKET = process.env.INFLUX_BUCKET || 'kelana_incidents';
const INFLUX_TOKEN = process.env.INFLUX_TOKEN || '';

// ---------- Runtime tunable config ----------
const runtimeConfig = {
  alert: {
    nearRadiusM: 400,
    nearConeDeg: 35,
    earlyRadiusM: 400,
    earlyConeDeg: 25,
    earlyTypes: ['MACET', 'GENANGAN', 'HUJAN'],
    sameDirTolDeg: 50,
    maxCrossTrackM: 75,
    routeAware: true,
    heartbeatMs: 15000,
  },
  aggregation: {
    mergeRadiusM: 50,
    clearRadiusM: 450,
    clearVotes: 2,
    confirmThreshold: 2.0,
    weights: { device: 1.0, sim: 1.0, web: 0.5, rainBonus: 0.5 },
  },
  ttl: {
    scale: 0.05,
    minutes: { MACET: 20, HUJAN: 30, HALANGAN: 45, GENANGAN: 60 },
  },
};

// ---------- In-memory state + local JSONL history ----------
fs.mkdirSync(DATA_DIR, { recursive: true });
const devices = new Map();       // devId -> device object
const hazards = new Map();       // hid -> hazard object
const lastAlertSent = new Map(); // devId -> { state, hid, ts }
const history = [];              // chronological records for stats/history/heatmap
const sseClients = new Set();    // active EventSource clients for instant UI push
let sseTimer = null;
let nextHidNum = 1;
let activeScenarioId = '';
let activeRouteId = '';
let activeTracks = [];
let simProc = null;

function buildSseStatePayload() {
  return `data: ${JSON.stringify({
    hazards: serializeHazards(),
    devices: Array.from(devices.values()),
    route_preview: buildRouteStatusPreview(),
  })}\n\n`;
}

function pushSseNow() {
  sseTimer = null;
  if (sseClients.size === 0) return;
  const payload = buildSseStatePayload();
  for (const res of sseClients) {
    try { res.write(payload); } catch { sseClients.delete(res); }
  }
}
function broadcastState(immediate = false) {
  if (sseClients.size === 0) return;
  if (immediate) {
    if (sseTimer) { clearTimeout(sseTimer); sseTimer = null; }
    pushSseNow();
    return;
  }
  if (!sseTimer) sseTimer = setTimeout(pushSseNow, 200);
}

if (fs.existsSync(HISTORY_FILE)) {
  const lines = fs.readFileSync(HISTORY_FILE, 'utf8').split(/\r?\n/).filter(Boolean);
  for (const l of lines.slice(-600)) {
    try { history.push(JSON.parse(l)); } catch {}
  }
}

function escInfluxTag(v) {
  return String(v == null || v === '' ? 'unknown' : v).trim().replace(/([ ,=])/g, '\\$1');
}
function escInfluxStr(v) {
  return '"' + String(v == null ? '' : v).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}
function writeInfluxIncident(rec) {
  if (!INFLUX_TOKEN) return;
  const ts = Number.isFinite(Date.parse(rec.time)) ? Date.parse(rec.time) : Date.now();
  const cor = rec.corridor || 'Surabaya';
  const line =
    `road_incidents,category=${escInfluxTag(rec.category)},status=${escInfluxTag(rec.status)},` +
    `corridor=${escInfluxTag(cor)},reporter_id=${escInfluxTag(rec.reporter_id)},is_sim=${rec.is_sim ? 'true' : 'false'} ` +
    `lat=${Number(rec.lat || 0)},lon=${Number(rec.lon || 0)},heading=${Math.round(Number(rec.heading || 0))}i,` +
    `speed_kmh=${Number(rec.speed_kmh || 0)},rain_detected=${Boolean(rec.rain_detected)},` +
    `trust_pct=${Math.round(Number(rec.trust_pct || 0))}i,address=${escInfluxStr(rec.address || cor)} ${ts}`;
  const url = `${INFLUX_URL}/api/v2/write?org=${encodeURIComponent(INFLUX_ORG)}&bucket=${encodeURIComponent(INFLUX_BUCKET)}&precision=ms`;
  fetch(url, {
    method: 'POST',
    headers: { Authorization: `Token ${INFLUX_TOKEN}`, 'Content-Type': 'text/plain; charset=utf-8' },
    body: line,
  }).catch(() => {});
}

function appendHistory(rec) {
  history.unshift(rec);
  if (history.length > 1000) history.length = 1000;
  fs.appendFile(HISTORY_FILE, JSON.stringify(rec) + '\n', () => {});
  writeInfluxIncident(rec);
}

// ---------- Geo helpers ----------
const RAD = Math.PI / 180;
function haversineM(lat1, lon1, lat2, lon2) {
  const dLat = (lat2 - lat1) * RAD;
  const dLon = (lon2 - lon1) * RAD;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371000 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
function bearingDeg(lat1, lon1, lat2, lon2) {
  const dLon = (lon2 - lon1) * RAD;
  const y = Math.sin(dLon) * Math.cos(lat2 * RAD);
  const x = Math.cos(lat1 * RAD) * Math.sin(lat2 * RAD) - Math.sin(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.cos(dLon);
  return ((Math.atan2(y, x) / RAD) + 360) % 360;
}
function angleDiff(a, b) {
  let d = ((b - a + 540) % 360) - 180;
  return Math.abs(d);
}
function normalizeType(raw) {
  const t = String(raw || '').toUpperCase().trim();
  if (t === 'INSIDEN' || t === 'KECELAKAAN' || t === 'POHON_TUMBANG') return 'HALANGAN';
  if (['HALANGAN', 'MACET', 'GENANGAN', 'HUJAN', 'CLEAR', 'TEST'].includes(t)) return t;
  return null;
}
function corridorOf(lat, lon) {
  if (lon < 112.715 && lat >= -7.300) return 'Surabaya Barat';
  if (lat > -7.246) return 'Surabaya Utara';
  if (lon >= 112.755) return 'Surabaya Timur';
  if (lat < -7.282) return 'Surabaya Selatan';
  return 'Surabaya Pusat';
}

// ---------- MQTT client ----------
const mqttClient = mqtt.connect(MQTT_URL, {
  clientId: `kelana-local-server-${process.pid}`,
  reconnectPeriod: 2000,
});

mqttClient.on('connect', () => {
  console.log(`[MQTT] Connected to ${MQTT_URL}`);
  mqttClient.subscribe(['kelana/v1/dev/+/status', 'kelana/v1/dev/+/pos', 'kelana/v1/dev/+/report'], { qos: 1 });
  // Kill any orphaned simulator processes left from previous server runs
  mqttClient.publish('kelana/v1/sim/control', JSON.stringify({ stop: true, ts: Date.now() }), { qos: 1 });
});
mqttClient.on('error', (err) => console.error(`[MQTT] Error: ${err.message}`));

function publishAlert(devId, payloadObj, force = false) {
  const now = Date.now();
  const prev = lastAlertSent.get(devId);
  const changed = !prev || prev.state !== payloadObj.state || prev.hid !== payloadObj.hid ||
    prev.dist !== payloadObj.dist || prev.turn !== payloadObj.turn || prev.rleds !== payloadObj.rleds || prev.dev_seg !== payloadObj.dev_seg;
  const hbDue = !prev || (now - prev.ts) >= runtimeConfig.alert.heartbeatMs;
  const dev = devices.get(devId);
  if (dev) dev.last_alert = { ...payloadObj, ts: now };
  if (!force && !changed && !hbDue) return;
  lastAlertSent.set(devId, { state: payloadObj.state, hid: payloadObj.hid, dist: payloadObj.dist, turn: payloadObj.turn, rleds: payloadObj.rleds, dev_seg: payloadObj.dev_seg, ts: now });
  mqttClient.publish(`kelana/v1/dev/${devId}/alert`, JSON.stringify(payloadObj), { qos: 1 });
}

const HAZ_SEV = { CLEAR: 0, HUJAN: 1, GENANGAN: 2, MACET: 3, HALANGAN: 4 };
const HAZ_CHAR = { CLEAR: '.', HUJAN: 'R', GENANGAN: 'G', MACET: 'M', HALANGAN: 'H' };

function projectOntoPolyline(pts, lat, lon) {
  if (!Array.isArray(pts) || pts.length < 2) return null;
  let best = null;
  let cumM = 0;
  const cosLat = Math.max(0.1, Math.cos(lat * RAD));
  for (let i = 1; i < pts.length; i++) {
    const [la1, lo1] = pts[i - 1], [la2, lo2] = pts[i];
    const segLen = haversineM(la1, lo1, la2, lo2);
    const dx = (lo2 - lo1) * 111320 * cosLat;
    const dy = (la2 - la1) * 111320;
    const px = (lon - lo1) * 111320 * cosLat;
    const py = (lat - la1) * 111320;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0.01 ? Math.max(0, Math.min(1, (px * dx + py * dy) / len2)) : 0;
    const projLat = la1 + (la2 - la1) * t;
    const projLon = lo1 + (lo2 - lo1) * t;
    const crossM = haversineM(lat, lon, projLat, projLon);
    if (!best || crossM < best.crossM) {
      best = {
        distAlongM: cumM + segLen * t,
        crossM,
        segHdg: Math.round(bearingDeg(la1, lo1, la2, lo2)),
      };
    }
    cumM += segLen;
  }
  if (best) best.totalM = Math.max(1, cumM);
  return best;
}

function extractSubPolyline(pts, fromM, toM) {
  if (!Array.isArray(pts) || pts.length < 2) return [];
  const startM = Math.max(0, fromM);
  const endM = Math.max(startM, toM);
  const out = [];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const p1 = pts[i - 1], p2 = pts[i];
    const seg = haversineM(p1[0], p1[1], p2[0], p2[1]);
    const segEnd = acc + seg;
    if (segEnd >= startM && acc <= endM && seg > 0.1) {
      if (out.length === 0) {
        const t0 = Math.max(0, Math.min(1, (startM - acc) / seg));
        out.push([Number((p1[0] + (p2[0] - p1[0]) * t0).toFixed(6)), Number((p1[1] + (p2[1] - p1[1]) * t0).toFixed(6))]);
      }
      if (segEnd >= endM) {
        const t1 = Math.max(0, Math.min(1, (endM - acc) / seg));
        out.push([Number((p1[0] + (p2[0] - p1[0]) * t1).toFixed(6)), Number((p1[1] + (p2[1] - p1[1]) * t1).toFixed(6))]);
        break;
      } else {
        out.push([p2[0], p2[1]]);
      }
    }
    acc = segEnd;
  }
  return out;
}

function getActiveFavoriteTrack() {
  if (!activeRouteId || activeRouteId === '__all__') {
    if (activeTracks.length === 1 && activeTracks[0]?.length >= 2) {
      return { id: activeRouteId || 'active', name: 'Rute Aktif', pts: activeTracks[0] };
    }
    return null;
  }
  const routes = loadRoutesFile();
  const r = routes[activeRouteId];
  if (r && Array.isArray(r.waypoints) && r.waypoints.length >= 2) {
    return { id: activeRouteId, name: r.name || activeRouteId, pts: r.waypoints };
  }
  return null;
}

function computeSignedTurn(curHdg, targetHdg) {
  if (curHdg === null || targetHdg === null) return 'LURUS';
  const delta = ((targetHdg - curHdg + 540) % 360) - 180;
  if (delta > 28) return 'KANAN';
  if (delta < -28) return 'KIRI';
  return 'LURUS';
}

function buildRouteStatusPreview() {
  const trk = getActiveFavoriteTrack();
  if (!trk) return null;
  const routeAware = runtimeConfig.alert.routeAware !== false;
  const now = Date.now();
  const pts = trk.pts;
  const totalM = Math.max(1, calcPathKm(pts) * 1000);
  const segTypes = Array(8).fill('CLEAR');
  const alertSegments = [];
  const nearR = runtimeConfig.alert.nearRadiusM || 400;

  for (const h of hazards.values()) {
    if (h.state === 'RESOLVED' || h.state === 'EXPIRED' || h.expires_at <= now) continue;
    const hp = projectOntoPolyline(pts, h.lat, h.lon);
    if (!hp || hp.crossM > 85) continue;
    const segIdx = Math.max(0, Math.min(7, Math.floor((hp.distAlongM / hp.totalM) * 8)));
    if ((HAZ_SEV[h.type] || 0) > (HAZ_SEV[segTypes[segIdx]] || 0)) segTypes[segIdx] = h.type;
    if (routeAware) {
      const sub = extractSubPolyline(pts, Math.max(0, hp.distAlongM - nearR), hp.distAlongM);
      if (sub.length >= 2) alertSegments.push({ hid: h.hid, type: h.type, seg: segIdx + 1, pts: sub });
    }
  }

  // Pick primary online device (prefer physical ESP32, else sim-01) for handle-bar LED preview
  const onlineDevs = Array.from(devices.values()).filter((d) => d.online && typeof d.last_lat === 'number');
  const focusDev = onlineDevs.find((d) => !d.id.startsWith('sim-')) || onlineDevs.find((d) => d.id === 'sim-01') || onlineDevs[0] || null;
  let devSeg = 0, devAlert = null, devId = null;
  if (focusDev) {
    devId = focusDev.id;
    const dp = projectOntoPolyline(pts, focusDev.last_lat, focusDev.last_lon);
    if (dp && dp.crossM <= 150) devSeg = Math.max(1, Math.min(8, Math.floor((dp.distAlongM / dp.totalM) * 8) + 1));
    devAlert = focusDev.last_alert || null;
  }

  return {
    routeId: trk.id,
    routeName: trk.name,
    routeAware,
    totalKm: Number((totalM / 1000).toFixed(2)),
    rleds: segTypes.map((t) => HAZ_CHAR[t] || '.').join(''),
    segTypes,
    devId,
    devSeg,
    devAlert,
    alertSegments,
  };
}

function evaluateAlertForDevice(dev) {
  if (!dev || !dev.online || dev.fix === false || typeof dev.last_lat !== 'number') return;
  const now = Date.now();
  if (dev.demo_alert_until && now < dev.demo_alert_until) return;
  const a = runtimeConfig.alert;
  let best = null;
  let mode = 'FREE';
  let turn = 'LURUS';
  let rleds = '';
  let devSeg = 0;

  // 1. Verified Commuter Mode (Route-Aware): if enabled and device is traveling forward along active route
  const fav = a.routeAware !== false ? getActiveFavoriteTrack() : null;
  if (fav) {
    const dp = projectOntoPolyline(fav.pts, dev.last_lat, dev.last_lon);
    const movingForwardOnRoute = dp && dp.crossM <= 120 && (dev.last_hdg === null || angleDiff(dev.last_hdg, dp.segHdg) <= 75);
    if (movingForwardOnRoute) {
      mode = 'ROUTE';
      devSeg = Math.max(1, Math.min(8, Math.floor((dp.distAlongM / dp.totalM) * 8) + 1));
      const segTypes = Array(8).fill('CLEAR');

      for (const h of hazards.values()) {
        if (h.state === 'RESOLVED' || h.state === 'EXPIRED' || h.expires_at <= now) continue;
        const hp = projectOntoPolyline(fav.pts, h.lat, h.lon);
        if (!hp || hp.crossM > 85) continue;

        // Populate whole-route 8-LED segment map identically to the Web 8-LED preview
        const segIdx = Math.max(0, Math.min(7, Math.floor((hp.distAlongM / hp.totalM) * 8)));
        if ((HAZ_SEV[h.type] || 0) > (HAZ_SEV[segTypes[segIdx]] || 0)) segTypes[segIdx] = h.type;

        const aheadM = hp.distAlongM - dp.distAlongM;
        if (aheadM < -20) continue; // already passed behind rider (do not trigger alert/buzzer)

        // Check immediate / early alert distance ALONG the route (follows 90-degree corners!)
        const allowEarly = a.earlyRadiusM > a.nearRadiusM && a.earlyTypes.includes(h.type);
        const maxR = allowEarly ? a.earlyRadiusM : a.nearRadiusM;
        if (aheadM <= maxR) {
          const dAhead = Math.max(0, aheadM);
          if (!best || dAhead < best.dist) {
            const curHdg = dev.last_hdg !== null ? dev.last_hdg : dp.segHdg;
            best = { h, dist: dAhead, seg: segIdx + 1, turn: computeSignedTurn(curHdg, hp.segHdg) };
          }
        }
      }
      rleds = segTypes.map((t) => HAZ_CHAR[t] || '.').join('');
      if (best) turn = best.turn;
    }
  }

  // 2. Free-Riding Fallback: directional cross-track corridor (prevents side-street false alarms)
  if (mode === 'FREE') {
    for (const h of hazards.values()) {
      if (h.state === 'RESOLVED' || h.state === 'EXPIRED' || h.expires_at <= now) continue;
      const dist = haversineM(dev.last_lat, dev.last_lon, h.lat, h.lon);
      const allowEarly = a.earlyRadiusM > a.nearRadiusM && a.earlyTypes.includes(h.type);
      const maxR = allowEarly ? a.earlyRadiusM : a.nearRadiusM;
      if (dist > maxR) continue;

      if (dev.last_hdg !== null && h.hdg !== null && angleDiff(dev.last_hdg, h.hdg) > a.sameDirTolDeg) continue;
      if (dist >= 1 && dev.last_hdg !== null) {
        const cone = dist <= a.nearRadiusM ? a.nearConeDeg : a.earlyConeDeg;
        const brg = bearingDeg(dev.last_lat, dev.last_lon, h.lat, h.lon);
        if (angleDiff(dev.last_hdg, brg) > cone) continue;
        if (h.hdg !== null && a.maxCrossTrackM > 0) {
          const offAxisDeg = angleDiff(brg, h.hdg);
          const crossTrackM = dist * Math.sin(offAxisDeg * RAD);
          if (crossTrackM > a.maxCrossTrackM) continue;
        }
      }
      if (!best || dist < best.dist) best = { h, dist, seg: 0, turn: 'LURUS' };
    }
  }

  if (best) {
    publishAlert(dev.id, {
      v: 1,
      state: best.h.state,
      hid: best.h.hid,
      type: best.h.type,
      dist: Math.round(best.dist),
      age_s: Math.round((now - best.h.created_at) / 1000),
      n: best.h.voters.size,
      mode,
      turn,
      seg: best.seg || 0,
      dev_seg: devSeg,
      rleds,
    });
  } else {
    publishAlert(dev.id, {
      v: 1,
      state: 'CLEAR',
      hid: null,
      type: null,
      dist: null,
      age_s: null,
      n: 0,
      mode,
      turn: 'LURUS',
      seg: 0,
      dev_seg: devSeg,
      rleds,
    });
  }
}

function handleReport(devId, obj, source = 'device', skipEval = false) {
  const now = Date.now();
  const type = normalizeType(obj.type);
  if (!type) return { ok: false, error: 'invalid type' };

  // Always send ack for MQTT reports so ESP32 `test rtt` works
  if (typeof obj.seq === 'number') {
    mqttClient.publish(`kelana/v1/dev/${devId}/ack`, JSON.stringify({ v: 1, seq: obj.seq, rcv: now }), { qos: 0 });
  }
  if (type === 'TEST') return { ok: true, test: true };

  const lat = Number(obj.lat), lon = Number(obj.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return { ok: false, error: 'invalid lat/lon' };
  const hdg = (obj.hdg === null || obj.hdg === undefined || Number.isNaN(Number(obj.hdg))) ? null : Number(obj.hdg);
  const spd = Number(obj.spd || 0);
  const rain = Boolean(obj.rain);
  const isVirtualSim = devId.startsWith('sim-');
  const isSim = isVirtualSim;

  if (type === 'CLEAR') {
    let cleared = 0;
    const neededClearVotes = isVirtualSim ? runtimeConfig.aggregation.clearVotes : 1;
    const activeAlertHid = devices.get(devId)?.last_alert?.hid || '';
    const clearRad = Math.max(runtimeConfig.aggregation.clearRadiusM || 450, runtimeConfig.alert.nearRadiusM || 400);
    for (const h of hazards.values()) {
      if (h.state === 'RESOLVED' || h.state === 'EXPIRED') continue;
      const matchActive = activeAlertHid && h.hid === activeAlertHid;
      const inRange = haversineM(lat, lon, h.lat, h.lon) <= clearRad;
      if (matchActive || inRange) {
        h.clearVoters.add(devId);
        if (h.clearVoters.size >= neededClearVotes) {
          h.state = 'RESOLVED';
          h.updated_at = now;
          cleared++;
        }
      }
    }
    appendHistory({
      time: new Date(now).toISOString(), category: 'CLEAR', status: 'CLEARED', trust_pct: 0,
      lat, lon, corridor: corridorOf(lat, lon), reporter_id: devId, is_sim: isSim, speed_kmh: spd, rain_detected: rain,
    });
    if (cleared > 0) {
      for (const d of devices.values()) evaluateAlertForDevice(d);
      broadcastState(true);
    }
    return { ok: true, cleared };
  }

  // Merge into existing nearby same-type hazard (<= 50m & same direction)
  const agg = runtimeConfig.aggregation;
  const ttlMin = runtimeConfig.ttl.minutes[type] || 30;
  const ttlMs = Math.max(15000, ttlMin * 60 * 1000 * runtimeConfig.ttl.scale);

  let target = null;
  for (const h of hazards.values()) {
    if (h.state === 'RESOLVED' || h.state === 'EXPIRED' || h.expires_at <= now) continue;
    if (h.type !== type) continue;
    if (haversineM(lat, lon, h.lat, h.lon) > agg.mergeRadiusM) continue;
    if (hdg !== null && h.hdg !== null && angleDiff(hdg, h.hdg) > runtimeConfig.alert.sameDirTolDeg) continue;
    target = h;
    break;
  }

  const baseW = source === 'web' ? agg.weights.web : (isSim ? agg.weights.sim : agg.weights.device);
  const bonus = (rain && (type === 'HUJAN' || type === 'GENANGAN')) ? agg.weights.rainBonus : 0;

  if (!target) {
    const hid = `h_${String(nextHidNum++).padStart(5, '0')}`;
    const score = baseW + bonus;
    const state = score >= agg.confirmThreshold ? 'CONFIRMED' : 'PENDING';
    target = {
      hid, id: hid, type, lat, lon, hdg, state,
      score, trust_pct: state === 'CONFIRMED' ? 100 : 50,
      voters: new Set([devId]), clearVoters: new Set(),
      reporter_id: devId, last_reporter: devId, rain_sensor: rain,
      sim: isSim, created_at: now, updated_at: now, expires_at: now + ttlMs,
    };
    hazards.set(hid, target);
  } else {
    if (!target.voters.has(devId)) {
      target.voters.add(devId);
      target.score += baseW + bonus;
      const n = target.voters.size;
      target.lat = (target.lat * (n - 1) + lat) / n;
      target.lon = (target.lon * (n - 1) + lon) / n;
    }
    if (rain) target.rain_sensor = true;
    target.last_reporter = devId;
    target.updated_at = now;
    target.expires_at = now + ttlMs;
    if (target.score >= agg.confirmThreshold) {
      target.state = 'CONFIRMED';
      target.trust_pct = 100;
    }
  }

  appendHistory({
    time: new Date(now).toISOString(), category: target.type, status: target.state,
    trust_pct: target.trust_pct, lat: target.lat, lon: target.lon, corridor: corridorOf(target.lat, target.lon),
    reporter_id: devId, is_sim: isSim, speed_kmh: spd, rain_detected: rain,
  });

  if (!skipEval) {
    for (const d of devices.values()) evaluateAlertForDevice(d);
    broadcastState(true);
  }
  return { ok: true, hid: target.hid, state: target.state, score: target.score };
}

mqttClient.on('message', (topic, payload) => {
  const m = /^kelana\/v1\/dev\/([^/]+)\/(status|pos|report)$/.exec(topic);
  if (!m || !payload || payload.length === 0) return;
  let obj;
  try { obj = JSON.parse(payload.toString('utf8')); } catch { return; }
  const [, devId, kind] = m;
  const now = Date.now();

  if (kind === 'status') {
    const isVirtual = devId.startsWith('sim-');
    const prev = devices.get(devId) || { id: devId, sim: isVirtual, sim_mode: isVirtual };
    devices.set(devId, {
      ...prev,
      id: devId,
      online: Boolean(obj.online),
      rssi: obj.rssi ?? prev.rssi ?? null,
      fw: obj.fw ?? prev.fw ?? null,
      q: obj.q ?? 0,
      dropped: obj.dropped ?? 0,
      sat: obj.sat ?? 0,
      sim: isVirtual,
      sim_mode: obj.sim !== undefined ? Boolean(obj.sim) : prev.sim_mode,
      last_seen: now,
    });
    broadcastState(false);
  } else if (kind === 'pos') {
    const isVirtual = devId.startsWith('sim-');
    const prev = devices.get(devId) || { id: devId, online: true, sim: isVirtual, sim_mode: isVirtual };
    const spd = Number(obj.spd || 0);
    const rawHdg = (obj.hdg === null || obj.hdg === undefined || spd < 7) ? null : Number(obj.hdg);
    const dev = {
      ...prev,
      id: devId,
      online: true,
      last_lat: Number(obj.lat),
      last_lon: Number(obj.lon),
      last_hdg: rawHdg,
      last_spd: spd,
      fix: obj.fix !== false,
      sim: isVirtual,
      sim_mode: obj.sim !== undefined ? Boolean(obj.sim) : prev.sim_mode,
      last_seen: now,
    };
    devices.set(devId, dev);
    maybeAdvancePhysicalWindow(dev);
    evaluateAlertForDevice(dev);
    broadcastState(false);
  } else if (kind === 'report') {
    handleReport(devId, obj, 'device');
  }
});

// TTL sweeper + stale device check every 5s
setInterval(() => {
  const now = Date.now();
  for (const h of hazards.values()) {
    if (h.state !== 'RESOLVED' && h.state !== 'EXPIRED' && h.expires_at <= now) {
      h.state = 'EXPIRED';
    }
  }
}, 5000);

let scenarioTimers = [];
function clearScenarioTimers() {
  for (const t of scenarioTimers) clearTimeout(t);
  scenarioTimers = [];
}

let routesCache = null;
function loadBaseRoutes() {
  try { return JSON.parse(fs.readFileSync(ROUTES_PATH, 'utf8')); } catch { return {}; }
}
function loadCustomRoutes() {
  try { return fs.existsSync(CUSTOM_ROUTES_PATH) ? JSON.parse(fs.readFileSync(CUSTOM_ROUTES_PATH, 'utf8')) : {}; } catch { return {}; }
}
function loadDeletedRoutes() {
  try {
    const arr = fs.existsSync(DELETED_ROUTES_PATH) ? JSON.parse(fs.readFileSync(DELETED_ROUTES_PATH, 'utf8')) : [];
    return Array.isArray(arr) ? arr : [];
  } catch { return []; }
}
function saveDeletedRoutes(arr) {
  routesCache = null;
  fs.writeFileSync(DELETED_ROUTES_PATH, JSON.stringify([...new Set(arr)], null, 2) + '\n', 'utf8');
}
function loadRoutesFile() {
  if (routesCache) return routesCache;
  const base = loadBaseRoutes();
  const custom = loadCustomRoutes();
  const deleted = new Set(loadDeletedRoutes());
  const merged = {};
  for (const [k, v] of Object.entries(base)) {
    if (!deleted.has(k)) merged[k] = { ...v, builtin: true };
  }
  for (const [k, v] of Object.entries(custom)) merged[k] = { ...v, builtin: false };
  routesCache = merged;
  return merged;
}
function saveCustomRoutes(customObj) {
  routesCache = null;
  fs.writeFileSync(CUSTOM_ROUTES_PATH, JSON.stringify(customObj, null, 2) + '\n', 'utf8');
}
function calcPathKm(pts) {
  let m = 0;
  for (let i = 1; i < pts.length; i++) m += haversineM(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
  return Number((m / 1000).toFixed(2));
}
function downsamplePts(pts, maxN = 18) {
  if (!Array.isArray(pts) || pts.length <= maxN) return pts || [];
  const out = [pts[0]];
  const step = (pts.length - 1) / (maxN - 1);
  for (let i = 1; i < maxN - 1; i++) out.push(pts[Math.round(i * step)]);
  out.push(pts[pts.length - 1]);
  return out;
}
function samplePointAtDist(pts, targetM) {
  if (!Array.isArray(pts) || pts.length < 2) return { lat: -7.2758, lon: 112.7937, hdg: 180 };
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const seg = haversineM(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
    if (acc + seg >= targetM || i === pts.length - 1) {
      const t = seg > 0.1 ? Math.max(0, Math.min(1, (targetM - acc) / seg)) : 0;
      const lat = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t;
      const lon = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t;
      const hdg = Math.round(bearingDeg(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]));
      return { lat: Number(lat.toFixed(6)), lon: Number(lon.toFixed(6)), hdg };
    }
    acc += seg;
  }
  return { lat: pts[0][0], lon: pts[0][1], hdg: 0 };
}
function getPhysicalDevices() {
  const online = Array.from(devices.values()).filter((d) => !d.id.startsWith('sim-') && d.online).map((d) => d.id).sort();
  if (online.length) return online;
  const known = Array.from(devices.values()).filter((d) => !d.id.startsWith('sim-')).map((d) => d.id).sort();
  return known.length ? known : ['kl-b1c6a0'];
}
const physicalRouteWindows = new Map(); // devId -> { trackName, pts, speedKmh, windowEndM, totalM, lastAdvanceMs }

function perpDistM(p, a, b) {
  const cosLat = Math.max(0.1, Math.cos(a[0] * RAD));
  const ax = a[1] * 111320 * cosLat, ay = a[0] * 111320;
  const bx = b[1] * 111320 * cosLat, by = b[0] * 111320;
  const px = p[1] * 111320 * cosLat, py = p[0] * 111320;
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0.01 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
function simplifyPolylineMax(pts, maxN = 22) {
  if (!Array.isArray(pts) || pts.length <= 2) return pts || [];
  const roundPt = (p) => [Number(Number(p[0]).toFixed(5)), Number(Number(p[1]).toFixed(5))];
  if (pts.length <= maxN) return pts.map(roundPt);
  // Iteratively select the vertex with largest perpendicular deviation (exact corner preservation)
  const keep = new Set([0, pts.length - 1]);
  while (keep.size < maxN) {
    const sorted = Array.from(keep).sort((a, b) => a - b);
    let bestIdx = -1, bestDist = -1;
    for (let s = 0; s < sorted.length - 1; s++) {
      const i0 = sorted[s], i1 = sorted[s + 1];
      for (let k = i0 + 1; k < i1; k++) {
        const d = perpDistM(pts[k], pts[i0], pts[i1]);
        if (d > bestDist) { bestDist = d; bestIdx = k; }
      }
    }
    if (bestIdx === -1 || bestDist < 1.5) break;
    keep.add(bestIdx);
  }
  return Array.from(keep).sort((a, b) => a - b).map((i) => roundPt(pts[i]));
}
function slicePolylineWindow(pts, startM, windowM = 3800) {
  const totalM = Math.max(1, calcPathKm(pts) * 1000);
  const sM = Math.max(0, Math.min(Math.max(0, totalM - 80), Number(startM) || 0));
  const eM = Math.min(totalM, sM + windowM);
  const out = [];
  let acc = 0;
  const interp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  for (let i = 1; i < pts.length; i++) {
    const seg = haversineM(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
    const nextAcc = acc + seg;
    if (out.length === 0 && nextAcc >= sM) {
      const t = seg > 0.1 ? Math.max(0, Math.min(1, (sM - acc) / seg)) : 0;
      out.push(interp(pts[i - 1], pts[i], t));
    }
    if (out.length > 0 && nextAcc < eM) {
      out.push(pts[i]);
    }
    if (out.length > 0 && nextAcc >= eM) {
      const t = seg > 0.1 ? Math.max(0, Math.min(1, (eM - acc) / seg)) : 1;
      out.push(interp(pts[i - 1], pts[i], t));
      break;
    }
    acc = nextAcc;
  }
  if (out.length < 2) return { slicePts: pts.slice(-2), windowStartM: sM, windowEndM: totalM, totalM };
  return { slicePts: out, windowStartM: sM, windowEndM: eM, totalM };
}
function sendPhysicalCmd(devId, trackName, pts, speedKmh = 24, startM = 0) {
  const { slicePts, windowStartM, windowEndM, totalM } = slicePolylineWindow(pts, startM, 3800);
  const compact = simplifyPolylineMax(slicePts, 22);
  const fitsWholeRoute = windowStartM <= 5 && windowEndM >= totalM - 5;
  if (!fitsWholeRoute) {
    physicalRouteWindows.set(devId, { trackName, pts, speedKmh, windowEndM, totalM, lastAdvanceMs: Date.now() });
  } else {
    physicalRouteWindows.delete(devId);
  }
  const dev = devices.get(devId);
  if (dev && compact.length >= 1) {
    dev.online = true;
    dev.sim_mode = true;
    dev.fix = true;
    dev.last_lat = compact[0][0];
    dev.last_lon = compact[0][1];
    dev.last_spd = speedKmh;
    dev.last_seen = Date.now();
  }
  mqttClient.publish(`kelana/v1/dev/${devId}/cmd`, JSON.stringify({
    v: 1, sim: true, track: trackName, speed_kmh: speedKmh, start_m: 0, loop: fitsWholeRoute, pts: compact,
  }), { qos: 1 });
  return compact[0] || null;
}
function maybeAdvancePhysicalWindow(dev) {
  if (!dev || !dev.online || !dev.sim_mode || typeof dev.last_lat !== 'number') return;
  const win = physicalRouteWindows.get(dev.id);
  if (!win) return;
  const now = Date.now();
  if (now - win.lastAdvanceMs < 4000) return;
  const proj = projectOntoPolyline(win.pts, dev.last_lat, dev.last_lon);
  if (!proj) return;
  if (proj.distAlongM >= win.windowEndM - 300) {
    const nextStartM = win.windowEndM >= win.totalM - 50 ? 0 : Math.max(0, proj.distAlongM - 20);
    sendPhysicalCmd(dev.id, win.trackName, win.pts, dev.last_spd > 2 ? dev.last_spd : win.speedKmh, nextStartM);
  }
}
function clearSimulatedHazards() {
  const now = Date.now();
  let removed = 0;
  for (const h of hazards.values()) {
    if (h.sim && h.state !== 'RESOLVED' && h.state !== 'EXPIRED') {
      h.state = 'RESOLVED';
      h.updated_at = now;
      removed++;
    }
  }
  if (removed > 0) for (const d of devices.values()) evaluateAlertForDevice(d);
  return removed;
}

// ---------- Cached OSM Reverse Geocoder (respects 1 req/s Nominatim policy) ----------
const geocodeCache = new Map();
try {
  if (fs.existsSync(GEOCODE_CACHE_PATH)) {
    const saved = JSON.parse(fs.readFileSync(GEOCODE_CACHE_PATH, 'utf8'));
    for (const [k, v] of Object.entries(saved || {})) geocodeCache.set(k, v);
  }
} catch {}
let lastNominatimMs = 0;
let nominatimQueue = Promise.resolve();
let geocodeOfflineUntil = 0;
let tileOfflineUntil = 0;
let tileFailStreak = 0;

function saveGeocodeCache() {
  try {
    const obj = Object.fromEntries(Array.from(geocodeCache.entries()).slice(-500));
    fs.writeFile(GEOCODE_CACHE_PATH, JSON.stringify(obj, null, 2), () => {});
  } catch {}
}

function reverseGeocodeStreet(lat, lon) {
  const key = `${Number(lat).toFixed(4)},${Number(lon).toFixed(4)}`;
  if (geocodeCache.has(key)) return Promise.resolve(geocodeCache.get(key));
  if (Date.now() < geocodeOfflineUntil) return Promise.resolve(null);
  const task = nominatimQueue.then(async () => {
    if (geocodeCache.has(key)) return geocodeCache.get(key);
    if (Date.now() < geocodeOfflineUntil) return null;
    const waitMs = Math.max(0, 1100 - (Date.now() - lastNominatimMs));
    if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
    lastNominatimMs = Date.now();
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&zoom=17&accept-language=id`;
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 3000);
      const res = await fetch(url, {
        headers: { 'User-Agent': 'KELANA-PBL-StudentProject/1.0 (https://github.com/adammoi/kelana)' },
        signal: ctrl.signal,
      });
      clearTimeout(t);
      if (!res.ok) return null;
      const d = await res.json();
      const a = d?.address || {};
      const road = a.road || a.pedestrian || a.residential || a.neighbourhood || a.suburb || '';
      const area = a.suburb || a.village || a.city_district || '';
      const wil = corridorOf(lat, lon);
      const parts = [road, area && area !== road ? area : '', wil].filter(Boolean);
      const label = parts.length ? parts.join(', ') : null;
      if (label) {
        geocodeCache.set(key, label);
        saveGeocodeCache();
      }
      return label;
    } catch {
      geocodeOfflineUntil = Date.now() + 15000;
      return null;
    }
  });
  nominatimQueue = task.catch(() => {});
  return task;
}

// ---------- Simulator process helpers ----------
let simRunSeq = 0;
function startSimulator(count = 8, routeIds = [], extraFlags = []) {
  stopSimulator(true);
  const runId = `run_${Date.now()}_${++simRunSeq}`;
  const simArgs = [SIM_SCRIPT, 'crowd', '--broker', MQTT_URL, '--count', String(count), '--run-id', runId];
  if (Array.isArray(routeIds) && routeIds.length > 0) {
    simArgs.push('--routes', routeIds.join(','));
  }
  if (Array.isArray(extraFlags) && extraFlags.length) simArgs.push(...extraFlags);
  const proc = spawn(process.execPath, simArgs, {
    cwd: path.dirname(SIM_SCRIPT),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  simProc = proc;
  proc.stdout.on('data', (d) => process.stdout.write(`[SIM] ${d}`));
  proc.stderr.on('data', (d) => process.stderr.write(`[SIM-ERR] ${d}`));
  proc.on('exit', () => { if (simProc === proc) simProc = null; });
}

function stopSimulator(clearSimHaz = true) {
  clearScenarioTimers();
  try {
    mqttClient.publish('kelana/v1/sim/control', JSON.stringify({ stop: true, ts: Date.now() }), { qos: 1 });
  } catch {}
  if (simProc) {
    try { simProc.kill('SIGTERM'); } catch {}
    simProc = null;
  }
  for (const [id, d] of devices.entries()) {
    if (d.sim && id.startsWith('sim-')) {
      d.online = false;
      d.last_alert = null;
    }
  }
  if (clearSimHaz) clearSimulatedHazards();
}
process.on('SIGINT', () => { stopSimulator(false); process.exit(0); });
process.on('SIGTERM', () => { stopSimulator(false); process.exit(0); });

// ---------- HTTP Helpers ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.mp4': 'video/mp4',
  '.ico': 'image/x-icon',
};

const staticGzipCache = new Map();
function sendCompressed(req, res, code, buf, headers = {}, cacheKey = '') {
  const acceptEnc = String(req?.headers?.['accept-encoding'] || '');
  if (buf.length >= 1024 && /\bgzip\b/i.test(acceptEnc)) {
    const cached = cacheKey ? staticGzipCache.get(cacheKey) : null;
    if (cached) {
      res.writeHead(code, { ...headers, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding', 'Content-Length': cached.length });
      return res.end(cached);
    }
    zlib.gzip(buf, (err, gz) => {
      if (err) {
        res.writeHead(code, { ...headers, 'Content-Length': buf.length });
        return res.end(buf);
      }
      if (cacheKey) {
        if (staticGzipCache.size > 64) staticGzipCache.clear();
        staticGzipCache.set(cacheKey, gz);
      }
      res.writeHead(code, { ...headers, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding', 'Content-Length': gz.length });
      res.end(gz);
    });
    return;
  }
  res.writeHead(code, { ...headers, 'Content-Length': buf.length });
  res.end(buf);
}

function sendJson(res, code, obj, req = null) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  sendCompressed(req, res, code, body, { 'Content-Type': 'application/json; charset=utf-8' });
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 262144) req.destroy(); });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); }
    });
  });
}

function parseRangeMs(r) {
  const map = { '1h': 3600e3, '6h': 6 * 3600e3, '12h': 12 * 3600e3, '24h': 24 * 3600e3, '7d': 7 * 86400e3, '30d': 30 * 86400e3, '90d': 90 * 86400e3, '365d': 365 * 86400e3 };
  return map[r] || 24 * 3600e3;
}

function serializeHazards() {
  const now = Date.now();
  return Array.from(hazards.values())
    .filter((h) => h.state !== 'RESOLVED' && h.state !== 'EXPIRED' && h.expires_at > now)
    .map((h) => ({
      hid: h.hid, id: h.hid, type: h.type, lat: h.lat, lon: h.lon, hdg: h.hdg,
      state: h.state, score: h.score, trust_pct: h.trust_pct,
      sources: h.voters.size, n: h.voters.size,
      reporter_id: h.reporter_id, last_reporter: h.last_reporter,
      rain_sensor: h.rain_sensor, sim: h.sim,
      created_at: h.created_at, updated_at: h.updated_at,
    }));
}

function serveStatic(req, res, pathname) {
  let rel = pathname === '/' ? '/index.html' : pathname;
  const full = path.resolve(PUBLIC_DIR, '.' + decodeURIComponent(rel));
  if (!full.startsWith(PUBLIC_DIR) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404);
    return res.end('Not Found');
  }
  const ext = path.extname(full).toLowerCase();
  const stat = fs.statSync(full);
  const ctype = MIME[ext] || 'application/octet-stream';

  if (req.headers.range && ext === '.mp4') {
    const [s, e] = req.headers.range.replace(/bytes=/, '').split('-');
    const start = parseInt(s, 10);
    const end = e ? parseInt(e, 10) : stat.size - 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${stat.size}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1,
      'Content-Type': ctype,
    });
    return fs.createReadStream(full, { start, end }).pipe(res);
  }
  const cacheCtl = (rel === '/index.html')
    ? 'no-cache'
    : (rel.startsWith('/vendor/') || rel.startsWith('/assets/') ? 'public, max-age=86400' : 'public, max-age=3600');
  const isCompressible = ['.html', '.js', '.css', '.svg', '.json'].includes(ext);
  if (isCompressible && stat.size >= 1024) {
    const cacheKey = `${full}:${stat.mtimeMs}`;
    fs.readFile(full, (err, buf) => {
      if (err) { res.writeHead(500); return res.end('Read Error'); }
      sendCompressed(req, res, 200, buf, { 'Content-Type': ctype, 'Cache-Control': cacheCtl }, cacheKey);
    });
    return;
  }
  res.writeHead(200, { 'Content-Type': ctype, 'Cache-Control': cacheCtl, 'Content-Length': stat.size });
  fs.createReadStream(full).pipe(res);
}

// ---------- HTTP Server ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const p = url.pathname;
  const method = req.method;

  const mTile = /^\/tiles\/(light|dark|light-ref|dark-ref)\/(\d{1,2})\/(\d+)\/(\d+)\.png$/.exec(p);
  if (method === 'GET' && mTile) {
    const [, style, z, x, y] = mTile;
    const zNum = Number(z);
    if (zNum > 18) { res.writeHead(400); return res.end(); }
    const tileFile = path.join(TILES_DIR, style, z, x, `${y}.tile`);
    try {
      const buf = await fs.promises.readFile(tileFile);
      const ctype = (buf[0] === 0xff && buf[1] === 0xd8) ? 'image/jpeg' : 'image/png';
      res.writeHead(200, { 'Content-Type': ctype, 'Cache-Control': 'public, max-age=604800', 'Content-Length': buf.length });
      return res.end(buf);
    } catch {}
    if (Date.now() >= tileOfflineUntil) {
      const arcgisService = {
        light: 'Canvas/World_Light_Gray_Base',
        'light-ref': 'Canvas/World_Light_Gray_Reference',
        dark: 'Canvas/World_Dark_Gray_Base',
        'dark-ref': 'Canvas/World_Dark_Gray_Reference',
      }[style];
      const upstream = `https://server.arcgisonline.com/ArcGIS/rest/services/${arcgisService}/MapServer/tile/${z}/${y}/${x}`;
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 2500);
        const r = await fetch(upstream, { headers: { 'User-Agent': 'KELANA-PBL-StudentProject/1.0' }, signal: ctrl.signal });
        clearTimeout(t);
        if (r.ok) {
          tileFailStreak = 0;
          const buf = Buffer.from(await r.arrayBuffer());
          const ctype = (buf[0] === 0xff && buf[1] === 0xd8) ? 'image/jpeg' : 'image/png';
          fs.mkdir(path.dirname(tileFile), { recursive: true }, () => { fs.writeFile(tileFile, buf, () => {}); });
          res.writeHead(200, { 'Content-Type': ctype, 'Cache-Control': 'public, max-age=604800', 'Content-Length': buf.length });
          return res.end(buf);
        }
      } catch {
        tileFailStreak++;
        if (tileFailStreak >= 3) tileOfflineUntil = Date.now() + 10000;
      }
    }
    if (style.endsWith('-ref')) {
      const emptySvg = '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"/>';
      res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' });
      return res.end(emptySvg);
    }
    const bg = style === 'dark' ? '#0e1726' : '#e4ebf3';
    const ln = style === 'dark' ? '#1e2d44' : '#cbd5e1';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="${bg}"/><path d="M0 0H256M0 64H256M0 128H256M0 192H256M0 0V256M64 0V256M128 0V256M192 0V256" stroke="${ln}" stroke-width="1"/></svg>`;
    res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' });
    return res.end(svg);
  }
  if (method === 'GET' && p === '/api/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
      Connection: 'keep-alive',
    });
    res.write(': connected\n\n');
    res.write(buildSseStatePayload());
    sseClients.add(res);
    const keepAlive = setInterval(() => {
      try { res.write(': ping\n\n'); } catch { clearInterval(keepAlive); sseClients.delete(res); }
    }, 20000);
    req.on('close', () => { clearInterval(keepAlive); sseClients.delete(res); });
    return;
  }
  if (method === 'GET' && p === '/api/hazards') {
    return sendJson(res, 200, { ok: true, hazards: serializeHazards(), route_preview: buildRouteStatusPreview() }, req);
  }
  if (method === 'GET' && p === '/api/geocode') {
    const lat = Number(url.searchParams.get('lat'));
    const lon = Number(url.searchParams.get('lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return sendJson(res, 400, { ok: false });
    const address = await reverseGeocodeStreet(lat, lon);
    return sendJson(res, 200, { ok: Boolean(address), address });
  }
  if (method === 'GET' && p === '/api/devices') {
    return sendJson(res, 200, { ok: true, devices: Array.from(devices.values()) }, req);
  }
  if (method === 'GET' && p === '/api/metrics') {
    const hs = serializeHazards();
    return sendJson(res, 200, { ok: true, metrics: { activeHazards: hs.length, devices: devices.size, history: history.length } });
  }
  if (method === 'POST' && p === '/api/admin/login') {
    const b = await readJsonBody(req);
    if (String(b.username || '').trim() === ADMIN_USER && String(b.password || '') === ADMIN_PASS) {
      return sendJson(res, 200, { ok: true, user: ADMIN_USER });
    }
    return sendJson(res, 401, { ok: false, error: 'Username atau password admin tidak sesuai' });
  }
  if ((method === 'GET' || method === 'PATCH') && p === '/api/admin/config') {
    if (method === 'PATCH') {
      const b = await readJsonBody(req);
      if (b.alert) Object.assign(runtimeConfig.alert, b.alert);
      if (b.aggregation) Object.assign(runtimeConfig.aggregation, b.aggregation);
      if (b.ttl) Object.assign(runtimeConfig.ttl, b.ttl);
      for (const d of devices.values()) evaluateAlertForDevice(d);
      broadcastState(true);
    }
    return sendJson(res, 200, { ok: true, config: runtimeConfig });
  }
  if (method === 'POST' && p === '/api/admin/hazards/inject') {
    const b = await readJsonBody(req);
    const lat = Number(b.lat), lon = Number(b.lon);
    const type = normalizeType(b.type || 'MACET') || 'MACET';
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return sendJson(res, 400, { ok: false, error: 'Koordinat tidak valid.' });
    }
    const fav = getActiveFavoriteTrack();
    const proj = fav ? projectOntoPolyline(fav.pts, lat, lon) : null;
    const hdg = proj && proj.crossM <= 120 ? proj.segHdg : (Number.isFinite(Number(b.hdg)) ? Number(b.hdg) : null);
    const r = handleReport('admin-uji', { type, lat, lon, hdg, spd: 3.0, rain: type === 'GENANGAN' || type === 'HUJAN', sim: true }, 'device', Boolean(b.confirm));
    if (b.confirm) {
      handleReport('admin-uji-2', { type, lat, lon, hdg, spd: 3.0, rain: type === 'GENANGAN' || type === 'HUJAN', sim: true }, 'device', false);
    }
    return sendJson(res, 200, { ok: true, ...r, hazards: serializeHazards(), route_preview: buildRouteStatusPreview() });
  }
  if (method === 'GET' && p === '/api/admin/simulator') {
    return sendJson(res, 200, { ok: true, running: Boolean(simProc), activeScenario: activeScenarioId, activeRouteId, activeTracks });
  }
  if (method === 'POST' && p === '/api/admin/simulator') {
    const b = await readJsonBody(req);
    if (b.action === 'start') startSimulator(10);
    else if (b.action === 'stop') { stopSimulator(true); activeTracks = []; activeScenarioId = ''; }
    return sendJson(res, 200, { ok: true, running: Boolean(simProc), activeTracks });
  }
  if (method === 'GET' && p === '/api/admin/routes') {
    return sendJson(res, 200, { ok: true, routes: loadRoutesFile(), deletedBuiltinCount: loadDeletedRoutes().length });
  }
  if (method === 'POST' && p === '/api/admin/routes/reset-defaults') {
    saveDeletedRoutes([]);
    return sendJson(res, 200, { ok: true, routes: loadRoutesFile(), deletedBuiltinCount: 0 });
  }
  if (method === 'POST' && p === '/api/admin/routes') {
    const b = await readJsonBody(req);
    const name = String(b.name || '').trim();
    const rawPts = Array.isArray(b.waypoints) ? b.waypoints : [];
    const waypoints = rawPts
      .map((pt) => [Number(pt[0]), Number(pt[1])])
      .filter((pt) => Number.isFinite(pt[0]) && Number.isFinite(pt[1]) && Math.abs(pt[0]) <= 90 && Math.abs(pt[1]) <= 180)
      .map(([la, lo]) => [Number(la.toFixed(6)), Number(lo.toFixed(6))]);
    if (!name || waypoints.length < 2) {
      return sendJson(res, 400, { ok: false, error: 'Nama rute dan minimal 2 titik koordinat wajib diisi.' });
    }
    const slugBase = String(b.id || name).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || `rute_${Date.now()}`;
    const custom = loadCustomRoutes();
    const mid = waypoints[Math.floor(waypoints.length / 2)];
    const routeObj = {
      name,
      wilayah: String(b.wilayah || corridorOf(mid[0], mid[1])).trim(),
      distance_km: Number(b.distance_km) > 0 ? Number(Number(b.distance_km).toFixed(2)) : calcPathKm(waypoints),
      waypoints,
    };
    custom[slugBase] = routeObj;
    saveCustomRoutes(custom);
    const del = loadDeletedRoutes().filter((x) => x !== slugBase);
    saveDeletedRoutes(del);
    return sendJson(res, 200, { ok: true, id: slugBase, route: routeObj, routes: loadRoutesFile(), deletedBuiltinCount: del.length });
  }
  const mRouteRun = /^\/api\/admin\/routes\/([^/]+)\/run$/.exec(p);
  if (method === 'POST' && mRouteRun) {
    const id = decodeURIComponent(mRouteRun[1]);
    const b = await readJsonBody(req);
    const routes = loadRoutesFile();
    if (id === '__all__') {
      const entries = Object.entries(routes).filter(([, r]) => Array.isArray(r.waypoints) && r.waypoints.length >= 2);
      const count = Math.max(2, Math.min(20, Number(b.count || Math.max(8, entries.length * 2))));
      startSimulator(count, entries.map(([k]) => k));
      activeScenarioId = 'custom:__all__';
      activeTracks = entries.map(([, r]) => r.waypoints);
      return sendJson(res, 200, { ok: true, running: Boolean(simProc), routeId: '__all__', label: `Semua Rute (${entries.length} jalur)`, count, activeTracks });
    }
    const route = routes[id];
    if (!route || !Array.isArray(route.waypoints) || route.waypoints.length < 2) {
      return sendJson(res, 404, { ok: false, error: 'Rute tidak ditemukan.' });
    }
    const count = Math.max(1, Math.min(20, Number(b.count || 4)));
    startSimulator(count, [id]);
    const physDevs = getPhysicalDevices();
    physDevs.forEach((devId, idx) => sendPhysicalCmd(devId, id, route.waypoints, 24, idx * 100));
    activeScenarioId = 's7_kota_surabaya';
    activeRouteId = id;
    activeTracks = [route.waypoints];
    return sendJson(res, 200, { ok: true, running: Boolean(simProc), routeId: id, label: route.name, count, physicalDevices: physDevs, activeTracks });
  }
  const mRouteDel = /^\/api\/admin\/routes\/([^/]+)$/.exec(p);
  if (method === 'DELETE' && mRouteDel) {
    const id = decodeURIComponent(mRouteDel[1]);
    const all = loadRoutesFile();
    if (!all[id]) return sendJson(res, 404, { ok: false, error: 'Rute tidak ditemukan.' });
    if (Object.keys(all).length <= 1) return sendJson(res, 400, { ok: false, error: 'Minimal harus ada 1 rute tersimpan.' });
    const custom = loadCustomRoutes();
    const base = loadBaseRoutes();
    if (custom[id]) {
      delete custom[id];
      saveCustomRoutes(custom);
    }
    if (base[id]) {
      const del = loadDeletedRoutes();
      del.push(id);
      saveDeletedRoutes(del);
    }
    return sendJson(res, 200, { ok: true, routes: loadRoutesFile(), deletedBuiltinCount: loadDeletedRoutes().length });
  }
  if (method === 'GET' && p === '/api/admin/scenarios') {
    const list = [
      { id: 's1_insiden_2dev', label: 'Tombol Merah (Insiden): Alert 2 Perangkat Searah & 50%->100%' },
      { id: 's2_arah_filter', label: 'Uji Filter Arah: Searah Dapat Alert vs Lawan Arah Aman' },
      { id: 's3_macet_2zona', label: 'Tombol Kuning (Macet): Peringatan Dini 2-Zona (400m/650m)' },
      { id: 's4_genangan_hujan', label: 'Tombol Biru & Putih: Genangan + Hujan Sensor LM393' },
      { id: 's5_aman_hijau', label: 'Tombol Hijau (Aman/Clear): Penyelesaian Gangguan' },
      { id: 's6_offline_hitam', label: 'Tombol Hitam (Mute/SIM) & Uji LWT Perangkat Fisik' },
      { id: 's7_kota_surabaya', label: 'Skala Kota: Simulasi Surabaya (8 Unit, 5 Wilayah)' },
    ];
    return sendJson(res, 200, { ok: true, activeScenario: activeScenarioId, scenarios: list });
  }
  const mScenStart = /^\/api\/admin\/scenarios\/([^/]+)\/start$/.exec(p);
  if (method === 'POST' && mScenStart) {
    const rawId = decodeURIComponent(mScenStart[1]);
    const body = await readJsonBody(req);
    const alias = { s1_trust_arah: 's1_insiden_2dev', s2_hujan_clear: 's4_genangan_hujan', s3_offline_lwt: 's6_offline_hitam', s4_skala_surabaya: 's7_kota_surabaya' };
    const id = alias[rawId] || rawId;
    const routes = loadRoutesFile();
    const allRouteKeys = Object.keys(routes).filter((k) => Array.isArray(routes[k]?.waypoints) && routes[k].waypoints.length >= 2);
    if (!allRouteKeys.length) return sendJson(res, 400, { ok: false, error: 'Belum ada rute tersimpan.' });

    const reqRoute = String(body.routeId || '').trim();
    const customKeys = allRouteKeys.filter((k) => !routes[k].builtin);
    const pickRoute = () => {
      if (reqRoute && reqRoute !== '__all__' && routes[reqRoute]?.waypoints?.length >= 2) return reqRoute;
      return customKeys[0] || allRouteKeys[0];
    };
    const physDevs = getPhysicalDevices();

    stopSimulator(true);
    let label = id;
    let trackKeys = [];
    const rk = pickRoute();
    const pts = routes[rk].waypoints;
    const totalM = Math.max(300, calcPathKm(pts) * 1000);
    const routeLabel = routes[rk].name || rk;
    activeRouteId = (id === 's7_kota_surabaya' && (!reqRoute || reqRoute === '__all__')) ? '__all__' : rk;

    if (id === 's1_insiden_2dev') {
      label = `Tombol Merah (Insiden) di ${routeLabel}`;
      trackKeys = [rk];
      Object.assign(runtimeConfig.alert, { nearRadiusM: 400, earlyRadiusM: 400, nearConeDeg: 35 });
      Object.assign(runtimeConfig.ttl, { scale: 0.15 });
      const hazM = Math.round(totalM * 0.45);
      const d1Start = Math.max(0, Math.round(hazM - 470)); // starts just outside 400m -> enters alert zone in ~8-10s
      const d2Start = Math.max(0, Math.round(hazM - 240)); // inside 400m -> immediate alert proof
      startSimulator(2, [rk], ['--no-random', '--dir-mode', 'same', '--start-m', `${d1Start},${d2Start}`]);
      physDevs.slice(0, 2).forEach((devId, idx) => sendPhysicalCmd(devId, rk, pts, 24, idx === 0 ? d1Start : d2Start));
      const spot = samplePointAtDist(pts, hazM);
      handleReport('sim-01', { type: 'HALANGAN', lat: spot.lat, lon: spot.lon, hdg: spot.hdg, spd: 2.0, rain: false, sim: true }, 'device');
      scenarioTimers.push(setTimeout(() => {
        handleReport('sim-02', { type: 'HALANGAN', lat: spot.lat, lon: spot.lon, hdg: spot.hdg, spd: 3.0, rain: false, sim: true }, 'device');
      }, 4000));
    } else if (id === 's2_arah_filter') {
      label = `Uji Filter Arah di ${routeLabel}`;
      const revPts = [...pts].reverse();
      trackKeys = [rk];
      Object.assign(runtimeConfig.alert, { nearRadiusM: 400, earlyRadiusM: 400, nearConeDeg: 35 });
      Object.assign(runtimeConfig.ttl, { scale: 0.15 });
      const hazM = Math.round(totalM * 0.48);
      const d1Start = Math.max(0, Math.round(hazM - 280));
      const d2FwdM = Math.min(totalM - 50, Math.round(hazM + 260));
      const d2RevStart = Math.max(0, Math.round(totalM - d2FwdM));
      startSimulator(2, [rk], ['--no-random', '--dir-mode', 'opposite', '--start-m', `${d1Start},${d2FwdM}`]);
      if (physDevs[0]) sendPhysicalCmd(physDevs[0], rk, pts, 24, d1Start);
      if (physDevs[1]) sendPhysicalCmd(physDevs[1], `${rk}_rev`, revPts, 24, d2RevStart);
      const spot = samplePointAtDist(pts, hazM);
      handleReport('sim-01', { type: 'HALANGAN', lat: spot.lat, lon: spot.lon, hdg: spot.hdg, spd: 2.0, rain: false, sim: true }, 'device');
      handleReport('sim-03', { type: 'HALANGAN', lat: spot.lat, lon: spot.lon, hdg: spot.hdg, spd: 2.5, rain: false, sim: true }, 'device');
    } else if (id === 's3_macet_2zona') {
      label = `Tombol Kuning (Macet 2-Zona) di ${routeLabel}`;
      trackKeys = [rk];
      Object.assign(runtimeConfig.alert, { nearRadiusM: 400, earlyRadiusM: 650, nearConeDeg: 35, earlyConeDeg: 25 });
      Object.assign(runtimeConfig.ttl, { scale: 0.15 });
      const hazM = Math.round(totalM * 0.52);
      const d1Start = Math.max(0, Math.round(hazM - 560)); // early zone (400-650m)
      const d2Start = Math.max(0, Math.round(hazM - 280)); // near zone (<400m)
      startSimulator(2, [rk], ['--no-random', '--dir-mode', 'same', '--start-m', `${d1Start},${d2Start}`]);
      physDevs.slice(0, 2).forEach((devId, idx) => sendPhysicalCmd(devId, rk, pts, 22, idx === 0 ? d1Start : d2Start));
      const spot = samplePointAtDist(pts, hazM);
      handleReport('sim-01', { type: 'MACET', lat: spot.lat, lon: spot.lon, hdg: spot.hdg, spd: 6.5, rain: false, sim: true }, 'device');
      scenarioTimers.push(setTimeout(() => {
        handleReport('sim-02', { type: 'MACET', lat: spot.lat, lon: spot.lon, hdg: spot.hdg, spd: 7.0, rain: false, sim: true }, 'device');
      }, 4000));
    } else if (id === 's4_genangan_hujan') {
      label = `Tombol Biru & Putih (Genangan + Hujan) di ${routeLabel}`;
      trackKeys = [rk];
      Object.assign(runtimeConfig.alert, { nearRadiusM: 400, earlyRadiusM: 550, nearConeDeg: 35 });
      Object.assign(runtimeConfig.ttl, { scale: 0.15 });
      const haz1M = Math.round(totalM * 0.38);
      const haz2M = Math.round(totalM * 0.68);
      const d1Start = Math.max(0, Math.round(haz1M - 300));
      const d2Start = Math.max(0, Math.round(haz2M - 300));
      startSimulator(2, [rk], ['--no-random', '--dir-mode', 'same', '--start-m', `${d1Start},${d2Start}`]);
      physDevs.slice(0, 2).forEach((devId, idx) => sendPhysicalCmd(devId, rk, pts, 22, idx === 0 ? d1Start : d2Start));
      const spotGen = samplePointAtDist(pts, haz1M);
      const spotHuj = samplePointAtDist(pts, haz2M);
      handleReport('sim-01', { type: 'GENANGAN', lat: spotGen.lat, lon: spotGen.lon, hdg: spotGen.hdg, spd: 4.0, rain: true, sim: true }, 'device');
      handleReport('sim-02', { type: 'HUJAN', lat: spotHuj.lat, lon: spotHuj.lon, hdg: spotHuj.hdg, spd: 12.0, rain: true, sim: true }, 'device');
      scenarioTimers.push(setTimeout(() => {
        handleReport('sim-03', { type: 'GENANGAN', lat: spotGen.lat, lon: spotGen.lon, hdg: spotGen.hdg, spd: 4.5, rain: true, sim: true }, 'device');
      }, 4000));
    } else if (id === 's5_aman_hijau') {
      label = `Tombol Hijau (Aman/Clear) di ${routeLabel}`;
      trackKeys = [rk];
      Object.assign(runtimeConfig.alert, { nearRadiusM: 400, earlyRadiusM: 400, nearConeDeg: 35 });
      Object.assign(runtimeConfig.ttl, { scale: 0.2 });
      const hazM = Math.round(totalM * 0.45);
      const d1Start = Math.max(0, Math.round(hazM - 280));
      const d2Start = Math.max(0, Math.round(hazM - 180));
      startSimulator(2, [rk], ['--no-random', '--dir-mode', 'same', '--start-m', `${d1Start},${d2Start}`]);
      physDevs.slice(0, 2).forEach((devId, idx) => sendPhysicalCmd(devId, rk, pts, 18, idx === 0 ? d1Start : d2Start));
      const spot = samplePointAtDist(pts, hazM);
      handleReport('sim-01', { type: 'HALANGAN', lat: spot.lat, lon: spot.lon, hdg: spot.hdg, spd: 2.0, rain: false, sim: true }, 'device');
      handleReport('sim-02', { type: 'HALANGAN', lat: spot.lat, lon: spot.lon, hdg: spot.hdg, spd: 2.5, rain: false, sim: true }, 'device');
    } else if (id === 's6_offline_hitam') {
      label = `Tombol Hitam (Mute/SIM & LWT) di ${routeLabel}`;
      trackKeys = [rk];
      physDevs.forEach((devId, idx) => sendPhysicalCmd(devId, rk, pts, 20, idx * 80));
    } else if (id === 's7_kota_surabaya') {
      const useAll = !reqRoute || reqRoute === '__all__';
      trackKeys = useAll ? allRouteKeys : [rk];
      label = useAll ? `Skala Kota (${trackKeys.length} Rute Aktif)` : `Simulasi Rute: ${routeLabel}`;
      Object.assign(runtimeConfig.alert, { nearRadiusM: 400, earlyRadiusM: 650, nearConeDeg: 45 });
      Object.assign(runtimeConfig.ttl, { scale: 0.12 });
      startSimulator(useAll ? 8 : 4, trackKeys);
      physDevs.forEach((devId, idx) => {
        const devRk = trackKeys[idx % trackKeys.length];
        sendPhysicalCmd(devId, devRk, routes[devRk].waypoints, 24, idx * 120);
      });
    } else {
      return sendJson(res, 404, { ok: false, error: 'Skenario tidak ditemukan' });
    }

    activeTracks = trackKeys.map((tk) => routes[tk]?.waypoints).filter(Boolean);
    activeScenarioId = id;
    activeRouteId = reqRoute || rk;
    return sendJson(res, 200, {
      ok: true, running: Boolean(simProc), scenario: id, routeId: activeRouteId, label,
      physicalDevices: physDevs, activeTracks, config: runtimeConfig,
    });
  }
  if (method === 'POST' && p === '/api/admin/scenarios/stop') {
    stopSimulator(true);
    physicalRouteWindows.clear();
    for (const devId of getPhysicalDevices()) {
      mqttClient.publish(`kelana/v1/dev/${devId}/cmd`, JSON.stringify({ v: 1, sim: false }), { qos: 1 });
    }
    activeScenarioId = '';
    activeRouteId = '';
    activeTracks = [];
    return sendJson(res, 200, { ok: true, running: false, scenario: '', activeTracks: [] });
  }
  const mHazAction = /^\/api\/hazards\/([^/]+)\/(confirm|resolve)$/.exec(p);
  if (method === 'POST' && mHazAction) {
    const rawId = decodeURIComponent(mHazAction[1]);
    const action = mHazAction[2];
    const b = await readJsonBody(req);
    const now = Date.now();
    const isActive = (h) => Boolean(h) && h.state !== 'RESOLVED' && h.state !== 'EXPIRED' && h.expires_at > now;

    let target = hazards.get(rawId);
    if (!isActive(target)) target = null;

    if (!target && Number.isFinite(Number(b.lat)) && Number.isFinite(Number(b.lon))) {
      const bLat = Number(b.lat), bLon = Number(b.lon);
      let bestDist = Infinity;
      for (const h of hazards.values()) {
        if (!isActive(h)) continue;
        if (Math.abs(h.lat - bLat) >= 0.0008 || Math.abs(h.lon - bLon) >= 0.0008) continue;
        const d = haversineM(h.lat, h.lon, bLat, bLon);
        if (d < bestDist) { bestDist = d; target = h; }
      }
    }

    let updated = false;
    if (target) {
      if (action === 'confirm') {
        target.state = 'CONFIRMED';
        target.trust_pct = 100;
        target.score = Math.max(target.score, 2.0);
        target.voters.add('admin');
      } else {
        target.state = 'RESOLVED';
        appendHistory({
          time: new Date(now).toISOString(), category: 'CLEAR', status: 'CLEARED', trust_pct: 0,
          lat: target.lat, lon: target.lon, corridor: corridorOf(target.lat, target.lon),
          reporter_id: 'admin', is_sim: Boolean(target.sim), speed_kmh: 0, rain_detected: false,
        });
      }
      target.updated_at = now;
      updated = true;
      for (const d of devices.values()) evaluateAlertForDevice(d);
      broadcastState(true);
    }
    return sendJson(res, 200, {
      ok: true,
      hid: target ? target.hid : rawId,
      confirmed: action === 'confirm' && updated,
      resolved: action === 'resolve' && updated,
    });
  }
  if (method === 'POST' && p === '/api/admin/resolve') {
    const b = await readJsonBody(req);
    handleReport('admin-01', { type: 'CLEAR', lat: b.lat, lon: b.lon });
    handleReport('admin-02', { type: 'CLEAR', lat: b.lat, lon: b.lon });
    return sendJson(res, 200, { ok: true });
  }
  const devCmdMatch = p.match(/^\/api\/admin\/devices\/([^/]+)\/cmd$/);
  if (method === 'POST' && devCmdMatch) {
    const devId = decodeURIComponent(devCmdMatch[1]);
    const b = await readJsonBody(req);
    const action = String(b.action || '');
    const dev = devices.get(devId);
    const now = Date.now();
    if (action === 'sim_on' || action === 'sim_off') {
      const enable = action === 'sim_on';
      const spd = Number(b.speed_kmh || 24);
      let startPt = null;
      if (enable) {
        const routes = loadRoutesFile();
        const rid = (b.routeId && routes[b.routeId]) ? b.routeId : (activeRouteId && routes[activeRouteId] ? activeRouteId : Object.keys(routes)[0]);
        const pts = rid ? routes[rid]?.waypoints : null;
        if (pts && pts.length >= 2) {
          activeRouteId = rid;
          activeTracks = [pts];
          startPt = sendPhysicalCmd(devId, rid, pts, spd, 0);
        } else {
          mqttClient.publish(`kelana/v1/dev/${devId}/cmd`, JSON.stringify({ v: 1, sim: true, speed_kmh: spd }), { qos: 1 });
          if (dev) { dev.sim_mode = true; dev.last_seen = now; }
        }
      } else {
        mqttClient.publish(`kelana/v1/dev/${devId}/cmd`, JSON.stringify({ v: 1, sim: false }), { qos: 1 });
        physicalRouteWindows.delete(devId);
        if (dev) { dev.sim_mode = false; dev.last_seen = now; }
      }
      if (dev) evaluateAlertForDevice(dev);
      broadcastState(true);
      return sendJson(res, 200, { ok: true, devId, action, activeTracks, lat: startPt?.[0] ?? dev?.last_lat, lon: startPt?.[1] ?? dev?.last_lon });
    }
    if (action === 'set_speed') {
      const spd = Math.max(0, Math.min(80, Number(b.speed_kmh ?? 24)));
      mqttClient.publish(`kelana/v1/dev/${devId}/cmd`, JSON.stringify({ v: 1, speed_kmh: spd }), { qos: 1 });
      const win = physicalRouteWindows.get(devId);
      if (win && spd > 0) win.speedKmh = spd;
      if (dev) { dev.last_spd = spd; dev.last_seen = now; }
      broadcastState(true);
      return sendJson(res, 200, { ok: true, devId, speed_kmh: spd });
    }
    if (action === 'spawn_route') {
      const routes = loadRoutesFile();
      const rid = b.routeId && routes[b.routeId] ? b.routeId : (activeRouteId && routes[activeRouteId] ? activeRouteId : Object.keys(routes)[0]);
      const r = rid ? routes[rid] : null;
      const pts = r?.waypoints || [];
      if (pts.length < 2) return sendJson(res, 400, { ok: false, error: 'Rute tidak ditemukan.' });
      const totalM = Math.max(300, calcPathKm(pts) * 1000);
      let startM = Math.round(totalM * (Math.max(0, Math.min(95, Number(b.start_pct || 0))) / 100));
      if (Number.isFinite(Number(b.lat)) && Number.isFinite(Number(b.lon))) {
        const proj = projectOntoPolyline(pts, Number(b.lat), Number(b.lon));
        if (proj) startM = Math.round(proj.distAlongM);
      }
      const spd = Math.max(0, Math.min(80, Number(b.speed_kmh ?? 24)));
      activeRouteId = rid;
      activeTracks = [pts];
      const startPt = sendPhysicalCmd(devId, rid, pts, spd, startM);
      if (dev) evaluateAlertForDevice(dev);
      broadcastState(true);
      return sendJson(res, 200, { ok: true, devId, routeId: rid, start_m: startM, speed_kmh: spd, activeTracks, lat: startPt?.[0], lon: startPt?.[1] });
    }
    if (action === 'test_alert') {
      const type = ['HALANGAN', 'MACET', 'GENANGAN', 'HUJAN'].includes(String(b.alertType || '').toUpperCase())
        ? String(b.alertType).toUpperCase() : 'HALANGAN';
      const turn = ['LURUS', 'KIRI', 'KANAN'].includes(String(b.turn || '').toUpperCase())
        ? String(b.turn).toUpperCase() : 'LURUS';
      const stateVal = String(b.state || 'CONFIRMED').toUpperCase() === 'PENDING' ? 'PENDING' : 'CONFIRMED';
      const dist = Math.max(50, Math.min(650, Number(b.dist || 150)));
      const ch = HAZ_CHAR[type] || 'H';
      const payload = {
        v: 1, state: stateVal, hid: 'demo_test', type, dist, turn,
        rleds: ch.repeat(8), dev_seg: dev?.last_alert?.dev_seg || 1,
      };
      if (dev) dev.demo_alert_until = now + 8000;
      publishAlert(devId, payload, true);
      broadcastState(true);
      return sendJson(res, 200, { ok: true, devId, demo_alert: payload, hold_ms: 8000 });
    }
    if (action === 'test_clear') {
      if (dev) dev.demo_alert_until = 0;
      const payload = {
        v: 1, state: 'CLEAR', hid: '', type: '', dist: 0, turn: 'LURUS',
        rleds: '........', dev_seg: dev?.last_alert?.dev_seg || 0,
      };
      publishAlert(devId, payload, true);
      broadcastState(true);
      return sendJson(res, 200, { ok: true, devId, cleared: true });
    }
    return sendJson(res, 400, { ok: false, error: 'Aksi tidak dikenal.' });
  }
  if (method === 'POST' && p === '/api/admin/sim/spawn-at') {
    const b = await readJsonBody(req);
    const routes = loadRoutesFile();
    const allKeys = Object.keys(routes).filter((k) => Array.isArray(routes[k]?.waypoints) && routes[k].waypoints.length >= 2);
    if (!allKeys.length) return sendJson(res, 400, { ok: false, error: 'Belum ada rute tersimpan.' });
    const reqRid = String(b.routeId || '').trim();
    const rid = (reqRid && reqRid !== '__all__' && routes[reqRid]?.waypoints?.length >= 2)
      ? reqRid
      : (activeRouteId && routes[activeRouteId]?.waypoints?.length >= 2 ? activeRouteId : allKeys[0]);
    const pts = routes[rid].waypoints;
    const totalM = Math.max(300, calcPathKm(pts) * 1000);
    let startM = 0;
    if (Number.isFinite(Number(b.lat)) && Number.isFinite(Number(b.lon))) {
      const proj = projectOntoPolyline(pts, Number(b.lat), Number(b.lon));
      if (proj) startM = Math.round(proj.distAlongM);
    }
    const count = Math.max(1, Math.min(6, Number(b.count || 2)));
    const dirMode = ['same', 'opposite', 'mixed'].includes(b.dirMode) ? b.dirMode : 'same';
    const starts = Array.from({ length: count }, (_, idx) => Math.max(0, Math.min(Math.round(totalM - 30), startM - idx * 120)));
    activeScenarioId = 'custom_start';
    activeRouteId = rid;
    activeTracks = [pts];
    startSimulator(count, [rid], ['--no-random', '--dir-mode', dirMode, '--start-m', starts.join(',')]);
    broadcastState(true);
    return sendJson(res, 200, { ok: true, routeId: rid, routeName: routes[rid].name || rid, start_m: startM, count, activeTracks });
  }
  if (method === 'GET' && p === '/api/history/incidents') {
    const range = url.searchParams.get('range') || '24h';
    const cutoff = Date.now() - parseRangeMs(range);
    const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit') || 200)));
    const items = history.filter((it) => Date.parse(it.time) >= cutoff).slice(0, limit);
    return sendJson(res, 200, { ok: true, meta: { range }, count: items.length, items }, req);
  }
  if (method === 'GET' && p === '/api/history/stats') {
    const range = url.searchParams.get('range') || '24h';
    const cutoff = Date.now() - parseRangeMs(range);
    const items = history.filter((it) => Date.parse(it.time) >= cutoff);
    const byCategory = {}, byStatus = {}, byCorridor = {};
    let hardwareEvents = 0, simEvents = 0;
    for (const r of items) {
      if (r.is_sim) simEvents++; else hardwareEvents++;
      byCategory[r.category] = (byCategory[r.category] || 0) + 1;
      byStatus[r.status] = (byStatus[r.status] || 0) + 1;
      byCorridor[r.corridor] = (byCorridor[r.corridor] || 0) + 1;
    }
    return sendJson(res, 200, { ok: true, range, totalEvents: items.length, hardwareEvents, simEvents, byCategory, byStatus, byCorridor }, req);
  }
  if (method === 'GET' && p === '/api/intelligence/routes') {
    const profiles = {};
    for (const h of serializeHazards()) {
      const hour = new Date(h.updated_at || Date.now()).getHours();
      const key = `${h.reporter_id}::${h.lat.toFixed(3)}_${h.lon.toFixed(3)}::${hour}`;
      if (!profiles[key]) {
        profiles[key] = {
          device_id: h.reporter_id, lat: h.lat, lon: h.lon,
          hour_window: `${String(hour).padStart(2, '0')}:00 - ${String((hour + 1) % 24).padStart(2, '0')}:00`,
          category: h.type, recurrence: 0, reputation: 1.0, confidence: 70,
        };
      }
      profiles[key].recurrence += h.sources;
      profiles[key].confidence = Math.min(96, 62 + profiles[key].recurrence * 8);
    }
    return sendJson(res, 200, { ok: true, activeDevices: devices.size, advisories: Object.values(profiles).slice(0, 12) });
  }
  if (method === 'POST' && p === '/api/device/sync') {
    const b = await readJsonBody(req);
    const devId = String(b.id || b.device_id || 'kl-esp32').trim();
    if (Number.isFinite(Number(b.lat)) && Number.isFinite(Number(b.lon))) {
      const dev = {
        ...(devices.get(devId) || {}),
        id: devId, online: true, last_lat: Number(b.lat), last_lon: Number(b.lon),
        last_hdg: (b.hdg === null || b.hdg === undefined || Number(b.spd || 0) < 7) ? null : Number(b.hdg),
        last_spd: Number(b.spd || 0), fix: true, sim: devId.startsWith('sim-'), sim_mode: Boolean(b.sim), last_seen: Date.now(),
      };
      devices.set(devId, dev);
      evaluateAlertForDevice(dev);
    }
    if (b.type && b.type !== 'HEARTBEAT' && b.type !== 'SYNC') {
      handleReport(devId, b, 'device');
    }
    return sendJson(res, 200, { ok: true, id: devId, ts: Date.now() });
  }

  return serveStatic(req, res, p);
});

server.listen(HTTP_PORT, '0.0.0.0', () => {
  console.log(`[WEB] KELANA Local Portal ready: http://localhost:${HTTP_PORT}/`);
  console.log(`[WEB] Admin login: ${ADMIN_USER} / ${ADMIN_PASS}`);
  console.log(`[WEB] MQTT Broker: ${MQTT_URL}`);
});

process.on('SIGINT', () => { stopSimulator(); process.exit(0); });
process.on('SIGTERM', () => { stopSimulator(); process.exit(0); });
