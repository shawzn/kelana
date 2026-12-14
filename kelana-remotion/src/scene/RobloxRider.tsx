import React, { useMemo } from 'react';
import * as THREE from 'three';
import { KelanaDevice3D } from './KelanaDevice3D';
import { getRobloxFaceTexture } from './RobloxFaces';
import { RiderState, lerp } from './timeline';

export interface RiderPalette {
  name: string;
  jacket: string;
  jacketAccent: string;
  helmet: string;
  scooterBody: string;
  pants: string;
  skin: string;
}

interface RobloxRiderProps {
  frame: number;
  state: RiderState;
  palette: RiderPalette;
}

/**
 * Authentic Classic Roblox R6-proportioned blocky motorcyclist:
 * - True chunky R6 2:2:1 ratio:
 *   - Torso: 0.90 x 0.90 x 0.45
 *   - Arms:  0.42 x 0.88 x 0.42 (2x thicker classic R6 arms with jacket sleeve + yellow blocky hand!)
 *   - Legs:  0.42 x 0.84 x 0.42 (chunky R6 legs)
 *   - Head:  Classic Roblox smooth beveled cylinder (NOT a sharp cube!) with curved 2D cartoon face decal!
 * - Open-face commuter helmet with raised visor so expressions are 100% visible
 * - Proportioned blocky scooter + mounted 3D KELANA 6-button / 8-LED handlebar unit
 */
