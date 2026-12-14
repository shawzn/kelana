import { FaceExpression } from './RobloxFaces';

/**
 * Deterministic 1350-frame (45.0s @ 30fps) choreography & seamless-loop engine.
 *
 * Upgraded Spatial Layout (MERR / Ahmad Yani Surabaya Dual-Carriageway with Center Median):
 * - Physical Concrete + Green Garden Median at x = 0 (-0.75 .. +0.75) -> prevents contraflow!
 * - Left Carriageway (Forward -Z): x = -0.75 .. -7.0 (Raka at x = -2.8, Dina at x = -4.8)
 * - Right Carriageway (Opposite +Z): x = +0.75 .. +7.0 (Sari at x = +3.6)
 * - Fallen Tree Hazard at HAZARD_Z = -18.0 (animates snapping & falling suddenly in Scene 2 — ZERO cones!)
 * - Distant Jalur Alternatif Intersection WAY BACK at z = +18.0 (36 units before the fallen tree!)
 * - 400m Alert Corridor spans z = -18.0 .. +34.0 (52 units long!) so Bima gets alerted far away and
 *   turns onto the Jalur Alternatif from afar in a high Bird's-Eye Map View!
 */

export const FPS = 30;
export const DURATION_FRAMES = 1350; // 45.0s exact
export const ROAD_TILE = 20;
export const TOTAL_LOOP_SCROLL = 160; // 8 * ROAD_TILE -> exact seamless loop!

export const LANE_FORWARD_X = -2.8;
export const DINA_FORWARD_X = -4.85;
export const LANE_OPPOSITE_X = 3.6;
export const HAZARD_Z = -18.0;
export const ALT_EXIT_Z = 18.0; // 36 units BEFORE the fallen tree!

export type LedVisualMode =
  | 'CLEAR_GREEN'
  | 'FLASH_GREEN'
  | 'PENDING_AMBER'
  | 'CONFIRMED_RED_FAST'
  | 'FLASH_VIOLET'
  | 'ROUTE_PREVIEW';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface CameraState {
  pos: Vec3;
  lookAt: Vec3;
  fov: number;
}

export const clamp = (v: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, v));

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export const smootherstep = (t: number): number => {
  const x = clamp(t, 0, 1);
  return x * x * x * (x * (x * 6 - 15) + 10);
};

export const lerpVec3 = (a: Vec3, b: Vec3, t: number): Vec3 => ({
  x: lerp(a.x, b.x, t),
  y: lerp(a.y, b.y, t),
  z: lerp(a.z, b.z, t),
});

export const rangeProgress = (frame: number, start: number, end: number): number =>
  smootherstep((frame - start) / Math.max(1, end - start));

function rawWorldSpeed(f: number): number {
  const cruise = 0.38;
  if (f < 165) return cruise;
  if (f < 245) {
    const t = smootherstep((f - 165) / 80);
    return cruise * (1 - t);
  }
  if (f < 1075) return 0;
  if (f < 1165) {
    const t = smootherstep((f - 1075) / 90);
    return cruise * t;
  }
  return cruise;
}

const SCROLL_LUT: number[] = (() => {
  const raw: number[] = new Array(DURATION_FRAMES + 1).fill(0);
  for (let f = 1; f <= DURATION_FRAMES; f++) {
    raw[f] = raw[f - 1] + rawWorldSpeed(f - 0.5);
  }
  const scale = TOTAL_LOOP_SCROLL / raw[DURATION_FRAMES];
  return raw.map((v) => v * scale);
})();

export function getRoadScroll(frame: number): number {
  const f = clamp(Math.floor(frame), 0, DURATION_FRAMES);
  return SCROLL_LUT[f];
}

export function getRoadSpeed(frame: number): number {
  const f = clamp(Math.floor(frame), 0, DURATION_FRAMES - 1);
  return SCROLL_LUT[f + 1] - SCROLL_LUT[f];
}

interface CamKeyframe {
  frame: number;
  pos: Vec3;
  lookAt: Vec3;
  fov: number;
}

