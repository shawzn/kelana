import * as THREE from 'three';

export type FaceExpression = 'HAPPY' | 'SHOCKED' | 'FOCUSED' | 'RELIEVED';

const textureCache = new Map<string, THREE.CanvasTexture>();

/**
 * Generates crisp 256x256 2D cartoon Roblox face decals (inspired by classic R6 viral animations):
 * - HAPPY: cheerful squinting `^ ^` eyes + wide `:D` smile with red-pink mouth interior
 * - SHOCKED: wide round `O O` eyes + raised brows + startled open `O` mouth + blue sweat drop
 * - FOCUSED: determined brows + crisp dark eyes + confident smirk
 * - RELIEVED: joyful closed-arc smiling eyes + rosy cheeks + big open grin!
 */
export function getRobloxFaceTexture(
  expression: FaceExpression,
  skinColor: string
): THREE.CanvasTexture {
  const key = `${expression}_${skinColor}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Base Roblox head skin fill
    ctx.fillStyle = skinColor;
    ctx.fillRect(0, 0, 256, 256);

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (expression === 'HAPPY') {
      // Rosy soft cheeks
      ctx.fillStyle = 'rgba(244, 114, 182, 0.28)';
      ctx.beginPath();
      ctx.ellipse(58, 148, 22, 13, 0, 0, Math.PI * 2);
      ctx.ellipse(198, 148, 22, 13, 0, 0, Math.PI * 2);
      ctx.fill();

      // Happy squinting `^ ^` eyes
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.arc(82, 118, 24, Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(174, 118, 24, Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();

      // Wide open `:D` cartoon smile with bright red interior & white teeth strip
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.moveTo(78, 146);
      ctx.lineTo(178, 146);
      ctx.quadraticCurveTo(176, 206, 128, 206);
      ctx.quadraticCurveTo(80, 206, 78, 146);
      ctx.closePath();
      ctx.fill();

      // Upper white teeth bar
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(88, 148, 80, 14);

      // Tongue highlight
      ctx.fillStyle = '#fb7185';
      ctx.beginPath();
      ctx.ellipse(128, 194, 24, 11, 0, 0, Math.PI * 2);
      ctx.fill();

      // Crisp black smile outline
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(78, 146);
      ctx.lineTo(178, 146);
      ctx.quadraticCurveTo(176, 206, 128, 206);
      ctx.quadraticCurveTo(80, 206, 78, 146);
      ctx.closePath();
      ctx.stroke();
    } else if (expression === 'SHOCKED') {
      // High alarmed eyebrows
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 11;
      ctx.beginPath();
      ctx.moveTo(56, 70);
      ctx.quadraticCurveTo(82, 54, 108, 72);
      ctx.moveTo(148, 72);
      ctx.quadraticCurveTo(174, 54, 200, 70);
      ctx.stroke();

      // Wide surprised white eyes + tiny dark pupils
      for (const ex of [82, 174]) {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.ellipse(ex, 112, 24, 28, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 9;
        ctx.stroke();

        ctx.fillStyle = '#111827';
        ctx.beginPath();
        ctx.arc(ex, 114, 10, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(ex - 4, 109, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Open shocked `"O"` mouth
      ctx.fillStyle = '#991b1b';
      ctx.beginPath();
      ctx.ellipse(128, 178, 28, 34, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 10;
      ctx.stroke();

      // Anime/Roblox blue sweat drop on right temple
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(222, 68);
      ctx.quadraticCurveTo(238, 96, 222, 108);
      ctx.quadraticCurveTo(206, 96, 222, 68);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 4;
      ctx.stroke();
    } else if (expression === 'FOCUSED') {
      // Determined angled eyebrows
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.moveTo(58, 78);
      ctx.lineTo(106, 90);
      ctx.moveTo(198, 78);
      ctx.lineTo(150, 90);
      ctx.stroke();

      // Solid shiny Roblox oval eyes
      for (const ex of [82, 174]) {
        ctx.fillStyle = '#111827';
        ctx.beginPath();
        ctx.ellipse(ex, 118, 15, 22, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(ex - 4, 109, 5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Confident determined smile
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 11;
      ctx.beginPath();
      ctx.moveTo(92, 168);
      ctx.quadraticCurveTo(132, 184, 168, 162);
      ctx.stroke();
    } else {
      // RELIEVED: Extra bright happy squinting eyes + big grateful grin + pink cheeks!
      ctx.fillStyle = 'rgba(244, 114, 182, 0.42)';
      ctx.beginPath();
      ctx.ellipse(54, 146, 26, 15, 0, 0, Math.PI * 2);
      ctx.ellipse(202, 146, 26, 15, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 15;
      ctx.beginPath();
      ctx.arc(82, 118, 25, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(174, 118, 25, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();

      // Extra big relieved grin
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.moveTo(70, 144);
      ctx.lineTo(186, 144);
      ctx.quadraticCurveTo(182, 212, 128, 212);
      ctx.quadraticCurveTo(74, 212, 70, 144);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(80, 146, 96, 16);

      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(70, 144);
      ctx.lineTo(186, 144);
      ctx.quadraticCurveTo(182, 212, 128, 212);
      ctx.quadraticCurveTo(74, 212, 70, 144);
      ctx.closePath();
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}
