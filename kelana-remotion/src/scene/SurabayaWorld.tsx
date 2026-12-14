import React from 'react';
import {
  ALT_EXIT_Z,
  HazardState,
  ROAD_TILE,
  getRoadScroll,
} from './timeline';

interface SurabayaWorldProps {
  frame: number;
  hazard: HazardState;
}

/**
 * Sunny Surabaya Dual-Carriageway Corridor (MERR / Ahmad Yani style):
 * - Physical Concrete + Green Garden Center Median at x = 0 (-0.75 .. +0.75) -> prevents contraflow!
 * - Left Carriageway (-0.75 .. -7.0, forward -Z) & Right Carriageway (+0.75 .. +7.0, opposite +Z)
 * - Distant Jalur Alternatif junction WAY BACK at z = +18.0 (36 units before the fallen tree!)
 * - Animated Falling Blocky Tree at z = -18.0 (snaps & crashes across left carriageway in Scene 2 — ZERO cones!)
 */
export const SurabayaWorld: React.FC<SurabayaWorldProps> = ({ frame, hazard }) => {
  const scroll = getRoadScroll(frame);
  const tileOffset = scroll % ROAD_TILE;

  // Extended tile slots (-7 .. +5 = 240 units) so high Bird's-Eye Map View sees endless horizon!
  const tileSlots = [-7, -6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4];

  const fallAngle = -hazard.treeFallProgress * (Math.PI / 2 - 0.05);

  return (
    <group>
      {/* Lush Roblox sunny daytime grass ground */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.06, -10]} receiveShadow>
        <planeGeometry args={[300, 340]} />
        <meshStandardMaterial color="#65a30d" roughness={0.92} />
      </mesh>

      {/* Dual-Carriageway Clean Slate Asphalt Road (width 14.0: x = -7.0 .. +7.0) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -10]} receiveShadow>
        <planeGeometry args={[14.0, 300]} />
        <meshStandardMaterial color="#334155" roughness={0.85} />
      </mesh>

      {/* ======== PHYSICAL CENTER CONCRETE + GREEN GARDEN MEDIAN (NO CONTRAFLOW!) ======== */}
      <group position={[0, 0, -10]}>
        {/* Concrete Median Curb Base */}
        <mesh position={[0, 0.13, 0]} receiveShadow castShadow>
          <boxGeometry args={[1.5, 0.26, 300]} />
          <meshStandardMaterial color="#e2e8f0" roughness={0.75} />
        </mesh>
        {/* Lush Green Grass Median Top Strip */}
        <mesh position={[0, 0.27, 0]} receiveShadow>
          <boxGeometry args={[1.06, 0.06, 300]} />
          <meshStandardMaterial color="#65a30d" roughness={0.88} />
        </mesh>
        {/* Yellow Inner Curb Warning Lines flanking median */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-0.92, 0.016, 0]}>
          <planeGeometry args={[0.14, 300]} />
          <meshStandardMaterial color="#facc15" roughness={0.55} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0.92, 0.016, 0]}>
          <planeGeometry args={[0.14, 300]} />
          <meshStandardMaterial color="#facc15" roughness={0.55} />
        </mesh>
      </group>

      {/* Outer Concrete Sidewalks — Left sidewalk opens a clean intersection mouth at z = +12.5 .. +23.5 when Alt Road is active! */}
      {hazard.altRoadOpacity > 0.05 ? (
        <>
          {/* Forward segment of left sidewalk (z = -160 .. +12.5 -> length 172.5, center -73.75) */}
          <mesh position={[-8.1, 0.09, -73.75]} receiveShadow>
            <boxGeometry args={[2.2, 0.18, 172.5]} />
            <meshStandardMaterial color="#cbd5e1" roughness={0.8} />
          </mesh>
          {/* Rear segment of left sidewalk (z = +23.5 .. +140 -> length 116.5, center +81.75) */}
          <mesh position={[-8.1, 0.09, 81.75]} receiveShadow>
            <boxGeometry args={[2.2, 0.18, 116.5]} />
            <meshStandardMaterial color="#cbd5e1" roughness={0.8} />
          </mesh>
        </>
      ) : (
        <mesh position={[-8.1, 0.09, -10]} receiveShadow>
          <boxGeometry args={[2.2, 0.18, 300]} />
          <meshStandardMaterial color="#cbd5e1" roughness={0.8} />
        </mesh>
      )}
      <mesh position={[8.1, 0.09, -10]} receiveShadow>
        <boxGeometry args={[2.2, 0.18, 300]} />
        <meshStandardMaterial color="#cbd5e1" roughness={0.8} />
      </mesh>

      {/* Periodic Scrolling Scenery (Strictly periodic on ROAD_TILE = 20) */}
      {tileSlots.map((slot) => {
        const z = slot * ROAD_TILE + tileOffset;
        // Clear left sidewalk & buildings cleanly around the extended Jalur Alternatif corridor
        const nearAltExit = hazard.altRoadOpacity > 0.05 && z > -25 && z < 32;

        return (
          <group key={slot} position={[0, 0, z]}>
            {/* Sub-lane dashed white divider lines in middle of each carriageway (x = ±3.88) */}
            {[-7.5, -2.5, 2.5, 7.5].map((dz, i) => (
              <React.Fragment key={i}>
                <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-3.88, 0.016, dz]}>
                  <planeGeometry args={[0.15, 2.3]} />
                  <meshStandardMaterial color="#f8fafc" roughness={0.5} />
                </mesh>
                <mesh rotation={[-Math.PI / 2, 0, 0]} position={[3.88, 0.016, dz]}>
                  <planeGeometry args={[0.15, 2.3]} />
                  <meshStandardMaterial color="#f8fafc" roughness={0.5} />
                </mesh>
              </React.Fragment>
            ))}

            {/* Trimmed Blocky Median Bushes along center garden divider */}
            {[-5, 5].map((bz, bi) => (
              <mesh key={bi} position={[0, 0.52, bz]} castShadow>
                <boxGeometry args={[0.82, 0.48, 1.5]} />
                <meshStandardMaterial color="#16a34a" roughness={0.78} />
              </mesh>
            ))}

            {/* Right Streetlight */}
            <group position={[7.7, 0, 0]}>
              <mesh position={[0, 3.1, 0]} castShadow>
                <boxGeometry args={[0.2, 6.2, 0.2]} />
                <meshStandardMaterial color="#64748b" metalness={0.4} roughness={0.45} />
              </mesh>
              <mesh position={[-1.0, 6.1, 0]}>
                <boxGeometry args={[2.1, 0.15, 0.15]} />
                <meshStandardMaterial color="#64748b" metalness={0.4} roughness={0.45} />
              </mesh>
              <mesh position={[-1.8, 6.0, 0]}>
                <boxGeometry args={[0.58, 0.13, 0.3]} />
                <meshStandardMaterial color="#f8fafc" roughness={0.3} />
              </mesh>
            </group>

            {/* Left Streetlight */}
            {!nearAltExit && (
              <group position={[-7.7, 0, -10]}>
                <mesh position={[0, 3.1, 0]} castShadow>
                  <boxGeometry args={[0.2, 6.2, 0.2]} />
                  <meshStandardMaterial color="#64748b" metalness={0.4} roughness={0.45} />
                </mesh>
                <mesh position={[1.0, 6.1, 0]}>
                  <boxGeometry args={[2.1, 0.15, 0.15]} />
                  <meshStandardMaterial color="#64748b" metalness={0.4} roughness={0.45} />
                </mesh>
                <mesh position={[1.8, 6.0, 0]}>
                  <boxGeometry args={[0.58, 0.13, 0.3]} />
                  <meshStandardMaterial color="#f8fafc" roughness={0.3} />
                </mesh>
              </group>
            )}

            {/* Blocky Tropical Trees (x = ±11.8) */}
            <group position={[11.8, 0, -5]}>
              <mesh position={[0, 1.3, 0]} castShadow>
                <boxGeometry args={[0.6, 2.6, 0.6]} />
                <meshStandardMaterial color="#854d0e" roughness={0.85} />
              </mesh>
              <mesh position={[0, 3.1, 0]} castShadow>
                <boxGeometry args={[2.5, 1.6, 2.5]} />
                <meshStandardMaterial color="#16a34a" roughness={0.72} />
              </mesh>
              <mesh position={[0, 4.2, 0]} castShadow>
                <boxGeometry args={[1.6, 1.05, 1.6]} />
                <meshStandardMaterial color="#22c55e" roughness={0.72} />
              </mesh>
            </group>

            {!nearAltExit && (
              <group position={[-11.8, 0, 4]}>
                <mesh position={[0, 1.3, 0]} castShadow>
                  <boxGeometry args={[0.6, 2.6, 0.6]} />
                  <meshStandardMaterial color="#854d0e" roughness={0.85} />
                </mesh>
                <mesh position={[0, 3.1, 0]} castShadow>
                  <boxGeometry args={[2.4, 1.6, 2.4]} />
                  <meshStandardMaterial color="#16a34a" roughness={0.72} />
                </mesh>
                <mesh position={[0, 4.15, 0]} castShadow>
                  <boxGeometry args={[1.5, 1.0, 1.5]} />
                  <meshStandardMaterial color="#4ade80" roughness={0.72} />
                </mesh>
              </group>
            )}

            {/* Cheerful Pastel-Modern Surabaya Roblox Buildings */}
            <group position={[19.5, 0, 2]}>
              <mesh position={[0, 5.4, 0]} castShadow>
                <boxGeometry args={[7.6, 10.8, 8.4]} />
                <meshStandardMaterial color="#f5efe6" roughness={0.75} />
              </mesh>
              <mesh position={[0, 11.0, 0]}>
                <boxGeometry args={[8.0, 0.6, 8.8]} />
                <meshStandardMaterial color="#ea580c" roughness={0.65} />
              </mesh>
              {[2.4, 4.8, 7.2, 9.2].map((wy, wi) => (
                <mesh key={wi} position={[-3.84, wy, 0]}>
                  <boxGeometry args={[0.08, 0.95, 5.8]} />
                  <meshStandardMaterial color="#38bdf8" roughness={0.25} metalness={0.25} />
                </mesh>
              ))}
            </group>

            {!nearAltExit && (
              <group position={[-19.8, 0, -4]}>
                <mesh position={[0, 4.6, 0]} castShadow>
                  <boxGeometry args={[7.2, 9.2, 8.0]} />
                  <meshStandardMaterial color="#e0f2fe" roughness={0.75} />
                </mesh>
                <mesh position={[0, 9.4, 0]}>
                  <boxGeometry args={[7.6, 0.55, 8.4]} />
                  <meshStandardMaterial color="#0284c7" roughness={0.6} />
                </mesh>
                {[2.2, 4.6, 7.0].map((wy, wi) => (
                  <mesh key={wi} position={[3.64, wy, 0]}>
                    <boxGeometry args={[0.08, 0.9, 5.4]} />
                    <meshStandardMaterial color="#0ea5e9" roughness={0.25} metalness={0.2} />
                  </mesh>
                ))}
              </group>
            )}

            {/* Fluffy White Blocky Roblox Clouds */}
            <group position={[-16, 28, -6]}>
              <mesh>
                <boxGeometry args={[8.5, 1.8, 4.2]} />
                <meshStandardMaterial color="#ffffff" roughness={0.9} />
              </mesh>
              <mesh position={[1.5, 1.1, 0]}>
                <boxGeometry args={[4.8, 1.4, 3.4]} />
                <meshStandardMaterial color="#f8fafc" roughness={0.9} />
              </mesh>
            </group>
            <group position={[18, 30, 5]}>
              <mesh>
                <boxGeometry args={[7.5, 1.6, 4.0]} />
                <meshStandardMaterial color="#ffffff" roughness={0.9} />
              </mesh>
            </group>
          </group>
        );
      })}

      {/* ======== DISTANT LEFT ALTERNATIVE EXIT ROAD (LONG 110-UNIT ROAD TO HORIZON — ZERO DEAD END!) ======== */}
      {hazard.altRoadOpacity > 0.01 && (
        <group position={[-6.8, 0, ALT_EXIT_Z]} rotation={[0, 0.66, 0]}>
          {/* Long branch road extending 110 units to the horizon */}
          <mesh
            rotation={[-Math.PI / 2, 0, 0]}
            position={[0, 0.016, -54.0]}
            receiveShadow
          >
            <planeGeometry args={[6.4, 110.0]} />
            <meshStandardMaterial
              color="#334155"
              transparent
              opacity={hazard.altRoadOpacity}
              roughness={0.85}
            />
          </mesh>

          {/* Clean Outer Concrete Sidewalks strictly on LEFT & RIGHT edges (x = ±3.55) */}
          {[-3.55, 3.55].map((edgeX, ci) => (
            <mesh key={ci} position={[edgeX, 0.08, -56.0]}>
              <boxGeometry args={[0.7, 0.16, 108.0]} />
              <meshStandardMaterial
                color="#cbd5e1"
                transparent
                opacity={hazard.altRoadOpacity}
                roughness={0.8}
              />
            </mesh>
          ))}

          {/* Dashed white center line along the entire alternative road */}
          {[-4, -10, -16, -22, -28, -34, -40, -46, -52, -58, -64, -70].map((dz, di) => (
            <mesh key={di} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.026, dz]}>
              <planeGeometry args={[0.15, 2.2]} />
              <meshBasicMaterial
                color="#f8fafc"
                transparent
                opacity={hazard.altRoadOpacity * 0.9}
              />
            </mesh>
          ))}

          {/* Luminous Emerald Guiding Chevrons visible from High Bird's-Eye Map View */}
          {[-2.5, -8.0, -13.5, -19.0, -24.5].map((cz, i) => {
            const pulse = 0.6 + 0.4 * Math.sin(frame * 0.18 - i * 1.0);
            return (
              <mesh key={i} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.035, cz]}>
                <planeGeometry args={[2.5, 0.95]} />
                <meshBasicMaterial
                  color="#22c55e"
                  transparent
                  opacity={hazard.altRoadOpacity * pulse * 0.92}
                  depthWrite={false}
                />
              </mesh>
            );
          })}

          {/* Green Indonesian Highway Gantry Sign spanning cleanly across the Alt Road mouth */}
          <group position={[0, 0, -5.5]} scale={hazard.altRoadOpacity}>
            <mesh position={[-3.3, 2.8, 0]} castShadow>
              <boxGeometry args={[0.28, 5.6, 0.28]} />
              <meshStandardMaterial color="#64748b" metalness={0.5} />
            </mesh>
            <mesh position={[3.3, 2.8, 0]} castShadow>
              <boxGeometry args={[0.28, 5.6, 0.28]} />
              <meshStandardMaterial color="#64748b" metalness={0.5} />
            </mesh>
            <mesh position={[0, 5.3, 0]}>
              <boxGeometry args={[6.9, 0.26, 0.26]} />
              <meshStandardMaterial color="#64748b" metalness={0.5} />
            </mesh>
            <mesh position={[0, 5.05, 0.16]}>
              <boxGeometry args={[5.2, 1.2, 0.14]} />
              <meshStandardMaterial color="#15803d" roughness={0.4} />
            </mesh>
            <mesh position={[-1.5, 5.05, 0.25]}>
              <boxGeometry args={[1.1, 0.28, 0.04]} />
              <meshBasicMaterial color="#ffffff" />
            </mesh>
            <mesh position={[0.8, 5.05, 0.25]}>
              <boxGeometry args={[2.4, 0.28, 0.04]} />
              <meshBasicMaterial color="#dcfce7" />
            </mesh>
          </group>
        </group>
      )}

      {/* ===================== SURABAYA DAYTIME HORIZON SKYLINE ===================== */}
      <group position={[0, 0, -118]}>
        <mesh position={[-8, 13, 0]}>
          <cylinderGeometry args={[0.55, 2.3, 26, 8]} />
          <meshStandardMaterial color="#f8fafc" roughness={0.5} />
        </mesh>
        <mesh position={[-8, 26.5, 0]}>
          <sphereGeometry args={[0.75, 10, 10]} />
          <meshStandardMaterial color="#facc15" roughness={0.3} />
        </mesh>
        {[-24, 24].map((px, idx) => (
          <group key={idx} position={[px, 0, -10]}>
            <mesh position={[-2.2, 14, 0]}>
              <boxGeometry args={[1.1, 28, 1.1]} />
              <meshStandardMaterial color="#e2e8f0" roughness={0.5} />
            </mesh>
            <mesh position={[2.2, 14, 0]}>
              <boxGeometry args={[1.1, 28, 1.1]} />
              <meshStandardMaterial color="#e2e8f0" roughness={0.5} />
            </mesh>
            <mesh position={[0, 20, 0]}>
              <boxGeometry args={[5.6, 1.1, 1.1]} />
              <meshStandardMaterial color="#ef4444" roughness={0.5} />
            </mesh>
          </group>
        ))}
      </group>

      {/* ======== ANIMATED FALLING TREE (ZERO CONES! BLOCKS ENTIRE LEFT CARRIAGEWAY TO MEDIAN) ======== */}
      {hazard.propsScale > 0.01 && (
        <group
          position={[0, 0, hazard.propsZ]}
          scale={[hazard.propsScale, hazard.propsScale, hazard.propsScale]}
        >
          {/* Broken Tree Stump anchored on left sidewalk edge (x = -7.5) */}
          <mesh position={[-7.5, 0.48, 0]} castShadow>
            <boxGeometry args={[0.92, 0.96, 0.92]} />
            <meshStandardMaterial color="#78350f" roughness={0.9} />
          </mesh>
          {/* Bright splintered wood fracture top */}
          <mesh position={[-7.5, 0.98, 0]}>
            <boxGeometry args={[0.76, 0.07, 0.76]} />
            <meshStandardMaterial color="#fde68a" roughness={0.85} />
          </mesh>

          {/* Hinged Upper Trunk + Sprawling Blocky Canopy that SNAPS & FALLS right across x = -7.5 .. -0.9! */}
          <group position={[-7.4, 0.95, 0]} rotation={[0, 0.08, fallAngle]}>
            {/* Main Tall Trunk (5.8 units tall -> reaches x ≈ -1.6 when horizontal!) */}
            <mesh position={[0, 2.9, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.88, 5.8, 0.92]} />
              <meshStandardMaterial color="#78350f" roughness={0.88} />
            </mesh>
            {/* Splintered base end */}
            <mesh position={[0, 0.02, 0]}>
              <boxGeometry args={[0.72, 0.08, 0.72]} />
              <meshStandardMaterial color="#fef3c7" roughness={0.85} />
            </mesh>
            {/* Side branch */}
            <mesh position={[0.45, 3.4, -0.35]} rotation={[0.35, 0, -0.6]} castShadow>
              <boxGeometry args={[0.36, 1.6, 0.36]} />
              <meshStandardMaterial color="#78350f" roughness={0.9} />
            </mesh>

            {/* Lush Blocky Roblox Foliage Canopy at top of tree (lands right against the center median!) */}
            <group position={[0, 5.6, -0.15]}>
              <mesh castShadow receiveShadow>
                <boxGeometry args={[2.4, 2.2, 2.6]} />
                <meshStandardMaterial color="#15803d" roughness={0.78} />
              </mesh>
              <mesh position={[0.55, -0.5, 0.5]} castShadow>
                <boxGeometry args={[1.7, 1.5, 1.7]} />
                <meshStandardMaterial color="#22c55e" roughness={0.75} />
              </mesh>
              <mesh position={[-0.45, 0.65, -0.6]} castShadow>
                <boxGeometry args={[1.5, 1.3, 1.5]} />
                <meshStandardMaterial color="#16a34a" roughness={0.78} />
              </mesh>
            </group>
          </group>

          {/* Scattered Loose Leaf Blocks & Wood Splinters on Asphalt after impact! */}
          {hazard.treeFallProgress > 0.88 && (
            <group>
              {[
                [-5.6, 0.16, 0.95, '#22c55e', 0.38],
                [-4.1, 0.14, 1.25, '#16a34a', 0.32],
                [-2.4, 0.18, 1.1, '#4ade80', 0.42],
                [-6.2, 0.12, -0.9, '#92400e', 0.28],
                [-3.2, 0.14, -1.15, '#15803d', 0.35],
              ].map(([lx, ly, lz, col, sz], idx) => (
                <mesh
                  key={idx}
                  position={[lx as number, ly as number, lz as number]}
                  rotation={[0.2 * idx, 0.5 * idx, 0.15 * idx]}
                >
                  <boxGeometry args={[sz as number, (sz as number) * 0.7, sz as number]} />
                  <meshStandardMaterial color={col as string} roughness={0.8} />
                </mesh>
              ))}
            </group>
          )}
        </group>
      )}
    </group>
  );
};