const CAM_KEYS: CamKeyframe[] = [
  // Scene 1: Front-3/4 Hero Cruising Shot (LOOP ANCHOR — shows chunky R6 Roblox riders & smiling faces!)
  { frame: 0, pos: { x: 2.6, y: 3.1, z: -10.2 }, lookAt: { x: -2.8, y: 1.65, z: -1.4 }, fov: 40 },
  { frame: 125, pos: { x: 2.2, y: 3.0, z: -9.2 }, lookAt: { x: -2.8, y: 1.65, z: -1.6 }, fov: 40 },

  // Scene 2A: Wide action shot watching the tree SNAP & FALL across the left carriageway ahead of Raka!
  { frame: 162, pos: { x: 3.6, y: 4.2, z: -3.5 }, lookAt: { x: -3.4, y: 1.8, z: -16.5 }, fov: 43 },
  { frame: 232, pos: { x: 2.8, y: 3.8, z: -5.5 }, lookAt: { x: -3.2, y: 1.5, z: -16.8 }, fov: 42 },

  // Scene 2B: Close FRONT-3/4 FACE REACTION on Raka at z = -10.8 (SHOCKED O_O face + `!` exclamation!)
  { frame: 262, pos: { x: -0.75, y: 2.42, z: -13.4 }, lookAt: { x: -2.8, y: 2.2, z: -10.55 }, fov: 36 },
  { frame: 306, pos: { x: -0.9, y: 2.38, z: -13.3 }, lookAt: { x: -2.8, y: 2.2, z: -10.55 }, fov: 36 },

  // Scene 3: Tight unobstructed close-up onto Raka's handlebar KELANA unit at (-2.8, 1.52, -11.38)
  { frame: 350, pos: { x: -1.76, y: 2.38, z: -11.04 }, lookAt: { x: -2.82, y: 1.52, z: -11.38 }, fov: 38 },
  { frame: 418, pos: { x: -1.8, y: 2.36, z: -11.08 }, lookAt: { x: -2.82, y: 1.52, z: -11.38 }, fov: 38 },
  // Pull back to reveal MQTT beam arcing to Server Tower + Amber PENDING pin above fallen tree
  { frame: 495, pos: { x: 4.2, y: 5.4, z: -4.8 }, lookAt: { x: -1.4, y: 2.4, z: -16.8 }, fov: 44 },

  // Scene 4: Front-3/4 orbit showing Dina's chunky R6 FOCUSED face pulling up + confirming 50% -> 100%
  { frame: 555, pos: { x: 2.0, y: 3.8, z: -14.2 }, lookAt: { x: -3.8, y: 1.9, z: -9.2 }, fov: 41 },
  { frame: 615, pos: { x: 3.8, y: 6.0, z: -4.5 }, lookAt: { x: -2.8, y: 1.7, z: -16.2 }, fov: 44 },
  { frame: 675, pos: { x: 3.0, y: 8.5, z: -2.0 }, lookAt: { x: -2.8, y: 1.5, z: -15.5 }, fov: 45 },

  // Scene 5A: HIGH BIRD'S-EYE TACTICAL MAP ZOOM-OUT!
  // Simultaneously shows Fallen Tree far ahead (z=-18), 52-unit 400m red corridor, green median,
  // Bima far behind (z=+44 -> +18) taking the distant Jalur Alternatif, and Sari free on the right!
  { frame: 725, pos: { x: -4.2, y: 47.0, z: 45.0 }, lookAt: { x: -4.2, y: 0.0, z: 6.0 }, fov: 46 },
  { frame: 842, pos: { x: -6.2, y: 43.0, z: 38.0 }, lookAt: { x: -6.0, y: 0.0, z: 4.0 }, fov: 46 },

  // Scene 5B: Swoop down to centered FRONT-3/4 REACTION shot on Bima cruising down distant Jalur Alternatif!
  { frame: 882, pos: { x: -19.2, y: 2.95, z: -0.6 }, lookAt: { x: -14.2, y: 1.85, z: 5.8 }, fov: 39 },
  { frame: 946, pos: { x: -24.8, y: 2.95, z: -8.2 }, lookAt: { x: -20.2, y: 1.85, z: -2.2 }, fov: 39 },

  // Scene 6: Clean 3/4 view framing Fallen Tree & Raka LEFT, right 44% clear for Live Web Portal SSE mockup
  { frame: 998, pos: { x: 2.4, y: 4.4, z: -3.2 }, lookAt: { x: 0.4, y: 1.75, z: -15.0 }, fov: 42 },
  { frame: 1145, pos: { x: 2.8, y: 3.8, z: -5.5 }, lookAt: { x: -1.0, y: 1.65, z: -9.5 }, fov: 41 },

  // Scene 7: Seamless glide back to EXACT Frame 0 Front-3/4 Hero pose!
  { frame: 1295, pos: { x: 2.6, y: 3.1, z: -10.2 }, lookAt: { x: -2.8, y: 1.65, z: -1.4 }, fov: 40 },
  { frame: 1350, pos: { x: 2.6, y: 3.1, z: -10.2 }, lookAt: { x: -2.8, y: 1.65, z: -1.4 }, fov: 40 },
];

