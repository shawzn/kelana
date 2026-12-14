import React from 'react';
import {
  AbsoluteFill,
  Audio,
  Sequence,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { ThreeCanvas } from '@remotion/three';
import { HudOverlays } from './components/HudOverlays';
import { TacticalMap2D } from './components/TacticalMap2D';
import { KelanaScene3D } from './scene/KelanaScene3D';

export interface KelanaExhibitionProps {
  enableAudio?: boolean;
}

export const KelanaExhibitionVideo: React.FC<KelanaExhibitionProps> = ({
  enableAudio = true,
}) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();

  return (
    <AbsoluteFill style={{ backgroundColor: '#93c5fd' }}>
      {/* 3D Roblox-style World & Characters driven 100% deterministically by `frame` */}
      <ThreeCanvas
        width={width}
        height={height}
        shadows
        dpr={1}
        camera={{ fov: 40, near: 0.1, far: 260, position: [2.6, 3.1, -10.2] }}
      >
        <KelanaScene3D frame={frame} />
      </ThreeCanvas>

      {/* Full-Screen 2D Flat City Map Zoom-Out for Scene 5A (true 400m city scale!) */}
      <TacticalMap2D frame={frame} />

      {/* Exhibition-grade 2D HUD Overlays */}
      <HudOverlays frame={frame} />

      {/* Subtle Synthesized SFX & Seamless 45s Ambient Bed (optional via enableAudio) */}
      {enableAudio && (
        <>
          <Audio src={staticFile('sfx/ambient-bed.wav')} volume={0.38} />

          {/* Scene 3: Raka presses Red Button SW1 + MQTT QoS 1 send */}
          <Sequence from={385} durationInFrames={12}>
            <Audio src={staticFile('sfx/click.wav')} volume={0.65} />
          </Sequence>
          <Sequence from={392} durationInFrames={20}>
            <Audio src={staticFile('sfx/mqtt-send.wav')} volume={0.55} />
          </Sequence>

          {/* Scene 4: Dina confirms -> CONFIRMED 100% */}
          <Sequence from={574} durationInFrames={12}>
            <Audio src={staticFile('sfx/click.wav')} volume={0.55} />
          </Sequence>
          <Sequence from={594} durationInFrames={30}>
            <Audio src={staticFile('sfx/confirmed.wav')} volume={0.62} />
          </Sequence>

          {/* Scene 5: Bima enters 400m cone from afar -> Buzzer alert -> SW6 Black Mute */}
          <Sequence from={732} durationInFrames={52}>
            <Audio src={staticFile('sfx/buzzer-alert.wav')} volume={0.52} />
          </Sequence>
          <Sequence from={784} durationInFrames={15}>
            <Audio src={staticFile('sfx/mute.wav')} volume={0.65} />
          </Sequence>

          {/* Scene 6: Raka presses SW5 Green CLEAR -> Relieving chime */}
          <Sequence from={1032} durationInFrames={12}>
            <Audio src={staticFile('sfx/click.wav')} volume={0.6} />
          </Sequence>
          <Sequence from={1038} durationInFrames={40}>
            <Audio src={staticFile('sfx/clear-chime.wav')} volume={0.65} />
          </Sequence>
        </>
      )}
    </AbsoluteFill>
  );
};
