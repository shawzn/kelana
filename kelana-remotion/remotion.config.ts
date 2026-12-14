import { Config } from '@remotion/cli/config';

Config.setVideoImageFormat('jpeg');
Config.setJpegQuality(92);
Config.setOverwriteOutput(true);
// ANGLE works reliably with GPU on Windows (ROG) and falls back cleanly on headless Chromium
Config.setChromiumOpenGlRenderer('angle');