export function getCameraState(frame: number): CameraState {
  const f = clamp(frame, 0, DURATION_FRAMES);
  for (let i = 0; i < CAM_KEYS.length - 1; i++) {
    const a = CAM_KEYS[i];
    const b = CAM_KEYS[i + 1];
    if (f >= a.frame && f <= b.frame) {
      const t = smootherstep((f - a.frame) / Math.max(1, b.frame - a.frame));
      return {
        pos: lerpVec3(a.pos, b.pos, t),
        lookAt: lerpVec3(a.lookAt, b.lookAt, t),
        fov: lerp(a.fov, b.fov, t),
      };
    }
  }
  const last = CAM_KEYS[CAM_KEYS.length - 1];
  return { pos: last.pos, lookAt: last.lookAt, fov: last.fov };
}

export interface RiderState {
  visible: boolean;
  x: number;
  z: number;
  yaw: number;
  lean: number;
  pitch: number;
  wheelSpin: number;
  braking: boolean;
  ledMode: LedVisualMode;
  pressedBtn: number;
  handAction: 'GRIP' | 'PRESS_RED' | 'PRESS_GREEN' | 'PRESS_BLACK' | 'THUMBS_UP';
  handProgress: number;
  buzzerRings: boolean;
  expression: FaceExpression;
  badge: 'NONE' | 'EXCLAIM' | 'CHECK';
}

export interface HazardState {
  propsScale: number;
  propsZ: number;
  treeFallProgress: number; // 0 = standing upright on left sidewalk, 1 = fallen flat across left carriageway!
  pinState: 'NONE' | 'PENDING' | 'CONFIRMED';
  pinScale: number;
  coneOpacity: number;
  mqttPulse1Progress: number;
  mqttPulse2Progress: number;
  clearWaveProgress: number;
  altRoadOpacity: number;
}

export function getHazardState(frame: number): HazardState {
  const scroll = getRoadScroll(frame);
  const stopScroll = getRoadScroll(245);

  const distBeforeStop = stopScroll - scroll;
  const propsZ = HAZARD_Z - distBeforeStop;

  let propsScale = 0;
  if (frame >= 130 && frame < 1090) {
    const enter = rangeProgress(frame, 132, 156);
    const exit = 1 - rangeProgress(frame, 1045, 1085);
    propsScale = enter * exit;
  }

  // Gravity-accelerated timber fall right in front of Raka (f=160..196), zero cones!
  const rawFall = clamp((frame - 160) / 36, 0, 1);
  const treeFallProgress = clamp(rawFall * rawFall * (2.2 - 1.2 * rawFall), 0, 1);

  let pinState: 'NONE' | 'PENDING' | 'CONFIRMED' = 'NONE';
  let pinScale = 0;
  if (frame >= 420 && frame < 1065) {
    pinState = frame >= 595 ? 'CONFIRMED' : 'PENDING';
    const popIn = rangeProgress(frame, 420, 448);
    const popOut = 1 - rangeProgress(frame, 1040, 1065);
    pinScale = popIn * popOut;
  }

  const coneIn = rangeProgress(frame, 598, 635);
  const coneOut = 1 - rangeProgress(frame, 1035, 1065);
  const coneOpacity = coneIn * coneOut;

  const mqttPulse1Progress =
    frame >= 390 && frame <= 445 ? clamp((frame - 390) / 55, 0, 1) : -1;
  const mqttPulse2Progress =
    frame >= 575 && frame <= 615 ? clamp((frame - 575) / 40, 0, 1) : -1;
  const clearWaveProgress =
    frame >= 1035 && frame <= 1095 ? clamp((frame - 1035) / 60, 0, 1) : -1;

  const altIn = rangeProgress(frame, 665, 720);
  const altOut = 1 - rangeProgress(frame, 965, 1010);
  const altRoadOpacity = altIn * altOut;

  return {
    propsScale,
    propsZ,
    treeFallProgress,
    pinState,
    pinScale,
    coneOpacity,
    mqttPulse1Progress,
    mqttPulse2Progress,
    clearWaveProgress,
    altRoadOpacity,
  };
}

