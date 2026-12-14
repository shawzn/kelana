import React from 'react';
import { LedVisualMode } from './timeline';

interface KelanaDevice3DProps {
  frame: number;
  ledMode: LedVisualMode;
  pressedBtn?: number; // -1 none, 0..5 SW1..SW6
  scale?: number;
  position?: [number, number, number];
  rotation?: [number, number, number];
}

const BUTTON_COLORS = [
  '#ef4444', // SW1 Red: Insiden / Halangan
  '#f59e0b', // SW2 Yellow: Macet
  '#3b82f6', // SW3 Blue: Genangan
  '#f8fafc', // SW4 White: Hujan
  '#22c55e', // SW5 Green: Aman / Clear
  '#1e293b', // SW6 Black: Mute / Standby / Sim
];

export function computeLedStripColors(
  frame: number,
  ledMode: LedVisualMode
): { color: string; intensity: number }[] {
  const leds: { color: string; intensity: number }[] = [];
  for (let i = 0; i < 8; i++) {
    switch (ledMode) {
      case 'FLASH_GREEN':
        leds.push({ color: '#4ade80', intensity: 3.4 });
        break;
      case 'FLASH_VIOLET':
        leds.push({ color: '#c084fc', intensity: 3.2 });
        break;
      case 'PENDING_AMBER': {
        const on = Math.floor(frame / 15) % 2 === 0; // 1 Hz @ 30fps
        leds.push({ color: on ? '#fbbf24' : '#451a03', intensity: on ? 2.6 : 0.25 });
        break;
      }
      case 'CONFIRMED_RED_FAST': {
        const on = Math.floor(frame / 3) % 2 === 0; // 5 Hz @ 30fps
        leds.push({ color: on ? '#ff2a3c' : '#450a0a', intensity: on ? 3.8 : 0.25 });
        break;
      }
      case 'ROUTE_PREVIEW': {
        const activeSeg = Math.floor(frame / 12) % 8;
        leds.push({
          color: i === activeSeg ? '#4ade80' : '#16a34a',
          intensity: i === activeSeg ? 3.2 : 1.3,
        });
        break;
      }
      case 'CLEAR_GREEN':
      default: {
        // Subtle living emerald shimmer so the strip feels genuinely alive
        const pulse = 1.9 + 0.35 * Math.sin((frame / 30) * Math.PI * 2 + i * 0.45);
        leds.push({ color: '#22c55e', intensity: pulse });
        break;
      }
    }
  }
  return leds;
}

/**
 * Detailed 3D model of the real KELANA 9x15 acrylic handlebar hardware unit:
 * - Dark smoked 3mm acrylic enclosure + visible inner green PCB
 * - Ceramic GPS NEO-6M patch antenna (top-left)
 * - Tilted 15 deg blue LM393 raindrop sensor plate (left)
 * - Cylindrical 5V active buzzer (right)
 * - 8 glowing WS2812 RGB LED pixels across the middle
 * - 6 physical colored Omron push buttons along the bottom row
 */
