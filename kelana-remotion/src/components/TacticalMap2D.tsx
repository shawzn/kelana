import React from 'react';
import { AbsoluteFill, interpolate } from 'remotion';
import { clamp, lerp, smootherstep } from '../scene/timeline';

const FONT_SANS = "'Plus Jakarta Sans', 'Segoe UI', system-ui, -apple-system, sans-serif";
const FONT_MONO = "'JetBrains Mono', 'Cascadia Code', 'Consolas', monospace";

/**
 * Full-Screen 2D Flat City Map Overlay for Scene 5A (frames 705..855).
 * Smoothly crossfades + zooms out from the 3D bird's-eye camera to show a TRUE 400m city-scale map:
 * - Realistic connected Surabaya street grid (NO dead ends!):
 *   Main dual-carriageway arterial (North-South, with green center median) +
 *   Distant intersection far south of the fallen tree +
 *   Connected western Jalur Alternatif collector road looping north back toward the main corridor!
 * - Adam (Insiden Pohon Tumbang CONFIRMED 100%) far north (beyond line of sight)
 * - Sean 400 m far south -> gets alert well before intersection -> turns cleanly onto Jalur Alternatif
 * - Uril on the separated right carriageway (opposite direction 180 deg) -> stays steady GREEN
 */
export const TacticalMap2D: React.FC<{ frame: number }> = ({ frame }) => {
  if (frame < 702 || frame > 862) return null;

  const fadeIn = interpolate(frame, [705, 725], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const fadeOut = interpolate(frame, [840, 860], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const opacity = fadeIn * fadeOut;

  // Subtle map zoom-out on enter, zoom-in toward Sean on exit!
  const zoomIn = interpolate(frame, [705, 730], [1.14, 1.0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const zoomOut = interpolate(frame, [835, 860], [1.0, 1.18], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const scale = frame < 800 ? zoomIn : zoomOut;

  // --- Sean's realistic 400m journey on the 2D Map (1920x1080 SVG coordinates) ---
  // Main Arterial X: Left lane (Northbound) = 932, Median = 960, Right lane (Southbound) = 988
  // Fallen Tree (Adam): y = 185 (far north!)
  // 400m Alert Corridor: y = 185 .. 785 (600 px = 400 m!)
  // Distant Intersection (Simpang Alternatif): y = 635 (450 px = 300 m BEFORE the fallen tree!)
  // Sean enters bottom at y = 960 (f=705) -> crosses 400m boundary at y = 785 (f=732)
  // -> mutes at y = 695 (f=784) -> turns left at intersection y = 635 (f=792) onto connected Jalur Alternatif!
  let seanX = 932;
  let seanY = 955;
  let seanAngle = 0; // 0 deg = facing North (up)

  if (frame <= 792) {
    const t = clamp((frame - 705) / (792 - 705), 0, 1);
    seanY = lerp(890, 635, t);
    seanX = 932;
    seanAngle = 0;
  } else {
    // Smooth turn left onto western avenue (x: 932 -> 520, y: 635 -> 635) then north (y: 635 -> 380)
    const tTurn = clamp((frame - 792) / 68, 0, 1);
    if (tTurn < 0.58) {
      const p = smootherstep(tTurn / 0.58);
      seanX = lerp(932, 520, p);
      seanY = 635 - Math.sin(p * Math.PI) * 14;
      seanAngle = lerp(0, -90, clamp(p * 2.2, 0, 1));
    } else {
      const p = smootherstep((tTurn - 0.58) / 0.42);
      seanX = 520;
      seanY = lerp(635, 360, p);
      seanAngle = lerp(-90, 0, clamp(p * 2.2, 0, 1));
    }
  }

  const seanAlert = frame >= 732;
  const seanMuted = frame >= 784;
  const seanOnAlt = frame >= 808;

  // --- Uril's journey on Opposite Right Carriageway (Southbound, x = 988, cleanly above bottom HUD!) ---
  const urilT = clamp((frame - 715) / 145, 0, 1);
  const urilX = 988;
  const urilY = lerp(310, 795, urilT);

  const pulse = (frame % 24) / 24;
  const ringR1 = 18 + pulse * 58;
  const ringR2 = 18 + ((pulse + 0.5) % 1) * 58;

  return (
    <AbsoluteFill
      style={{
        opacity,
        backgroundColor: '#0c1629',
        fontFamily: FONT_SANS,
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          width: '100%',
          height: '100%',
          transform: `scale(${scale})`,
          transformOrigin: '45% 58%',
        }}
      >
        <svg width="1920" height="1080" viewBox="0 0 1920 1080">
          <defs>
            <pattern id="cityGrid" width="80" height="80" patternUnits="userSpaceOnUse">
              <path d="M 80 0 L 0 0 0 80" fill="none" stroke="rgba(148,163,184,0.06)" strokeWidth="1" />
            </pattern>
            <linearGradient id="corridorGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ef4444" stopOpacity="0.48" />
              <stop offset="100%" stopColor="#ef4444" stopOpacity="0.18" />
            </linearGradient>
          </defs>

          {/* Map Base & Subtle Cartographic Grid */}
          <rect width="1920" height="1080" fill="#0f1b2e" />
          <rect width="1920" height="1080" fill="url(#cityGrid)" />

          {/* Urban City Blocks & Green Parks (realistic Surabaya blocks between roads) */}
          <g fill="#16243b" stroke="rgba(148,163,184,0.14)" strokeWidth="2">
            {/* Far West Blocks */}
            <rect x="70" y="90" width="380" height="220" rx="16" />
            <rect x="70" y="360" width="380" height="215" rx="16" />
            <rect x="70" y="695" width="380" height="230" rx="16" />
            {/* Mid-West Blocks (between Jalur Alternatif x=520 and Main Arterial x=900) */}
            <rect x="580" y="100" width="275" height="210" rx="16" />
            <rect x="580" y="360" width="275" height="215" rx="16" />
            <rect x="580" y="695" width="275" height="230" rx="16" />
            {/* East Blocks (east of Main Arterial x=1025) */}
            <rect x="1065" y="100" width="350" height="210" rx="16" />
            <rect x="1065" y="360" width="350" height="215" rx="16" />
            <rect x="1065" y="695" width="350" height="230" rx="16" />
            <rect x="1475" y="100" width="360" height="210" rx="16" />
            <rect x="1475" y="360" width="360" height="215" rx="16" />
            <rect x="1475" y="695" width="360" height="230" rx="16" />
          </g>
          {/* Green City Parks */}
          <rect x="615" y="395" width="205" height="145" rx="14" fill="rgba(34,197,94,0.13)" stroke="rgba(74,222,128,0.28)" strokeWidth="2" />
          <rect x="1110" y="135" width="260" height="140" rx="14" fill="rgba(34,197,94,0.12)" stroke="rgba(74,222,128,0.25)" strokeWidth="2" />

          {/* ===================== CONNECTED CITY ROAD NETWORK (ZERO DEAD ENDS!) ===================== */}
          {/* Secondary East-West Connecting Streets (full width 0..1920) */}
          <g stroke="#24344d" strokeLinecap="butt">
            {/* Northern Collector Street (y = 70) — reconnects Jalur Alternatif back to Main Arterial! */}
            <line x1="0" y1="68" x2="1920" y2="68" strokeWidth="44" />
            {/* Mid Collector Street (y = 335) */}
            <line x1="0" y1="335" x2="1920" y2="335" strokeWidth="36" />
            {/* Distant Main Intersection Street (y = 635 — 300 m BEFORE the Fallen Tree!) */}
            <line x1="0" y1="635" x2="1920" y2="635" strokeWidth="56" />
            {/* Far East North-South Street (x = 1445) */}
            <line x1="1445" y1="0" x2="1445" y2="1080" strokeWidth="38" />
          </g>

          {/* Western Jalur Alternatif Collector Avenue (x = 520, full North-South 0..1080, connected!) */}
          <line x1="520" y1="0" x2="520" y2="1080" stroke="#24344d" strokeWidth="56" />

          {/* Main Dual-Carriageway Surabaya Arterial (x = 960, full North-South 0..1080) */}
          <rect x="898" y="0" width="124" height="1080" fill="#2c3e58" />
          {/* Left Carriageway Lane Dash */}
          <line x1="932" y1="0" x2="932" y2="1080" stroke="rgba(248,250,252,0.28)" strokeWidth="2" strokeDasharray="16 14" />
          {/* Right Carriageway Lane Dash */}
          <line x1="988" y1="0" x2="988" y2="1080" stroke="rgba(248,250,252,0.28)" strokeWidth="2" strokeDasharray="16 14" />

          {/* Physical Green Center Median along Main Arterial (breaks cleanly only at main intersection y=635!) */}
          <rect x="952" y="0" width="16" height="602" fill="#22c55e" stroke="#e2e8f0" strokeWidth="3" />
          <rect x="952" y="668" width="16" height="412" fill="#22c55e" stroke="#e2e8f0" strokeWidth="3" />

          {/* ===================== HIGHLIGHTED CONNECTED JALUR ALTERNATIF ROUTE ===================== */}
          <path
            d="M 932 635 L 520 635 L 520 68 L 932 68"
            fill="none"
            stroke="#22c55e"
            strokeWidth="10"
            strokeDasharray="22 14"
            strokeDashoffset={-frame * 2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.92"
          />
          {/* Label for Jalur Alternatif */}
          <g transform="translate(275, 452)">
            <rect x="0" y="0" width="215" height="58" rx="14" fill="rgba(20, 83, 45, 0.92)" stroke="#4ade80" strokeWidth="2" />
            <text x="107" y="25" fill="#4ade80" fontSize="15" fontWeight="800" textAnchor="middle" letterSpacing="1">
              JALUR ALTERNATIF ↰
            </text>
            <text x="107" y="45" fill="#dcfce7" fontSize="14" fontWeight="600" textAnchor="middle">
              Tersambung ke Utara
            </text>
          </g>

          {/* ===================== 400M DIRECTIONAL ALERT CORRIDOR (LEFT CARRIAGEWAY ONLY!) ===================== */}
          <rect x="900" y="185" width="52" height="600" fill="url(#corridorGrad)" stroke="#ff2a3c" strokeWidth="3" />
          {/* 400m Entry Boundary Line */}
          <line x1="870" y1="785" x2="960" y2="785" stroke="#ff2a3c" strokeWidth="4" strokeDasharray="8 6" />

          {/* 400 m Scale Distance Ruler on Right-Left of Corridor (proves beyond line of sight!) */}
          <g>
            <line x1="835" y1="185" x2="835" y2="785" stroke="#f87171" strokeWidth="3" strokeDasharray="10 8" />
            <line x1="820" y1="185" x2="850" y2="185" stroke="#f87171" strokeWidth="3" />
            <line x1="820" y1="785" x2="850" y2="785" stroke="#f87171" strokeWidth="3" />
            <rect x="650" y="455" width="170" height="60" rx="14" fill="rgba(127, 29, 29, 0.92)" stroke="#f87171" strokeWidth="2" />
            <text x="735" y="481" fill="#ffffff" fontSize="20" fontWeight="900" textAnchor="middle" fontFamily={FONT_MONO}>
              JARAK 400 m
            </text>
            <text x="735" y="502" fill="#fecaca" fontSize="13" fontWeight="700" textAnchor="middle">
              Di Luar Pandangan Mata
            </text>
          </g>

          {/* ===================== TITIK INSIDEN: ADAM (POHON TUMBANG CONFIRMED 100%) ===================== */}
          <g transform="translate(932, 185)">
            <circle cx="0" cy="0" r={ringR1} fill="none" stroke="#ef4444" strokeWidth="3" opacity={1 - pulse} />
            <circle cx="0" cy="0" r="24" fill="#ef4444" stroke="#ffffff" strokeWidth="4" />
            <text x="0" y="7" fill="#ffffff" fontSize="22" fontWeight="900" textAnchor="middle">!</text>
            {/* Callout Tag */}
            <g transform="translate(-310, -34)">
              <rect x="0" y="0" width="275" height="68" rx="16" fill="rgba(15, 23, 42, 0.92)" stroke="#ef4444" strokeWidth="2.5" />
              <text x="16" y="28" fill="#fca5a5" fontSize="16" fontWeight="800">
                ● INSIDEN: POHON TUMBANG
              </text>
              <text x="16" y="51" fill="#e2e8f0" fontSize="14" fontWeight="600">
                Dilaporkan Adam + Pelapor #2 (100%)
              </text>
            </g>
          </g>

          {/* ===================== SEAN (400m FAR SOUTH -> ALERT -> TURNS AT INTERSECTION) ===================== */}
          <g transform={`translate(${seanX}, ${seanY})`}>
            {/* Alert / Buzzer Ripples when Sean hits 400m boundary before mute! */}
            {seanAlert && !seanMuted && (
              <>
                <circle cx="0" cy="0" r={ringR1 * 1.15} fill="none" stroke="#ff2a3c" strokeWidth="4" opacity={1 - pulse} />
                <circle cx="0" cy="0" r={ringR2 * 1.15} fill="none" stroke="#fb7185" strokeWidth="3" opacity={1 - ((pulse + 0.5) % 1)} />
              </>
            )}
            {/* Directional Marker for Sean */}
            <g transform={`rotate(${seanAngle})`}>
              <circle
                cx="0"
                cy="0"
                r="22"
                fill={seanOnAlt ? '#22c55e' : seanAlert ? '#ef4444' : '#f97316'}
                stroke="#ffffff"
                strokeWidth="4"
              />
              <polygon points="0,-12 9,8 0,3 -9,8" fill="#ffffff" />
            </g>
            {/* Floating Rider Tag on LEFT of Sean so it never overlaps Uril on the right! */}
            <g transform={seanOnAlt ? 'translate(-232, -24)' : 'translate(-236, -24)'}>
              <rect
                x="0"
                y="0"
                width="202"
                height="48"
                rx="12"
                fill="rgba(15, 23, 42, 0.94)"
                stroke={seanOnAlt ? '#4ade80' : seanAlert ? '#f87171' : '#fb923c'}
                strokeWidth="2"
              />
              <text x="14" y="21" fill="#ffffff" fontSize="16" fontWeight="800">
                SEAN {seanOnAlt ? '✓ AMAN' : seanMuted ? '(MUTE)' : seanAlert ? '⚡ ALERT!' : ''}
              </text>
              <text x="14" y="39" fill="#cbd5e1" fontSize="13" fontWeight="600">
                {seanOnAlt ? 'Masuk Jalur Alternatif' : 'Searah · 400 m di belakang'}
              </text>
            </g>
          </g>

          {/* ===================== URIL (OPPOSITE CARRIAGEWAY, SEPARATED BY MEDIAN — GREEN!) ===================== */}
          <g transform={`translate(${urilX}, ${urilY})`}>
            <circle cx="0" cy="0" r="34" fill="rgba(34,197,94,0.18)" stroke="#4ade80" strokeWidth="2.5" />
            <g transform="rotate(180)">
              <circle cx="0" cy="0" r="20" fill="#8b5cf6" stroke="#ffffff" strokeWidth="4" />
              <polygon points="0,-11 8,7 0,3 -8,7" fill="#ffffff" />
            </g>
            <g transform="translate(38, -24)">
              <rect x="0" y="0" width="232" height="48" rx="12" fill="rgba(15, 23, 42, 0.92)" stroke="#4ade80" strokeWidth="2" />
              <text x="14" y="21" fill="#4ade80" fontSize="16" fontWeight="800">
                URIL · 8-LED HIJAU ✓
              </text>
              <text x="14" y="39" fill="#cbd5e1" fontSize="13" fontWeight="600">
                Berlawanan 180° · Terpisah Median
              </text>
            </g>
          </g>

          {/* Road Name Labels */}
          <text x="1038" y="235" fill="rgba(148,163,184,0.65)" fontSize="15" fontWeight="700" fontFamily={FONT_MONO}>
            JL. UTAMA (2 ARAH + MEDIAN)
          </text>
          <text x="548" y="608" fill="rgba(74,222,128,0.88)" fontSize="15" fontWeight="800" fontFamily={FONT_MONO}>
            SIMPANG ALTERNATIF (300 m SEBELUM INSIDEN)
          </text>
        </svg>
      </div>
    </AbsoluteFill>
  );
};