// Raka (Pengendara #1 — Blue Jacket, White Helmet, Red Scooter)
export function getRakaState(frame: number): RiderState {
  const scroll = getRoadScroll(frame);

  // Cruises at z = -2.5 in Scene 1 & Scene 7; brakes safely to z = -10.8 before fallen tree at z = -18.0
  let z = -2.5;
  if (frame >= 165 && frame < 245) {
    z = lerp(-2.5, -10.8, rangeProgress(frame, 165, 245));
  } else if (frame >= 245 && frame < 1075) {
    z = -10.8;
  } else if (frame >= 1075 && frame < 1230) {
    z = lerp(-10.8, -2.5, rangeProgress(frame, 1075, 1230));
  }

  const braking = frame >= 168 && frame <= 260;
  const pitch = braking ? -0.068 * Math.sin(rangeProgress(frame, 168, 260) * Math.PI) : 0;

  let handAction: RiderState['handAction'] = 'GRIP';
  let handProgress = 0;
  let pressedBtn = -1;
  if (frame >= 365 && frame <= 415) {
    handAction = 'PRESS_RED';
    handProgress = Math.sin(clamp((frame - 365) / 50, 0, 1) * Math.PI);
    if (frame >= 383 && frame <= 398) pressedBtn = 0;
  } else if (frame >= 1015 && frame <= 1060) {
    handAction = 'PRESS_GREEN';
    handProgress = Math.sin(clamp((frame - 1015) / 45, 0, 1) * Math.PI);
    if (frame >= 1030 && frame <= 1046) pressedBtn = 4;
  }

  let ledMode: LedVisualMode = 'CLEAR_GREEN';
  if (frame >= 388 && frame <= 405) ledMode = 'FLASH_GREEN';
  else if (frame > 405 && frame < 595) ledMode = 'PENDING_AMBER';
  else if (frame >= 595 && frame < 1035) ledMode = 'CONFIRMED_RED_FAST';
  else if (frame >= 1035 && frame <= 1052) ledMode = 'FLASH_GREEN';

  let expression: FaceExpression = 'HAPPY';
  let badge: RiderState['badge'] = 'NONE';
  if (frame >= 175 && frame < 325) {
    expression = 'SHOCKED';
    if (frame >= 225 && frame <= 315) badge = 'EXCLAIM';
  } else if (frame >= 325 && frame < 1035) {
    expression = 'FOCUSED';
  } else if (frame >= 1035 && frame < 1140) {
    expression = 'RELIEVED';
    if (frame <= 1095) badge = 'CHECK';
  }

  const wheelSpin = (scroll / ROAD_TILE) * Math.PI * 2 * 4;

  return {
    visible: true,
    x: LANE_FORWARD_X,
    z,
    yaw: 0,
    lean: 0,
    pitch,
    wheelSpin,
    braking,
    ledMode,
    pressedBtn,
    handAction,
    handProgress,
    buzzerRings: false,
    expression,
    badge,
  };
}

