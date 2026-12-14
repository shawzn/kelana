import React from 'react';
import * as THREE from 'three';
import {
  DINA_FORWARD_X,
  HAZARD_Z,
  HazardState,
  LANE_FORWARD_X,
  lerp,
} from './timeline';

interface SpatialEffects3DProps {
  frame: number;
  hazard: HazardState;
}

const TOWER_POS: [number, number, number] = [11.2, 0, -18.5];
const CORRIDOR_CENTER_X = -3.88; // Middle of left carriageway (-0.9 .. -6.85)
const CORRIDOR_WIDTH = 5.9;
const CORRIDOR_LEN = 52.0;       // Spans z = -18.0 all the way back to z = +34.0!

const MqttBeam: React.FC<{
  start: [number, number, number];
  end: [number, number, number];
  progress: number;
  color: string;
}> = ({ start, end, progress, color }) => {
  if (progress < 0 || progress > 1) return null;

  return (
    <group>
      {[0, 1, 2, 3, 4].map((idx) => {
        const p = Math.max(0, Math.min(1, progress - idx * 0.055));
        if (p <= 0 || p >= 1) return null;
        const x = lerp(start[0], end[0], p);
        const z = lerp(start[2], end[2], p);
        const arc = Math.sin(p * Math.PI) * 6.4;
        const y = lerp(start[1], end[1], p) + arc;
        const s = 0.32 - idx * 0.04;
        return (
          <mesh key={idx} position={[x, y, z]} rotation={[p * 6, p * 4, 0]}>
            <boxGeometry args={[s, s, s]} />
            <meshStandardMaterial
              color={color}
              emissive={color}
              emissiveIntensity={3.6}
              toneMapped={false}
            />
          </mesh>
        );
      })}
    </group>
  );
};

