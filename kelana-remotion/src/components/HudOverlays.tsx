import React from 'react';
import { AbsoluteFill, interpolate, spring, useVideoConfig } from 'remotion';
import { computeLedStripColors } from '../scene/KelanaDevice3D';
import { LedVisualMode, clamp } from '../scene/timeline';

const FONT_SANS = "'Plus Jakarta Sans', 'Segoe UI', system-ui, -apple-system, sans-serif";
const FONT_MONO = "'JetBrains Mono', 'Cascadia Code', 'Consolas', monospace";

const glassStyle: React.CSSProperties = {
  background: 'rgba(9, 15, 29, 0.82)',
  backdropFilter: 'blur(14px)',
  border: '1px solid rgba(148, 163, 184, 0.24)',
  borderRadius: 22,
  boxShadow: '0 22px 60px rgba(0, 0, 0, 0.48)',
  color: '#f8fafc',
  fontFamily: FONT_SANS,
};

function windowOpacity(frame: number, inStart: number, inEnd: number, outStart: number, outEnd: number): number {
  if (frame < inStart || frame > outEnd) return 0;
  if (frame < inEnd) return interpolate(frame, [inStart, inEnd], [0, 1]);
  if (frame > outStart) return interpolate(frame, [outStart, outEnd], [1, 0]);
  return 1;
}

const LiveLedBar: React.FC<{ frame: number; mode: LedVisualMode; size?: number }> = ({
  frame,
  mode,
  size = 24,
}) => {
  const leds = computeLedStripColors(frame, mode);
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '8px 14px',
        background: '#050914',
        borderRadius: 999,
        border: '1px solid rgba(148,163,184,0.22)',
      }}
    >
      {leds.map((l, idx) => (
        <div
          key={idx}
          style={{
            width: size,
            height: size * 0.62,
            borderRadius: 5,
            background: l.color,
            boxShadow: l.intensity > 1 ? `0 0 14px ${l.color}` : 'none',
          }}
        />
      ))}
    </div>
  );
};