// Dina (Pengendara #2 — Teal Jacket, White Helmet, Silver Scooter): confirms SW1 Red <= 50m
export function getDinaState(frame: number): RiderState {
  if (frame < 505 || frame > 1130) {
    return {
      visible: false,
      x: DINA_FORWARD_X,
      z: 24,
      yaw: 0,
      lean: 0,
      pitch: 0,
      wheelSpin: 0,
      braking: false,
      ledMode: 'CLEAR_GREEN',
      pressedBtn: -1,
      handAction: 'GRIP',
      handProgress: 0,
      buzzerRings: false,
      expression: 'HAPPY',
      badge: 'NONE',
    };
  }

  let z = -9.2;
  let wheelSpin = 0;
  let braking = false;
  if (frame < 562) {
    const t = rangeProgress(frame, 505, 562);
    z = lerp(4.0, -9.2, t);
    wheelSpin = t * 18;
    braking = frame > 535;
  } else if (frame <= 1065) {
    z = -9.2;
    wheelSpin = 18;
  } else {
    const t = rangeProgress(frame, 1065, 1130);
    z = lerp(-9.2, -32.0, t);
    wheelSpin = 18 + t * 24;
  }

  let handAction: RiderState['handAction'] = 'GRIP';
  let handProgress = 0;
  let pressedBtn = -1;
  if (frame >= 563 && frame <= 595) {
    handAction = 'PRESS_RED';
    handProgress = Math.sin(clamp((frame - 563) / 32, 0, 1) * Math.PI);
    if (frame >= 573 && frame <= 586) pressedBtn = 0;
  }

  let ledMode: LedVisualMode = 'PENDING_AMBER';
  if (frame >= 575 && frame <= 592) ledMode = 'FLASH_GREEN';
  else if (frame >= 595 && frame < 1038) ledMode = 'CONFIRMED_RED_FAST';
  else if (frame >= 1038) ledMode = 'CLEAR_GREEN';

  const expression: FaceExpression =
    frame < 550 ? 'SHOCKED' : frame < 1038 ? 'FOCUSED' : 'HAPPY';

  return {
    visible: true,
    x: DINA_FORWARD_X,
    z,
    yaw: 0,
    lean: 0,
    pitch: 0,
    wheelSpin,
    braking,
    ledMode,
    pressedBtn,
    handAction,
    handProgress,
    buzzerRings: false,
    expression,
    badge: frame >= 585 && frame <= 635 ? 'CHECK' : 'NONE',
  };
}

