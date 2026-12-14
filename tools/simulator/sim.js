import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mqtt from 'mqtt';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE_ROUTES = JSON.parse(fs.readFileSync(path.join(__dirname, 'routes.json'), 'utf8'));
const CUSTOM_ROUTES_PATH = path.resolve(__dirname, '../../server/data/custom-routes.json');
const DELETED_ROUTES_PATH = path.resolve(__dirname, '../../server/data/deleted-routes.json');
let CUSTOM_ROUTES = {};
let DELETED_SET = new Set();
try {
  if (fs.existsSync(CUSTOM_ROUTES_PATH)) {
    CUSTOM_ROUTES = JSON.parse(fs.readFileSync(CUSTOM_ROUTES_PATH, 'utf8'));
  }
  if (fs.existsSync(DELETED_ROUTES_PATH)) {
    const arr = JSON.parse(fs.readFileSync(DELETED_ROUTES_PATH, 'utf8'));
    if (Array.isArray(arr)) DELETED_SET = new Set(arr);
  }
} catch {}
const ROUTES = {};
for (const [k, v] of Object.entries(BASE_ROUTES)) {
  if (!DELETED_SET.has(k)) ROUTES[k] = v;
}
Object.assign(ROUTES, CUSTOM_ROUTES);

const args = process.argv.slice(2);
const mode = args[0] || 'crowd';

function getArg(flag, fallback) {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
}

const BROKER_URL = getArg('--broker', 'mqtt://127.0.0.1:1883');
const RIDER_COUNT = Number(getArg('--count', '8'));
const FILTER_ROUTES_RAW = getArg('--routes', '');
const FILTER_ROUTES = FILTER_ROUTES_RAW ? FILTER_ROUTES_RAW.split(',').map((s) => s.trim()).filter(Boolean) : [];
const NO_RANDOM_REPORTS = args.includes('--no-random');
const DIR_MODE = getArg('--dir-mode', 'mixed'); // mixed | same | opposite
const START_M_RAW = getArg('--start-m', '');
const START_M_LIST = START_M_RAW ? START_M_RAW.split(',').map((s) => Number(s.trim())).filter((n) => Number.isFinite(n) && n >= 0) : [];
const RUN_ID = getArg('--run-id', `sim_${Date.now()}_${process.pid}`);

function buildPolylineMetrics(waypoints) {
  const cumDist = [0];
  for (let i = 1; i < waypoints.length; i++) {
    cumDist.push(cumDist[i - 1] + haversineMeters(waypoints[i - 1][0], waypoints[i - 1][1], waypoints[i][0], waypoints[i][1]));
  }
  return { cumDist, totalM: cumDist[cumDist.length - 1] || 1 };
}

function samplePolylineAtMeters(waypoints, metrics, distM, dir) {
  const clamped = Math.max(0, Math.min(metrics.totalM, distM));
  const cum = metrics.cumDist;
  let seg = 0;
  for (let i = 0; i < cum.length - 1; i++) {
    if (clamped <= cum[i + 1] || i === cum.length - 2) {
      seg = i;
      break;
    }
  }
  const segLen = Math.max(0.1, cum[seg + 1] - cum[seg]);
  const t = Math.max(0, Math.min(1, (clamped - cum[seg]) / segLen));
  const p1 = waypoints[seg];
  const p2 = waypoints[seg + 1] || p1;
  const [lat, lon] = interpolate(p1, p2, t);
  const rawHdg = bearingDeg(p1[0], p1[1], p2[0], p2[1]);
  const hdg = Math.round(dir === 1 ? rawHdg : (rawHdg + 180) % 360);
  return { lat: Number(lat.toFixed(6)), lon: Number(lon.toFixed(6)), hdg };
}