export const HudOverlays: React.FC<{ frame: number }> = ({ frame }) => {
  const { fps } = useVideoConfig();

  // Persistent compact top-left KELANA corner brand (hidden during Scene 1 hero & Scene 7 loop bridge)
  const cornerBrandOp = windowOpacity(frame, 145, 170, 1215, 1255);

  // Scene 1 (0..145): Hero Lockup — starts at opacity 0 on frame 0 for seamless loop!
  const s1Op = windowOpacity(frame, 8, 30, 118, 145);
  const s1Slide = interpolate(
    spring({ frame: Math.max(0, frame - 8), fps, config: { damping: 16, stiffness: 120 } }),
    [0, 1],
    [28, 0]
  );

  // Scene 2 (170..305): Hazard & LM393 Rain Callout
  const s2Op = windowOpacity(frame, 175, 200, 282, 305);

  // Scene 3 (325..505): Close-up 1-Press Red Button & MQTT QoS 1 -> PENDING 50%
  const s3Op = windowOpacity(frame, 325, 350, 480, 505);
  const s3Pressed = frame >= 385;
  const s3LedMode: LedVisualMode =
    frame >= 388 && frame <= 405
      ? 'FLASH_GREEN'
      : frame > 405
      ? 'PENDING_AMBER'
      : 'CLEAR_GREEN';

  // Scene 4 (515..690): Anti-Hoax Multi-Reporter 50% -> 100% CONFIRMED
  const s4Op = windowOpacity(frame, 515, 540, 665, 690);
  const s4Confirmed = frame >= 595;
  const trustPct = Math.round(interpolate(frame, [575, 608], [50, 100], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }));

  // Scene 5 (705..958): Bird's-Eye Map Overview + Bima Distant Alternative Exit vs Sari
  const s5Op = windowOpacity(frame, 705, 728, 932, 958);
  const s5MapBannerOp = windowOpacity(frame, 712, 732, 825, 845);
  const bimaAlert = frame >= 732;
  const bimaMuted = frame >= 784;
  const bimaSafe = frame >= 838;
  const bimaHudLed: LedVisualMode =
    frame >= 783 && frame <= 798
      ? 'FLASH_VIOLET'
      : bimaAlert && !bimaSafe
      ? 'CONFIRMED_RED_FAST'
      : 'CLEAR_GREEN';

  // Scene 6A (968..1130): Live Web Portal SSE Mockup (Right side)
  const s6PortalOp = windowOpacity(frame, 968, 995, 1102, 1130);
  const s6Cleared = frame >= 1040;

  // Scene 6B (1095..1245): Closing Tech Strip & Team Credit
  const s6CreditOp = windowOpacity(frame, 1095, 1125, 1210, 1245);

  return (
    <AbsoluteFill style={{ pointerEvents: 'none', fontFamily: FONT_SANS }}>
      {/* Subtle Bottom Cinematic Scrim so crisp text always stays legible over bright sunny daylight */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background:
            'linear-gradient(180deg, rgba(15,23,42,0.22) 0%, rgba(15,23,42,0) 16%, rgba(15,23,42,0) 76%, rgba(15,23,42,0.52) 100%)',
        }}
      />

      {/* Persistent Compact Brand Pill (Scene 2..6) */}
      {cornerBrandOp > 0.01 && (
        <div
          style={{
            position: 'absolute',
            top: 34,
            left: 44,
            opacity: cornerBrandOp,
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            padding: '10px 20px',
            ...glassStyle,
            borderRadius: 999,
          }}
        >
          <div
            style={{
              width: 12,
              height: 12,
              borderRadius: '50%',
              background: '#22c55e',
              boxShadow: '0 0 12px #22c55e',
            }}
          />
          <span style={{ fontSize: 22, fontWeight: 800, letterSpacing: '0.06em' }}>KELANA</span>
          <span style={{ fontSize: 16, color: '#94a3b8', fontWeight: 600 }}>
            Smart Road Alert · Surabaya
          </span>
        </div>
      )}

      {/* ===================== SCENE 1: OPENING HERO LOCKUP ===================== */}
      {s1Op > 0.01 && (
        <div
          style={{
            position: 'absolute',
            left: 64,
            bottom: 68,
            opacity: s1Op,
            transform: `translateY(${s1Slide}px)`,
            maxWidth: 880,
          }}
        >
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 12,
              padding: '10px 20px',
              marginBottom: 20,
              ...glassStyle,
              borderRadius: 999,
            }}
          >
            <LiveLedBar frame={frame} mode="CLEAR_GREEN" size={16} />
            <span style={{ fontSize: 19, fontWeight: 700, color: '#4ade80', letterSpacing: '0.04em' }}>
              8-LED: JALUR AMAN
            </span>
          </div>
          <div
            style={{
              fontSize: 92,
              fontWeight: 900,
              lineHeight: 0.98,
              letterSpacing: '-0.03em',
              color: '#ffffff',
              textShadow: '0 10px 36px rgba(0,0,0,0.65)',
            }}
          >
            kelana
          </div>
          <div
            style={{
              marginTop: 14,
              fontSize: 34,
              fontWeight: 600,
              color: '#e2e8f0',
              textShadow: '0 6px 24px rgba(0,0,0,0.65)',
            }}
          >
            Lapor 1 Tekan. Waspada Tanpa Tatap Layar.
          </div>
        </div>
      )}

      {/* ===================== SCENE 2: FALLEN TREE (PURE INSIDEN / HALANGAN) ===================== */}
      {s2Op > 0.01 && (
        <div
          style={{
            position: 'absolute',
            left: 44,
            bottom: 52,
            opacity: s2Op,
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          <div
            style={{
              ...glassStyle,
              padding: '22px 30px',
              borderColor: 'rgba(239, 68, 68, 0.58)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <div
                style={{
                  width: 16,
                  height: 16,
                  borderRadius: '50%',
                  background: '#ef4444',
                  boxShadow: '0 0 16px #ef4444',
                }}
              />
              <span style={{ fontSize: 32, fontWeight: 800, color: '#ffffff' }}>
                Pohon Tumbang Menghalangi Jalan!
              </span>
            </div>
            <div style={{ marginTop: 10, fontSize: 21, color: '#cbd5e1', fontWeight: 500 }}>
              Adam langsung melapor dari stang tanpa menatap layar ponsel
            </div>
          </div>

          {/* Strict Category Badge matching KELANA Brief */}
          <div
            style={{
              ...glassStyle,
              alignSelf: 'flex-start',
              padding: '12px 22px',
              borderRadius: 999,
              borderColor: 'rgba(239, 68, 68, 0.55)',
              display: 'flex',
              alignItems: 'center',
              gap: 12,
            }}
          >
            <span
              style={{
                width: 14,
                height: 14,
                borderRadius: '50%',
                background: '#ef4444',
                boxShadow: '0 0 12px #ef4444',
              }}
            />
            <span style={{ fontSize: 19, fontWeight: 700, color: '#fca5a5' }}>
              Kategori: INSIDEN / HALANGAN · Tombol SW1 Merah
            </span>
          </div>
        </div>
      )}

      {/* ===================== SCENE 3: 1-PRESS RED BUTTON & MQTT ===================== */}
      {s3Op > 0.01 && (
        <div
          style={{
            position: 'absolute',
            right: 48,
            bottom: 52,
            opacity: s3Op,
            width: 650,
            ...glassStyle,
            padding: '24px 28px',
            borderColor: s3Pressed ? 'rgba(245, 158, 11, 0.55)' : 'rgba(148, 163, 184, 0.25)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <span style={{ fontSize: 20, fontWeight: 800, color: '#94a3b8', letterSpacing: '0.06em' }}>
              UNIT STANG KELANA · 6 TOMBOL FISIK
            </span>
            <span
              style={{
                padding: '6px 14px',
                borderRadius: 999,
                fontSize: 17,
                fontWeight: 800,
                background: s3Pressed ? 'rgba(239,68,68,0.22)' : 'rgba(34,197,94,0.18)',
                color: s3Pressed ? '#fca5a5' : '#86efac',
                border: `1px solid ${s3Pressed ? 'rgba(239,68,68,0.5)' : 'rgba(34,197,94,0.4)'}`,
              }}
            >
              {s3Pressed ? 'SW1 MERAH DITEKAN' : 'SIAGA'}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 18 }}>
            <LiveLedBar frame={frame} mode={s3LedMode} size={26} />
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 28, fontWeight: 900, color: s3Pressed ? '#fbbf24' : '#4ade80' }}>
                {s3Pressed ? 'PENDING 50%' : 'HIJAU AMAN'}
              </div>
              <div style={{ fontSize: 17, color: '#94a3b8', fontWeight: 600 }}>
                {s3Pressed ? '1 Pelapor (Adam)' : '8-LED WS2812'}
              </div>
            </div>
          </div>

          {s3Pressed && (
            <div
              style={{
                marginTop: 18,
                padding: '12px 16px',
                borderRadius: 14,
                background: 'rgba(14, 165, 233, 0.12)',
                border: '1px solid rgba(56, 189, 248, 0.35)',
                fontFamily: FONT_MONO,
                fontSize: 17,
                color: '#7dd3fc',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <span>PUB kelana/v1/dev/kl-0ae6d1/report</span>
              <span style={{ color: '#4ade80', fontWeight: 700 }}>QoS 1 ✓</span>
            </div>
          )}
        </div>
      )}

      {/* ===================== SCENE 4: ANTI-HOAX 50% -> 100% CONFIRMED ===================== */}
      {s4Op > 0.01 && (
        <div
          style={{
            position: 'absolute',
            right: 48,
            bottom: 52,
            opacity: s4Op,
            width: 660,
            ...glassStyle,
            padding: '26px 30px',
            borderColor: s4Confirmed ? 'rgba(239, 68, 68, 0.65)' : 'rgba(245, 158, 11, 0.45)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 20, fontWeight: 800, color: '#94a3b8', letterSpacing: '0.06em' }}>
              VALIDASI SPASIAL ANTI-HOAX
            </span>
            <span
              style={{
                fontSize: 28,
                fontWeight: 900,
                fontVariantNumeric: 'tabular-nums',
                color: s4Confirmed ? '#ff4d5a' : '#fbbf24',
              }}
            >
              {s4Confirmed ? 'CONFIRMED' : 'PENDING'} {trustPct}%
            </span>
          </div>

          {/* Progress Bar */}
          <div
            style={{
              marginTop: 14,
              height: 16,
              borderRadius: 999,
              background: 'rgba(255,255,255,0.1)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                height: '100%',
                width: `${trustPct}%`,
                borderRadius: 999,
                background: s4Confirmed
                  ? 'linear-gradient(90deg, #f59e0b 0%, #ef4444 100%)'
                  : '#f59e0b',
                boxShadow: s4Confirmed ? '0 0 22px #ef4444' : '0 0 14px #f59e0b',
              }}
            />
          </div>

          {/* Reporter Chips */}
          <div style={{ display: 'flex', gap: 14, marginTop: 18 }}>
            <div
              style={{
                flex: 1,
                padding: '12px 16px',
                borderRadius: 14,
                background: 'rgba(37, 99, 235, 0.18)',
                border: '1px solid rgba(96, 165, 250, 0.4)',
                fontSize: 18,
                fontWeight: 700,
              }}
            >
              ✓ Pelapor #1 (Adam) <span style={{ color: '#93c5fd', float: 'right' }}>+1.0</span>
            </div>
            <div
              style={{
                flex: 1,
                padding: '12px 16px',
                borderRadius: 14,
                background: frame >= 575 ? 'rgba(13, 148, 136, 0.22)' : 'rgba(255,255,255,0.05)',
                border: `1px solid ${frame >= 575 ? 'rgba(45, 212, 191, 0.5)' : 'rgba(255,255,255,0.12)'}`,
                fontSize: 18,
                fontWeight: 700,
                color: frame >= 575 ? '#ffffff' : '#64748b',
              }}
            >
              {frame >= 575 ? '✓ Pelapor #2 (≤ 50 m)' : 'Menunggu Pelapor #2'}
              {frame >= 575 && <span style={{ color: '#5eead4', float: 'right' }}>+1.0</span>}
            </div>
          </div>

          {s4Confirmed && (
            <div
              style={{
                marginTop: 14,
                fontSize: 20,
                fontWeight: 700,
                color: '#fca5a5',
              }}
            >
              Skor ≥ 2.0 tercapai → Zona Peringatan 400 m diaktifkan searah!
            </div>
          )}
        </div>
      )}

      {/* ===================== SCENE 5: BIRD'S-EYE MAP & DUAL COMPARISON (BIMA vs SARI) ===================== */}
      {s5MapBannerOp > 0.01 && (
        <div
          style={{
            position: 'absolute',
            top: 34,
            right: 44,
            opacity: s5MapBannerOp,
            ...glassStyle,
            borderRadius: 999,
            padding: '10px 22px',
            borderColor: 'rgba(239, 68, 68, 0.55)',
            display: 'flex',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <span
            style={{
              width: 11,
              height: 11,
              borderRadius: '50%',
              background: '#ef4444',
              boxShadow: '0 0 10px #ef4444',
            }}
          />
          <span style={{ fontSize: 18, fontWeight: 800, color: '#fecaca' }}>
            TAMPILAN PETA KORIDOR 400 m · Median Pembatas (Tanpa Contraflow)
          </span>
        </div>
      )}
      {s5Op > 0.01 && (
        <>
          {/* Bottom-Left: BIMA (Distant Early Warning <= 400m -> Distant Alternative Turn!) */}
          <div
            style={{
              position: 'absolute',
              left: 44,
              bottom: 48,
              opacity: s5Op,
              width: 600,
              ...glassStyle,
              padding: '22px 26px',
              borderColor: bimaSafe
                ? 'rgba(34, 197, 94, 0.6)'
                : bimaAlert
                ? 'rgba(239, 68, 68, 0.65)'
                : 'rgba(249, 115, 22, 0.45)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ width: 14, height: 14, borderRadius: '50%', background: '#f97316' }} />
                <span style={{ fontSize: 23, fontWeight: 800 }}>SEAN · 400 m DI BELAKANG</span>
              </div>
              <span style={{ fontSize: 17, fontFamily: FONT_MONO, color: '#94a3b8' }}>PERINGATAN DINI</span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14 }}>
              <LiveLedBar frame={frame} mode={bimaHudLed} size={20} />
              <div
                style={{
                  fontSize: 21,
                  fontWeight: 800,
                  color: bimaSafe ? '#4ade80' : bimaMuted ? '#c084fc' : bimaAlert ? '#ff4d5a' : '#cbd5e1',
                }}
              >
                {bimaSafe
                  ? 'Belok Jauh Sebelum Macet ✓'
                  : bimaMuted
                  ? 'SW6 Hitam: MUTE'
                  : bimaAlert
                  ? 'ALERT 400 m + BUZZER!'
                  : 'Masuk Zona 400 m'}
              </div>
            </div>
          </div>

          {/* Top-Right: SARI (Opposite Lane — Anti False Alarm!) */}
          <div
            style={{
              position: 'absolute',
              right: 44,
              bottom: 48,
              opacity: s5Op,
              width: 590,
              ...glassStyle,
              padding: '22px 26px',
              borderColor: 'rgba(34, 197, 94, 0.5)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ width: 14, height: 14, borderRadius: '50%', background: '#a855f7' }} />
                <span style={{ fontSize: 23, fontWeight: 800 }}>URIL · BERLAWANAN ARAH</span>
              </div>
              <span style={{ fontSize: 17, fontFamily: FONT_MONO, color: '#86efac' }}>CROSS-TRACK ≤ 75 m</span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14 }}>
              <LiveLedBar frame={frame} mode="CLEAR_GREEN" size={20} />
              <div style={{ fontSize: 21, fontWeight: 800, color: '#4ade80' }}>
                Tetap Hijau · Bebas Alarm Palsu
              </div>
            </div>
          </div>
        </>
      )}

      {/* ===================== SCENE 6A: LIVE WEB PORTAL SSE MOCKUP ===================== */}
      {s6PortalOp > 0.01 && (
        <div
          style={{
            position: 'absolute',
            right: 48,
            top: 86,
            opacity: s6PortalOp,
            width: 680,
            ...glassStyle,
            padding: 24,
            borderColor: s6Cleared ? 'rgba(34, 197, 94, 0.55)' : 'rgba(56, 189, 248, 0.45)',
          }}
        >
          {/* Browser / Portal Top Bar */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ fontSize: 24, fontWeight: 900, letterSpacing: '0.02em' }}>kelana</span>
              <span
                style={{
                  fontSize: 15,
                  fontWeight: 700,
                  padding: '4px 12px',
                  borderRadius: 999,
                  background: 'rgba(56,189,248,0.16)',
                  color: '#7dd3fc',
                }}
              >
                Portal Publik &amp; Admin
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: '50%',
                  background: '#22c55e',
                  boxShadow: '0 0 10px #22c55e',
                }}
              />
              <span style={{ fontSize: 16, fontWeight: 700, color: '#4ade80' }}>SSE Real-Time</span>
            </div>
          </div>

          {/* Stylized Surabaya Vector Map Preview */}
          <div
            style={{
              position: 'relative',
              height: 290,
              borderRadius: 16,
              background: 'linear-gradient(135deg, #0d1b32 0%, #10243e 100%)',
              border: '1px solid rgba(148,163,184,0.2)',
              overflow: 'hidden',
            }}
          >
            <svg width="632" height="290" viewBox="0 0 632 290">
              {/* Stylized Surabaya road network */}
              <path d="M 40 250 L 210 180 L 420 155 L 590 70" stroke="#334155" strokeWidth="10" fill="none" strokeLinecap="round" />
              <path d="M 140 20 L 210 180 L 280 275" stroke="#1e293b" strokeWidth="7" fill="none" />
              <path d="M 380 20 L 420 155 L 500 270" stroke="#1e293b" strokeWidth="7" fill="none" />
              {/* Active monitored green route polyline */}
              <path
                d="M 40 250 L 210 180 L 420 155 L 590 70"
                stroke="#22c55e"
                strokeWidth="4"
                strokeDasharray="10 8"
                fill="none"
              />
              {/* 400m Corridor & Pin (vanishes cleanly on CLEAR!) */}
              {!s6Cleared && (
                <>
                  <circle cx="330" cy="165" r="56" fill="rgba(239,68,68,0.2)" stroke="#ef4444" strokeWidth="2.5" />
                  <circle cx="330" cy="165" r="14" fill="#ef4444" />
                  <circle cx="330" cy="165" r="6" fill="#ffffff" />
                </>
              )}
              {s6Cleared && (
                <>
                  <circle cx="330" cy="165" r="46" fill="rgba(34,197,94,0.16)" stroke="#22c55e" strokeWidth="2.5" />
                  <circle cx="330" cy="165" r="13" fill="#22c55e" />
                </>
              )}
            </svg>

            {/* Privacy by Design Badge inside Map */}
            <div
              style={{
                position: 'absolute',
                top: 14,
                left: 14,
                padding: '7px 14px',
                borderRadius: 10,
                background: 'rgba(9,15,29,0.85)',
                border: '1px solid rgba(148,163,184,0.25)',
                fontSize: 15,
                fontWeight: 700,
                color: '#e2e8f0',
              }}
            >
              🔒 Privacy by Design · Koordinat Pengendara Anonim
            </div>

            {/* Live Status Pill inside Map */}
            <div
              style={{
                position: 'absolute',
                bottom: 14,
                left: 14,
                right: 14,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '12px 18px',
                borderRadius: 12,
                background: s6Cleared ? 'rgba(20, 83, 45, 0.9)' : 'rgba(127, 29, 29, 0.9)',
                border: `1px solid ${s6Cleared ? '#4ade80' : '#f87171'}`,
              }}
            >
              <span style={{ fontSize: 19, fontWeight: 800, color: '#ffffff' }}>
                {s6Cleared ? '✓ SW5 HIJAU: JALUR AMAN (CLEAR)' : '● INSIDEN TERVERIFIKASI (100%)'}
              </span>
              <span style={{ fontSize: 16, fontWeight: 700, color: s6Cleared ? '#bbf7d0' : '#fecaca' }}>
                {s6Cleared ? '0 Laporan Aktif' : 'Koridor 400 m'}
              </span>
            </div>
          </div>

          <div
            style={{
              marginTop: 14,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <span style={{ fontSize: 17, fontFamily: FONT_MONO, color: '#94a3b8' }}>
              kelana.hxms.web.id
            </span>
            <LiveLedBar frame={frame} mode={s6Cleared ? 'CLEAR_GREEN' : 'CONFIRMED_RED_FAST'} size={16} />
          </div>
        </div>
      )}

      {/* ===================== SCENE 6B: CLOSING TECH SUMMARY & CREDIT ===================== */}
      {s6CreditOp > 0.01 && (
        <div
          style={{
            position: 'absolute',
            left: '50%',
            bottom: 58,
            transform: 'translateX(-50%)',
            opacity: s6CreditOp,
            ...glassStyle,
            padding: '24px 40px',
            textAlign: 'center',
            borderColor: 'rgba(34, 197, 94, 0.45)',
            minWidth: 1020,
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'center',
              gap: 16,
              flexWrap: 'wrap',
              marginBottom: 14,
            }}
          >
            {['ESP32 FreeRTOS', 'GPS NEO-6M + LM393', 'MQTT QoS 1 & SSE', '8-LED WS2812 + Buzzer'].map(
              (spec) => (
                <span
                  key={spec}
                  style={{
                    padding: '8px 18px',
                    borderRadius: 999,
                    background: 'rgba(34, 197, 94, 0.14)',
                    border: '1px solid rgba(74, 222, 128, 0.35)',
                    fontSize: 20,
                    fontWeight: 700,
                    color: '#dcfce7',
                  }}
                >
                  {spec}
                </span>
              )
            )}
          </div>
          <div style={{ fontSize: 26, fontWeight: 800, color: '#ffffff', letterSpacing: '0.02em' }}>
            KELANA — Kelompok 4 · Kelas 2 TRI A · Politeknik Elektronika Negeri Surabaya
          </div>
        </div>
      )}
    </AbsoluteFill>
  );
};