export const RobloxRider: React.FC<RobloxRiderProps> = ({ frame, state, palette }) => {
  const faceTex = useMemo(
    () => getRobloxFaceTexture(state.expression, palette.skin),
    [state.expression, palette.skin]
  );

  if (!state.visible) return null;

  const bob = Math.sin(state.wheelSpin * 0.5) * 0.025;
  const badgeBob = Math.sin(frame * 0.24) * 0.09;

  // Chunky R6 right arm kinematics
  let rightArmRotX = 0.95;
  let rightArmRotZ = 0.14; // Slightly angled inward from wide R6 shoulder onto handlebar grip
  if (state.handAction === 'PRESS_RED') {
    rightArmRotX = lerp(0.95, 1.06, state.handProgress);
    rightArmRotZ = lerp(0.14, 0.54, state.handProgress);
  } else if (state.handAction === 'PRESS_GREEN') {
    rightArmRotX = lerp(0.95, 1.04, state.handProgress);
    rightArmRotZ = lerp(0.14, 0.34, state.handProgress);
  } else if (state.handAction === 'PRESS_BLACK') {
    rightArmRotX = lerp(0.95, 1.04, state.handProgress);
    rightArmRotZ = lerp(0.14, 0.26, state.handProgress);
  } else if (state.handAction === 'THUMBS_UP') {
    // Raised outward to the side so Bima's smiling Roblox face stays 100% unobstructed!
    rightArmRotX = lerp(0.95, 1.98, state.handProgress);
    rightArmRotZ = lerp(0.14, -0.58, state.handProgress);
  }

  // Scale buzzer rings larger when viewed from high bird's-eye map camera (f=705..845)
  const ringScale = frame >= 705 && frame <= 850 ? 2.35 : 1.0;

  return (
    <group
      position={[state.x, bob, state.z]}
      rotation={[state.pitch, state.yaw, state.lean]}
    >
      {/* ===================== PROPORTIONED BLOCKY ROBLOX SCOOTER ===================== */}
      <group>
        {/* Front Wheel */}
        <group position={[0, 0.36, -0.86]} rotation={[state.wheelSpin, 0, 0]}>
          <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.36, 0.36, 0.22, 16]} />
            <meshStandardMaterial color="#1f2937" roughness={0.85} />
          </mesh>
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.21, 0.21, 0.23, 12]} />
            <meshStandardMaterial color="#cbd5e1" metalness={0.5} roughness={0.35} />
          </mesh>
          <mesh>
            <boxGeometry args={[0.24, 0.36, 0.055]} />
            <meshStandardMaterial color="#f8fafc" roughness={0.4} />
          </mesh>
          <mesh>
            <boxGeometry args={[0.24, 0.055, 0.36]} />
            <meshStandardMaterial color="#f8fafc" roughness={0.4} />
          </mesh>
        </group>

        {/* Rear Wheel */}
        <group position={[0, 0.36, 0.84]} rotation={[state.wheelSpin, 0, 0]}>
          <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.36, 0.36, 0.24, 16]} />
            <meshStandardMaterial color="#1f2937" roughness={0.85} />
          </mesh>
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.21, 0.21, 0.25, 12]} />
            <meshStandardMaterial color="#cbd5e1" metalness={0.5} roughness={0.35} />
          </mesh>
          <mesh>
            <boxGeometry args={[0.25, 0.36, 0.055]} />
            <meshStandardMaterial color="#f8fafc" roughness={0.4} />
          </mesh>
          <mesh>
            <boxGeometry args={[0.25, 0.055, 0.36]} />
            <meshStandardMaterial color="#f8fafc" roughness={0.4} />
          </mesh>
        </group>

        {/* Wide Floorboard & Chassis */}
        <mesh position={[0, 0.46, 0.0]} castShadow receiveShadow>
          <boxGeometry args={[0.74, 0.18, 1.52]} />
          <meshStandardMaterial color="#334155" roughness={0.55} />
        </mesh>

        {/* Chunky Front Fairing Shield */}
        <mesh position={[0, 0.96, -0.68]} rotation={[0.16, 0, 0]} castShadow>
          <boxGeometry args={[0.74, 0.92, 0.38]} />
          <meshStandardMaterial color={palette.scooterBody} roughness={0.32} metalness={0.15} />
        </mesh>

        {/* Front Trim Panel */}
        <mesh position={[0, 0.98, -0.88]} rotation={[0.16, 0, 0]}>
          <boxGeometry args={[0.42, 0.6, 0.04]} />
          <meshStandardMaterial color="#1e293b" roughness={0.45} />
        </mesh>

        {/* Headlight */}
        <mesh position={[0, 1.11, -0.9]} rotation={[0.16, 0, 0]}>
          <boxGeometry args={[0.34, 0.16, 0.04]} />
          <meshStandardMaterial
            color="#fef9c3"
            emissive="#fef08a"
            emissiveIntensity={1.8}
            toneMapped={false}
          />
        </mesh>

        {/* Rear Side Body */}
        <mesh position={[0, 0.82, 0.58]} castShadow>
          <boxGeometry args={[0.76, 0.46, 1.04]} />
          <meshStandardMaterial color={palette.scooterBody} roughness={0.32} metalness={0.15} />
        </mesh>

        {/* Wide Seat for R6 Hips */}
        <mesh position={[0, 1.1, 0.48]} castShadow>
          <boxGeometry args={[0.66, 0.18, 0.96]} />
          <meshStandardMaterial color="#1f2937" roughness={0.75} />
        </mesh>

        {/* Exhaust */}
        <mesh position={[0.44, 0.46, 0.7]} rotation={[Math.PI / 2 - 0.12, 0, 0]}>
          <cylinderGeometry args={[0.075, 0.09, 0.78, 10]} />
          <meshStandardMaterial color="#475569" metalness={0.65} roughness={0.35} />
        </mesh>

        {/* Tail / Brake Light */}
        <mesh position={[0, 0.92, 1.12]}>
          <boxGeometry args={[0.42, 0.14, 0.04]} />
          <meshStandardMaterial
            color="#ef4444"
            emissive="#ff1e2d"
            emissiveIntensity={state.braking ? 3.8 : 0.9}
            toneMapped={false}
          />
        </mesh>

        {/* Surabaya License Plate */}
        <mesh position={[0, 0.68, 1.13]}>
          <boxGeometry args={[0.3, 0.13, 0.025]} />
          <meshStandardMaterial color="#0f172a" roughness={0.4} />
        </mesh>
        <mesh position={[0, 0.68, 1.144]}>
          <boxGeometry args={[0.24, 0.032, 0.005]} />
          <meshStandardMaterial color="#ffffff" roughness={0.3} />
        </mesh>

        {/* Wide Handlebar & Grips */}
        <mesh position={[0, 1.44, -0.58]}>
          <boxGeometry args={[1.14, 0.09, 0.1]} />
          <meshStandardMaterial color="#334155" metalness={0.4} roughness={0.35} />
        </mesh>
        <mesh position={[-0.56, 1.44, -0.58]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.055, 0.055, 0.22, 12]} />
          <meshStandardMaterial color="#111827" roughness={0.85} />
        </mesh>
        <mesh position={[0.56, 1.44, -0.58]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.055, 0.055, 0.22, 12]} />
          <meshStandardMaterial color="#111827" roughness={0.85} />
        </mesh>

        {/* Side Mirrors */}
        {[-0.46, 0.46].map((mx, i) => (
          <group key={i} position={[mx, 1.62, -0.6]}>
            <mesh position={[0, -0.07, 0]}>
              <cylinderGeometry args={[0.016, 0.016, 0.18, 8]} />
              <meshStandardMaterial color="#475569" metalness={0.6} />
            </mesh>
            <mesh position={[mx > 0 ? 0.07 : -0.07, 0.04, 0]}>
              <boxGeometry args={[0.18, 0.1, 0.04]} />
              <meshStandardMaterial color="#1e293b" roughness={0.3} />
            </mesh>
          </group>
        ))}

        {/* ======== MOUNTED KELANA 3D HANDLEBAR UNIT ======== */}
        <KelanaDevice3D
          frame={frame}
          ledMode={state.ledMode}
          pressedBtn={state.pressedBtn}
          scale={0.86}
          position={[0, 1.52, -0.58]}
          rotation={[0.42, 0, 0]}
        />

        {/* 3D Acoustic Buzzer Ripples (extra bold during bird's-eye map view!) */}
        {state.buzzerRings && (
          <group position={[0, 1.72, -0.58]} scale={ringScale}>
            {[0, 1, 2].map((ringIdx) => {
              const p = (frame * 0.08 + ringIdx * 0.33) % 1;
              const r = 0.32 + p * 1.85;
              const op = (1 - p) * 0.88;
              return (
                <mesh key={ringIdx} rotation={[-Math.PI / 2, 0, 0]}>
                  <ringGeometry args={[r, r + 0.16, 32]} />
                  <meshBasicMaterial
                    color="#ef4444"
                    transparent
                    opacity={op}
                    side={THREE.DoubleSide}
                    depthWrite={false}
                  />
                </mesh>
              );
            })}
          </group>
        )}
      </group>

      {/* ===================== AUTHENTIC CHUNKY ROBLOX R6 AVATAR ===================== */}
      <group position={[0, 1.16, 0.32]}>
        {/* R6 Chunky Torso (2 : 2 : 1 ratio -> 0.90 x 0.90 x 0.45) */}
        <mesh position={[0, 0.5, 0]} rotation={[-0.1, 0, 0]} castShadow>
          <boxGeometry args={[0.9, 0.9, 0.45]} />
          <meshStandardMaterial color={palette.jacket} roughness={0.5} />
        </mesh>

        {/* Jacket Shirt Collar & Reflective Chest Band */}
        <mesh position={[0, 0.5, 0]} rotation={[-0.1, 0, 0]}>
          <boxGeometry args={[0.92, 0.13, 0.47]} />
          <meshStandardMaterial color={palette.jacketAccent} roughness={0.35} />
        </mesh>
        <mesh position={[0, 0.91, -0.04]} rotation={[-0.1, 0, 0]}>
          <boxGeometry args={[0.5, 0.1, 0.46]} />
          <meshStandardMaterial color="#ffffff" roughness={0.5} />
        </mesh>

        {/* Chunky Backpack */}
        <mesh position={[0, 0.52, 0.3]} rotation={[-0.1, 0, 0]} castShadow>
          <boxGeometry args={[0.64, 0.66, 0.22]} />
          <meshStandardMaterial color="#334155" roughness={0.65} />
        </mesh>

        {/* ======== CLASSIC ROBLOX BEVELED CYLINDRICAL HEAD + OPEN-FACE HELMET ======== */}
        <group position={[0, 1.24, -0.05]}>
          {/* Main Smooth Cylindrical Roblox Head */}
          <mesh castShadow>
            <cylinderGeometry args={[0.3, 0.3, 0.44, 32]} />
            <meshStandardMaterial color={palette.skin} roughness={0.45} />
          </mesh>
          {/* Classic Roblox Top Bevel Cap */}
          <mesh position={[0, 0.255, 0]} castShadow>
            <cylinderGeometry args={[0.21, 0.3, 0.07, 32]} />
            <meshStandardMaterial color={palette.skin} roughness={0.45} />
          </mesh>
          {/* Classic Roblox Bottom Bevel Cap */}
          <mesh position={[0, -0.255, 0]}>
            <cylinderGeometry args={[0.3, 0.22, 0.07, 32]} />
            <meshStandardMaterial color={palette.skin} roughness={0.45} />
          </mesh>

          {/* Curved 2D Cartoon Roblox Face Decal wrapped cleanly on front (-Z) of cylinder! */}
          <mesh position={[0, -0.01, 0]}>
            <cylinderGeometry
              args={[0.305, 0.305, 0.42, 28, 1, true, Math.PI - 0.76, 1.52]}
            />
            <meshBasicMaterial map={faceTex} side={THREE.DoubleSide} />
          </mesh>

          {/* Open-Face Rounded Commuter Helmet (Frames the cylindrical Roblox head cleanly!) */}
          {/* Top dome */}
          <mesh position={[0, 0.25, 0.01]} castShadow>
            <cylinderGeometry args={[0.34, 0.36, 0.18, 24]} />
            <meshStandardMaterial color={palette.helmet} roughness={0.25} metalness={0.18} />
          </mesh>
          {/* Back & cheek wrap shell (open 140 deg in front so full cartoon face shines!) */}
          <mesh position={[0, 0.02, 0]} castShadow>
            <cylinderGeometry
              args={[0.355, 0.35, 0.48, 24, 1, false, -Math.PI * 0.62, Math.PI * 1.24]}
            />
            <meshStandardMaterial color={palette.helmet} roughness={0.25} metalness={0.18} />
          </mesh>
          {/* Helmet Racing Stripe */}
          <mesh position={[0, 0.345, 0.01]}>
            <boxGeometry args={[0.13, 0.025, 0.66]} />
            <meshStandardMaterial color={palette.jacket} roughness={0.28} />
          </mesh>
          {/* Raised Clear-Tinted Visor above forehead */}
          <mesh position={[0, 0.22, -0.34]} rotation={[-0.32, 0, 0]}>
            <boxGeometry args={[0.56, 0.15, 0.04]} />
            <meshStandardMaterial
              color="#38bdf8"
              transparent
              opacity={0.45}
              roughness={0.1}
              metalness={0.4}
            />
          </mesh>

          {/* Floating 3D Emotion Badge Above Helmet */}
          {state.badge === 'EXCLAIM' && (
            <group position={[0, 0.8 + badgeBob, 0]}>
              <mesh position={[0, 0.2, 0]}>
                <boxGeometry args={[0.16, 0.38, 0.16]} />
                <meshStandardMaterial
                  color="#facc15"
                  emissive="#eab308"
                  emissiveIntensity={1.6}
                  toneMapped={false}
                />
              </mesh>
              <mesh position={[0, -0.1, 0]}>
                <boxGeometry args={[0.16, 0.16, 0.16]} />
                <meshStandardMaterial
                  color="#facc15"
                  emissive="#eab308"
                  emissiveIntensity={1.6}
                  toneMapped={false}
                />
              </mesh>
            </group>
          )}
          {state.badge === 'CHECK' && (
            <group position={[0, 0.76 + badgeBob, 0]}>
              <mesh>
                <boxGeometry args={[0.42, 0.42, 0.15]} />
                <meshStandardMaterial
                  color="#22c55e"
                  emissive="#16a34a"
                  emissiveIntensity={1.2}
                  toneMapped={false}
                />
              </mesh>
              <mesh position={[0.07, -0.02, -0.085]} rotation={[0, 0, -0.72]}>
                <boxGeometry args={[0.07, 0.16, 0.04]} />
                <meshBasicMaterial color="#ffffff" />
              </mesh>
              <mesh position={[-0.04, 0.01, -0.085]} rotation={[0, 0, 0.68]}>
                <boxGeometry args={[0.07, 0.26, 0.04]} />
                <meshBasicMaterial color="#ffffff" />
              </mesh>
            </group>
          )}
        </group>

        {/* ======== CHUNKY ROBLOX R6 LEFT ARM (1 : 2 : 1 -> 0.42 x 0.88 x 0.42) ======== */}
        <group position={[-0.67, 0.78, -0.04]} rotation={[0.95, 0, -0.14]}>
          {/* Upper Jacket Sleeve */}
          <mesh position={[0, -0.28, 0]} castShadow>
            <boxGeometry args={[0.425, 0.68, 0.425]} />
            <meshStandardMaterial color={palette.jacket} roughness={0.5} />
          </mesh>
          {/* Classic R6 Blocky Yellow/Skin Hand Block */}
          <mesh position={[0, -0.72, 0]} castShadow>
            <boxGeometry args={[0.41, 0.22, 0.41]} />
            <meshStandardMaterial color={palette.skin} roughness={0.48} />
          </mesh>
        </group>

        {/* ======== CHUNKY ROBLOX R6 RIGHT ARM (1 : 2 : 1 -> 0.42 x 0.88 x 0.42) ======== */}
        <group position={[0.67, 0.78, -0.04]} rotation={[rightArmRotX, 0, rightArmRotZ]}>
          {/* Upper Jacket Sleeve */}
          <mesh position={[0, -0.28, 0]} castShadow>
            <boxGeometry args={[0.425, 0.68, 0.425]} />
            <meshStandardMaterial color={palette.jacket} roughness={0.5} />
          </mesh>
          {/* Classic R6 Blocky Hand Block */}
          <mesh position={[0, -0.72, 0]} castShadow>
            <boxGeometry args={[0.41, 0.22, 0.41]} />
            <meshStandardMaterial color={palette.skin} roughness={0.48} />
          </mesh>
          {/* Raised Thumbs-Up Thumb */}
          {state.handAction === 'THUMBS_UP' && state.handProgress > 0.2 && (
            <mesh position={[0.14, -0.84, 0.1]}>
              <boxGeometry args={[0.14, 0.22, 0.14]} />
              <meshStandardMaterial color={palette.skin} roughness={0.45} />
            </mesh>
          )}
        </group>

        {/* ======== CHUNKY ROBLOX R6 LEGS (1 : 2 : 1 -> 0.42 x 0.84 x 0.42 each) ======== */}
        {[-0.23, 0.23].map((lx, idx) => (
          <group key={idx} position={[lx, 0.08, -0.02]} rotation={[1.05, 0, 0]}>
            <mesh position={[0, -0.38, 0]} castShadow>
              <boxGeometry args={[0.42, 0.82, 0.42]} />
              <meshStandardMaterial color={palette.pants} roughness={0.72} />
            </mesh>
            {/* White R6 Shoe Bottom Block */}
            <mesh position={[0, -0.82, 0.03]}>
              <boxGeometry args={[0.425, 0.12, 0.46]} />
              <meshStandardMaterial color="#ffffff" roughness={0.45} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
};
