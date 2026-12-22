import * as THREE from 'three';

// High-Resolution Procedural Night Highway Studio Reflection EnvMap for realistic metallic clearcoat paint & glass
export function createNightHighwayEnvMap(renderer) {
  if (!renderer || typeof THREE.PMREMGenerator !== 'function') return null;

  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  // Deep midnight sky -> rich urban indigo horizon -> dark wet reflective asphalt ground
  const bg = ctx.createLinearGradient(0, 0, 0, 512);
  bg.addColorStop(0.0, '#070d1f');
  bg.addColorStop(0.28, '#142042');
  bg.addColorStop(0.45, '#2e3f68');
  bg.addColorStop(0.50, '#4d5370');
  bg.addColorStop(0.54, '#1b2235');
  bg.addColorStop(0.68, '#0c101b');
  bg.addColorStop(1.0, '#04060b');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 512);

  // Crisp studio-style overhead highway light ribbons for liquid clearcoat gleams
  const strips = [
    { x: 180, y: 92, rx: 145, ry: 22, col: 'rgba(255, 242, 218, 0.98)' },
    { x: 512, y: 68, rx: 220, ry: 24, col: 'rgba(235, 248, 255, 1.0)' },
    { x: 844, y: 92, rx: 145, ry: 22, col: 'rgba(255, 240, 214, 0.98)' },
    { x: 340, y: 158, rx: 185, ry: 15, col: 'rgba(255, 216, 165, 0.72)' },
    { x: 684, y: 158, rx: 185, ry: 15, col: 'rgba(182, 224, 255, 0.76)' },
    { x: 140, y: 242, rx: 165, ry: 18, col: 'rgba(130, 206, 255, 0.62)' },
    { x: 420, y: 246, rx: 140, ry: 14, col: 'rgba(255, 198, 138, 0.62)' },
    { x: 660, y: 246, rx: 140, ry: 14, col: 'rgba(255, 196, 136, 0.60)' },
    { x: 890, y: 242, rx: 165, ry: 18, col: 'rgba(130, 206, 255, 0.62)' },
    { x: 512, y: 266, rx: 230, ry: 16, col: 'rgba(255, 58, 86, 0.40)' },
    { x: 260, y: 318, rx: 180, ry: 20, col: 'rgba(92, 132, 196, 0.28)' },
    { x: 764, y: 318, rx: 180, ry: 20, col: 'rgba(198, 138, 92, 0.26)' },
  ];

  for (let i = 0; i < strips.length; i++) {
    const o = strips[i];
    ctx.save();
    ctx.translate(o.x, o.y);
    ctx.scale(o.rx, o.ry);
    const g = ctx.createRadialGradient(0, 0, 0.04, 0, 0, 1);
    g.addColorStop(0, o.col);
    g.addColorStop(0.5, o.col.replace(/[\d.]+\)$/, '0.35)'));
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.fillStyle = 'rgba(255, 252, 245, 0.92)';
  ctx.fillRect(360, 62, 304, 10);
  ctx.fillStyle = 'rgba(255, 232, 190, 0.85)';
  ctx.fillRect(96, 88, 168, 8);
  ctx.fillRect(760, 88, 168, 8);

  const equirect = new THREE.CanvasTexture(canvas);
  equirect.mapping = THREE.EquirectangularReflectionMapping;
  equirect.colorSpace = THREE.SRGBColorSpace;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envRT = pmrem.fromEquirectangular(equirect);
  equirect.dispose();
  pmrem.dispose();
  return envRT.texture;
}

