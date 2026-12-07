import * as THREE from 'three';

/**
 * A rounded sign board with white, outlined text (the garage sign, errand labels; DESIGN §13 one style).
 * 512×192 so it stays crisp at phone pixel ratios. Built once per sign, never per frame.
 */
export function signTexture(text: string, color: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 192;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
    g.beginPath();
    // roundRect is missing on iOS < 16: fall back to a square board.
    if (typeof g.roundRect === 'function') g.roundRect(10, 10, 492, 172, 52);
    else g.rect(10, 10, 492, 172);
    g.fill();
    g.lineWidth = 12;
    g.strokeStyle = '#ffffff';
    g.stroke();
    // A dark outline under the white text, so it reads over bright ground too; long labels shrink to fit.
    let size = 88;
    g.font = `900 ${size}px system-ui, sans-serif`;
    while (size > 40 && g.measureText(text).width > 450) {
      size -= 4;
      g.font = `900 ${size}px system-ui, sans-serif`;
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 10;
    g.strokeStyle = 'rgba(60, 30, 20, 0.55)';
    g.strokeText(text, 256, 102);
    g.fillStyle = '#ffffff';
    g.fillText(text, 256, 102);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
