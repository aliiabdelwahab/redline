import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import {
  LANE_COUNT,
  LANE_CENTERS,
  ROAD_HALF_WIDTH,
  GUARDRAIL_X,
  STAGING_OUTER_X,
} from './physics.js';
import {
  createNightHighwayEnvMap,
  createDayHighwayEnvMap,
  createRainHighwayEnvMap,
} from './envMaps.js';
import {
  loadPlayerCarGLB,
  getFeatheredShadowTexture,
  getDualHeadlightBeamTexture,
} from './carModels.js';
import { attachCarLicensePlates } from './licensePlate.js';
import {
  TUNNEL_START,
  TUNNEL_END,
  wrapCircuitDistance,
  projectHighwayPoint,
  getWorldHeading,
  isInsideTunnelSpan,
} from './highway.js';
import { createHighwayScenery } from './highwayScenery.js';
import { PERF } from './perf.js';

export const CAMERA_MODES = Object.freeze(['CHASE', 'DRIVER', 'HOOD', 'BUMPER']);
export const BEAM_MODES = Object.freeze(['LOW', 'HIGH', 'STROBE']);
export const ENV_MODES = Object.freeze(['night', 'day', 'rain']);

// Staging Area / Rest Stop (PA) world-distance layout (shared with physics.js)
const STAGING_BACK_W = -12;
const STAGING_OPEN_W = 48;
const STAGING_MERGE_END_W = 165;

// Pre-allocated camera & instancing working objects (zero per-frame allocations)
const _camPos = new THREE.Vector3();
const _camLook = new THREE.Vector3();
const _instMatrix = new THREE.Matrix4();
const _instPos = new THREE.Vector3();
const _instQuat = new THREE.Quaternion();
const _instScale = new THREE.Vector3(1, 1, 1);
const _oneScale = new THREE.Vector3(1, 1, 1);
const _zeroScale = new THREE.Vector3(0, 0, 0);
const _instEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _hProj = { x: 0, y: 0, z: 0, heading: 0, pitch: 0 };
const _hProj2 = { x: 0, y: 0, z: 0, heading: 0, pitch: 0 };

function createAsphaltTexture(maxAnisotropy) {
  const w = 1024;
  const h = 2048;
  const texScale = PERF.asphaltScale;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * texScale);
  canvas.height = Math.round(h * texScale);
  const ctx = canvas.getContext('2d');
  if (texScale !== 1) ctx.scale(texScale, texScale);

  // Clean, high-clarity charcoal highway tarmac base (clearly readable in Night, Day & Rain!)
  ctx.fillStyle = '#1e2433';
  ctx.fillRect(0, 0, w, h);

  // Subtle longitudinal paving-lane tonal variation across all 5 lanes (no wide shoulder!)
  const roadW = ROAD_HALF_WIDTH * 2; // 19.3m
  const pxPerM = w / roadW;
  const laneCentersM = LANE_CENTERS; // [-7.4, -3.7, 0.0, 3.7, 7.4]
  const laneShades = ['#212838', '#1c2231', '#202736', '#1c2231', '#222939'];
  for (let i = 0; i < laneCentersM.length; i++) {
    const lx = (laneCentersM[i] - 1.85 + ROAD_HALF_WIDTH) * pxPerM;
    ctx.fillStyle = laneShades[i];
    ctx.fillRect(lx, 0, 3.7 * pxPerM, h);
  }

  // Crisp fine mineral aggregate grain (real high-definition expressway asphalt texture)
  const grainCount = PERF.isMobile ? 24000 : 48000;
  for (let i = 0; i < grainCount; i++) {
    const x = ((i * 73 + (i >> 8) * 19) & 1023);
    const y = ((i * 251 + Math.floor(i / 1024) * 53) & 2047);
    const bright = (i & 7) === 0;
    const shade = bright ? 48 + ((i * 17) % 24) : 22 + ((i * 29) % 26);
    ctx.fillStyle = `rgb(${shade},${shade + 4},${shade + 10})`;
    ctx.fillRect(x, y, (i & 3) === 0 ? 2 : 1, (i & 5) === 0 ? 2 : 1);
  }

  // Subtle tar-sealed longitudinal seam cracks along the 4 lane dividers
  const dividersM = [-5.55, -1.85, 1.85, 5.55];
  ctx.strokeStyle = 'rgba(8, 11, 18, 0.42)';
  ctx.lineWidth = 2.0;
  for (let s = 0; s < dividersM.length; s++) {
    const sx = (dividersM[s] + ROAD_HALF_WIDTH) * pxPerM + (s - 1.5) * 3;
    ctx.beginPath();
    ctx.moveTo(sx, 0);
    for (let y = 64; y <= h; y += 64) {
      ctx.lineTo(sx + Math.sin(y * 0.015 + s * 2.1) * 3.5, y);
    }
    ctx.stroke();
  }

  // Clean, balanced tire-wear tracks down every one of the 5 lanes (subtle so tarmac stays crisp)
  for (let i = 0; i < laneCentersM.length; i++) {
    const cx = (laneCentersM[i] + ROAD_HALF_WIDTH) * pxPerM;
    const gL = ctx.createLinearGradient(cx - 60, 0, cx - 18, 0);
    gL.addColorStop(0, 'rgba(7, 10, 16, 0)');
    gL.addColorStop(0.5, 'rgba(7, 10, 16, 0.24)');
    gL.addColorStop(1, 'rgba(7, 10, 16, 0)');
    ctx.fillStyle = gL;
    ctx.fillRect(cx - 60, 0, 42, h);

    const gR = ctx.createLinearGradient(cx + 18, 0, cx + 60, 0);
    gR.addColorStop(0, 'rgba(7, 10, 16, 0)');
    gR.addColorStop(0.5, 'rgba(7, 10, 16, 0.24)');
    gR.addColorStop(1, 'rgba(7, 10, 16, 0)');
    ctx.fillStyle = gR;
    ctx.fillRect(cx + 18, 0, 42, h);
  }

  // Crisp, high-visibility outer lane boundary lines flush against concrete barriers at ±9.25m
  const leftEdgePx = (-9.25 + ROAD_HALF_WIDTH) * pxPerM;
  const rightEdgePx = (9.25 + ROAD_HALF_WIDTH) * pxPerM;

  ctx.fillStyle = 'rgba(10, 13, 20, 0.55)';
  ctx.fillRect(leftEdgePx - 7, 0, 14, h);
  ctx.fillRect(rightEdgePx - 7, 0, 14, h);
  ctx.fillStyle = 'rgba(248, 251, 255, 0.98)';
  ctx.fillRect(leftEdgePx - 5, 0, 10, h);
  ctx.fillRect(rightEdgePx - 5, 0, 10, h);

  // Crisp crimson barrier-edge curb tick marks right next to the wall
  for (let y = 0; y < h; y += 96) {
    ctx.fillStyle = 'rgba(255, 52, 82, 0.72)';
    ctx.fillRect(Math.max(0, leftEdgePx - 15), y, 7, 38);
    ctx.fillRect(Math.min(w - 7, rightEdgePx + 8), y, 7, 38);
  }

  // 4 razor-sharp dashed lane dividers separating the 5 lanes (x = -5.55, -1.85, +1.85, +5.55)
  for (let d = 0; d < dividersM.length; d++) {
    const xPx = (dividersM[d] + ROAD_HALF_WIDTH) * pxPerM;
    const isCenterPair = d === 1 || d === 2;
    for (let y = 36; y < h; y += 256) {
      // Subtle dark outline halo makes painted dashes pop crisply far down the road!
      ctx.fillStyle = 'rgba(10, 13, 20, 0.48)';
      ctx.fillRect(xPx - 6.5, y - 1, 13, 134);
      ctx.fillStyle = isCenterPair ? 'rgba(255, 218, 118, 0.97)' : 'rgba(244, 249, 255, 0.96)';
      ctx.fillRect(xPx - 5, y, 10, 132);
    }
  }

  const aniso = Math.min(16, maxAnisotropy || 1);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 16); // 340m road / 16 ≈ 21.25m per tile
  tex.anisotropy = aniso;
  tex.colorSpace = THREE.SRGBColorSpace;

  // Deterministic organic rain-slick puddles shared between RoughnessMap AND NormalMap
  const puddles = [];
  for (let p = 0; p < 26; p++) {
    puddles.push({
      px: 120 + ((p * 271) % 784),
      py: ((p * 521) % 1920) + 64,
      rx: 48 + ((p * 59) % 86),
      ry: 130 + ((p * 113) % 230),
    });
  }

  // High-Contrast Wet-Asphalt Roughness Map (mirror puddles + glossy damp wheel tracks vs rough shoulders!)
  const rCanvas = document.createElement('canvas');
  rCanvas.width = Math.round(w * texScale);
  rCanvas.height = Math.round(h * texScale);
  const rCtx = rCanvas.getContext('2d');
  if (texScale !== 1) rCtx.scale(texScale, texScale);
  rCtx.fillStyle = '#8e8e8e'; // Damp tarmac base (~0.56 roughness)
  rCtx.fillRect(0, 0, w, h);

  // Micro-roughness aggregate noise
  const roughGrainCount = PERF.isMobile ? 7000 : 28000;
  for (let i = 0; i < roughGrainCount; i++) {
    const x = ((i * 89 + (i >> 7) * 13) & 1023);
    const y = ((i * 293 + Math.floor(i / 1024) * 41) & 2047);
    const shade = 104 + ((i * 31) % 92);
    rCtx.fillStyle = `rgb(${shade},${shade},${shade})`;
    rCtx.fillRect(x, y, 3, 3);
  }

  // Glossy damp tire-track reflection corridors in every lane
  for (let i = 0; i < laneCentersM.length; i++) {
    const cx = (laneCentersM[i] + ROAD_HALF_WIDTH) * pxPerM;
    const trackGrad = rCtx.createLinearGradient(cx - 84, 0, cx + 84, 0);
    trackGrad.addColorStop(0.0, 'rgba(56,56,56,0)');
    trackGrad.addColorStop(0.24, 'rgba(54,54,54,0.82)');
    trackGrad.addColorStop(0.5, 'rgba(92,92,92,0.45)');
    trackGrad.addColorStop(0.76, 'rgba(54,54,54,0.82)');
    trackGrad.addColorStop(1.0, 'rgba(56,56,56,0)');
    rCtx.fillStyle = trackGrad;
    rCtx.fillRect(cx - 84, 0, 168, h);
  }

  // Mirror-slick rain puddles scattered down the highway
  for (let p = 0; p < puddles.length; p++) {
    const pd = puddles[p];
    rCtx.save();
    rCtx.translate(pd.px, pd.py);
    rCtx.scale(pd.rx, pd.ry);
    const pg = rCtx.createRadialGradient(0, 0, 0.08, 0, 0, 1);
    pg.addColorStop(0, 'rgba(22, 22, 22, 0.92)');
    pg.addColorStop(0.58, 'rgba(48, 48, 48, 0.62)');
    pg.addColorStop(1, 'rgba(115, 115, 115, 0)');
    rCtx.fillStyle = pg;
    rCtx.beginPath();
    rCtx.arc(0, 0, 1, 0, Math.PI * 2);
    rCtx.fill();
    rCtx.restore();
  }

  // Matte narrow barrier curb edges (zero wide shoulder!)
  rCtx.fillStyle = 'rgba(226, 226, 226, 0.72)';
  rCtx.fillRect(0, 0, Math.max(4, leftEdgePx - 4), h);
  rCtx.fillRect(Math.min(w - 4, rightEdgePx + 4), 0, Math.max(4, w - (rightEdgePx + 4)), h);

  const roughTex = new THREE.CanvasTexture(rCanvas);
  roughTex.wrapS = THREE.RepeatWrapping;
  roughTex.wrapT = THREE.RepeatWrapping;
  roughTex.repeat.set(1, 16);
  roughTex.anisotropy = aniso;

  // Procedural Tangent-Space Asphalt Normal Map (scaled cleanly to 256x512 on mobile, 512x1024 on PC!)
  const nScale = PERF.normalMapScale;
  const nw = Math.round(512 * nScale);
  const nh = Math.round(1024 * nScale);
  const heightField = new Float32Array(nw * nh);
  const seamXs = dividersM.map((m) => Math.round(((m + ROAD_HALF_WIDTH) / roadW) * nw));
  for (let y = 0; y < nh; y++) {
    for (let x = 0; x < nw; x++) {
      // Deterministic multi-octave asphalt grain hash
      let n1 = ((x * 374761393 + y * 668265263) ^ (x * 1274126177)) >>> 0;
      n1 = (Math.imul(n1 ^ (n1 >>> 13), 1274126177) >>> 0) / 4294967295;
      const bx = x >> 1;
      const by = y >> 1;
      let n2 = ((bx * 2246822519 + by * 3266489917) ^ (bx * 668265263)) >>> 0;
      n2 = (Math.imul(n2 ^ (n2 >>> 15), 2246822519) >>> 0) / 4294967295;

      let elev = n1 * 0.55 + n2 * 0.45;
      // Subtle longitudinal paving seam grooves along the 4 lane dividers
      const seamDist = Math.min(
        Math.abs(x - seamXs[0]),
        Math.abs(x - seamXs[1]),
        Math.abs(x - seamXs[2]),
        Math.abs(x - seamXs[3])
      );
      if (seamDist < 2) elev -= 0.42;
      heightField[y * nw + x] = elev;
    }
  }

  // Smooth out micro-grain inside puddles so water pools reflect like glass!
  const pScaleX = nw / w;
  const pScaleY = nh / h;
  for (let p = 0; p < puddles.length; p++) {
    const cx = puddles[p].px * pScaleX;
    const cy = puddles[p].py * pScaleY;
    const rx = puddles[p].rx * pScaleX;
    const ry = puddles[p].ry * pScaleY;
    const x0 = Math.max(0, Math.floor(cx - rx));
    const x1 = Math.min(nw - 1, Math.ceil(cx + rx));
    const y0 = Math.max(0, Math.floor(cy - ry));
    const y1 = Math.min(nh - 1, Math.ceil(cy + ry));
    for (let y = y0; y <= y1; y++) {
      const dy = (y - cy) / ry;
      for (let x = x0; x <= x1; x++) {
        const dx = (x - cx) / rx;
        const d2 = dx * dx + dy * dy;
        if (d2 < 1.0) {
          const flatten = (1.0 - d2) * 0.88;
          const idx = y * nw + x;
          heightField[idx] = heightField[idx] * (1.0 - flatten) + 0.5 * flatten;
        }
      }
    }
  }

  const normalData = new Uint8Array(nw * nh * 4);
  const strength = 1.35;
  for (let y = 0; y < nh; y++) {
    const ym = (y - 1 + nh) & (nh - 1);
    const yp = (y + 1) & (nh - 1);
    for (let x = 0; x < nw; x++) {
      const xm = (x - 1 + nw) & (nw - 1);
      const xp = (x + 1) & (nw - 1);
      const dx = (heightField[y * nw + xp] - heightField[y * nw + xm]) * strength;
      const dy = (heightField[yp * nw + x] - heightField[ym * nw + x]) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      const o = (y * nw + x) * 4;
      normalData[o] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      normalData[o + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      normalData[o + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      normalData[o + 3] = 255;
    }
  }
  const normalTex = new THREE.DataTexture(normalData, nw, nh, THREE.RGBAFormat);
  normalTex.flipY = true;
  normalTex.wrapS = THREE.RepeatWrapping;
  normalTex.wrapT = THREE.RepeatWrapping;
  normalTex.repeat.set(1, 16);
  normalTex.anisotropy = aniso;
  normalTex.needsUpdate = true;

  return { map: tex, roughnessMap: roughTex, normalMap: normalTex };
}

function createBarrierTexture(maxAnisotropy) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  // Weathered expressway concrete base with lower splash grime gradient
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0.0, '#6a7282');
  grad.addColorStop(0.18, '#555d6d');
  grad.addColorStop(0.75, '#3e4554');
  grad.addColorStop(1.0, '#272c38');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 128);

  // Fine concrete surface speckle
  for (let i = 0; i < 4500; i++) {
    const x = (i * 83) & 511;
    const y = ((i * 59) + (i >> 9) * 17) & 127;
    const s = 48 + ((i * 23) % 44);
    ctx.fillStyle = `rgba(${s},${s + 4},${s + 10},0.35)`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Precast jersey barrier panel seams every 128px
  for (let x = 0; x < 512; x += 128) {
    ctx.fillStyle = 'rgba(12, 15, 22, 0.65)';
    ctx.fillRect(x, 0, 4, 128);
    ctx.fillStyle = 'rgba(190, 205, 228, 0.16)';
    ctx.fillRect(x + 4, 0, 2, 128);
  }

  // Subtle horizontal retroreflective accent stripe along upper shoulder
  ctx.fillStyle = 'rgba(220, 232, 250, 0.22)';
  ctx.fillRect(0, 14, 512, 6);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(36, 1);
  tex.anisotropy = Math.min(8, maxAnisotropy || 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createUrbanGroundTextures(maxAnisotropy) {
  const w = 512;
  const h = 512;
  const dCanvas = document.createElement('canvas');
  dCanvas.width = w;
  dCanvas.height = h;
  const dCtx = dCanvas.getContext('2d');

  const eCanvas = document.createElement('canvas');
  eCanvas.width = w;
  eCanvas.height = h;
  const eCtx = eCanvas.getContext('2d');
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);

  // Dark urban blocks with cross-street avenues below the elevated expressway
  dCtx.fillStyle = '#181e28';
  dCtx.fillRect(0, 0, w, h);

  // City blocks & rooftop concrete pads
  for (let by = 0; by < 4; by++) {
    for (let bx = 0; bx < 4; bx++) {
      const x = bx * 128 + 14;
      const y = by * 128 + 14;
      dCtx.fillStyle = ((bx + by) & 1) === 0 ? '#232b38' : '#1e2532';
      dCtx.fillRect(x, y, 100, 100);
      dCtx.strokeStyle = 'rgba(130, 150, 178, 0.14)';
      dCtx.lineWidth = 2;
      dCtx.strokeRect(x + 3, y + 3, 94, 94);
    }
  }

  // Intersecting below-highway boulevards + glowing night avenue streetlights
  for (let a = 0; a < 4; a++) {
    const pos = a * 128;
    dCtx.fillStyle = '#11161f';
    dCtx.fillRect(pos - 10, 0, 20, h);
    dCtx.fillRect(0, pos - 10, w, 20);

    // Subtle avenue lane dashes
    dCtx.fillStyle = 'rgba(210, 224, 245, 0.16)';
    for (let t = 8; t < h; t += 24) {
      dCtx.fillRect(pos - 1, t, 2, 10);
      dCtx.fillRect(t, pos - 1, 10, 2);
    }

    // Glowing avenue streetlamp pools in emissiveMap (warm sodium + cool cyan cross streets!)
    for (let t = 32; t < h; t += 64) {
      const warm = ((a + t) & 64) === 0;
      const col = warm ? 'rgba(255, 186, 98, 0.72)' : 'rgba(110, 210, 255, 0.56)';
      const g1 = eCtx.createRadialGradient(pos, t, 1, pos, t, 14);
      g1.addColorStop(0, col);
      g1.addColorStop(1, 'rgba(0,0,0,0)');
      eCtx.fillStyle = g1;
      eCtx.fillRect(pos - 14, t - 14, 28, 28);

      const g2 = eCtx.createRadialGradient(t, pos, 1, t, pos, 14);
      g2.addColorStop(0, col);
      g2.addColorStop(1, 'rgba(0,0,0,0)');
      eCtx.fillStyle = g2;
      eCtx.fillRect(t - 14, pos - 14, 28, 28);
    }
  }

  const aniso = Math.min(8, maxAnisotropy || 1);
  const map = new THREE.CanvasTexture(dCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(9, 9);
  map.anisotropy = aniso;
  map.colorSpace = THREE.SRGBColorSpace;

  const emissiveMap = new THREE.CanvasTexture(eCanvas);
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.repeat.set(9, 9);
  emissiveMap.anisotropy = aniso;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  return { map, emissiveMap };
}

function createVolumetricConeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0.0, 'rgba(255, 224, 175, 0.0)');
  g.addColorStop(0.08, 'rgba(255, 220, 165, 0.75)');
  g.addColorStop(0.45, 'rgba(255, 198, 128, 0.24)');
  g.addColorStop(0.85, 'rgba(255, 185, 110, 0.04)');
  g.addColorStop(1.0, 'rgba(255, 180, 100, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGlowTexture(innerRgba, midRgba, outerRgba) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, innerRgba);
  g.addColorStop(0.35, midRgba);
  g.addColorStop(1, outerRgba);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// High-resolution procedural architectural facade textures (Glass Curtain-Wall & Concrete High-Rise)
// Outputs albedo + night emissive + glass/spandrel roughness maps so skyline reflects sky & headlights!
function createArchitecturalFacadeTextures(style, maxAnisotropy, repeatY = 1) {
  const w = 512;
  const h = 1024;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = w;
  diffCanvas.height = h;
  const dCtx = diffCanvas.getContext('2d');

  const emCanvas = document.createElement('canvas');
  emCanvas.width = w;
  emCanvas.height = h;
  const eCtx = emCanvas.getContext('2d');
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);

  const rCanvas = document.createElement('canvas');
  rCanvas.width = w;
  rCanvas.height = h;
  const rCtx = rCanvas.getContext('2d');
  rCtx.fillStyle = style === 'glass' ? '#9a9a9a' : '#d8d8d8';
  rCtx.fillRect(0, 0, w, h);

  const isGlass = style === 'glass';
  dCtx.fillStyle = isGlass ? '#213148' : '#4a515f';
  dCtx.fillRect(0, 0, w, h);

  const cols = isGlass ? 16 : 12;
  const colW = w / cols;
  const floorH = isGlass ? 26 : 30;
  const floors = Math.floor(h / floorH);

  for (let c = 0; c < cols; c++) {
    const shade = isGlass ? (c % 2 === 0 ? '#1b2a3e' : '#243750') : (c % 3 === 0 ? '#545b6a' : '#454c5a');
    dCtx.fillStyle = shade;
    dCtx.fillRect(c * colW, 0, colW, h);
  }

  const warmLit = ['#ffe2ad', '#ffd289', '#fff0cf', '#ffc778', '#ffdf9e'];
  const coolLit = ['#c4ecff', '#e8f7ff', '#9cd8ff', '#d4e8ff', '#b2e4ff'];

  for (let f = 0; f < floors; f++) {
    const fy = f * floorH;
    const isMechFloor = f > 2 && f % 14 === 0;

    dCtx.fillStyle = isGlass ? '#151e2c' : '#5f6776';
    dCtx.fillRect(0, fy, w, isGlass ? 7 : 10);
    dCtx.fillStyle = isGlass ? 'rgba(180, 218, 255, 0.16)' : 'rgba(255, 255, 255, 0.08)';
    dCtx.fillRect(0, fy, w, 2);

    if (isMechFloor) {
      dCtx.fillStyle = '#181e29';
      dCtx.fillRect(0, fy + 6, w, floorH - 6);
      dCtx.fillStyle = '#2d3648';
      for (let ly = fy + 9; ly < fy + floorH - 2; ly += 4) {
        dCtx.fillRect(4, ly, w - 8, 2);
      }
      continue;
    }

    const floorSeed = ((f * 73 + (isGlass ? 17 : 53)) ^ (f * 19)) & 255;
    const floorLitProb = floorSeed > 88 ? 0.58 : 0.18;

    for (let c = 0; c < cols; c++) {
      const suite = Math.floor(c / 2);
      const hash = ((f * 41 + suite * 29 + (isGlass ? 11 : 71)) ^ (f * suite * 7 + c * 13)) & 255;
      const wx = c * colW + (isGlass ? 2.5 : 4.5);
      const wy = fy + (isGlass ? 8 : 11);
      const ww = colW - (isGlass ? 5 : 9);
      const wh = floorH - (isGlass ? 10 : 14);

      const skyTint = 52 + (hash % 32);
      dCtx.fillStyle = isGlass
        ? `rgb(${skyTint - 6}, ${skyTint + 16}, ${skyTint + 42})`
        : `rgb(${skyTint - 14}, ${skyTint - 2}, ${skyTint + 16})`;
      dCtx.fillRect(wx, wy, ww, wh);

      // Glossy low-roughness window glass pane in roughnessMap!
      rCtx.fillStyle = isGlass ? '#202020' : '#4a4a4a';
      rCtx.fillRect(wx, wy, ww, wh);

      // Architectural glass diagonal sky reflection sheen
      dCtx.fillStyle = isGlass ? 'rgba(218, 240, 255, 0.24)' : 'rgba(195, 220, 244, 0.14)';
      dCtx.fillRect(wx + 1, wy + 1, ww - 2, Math.max(2, wh * 0.44));

      if ((hash & 7) < 3) {
        dCtx.fillStyle = 'rgba(10, 16, 26, 0.36)';
        dCtx.fillRect(wx, wy, ww, wh * 0.55);
      }

      const isLit = (hash / 255) < floorLitProb && ((hash * 17) & 15) > 2;
      if (isLit) {
        const useWarm = isGlass ? (hash & 3) === 0 : (hash & 3) !== 0;
        const pal = useWarm ? warmLit : coolLit;
        const col = pal[hash % pal.length];
        const alpha = 0.55 + ((hash % 44) / 100);
        eCtx.fillStyle = col;
        eCtx.globalAlpha = alpha;
        eCtx.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
        eCtx.fillStyle = 'rgba(255, 255, 255, 0.38)';
        eCtx.fillRect(wx + 1, wy + 1, ww - 2, Math.max(2, wh * 0.34));
        eCtx.globalAlpha = 1;
      }
    }

    dCtx.fillStyle = isGlass ? '#121a26' : '#3a414e';
    for (let c = 0; c <= cols; c++) {
      dCtx.fillRect(c * colW - 1, fy, 2, floorH);
    }
  }

  const aniso = Math.min(8, maxAnisotropy || 1);
  const setupTex = (cvs, isColor) => {
    const t = new THREE.CanvasTexture(cvs);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1, repeatY);
    t.anisotropy = aniso;
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };

  return {
    map: setupTex(diffCanvas, true),
    emissiveMap: setupTex(emCanvas, true),
    roughnessMap: setupTex(rCanvas, false),
  };
}