// High-Resolution Procedural Daylight Highway Sky Reflection EnvMap
export function createDayHighwayEnvMap(renderer) {
  if (!renderer || typeof THREE.PMREMGenerator !== 'function') return null;

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, 0, 256);
  bg.addColorStop(0.0, '#1e5ba8');
  bg.addColorStop(0.24, '#4c94db');
  bg.addColorStop(0.44, '#a6d2f5');
  bg.addColorStop(0.50, '#dcebfa');
  bg.addColorStop(0.53, '#5c636e');
  bg.addColorStop(0.72, '#343942');
  bg.addColorStop(1.0, '#1d2026');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 256);

  const clouds = [
    { x: 110, y: 54, rx: 90, ry: 14, col: 'rgba(255, 255, 255, 0.55)' },
    { x: 260, y: 42, rx: 120, ry: 16, col: 'rgba(255, 252, 240, 0.65)' },
    { x: 410, y: 58, rx: 85, ry: 13, col: 'rgba(255, 255, 255, 0.50)' },
    { x: 185, y: 92, rx: 110, ry: 10, col: 'rgba(255, 250, 238, 0.42)' },
    { x: 350, y: 96, rx: 95, ry: 11, col: 'rgba(240, 248, 255, 0.40)' },
  ];
  for (let i = 0; i < clouds.length; i++) {
    const o = clouds[i];
    ctx.save();
    ctx.translate(o.x, o.y);
    ctx.scale(o.rx, o.ry);
    const g = ctx.createRadialGradient(0, 0, 0.05, 0, 0, 1);
    g.addColorStop(0, o.col);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const sun = ctx.createRadialGradient(165, 62, 4, 165, 62, 54);
  sun.addColorStop(0.0, 'rgba(255, 254, 242, 1.0)');
  sun.addColorStop(0.28, 'rgba(255, 244, 210, 0.72)');
  sun.addColorStop(1.0, 'rgba(255, 240, 200, 0.0)');
  ctx.fillStyle = sun;
  ctx.fillRect(100, 4, 130, 118);

  const equirect = new THREE.CanvasTexture(canvas);
  equirect.mapping = THREE.EquirectangularReflectionMapping;
  equirect.colorSpace = THREE.SRGBColorSpace;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envRT = pmrem.fromEquirectangular(equirect);
  equirect.dispose();
  pmrem.dispose();
  return envRT.texture;
}

// High-Resolution Procedural Rainstorm Wet Highway EnvMap
export function createRainHighwayEnvMap(renderer) {
  if (!renderer || typeof THREE.PMREMGenerator !== 'function') return null;

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, 0, 256);
  bg.addColorStop(0.0, '#0a1222');
  bg.addColorStop(0.32, '#1a273d');
  bg.addColorStop(0.48, '#2d3f59');
  bg.addColorStop(0.52, '#162030');
  bg.addColorStop(0.75, '#0b111c');
  bg.addColorStop(1.0, '#05080f');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 256);

  const streaks = [
    { x: 95, y: 52, rx: 78, ry: 18, col: 'rgba(255, 224, 172, 0.78)' },
    { x: 256, y: 42, rx: 115, ry: 20, col: 'rgba(182, 225, 255, 0.82)' },
    { x: 418, y: 52, rx: 78, ry: 18, col: 'rgba(255, 224, 172, 0.78)' },
    { x: 170, y: 120, rx: 95, ry: 14, col: 'rgba(115, 190, 255, 0.50)' },
    { x: 342, y: 120, rx: 95, ry: 14, col: 'rgba(255, 185, 130, 0.46)' },
    { x: 256, y: 142, rx: 140, ry: 12, col: 'rgba(255, 60, 88, 0.34)' },
  ];
  for (let i = 0; i < streaks.length; i++) {
    const o = streaks[i];
    ctx.save();
    ctx.translate(o.x, o.y);
    ctx.scale(o.rx, o.ry);
    const g = ctx.createRadialGradient(0, 0, 0.05, 0, 0, 1);
    g.addColorStop(0, o.col);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const equirect = new THREE.CanvasTexture(canvas);
  equirect.mapping = THREE.EquirectangularReflectionMapping;
  equirect.colorSpace = THREE.SRGBColorSpace;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envRT = pmrem.fromEquirectangular(equirect);
  equirect.dispose();
  pmrem.dispose();
  return envRT.texture;
}