function bearingDeg(lat1, lon1, lat2, lon2) {
  const toRad = Math.PI / 180;
  const dLon = (lon2 - lon1) * toRad;
  const y = Math.sin(dLon) * Math.cos(lat2 * toRad);
  const x =
    Math.cos(lat1 * toRad) * Math.sin(lat2 * toRad) -
    Math.sin(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function interpolate(p1, p2, t) {
  return [p1[0] + (p2[0] - p1[0]) * t, p1[1] + (p2[1] - p1[1]) * t];
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runCrowdMode(client) {
  const allKeys = Object.keys(ROUTES).filter((k) => Array.isArray(ROUTES[k]?.waypoints) && ROUTES[k].waypoints.length >= 2);
  const matchedKeys = FILTER_ROUTES.filter((k) => allKeys.includes(k));
  const routeKeys = matchedKeys.length ? matchedKeys : allKeys;
  const routeMetrics = Object.fromEntries(routeKeys.map((k) => [k, buildPolylineMetrics(ROUTES[k].waypoints)]));

  const riders = Array.from({ length: RIDER_COUNT }, (_, i) => {
    const id = `sim-${String(i + 1).padStart(2, '0')}`;
    const routeKey = routeKeys[i % routeKeys.length];
    const waypoints = ROUTES[routeKey].waypoints;
    const metrics = routeMetrics[routeKey];
    const dir = DIR_MODE === 'same' ? 1 : (DIR_MODE === 'opposite' ? (i === 0 ? 1 : -1) : (i % 2 === 0 ? 1 : -1));
    let distM;
    if (START_M_LIST.length > 0 && Number.isFinite(START_M_LIST[i])) {
      distM = Math.max(0, Math.min(metrics.totalM, START_M_LIST[i]));
    } else if (NO_RANDOM_REPORTS) {
      distM = dir === 1 ? Math.min(metrics.totalM * 0.25, 120 + i * 110) : Math.max(metrics.totalM * 0.5, 620 + i * 90);
    } else {
      distM = ((i * 0.23) % 0.85 + 0.08) * metrics.totalM;
    }
    const pos = samplePolylineAtMeters(waypoints, metrics, distM, dir);
    return {
      id,
      routeKey,
      waypoints,
      metrics,
      dir,
      distM,
      seq: 1,
      baseSpeedKmh: 28 + (i % 4) * 3,
      speedKmh: 28 + (i % 4) * 3,
      uptime: i * 12,
      lat: pos.lat,
      lon: pos.lon,
      hdg: pos.hdg,
    };
  });

  const activeSimHazards = [];
  const categories = ['MACET', 'GENANGAN', 'HALANGAN', 'HUJAN'];

  function publishStatuses() {
    for (const r of riders) {
      client.publish(
        `kelana/v1/dev/${r.id}/status`,
        JSON.stringify({
          v: 1,
          online: true,
          rssi: -54 - Math.floor(Math.random() * 18),
          fw: 'sim-0.4.0',
          q: 0,
          sat: 8 + Math.floor(Math.random() * 4),
          sim: true,
          up: r.uptime,
        }),
        { qos: 1, retain: true }
      );
    }
  }

  function spawnInitialIncidents() {
    routeKeys.slice(0, Math.min(routeKeys.length, riders.length)).forEach((rk, idx) => {
      const waypoints = ROUTES[rk].waypoints;
      const metrics = routeMetrics[rk];
      const spot = samplePolylineAtMeters(waypoints, metrics, metrics.totalM * (0.35 + (idx % 3) * 0.18), 1);
      const cat = categories[idx % categories.length];
      const creator = riders[idx];
      const repSpeed = cat === 'MACET' ? 7.5 : 3.0;

      client.publish(
        `kelana/v1/dev/${creator.id}/report`,
        JSON.stringify({
          v: 1,
          id: creator.id,
          seq: creator.seq++,
          type: cat,
          lat: spot.lat,
          lon: spot.lon,
          hdg: spot.hdg,
          spd: repSpeed,
          rain: cat === 'GENANGAN' || cat === 'HUJAN',
          sim: true,
          q: false,
          ts: Date.now(),
          up: creator.uptime,
        }),
        { qos: 1 }
      );

      activeSimHazards.push({
        type: cat,
        lat: spot.lat,
        lon: spot.lon,
        creatorId: creator.id,
        voters: new Set([creator.id]),
        clearVoters: new Set(),
        confirmed: false,
        createdAt: Date.now(),
        minDurationMs: 150_000 + Math.floor(Math.random() * 150_000),
      });
    });
  }

  console.log(`[SIM KOTA] Active with ${riders.length} road-snapped riders across ${routeKeys.length} routes (${routeKeys.join(', ')})`);
  publishStatuses();
  // Publish initial positions immediately so riders appear on map at t=0s
  for (const r of riders) {
    client.publish(
      `kelana/v1/dev/${r.id}/pos`,
      JSON.stringify({ v: 1, id: r.id, lat: r.lat, lon: r.lon, hdg: r.hdg, spd: Number(r.speedKmh.toFixed(1)), fix: true, sim: true, ts: Date.now(), up: r.uptime }),
      { qos: 0 }
    );
  }
  if (!NO_RANDOM_REPORTS) spawnInitialIncidents();

  setInterval(publishStatuses, 25_000);

  setInterval(() => {
    const tester = riders[Math.floor(Math.random() * Math.min(4, riders.length))];
    if (!tester) return;
    client.publish(
      `kelana/v1/dev/${tester.id}/report`,
      JSON.stringify({
        v: 1,
        id: tester.id,
        seq: tester.seq++,
        type: 'TEST',
        lat: tester.lat,
        lon: tester.lon,
        hdg: tester.hdg,
        spd: Number(tester.speedKmh.toFixed(1)),
        rain: false,
        sim: true,
        q: false,
        ts: Date.now(),
        up: tester.uptime,
      }),
      { qos: 1 }
    );
  }, 15_000);

  const TICK_SEC = 2;
  setInterval(() => {
    const now = Date.now();

    for (const r of riders) {
      r.uptime += TICK_SEC;

      let speedFactor = 1.0;
      for (const h of activeSimHazards) {
        const d = haversineMeters(r.lat, r.lon, h.lat, h.lon);
        if (d <= 160) {
          speedFactor = Math.min(speedFactor, ['MACET', 'HALANGAN'].includes(h.type) ? 0.38 : 0.6);
        }
      }

      r.speedKmh = Math.max(6.0, r.baseSpeedKmh * speedFactor + (Math.random() - 0.5) * 1.5);
      const stepM = (r.speedKmh / 3.6) * TICK_SEC;
      r.distM += stepM * r.dir;

      if (r.distM >= r.metrics.totalM) {
        r.distM = r.metrics.totalM;
        r.dir = -1;
      } else if (r.distM <= 0) {
        r.distM = 0;
        r.dir = 1;
      }

      const pos = samplePolylineAtMeters(r.waypoints, r.metrics, r.distM, r.dir);
      const jitterLat = Number((pos.lat + (Math.random() - 0.5) * 0.000012).toFixed(6));
      const jitterLon = Number((pos.lon + (Math.random() - 0.5) * 0.000012).toFixed(6));

      r.lat = jitterLat;
      r.lon = jitterLon;
      r.hdg = pos.hdg;

      client.publish(
        `kelana/v1/dev/${r.id}/pos`,
        JSON.stringify({
          v: 1,
          id: r.id,
          lat: jitterLat,
          lon: jitterLon,
          hdg: pos.hdg,
          spd: Number(r.speedKmh.toFixed(1)),
          fix: true,
          sim: true,
          ts: now,
          up: r.uptime,
        }),
        { qos: 0 }
      );

      for (let i = activeSimHazards.length - 1; i >= 0; i--) {
        const h = activeSimHazards[i];
        const dist = haversineMeters(r.lat, r.lon, h.lat, h.lon);
        if (dist > 130) continue;

        const ageMs = now - h.createdAt;

        if (!h.confirmed && !h.voters.has(r.id) && ageMs >= 6000 && Math.random() < 0.78) {
          h.voters.add(r.id);
          client.publish(
            `kelana/v1/dev/${r.id}/report`,
            JSON.stringify({
              v: 1,
              id: r.id,
              seq: r.seq++,
              type: h.type,
              lat: r.lat,
              lon: r.lon,
              hdg: r.hdg,
              spd: Number(r.speedKmh.toFixed(1)),
              rain: h.type === 'GENANGAN' || h.type === 'HUJAN',
              sim: true,
              q: false,
              ts: now,
              up: r.uptime,
            }),
            { qos: 1 }
          );
          if (h.voters.size >= 2) {
            h.confirmed = true;
            console.log(`[SIM HUMAN-CONFIRM] ${r.id} confirmed ${h.type} at ${Math.round(dist)}m`);
          }
        } else if (h.confirmed && ageMs > h.minDurationMs && !h.clearVoters.has(r.id) && Math.random() < 0.65) {
          h.clearVoters.add(r.id);
          client.publish(
            `kelana/v1/dev/${r.id}/report`,
            JSON.stringify({
              v: 1,
              id: r.id,
              seq: r.seq++,
              type: 'CLEAR',
              lat: r.lat,
              lon: r.lon,
              hdg: r.hdg,
              spd: Number(Math.max(18, r.speedKmh).toFixed(1)),
              rain: false,
              sim: true,
              q: false,
              ts: now,
              up: r.uptime,
            }),
            { qos: 1 }
          );
          if (h.clearVoters.size >= 2) {
            console.log(`[SIM HUMAN-CLEAR] ${r.id} cleared ${h.type}`);
            activeSimHazards.splice(i, 1);
          }
        }
      }
    }

    const maxHazards = Math.max(3, Math.min(8, routeKeys.length * 2));
    if (!NO_RANDOM_REPORTS && activeSimHazards.length < maxHazards && Math.random() < 0.16) {
      const reporter = riders[Math.floor(Math.random() * riders.length)];
      if (!reporter) return;
      const tooClose = activeSimHazards.some(
        (h) => haversineMeters(reporter.lat, reporter.lon, h.lat, h.lon) < 300
      );
      if (!tooClose) {
        const type = categories[Math.floor(Math.random() * categories.length)];
        const reportSpd = type === 'MACET' ? Number((6 + Math.random() * 5).toFixed(1)) : Number((Math.random() * 6).toFixed(1));
        client.publish(
          `kelana/v1/dev/${reporter.id}/report`,
          JSON.stringify({
            v: 1,
            id: reporter.id,
            seq: reporter.seq++,
            type,
            lat: reporter.lat,
            lon: reporter.lon,
            hdg: reporter.hdg,
            spd: reportSpd,
            rain: type === 'GENANGAN' || type === 'HUJAN',
            sim: true,
            q: false,
            ts: now,
            up: reporter.uptime,
          }),
          { qos: 1 }
        );
        activeSimHazards.push({
          type,
          lat: reporter.lat,
          lon: reporter.lon,
          creatorId: reporter.id,
          voters: new Set([reporter.id]),
          clearVoters: new Set(),
          confirmed: false,
          createdAt: now,
          minDurationMs: 150_000 + Math.floor(Math.random() * 150_000),
        });
      }
    }
  }, TICK_SEC * 1000);
}

async function runDemo1Scenario(client) {
  console.log('[SIM DEMO1] Starting scripted demo sequence...');
  const pointP = [-7.2758, 112.7937];
  client.subscribe('kelana/v1/dev/sim-02/alert');
  client.on('message', (topic, buf) => console.log(`[SIM DEMO1] ${topic} -> ${buf.toString()}`));

  client.publish(
    'kelana/v1/dev/sim-01/report',
    JSON.stringify({
      v: 1, id: 'sim-01', seq: 1, type: 'GENANGAN',
      lat: pointP[0], lon: pointP[1], hdg: 180, spd: 4.2,
      rain: false, sim: true, q: false, ts: Date.now(), up: 10
    }),
    { qos: 1 }
  );
  await sleep(3000);
  client.publish(
    'kelana/v1/dev/sim-03/report',
    JSON.stringify({
      v: 1, id: 'sim-03', seq: 1, type: 'GENANGAN',
      lat: -7.2759, lon: 112.7937, hdg: 180, spd: 5.1,
      rain: true, sim: true, q: false, ts: Date.now(), up: 15
    }),
    { qos: 1 }
  );
  await sleep(2000);
  client.end();
}

const client = mqtt.connect(BROKER_URL);
client.on('error', (err) => console.error('[SIM MQTT ERROR]', err.message));
client.on('message', (topic, buf) => {
  if (topic !== 'kelana/v1/sim/control') return;
  try {
    const msg = JSON.parse(buf.toString('utf8'));
    if (msg.stop || (msg.runId && msg.runId !== RUN_ID)) {
      client.end(true);
      process.exit(0);
    }
  } catch {}
});
client.once('connect', () => {
  client.subscribe('kelana/v1/sim/control', { qos: 1 });
  client.publish('kelana/v1/sim/control', JSON.stringify({ runId: RUN_ID, ts: Date.now() }), { qos: 1 });
  if (mode === 'scenario' && args[1] === 'demo1') {
    runDemo1Scenario(client);
  } else {
    runCrowdMode(client);
  }
});
