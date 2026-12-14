import React from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RobloxRider, RiderPalette } from './RobloxRider';
import { SpatialEffects3D } from './SpatialEffects3D';
import { SurabayaWorld } from './SurabayaWorld';
import {
  getBimaState,
  getCameraState,
  getDinaState,
  getHazardState,
  getRakaState,
  getSariState,
} from './timeline';

const RAKA_PALETTE: RiderPalette = {
  name: 'Adam',
  jacket: '#2563eb',       // Vibrant Blue
  jacketAccent: '#60a5fa',
  helmet: '#f8fafc',       // White open-face helmet
  scooterBody: '#ef4444',  // Red scooter
  pants: '#1e293b',
  skin: '#facc15',         // Classic bright Roblox warm yellow-peach skin!
};

const DINA_PALETTE: RiderPalette = {
  name: 'Pelapor #2',
  jacket: '#0d9488',       // Teal jacket
  jacketAccent: '#5eead4',
  helmet: '#f8fafc',
  scooterBody: '#64748b',  // Silver scooter
  pants: '#1e293b',
  skin: '#fcd34d',
};

const BIMA_PALETTE: RiderPalette = {
  name: 'Sean',
  jacket: '#f97316',       // Vibrant Orange
  jacketAccent: '#fef08a',
  helmet: '#1e293b',       // Charcoal open-face helmet
  scooterBody: '#0284c7',  // Sky Blue scooter
  pants: '#1e293b',
  skin: '#fbbf24',
};

const SARI_PALETTE: RiderPalette = {
  name: 'Uril',
  jacket: '#8b5cf6',       // Lavender-Violet jacket
  jacketAccent: '#f0abfc',
  helmet: '#facc15',       // Yellow helmet
  scooterBody: '#f8fafc',  // White scooter
  pants: '#1e293b',
  skin: '#fde047',
};

/**
 * Synchronous deterministic camera controller (ZERO 1-frame lag during parallel Remotion worker rendering!)
 */
const DeterministicCameraRig: React.FC<{ frame: number }> = ({ frame }) => {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const cam = getCameraState(frame);

  camera.position.set(cam.pos.x, cam.pos.y, cam.pos.z);
  if (Math.abs(camera.fov - cam.fov) > 0.01) {
    camera.fov = cam.fov;
    camera.updateProjectionMatrix();
  }
  camera.lookAt(cam.lookAt.x, cam.lookAt.y, cam.lookAt.z);
  camera.updateMatrixWorld();

  return null;
};

export const KelanaScene3D: React.FC<{ frame: number }> = ({ frame }) => {
  const hazard = getHazardState(frame);
  const raka = getRakaState(frame);
  const dina = getDinaState(frame);
  const bima = getBimaState(frame);
  const sari = getSariState(frame);

  return (
    <>
      {/* Bright sunny Roblox morning sky — cheerful, clean, vibrant! */}
      <color attach="background" args={['#93c5fd']} />
      <fog attach="fog" args={['#bae6fd', 48, 155]} />

      <DeterministicCameraRig frame={frame} />

      {/* Bright sunny daylight Roblox engine lighting with crisp soft shadows */}
      <ambientLight intensity={0.92} color="#ffffff" />
      <hemisphereLight args={['#e0f2fe', '#65a30d', 0.65]} />
      <directionalLight
        position={[18, 32, -16]}
        intensity={1.55}
        color="#fffbeb"
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
      />
      <directionalLight position={[-14, 16, 20]} intensity={0.55} color="#dbeafe" />

      {/* Sunny 3D Surabaya Road, Skyline, Alternative Exit & Fallen Tree Hazard */}
      <SurabayaWorld frame={frame} hazard={hazard} />

      {/* 4 Expressive Roblox R6 Characters + Scooters + Live KELANA Handlebar Units */}
      <RobloxRider frame={frame} state={raka} palette={RAKA_PALETTE} />
      <RobloxRider frame={frame} state={dina} palette={DINA_PALETTE} />
      <RobloxRider frame={frame} state={bima} palette={BIMA_PALETTE} />
      <RobloxRider frame={frame} state={sari} palette={SARI_PALETTE} />

      {/* 3D MQTT Beams, Relay Tower, Hazard Pin, 400m Cone, Clear Wave */}
      <SpatialEffects3D frame={frame} hazard={hazard} />
    </>
  );
};
