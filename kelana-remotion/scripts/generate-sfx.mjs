#!/usr/bin/env node
/**
 * Synthesizes clean, copyright-free 16-bit PCM 44.1 kHz WAV SFX files for KELANA Remotion video.
 * Zero external downloads required.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '..', 'public', 'sfx');
fs.mkdirSync(OUT_DIR, { recursive: true });

const SR = 44100;

function writeWav(filename, samples) {
  const numSamples = samples.length;
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); // PCM chunk
  buf.writeUInt16LE(1, 20);  // PCM format
  buf.writeUInt16LE(1, 22);  // Mono
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  fs.writeFileSync(path.join(OUT_DIR, filename), buf);
}

function makeBuf(durationSec, fn) {
  const n = Math.floor(durationSec * SR);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = fn(i / SR, durationSec);
  }
  return out;
}

// 1. Tactile Omron button click (crisp mechanical snap + short confirmation blip)
writeWav(
  'click.wav',
  makeBuf(0.16, (t) => {
    const snap = Math.exp(-t * 160) * Math.sin(2 * Math.PI * 1900 * t) * 0.55;
    const blip =
      t > 0.025
        ? Math.exp(-(t - 0.025) * 35) * Math.sin(2 * Math.PI * 1320 * (t - 0.025)) * 0.35
        : 0;
    return snap + blip;
  })
);

// 2. MQTT publish chime (ascending two-note clean digital ping)
writeWav(
  'mqtt-send.wav',
  makeBuf(0.42, (t) => {
    const n1 = Math.exp(-t * 14) * Math.sin(2 * Math.PI * 660 * t) * 0.32;
    const n2 =
      t > 0.09
        ? Math.exp(-(t - 0.09) * 11) * Math.sin(2 * Math.PI * 990 * (t - 0.09)) * 0.36
        : 0;
    return n1 + n2;
  })
);

// 3. Confirmed 100% verification chord (warm confident major triad)
writeWav(
  'confirmed.wav',
  makeBuf(0.75, (t) => {
    const env = Math.min(1, t / 0.015) * Math.exp(-t * 4.5);
    const f1 = Math.sin(2 * Math.PI * 523.25 * t); // C5
    const f2 = Math.sin(2 * Math.PI * 659.25 * t); // E5
    const f3 = Math.sin(2 * Math.PI * 783.99 * t); // G5
    return env * (f1 * 0.28 + f2 * 0.24 + f3 * 0.22);
  })
);

// 4. Authentic KELANA buzzer alert pattern (rhythmic double-beep x3, soft-clipped)
writeWav(
  'buzzer-alert.wav',
  makeBuf(1.9, (t) => {
    const cycle = t % 0.52;
    const beep1 = cycle >= 0.0 && cycle < 0.09;
    const beep2 = cycle >= 0.14 && cycle < 0.23;
    if (!beep1 && !beep2) return 0;
    const localT = beep1 ? cycle : cycle - 0.14;
    const env = Math.min(1, localT / 0.006) * Math.min(1, (0.09 - localT) / 0.008);
    // Warm square-ish piezo harmonic at 2150 Hz
    const raw =
      Math.sin(2 * Math.PI * 2150 * t) * 0.7 +
      Math.sin(2 * Math.PI * 4300 * t) * 0.18;
    return env * raw * 0.26;
  })
);

// 5. Mute click (gentle descending pip)
writeWav(
  'mute.wav',
  makeBuf(0.24, (t) => {
    const env = Math.min(1, t / 0.008) * Math.exp(-t * 16);
    const freq = 760 - t * 900;
    return env * Math.sin(2 * Math.PI * freq * t) * 0.35;
  })
);

// 6. Clear / Aman chime (bright airy major 9th chord)
writeWav(
  'clear-chime.wav',
  makeBuf(1.1, (t) => {
    const env = Math.min(1, t / 0.02) * Math.exp(-t * 3.1);
    const c5 = Math.sin(2 * Math.PI * 523.25 * t) * 0.22;
    const g5 = Math.sin(2 * Math.PI * 783.99 * t) * 0.20;
    const b5 = t > 0.07 ? Math.sin(2 * Math.PI * 987.77 * (t - 0.07)) * Math.exp(-(t - 0.07) * 3.5) * 0.16 : 0;
    const d6 = t > 0.14 ? Math.sin(2 * Math.PI * 1174.66 * (t - 0.14)) * Math.exp(-(t - 0.14) * 3.8) * 0.14 : 0;
    return env * (c5 + g5) + b5 + d6;
  })
);

// 7. Seamless 45.0s gentle ambient synth bed (exact integer cycles at 45.0s -> zero click at loop boundary)
writeWav(
  'ambient-bed.wav',
  makeBuf(45.0, (t, dur) => {
    // Frequencies chosen so f * 45.0 is an exact integer -> mathematically seamless loop!
    const f1 = 110.0;       // A2 (4950 cycles)
    const f2 = 165.0;       // E3 (7425 cycles)
    const f3 = 220.0;       // A3 (9900 cycles)
    const f4 = 275.0;       // ~C#4 (12375 cycles)
    const lfo = 0.55 + 0.45 * Math.sin((2 * Math.PI * 3 * t) / dur);
    const pad =
      Math.sin(2 * Math.PI * f1 * t) * 0.055 +
      Math.sin(2 * Math.PI * f2 * t) * 0.038 +
      Math.sin(2 * Math.PI * f3 * t) * 0.025 * lfo +
      Math.sin(2 * Math.PI * f4 * t) * 0.014 * (1 - lfo * 0.4);
    return pad;
  })
);

console.log('Generated 7 WAV SFX files in', OUT_DIR);
