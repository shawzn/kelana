import React from 'react';
import { Composition } from 'remotion';
import { KelanaExhibitionVideo } from './KelanaExhibitionVideo';
import { DURATION_FRAMES, FPS } from './scene/timeline';

export const RemotionRoot: React.FC = () => {
  return (
    <>
      {/* Main Exhibition Video (1920x1080, 16:9, 30fps, 45s seamless loop + subtle SFX) */}
      <Composition
        id="KelanaPameran"
        component={KelanaExhibitionVideo}
        durationInFrames={DURATION_FRAMES}
        fps={FPS}
        width={1920}
        height={1080}
        defaultProps={{ enableAudio: true }}
      />

      {/* Silent Exhibition Variant (pure visual loop, zero audio track) */}
      <Composition
        id="KelanaPameranSilent"
        component={KelanaExhibitionVideo}
        durationInFrames={DURATION_FRAMES}
        fps={FPS}
        width={1920}
        height={1080}
        defaultProps={{ enableAudio: false }}
      />
    </>
  );
};