export const SpatialEffects3D: React.FC<SpatialEffects3DProps> = ({ frame, hazard }) => {
  const isConfirmed = hazard.pinState === 'CONFIRMED';
  const pinColor = isConfirmed ? '#ff2a3c' : '#f59e0b';
  const pinBob = Math.sin(frame * 0.12) * 0.28;
  const pinSpin = frame * 0.05;

  const towerVisible =
    hazard.pinScale > 0.01 ||
    hazard.mqttPulse1Progress >= 0 ||
    hazard.mqttPulse2Progress >= 0;
  const towerScale = towerVisible ? Math.min(1, Math.max(hazard.pinScale, 0.85)) : 0;

  // Scale hazard beacon slightly larger during high Bird's-Eye Map View (f=705..850) so it reads clearly on the map!
  const mapBoost = frame >= 705 && frame <= 850 ? 1.45 : 1.0;

  return (
    <group>
      {/* ===================== 3D MQTT RELAY SERVER TOWER ===================== */}
      {towerScale > 0.01 && (
        <group position={TOWER_POS} scale={[towerScale, towerScale, towerScale]}>
          <mesh position={[0, 1.5, 0]}>
            <boxGeometry args={[2.2, 3.0, 2.2]} />
            <meshStandardMaterial color="#0f172a" metalness={0.6} roughness={0.35} />
          </mesh>
          {[0.85, 1.5, 2.15].map((sy, idx) => (
            <mesh key={idx} position={[-1.12, sy, 0]}>
              <boxGeometry args={[0.06, 0.18, 1.5]} />
              <meshStandardMaterial
                color="#38bdf8"
                emissive="#0ea5e9"
                emissiveIntensity={2.4}
                toneMapped={false}
              />
            </mesh>
          ))}
          <mesh position={[0, 5.0, 0]}>
            <cylinderGeometry args={[0.15, 0.26, 4.4, 8]} />
            <meshStandardMaterial color="#334155" metalness={0.75} roughness={0.3} />
          </mesh>
          <mesh position={[0, 7.4, 0]}>
            <octahedronGeometry args={[0.64, 0]} />
            <meshStandardMaterial
              color={isConfirmed ? '#ff2a3c' : '#38bdf8'}
              emissive={isConfirmed ? '#ef4444' : '#0ea5e9'}
              emissiveIntensity={3.2}
              toneMapped={false}
            />
          </mesh>
          <mesh position={[0, 7.4, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <ringGeometry
              args={[
                0.8 + ((frame * 0.05) % 2.0),
                0.98 + ((frame * 0.05) % 2.0),
                24,
              ]}
            />
            <meshBasicMaterial
              color={isConfirmed ? '#fb7185' : '#38bdf8'}
              transparent
              opacity={0.6 * (1 - ((frame * 0.05) % 2.0) / 2.0)}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>
        </group>
      )}

      {/* ===================== MQTT QoS 1 PACKET BEAMS ===================== */}
      <MqttBeam
        start={[LANE_FORWARD_X, 1.7, -11.35]}
        end={[TOWER_POS[0], 7.4, TOWER_POS[2]]}
        progress={hazard.mqttPulse1Progress}
        color="#38bdf8"
      />
      <MqttBeam
        start={[DINA_FORWARD_X, 1.7, -9.75]}
        end={[TOWER_POS[0], 7.4, TOWER_POS[2]]}
        progress={hazard.mqttPulse2Progress}
        color="#4ade80"
      />

      {/* ===================== FLOATING 3D HAZARD PIN ===================== */}
      {hazard.pinScale > 0.01 && (
        <group
          position={[CORRIDOR_CENTER_X, 0, HAZARD_Z]}
          scale={hazard.pinScale * mapBoost}
        >
          <mesh position={[0, 2.8, 0]}>
            <cylinderGeometry args={[0.1, 0.28, 5.4, 12]} />
            <meshBasicMaterial
              color={pinColor}
              transparent
              opacity={0.32}
              depthWrite={false}
            />
          </mesh>
          <mesh position={[0, 5.6 + pinBob, 0]} rotation={[0, pinSpin, 0]}>
            <octahedronGeometry args={[1.15, 0]} />
            <meshStandardMaterial
              color={pinColor}
              emissive={pinColor}
              emissiveIntensity={3.1}
              toneMapped={false}
            />
          </mesh>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]}>
            <ringGeometry args={[2.8, 3.3, 32]} />
            <meshBasicMaterial
              color={pinColor}
              transparent
              opacity={0.82}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>
        </group>
      )}

      {/* ======== 52-UNIT 400M DIRECTIONAL CORRIDOR (LEFT CARRIAGEWAY ONLY, UP TO MEDIAN!) ======== */}
      {hazard.coneOpacity > 0.01 && (
        <group position={[CORRIDOR_CENTER_X, 0.04, HAZARD_Z + CORRIDOR_LEN / 2]}>
          {/* Glowing crimson corridor carpet from z = -18 all the way back to z = +34 */}
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[CORRIDOR_WIDTH, CORRIDOR_LEN]} />
            <meshBasicMaterial
              color="#ef4444"
              transparent
              opacity={hazard.coneOpacity * 0.28}
              depthWrite={false}
            />
          </mesh>
          {/* Luminous corridor side borders */}
          {[-CORRIDOR_WIDTH / 2, CORRIDOR_WIDTH / 2].map((bx, idx) => (
            <mesh key={idx} rotation={[-Math.PI / 2, 0, 0]} position={[bx, 0.01, 0]}>
              <planeGeometry args={[0.24, CORRIDOR_LEN]} />
              <meshBasicMaterial
                color="#ff2a3c"
                transparent
                opacity={hazard.coneOpacity * 0.9}
                depthWrite={false}
              />
            </mesh>
          ))}
          {/* Entry threshold bar at 400m boundary (z = +34) */}
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, CORRIDOR_LEN / 2]}>
            <planeGeometry args={[CORRIDOR_WIDTH, 0.55]} />
            <meshBasicMaterial
              color="#ff2a3c"
              transparent
              opacity={hazard.coneOpacity * 0.95}
              depthWrite={false}
            />
          </mesh>
          {/* Animated warning chevron pulses sweeping along the 400m corridor */}
          {[0, 1, 2, 3, 4, 5, 6, 7].map((ci) => {
            const offsetZ =
              CORRIDOR_LEN / 2 - 1.5 - ((frame * 0.28 + ci * 6.4) % (CORRIDOR_LEN - 2.0));
            return (
              <mesh key={ci} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, offsetZ]}>
                <planeGeometry args={[4.4, 0.6]} />
                <meshBasicMaterial
                  color="#fb7185"
                  transparent
                  opacity={hazard.coneOpacity * 0.55}
                  depthWrite={false}
                />
              </mesh>
            );
          })}
        </group>
      )}

      {/* ===================== EMERALD CLEAR WAVE (SW5 GREEN BUTTON) ===================== */}
      {hazard.clearWaveProgress >= 0 && hazard.clearWaveProgress <= 1 && (
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          position={[CORRIDOR_CENTER_X, 0.06, -12.0]}
        >
          <ringGeometry
            args={[
              0.6 + hazard.clearWaveProgress * 18.0,
              1.3 + hazard.clearWaveProgress * 18.6,
              36,
            ]}
          />
          <meshBasicMaterial
            color="#4ade80"
            transparent
            opacity={(1 - hazard.clearWaveProgress) * 0.88}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
      )}
    </group>
  );
};
