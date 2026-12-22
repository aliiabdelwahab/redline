import * as THREE from 'three';

function drawSkylineBand(ctx, w, horizonY, colorHex, litColorA, litColorB, seedOffset) {
  ctx.fillStyle = colorHex;
  for (let i = 0; i < 42; i++) {
    const hHash = ((i * 2654435761 + seedOffset) >>> 0);
    const x = (i / 42) * w;
    const bw = 16 + (hHash % 24);
    const bh = 22 + ((hHash >>> 5) % 68);
    ctx.fillRect(x, horizonY - bh, bw, bh);

    // Subtle specular window glints reflected in car paint & glass
    if (litColorA) {
      for (let wy = horizonY - bh + 5; wy < horizonY - 4; wy += 7) {
        if (((hHash + wy * 13) & 3) === 0) {
          ctx.fillStyle = ((hHash + wy) & 1) ? litColorA : litColorB;
          ctx.fillRect(x + 3, wy, bw - 6, 2);
        }
      }
      ctx.fillStyle = colorHex;
    }
  }
}

// High-Resolution 1024x512 Procedural Night Expressway Studio Reflection EnvMap
// Engineered for liquid metallic clearcoat reflections, sweeping highway light ribbons & crisp glass gleams
export function createNightHighwayEnvMap(renderer) {
  if (!renderer || typeof THREE.PMREMGenerator !== 'function') return null;

  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Deep midnight indigo zenith -> rich electric metropolitan horizon -> wet reflective dark asphalt
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0.0, '#040814');
  bg.addColorStop(0.22, '#0d1834');
  bg.addColorStop(0.42, '#22335e');
  bg.addColorStop(0.485, '#525b88');
  bg.addColorStop(0.505, '#7a5c7e');
  bg.addColorStop(0.53, '#1e253b');
  bg.addColorStop(0.68, '#0b101d');
  bg.addColorStop(1.0, '#03050a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Horizon city skyline silhouette + lit window strips (reflects subtly along curved car doors & rear glass!)
  drawSkylineBand(
    ctx,
    w,
    258,
    '#0b1122',
    'rgba(255, 214, 152, 0.72)',
    'rgba(128, 224, 255, 0.72)',
    17
  );

  // Soft volumetric city light pollution + crimson brake bounce along horizon
  const strips = [
    { x: 150, y: 84, rx: 165, ry: 22, col: 'rgba(255, 240, 210, 0.98)' },
    { x: 512, y: 58, rx: 250, ry: 26, col: 'rgba(240, 250, 255, 1.0)' },
    { x: 874, y: 84, rx: 165, ry: 22, col: 'rgba(255, 238, 205, 0.98)' },
    { x: 325, y: 148, rx: 195, ry: 16, col: 'rgba(255, 208, 148, 0.78)' },
    { x: 699, y: 148, rx: 195, ry: 16, col: 'rgba(155, 222, 255, 0.82)' },
    { x: 130, y: 242, rx: 175, ry: 20, col: 'rgba(95, 205, 255, 0.68)' },
    { x: 400, y: 248, rx: 150, ry: 15, col: 'rgba(255, 190, 122, 0.68)' },
    { x: 645, y: 248, rx: 150, ry: 15, col: 'rgba(255, 188, 120, 0.65)' },
    { x: 895, y: 242, rx: 175, ry: 20, col: 'rgba(95, 205, 255, 0.68)' },
    { x: 512, y: 274, rx: 245, ry: 18, col: 'rgba(255, 48, 82, 0.48)' },
    { x: 240, y: 332, rx: 195, ry: 22, col: 'rgba(84, 142, 218, 0.32)' },
    { x: 784, y: 332, rx: 195, ry: 22, col: 'rgba(218, 146, 86, 0.30)' },
  ];

  for (let i = 0; i < strips.length; i++) {
    const o = strips[i];
    ctx.save();
    ctx.translate(o.x, o.y);
    ctx.scale(o.rx, o.ry);
    const g = ctx.createRadialGradient(0, 0, 0.04, 0, 0, 1);
    g.addColorStop(0, o.col);
    g.addColorStop(0.45, o.col.replace(/[\d.]+\)$/, '0.38)'));
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Razor-sharp automotive studio-style overhead LED/sodium light bars (creates liquid body-line highlights!)
  ctx.fillStyle = 'rgba(255, 254, 250, 0.98)';
  ctx.fillRect(340, 52, 344, 11);
  ctx.fillStyle = 'rgba(255, 232, 185, 0.95)';
  ctx.fillRect(72, 80, 196, 9);
  ctx.fillRect(756, 80, 196, 9);
  ctx.fillStyle = 'rgba(185, 236, 255, 0.88)';
  ctx.fillRect(218, 142, 210, 6);
  ctx.fillRect(596, 142, 210, 6);

  // Subtle horizon neon accent shimmer
  ctx.fillStyle = 'rgba(56, 232, 255, 0.42)';
  ctx.fillRect(0, 256, w, 2);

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

// High-Resolution 1024x512 Procedural Crisp Daylight Expressway Reflection EnvMap
export function createDayHighwayEnvMap(renderer) {
  if (!renderer || typeof THREE.PMREMGenerator !== 'function') return null;

  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Rich high-contrast clear sky -> crisp golden-blue horizon -> deep asphalt bounce
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0.0, '#14499c');
  bg.addColorStop(0.22, '#347cd4');
  bg.addColorStop(0.42, '#8ac2f0');
  bg.addColorStop(0.495, '#eef6fd');
  bg.addColorStop(0.51, '#b8c3cf');
  bg.addColorStop(0.54, '#4e5662');
  bg.addColorStop(0.72, '#2a303a');
  bg.addColorStop(1.0, '#161920');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Crisp daytime skyline silhouette along horizon (grounds metallic side-panel reflections!)
  drawSkylineBand(ctx, w, 258, 'rgba(92, 118, 148, 0.72)', null, null, 41);

  // Sculpted sunlit cloud banks for realistic sky reflection texture on hoods & windshields
  const clouds = [
    { x: 160, y: 102, rx: 175, ry: 26, col: 'rgba(255, 255, 255, 0.76)' },
    { x: 470, y: 84, rx: 230, ry: 32, col: 'rgba(255, 253, 244, 0.85)' },
    { x: 810, y: 112, rx: 170, ry: 24, col: 'rgba(255, 255, 255, 0.72)' },
    { x: 310, y: 176, rx: 210, ry: 20, col: 'rgba(255, 250, 238, 0.56)' },
    { x: 690, y: 180, rx: 190, ry: 22, col: 'rgba(242, 248, 255, 0.56)' },
    { x: 960, y: 162, rx: 140, ry: 18, col: 'rgba(255, 252, 245, 0.50)' },
  ];
  for (let i = 0; i < clouds.length; i++) {
    const o = clouds[i];
    ctx.save();
    ctx.translate(o.x, o.y);
    ctx.scale(o.rx, o.ry);
    const g = ctx.createRadialGradient(0, 0, 0.06, 0, 0, 1);
    g.addColorStop(0, o.col);
    g.addColorStop(0.55, o.col.replace(/[\d.]+\)$/, '0.32)'));
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Intense solar specular disc + warm atmospheric halo (gives razor-sharp sunlit car clearcoat pops!)
  const sun = ctx.createRadialGradient(320, 118, 8, 320, 118, 128);
  sun.addColorStop(0.0, 'rgba(255, 255, 248, 1.0)');
  sun.addColorStop(0.18, 'rgba(255, 248, 224, 0.94)');
  sun.addColorStop(0.45, 'rgba(255, 238, 198, 0.42)');
  sun.addColorStop(1.0, 'rgba(255, 236, 190, 0.0)');
  ctx.fillStyle = sun;
  ctx.fillRect(180, 0, 280, 250);

  // Subtle sunlit road reflection strip
  ctx.fillStyle = 'rgba(230, 242, 255, 0.28)';
  ctx.fillRect(0, 258, w, 5);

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

// High-Resolution 1024x512 Procedural Stormy Rain-Soaked Expressway Reflection EnvMap
export function createRainHighwayEnvMap(renderer) {
  if (!renderer || typeof THREE.PMREMGenerator !== 'function') return null;

  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0.0, '#070e1d');
  bg.addColorStop(0.28, '#13223a');
  bg.addColorStop(0.46, '#273c5a');
  bg.addColorStop(0.50, '#3a4e6e');
  bg.addColorStop(0.53, '#131d2d');
  bg.addColorStop(0.75, '#090f1a');
  bg.addColorStop(1.0, '#04070d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Rainy backlit city skyline silhouette
  drawSkylineBand(
    ctx,
    w,
    258,
    '#0b1424',
    'rgba(255, 210, 148, 0.78)',
    'rgba(120, 220, 255, 0.80)',
    73
  );

  // Intense wet-storm sodium & cyan specular bands for glass-slick rain reflections
  const streaks = [
    { x: 180, y: 98, rx: 165, ry: 32, col: 'rgba(255, 224, 170, 0.90)' },
    { x: 512, y: 78, rx: 240, ry: 34, col: 'rgba(178, 228, 255, 0.94)' },
    { x: 844, y: 98, rx: 165, ry: 32, col: 'rgba(255, 222, 168, 0.90)' },
    { x: 335, y: 228, rx: 200, ry: 26, col: 'rgba(105, 198, 255, 0.65)' },
    { x: 688, y: 228, rx: 200, ry: 26, col: 'rgba(255, 186, 128, 0.62)' },
    { x: 512, y: 280, rx: 280, ry: 24, col: 'rgba(255, 52, 86, 0.48)' },
  ];
  for (let i = 0; i < streaks.length; i++) {
    const o = streaks[i];
    ctx.save();
    ctx.translate(o.x, o.y);
    ctx.scale(o.rx, o.ry);
    const g = ctx.createRadialGradient(0, 0, 0.05, 0, 0, 1);
    g.addColorStop(0, o.col);
    g.addColorStop(0.5, o.col.replace(/[\d.]+\)$/, '0.34)'));
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Crisp overhead highway light reflection bars
  ctx.fillStyle = 'rgba(215, 242, 255, 0.92)';
  ctx.fillRect(362, 70, 300, 10);
  ctx.fillStyle = 'rgba(255, 226, 176, 0.88)';
  ctx.fillRect(102, 92, 164, 8);
  ctx.fillRect(758, 92, 164, 8);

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