export const KelanaDevice3D: React.FC<KelanaDevice3DProps> = ({
  frame,
  ledMode,
  pressedBtn = -1,
  scale = 1,
  position = [0, 0, 0],
  rotation = [0, 0, 0],
}) => {
  const leds = computeLedStripColors(frame, ledMode);

  return (
    <group position={position} rotation={rotation} scale={scale}>
      {/* Main dark smoked acrylic casing (16.8 x 10.0 proportions scaled cleanly) */}
      <mesh castShadow receiveShadow position={[0, 0, 0]}>
        <boxGeometry args={[0.72, 0.14, 0.46]} />
        <meshStandardMaterial color="#0f172a" roughness={0.28} metalness={0.35} />
      </mesh>

      {/* Subtle cyan/slate acrylic rim bezel */}
      <mesh position={[0, 0.072, 0]}>
        <boxGeometry args={[0.70, 0.008, 0.44]} />
        <meshStandardMaterial color="#1e293b" roughness={0.35} metalness={0.25} />
      </mesh>

      {/* Visible inner green dot-matrix PCB window */}
      <mesh position={[0, 0.077, -0.02]}>
        <boxGeometry args={[0.64, 0.006, 0.36]} />
        <meshStandardMaterial color="#14532d" roughness={0.65} metalness={0.1} />
      </mesh>

      {/* GPS NEO-6M ceramic patch antenna (top-left, beige square + silver dot) */}
      <group position={[-0.17, 0.095, -0.11]}>
        <mesh>
          <boxGeometry args={[0.14, 0.032, 0.14]} />
          <meshStandardMaterial color="#d6b892" roughness={0.45} />
        </mesh>
        <mesh position={[0, 0.017, 0]}>
          <cylinderGeometry args={[0.014, 0.014, 0.006, 12]} />
          <meshStandardMaterial color="#cbd5e1" metalness={0.85} roughness={0.2} />
        </mesh>
      </group>

      {/* ESP32 DevKit module with metallic RF shield (top-right) */}
      <group position={[0.11, 0.092, -0.11]}>
        <mesh>
          <boxGeometry args={[0.24, 0.024, 0.12]} />
          <meshStandardMaterial color="#111827" roughness={0.5} />
        </mesh>
        <mesh position={[-0.04, 0.016, 0]}>
          <boxGeometry args={[0.09, 0.016, 0.085]} />
          <meshStandardMaterial color="#94a3b8" metalness={0.85} roughness={0.25} />
        </mesh>
      </group>

      {/* Tilted 15 deg Raindrop sensor plate + LM393 blue board (far left) */}
      <group position={[-0.31, 0.105, -0.02]} rotation={[0, 0, 0.26]}>
        <mesh>
          <boxGeometry args={[0.09, 0.012, 0.16]} />
          <meshStandardMaterial color="#1d4ed8" roughness={0.35} metalness={0.3} />
        </mesh>
        {/* Copper trace stripes */}
        {[-0.04, -0.013, 0.013, 0.04].map((dz, idx) => (
          <mesh key={idx} position={[0, 0.007, dz]}>
            <boxGeometry args={[0.072, 0.003, 0.009]} />
            <meshStandardMaterial color="#d97706" metalness={0.75} roughness={0.25} />
          </mesh>
        ))}
      </group>

      {/* 5V Active Buzzer cylinder (middle-right) */}
      <mesh position={[0.285, 0.098, -0.01]}>
        <cylinderGeometry args={[0.036, 0.036, 0.045, 16]} />
        <meshStandardMaterial color="#090d16" roughness={0.4} />
      </mesh>

      {/* 8-LED WS2812 RGB Stick across center */}
      <group position={[0.0, 0.088, 0.025]}>
        <mesh>
          <boxGeometry args={[0.46, 0.018, 0.062]} />
          <meshStandardMaterial color="#0b1120" roughness={0.4} />
        </mesh>
        {leds.map((led, idx) => {
          const lx = -0.196 + idx * 0.056;
          return (
            <mesh key={idx} position={[lx, 0.014, 0]}>
              <boxGeometry args={[0.038, 0.014, 0.038]} />
              <meshStandardMaterial
                color={led.color}
                emissive={led.color}
                emissiveIntensity={led.intensity}
                roughness={0.2}
                toneMapped={false}
              />
            </mesh>
          );
        })}
      </group>

      {/* 6 Tactile Colored Push Buttons (SW1 Red .. SW6 Black) along front edge */}
      <group position={[0, 0.088, 0.14]}>
        {/* Recessed button tray */}
        <mesh position={[0, -0.005, 0]}>
          <boxGeometry args={[0.56, 0.012, 0.095]} />
          <meshStandardMaterial color="#020617" roughness={0.7} />
        </mesh>
        {BUTTON_COLORS.map((hex, idx) => {
          const bx = -0.225 + idx * 0.09;
          const isPressed = idx === pressedBtn;
          const pressOffset = isPressed ? -0.016 : 0;
          return (
            <group key={idx} position={[bx, pressOffset, 0]}>
              {/* Omron switch black base */}
              <mesh position={[0, 0.008, 0]}>
                <boxGeometry args={[0.062, 0.016, 0.062]} />
                <meshStandardMaterial color="#18181b" roughness={0.6} />
              </mesh>
              {/* Colored round/blocky tactile cap */}
              <mesh position={[0, 0.028, 0]}>
                <cylinderGeometry args={[0.026, 0.028, 0.032, 16]} />
                <meshStandardMaterial
                  color={hex}
                  emissive={isPressed ? hex : '#000000'}
                  emissiveIntensity={isPressed ? 0.9 : 0}
                  roughness={0.3}
                />
              </mesh>
            </group>
          );
        })}
      </group>
    </group>
  );
};