// Rich 1024x512 Panoramic Sky Dome with Stars, Moon/Sun + Mie Halo, Layered Clouds & Urban Horizon Glow!
function createSkyBackdropTexture(mode) {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, h);

  if (mode === 'day') {
    g.addColorStop(0.0, '#1249a3');
    g.addColorStop(0.24, '#2d76d2');
    g.addColorStop(0.42, '#78b8ec');
    g.addColorStop(0.50, '#d8ecfb');
    g.addColorStop(0.54, '#c4dff5');
    g.addColorStop(1.0, '#8db5d6');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Golden-white sun disc & wide atmospheric Mie scattering halo ahead-left
    const sx = 685;
    const sy = 175;
    const halo = ctx.createRadialGradient(sx, sy, 6, sx, sy, 175);
    halo.addColorStop(0.0, 'rgba(255, 255, 246, 1.0)');
    halo.addColorStop(0.11, 'rgba(255, 248, 224, 0.92)');
    halo.addColorStop(0.32, 'rgba(255, 236, 192, 0.34)');
    halo.addColorStop(1.0, 'rgba(255, 230, 180, 0.0)');
    ctx.fillStyle = halo;
    ctx.fillRect(sx - 180, sy - 180, 360, 360);

    // Sculpted sunlit cumulus & cirrus cloud layers across the upper dome
    for (let i = 0; i < 42; i++) {
      const hHash = ((i * 2654435761) >>> 0);
      const cx = (hHash % w);
      const cy = 95 + ((hHash >>> 6) % 135);
      const rx = 52 + ((hHash >>> 12) % 95);
      const ry = 10 + ((hHash >>> 16) % 18);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(rx, ry);
      const cg = ctx.createRadialGradient(0, -0.2, 0.08, 0, 0, 1);
      cg.addColorStop(0.0, 'rgba(255, 254, 250, 0.72)');
      cg.addColorStop(0.52, 'rgba(238, 246, 255, 0.38)');
      cg.addColorStop(1.0, 'rgba(220, 236, 252, 0.0)');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else if (mode === 'rain') {
    g.addColorStop(0.0, '#060c18');
    g.addColorStop(0.28, '#0f1c32');
    g.addColorStop(0.45, '#1d304c');
    g.addColorStop(0.50, '#2a3d5a');
    g.addColorStop(0.55, '#142032');
    g.addColorStop(1.0, '#080f1c');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Heavy backlit storm cloud shelves with warm-cyan urban bounce glow
    for (let i = 0; i < 55; i++) {
      const hHash = ((i * 2246822519 + 31) >>> 0);
      const cx = hHash % w;
      const cy = 70 + ((hHash >>> 7) % 165);
      const rx = 68 + ((hHash >>> 12) % 115);
      const ry = 14 + ((hHash >>> 17) % 24);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(rx, ry);
      const cg = ctx.createRadialGradient(0, 0.25, 0.1, 0, 0, 1);
      const lit = (hHash & 3) === 0;
      cg.addColorStop(0.0, lit ? 'rgba(62, 92, 134, 0.44)' : 'rgba(12, 20, 34, 0.56)');
      cg.addColorStop(1.0, 'rgba(12, 20, 34, 0.0)');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Distant horizon sodium/cyan rain-mist city glow
    const mist = ctx.createLinearGradient(0, 210, 0, 268);
    mist.addColorStop(0, 'rgba(60, 110, 165, 0)');
    mist.addColorStop(0.65, 'rgba(72, 118, 168, 0.24)');
    mist.addColorStop(1, 'rgba(20, 32, 50, 0)');
    ctx.fillStyle = mist;
    ctx.fillRect(0, 210, w, 58);
  } else {
    // Rich Wangan Midnight starry metropolis sky
    g.addColorStop(0.0, '#02040d');
    g.addColorStop(0.24, '#070e24');
    g.addColorStop(0.41, '#141c40');
    g.addColorStop(0.485, '#33204a');
    g.addColorStop(0.51, '#4c2c4a');
    g.addColorStop(0.545, '#121830');
    g.addColorStop(1.0, '#050812');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Crisp multi-magnitude night starfield in upper sky
    for (let i = 0; i < 420; i++) {
      const hHash = ((i * 2654435761 + 97) >>> 0);
      const sx = hHash % w;
      const sy = 14 + ((hHash >>> 10) % 192);
      const bright = 0.28 + ((hHash >>> 18) & 127) / 170;
      const r = (hHash & 15) === 0 ? 1.6 : 1.0;
      const tint = (hHash & 7) === 0 ? '255, 232, 195' : (hHash & 3) === 0 ? '185, 224, 255' : '240, 246, 255';
      ctx.fillStyle = `rgba(${tint}, ${Math.min(0.95, bright)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Glowing moon with soft atmospheric lunar halo above the expressway skyline
    const mx = 740;
    const my = 152;
    const mHalo = ctx.createRadialGradient(mx, my, 4, mx, my, 82);
    mHalo.addColorStop(0.0, 'rgba(246, 250, 255, 0.96)');
    mHalo.addColorStop(0.14, 'rgba(210, 228, 255, 0.72)');
    mHalo.addColorStop(0.38, 'rgba(130, 168, 235, 0.20)');
    mHalo.addColorStop(1.0, 'rgba(60, 95, 175, 0.0)');
    ctx.fillStyle = mHalo;
    ctx.fillRect(mx - 85, my - 85, 170, 170);

    // Subtle midnight stratocumulus wisps backlit by city glow
    for (let i = 0; i < 28; i++) {
      const hHash = ((i * 1597334677 + 13) >>> 0);
      const cx = hHash % w;
      const cy = 128 + ((hHash >>> 8) % 105);
      const rx = 58 + ((hHash >>> 14) % 98);
      const ry = 8 + ((hHash >>> 19) % 14);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(rx, ry);
      const cg = ctx.createRadialGradient(0, 0.3, 0.1, 0, 0, 1);
      cg.addColorStop(0.0, 'rgba(72, 62, 118, 0.26)');
      cg.addColorStop(1.0, 'rgba(20, 26, 54, 0.0)');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Warm metropolitan light-pollution band hugging the horizon
    const glow = ctx.createLinearGradient(0, 218, 0, 265);
    glow.addColorStop(0, 'rgba(255, 130, 90, 0)');
    glow.addColorStop(0.62, 'rgba(255, 126, 98, 0.16)');
    glow.addColorStop(1, 'rgba(40, 24, 60, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 218, w, 47);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStagingPadTexture(maxAnisotropy) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');

  // Dark concrete / staging asphalt apron
  ctx.fillStyle = '#181d28';
  ctx.fillRect(0, 0, 512, 1024);

  // Subtle paved aggregate texture
  for (let i = 0; i < 9000; i++) {
    const x = (i * 67) % 512;
    const y = ((i * 193) + Math.floor(i / 512) * 29) % 1024;
    const shade = 20 + ((i * 23) % 16);
    ctx.fillStyle = `rgb(${shade},${shade + 3},${shade + 8})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Safety yellow perimeter lines
  ctx.fillStyle = 'rgba(255, 196, 56, 0.85)';
  ctx.fillRect(10, 0, 8, 1024);
  ctx.fillRect(494, 0, 8, 1024);
  ctx.fillRect(10, 1006, 492, 10);

  // Center driving aisle divider dashed line
  ctx.fillStyle = 'rgba(56, 232, 255, 0.55)';
  for (let y = 32; y < 980; y += 64) {
    ctx.fillRect(252, y, 8, 34);
  }

  // 8 clean starting / staging parking bays (2 columns x 4 rows: bays 01-08)
  // Canvas Y=0 is front/exit (W=48), Y=1024 is rear wall (W=-12), total length 60m -> ~17.07 px/m
  const pxPerM = 1024 / 60;
  const bayWorldDists = [8, 18, 28, 38];
  ctx.strokeStyle = 'rgba(235, 244, 255, 0.82)';
  ctx.lineWidth = 4;

  for (let r = 0; r < bayWorldDists.length; r++) {
    const yCenter = (48 - bayWorldDists[r]) * pxPerM;
    const bayH = 6.6 * pxPerM;
    const yTop = yCenter - bayH * 0.5;
    for (let col = 0; col < 2; col++) {
      const bx = col === 0 ? 54 : 292;
      const bw = 166;
      ctx.fillStyle = 'rgba(56, 232, 255, 0.06)';
      ctx.fillRect(bx, yTop, bw, bayH);
      ctx.strokeRect(bx, yTop, bw, bayH);

      // Front launch stop line (crimson accent)
      ctx.fillStyle = 'rgba(255, 38, 72, 0.85)';
      ctx.fillRect(bx, yTop, bw, 5);

      // Bay number stencil
      const bayNum = `0${r * 2 + col + 1}`;
      ctx.fillStyle = 'rgba(220, 234, 255, 0.45)';
      ctx.font = 'bold 34px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(bayNum, bx + bw * 0.5, yCenter + 22);
    }
  }

  // Forward exit arrows near W = 44m
  ctx.fillStyle = 'rgba(56, 232, 255, 0.85)';
  for (const ax of [136, 374]) {
    ctx.beginPath();
    ctx.moveTo(ax, 18);
    ctx.lineTo(ax - 24, 52);
    ctx.lineTo(ax - 9, 52);
    ctx.lineTo(ax - 9, 86);
    ctx.lineTo(ax + 9, 86);
    ctx.lineTo(ax + 9, 52);
    ctx.lineTo(ax + 24, 52);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = Math.min(8, maxAnisotropy || 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStagingSignTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#092438';
  ctx.fillRect(0, 0, 512, 128);

  ctx.strokeStyle = '#38e8ff';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 112);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 36px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('STAGING AREA // PA-01', 256, 54);

  ctx.fillStyle = '#ffb020';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText('\u2190 MERGE LEFT ONTO EXPRESSWAY', 256, 96);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createHighwaySignTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#09382a';
  ctx.fillRect(0, 0, 512, 128);

  ctx.strokeStyle = '#d7fff2';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 112);

  ctx.fillStyle = '#effff8';
  ctx.font = 'bold 40px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('REDLINE', 256, 58);

  ctx.fillStyle = '#38e8ff';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText('ALL LANES OPEN  \u2022  EXIT 09', 256, 96);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Lightweight generic placeholder car rendered only during the brief moment before each real .glb finishes loading
function buildPlaceholderCar(spec, glowTexWarm, glowTexRed) {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const w = spec.width || 1.94;
  const h = spec.height || 1.32;
  const l = spec.length || 4.55;
  const halfL = l * 0.5;

  const paintMat = new THREE.MeshStandardMaterial({
    color: spec.paintHex || 0x2b6cb0,
    roughness: 0.26,
    metalness: 0.65,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x10131b,
    roughness: 0.45,
    metalness: 0.5,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0b1220,
    roughness: 0.1,
    metalness: 0.6,
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
  });
  glassMat.userData.chaseOpacity = 0.68;

  const tireMat = new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 0.84, metalness: 0.08 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xbac6d8, roughness: 0.26, metalness: 0.86 });
  const headlightMat = new THREE.MeshBasicMaterial({ color: 0xeaf8ff });
  const tailLightMat = new THREE.MeshBasicMaterial({ color: 0xff1938 });
  const brakeLightMat = new THREE.MeshBasicMaterial({ color: 0x520814 });

  const shadowMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w + 0.46, l + 0.62),
    new THREE.MeshBasicMaterial({
      map: getFeatheredShadowTexture(),
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    })
  );
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.02;
  root.add(shadowMesh);

  const bodyH = h * 0.42;
  const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(w, bodyH, l), paintMat);
  lowerBody.position.set(0, 0.34 + bodyH * 0.5, 0);
  bodyGroup.add(lowerBody);

  const cabinH = h * 0.34;
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(w * 0.80, cabinH, l * 0.46), glassMat);
  cabin.position.set(0, 0.34 + bodyH + cabinH * 0.45, 0.08);
  bodyGroup.add(cabin);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(w * 0.76, 0.06, l * 0.36), trimMat);
  roof.position.set(0, 0.34 + bodyH + cabinH * 0.92, 0.08);
  bodyGroup.add(roof);

  const hlGeo = new THREE.BoxGeometry(0.46, 0.11, 0.08);
  const hlL = new THREE.Mesh(hlGeo, headlightMat);
  hlL.position.set(-w * 0.34, 0.62, -halfL);
  const hlR = new THREE.Mesh(hlGeo, headlightMat);
  hlR.position.set(w * 0.34, 0.62, -halfL);
  bodyGroup.add(hlL, hlR);

  const hlSpriteMat = new THREE.SpriteMaterial({
    map: glowTexWarm,
    color: 0xe2f5ff,
    transparent: true,
    opacity: 0.62,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const hlSpriteL = new THREE.Sprite(hlSpriteMat);
  hlSpriteL.position.set(-w * 0.34, 0.62, -halfL - 0.10);
  hlSpriteL.scale.set(0.58, 0.32, 1);
  const hlSpriteR = new THREE.Sprite(hlSpriteMat);
  hlSpriteR.position.set(w * 0.34, 0.62, -halfL - 0.10);
  hlSpriteR.scale.set(0.58, 0.32, 1);
  bodyGroup.add(hlSpriteL, hlSpriteR);

  const beamMat = new THREE.MeshBasicMaterial({
    map: getDualHeadlightBeamTexture(),
    color: 0xd4f1ff,
    transparent: true,
    opacity: 0.32,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const beamGeo = new THREE.PlaneGeometry(5.6, 28);
  beamGeo.translate(0, 14, 0);
  const headlightBeam = new THREE.Mesh(beamGeo, beamMat);
  headlightBeam.rotation.x = -Math.PI / 2;
  headlightBeam.position.set(0, 0.032, -(halfL + 0.08));
  root.add(headlightBeam);

  let headlightSpot;
  if (PERF.useHeadlightSpotLight) {
    headlightSpot = new THREE.SpotLight(0xe4f5ff, 60, 76, Math.PI * 0.16, 0.52, 1.3);
    headlightSpot.position.set(0, 0.68, -(halfL + 0.24));
    headlightSpot.target.position.set(0, 0.0, -34);
    root.add(headlightSpot, headlightSpot.target);
  } else {
    headlightSpot = { intensity: 0, distance: 0, angle: 0, penumbra: 0, color: new THREE.Color(0xe4f5ff) };
  }

  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(w * 0.86, 0.08, 0.07), tailLightMat);
  tailBar.position.set(0, 0.72, halfL);
  const brakeGeo = new THREE.BoxGeometry(0.46, 0.12, 0.08);
  const brakeL = new THREE.Mesh(brakeGeo, brakeLightMat);
  brakeL.position.set(-w * 0.32, 0.72, halfL + 0.01);
  const brakeR = new THREE.Mesh(brakeGeo, brakeLightMat);
  brakeR.position.set(w * 0.32, 0.72, halfL + 0.01);
  bodyGroup.add(tailBar, brakeL, brakeR);

  attachCarLicensePlates(bodyGroup, {
    rear: { pos: [0, 0.50, halfL + 0.005], size: [0.30, 0.164], tiltX: 0 },
    front: { pos: [0, 0.46, -halfL - 0.005], size: [0.28, 0.153], tiltX: 0 },
  }, { castShadow: false, receiveShadow: true });

  const tailGlowMat = new THREE.SpriteMaterial({
    map: glowTexRed,
    color: 0xff1832,
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const tailSpriteL = new THREE.Sprite(tailGlowMat);
  tailSpriteL.position.set(-w * 0.32, 0.72, halfL + 0.08);
  tailSpriteL.scale.set(0.84, 0.42, 1);
  const tailSpriteR = new THREE.Sprite(tailGlowMat);
  tailSpriteR.position.set(w * 0.32, 0.72, halfL + 0.08);
  tailSpriteR.scale.set(0.84, 0.42, 1);
  bodyGroup.add(tailSpriteL, tailSpriteR);

  const rearGroundMat = new THREE.MeshBasicMaterial({
    map: glowTexRed,
    color: 0xff1630,
    transparent: true,
    opacity: 0.15,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const rearGroundGlow = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 3.1), rearGroundMat);
  rearGroundGlow.rotation.x = -Math.PI / 2;
  rearGroundGlow.position.set(0, 0.028, halfL + 1.0);
  root.add(rearGroundGlow);

  const flameMat = new THREE.MeshBasicMaterial({
    color: 0xff7b24,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const flameGeo = new THREE.ConeGeometry(0.10, 0.62, 8);
  flameGeo.rotateX(Math.PI / 2);
  const flameL = new THREE.Mesh(flameGeo, flameMat);
  flameL.position.set(-0.48, 0.28, halfL + 0.34);
  flameL.visible = false;
  const flameR = new THREE.Mesh(flameGeo, flameMat);
  flameR.position.set(0.48, 0.28, halfL + 0.34);
  flameR.visible = false;
  bodyGroup.add(flameL, flameR);

  const wheelTireGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.28, 14);
  wheelTireGeo.rotateZ(Math.PI / 2);
  const wheelRimGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.295, 10);
  wheelRimGeo.rotateZ(Math.PI / 2);

  const wx = w * 0.47;
  const wz = halfL * 0.62;
  const wheelPositions = [
    { x: -wx, y: 0.35, z: -wz, front: true },
    { x: wx, y: 0.35, z: -wz, front: true },
    { x: -wx, y: 0.35, z: wz, front: false },
    { x: wx, y: 0.35, z: wz, front: false },
  ];
  const steerPivots = [];
  const spinMeshes = [];
  for (let i = 0; i < wheelPositions.length; i++) {
    const wp = wheelPositions[i];
    const pivot = new THREE.Group();
    pivot.position.set(wp.x, wp.y, wp.z);
    const spinGroup = new THREE.Group();
    spinGroup.add(new THREE.Mesh(wheelTireGeo, tireMat), new THREE.Mesh(wheelRimGeo, rimMat));
    pivot.add(spinGroup);
    root.add(pivot);
    spinMeshes.push(spinGroup);
    if (wp.front) steerPivots.push(pivot);
  }

  return {
    root,
    bodyGroup,
    steerPivots,
    spinMeshes,
    steeringWheelSpin: null,
    driverEye: spec.driverEye || [-0.36, 1.04, 0.08],
    glassMats: [glassMat],
    dims: new THREE.Vector3(w, h, l),
    brakeLightMat,
    tailGlowMat,
    tailSpriteL,
    tailSpriteR,
    rearGroundMat,
    headlightSpot,
    headlightBeam,
    beamMat,
    hlSpriteL,
    hlSpriteR,
    hlSpriteMat,
    headlightMat,
    flameL,
    flameR,
  };
}

const CinematicFinishShader = {
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uSharpen: { value: 0.28 },
    uContrast: { value: 1.07 },
    uSaturation: { value: 1.09 },
    uVignette: { value: 0.24 },
    uSpeedFactor: { value: 0.0 },
    uShadowTint: { value: new THREE.Vector3(0.94, 0.98, 1.06) },
    uHighlightTint: { value: new THREE.Vector3(1.03, 1.01, 0.96) },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uSharpen;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uVignette;
    uniform float uSpeedFactor;
    uniform vec3 uShadowTint;
    uniform vec3 uHighlightTint;
    varying vec2 vUv;

    void main() {
      vec2 texel = 1.0 / max(uResolution, vec2(1.0));
      vec2 centered = vUv - 0.5;
      float dist2 = dot(centered, centered);

      // Subtle high-speed peripheral lens dispersion (keeps road center 100% tack-sharp!)
      float ca = uSpeedFactor * dist2 * 0.0065;
      vec2 caOffset = centered * ca;

      vec3 cCenter = vec3(
        texture2D(tDiffuse, vUv + caOffset).r,
        texture2D(tDiffuse, vUv).g,
        texture2D(tDiffuse, vUv - caOffset).b
      );

      // Anti-halo Contrast-Adaptive Micro-Sharpen (4-neighbor CAS)
      vec3 cN = texture2D(tDiffuse, vUv + vec2(0.0, texel.y)).rgb;
      vec3 cS = texture2D(tDiffuse, vUv - vec2(0.0, texel.y)).rgb;
      vec3 cE = texture2D(tDiffuse, vUv + vec2(texel.x, 0.0)).rgb;
      vec3 cW = texture2D(tDiffuse, vUv - vec2(texel.x, 0.0)).rgb;
      vec3 blur = (cN + cS + cE + cW) * 0.25;
      vec3 sharpened = cCenter + (cCenter - blur) * uSharpen;
      vec3 minC = min(cCenter, min(min(cN, cS), min(cE, cW)));
      vec3 maxC = max(cCenter, max(max(cN, cS), max(cE, cW)));
      vec3 col = mix(cCenter, clamp(sharpened, minC, maxC), 0.88);

      // Filmic micro-contrast, saturation & environment split-tone color grade
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, uSaturation);
      col = (col - 0.5) * uContrast + 0.5;
      col = clamp(col, 0.0, 1.0);
      vec3 grade = mix(uShadowTint, uHighlightTint, smoothstep(0.15, 0.85, luma));
      col *= grade;

      // Subtle cinematic vignette that gently tightens above 180 km/h
      float vigStrength = uVignette + uSpeedFactor * 0.14;
      float vig = 1.0 - smoothstep(0.18, 0.78, dist2) * vigStrength;
      col *= vig;

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

export function createScene(canvas, options = {}) {
  const { onModelLoadState = null } = options;

  // Disable redundant default canvas MSAA when EffectComposer owns hardware WebGL2 MSAA on its renderTarget!
  // Eliminates an entire wasted full-screen 4x MSAA backbuffer & compositor resolve on mobile GPUs with 0% visual loss!
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !PERF.usePostProcessing,
    powerPreference: 'high-performance',
    alpha: false,
  });
  // Crisp high-DPI rendering: up to 2.0x on PC, sharp 1.50x..1.65x auto-scaling (min 1.25x) on Mobile GPUs
  const maxDpr = PERF.maxDpr;
  let activeDpr = Math.min(window.devicePixelRatio || 1, PERF.startDpr || maxDpr);
  renderer.setPixelRatio(activeDpr);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.24;
  renderer.shadowMap.enabled = PERF.useShadows;
  renderer.shadowMap.type = PERF.isMobile ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050814);
  scene.fog = new THREE.FogExp2(0x060a19, 0.0044);

  // Cached PMREM EnvMaps per environment mode (night built immediately; day & rain lazy-built on first use)
  const nightEnvMap = createNightHighwayEnvMap(renderer);
  const envMapCache = {
    night: nightEnvMap,
    day: null,
    rain: null,
  };
  if (nightEnvMap) {
    scene.environment = nightEnvMap;
    scene.environmentIntensity = 1.38;
  }

  const camera = new THREE.PerspectiveCamera(
    64,
    window.innerWidth / Math.max(1, window.innerHeight),
    0.15,
    PERF.cameraFar
  );

  // Selective HDR Bloom + Hardware MSAA (2x Mobile / 4x Desktop) + Cinematic CAS on Desktop
  let composer = null;
  let bloomPass = null;
  let cinematicPass = null;
  if (PERF.usePostProcessing) {
    try {
      const dpr = renderer.getPixelRatio();
      const rtW = Math.max(2, Math.floor(window.innerWidth * dpr));
      const rtH = Math.max(2, Math.floor(window.innerHeight * dpr));
      const renderTarget = new THREE.WebGLRenderTarget(rtW, rtH, {
        type: THREE.HalfFloatType,
        samples: renderer.capabilities.isWebGL2 ? PERF.msaaSamples : 0,
      });
      composer = new EffectComposer(renderer, renderTarget);
      composer.setPixelRatio(dpr);
      composer.setSize(window.innerWidth, window.innerHeight);
      composer.addPass(new RenderPass(scene, camera));
      bloomPass = new UnrealBloomPass(
        new THREE.Vector2(
          Math.max(2, Math.floor(window.innerWidth * PERF.bloomScale)),
          Math.max(2, Math.floor(window.innerHeight * PERF.bloomScale))
        ),
        0.36, // lush optical light glow without blowing out glossy paint/chrome
        0.42, // refined realistic optical halation radius
        1.04  // strict HDR threshold: only true emissive lights, flames & streetlamps bloom!
      );
      // Sanitize the bloom input: a single NaN/Inf HDR pixel (e.g. extreme specular on a glossy car up close)
      // would otherwise get blurred across the whole half-float bloom chain and flash the screen black!
      const highPassMat = bloomPass.materialHighPassFilter;
      if (highPassMat && typeof highPassMat.fragmentShader === 'string') {
        highPassMat.fragmentShader = highPassMat.fragmentShader.replace(
          'vec4 texel = texture2D( tDiffuse, vUv );',
          'vec4 texel = texture2D( tDiffuse, vUv );\n' +
            '\t\t\tif ( any( isnan( texel ) ) || any( isinf( texel ) ) ) texel = vec4( 0.0 );\n' +
            '\t\t\ttexel.rgb = clamp( texel.rgb, vec3( 0.0 ), vec3( 32.0 ) );'
        );
        highPassMat.needsUpdate = true;
      }
      composer.addPass(bloomPass);
      composer.addPass(new OutputPass());
      if (PERF.useCinematicPass) {
        cinematicPass = new ShaderPass(CinematicFinishShader);
        cinematicPass.uniforms.uResolution.value.set(rtW, rtH);
        composer.addPass(cinematicPass);
      }
    } catch {
      composer = null;
      bloomPass = null;
      cinematicPass = null;
    }
  }

  // Ambient & Sky/Moon/Sun hemisphere light
  const hemiLight = new THREE.HemisphereLight(0x6c90d8, 0x101628, 1.08);
  scene.add(hemiLight);

  // Key directional sun / moonlight casting crisp tight car shadow (512px Mobile / 2048px Desktop!)
  const moonDir = new THREE.DirectionalLight(0xaac8ff, 1.45);
  moonDir.position.set(-10, 22, 12);
  moonDir.castShadow = PERF.useShadows;
  if (PERF.useShadows) {
    moonDir.shadow.mapSize.set(PERF.shadowMapSize, PERF.shadowMapSize);
    moonDir.shadow.bias = -0.0004;
    moonDir.shadow.normalBias = 0.02;
    moonDir.shadow.camera.left = -5.5;
    moonDir.shadow.camera.right = 5.5;
    moonDir.shadow.camera.top = 6.2;
    moonDir.shadow.camera.bottom = -6.2;
    moonDir.shadow.camera.near = 4;
    moonDir.shadow.camera.far = 48;
  }
  scene.add(moonDir);
  scene.add(moonDir.target);

  // Subtle rear-quarter rim fill so Chase-cam rear curves, carbon diffusers & badges gleam crisply
  const chaseRimDir = new THREE.DirectionalLight(0x88b8ff, 0.92);
  chaseRimDir.position.set(8, 7, 16);
  if (PERF.useRimDirLight) {
    scene.add(chaseRimDir);
  }

  // Soft cockpit interior fill light (enabled on mobile & desktop, intensity = 0 outside Driver POV!)
  const cockpitLight = new THREE.PointLight(0xcfe0ff, 0, 2.5, 2);
  cockpitLight.position.set(0, 1.18, -0.14);
  scene.add(cockpitLight);

  // Pooled overhead moving streetlights (warm amber + cool cyan reflections on mobile & desktop!)
  const dynamicLightA = new THREE.PointLight(0xffb45c, 46, 56, 1.4);
  dynamicLightA.position.set(0, 8.6, -12);
  scene.add(dynamicLightA);

  const dynamicLightB = new THREE.PointLight(0x7ed6ff, 40, 56, 1.4);
  dynamicLightB.position.set(0, 8.6, -44);
  scene.add(dynamicLightB);

  const dynamicLightC = new THREE.PointLight(0xffbc68, 36, 48, 1.4);
  dynamicLightC.position.set(0, 8.6, 16);
  if (PERF.useExtraPointLights) {
    scene.add(dynamicLightC);
  }

  // Shared procedural textures (anisotropy capped on mobile for fast sampling)
  const maxAniso = Math.min(renderer.capabilities.getMaxAnisotropy(), PERF.maxAnisotropy);
  const asphaltBundle = createAsphaltTexture(maxAniso);
  const asphaltTex = asphaltBundle.map;
  const asphaltRoughTex = asphaltBundle.roughnessMap;
  const asphaltNormalTex = asphaltBundle.normalMap;
  const barrierTex = createBarrierTexture(maxAniso);
  const coneTex = createVolumetricConeTexture();
  const glowTexWarm = createGlowTexture(
    'rgba(255, 245, 225, 1)',
    'rgba(255, 190, 110, 0.42)',
    'rgba(255, 140, 60, 0)'
  );
  const glowTexRed = createGlowTexture(
    'rgba(255, 110, 130, 1)',
    'rgba(255, 24, 58, 0.5)',
    'rgba(255, 10, 40, 0)'
  );
  const glassMidTex = createArchitecturalFacadeTextures('glass', maxAniso, 1.15);
  const glassTallTex = createArchitecturalFacadeTextures('glass', maxAniso, 2.25);
  const concreteFacadeTex = createArchitecturalFacadeTextures('concrete', maxAniso, 1.6);
  const signTex = createHighwaySignTexture();
  const stagingPadTex = createStagingPadTexture(maxAniso);
  const stagingSignTex = createStagingSignTexture();
  const skyTextures = {
    night: createSkyBackdropTexture('night'),
    day: createSkyBackdropTexture('day'),
    rain: createSkyBackdropTexture('rain'),
  };

  // Rich 1024x512 panoramic sky dome with stars, moon/sun halo, layered clouds & city glow!
  const skyDomeMat = new THREE.MeshBasicMaterial({
    map: skyTextures.night,
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
  });
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(490, 36, 20), skyDomeMat);
  skyDome.position.set(0, 12, -40);
  scene.add(skyDome);

  // ---- Curved 5-Zone Egyptian Expressway: Dynamic Road, Barriers, Nile Bridge, Al-Azhar Tunnel, Giza & Corniche ----
  asphaltTex.repeat.set(1, 1);
  asphaltRoughTex.repeat.set(1, 1);
  if (asphaltNormalTex) asphaltNormalTex.repeat.set(1, 1);
  barrierTex.repeat.set(1, 1);

  const roadMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: asphaltTex,
    roughnessMap: asphaltRoughTex,
    normalMap: asphaltNormalTex,
    normalScale: new THREE.Vector2(0.50, 0.50),
    roughness: 0.58,
    metalness: 0.22,
    envMapIntensity: 1.60,
  });

  // ---- Concrete Guardrail & Brushed Steel Rail Materials ----
  const barrierTexRight = barrierTex.clone();
  barrierTexRight.repeat.set(1, 1);
  barrierTexRight.needsUpdate = true;
  const barrierMat = new THREE.MeshStandardMaterial({
    color: 0x6f7b92,
    map: barrierTex,
    roughness: 0.76,
    metalness: 0.14,
    envMapIntensity: 0.75,
  });
  const barrierMatRight = new THREE.MeshStandardMaterial({
    color: 0x6f7b92,
    map: barrierTexRight,
    roughness: 0.76,
    metalness: 0.14,
    envMapIntensity: 0.75,
  });
  const stagingBarrierTex = barrierTex.clone();
  stagingBarrierTex.repeat.set(8, 1);
  stagingBarrierTex.needsUpdate = true;
  const stagingBarrierMat = new THREE.MeshStandardMaterial({
    color: 0x6f7b92,
    map: stagingBarrierTex,
    roughness: 0.76,
    metalness: 0.14,
    envMapIntensity: 0.75,
  });
  const railMetalMat = new THREE.MeshStandardMaterial({
    color: 0x8fa0bf,
    roughness: 0.28,
    metalness: 0.84,
    envMapIntensity: 1.35,
  });

  // ---- GPU-Instanced Guardrail Reflector Posts (3 draw calls total instead of 104!) ----
  const POST_COUNT = 26;
  const POST_SPACING = 13.5;
  const POST_LOOP = POST_COUNT * POST_SPACING;

  const postGeo = new THREE.BoxGeometry(0.12, 0.92, 0.14);
  const refGeo = new THREE.BoxGeometry(0.05, 0.16, 0.16);
  const refRedMat = new THREE.MeshBasicMaterial({ color: 0xff264a, toneMapped: false });
  const refAmberMat = new THREE.MeshBasicMaterial({ color: 0xffc038, toneMapped: false });

  const postInst = new THREE.InstancedMesh(postGeo, railMetalMat, POST_COUNT * 2);
  const refLeftInst = new THREE.InstancedMesh(refGeo, refRedMat, POST_COUNT);
  const refRightInst = new THREE.InstancedMesh(refGeo, refAmberMat, POST_COUNT);
  postInst.frustumCulled = false;
  refLeftInst.frustumCulled = false;
  refRightInst.frustumCulled = false;
  scene.add(postInst, refLeftInst, refRightInst);

  // ---- GPU-Instanced 3D Reflective Cat's-Eye Road Studs along all 4 lane dividers (2 draw calls!) ----
  const STUD_COUNT = 22;
  const STUD_SPACING = 15.0;
  const STUD_LOOP = STUD_COUNT * STUD_SPACING;
  const studGeo = new THREE.BoxGeometry(0.16, 0.032, 0.18);
  const studWhiteMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.45, 1.55, 1.75), toneMapped: false });
  const studAmberMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.75, 1.18, 0.42), toneMapped: false });
  const studWhiteInst = new THREE.InstancedMesh(studGeo, studWhiteMat, STUD_COUNT * 2); // outer dividers x = ±5.55
  const studAmberInst = new THREE.InstancedMesh(studGeo, studAmberMat, STUD_COUNT * 2); // inner dividers x = ±1.85
  studWhiteInst.frustumCulled = false;
  studAmberInst.frustumCulled = false;
  scene.add(studWhiteInst, studAmberInst);

  // ---- GPU-Instanced Streetlights + Volumetric Atmospheric Haze Cones (6 draw calls total!) ----
  const LIGHT_COUNT = 11;
  const LIGHT_SPACING = 32;
  const LIGHT_LOOP = LIGHT_COUNT * LIGHT_SPACING;
  const poleMat = new THREE.MeshStandardMaterial({
    color: 0x202736,
    roughness: 0.42,
    metalness: 0.78,
  });
  const highwayScenery = createHighwayScenery(scene, maxAniso, {
    roadMat,
    barrierMat,
    barrierMatRight,
    railMetalMat,
    poleMat,
  });
  const lampHeadMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.1, 1.65, 1.18), toneMapped: false });
  const poolMat = new THREE.MeshBasicMaterial({
    map: glowTexWarm,
    color: 0xffbd75,
    transparent: true,
    opacity: 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const coneMat = new THREE.MeshBasicMaterial({
    map: coneTex,
    color: 0xffca88,
    transparent: true,
    opacity: 0.09,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const poleGeo = new THREE.CylinderGeometry(0.11, 0.15, 9.2, 6);
  const armGeo = new THREE.BoxGeometry(3.2, 0.14, 0.16);
  const headGeo = new THREE.BoxGeometry(0.92, 0.12, 0.36);
  const lightPoolGeo = new THREE.PlaneGeometry(7.6, 22.0);
  lightPoolGeo.rotateX(-Math.PI / 2);
  const coneGeo = new THREE.CylinderGeometry(0.42, 3.8, 8.8, 10, 1, true);

  const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, LIGHT_COUNT * 2);
  const armInst = new THREE.InstancedMesh(armGeo, poleMat, LIGHT_COUNT * 2);
  const headInst = new THREE.InstancedMesh(headGeo, lampHeadMat, LIGHT_COUNT * 2);
  const poolInst = new THREE.InstancedMesh(lightPoolGeo, poolMat, LIGHT_COUNT * 2);
  const coneInst = new THREE.InstancedMesh(coneGeo, coneMat, LIGHT_COUNT * 2);
  poleInst.frustumCulled = false;
  armInst.frustumCulled = false;
  headInst.frustumCulled = false;
  poolInst.frustumCulled = false;
  coneInst.frustumCulled = false;
  scene.add(poleInst, armInst, headInst, poolInst, coneInst);

  // Single Points draw call for all 22 overhead streetlamp optical glow halos
  const lampHaloPositions = new Float32Array(LIGHT_COUNT * 2 * 3);
  const lampHaloGeo = new THREE.BufferGeometry();
  lampHaloGeo.setAttribute('position', new THREE.BufferAttribute(lampHaloPositions, 3));
  const lampHaloMat = new THREE.PointsMaterial({
    map: glowTexWarm,
    color: 0xffcc88,
    size: PERF.usePostProcessing ? 4.2 : 5.2,
    sizeAttenuation: true,
    transparent: true,
    opacity: PERF.usePostProcessing ? 0.62 : 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const lampHaloPoints = new THREE.Points(lampHaloGeo, lampHaloMat);
  lampHaloPoints.frustumCulled = false;
  scene.add(lampHaloPoints);

  // ---- Pooled Overhead Highway Gantries ----
  const GANTRY_COUNT = 2;
  const GANTRY_SPACING = 175;
  const GANTRY_LOOP = GANTRY_COUNT * GANTRY_SPACING;
  const gantries = [];
  const gantryPillarGeo = new THREE.BoxGeometry(0.5, 9.4, 0.5);
  const gantryCrossGeo = new THREE.BoxGeometry(ROAD_HALF_WIDTH * 2 + 2.8, 0.55, 0.45);
  const signGeo = new THREE.PlaneGeometry(11.6, 2.7);
  const signMat = new THREE.MeshBasicMaterial({ map: signTex });

  for (let i = 0; i < GANTRY_COUNT; i++) {
    const g = new THREE.Group();
    const pL = new THREE.Mesh(gantryPillarGeo, poleMat);
    pL.position.set(-(GUARDRAIL_X + 1.3), 4.7, 0);
    const pR = new THREE.Mesh(gantryPillarGeo, poleMat);
    pR.position.set(GUARDRAIL_X + 1.3, 4.7, 0);
    const cross = new THREE.Mesh(gantryCrossGeo, poleMat);
    cross.position.set(0, 8.9, 0);
    const sign = new THREE.Mesh(signGeo, signMat);
    sign.position.set(0, 8.4, 0.28);
    g.add(pL, pR, cross, sign);
    g.userData.signMesh = sign;
    scene.add(g);
    gantries.push(g);
  }

  // ---- Physical Shared Staging Area / Highway On-Ramp Rest Stop (PA-01, worldDist = -12..165m) ----
  const stagingGroup = new THREE.Group();
  scene.add(stagingGroup);

  const stagingPadMat = new THREE.MeshStandardMaterial({
    map: stagingPadTex,
    roughness: 0.78,
    metalness: 0.14,
    envMapIntensity: 0.9,
  });
  const stagingPadW = STAGING_OUTER_X - ROAD_HALF_WIDTH; // 15.3m
  const stagingPadLen = STAGING_OPEN_W - STAGING_BACK_W; // 60m
  const stagingPad = new THREE.Mesh(new THREE.PlaneGeometry(stagingPadW, stagingPadLen), stagingPadMat);
  stagingPad.rotation.x = -Math.PI / 2;
  // Center worldDist = (-12 + 48)/2 = +18 -> local z = -18
  stagingPad.position.set(ROAD_HALF_WIDTH + stagingPadW * 0.5, 0.012, -(STAGING_BACK_W + stagingPadLen * 0.5));
  stagingPad.receiveShadow = true;
  stagingGroup.add(stagingPad);

  // Trapezoidal paved merge ramp from W=48 (width 15.3m) tapering smoothly to W=165 (width 0m)
  const rampLen = STAGING_MERGE_END_W - STAGING_OPEN_W; // 117m
  const rampVerts = new Float32Array([
    ROAD_HALF_WIDTH, 0.01, -STAGING_OPEN_W,
    STAGING_OUTER_X, 0.01, -STAGING_OPEN_W,
    ROAD_HALF_WIDTH, 0.01, -STAGING_MERGE_END_W,
  ]);
  const rampNormals = new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]);
  const rampGeo = new THREE.BufferGeometry();
  rampGeo.setAttribute('position', new THREE.BufferAttribute(rampVerts, 3));
  rampGeo.setAttribute('normal', new THREE.BufferAttribute(rampNormals, 3));
  const rampMat = new THREE.MeshStandardMaterial({
    color: 0x171c26,
    roughness: 0.72,
    metalness: 0.16,
    envMapIntensity: 1.0,
  });
  const mergeRampMesh = new THREE.Mesh(rampGeo, rampMat);
  mergeRampMesh.receiveShadow = true;
  stagingGroup.add(mergeRampMesh);

  // Dashed cyan/white merge guide strips painted along the merge opening
  const mergeDashMat = new THREE.MeshBasicMaterial({ color: 0x8beeff, toneMapped: false });
  const mergeDashGeo = new THREE.PlaneGeometry(0.24, 4.5);
  mergeDashGeo.rotateX(-Math.PI / 2);
  for (let wPos = STAGING_OPEN_W + 6; wPos < STAGING_MERGE_END_W - 8; wPos += 11) {
    const dash = new THREE.Mesh(mergeDashGeo, mergeDashMat);
    dash.position.set(ROAD_HALF_WIDTH - 0.1, 0.026, -wPos);
    stagingGroup.add(dash);
  }

  // Staging area outer concrete walls: rear wall (W=-12), outer right wall (W=-12..48), tapered merge guardrail (W=48..165)
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(stagingPadW + 0.6, 0.9, 0.55), stagingBarrierMat);
  backWall.position.set(ROAD_HALF_WIDTH + stagingPadW * 0.5, 0.45, -STAGING_BACK_W);
  stagingGroup.add(backWall);

  const outerPadWall = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.9, stagingPadLen), stagingBarrierMat);
  outerPadWall.position.set(STAGING_OUTER_X + 0.22, 0.45, -(STAGING_BACK_W + stagingPadLen * 0.5));
  stagingGroup.add(outerPadWall);

  const taperDx = GUARDRAIL_X - STAGING_OUTER_X; // -15.55m
  const taperDz = -rampLen; // -117m
  const taperLen = Math.hypot(taperDx, taperDz);
  const taperYaw = Math.atan2(-taperDx, -taperDz);
  const taperWall = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.76, taperLen), stagingBarrierMat);
  taperWall.position.set(
    (STAGING_OUTER_X + GUARDRAIL_X) * 0.5 + 0.2,
    0.38,
    -(STAGING_OPEN_W + rampLen * 0.5)
  );
  taperWall.rotation.y = taperYaw;
  stagingGroup.add(taperWall);

  const taperRail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, taperLen), railMetalMat);
  taperRail.position.set(
    (STAGING_OUTER_X + GUARDRAIL_X) * 0.5 - 0.02,
    0.78,
    -(STAGING_OPEN_W + rampLen * 0.5)
  );
  taperRail.rotation.y = taperYaw;
  stagingGroup.add(taperRail);

  // Overhead Staging Area exit gantry & illuminated sign at W=46m
  const stGantryX = ROAD_HALF_WIDTH + stagingPadW * 0.5;
  const stPillarGeo = new THREE.BoxGeometry(0.45, 7.6, 0.45);
  const stPillarL = new THREE.Mesh(stPillarGeo, poleMat);
  stPillarL.position.set(ROAD_HALF_WIDTH + 0.35, 3.8, -46);
  const stPillarR = new THREE.Mesh(stPillarGeo, poleMat);
  stPillarR.position.set(STAGING_OUTER_X - 0.25, 3.8, -46);
  const stCross = new THREE.Mesh(new THREE.BoxGeometry(stagingPadW, 0.45, 0.42), poleMat);
  stCross.position.set(stGantryX, 7.3, -46);
  const stSign = new THREE.Mesh(new THREE.PlaneGeometry(11.4, 2.6), new THREE.MeshBasicMaterial({ map: stagingSignTex }));
  stSign.position.set(stGantryX, 6.9, -45.72);
  stagingGroup.add(stPillarL, stPillarR, stCross, stSign);

  // Warm overhead Staging Area floodlight pools on the parking apron (toggled off in Day mode)
  const stagingLightPools = new THREE.Group();
  const stPoolGeo = new THREE.PlaneGeometry(12, 16);
  stPoolGeo.rotateX(-Math.PI / 2);
  for (const wPool of [8, 24, 40]) {
    const p = new THREE.Mesh(stPoolGeo, poolMat);
    p.position.set(stGantryX, 0.024, -wPool);
    stagingLightPools.add(p);
  }
  stagingGroup.add(stagingLightPools);

  // ---- Realistic Scrolling Multi-Tier Metropolitan City Skyline (Proper Tall/Mid UV Tiling + Roughness!) ----
  const CITY_LOOP = 480;
  const FLANK_COUNT = PERF.flankTowerCount;
  const HORIZON_COUNT = PERF.horizonTowerCount;
  const TOTAL_TOWERS = FLANK_COUNT + HORIZON_COUNT;

  const glassMidTowerMat = new THREE.MeshStandardMaterial({
    color: 0xb8cde4,
    map: glassMidTex.map,
    roughnessMap: glassMidTex.roughnessMap,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: glassMidTex.emissiveMap,
    emissiveIntensity: 1.2,
    roughness: 0.68,
    metalness: 0.65,
    envMapIntensity: 1.4,
    fog: true,
  });
  const glassTallTowerMat = new THREE.MeshStandardMaterial({
    color: 0xb4cbe6,
    map: glassTallTex.map,
    roughnessMap: glassTallTex.roughnessMap,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: glassTallTex.emissiveMap,
    emissiveIntensity: 1.22,
    roughness: 0.68,
    metalness: 0.68,
    envMapIntensity: 1.45,
    fog: true,
  });
  const concreteTowerMat = new THREE.MeshStandardMaterial({
    color: 0xb6beca,
    map: concreteFacadeTex.map,
    roughnessMap: concreteFacadeTex.roughnessMap,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: concreteFacadeTex.emissiveMap,
    emissiveIntensity: 1.15,
    roughness: 0.85,
    metalness: 0.24,
    envMapIntensity: 0.85,
    fog: true,
  });
  const crownAccentMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    toneMapped: false,
    fog: true,
  });
  const spireMat = new THREE.MeshStandardMaterial({
    color: 0x8a95a8,
    roughness: 0.36,
    metalness: 0.84,
    fog: true,
  });

  // Deterministic architectural specs for scrolling flank towers & fixed horizon mega-towers
  const glassMidTowers = [];
  const glassTallTowers = [];
  const concreteTowers = [];
  const spireSpecs = [];
  const crownAccentSpecs = [];

  for (let i = 0; i < TOTAL_TOWERS; i++) {
    const isHorizon = i >= FLANK_COUNT;
    const hHash = ((i * 2654435761) >>> 0);
    const isGlass = (hHash & 3) !== 0; // 75% modern glass skyscrapers, 25% concrete mid/high-rises
    const hasCrown = (hHash & 7) < 5;
    const hasSpire = (hHash & 15) < 5;

    let x, baseZ, w, d, h;
    if (isHorizon) {
      const hi = i - FLANK_COUNT;
      const hSide = hi % 2 === 0 ? -1 : 1;
      const hRank = Math.floor(hi / 2);
      x = hSide * (38 + hRank * 21 + (hHash % 11));
      baseZ = -335 - (hHash % 12);
      w = 14 + (hHash % 14);
      d = 14 + ((hHash >>> 4) % 12);
      h = 54 + ((hHash >>> 8) % 92);
    } else {
      const side = i % 2 === 0 ? -1 : 1;
      const rank = Math.floor(i / 2);
      const row = (hHash >>> 3) & 1; // front avenue row + deeper urban row
      const minX = side > 0 ? 35 : 27; // keep clear of wider 5-lane deck & Staging Area!
      x = side * (minX + row * 22 + ((hHash >>> 6) % 18));
      baseZ = -rank * (CITY_LOOP / (FLANK_COUNT * 0.5)) - ((hHash >>> 10) % 12);
      w = 11 + ((hHash >>> 4) % 14);
      d = 11 + ((hHash >>> 8) % 14);
      h = (row === 0 ? 28 : 48) + ((hHash >>> 12) % 58);
    }

    const spec = { isHorizon, x, baseZ, w, d, h, hasCrown, hasSpire, accentHex: (hHash & 1) ? 0x38e8ff : (hHash & 2 ? 0xff3b5c : 0xffbe4f) };
    if (isGlass) {
      if (h >= 62) glassTallTowers.push(spec);
      else glassMidTowers.push(spec);
    } else {
      concreteTowers.push(spec);
    }

    if (hasSpire) {
      spireSpecs.push(spec);
    }
    if (hasCrown && (hHash & 7) < 3) {
      crownAccentSpecs.push(spec);
    }
  }

  // Main tower shafts + stepped upper penthouse tiers share a unit BoxGeometry
  const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  const spireGeo = new THREE.CylinderGeometry(0.08, 0.28, 1, 5);

  const glassMidInst = new THREE.InstancedMesh(unitBoxGeo, glassMidTowerMat, Math.max(1, glassMidTowers.length * 2));
  const glassTallInst = new THREE.InstancedMesh(unitBoxGeo, glassTallTowerMat, Math.max(1, glassTallTowers.length * 2));
  const concreteInst = new THREE.InstancedMesh(unitBoxGeo, concreteTowerMat, Math.max(1, concreteTowers.length * 2));
  const spireInst = new THREE.InstancedMesh(spireGeo, spireMat, Math.max(1, spireSpecs.length));
  const crownAccentInst = new THREE.InstancedMesh(unitBoxGeo, crownAccentMat, Math.max(1, crownAccentSpecs.length));
  glassMidInst.frustumCulled = false;
  glassTallInst.frustumCulled = false;
  concreteInst.frustumCulled = false;
  spireInst.frustumCulled = false;
  crownAccentInst.frustumCulled = false;

  // Color-tint individual crown accent bands cleanly
  const _accentCol = new THREE.Color();
  for (let i = 0; i < crownAccentSpecs.length; i++) {
    _accentCol.setHex(crownAccentSpecs[i].accentHex);
    crownAccentInst.setColorAt(i, _accentCol);
  }
  if (crownAccentInst.instanceColor) crownAccentInst.instanceColor.needsUpdate = true;

  // Blinking red aviation warning beacons atop tall skyscraper spires (1 draw call!)
  const beaconPositions = new Float32Array(Math.max(1, spireSpecs.length) * 3);
  const beaconGeo = new THREE.BufferGeometry();
  beaconGeo.setAttribute('position', new THREE.BufferAttribute(beaconPositions, 3));
  const beaconMat = new THREE.PointsMaterial({
    map: glowTexRed,
    color: 0xff2238,
    size: 4.0,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const beaconPoints = new THREE.Points(beaconGeo, beaconMat);
  beaconPoints.frustumCulled = false;

  scene.add(glassMidInst, glassTallInst, concreteInst, spireInst, crownAccentInst, beaconPoints);

  // ---- 3D GPU Falling Rain Streaks (1 draw call, zero per-frame allocations!) ----
  const RAIN_COUNT = PERF.rainCount;
  const RAIN_SPAN_X = 54;
  const RAIN_SPAN_Y = 24;
  const RAIN_SPAN_Z = 88;
  const rainState = new Float32Array(RAIN_COUNT * 4); // x, y, z, fallSpeed
  const rainLinePos = new Float32Array(RAIN_COUNT * 6);
  for (let i = 0; i < RAIN_COUNT; i++) {
    rainState[i * 4] = (Math.random() - 0.5) * RAIN_SPAN_X;
    rainState[i * 4 + 1] = Math.random() * RAIN_SPAN_Y;
    rainState[i * 4 + 2] = -Math.random() * RAIN_SPAN_Z + 12;
    rainState[i * 4 + 3] = 28 + Math.random() * 14;
  }
  const rainGeo = new THREE.BufferGeometry();
  const rainPosAttr = new THREE.BufferAttribute(rainLinePos, 3);
  rainPosAttr.setUsage(THREE.DynamicDrawUsage);
  rainGeo.setAttribute('position', rainPosAttr);
  const rainMat = new THREE.LineBasicMaterial({
    color: 0xb8d8ff,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  const rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.frustumCulled = false;
  rainLines.visible = false;
  scene.add(rainLines);

  // ---- Day / Night / Rain Environment Controller ----
  let envMode = 'night';

  function getEnvMapForMode(mode) {
    if (mode === 'day') {
      if (!envMapCache.day) envMapCache.day = createDayHighwayEnvMap(renderer);
      return envMapCache.day || nightEnvMap;
    }
    if (mode === 'rain') {
      if (!envMapCache.rain) envMapCache.rain = createRainHighwayEnvMap(renderer);
      return envMapCache.rain || nightEnvMap;
    }
    return nightEnvMap;
  }

  function setEnvironment(mode) {
    const next = mode === 'day' || mode === 'rain' ? mode : 'night';
    envMode = next;
    const isDay = next === 'day';
    const isRain = next === 'rain';

    const targetEnv = getEnvMapForMode(next);
    if (targetEnv) {
      scene.environment = targetEnv;
    }
    skyDomeMat.map = skyTextures[next];
    skyDomeMat.needsUpdate = true;

    if (isDay) {
      scene.background.setHex(0x8ec1ea);
      scene.fog.color.setHex(0xb4d6f0);
      scene.fog.density = 0.0014;
      scene.environmentIntensity = 1.25;
      renderer.toneMappingExposure = 1.06;

      hemiLight.color.setHex(0x9ed4ff);
      hemiLight.groundColor.setHex(0x3a424d);
      hemiLight.intensity = 1.25;

      moonDir.color.setHex(0xfff3d8);
      moonDir.intensity = 3.15;
      chaseRimDir.color.setHex(0xc8e4ff);
      chaseRimDir.intensity = 0.62;

      dynamicLightA.intensity = 0;
      dynamicLightB.intensity = 0;
      dynamicLightC.intensity = 0;

      roadMat.color.setHex(0xebeff6);
      roadMat.roughness = 0.80;
      roadMat.metalness = 0.08;
      roadMat.envMapIntensity = 0.55;
      roadMat.normalScale.set(0.56, 0.56);
      barrierMat.color.setHex(0xc2cad6);
      barrierMatRight.color.setHex(0xc2cad6);
      stagingBarrierMat.color.setHex(0xc2cad6);
      railMetalMat.color.setHex(0xc4cedc);
      poleMat.color.setHex(0x646e7d);
      rampMat.color.setHex(0x4a525f);
      stagingPadMat.color.setHex(0xd8dfe8);

      glassMidTowerMat.color.setHex(0xa8cce8);
      glassMidTowerMat.emissiveIntensity = 0.0;
      glassTallTowerMat.color.setHex(0xa4c8e6);
      glassTallTowerMat.emissiveIntensity = 0.0;
      concreteTowerMat.color.setHex(0xd2d8e0);
      concreteTowerMat.emissiveIntensity = 0.0;

      lampHeadMat.color.setHex(0x9aa4b2);
      studWhiteMat.color.setHex(0xdce6f2);
      studAmberMat.color.setHex(0xe8a838);
      poolInst.visible = false;
      coneInst.visible = false;
      lampHaloPoints.visible = false;
      stagingLightPools.visible = false;
      beaconPoints.visible = false;
      crownAccentInst.visible = false;
      rainLines.visible = false;

      if (bloomPass) {
        bloomPass.strength = 0.12;
        bloomPass.radius = 0.34;
        bloomPass.threshold = 1.28;
      }
      if (cinematicPass) {
        cinematicPass.uniforms.uContrast.value = 1.06;
        cinematicPass.uniforms.uSaturation.value = 1.08;
        cinematicPass.uniforms.uVignette.value = 0.16;
        cinematicPass.uniforms.uShadowTint.value.set(0.97, 0.99, 1.03);
        cinematicPass.uniforms.uHighlightTint.value.set(1.03, 1.01, 0.96);
      }
    } else if (isRain) {
      scene.background.setHex(0x08101e);
      scene.fog.color.setHex(0x0b1526);
      scene.fog.density = 0.0044;
      scene.environmentIntensity = 1.55;
      renderer.toneMappingExposure = 1.22;

      hemiLight.color.setHex(0x628bc2);
      hemiLight.groundColor.setHex(0x131d30);
      hemiLight.intensity = 1.04;

      moonDir.color.setHex(0x90b8f0);
      moonDir.intensity = 1.22;
      chaseRimDir.color.setHex(0x7aa8e4);
      chaseRimDir.intensity = 0.82;

      dynamicLightA.intensity = 52;
      dynamicLightB.intensity = 46;
      dynamicLightC.intensity = 38;

      // Mirror-slick soaked rain-puddle asphalt reflections!
      roadMat.color.setHex(0xe4eefc);
      roadMat.roughness = 0.28;
      roadMat.metalness = 0.38;
      roadMat.envMapIntensity = 2.25;
      roadMat.normalScale.set(0.36, 0.36);
      barrierMat.color.setHex(0x526480);
      barrierMatRight.color.setHex(0x526480);
      stagingBarrierMat.color.setHex(0x526480);
      railMetalMat.color.setHex(0x9cb0d0);
      poleMat.color.setHex(0x243044);
      rampMat.color.setHex(0x162232);
      stagingPadMat.color.setHex(0xd6e2f2);

      glassMidTowerMat.color.setHex(0x98b6d8);
      glassMidTowerMat.emissiveIntensity = 1.42;
      glassTallTowerMat.color.setHex(0x94b2d8);
      glassTallTowerMat.emissiveIntensity = 1.45;
      concreteTowerMat.color.setHex(0x8a97ab);
      concreteTowerMat.emissiveIntensity = 1.32;

      lampHeadMat.color.setRGB(2.15, 1.7, 1.28);
      studWhiteMat.color.setRGB(1.6, 1.75, 2.0);
      studAmberMat.color.setRGB(1.9, 1.25, 0.45);
      poolInst.visible = true;
      poolMat.opacity = 0.30;
      coneInst.visible = true;
      coneMat.opacity = 0.15;
      lampHaloPoints.visible = true;
      stagingLightPools.visible = true;
      beaconPoints.visible = true;
      crownAccentInst.visible = true;
      rainLines.visible = true;

      if (bloomPass) {
        bloomPass.strength = 0.46;
        bloomPass.radius = 0.46;
        bloomPass.threshold = 0.98;
      }
      if (cinematicPass) {
        cinematicPass.uniforms.uContrast.value = 1.09;
        cinematicPass.uniforms.uSaturation.value = 1.06;
        cinematicPass.uniforms.uVignette.value = 0.28;
        cinematicPass.uniforms.uShadowTint.value.set(0.92, 0.98, 1.08);
        cinematicPass.uniforms.uHighlightTint.value.set(1.01, 1.02, 1.04);
      }
    } else {
      // Signature Wangan Midnight expressway (crisp, clear asphalt & distant landmarks!)
      scene.background.setHex(0x050814);
      scene.fog.color.setHex(0x060a19);
      scene.fog.density = 0.0034;
      scene.environmentIntensity = 1.42;
      renderer.toneMappingExposure = 1.26;

      hemiLight.color.setHex(0x769ae2);
      hemiLight.groundColor.setHex(0x161f36);
      hemiLight.intensity = 1.18;

      moonDir.color.setHex(0xb4d0ff);
      moonDir.intensity = 1.55;
      chaseRimDir.color.setHex(0x88b8ff);
      chaseRimDir.intensity = 0.92;

      dynamicLightA.intensity = 48;
      dynamicLightB.intensity = 42;
      dynamicLightC.intensity = 38;

      roadMat.color.setHex(0xffffff);
      roadMat.roughness = 0.58;
      roadMat.metalness = 0.22;
      roadMat.envMapIntensity = 1.60;
      roadMat.normalScale.set(0.50, 0.50);
      barrierMat.color.setHex(0x6f7b92);
      barrierMatRight.color.setHex(0x6f7b92);
      stagingBarrierMat.color.setHex(0x6f7b92);
      railMetalMat.color.setHex(0x8fa0bf);
      poleMat.color.setHex(0x202736);
      rampMat.color.setHex(0x171c26);
      stagingPadMat.color.setHex(0xffffff);

      glassMidTowerMat.color.setHex(0xb8cde4);
      glassMidTowerMat.emissiveIntensity = 1.2;
      glassTallTowerMat.color.setHex(0xb4cbe6);
      glassTallTowerMat.emissiveIntensity = 1.22;
      concreteTowerMat.color.setHex(0xb6beca);
      concreteTowerMat.emissiveIntensity = 1.15;

      lampHeadMat.color.setRGB(2.1, 1.65, 1.18);
      studWhiteMat.color.setRGB(1.45, 1.55, 1.75);
      studAmberMat.color.setRGB(1.75, 1.18, 0.42);
      poolInst.visible = true;
      poolMat.opacity = 0.22;
      coneInst.visible = true;
      coneMat.opacity = 0.09;
      lampHaloPoints.visible = true;
      stagingLightPools.visible = true;
      beaconPoints.visible = true;
      crownAccentInst.visible = true;
      rainLines.visible = false;

      if (bloomPass) {
        bloomPass.strength = 0.36;
        bloomPass.radius = 0.42;
        bloomPass.threshold = 1.04;
      }
      if (cinematicPass) {
        cinematicPass.uniforms.uContrast.value = 1.07;
        cinematicPass.uniforms.uSaturation.value = 1.09;
        cinematicPass.uniforms.uVignette.value = 0.24;
        cinematicPass.uniforms.uShadowTint.value.set(0.94, 0.98, 1.06);
        cinematicPass.uniforms.uHighlightTint.value.set(1.03, 1.01, 0.96);
      }
    }
    highwayScenery.setEnvironment(next);
    return envMode;
  }

  function getEnvironment() {
    return envMode;
  }

  // ---- Lightweight Placeholders + On-Demand High-Detail Interior .glb Hot-Swap (8 Cars) ----
  const CAR_PLACEHOLDER_SPECS = {
    ateca: { width: 1.94, height: 1.58, length: 4.19, paintHex: 0x3b6ea5, driverEye: [-0.376, 1.22, -0.07] },
    r34: { width: 1.94, height: 1.26, length: 4.49, paintHex: 0x1a52cc, driverEye: [0.368, 0.99, 0.04] },
    m8: { width: 2.08, height: 1.22, length: 4.80, paintHex: 0x2b323d, driverEye: [-0.38, 0.97, 0.22] },
    m4gt3: { width: 2.05, height: 1.35, length: 4.92, paintHex: 0xe8edf5, driverEye: [-0.304, 1.00, 0.22] },
    supra: { width: 1.91, height: 1.13, length: 4.52, paintHex: 0xee4c20, driverEye: [-0.36, 0.90, 0.22] },
    r8: { width: 2.04, height: 1.24, length: 4.41, paintHex: 0x004a99, driverEye: [-0.352, 0.946, 0.075] },
    amggt: { width: 2.06, height: 1.36, length: 4.58, paintHex: 0xe86a18, driverEye: [-0.36, 1.11, 0.42] },
    m4csl: { width: 2.07, height: 1.35, length: 4.80, paintHex: 0xb8101c, driverEye: [-0.366, 1.04, 0.14] },
  };
  const ALL_CAR_IDS = Object.keys(CAR_PLACEHOLDER_SPECS);
  const cars = {};
  const glbLoadState = {};
  for (let i = 0; i < ALL_CAR_IDS.length; i++) {
    const id = ALL_CAR_IDS[i];
    cars[id] = buildPlaceholderCar(CAR_PLACEHOLDER_SPECS[id], glowTexWarm, glowTexRed);
    cars[id].root.visible = id === 'ateca';
    scene.add(cars[id].root);
    glbLoadState[id] = 'idle';
  }

  let activeCarId = 'ateca';
  let playerCar = cars.ateca;
  let beamModeIdx = 0; // 0 = LOW, 1 = HIGH, 2 = STROBE
  let strobeClock = 0;
  let emergencyBrakeActive = false;
  let lastGlassDriverState = null;
  let lastGlassCarRef = null;

  function syncPlayerGlassForCamera(car, isDriver) {
    if (!car) return;
    if (lastGlassCarRef === car && lastGlassDriverState === isDriver) return;
    lastGlassCarRef = car;
    lastGlassDriverState = isDriver;
    if (car.glassMats && car.glassMats.length > 0) {
      for (let i = 0; i < car.glassMats.length; i++) {
        const m = car.glassMats[i];
        if (!m) continue;
        m.opacity = isDriver ? 0.07 : (m.userData?.chaseOpacity ?? 0.68);
      }
    }
    if (car.driverHands) {
      car.driverHands.setVisible(isDriver);
    }
  }

  function warmUpObject(obj) {
    if (!obj) return;
    try {
      if (typeof renderer.compileAsync === 'function') {
        renderer.compileAsync(obj, camera, scene).catch(() => {});
      } else {
        renderer.compile(obj, camera, scene);
      }
    } catch {
      // Non-fatal shader pre-warm fallback
    }
  }

  function ensurePlayerGLBLoaded(carId) {
    if (!cars[carId] || glbLoadState[carId] === 'loading' || glbLoadState[carId] === 'ready') {
      return;
    }
    glbLoadState[carId] = 'loading';
    if (onModelLoadState) onModelLoadState(carId, 'loading');

    loadPlayerCarGLB(carId, glowTexWarm, glowTexRed)
      .then((glbCar) => {
        if (!glbCar) {
          glbLoadState[carId] = 'fallback';
          if (onModelLoadState) onModelLoadState(carId, 'fallback');
          return;
        }
        const prevCar = cars[carId];
        glbCar.root.position.copy(prevCar.root.position);
        glbCar.root.rotation.copy(prevCar.root.rotation);
        glbCar.root.visible = activeCarId === carId;

        scene.remove(prevCar.root);
        scene.add(glbCar.root);
        cars[carId] = glbCar;
        if (activeCarId === carId) {
          playerCar = glbCar;
          exhaustFlashTimer = 0;
          lastGlassCarRef = null;
          syncPlayerGlassForCamera(playerCar, CAMERA_MODES[cameraModeIdx] === 'DRIVER');
        }
        warmUpObject(glbCar.root);
        glbLoadState[carId] = 'ready';
        if (onModelLoadState) onModelLoadState(carId, 'ready');
      })
      .catch(() => {
        glbLoadState[carId] = 'fallback';
        if (onModelLoadState) onModelLoadState(carId, 'fallback');
      });
  }

  function preloadAllPlayerCars(priorityId) {
    // Load active car immediately so startup stays instant & VRAM stays lean; other cars load on selection!
    ensurePlayerGLBLoaded(cars[priorityId] ? priorityId : 'ateca');
  }

  function setCar(carId) {
    const nextId = cars[carId] ? carId : 'ateca';
    activeCarId = nextId;
    for (let i = 0; i < ALL_CAR_IDS.length; i++) {
      const id = ALL_CAR_IDS[i];
      cars[id].root.visible = id === nextId;
      cars[id].flameL.visible = false;
      cars[id].flameR.visible = false;
    }
    playerCar = cars[nextId];
    exhaustFlashTimer = 0;
    emergencyBrakeActive = false;
    lastGlassCarRef = null;
    syncPlayerGlassForCamera(playerCar, CAMERA_MODES[cameraModeIdx] === 'DRIVER');
    ensurePlayerGLBLoaded(nextId);
  }

  function getModelLoadState(carId = activeCarId) {
    return glbLoadState[carId] || 'idle';
  }

  function cycleBeamMode() {
    beamModeIdx = (beamModeIdx + 1) % BEAM_MODES.length;
    return BEAM_MODES[beamModeIdx];
  }

  function getBeamMode() {
    return BEAM_MODES[beamModeIdx];
  }

  // ---- Pooled Sparks & High-Speed Edge Wind Streaks (zero allocations in loop) ----
  const SPARK_COUNT = 26;
  const sparkGeo = new THREE.BoxGeometry(0.06, 0.06, 0.42);
  const sparkMat = new THREE.MeshBasicMaterial({
    color: 0xffb838,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
  });
  const sparks = [];
  for (let i = 0; i < SPARK_COUNT; i++) {
    const mesh = new THREE.Mesh(sparkGeo, sparkMat);
    mesh.visible = false;
    scene.add(mesh);
    sparks.push({
      mesh,
      active: false,
      life: 0,
      maxLife: 0.25,
      vx: 0,
      vy: 0,
      vz: 0,
    });
  }
  let sparkCursor = 0;

  function emitSparks(x, y, z, side, count) {
    for (let n = 0; n < count; n++) {
      const sp = sparks[sparkCursor];
      sparkCursor = (sparkCursor + 1) % SPARK_COUNT;
      sp.active = true;
      sp.life = 0.16 + Math.random() * 0.22;
      sp.maxLife = sp.life;
      sp.mesh.position.set(x, y + Math.random() * 0.35, z + (Math.random() - 0.5) * 1.4);
      sp.vx = -side * (2.5 + Math.random() * 6.5);
      sp.vy = 1.6 + Math.random() * 3.8;
      sp.vz = 14 + Math.random() * 18;
      sp.mesh.visible = true;
    }
  }

  // Subtle high-speed peripheral air streaks (kept near outer highway edges so they never slice across traffic!)
  const STREAK_COUNT = 16;
  const streakGeo = new THREE.BoxGeometry(0.022, 0.022, 6.2);
  const streakMat = new THREE.MeshBasicMaterial({
    color: 0x8aeaff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const streaks = [];
  for (let i = 0; i < STREAK_COUNT; i++) {
    const mesh = new THREE.Mesh(streakGeo, streakMat);
    const side = i % 2 === 0 ? -1 : 1;
    const x = side * (7.2 + (i % 4) * 0.65);
    const y = 1.15 + ((i * 7) % 4) * 0.8;
    const z = -((i * 11) % 70);
    mesh.position.set(x, y, z);
    scene.add(mesh);
    streaks.push(mesh);
  }

  // Camera state & per-car live Driver POV seat adjustment offset
  let cameraModeIdx = 0;
  let camShake = 0;
  let exhaustFlashTimer = 0;
  let camCurrentX = 0;
  let camCurrentRoll = 0;
  const seatOffset = { x: 0, y: 0, z: 0, pitchDeg: 0, fovOffset: 0 };

  function clampSeatVal(v, min, max) {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return Math.max(min, Math.min(max, n));
  }

  function setSeatOffset(next) {
    seatOffset.x = clampSeatVal(next?.x, -0.10, 0.10);
    seatOffset.y = clampSeatVal(next?.y, -0.12, 0.12);
    seatOffset.z = clampSeatVal(next?.z, -0.18, 0.18);
    seatOffset.pitchDeg = clampSeatVal(next?.pitchDeg, -8, 8);
    seatOffset.fovOffset = clampSeatVal(next?.fovOffset, -10, 14);
    return { ...seatOffset };
  }

  function getSeatOffset() {
    return { ...seatOffset };
  }

  function addCameraShake(amount) {
    camShake = Math.min(1.0, camShake + amount);
  }

  function cycleCameraMode() {
    cameraModeIdx = (cameraModeIdx + 1) % CAMERA_MODES.length;
    return CAMERA_MODES[cameraModeIdx];
  }

  function setCameraMode(modeName) {
    const idx = CAMERA_MODES.indexOf(modeName);
    if (idx >= 0) {
      cameraModeIdx = idx;
    }
    return CAMERA_MODES[cameraModeIdx];
  }

  function getCameraMode() {
    return CAMERA_MODES[cameraModeIdx];
  }

  let lastResizeW = -1;
  let lastResizeH = -1;
  let lastResizeDpr = -1;
  let lastCamFov = -1;
  let lastCamNear = -1;
  let perfFrameCount = 0;
  let perfElapsed = 0;

  function applyResolution(w, h, dpr) {
    lastResizeW = w;
    lastResizeH = h;
    lastResizeDpr = dpr;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (composer) {
      composer.setPixelRatio(dpr);
      composer.setSize(w, h);
    }
    if (bloomPass) {
      bloomPass.setSize(
        Math.max(2, Math.floor(w * PERF.bloomScale)),
        Math.max(2, Math.floor(h * PERF.bloomScale))
      );
    }
    if (cinematicPass) {
      cinematicPass.uniforms.uResolution.value.set(
        Math.max(2, Math.floor(w * dpr)),
        Math.max(2, Math.floor(h * dpr))
      );
    }
  }

  function handleResize(force = false) {
    const w = Math.max(1, Math.round(canvas.clientWidth || window.innerWidth));
    const h = Math.max(1, Math.round(canvas.clientHeight || window.innerHeight));
    const targetMaxDpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    const dpr = Math.min(activeDpr, targetMaxDpr);
    if (!force && w === lastResizeW && h === lastResizeH && dpr === lastResizeDpr) {
      return;
    }
    activeDpr = dpr;
    applyResolution(w, h, dpr);
  }

  window.addEventListener('resize', () => handleResize(false));
  document.addEventListener('fullscreenchange', () => {
    handleResize(true);
    setTimeout(() => handleResize(true), 80);
  });
  window.addEventListener('orientationchange', () => {
    setTimeout(() => handleResize(true), 120);
  });
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(() => handleResize(false));
    ro.observe(document.documentElement);
  }

  function posMod(n, m) {
    return ((n % m) + m) % m;
  }

  function renderCurrent() {
    if (composer) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
  }

  function wrapLoopZ(z, loop, maxFwdZ, rearView) {
    if (rearView) {
      const minRearZ = -maxFwdZ;
      while (z < minRearZ) z += loop;
      while (z >= minRearZ + loop) z -= loop;
      return z;
    }
    while (z > maxFwdZ) z -= loop;
    while (z <= maxFwdZ - loop) z += loop;
    return z;
  }

  function update(dt, physicsState, flashHeld = false, rearViewActive = false) {
    const dist = physicsState.distance;
    const speed = Math.abs(physicsState.speed);
    const inTunnel = physicsState.inTunnel || 0;
    strobeClock += dt;

    // Adaptive Dynamic Resolution Auto-Scaler (keeps Samsung A55 & mobile GPUs locked smoothly near 60 FPS!)
    if (dt > 0.002 && dt < 0.25) {
      perfFrameCount += 1;
      perfElapsed += dt;
      if (perfElapsed >= 1.25) {
        const avgFps = perfFrameCount / perfElapsed;
        const targetCap = Math.min(window.devicePixelRatio || 1, maxDpr);
        if (avgFps < 50 && activeDpr > PERF.minDpr) {
          activeDpr = Math.max(PERF.minDpr, Math.round((activeDpr - 0.08) * 100) / 100);
          applyResolution(
            Math.max(1, Math.round(canvas.clientWidth || window.innerWidth)),
            Math.max(1, Math.round(canvas.clientHeight || window.innerHeight)),
            activeDpr
          );
        } else if (avgFps > 57 && activeDpr < targetCap) {
          activeDpr = Math.min(targetCap, Math.round((activeDpr + 0.06) * 100) / 100);
          applyResolution(
            Math.max(1, Math.round(canvas.clientWidth || window.innerWidth)),
            Math.max(1, Math.round(canvas.clientHeight || window.innerHeight)),
            activeDpr
          );
        }
        perfFrameCount = 0;
        perfElapsed = 0;
      }
    }

    // 1. Update dynamic curved 5-zone highway, barriers, flank terrain, Al-Azhar Tunnel, Nile Bridge, Pyramids & Corniche!
    highwayScenery.update(dist, rearViewActive);
    skyDome.position.z = rearViewActive ? 40 : -40;
    skyDome.rotation.y = getWorldHeading(dist);

    // 1b. Update Staging Area position cleanly anchored to highway origin (s = 0)
    stagingGroup.visible = dist < 460;
    if (stagingGroup.visible) {
      projectHighwayPoint(0, 0, -dist, _hProj);
      stagingGroup.position.set(_hProj.x, _hProj.y, _hProj.z);
      stagingGroup.rotation.order = 'YXZ';
      stagingGroup.rotation.y = -_hProj.heading;
      stagingGroup.rotation.x = _hProj.pitch;
    }

    // 2. Scroll GPU-instanced guardrail posts & reflectors along the curved highway (1 LUT lookup per post!)
    const postOffset = posMod(dist, POST_SPACING);
    const uPost = GUARDRAIL_X + 0.06;
    const uRef = GUARDRAIL_X - 0.08;
    for (let i = 0; i < POST_COUNT; i++) {
      const rawZ = 34 - i * POST_SPACING + postOffset;
      const z = wrapLoopZ(rawZ, POST_LOOP, 36, rearViewActive);
      const ds = -z;
      const worldW = dist + ds;

      projectHighwayPoint(0, 0, ds, _hProj);
      const cosH = Math.cos(_hProj.heading);
      const sinH = Math.sin(_hProj.heading);
      _instEuler.set(_hProj.pitch, -_hProj.heading, 0, 'YXZ');
      _instQuat.setFromEuler(_instEuler);

      _instMatrix.compose(_instPos.set(_hProj.x - uPost * cosH, _hProj.y + 0.46, _hProj.z - uPost * sinH), _instQuat, _oneScale);
      postInst.setMatrixAt(i * 2, _instMatrix);

      _instMatrix.compose(_instPos.set(_hProj.x - uRef * cosH, _hProj.y + 0.78, _hProj.z - uRef * sinH), _instQuat, _oneScale);
      refLeftInst.setMatrixAt(i, _instMatrix);

      // Right post + amber reflector (skip across Staging Area merge opening [46..166])
      if (worldW > STAGING_OPEN_W - 2 && worldW < STAGING_MERGE_END_W + 1) {
        _instMatrix.compose(_instPos.set(0, -40, 0), _instQuat, _zeroScale);
        postInst.setMatrixAt(i * 2 + 1, _instMatrix);
        refRightInst.setMatrixAt(i, _instMatrix);
      } else {
        _instMatrix.compose(_instPos.set(_hProj.x + uPost * cosH, _hProj.y + 0.46, _hProj.z + uPost * sinH), _instQuat, _oneScale);
        postInst.setMatrixAt(i * 2 + 1, _instMatrix);

        _instMatrix.compose(_instPos.set(_hProj.x + uRef * cosH, _hProj.y + 0.78, _hProj.z + uRef * sinH), _instQuat, _oneScale);
        refRightInst.setMatrixAt(i, _instMatrix);
      }
    }
    postInst.instanceMatrix.needsUpdate = true;
    refLeftInst.instanceMatrix.needsUpdate = true;
    refRightInst.instanceMatrix.needsUpdate = true;

    // 2b. Scroll GPU-instanced 3D reflective cat's-eye lane studs along curved road
    const studOffset = posMod(dist, STUD_SPACING);
    for (let i = 0; i < STUD_COUNT; i++) {
      const rawZ = 24 - i * STUD_SPACING + studOffset;
      const z = wrapLoopZ(rawZ, STUD_LOOP, 26, rearViewActive);
      const ds = -z;
      projectHighwayPoint(0, 0, ds, _hProj);
      _instEuler.set(_hProj.pitch, -_hProj.heading, 0, 'YXZ');
      _instQuat.setFromEuler(_instEuler);
      const cosH = Math.cos(_hProj.heading);
      const sinH = Math.sin(_hProj.heading);

      _instMatrix.compose(_instPos.set(_hProj.x - 5.55 * cosH, _hProj.y + 0.022, _hProj.z - 5.55 * sinH), _instQuat, _oneScale);
      studWhiteInst.setMatrixAt(i * 2, _instMatrix);
      _instMatrix.compose(_instPos.set(_hProj.x + 5.55 * cosH, _hProj.y + 0.022, _hProj.z + 5.55 * sinH), _instQuat, _oneScale);
      studWhiteInst.setMatrixAt(i * 2 + 1, _instMatrix);
      _instMatrix.compose(_instPos.set(_hProj.x - 1.85 * cosH, _hProj.y + 0.022, _hProj.z - 1.85 * sinH), _instQuat, _oneScale);
      studAmberInst.setMatrixAt(i * 2, _instMatrix);
      _instMatrix.compose(_instPos.set(_hProj.x + 1.85 * cosH, _hProj.y + 0.022, _hProj.z + 1.85 * sinH), _instQuat, _oneScale);
      studAmberInst.setMatrixAt(i * 2 + 1, _instMatrix);
    }
    studWhiteInst.instanceMatrix.needsUpdate = true;
    studAmberInst.instanceMatrix.needsUpdate = true;

    // 3. Scroll GPU-instanced streetlights along curves (automatically culled inside Al-Azhar Tunnel & skips glow uploads in Day mode!)
    const lightOffset = posMod(dist, LIGHT_SPACING);
    const showLampGlow = envMode !== 'day';
    let anyStreetlightVisible = false;
    for (let i = 0; i < LIGHT_COUNT; i++) {
      const z = wrapLoopZ(32 - i * LIGHT_SPACING + lightOffset, LIGHT_LOOP, 36, rearViewActive);
      const ds = -z;
      const worldW = dist + ds;
      const csLight = wrapCircuitDistance(Math.max(0, worldW));
      const inTunSpan =
        worldW >= 2000 && csLight >= TUNNEL_START - 24 && csLight <= TUNNEL_END + 24;

      if (inTunSpan) {
        for (let s = 0; s < 2; s++) {
          const idx = i * 2 + s;
          _instMatrix.compose(_instPos.set(0, -60, 0), _instQuat.identity(), _zeroScale);
          poleInst.setMatrixAt(idx, _instMatrix);
          armInst.setMatrixAt(idx, _instMatrix);
          headInst.setMatrixAt(idx, _instMatrix);
          if (showLampGlow) {
            poolInst.setMatrixAt(idx, _instMatrix);
            coneInst.setMatrixAt(idx, _instMatrix);
            lampHaloPositions[idx * 3] = 0;
            lampHaloPositions[idx * 3 + 1] = -60;
            lampHaloPositions[idx * 3 + 2] = 0;
          }
        }
        continue;
      }

      anyStreetlightVisible = true;
      projectHighwayPoint(0, 0, ds, _hProj);
      _instEuler.set(0, -_hProj.heading, 0, 'YXZ');
      _instQuat.setFromEuler(_instEuler);
      const cosH = Math.cos(_hProj.heading);
      const sinH = Math.sin(_hProj.heading);

      for (let s = 0; s < 2; s++) {
        const side = s === 0 ? -1 : 1;
        const idx = i * 2 + s;
        const hideRightPole = side === 1 && worldW > STAGING_BACK_W - 2 && worldW < STAGING_MERGE_END_W + 3;
        if (hideRightPole) {
          _instMatrix.compose(_instPos.set(0, -60, 0), _instQuat, _zeroScale);
          poleInst.setMatrixAt(idx, _instMatrix);
          armInst.setMatrixAt(idx, _instMatrix);
          headInst.setMatrixAt(idx, _instMatrix);
          if (showLampGlow) {
            poolInst.setMatrixAt(idx, _instMatrix);
            coneInst.setMatrixAt(idx, _instMatrix);
            lampHaloPositions[idx * 3] = 0;
            lampHaloPositions[idx * 3 + 1] = -60;
            lampHaloPositions[idx * 3 + 2] = 0;
          }
        } else {
          const uPole = side * (GUARDRAIL_X + 0.85);
          const uArm = side * (GUARDRAIL_X - 0.6);
          const uHead = side * (GUARDRAIL_X - 2.0);
          _instMatrix.compose(_instPos.set(_hProj.x + uPole * cosH, _hProj.y + 4.6, _hProj.z + uPole * sinH), _instQuat, _oneScale);
          poleInst.setMatrixAt(idx, _instMatrix);
          _instMatrix.compose(_instPos.set(_hProj.x + uArm * cosH, _hProj.y + 9.1, _hProj.z + uArm * sinH), _instQuat, _oneScale);
          armInst.setMatrixAt(idx, _instMatrix);
          _instMatrix.compose(_instPos.set(_hProj.x + uHead * cosH, _hProj.y + 8.98, _hProj.z + uHead * sinH), _instQuat, _oneScale);
          headInst.setMatrixAt(idx, _instMatrix);
          if (showLampGlow) {
            const uPool = side * 6.0;
            _instMatrix.compose(_instPos.set(_hProj.x + uPool * cosH, _hProj.y + 0.03, _hProj.z + uPool * sinH), _instQuat, _oneScale);
            poolInst.setMatrixAt(idx, _instMatrix);
            _instMatrix.compose(_instPos.set(_hProj.x + uHead * cosH, _hProj.y + 4.52, _hProj.z + uHead * sinH), _instQuat, _oneScale);
            coneInst.setMatrixAt(idx, _instMatrix);
            lampHaloPositions[idx * 3] = _hProj.x + uHead * cosH;
            lampHaloPositions[idx * 3 + 1] = _hProj.y + 8.88;
            lampHaloPositions[idx * 3 + 2] = _hProj.z + uHead * sinH;
          }
        }
      }
    }
    poleInst.visible = anyStreetlightVisible;
    armInst.visible = anyStreetlightVisible;
    headInst.visible = anyStreetlightVisible;
    poolInst.visible = anyStreetlightVisible && showLampGlow;
    coneInst.visible = anyStreetlightVisible && showLampGlow;
    lampHaloPoints.visible = anyStreetlightVisible && showLampGlow;
    if (anyStreetlightVisible) {
      poleInst.instanceMatrix.needsUpdate = true;
      armInst.instanceMatrix.needsUpdate = true;
      headInst.instanceMatrix.needsUpdate = true;
      if (showLampGlow) {
        poolInst.instanceMatrix.needsUpdate = true;
        coneInst.instanceMatrix.needsUpdate = true;
        lampHaloGeo.attributes.position.needsUpdate = true;
      }
    }

    // Leapfrog dynamic overhead PointLights along the curved road (2 lights on mobile, 3 on desktop)
    const nearLightZ = -18 + lightOffset;
    const dsLightA = -nearLightZ;
    const dsLightB = rearViewActive ? dsLightA - LIGHT_SPACING : dsLightA + LIGHT_SPACING;
    projectHighwayPoint(physicsState.x * 0.45, inTunnel > 0.2 ? 7.4 : 8.6, dsLightA, _hProj);
    dynamicLightA.position.set(_hProj.x, _hProj.y, _hProj.z);
    projectHighwayPoint(physicsState.x * 0.45, inTunnel > 0.2 ? 7.4 : 8.6, dsLightB, _hProj);
    dynamicLightB.position.set(_hProj.x, _hProj.y, _hProj.z);
    if (PERF.useExtraPointLights) {
      const dsLightC = rearViewActive ? dsLightA - LIGHT_SPACING * 2 : dsLightA - LIGHT_SPACING;
      projectHighwayPoint(physicsState.x * 0.45, inTunnel > 0.2 ? 7.4 : 8.6, dsLightC, _hProj);
      dynamicLightC.position.set(_hProj.x, _hProj.y, _hProj.z);
    }
    if (envMode === 'day') {
      const tunLightBoost = inTunnel * 54;
      dynamicLightA.intensity = tunLightBoost;
      dynamicLightB.intensity = tunLightBoost * 0.9;
      if (PERF.useExtraPointLights) {
        dynamicLightC.intensity = tunLightBoost * 0.75;
      }
    }

    // Keep tight real-time shadow frustum centered cleanly on the player car (512px Mobile / 2048px Desktop)
    if (PERF.useShadows) {
      if (envMode === 'day') {
        moonDir.position.set(physicsState.x - 16, 28, 14);
      } else {
        moonDir.position.set(physicsState.x - 10, 22, 12);
      }
      moonDir.target.position.set(physicsState.x, 0, 0);
      moonDir.target.updateMatrixWorld();
    }

    // 4. Scroll bilingual zone-aware overhead highway gantries along curves (hidden inside Staging Area & Tunnel!)
    const gantryOffset = posMod(dist, GANTRY_LOOP);
    for (let i = 0; i < GANTRY_COUNT; i++) {
      const z = wrapLoopZ(-60 - i * GANTRY_SPACING + gantryOffset, GANTRY_LOOP, 32, rearViewActive);
      const ds = -z;
      const worldW = dist + ds;
      const csW = wrapCircuitDistance(Math.max(0, worldW));
      const inStaging = worldW > STAGING_BACK_W - 6 && worldW < STAGING_MERGE_END_W + 6;
      const nearTunnel = worldW >= 2000 && csW > TUNNEL_START - 48 && csW < TUNNEL_END + 48;
      gantries[i].visible = !inStaging && !nearTunnel;
      if (gantries[i].visible) {
        projectHighwayPoint(0, 0, ds, _hProj);
        gantries[i].position.set(_hProj.x, _hProj.y, _hProj.z);
        gantries[i].rotation.order = 'YXZ';
        gantries[i].rotation.y = -_hProj.heading;
        gantries[i].rotation.x = _hProj.pitch;
        const sm = gantries[i].userData.signMesh;
        if (sm) {
          const wantMat = highwayScenery.getGantrySignMaterial(worldW);
          if (sm.material !== wantMat) sm.material = wantMat;
        }
      }
    }

    // 4b. Scroll Cairo Downtown skyscrapers ONLY within Cairo Downtown (early-out culled across Bridge/Tunnel/Desert/Corniche!)
    const playerCs = wrapCircuitDistance(Math.max(0, dist));
    const anyCairoPossible = dist < 1540 || playerCs < 1520 || playerCs > 6430;
    if (!anyCairoPossible) {
      glassMidInst.visible = false;
      glassTallInst.visible = false;
      concreteInst.visible = false;
      spireInst.visible = false;
      crownAccentInst.visible = false;
      beaconPoints.visible = false;
    } else {
      const showHorizonCity = playerCs < 920 || playerCs > 6720;
      const cityShift = posMod(dist * 0.85, CITY_LOOP);
      const isCairoFlankWorld = (wS) => {
        if (wS < 1160) return true;
        const cs = wrapCircuitDistance(wS);
        return cs < 1150 || cs > 6765;
      };

      const updateTowerInst = (list, instMesh) => {
        let anyVisible = false;
        for (let i = 0; i < list.length; i++) {
          const t = list[i];
          if (t.isHorizon) {
            if (!showHorizonCity) {
              _instMatrix.compose(_instPos.set(0, -140, 0), _instQuat.identity(), _zeroScale);
              instMesh.setMatrixAt(i * 2, _instMatrix);
              instMesh.setMatrixAt(i * 2 + 1, _instMatrix);
              continue;
            }
            anyVisible = true;
            const hDs = rearViewActive ? Math.max(-330, t.baseZ) : Math.min(345, -t.baseZ);
            projectHighwayPoint(t.x, 0, hDs, _hProj);
            _instEuler.set(0, -_hProj.heading, 0, 'YXZ');
            _instQuat.setFromEuler(_instEuler);
            _instMatrix.compose(_instPos.set(_hProj.x, _hProj.y + t.h * 0.5 - 2, _hProj.z), _instQuat, _instScale.set(t.w, t.h, t.d));
            instMesh.setMatrixAt(i * 2, _instMatrix);
            if (t.hasCrown) {
              const ch = Math.max(6, t.h * 0.18);
              _instMatrix.compose(_instPos.set(_hProj.x, _hProj.y + t.h + ch * 0.5 - 2.2, _hProj.z), _instQuat, _instScale.set(t.w * 0.68, ch, t.d * 0.68));
              instMesh.setMatrixAt(i * 2 + 1, _instMatrix);
            } else {
              _instMatrix.compose(_instPos.set(0, -140, 0), _instQuat, _zeroScale);
              instMesh.setMatrixAt(i * 2 + 1, _instMatrix);
            }
            continue;
          }

          const z = wrapLoopZ(t.baseZ + cityShift, CITY_LOOP, 42, rearViewActive);
          const ds = -z;
          const worldW = dist + ds;
          if (ds > 350 || ds < -330 || !isCairoFlankWorld(worldW)) {
            _instMatrix.compose(_instPos.set(0, -140, 0), _instQuat.identity(), _zeroScale);
            instMesh.setMatrixAt(i * 2, _instMatrix);
            instMesh.setMatrixAt(i * 2 + 1, _instMatrix);
            continue;
          }

          anyVisible = true;
          projectHighwayPoint(t.x, 0, ds, _hProj);
          _instEuler.set(0, -_hProj.heading, 0, 'YXZ');
          _instQuat.setFromEuler(_instEuler);
          _instMatrix.compose(_instPos.set(_hProj.x, _hProj.y + t.h * 0.5 - 1, _hProj.z), _instQuat, _instScale.set(t.w, t.h, t.d));
          instMesh.setMatrixAt(i * 2, _instMatrix);

          if (t.hasCrown) {
            const ch = Math.max(6, t.h * 0.18);
            _instMatrix.compose(_instPos.set(_hProj.x, _hProj.y + t.h + ch * 0.5 - 1.2, _hProj.z), _instQuat, _instScale.set(t.w * 0.68, ch, t.d * 0.68));
            instMesh.setMatrixAt(i * 2 + 1, _instMatrix);
          } else {
            _instMatrix.compose(_instPos.set(0, -140, 0), _instQuat, _zeroScale);
            instMesh.setMatrixAt(i * 2 + 1, _instMatrix);
          }
        }
        instMesh.visible = anyVisible;
        if (anyVisible) instMesh.instanceMatrix.needsUpdate = true;
      };
      updateTowerInst(glassMidTowers, glassMidInst);
      updateTowerInst(glassTallTowers, glassTallInst);
      updateTowerInst(concreteTowers, concreteInst);

      let anySpire = false;
      for (let i = 0; i < spireSpecs.length; i++) {
        const t = spireSpecs[i];
        if (t.isHorizon) {
          if (!showHorizonCity) {
            _instMatrix.compose(_instPos.set(0, -140, 0), _instQuat.identity(), _zeroScale);
            spireInst.setMatrixAt(i, _instMatrix);
            beaconPositions[i * 3] = 0;
            beaconPositions[i * 3 + 1] = -140;
            beaconPositions[i * 3 + 2] = 0;
            continue;
          }
          anySpire = true;
          const hDs = rearViewActive ? Math.max(-330, t.baseZ) : Math.min(345, -t.baseZ);
          projectHighwayPoint(t.x, 0, hDs, _hProj);
          const topY = _hProj.y + t.h + (t.hasCrown ? Math.max(6, t.h * 0.18) : 0) - 2.2;
          const spireH = 12 + (i % 4) * 4;
          _instMatrix.compose(_instPos.set(_hProj.x, topY + spireH * 0.5, _hProj.z), _instQuat.identity(), _instScale.set(1, spireH, 1));
          spireInst.setMatrixAt(i, _instMatrix);
          beaconPositions[i * 3] = _hProj.x;
          beaconPositions[i * 3 + 1] = topY + spireH + 0.4;
          beaconPositions[i * 3 + 2] = _hProj.z;
          continue;
        }

        const z = wrapLoopZ(t.baseZ + cityShift, CITY_LOOP, 42, rearViewActive);
        const ds = -z;
        if (ds > 350 || ds < -330 || !isCairoFlankWorld(dist + ds)) {
          _instMatrix.compose(_instPos.set(0, -140, 0), _instQuat.identity(), _zeroScale);
          spireInst.setMatrixAt(i, _instMatrix);
          beaconPositions[i * 3] = 0;
          beaconPositions[i * 3 + 1] = -140;
          beaconPositions[i * 3 + 2] = 0;
          continue;
        }
        anySpire = true;
        projectHighwayPoint(t.x, 0, ds, _hProj);
        const topY = _hProj.y + t.h + (t.hasCrown ? Math.max(6, t.h * 0.18) : 0) - 1.2;
        const spireH = 12 + (i % 4) * 4;
        _instMatrix.compose(_instPos.set(_hProj.x, topY + spireH * 0.5, _hProj.z), _instQuat.identity(), _instScale.set(1, spireH, 1));
        spireInst.setMatrixAt(i, _instMatrix);
        beaconPositions[i * 3] = _hProj.x;
        beaconPositions[i * 3 + 1] = topY + spireH + 0.4;
        beaconPositions[i * 3 + 2] = _hProj.z;
      }
      spireInst.visible = anySpire;
      beaconPoints.visible = anySpire && envMode !== 'day';
      if (anySpire) {
        spireInst.instanceMatrix.needsUpdate = true;
        if (beaconPoints.visible) {
          beaconGeo.attributes.position.needsUpdate = true;
          beaconMat.opacity = 0.35 + 0.65 * Math.max(0, Math.sin(strobeClock * 3.1));
        }
      }

      if (envMode !== 'day') {
        let anyCrown = false;
        for (let i = 0; i < crownAccentSpecs.length; i++) {
          const t = crownAccentSpecs[i];
          if (t.isHorizon) {
            if (!showHorizonCity) {
              _instMatrix.compose(_instPos.set(0, -140, 0), _instQuat.identity(), _zeroScale);
              crownAccentInst.setMatrixAt(i, _instMatrix);
              continue;
            }
            anyCrown = true;
            const hDs = rearViewActive ? Math.max(-330, t.baseZ) : Math.min(345, -t.baseZ);
            projectHighwayPoint(t.x, 0, hDs, _hProj);
            _instEuler.set(0, -_hProj.heading, 0, 'YXZ');
            _instQuat.setFromEuler(_instEuler);
            const ch = Math.max(6, t.h * 0.18);
            _instMatrix.compose(_instPos.set(_hProj.x, _hProj.y + t.h + ch - 2.5, _hProj.z), _instQuat, _instScale.set(t.w * 0.70, 0.55, t.d * 0.70));
            crownAccentInst.setMatrixAt(i, _instMatrix);
            continue;
          }
          const z = wrapLoopZ(t.baseZ + cityShift, CITY_LOOP, 42, rearViewActive);
          const ds = -z;
          if (ds > 350 || ds < -330 || !isCairoFlankWorld(dist + ds)) {
            _instMatrix.compose(_instPos.set(0, -140, 0), _instQuat.identity(), _zeroScale);
            crownAccentInst.setMatrixAt(i, _instMatrix);
            continue;
          }
          anyCrown = true;
          projectHighwayPoint(t.x, 0, ds, _hProj);
          _instEuler.set(0, -_hProj.heading, 0, 'YXZ');
          _instQuat.setFromEuler(_instEuler);
          const ch = Math.max(6, t.h * 0.18);
          _instMatrix.compose(_instPos.set(_hProj.x, _hProj.y + t.h + ch - 1.5, _hProj.z), _instQuat, _instScale.set(t.w * 0.70, 0.55, t.d * 0.70));
          crownAccentInst.setMatrixAt(i, _instMatrix);
        }
        crownAccentInst.visible = anyCrown;
        if (anyCrown) crownAccentInst.instanceMatrix.needsUpdate = true;
      } else {
        crownAccentInst.visible = false;
      }
    }

    // 4c. Animate 3D falling rain streaks when Rain mode is active (paused automatically inside Al-Azhar Tunnel!)
    rainLines.visible = envMode === 'rain' && inTunnel < 0.35;
    if (rainLines.visible) {
      const px = physicsState.x;
      const forwardDz = Math.max(4, physicsState.speed) * dt;
      const streakZ = 0.25 + Math.min(2.6, speed * 0.028);
      const streakY = 1.05;
      const rainMaxZ = rearViewActive ? 76 : 12;
      const rainMinZ = rainMaxZ - RAIN_SPAN_Z;
      for (let i = 0; i < RAIN_COUNT; i++) {
        const si = i * 4;
        let rx = rainState[si];
        let ry = rainState[si + 1] - rainState[si + 3] * dt;
        let rz = rainState[si + 2] + forwardDz;

        if (ry < 0) {
          ry += RAIN_SPAN_Y;
          rx = px + (Math.random() - 0.5) * RAIN_SPAN_X;
          rz = rainMinZ + Math.random() * RAIN_SPAN_Z;
        }
        if (rz > rainMaxZ) {
          rz -= RAIN_SPAN_Z;
          rx = px + (Math.random() - 0.5) * RAIN_SPAN_X;
        } else if (rz < rainMinZ) {
          rz += RAIN_SPAN_Z;
        }
        if (rx - px > RAIN_SPAN_X * 0.5) rx -= RAIN_SPAN_X;
        else if (rx - px < -RAIN_SPAN_X * 0.5) rx += RAIN_SPAN_X;

        rainState[si] = rx;
        rainState[si + 1] = ry;
        rainState[si + 2] = rz;

        const li = i * 6;
        rainLinePos[li] = rx;
        rainLinePos[li + 1] = ry;
        rainLinePos[li + 2] = rz;
        rainLinePos[li + 3] = rx;
        rainLinePos[li + 4] = ry + streakY;
        rainLinePos[li + 5] = rz - streakZ;
      }
      rainPosAttr.needsUpdate = true;
    }

    // 5. Update player coupe transform (follows road slope cleanly!), wheel steering/spin & dynamic lighting
    const roadPitch = Math.atan(physicsState.roadSlope || 0);
    playerCar.root.position.set(physicsState.x, 0, 0);
    playerCar.root.rotation.order = 'YXZ';
    playerCar.root.rotation.y = physicsState.yawVisual;
    playerCar.root.rotation.x = roadPitch;

    // Subtle chassis vibration at high speed + suspension pitch & roll
    const engineVib = Math.sin(dist * 0.8) * 0.004 * Math.min(1, speed / 70);
    playerCar.bodyGroup.position.y = engineVib;
    playerCar.bodyGroup.rotation.x = physicsState.pitch;
    playerCar.bodyGroup.rotation.z = physicsState.roll;

    const frontSteerRad = -physicsState.steerAngle * 0.34;
    for (let i = 0; i < playerCar.steerPivots.length; i++) {
      playerCar.steerPivots[i].rotation.y = frontSteerRad;
    }
    for (let i = 0; i < playerCar.spinMeshes.length; i++) {
      playerCar.spinMeshes[i].rotation.x = -physicsState.wheelSpin;
    }
    if (playerCar.steeringWheelSpin) {
      playerCar.steeringWheelSpin.rotation.z = -physicsState.steerAngle * 0.94;
    }

    // ---- Headlight Modes: LOW / HIGH BEAMS / RAPID WIG-WAG STROBE (+ F Flash-to-Pass!) ----
    const baseBeamMode = BEAM_MODES[beamModeIdx];
    const effectiveMode = flashHeld
      ? baseBeamMode === 'LOW'
        ? 'HIGH'
        : 'STROBE'
      : baseBeamMode;

    const hlMats = playerCar.headlightMats;
    if (effectiveMode === 'STROBE') {
      // Aggressive alternating left/right tactical LED wig-wag strobes — strictly projected FORWARD ahead of car!
      const phase = Math.floor(strobeClock * 26) % 4;
      const leftFlash = phase === 0 || phase === 1;
      const rightFlash = phase === 2 || phase === 3;
      const subPulse = Math.floor(strobeClock * 52) % 2 === 0;

      playerCar.headlightSpot.intensity = subPulse ? 175 : 34;
      playerCar.headlightSpot.distance = 155;
      playerCar.headlightSpot.angle = Math.PI * 0.21;
      playerCar.headlightSpot.penumbra = 0.45;
      playerCar.headlightSpot.color.setHex(leftFlash ? 0xffffff : 0x72e6ff);

      playerCar.beamMat.opacity = subPulse ? 0.62 : 0.14;
      playerCar.beamMat.color.setHex(leftFlash ? 0xffffff : 0x72e6ff);
      playerCar.headlightBeam.scale.set(1.22, 1.82, 1);

      playerCar.hlSpriteL.scale.set(leftFlash && subPulse ? 1.28 : 0.44, leftFlash && subPulse ? 0.72 : 0.25, 1);
      playerCar.hlSpriteR.scale.set(rightFlash && subPulse ? 1.28 : 0.44, rightFlash && subPulse ? 0.72 : 0.25, 1);
      playerCar.hlSpriteMat.opacity = 0.92;
      playerCar.headlightMat.color.setHex(subPulse ? 0xffffff : 0x8adfff);
      if (hlMats) {
        for (let i = 0; i < hlMats.length; i++) {
          const isRedDrl = hlMats[i].userData?.isRedDrl;
          const isRedSoft = hlMats[i].userData?.isRedDrlSoft;
          hlMats[i].emissiveIntensity = isRedDrl
            ? (subPulse ? (isRedSoft ? 3.4 : 6.2) : (isRedSoft ? 1.1 : 2.0))
            : (subPulse ? 5.8 : 1.5);
          hlMats[i].emissive.setHex(
            isRedDrl
              ? (leftFlash ? 0xff1c2e : 0xff5a68)
              : (leftFlash ? 0xffffff : 0x7ce6ff)
          );
        }
      }
    } else if (effectiveMode === 'HIGH') {
      // Focused long-throw high beams — strictly projected FORWARD ahead of car!
      playerCar.headlightSpot.intensity = 148;
      playerCar.headlightSpot.distance = 148;
      playerCar.headlightSpot.angle = Math.PI * 0.20;
      playerCar.headlightSpot.penumbra = 0.48;
      playerCar.headlightSpot.color.setHex(0xf4fbff);

      playerCar.beamMat.opacity = 0.56;
      playerCar.beamMat.color.setHex(0xebfbff);
      playerCar.headlightBeam.scale.set(1.16, 1.68, 1);

      playerCar.hlSpriteL.scale.set(1.04, 0.58, 1);
      playerCar.hlSpriteR.scale.set(1.04, 0.58, 1);
      playerCar.hlSpriteMat.opacity = 0.88;
      playerCar.headlightMat.color.setHex(0xffffff);
      if (hlMats) {
        for (let i = 0; i < hlMats.length; i++) {
          const isRedDrl = hlMats[i].userData?.isRedDrl;
          const isRedSoft = hlMats[i].userData?.isRedDrlSoft;
          hlMats[i].emissiveIntensity = isRedDrl ? (isRedSoft ? 3.2 : 5.6) : 5.0;
          hlMats[i].emissive.setHex(isRedDrl ? 0xff1e30 : 0xf4fbff);
        }
      }
    } else {
      // Crisp night low-beams projected strictly ahead (subtle daytime running lamps in bright daylight)
      const isDay = envMode === 'day';
      playerCar.headlightSpot.intensity = isDay ? 0 : 60;
      playerCar.headlightSpot.distance = 76;
      playerCar.headlightSpot.angle = Math.PI * 0.16;
      playerCar.headlightSpot.penumbra = 0.52;
      playerCar.headlightSpot.color.setHex(0xe2f5ff);

      playerCar.beamMat.opacity = isDay ? 0.0 : 0.34;
      playerCar.beamMat.color.setHex(0xd4f1ff);
      playerCar.headlightBeam.scale.set(1.0, 1.0, 1);

      playerCar.hlSpriteL.scale.set(0.58, 0.32, 1);
      playerCar.hlSpriteR.scale.set(0.58, 0.32, 1);
      playerCar.hlSpriteMat.opacity = isDay ? 0.22 : 0.62;
      playerCar.headlightMat.color.setHex(0xeaf8ff);
      if (hlMats) {
        for (let i = 0; i < hlMats.length; i++) {
          const isRedDrl = hlMats[i].userData?.isRedDrl;
          const isRedSoft = hlMats[i].userData?.isRedDrlSoft;
          hlMats[i].emissiveIntensity = isRedDrl
            ? (isDay ? (isRedSoft ? 1.0 : 1.8) : (isRedSoft ? 1.85 : 3.2))
            : (isDay ? 0.95 : 2.2);
          hlMats[i].emissive.setHex(
            isRedDrl ? 0xff1224 : hlMats[i].userData?.isYellowDrl ? 0xffcc22 : 0xdcf3ff
          );
        }
      }
    }

    // Brake light flare + rapid Emergency Stop Signal (ESS) flashing when braking from >= 200 km/h
    const braking = physicsState.brake > 0.05 || physicsState.handbrake > 0.05;
    if (!braking || physicsState.inReverse || physicsState.crashed) {
      emergencyBrakeActive = false;
    } else if (physicsState.speedKmh >= 200) {
      emergencyBrakeActive = true;
    } else if (physicsState.speedKmh < 55) {
      emergencyBrakeActive = false;
    }

    const blMats =
      playerCar.brakeLightMats && playerCar.brakeLightMats.length > 0
        ? playerCar.brakeLightMats
        : playerCar.taillightMats;
    const isGlbCar = Boolean(playerCar.isGLB);
    if (braking && emergencyBrakeActive) {
      const flashOn = Math.floor(strobeClock * 14) % 2 === 0;
      playerCar.brakeLightMat.color.setHex(flashOn ? 0xff203e : 0x200308);
      playerCar.tailGlowMat.opacity = flashOn ? (isGlbCar ? 0.88 : 1.0) : 0.04;
      const sx = flashOn ? (isGlbCar ? 1.28 : 1.78) : 0.42;
      const sy = flashOn ? (isGlbCar ? 0.64 : 0.98) : 0.2;
      playerCar.tailSpriteL.scale.set(sx, sy, 1);
      playerCar.tailSpriteR.scale.set(sx, sy, 1);
      playerCar.rearGroundMat.opacity = flashOn ? (isGlbCar ? 0.48 : 0.6) : 0.02;
      if (blMats) {
        const intensity = flashOn ? 6.5 : 0.35;
        for (let i = 0; i < blMats.length; i++) {
          blMats[i].emissiveIntensity = intensity;
        }
      }
    } else if (braking) {
      playerCar.brakeLightMat.color.setHex(0xff203e);
      playerCar.tailGlowMat.opacity = isGlbCar ? 0.66 : 1.0;
      playerCar.tailSpriteL.scale.set(isGlbCar ? 1.05 : 1.65, isGlbCar ? 0.52 : 0.92, 1);
      playerCar.tailSpriteR.scale.set(isGlbCar ? 1.05 : 1.65, isGlbCar ? 0.52 : 0.92, 1);
      playerCar.rearGroundMat.opacity = isGlbCar ? 0.36 : 0.52;
      if (blMats) {
        for (let i = 0; i < blMats.length; i++) {
          blMats[i].emissiveIntensity = 5.2;
        }
      }
    } else {
      playerCar.brakeLightMat.color.setHex(0x520814);
      playerCar.tailGlowMat.opacity = isGlbCar ? 0.26 : 0.62;
      playerCar.tailSpriteL.scale.set(isGlbCar ? 0.64 : 1.1, isGlbCar ? 0.30 : 0.62, 1);
      playerCar.tailSpriteR.scale.set(isGlbCar ? 0.64 : 1.1, isGlbCar ? 0.30 : 0.62, 1);
      playerCar.rearGroundMat.opacity = isGlbCar ? 0.13 : 0.18;
      if (blMats) {
        for (let i = 0; i < blMats.length; i++) {
          blMats[i].emissiveIntensity = 2.1;
        }
      }
    }

    // Exhaust flames tailored per car class (Ateca DSG pops up to 500 km/h M4 CSL plasma flames!)
    const isHyperCar = activeCarId === 'm4csl' || activeCarId === 'amggt' || activeCarId === 'r8' || activeCarId === 'm4gt3';
    const isTurboJdm = activeCarId === 'r34' || activeCarId === 'supra';
    const isHighFlameCar = isHyperCar || isTurboJdm || activeCarId === 'm8';
    if (physicsState.justShifted) {
      exhaustFlashTimer = isHyperCar ? 0.17 : isTurboJdm ? 0.155 : activeCarId === 'm8' ? 0.13 : 0.075;
    } else if (physicsState.justDownshifted && (isHighFlameCar || physicsState.rpm > 0.72)) {
      exhaustFlashTimer = isHyperCar ? 0.145 : isTurboJdm ? 0.13 : activeCarId === 'm8' ? 0.11 : 0.065;
    } else if ((isHyperCar || isTurboJdm) && physicsState.justLiftedOff) {
      exhaustFlashTimer = isHyperCar ? 0.23 : 0.19;
    }

    if (exhaustFlashTimer > 0) {
      exhaustFlashTimer -= dt;
      const flicker = (isHyperCar || isTurboJdm) && exhaustFlashTimer > 0.04 ? Math.random() > 0.22 : true;
      const showFlame = exhaustFlashTimer > 0 && flicker;
      playerCar.flameL.visible = showFlame;
      playerCar.flameR.visible = showFlame;
      const sc = isHyperCar ? 0.88 + Math.random() * 0.88 : isTurboJdm ? 0.82 + Math.random() * 0.78 : 0.76 + Math.random() * 0.55;
      playerCar.flameL.scale.set(1, 1, sc);
      playerCar.flameR.scale.set(1, 1, sc);
    }

    // Guardrail scrape sparks
    if (physicsState.scrapeIntensity > 0.1) {
      emitSparks(
        physicsState.x + physicsState.scrapeSide * 0.96,
        0.48,
        0.2,
        physicsState.scrapeSide,
        4
      );
      addCameraShake(physicsState.scrapeIntensity * 0.22);
    }

    // Update pooled sparks
    for (let i = 0; i < SPARK_COUNT; i++) {
      const sp = sparks[i];
      if (!sp.active) continue;
      sp.life -= dt;
      if (sp.life <= 0) {
        sp.active = false;
        sp.mesh.visible = false;
        continue;
      }
      sp.vy -= 14 * dt;
      sp.mesh.position.x += sp.vx * dt;
      sp.mesh.position.y = Math.max(0.05, sp.mesh.position.y + sp.vy * dt);
      sp.mesh.position.z += sp.vz * dt;
    }

    // High-speed translucent wind streaks (fade in above 180 km/h)
    const streakAlpha = Math.max(0, Math.min(0.22, ((physicsState.speedKmh - 175) / 150) * 0.22));
    streakMat.opacity = streakAlpha;
    if (streakAlpha > 0.01) {
      const dz = speed * 1.35 * dt;
      const sMaxZ = rearViewActive ? 64 : 8;
      const sMinZ = sMaxZ - 72;
      for (let i = 0; i < STREAK_COUNT; i++) {
        const s = streaks[i];
        s.visible = true;
        s.position.z += dz;
        if (s.position.z > sMaxZ) {
          s.position.z -= 72;
        } else if (s.position.z < sMinZ) {
          s.position.z += 72;
        }
      }
    } else {
      for (let i = 0; i < STREAK_COUNT; i++) {
        streaks[i].visible = false;
      }
    }

    // 6. Camera modes & dynamic speed FOV (strictly using pre-allocated vectors)
    const mode = CAMERA_MODES[cameraModeIdx];
    const isDriverPov = mode === 'DRIVER' && !rearViewActive;
    syncPlayerGlassForCamera(playerCar, isDriverPov);

    // Update articulated 3D driver forearms & live cockpit Curved Display only in Driver POV
    if (isDriverPov) {
      if (playerCar.driverHands) {
        playerCar.driverHands.update();
      }
      if (playerCar.cockpitDisplay) {
        playerCar.cockpitDisplay.update(physicsState, performance.now());
      }
    }

    const desiredNear = isDriverPov ? 0.06 : 0.15;
    if (camera.near !== desiredNear) {
      camera.near = desiredNear;
    }

    const speedRatio = Math.min(1, Math.max(0, physicsState.speed) / 88);
    // Aspect-aware vertical FOV damping: wide cinematic ~110-121deg horizontal FOV on 20:9 phones
    // and ~102-116deg on 16:9 desktops without extreme fisheye distortion!
    const aspectDamp = Math.max(0.89, Math.min(1.0, 1.78 / Math.max(1.3, camera.aspect)));

    camShake = Math.max(0, camShake - dt * 2.6);
    const shakeAmp = camShake * camShake * 0.28 + speedRatio * speedRatio * 0.014;
    const shakeX = (Math.random() - 0.5) * 2 * shakeAmp;
    const shakeY = (Math.random() - 0.5) * 2 * shakeAmp * 0.7;

    if (rearViewActive) {
      // Rear POV (Hold V): tracks curved/hilly road smoothly behind you!
      if (mode === 'CHASE') {
        playerCar.root.visible = true;
        camCurrentX += (physicsState.x * 0.88 - camCurrentX) * Math.min(1, 10 * dt);
        projectHighwayPoint(camCurrentX, 2.44 - speedRatio * 0.10, 5.85 + speedRatio * 0.45, _hProj);
        projectHighwayPoint(physicsState.x * 0.94, 1.04, -34, _hProj2);
        _camPos.set(_hProj.x + shakeX, _hProj.y + shakeY, _hProj.z);
        _camLook.set(_hProj2.x, _hProj2.y, _hProj2.z);
        const targetFov = (69 + speedRatio * 14) * aspectDamp;
        camera.fov += (targetFov - camera.fov) * Math.min(1, 8 * dt);
      } else if (mode === 'DRIVER') {
        playerCar.root.visible = true;
        camCurrentX = physicsState.x;
        const deckY = playerCar.dims ? Math.max(1.24, playerCar.dims.y * 0.96) : 1.32;
        projectHighwayPoint(physicsState.x, deckY - 0.26, -38, _hProj2);
        _camPos.set(physicsState.x + shakeX * 0.3, deckY - 1.38 * Math.sin(roadPitch) + shakeY * 0.3, 1.38);
        _camLook.set(_hProj2.x + physicsState.yawVisual * 8, _hProj2.y, _hProj2.z);
        const targetFov = (70 + speedRatio * 10) * aspectDamp;
        camera.fov += (targetFov - camera.fov) * Math.min(1, 8 * dt);
      } else if (mode === 'HOOD') {
        playerCar.root.visible = true;
        camCurrentX = physicsState.x;
        const hoodY = playerCar.dims ? Math.max(1.32, playerCar.dims.y * 1.0) : 1.38;
        projectHighwayPoint(physicsState.x, hoodY - 0.30, -40, _hProj2);
        _camPos.set(physicsState.x + shakeX * 0.4, hoodY - 0.95 * Math.sin(roadPitch) + shakeY * 0.4, 0.95);
        _camLook.set(_hProj2.x + physicsState.yawVisual * 10, _hProj2.y, _hProj2.z);
        const targetFov = (68 + speedRatio * 14) * aspectDamp;
        camera.fov += (targetFov - camera.fov) * Math.min(1, 8 * dt);
      } else {
        playerCar.root.visible = false;
        camCurrentX = physicsState.x;
        projectHighwayPoint(physicsState.x, 0.72, -42, _hProj2);
        _camPos.set(physicsState.x + shakeX * 0.4, 0.68 - 2.25 * Math.sin(roadPitch) + shakeY * 0.4, 2.25);
        _camLook.set(_hProj2.x + physicsState.yawVisual * 10, _hProj2.y, _hProj2.z);
        const targetFov = (70 + speedRatio * 14) * aspectDamp;
        camera.fov += (targetFov - camera.fov) * Math.min(1, 8 * dt);
      }
    } else if (mode === 'CHASE') {
      // Lower, wider motorsport Chase POV with clear sightlines down the highway & panoramic side views!
      playerCar.root.visible = true;
      camCurrentX += (physicsState.x * 0.88 - camCurrentX) * Math.min(1, 9.5 * dt);
      projectHighwayPoint(camCurrentX, 2.48 - speedRatio * 0.12, -(5.75 + speedRatio * 0.48), _hProj);
      projectHighwayPoint(physicsState.x * 0.94 - physicsState.slipAngle * 2.0, 1.06, 34, _hProj2);
      _camPos.set(_hProj.x + shakeX, _hProj.y + shakeY, _hProj.z);
      _camLook.set(_hProj2.x, _hProj2.y, _hProj2.z);
      const targetFov = (69 + speedRatio * 15) * aspectDamp;
      camera.fov += (targetFov - camera.fov) * Math.min(1, 7 * dt);
    } else if (isDriverPov) {
      // First-person interior Driver Seat POV (supports live user seat position, pitch & FOV offsets!)
      playerCar.root.visible = true;
      camCurrentX = physicsState.x;
      const eye = playerCar.driverEye || [-0.36, 1.04, 0.08];
      const yaw = physicsState.yawVisual;
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const headLeanX = Math.max(-0.028, Math.min(0.028, -physicsState.vx * 0.0022));
      const lx = eye[0] + seatOffset.x + headLeanX;
      const lz = eye[2] + seatOffset.z;
      const ly = eye[1] + seatOffset.y + engineVib - (physicsState.pitch + roadPitch) * lz + shakeY * 0.14;
      const wx = physicsState.x + lx * cosY + lz * sinY;
      const wz = -lx * sinY + lz * cosY;
      _camPos.set(wx + shakeX * 0.14, ly, wz);
      const seatLookDy = Math.tan((seatOffset.pitchDeg * Math.PI) / 180) * 40;
      projectHighwayPoint(physicsState.x + lx, eye[1] + seatOffset.y - 0.06 + seatLookDy, 40, _hProj2);
      const lookYaw = yaw - physicsState.steerAngle * 0.055;
      _camLook.set(
        _hProj2.x - Math.sin(lookYaw) * 14,
        _hProj2.y + physicsState.pitch * 5.0,
        _hProj2.z
      );
      const targetFov = Math.max(50, Math.min(92, (70 + speedRatio * 10 + seatOffset.fovOffset) * aspectDamp));
      camera.fov += (targetFov - camera.fov) * Math.min(1, 8 * dt);
    } else if (mode === 'HOOD') {
      playerCar.root.visible = true;
      camCurrentX = physicsState.x;
      const hoodY = playerCar.dims ? Math.max(1.28, playerCar.dims.y * 0.96) : 1.34;
      projectHighwayPoint(physicsState.x, hoodY - 0.34, 42, _hProj2);
      _camPos.set(physicsState.x + shakeX * 0.45, hoodY + 0.32 * Math.sin(roadPitch) + shakeY * 0.45, -0.32);
      _camLook.set(_hProj2.x - physicsState.yawVisual * 12, _hProj2.y, _hProj2.z);
      const targetFov = (68 + speedRatio * 14) * aspectDamp;
      camera.fov += (targetFov - camera.fov) * Math.min(1, 8 * dt);
    } else {
      // BUMPER
      playerCar.root.visible = false;
      camCurrentX = physicsState.x;
      projectHighwayPoint(physicsState.x, 0.72, 44, _hProj2);
      _camPos.set(physicsState.x + shakeX * 0.4, 0.62 + 2.15 * Math.sin(roadPitch) + shakeY * 0.4, -2.15);
      _camLook.set(_hProj2.x - physicsState.yawVisual * 12, _hProj2.y, _hProj2.z);
      const targetFov = (70 + speedRatio * 14) * aspectDamp;
      camera.fov += (targetFov - camera.fov) * Math.min(1, 8 * dt);
    }

    camera.position.copy(_camPos);
    camera.lookAt(_camLook);

    // Subtle banking roll into aggressive weaves & sweeping highway curves
    const curveRoll = Math.max(-0.036, Math.min(0.036, (physicsState.roadCurvature || 0) * speed * 0.32));
    const baseBank = (isDriverPov ? physicsState.roll * 0.42 : -physicsState.vx * 0.0045) + curveRoll;
    const targetBank = rearViewActive ? -baseBank : baseBank;
    camCurrentRoll += (targetBank - camCurrentRoll) * Math.min(1, 8 * dt);
    camera.rotation.z += camCurrentRoll;
    if (Math.abs(camera.fov - lastCamFov) > 0.01 || camera.near !== lastCamNear) {
      lastCamFov = camera.fov;
      lastCamNear = camera.near;
      camera.updateProjectionMatrix();
    }

    // Subtle low-mounted cabin bounce light ONLY in Driver POV (keeps Night headliner dark & moody!)
    if (isDriverPov) {
      const eye = playerCar.driverEye || [-0.36, 1.04, 0.08];
      cockpitLight.position.set(physicsState.x + eye[0] * 0.4, eye[1] - 0.16, -0.04);
      cockpitLight.intensity = envMode === 'day' ? 0.12 : 0.46;
    } else if (cockpitLight.intensity !== 0) {
      cockpitLight.intensity = 0;
    }

    // Drive speed-reactive cinematic vignette & subtle edge dispersion above 175 km/h
    if (cinematicPass) {
      cinematicPass.uniforms.uSpeedFactor.value = Math.max(
        0,
        Math.min(1, (physicsState.speedKmh - 175) / 260)
      );
    }

    if (composer) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
  }

  return {
    scene,
    camera,
    renderer,
    setCar,
    setEnvironment,
    getEnvironment,
    preloadAllPlayerCars,
    warmUpObject,
    getModelLoadState,
    cycleBeamMode,
    getBeamMode,
    update,
    renderCurrent,
    resize: () => handleResize(true),
    emitSparks,
    addCameraShake,
    cycleCameraMode,
    setCameraMode,
    getCameraMode,
    setSeatOffset,
    getSeatOffset,
    laneCount: LANE_COUNT,
  };
}