// Bima (Pengendara Searah Jauh di Belakang — Orange Jacket, Black Helmet, Blue Scooter)
// In Scene 5, Bima arrives FAR BEHIND (z = +44), enters the 400m corridor at z = +34,
// mutes at z = +23, and exits onto the DISTANT Jalur Alternatif at z = +18 (36 units before the fallen tree!)
export function getBimaState(frame: number): RiderState {
  const scroll = getRoadScroll(frame);

  if (frame < 165) {
    return {
      visible: true,
      x: LANE_FORWARD_X,
      z: 5.2,
      yaw: 0,
      lean: 0,
      pitch: 0,
      wheelSpin: (scroll / ROAD_TILE) * Math.PI * 2 * 4,
      braking: false,
      ledMode: 'CLEAR_GREEN',
      pressedBtn: -1,
      handAction: 'GRIP',
      handProgress: 0,
      buzzerRings: false,
      expression: 'HAPPY',
      badge: 'NONE',
    };
  }

  if (frame < 695) {
    const t = rangeProgress(frame, 165, 245);
    return {
      visible: frame < 235,
      x: LANE_FORWARD_X,
      z: lerp(5.2, 26.0, t),
      yaw: 0,
      lean: 0,
      pitch: 0,
      wheelSpin: (scroll / ROAD_TILE) * Math.PI * 2 * 4,
      braking: false,
      ledMode: 'CLEAR_GREEN',
      pressedBtn: -1,
      handAction: 'GRIP',
      handProgress: 0,
      buzzerRings: false,
      expression: 'HAPPY',
      badge: 'NONE',
    };
  }

  // Scene 5 (695..968): Approaches from FAR BEHIND (z=+44) -> Alert at z=+34 -> Distant exit at z=+18!
  if (frame < 970) {
    const pApproach = clamp((frame - 695) / 100, 0, 1); // 695..795: z 44.0 -> 18.5
    const pTurn = rangeProgress(frame, 790, 955);       // 790..955: turns left at z=18.5 out to (-21.5, -3.5)

    let x = LANE_FORWARD_X;
    let z = lerp(44.0, ALT_EXIT_Z + 0.5, pApproach);
    let yaw = 0;
    let lean = 0;

    if (frame >= 790) {
      // Follow exact 0.66 rad (38 deg) centerline of Alt Road starting from (-6.8, ALT_EXIT_Z)
      const distAlongAlt = pTurn * 24.0;
      x = lerp(LANE_FORWARD_X, -6.8 - Math.sin(0.66) * distAlongAlt, pTurn);
      z = lerp(ALT_EXIT_Z + 0.5, ALT_EXIT_Z - Math.cos(0.66) * distAlongAlt, pTurn);
      yaw = lerp(0, 0.66, clamp(pTurn * 2.2, 0, 1));
      lean = 0.22 * Math.sin(clamp(pTurn * 2.0, 0, 1) * Math.PI);
    }

    const inCone = frame >= 732; // Enters 400m corridor at z ≈ 34 (52 units before fallen tree!)
    const muted = frame >= 784;

    let handAction: RiderState['handAction'] = 'GRIP';
    let handProgress = 0;
    let pressedBtn = -1;
    if (frame >= 772 && frame <= 798) {
      handAction = 'PRESS_BLACK';
      handProgress = Math.sin(clamp((frame - 772) / 26, 0, 1) * Math.PI);
      if (frame >= 780 && frame <= 790) pressedBtn = 5;
    } else if (frame >= 862 && frame <= 955) {
      handAction = 'THUMBS_UP';
      handProgress = Math.sin(clamp((frame - 862) / 93, 0, 1) * Math.PI);
    }

    let ledMode: LedVisualMode = 'CLEAR_GREEN';
    if (frame >= 783 && frame <= 798) ledMode = 'FLASH_VIOLET';
    else if (inCone && frame < 855) ledMode = 'CONFIRMED_RED_FAST';
    else if (frame >= 855) ledMode = 'CLEAR_GREEN';

    let expression: FaceExpression = 'HAPPY';
    let badge: RiderState['badge'] = 'NONE';
    if (inCone && frame < 792) {
      expression = 'SHOCKED';
      badge = 'EXCLAIM';
    } else if (frame >= 792 && frame < 845) {
      expression = 'FOCUSED';
    } else if (frame >= 845) {
      expression = 'RELIEVED';
      badge = 'CHECK';
    }

    return {
      visible: true,
      x,
      z,
      yaw,
      lean,
      pitch: 0,
      wheelSpin: (frame - 695) * 0.45,
      braking: frame >= 735 && frame <= 790,
      ledMode,
      pressedBtn,
      handAction,
      handProgress,
      buzzerRings: inCone && !muted,
      expression,
      badge,
    };
  }

  // Scene 6–7: Rejoins behind Raka and lands on EXACT Frame 0 position (-2.8, 5.2)!
  if (frame < 1135) {
    return {
      visible: false,
      x: LANE_FORWARD_X,
      z: 24,
      yaw: 0,
      lean: 0,
      pitch: 0,
      wheelSpin: 0,
      braking: false,
      ledMode: 'CLEAR_GREEN',
      pressedBtn: -1,
      handAction: 'GRIP',
      handProgress: 0,
      buzzerRings: false,
      expression: 'HAPPY',
      badge: 'NONE',
    };
  }

  const tRejoin = rangeProgress(frame, 1135, 1265);
  return {
    visible: true,
    x: LANE_FORWARD_X,
    z: lerp(18.0, 5.2, tRejoin),
    yaw: 0,
    lean: 0,
    pitch: 0,
    wheelSpin: (scroll / ROAD_TILE) * Math.PI * 2 * 4,
    braking: false,
    ledMode: 'CLEAR_GREEN',
    pressedBtn: -1,
    handAction: 'GRIP',
    handProgress: 0,
    buzzerRings: false,
    expression: 'HAPPY',
    badge: 'NONE',
  };
}

// Sari (Pengendara Jalur Kanan / Berlawanan Arah, Terpisah Median Beton — Violet Jacket)
export function getSariState(frame: number): RiderState {
  if (frame < 705 || frame > 965) {
    return {
      visible: false,
      x: LANE_OPPOSITE_X,
      z: -32,
      yaw: Math.PI,
      lean: 0,
      pitch: 0,
      wheelSpin: 0,
      braking: false,
      ledMode: 'CLEAR_GREEN',
      pressedBtn: -1,
      handAction: 'GRIP',
      handProgress: 0,
      buzzerRings: false,
      expression: 'HAPPY',
      badge: 'NONE',
    };
  }

  const t = clamp((frame - 705) / 260, 0, 1);
  return {
    visible: true,
    x: LANE_OPPOSITE_X,
    z: lerp(-32.0, 42.0, t),
    yaw: Math.PI,
    lean: 0,
    pitch: 0,
    wheelSpin: (frame - 705) * 0.52,
    braking: false,
    ledMode: 'CLEAR_GREEN',
    pressedBtn: -1,
    handAction: 'GRIP',
    handProgress: 0,
    buzzerRings: false,
    expression: 'HAPPY',
    badge: 'NONE',
  };
}
