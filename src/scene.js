import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import {
  LANE_COUNT,
  ROAD_HALF_WIDTH,
  GUARDRAIL_X,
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

export const CAMERA_MODES = Object.freeze(['CHASE', 'DRIVER', 'HOOD', 'BUMPER']);
export const BEAM_MODES = Object.freeze(['LOW', 'HIGH', 'STROBE']);
export const ENV_MODES = Object.freeze(['night', 'day', 'rain']);

// Staging Area / Rest Stop (PA) world-distance layout (shared with physics.js)
const STAGING_BACK_W = -12;
const STAGING_OPEN_W = 48;
const STAGING_MERGE_END_W = 165;
const STAGING_OUTER_X = 24.5;

// Pre-allocated camera & instancing working objects (zero per-frame allocations)
const _camPos = new THREE.Vector3();
const _camLook = new THREE.Vector3();
const _instMatrix = new THREE.Matrix4();
const _instPos = new THREE.Vector3();
const _instQuat = new THREE.Quaternion();
const _instScale = new THREE.Vector3(1, 1, 1);
const _zeroScale = new THREE.Vector3(0, 0, 0);

function createAsphaltTexture(maxAnisotropy) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');

  // Deep wet night asphalt base
  ctx.fillStyle = '#11141d';
  ctx.fillRect(0, 0, 512, 1024);

  // Subtle asphalt grain
  for (let i = 0; i < 16000; i++) {
    const x = (i * 73) % 512;
    const y = ((i * 197) + Math.floor(i / 512) * 31) % 1024;
    const shade = 14 + ((i * 29) % 18);
    ctx.fillStyle = `rgb(${shade},${shade + 3},${shade + 9})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle dark tire-wear tracks in each of the 4 lanes
  const roadW = ROAD_HALF_WIDTH * 2; // 18.4m
  const pxPerM = 512 / roadW;
  const laneCentersM = [-5.55, -1.85, 1.85, 5.55];
  ctx.fillStyle = 'rgba(4, 6, 12, 0.34)';
  for (let i = 0; i < laneCentersM.length; i++) {
    const cx = (laneCentersM[i] + ROAD_HALF_WIDTH) * pxPerM;
    ctx.fillRect(cx - 28, 0, 14, 1024);
    ctx.fillRect(cx + 14, 0, 14, 1024);
  }

  // Solid outer lane boundary lines (shoulder edges at Ã‚Â±7.4m)
  const leftEdgePx = (-7.4 + ROAD_HALF_WIDTH) * pxPerM;
  const rightEdgePx = (7.4 + ROAD_HALF_WIDTH) * pxPerM;

  ctx.fillStyle = 'rgba(235, 242, 255, 0.88)';
  ctx.fillRect(leftEdgePx - 3, 0, 6, 1024);
  ctx.fillRect(rightEdgePx - 3, 0, 6, 1024);

  // Subtle crimson/amber shoulder safety rumble accents
  ctx.fillStyle = 'rgba(255, 38, 68, 0.45)';
  for (let y = 0; y < 1024; y += 64) {
    ctx.fillRect(leftEdgePx - 14, y, 6, 26);
    ctx.fillRect(rightEdgePx + 8, y, 6, 26);
  }

  // Dashed lane divider lines at x = -3.7, 0, +3.7
  const dividersM = [-3.7, 0, 3.7];
  for (let d = 0; d < dividersM.length; d++) {
    const xPx = (dividersM[d] + ROAD_HALF_WIDTH) * pxPerM;
    ctx.fillStyle = d === 1 ? 'rgba(255, 210, 120, 0.86)' : 'rgba(230, 238, 255, 0.82)';
    for (let y = 24; y < 1024; y += 128) {
      ctx.fillRect(xPx - 2.5, y, 5, 62);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 16); // 340m road / 16 ≈ 21.25m per texture repeat
  tex.anisotropy = Math.min(8, maxAnisotropy || 1);
  tex.colorSpace = THREE.SRGBColorSpace;

  // Companion Wet-Asphalt Roughness Map (glossy damp tire tracks & rain puddles vs dry grainy shoulders!)
  const rCanvas = document.createElement('canvas');
  rCanvas.width = 512;
  rCanvas.height = 1024;
  const rCtx = rCanvas.getContext('2d');
  rCtx.fillStyle = '#929292'; // Damp dark highway base (~0.57 roughness)
  rCtx.fillRect(0, 0, 512, 1024);

  // Subtle asphalt aggregate micro-roughness noise
  for (let i = 0; i < 12000; i++) {
    const x = (i * 89) % 512;
    const y = ((i * 211) + Math.floor(i / 512) * 37) % 1024;
    const shade = 115 + ((i * 31) % 75);
    rCtx.fillStyle = `rgb(${shade},${shade},${shade})`;
    rCtx.fillRect(x, y, 2, 2);
  }

  // Glossy wet wheel-track reflection bands down every lane (refined satin-wet sheen without blown-out blobs)
  for (let i = 0; i < laneCentersM.length; i++) {
    const cx = (laneCentersM[i] + ROAD_HALF_WIDTH) * pxPerM;
    const trackGrad = rCtx.createLinearGradient(cx - 42, 0, cx + 42, 0);
    trackGrad.addColorStop(0.0, 'rgba(72,72,72,0)');
    trackGrad.addColorStop(0.25, 'rgba(72,72,72,0.75)');
    trackGrad.addColorStop(0.5, 'rgba(98,98,98,0.45)');
    trackGrad.addColorStop(0.75, 'rgba(72,72,72,0.75)');
    trackGrad.addColorStop(1.0, 'rgba(72,72,72,0)');
    rCtx.fillStyle = trackGrad;
    rCtx.fillRect(cx - 42, 0, 84, 1024);
  }

  // Organic rain-slick reflection puddles scattered down the expressway
  for (let p = 0; p < 22; p++) {
    const px = 64 + ((p * 137) % 384);
    const py = ((p * 263) % 980) + 22;
    const rx = 28 + ((p * 29) % 44);
    const ry = 70 + ((p * 53) % 110);
    rCtx.save();
    rCtx.translate(px, py);
    rCtx.scale(rx, ry);
    const pg = rCtx.createRadialGradient(0, 0, 0.1, 0, 0, 1);
    pg.addColorStop(0, 'rgba(58, 58, 58, 0.80)');
    pg.addColorStop(0.65, 'rgba(78, 78, 78, 0.42)');
    pg.addColorStop(1, 'rgba(115, 115, 115, 0)');
    rCtx.fillStyle = pg;
    rCtx.beginPath();
    rCtx.arc(0, 0, 1, 0, Math.PI * 2);
    rCtx.fill();
    rCtx.restore();
  }

  // Rougher matte outer emergency shoulders
  rCtx.fillStyle = 'rgba(218, 218, 218, 0.65)';
  rCtx.fillRect(0, 0, leftEdgePx - 8, 1024);
  rCtx.fillRect(rightEdgePx + 8, 0, 512 - (rightEdgePx + 8), 1024);

  const roughTex = new THREE.CanvasTexture(rCanvas);
  roughTex.wrapS = THREE.RepeatWrapping;
  roughTex.wrapT = THREE.RepeatWrapping;
  roughTex.repeat.set(1, 16);
  roughTex.anisotropy = Math.min(8, maxAnisotropy || 1);

  return { map: tex, roughnessMap: roughTex };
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
// Each style outputs a daylight/albedo map + night-lit emissiveMap so buildings look crisp in Day, Night, and Rain!
function createArchitecturalFacadeTextures(style) {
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

  const isGlass = style === 'glass';
  // Base structural facade tone
  dCtx.fillStyle = isGlass ? '#233247' : '#4a505c';
  dCtx.fillRect(0, 0, w, h);

  // Subtle vertical structural concrete/steel pilasters
  const cols = isGlass ? 16 : 12;
  const colW = w / cols;
  const floorH = isGlass ? 26 : 30;
  const floors = Math.floor(h / floorH);

  // Subtle vertical panel gradient variation across bays
  for (let c = 0; c < cols; c++) {
    const shade = isGlass ? (c % 2 === 0 ? '#1d2b3e' : '#25374e') : (c % 3 === 0 ? '#525866' : '#454b57');
    dCtx.fillStyle = shade;
    dCtx.fillRect(c * colW, 0, colW, h);
  }

  const warmLit = ['#ffe2ad', '#ffd289', '#fff0cf', '#ffc778'];
  const coolLit = ['#c4ecff', '#e4f6ff', '#9cd8ff', '#d4e8ff'];

  for (let f = 0; f < floors; f++) {
    const fy = f * floorH;
    // Mechanical louver floor every ~14 floors for authentic skyscraper realism
    const isMechFloor = f > 2 && f % 14 === 0;

    // Horizontal concrete / aluminum spandrel slab
    dCtx.fillStyle = isGlass ? '#18212f' : '#5e6573';
    dCtx.fillRect(0, fy, w, isGlass ? 7 : 10);
    dCtx.fillStyle = isGlass ? 'rgba(170, 210, 250, 0.14)' : 'rgba(255, 255, 255, 0.08)';
    dCtx.fillRect(0, fy, w, 2);

    if (isMechFloor) {
      dCtx.fillStyle = '#1b202b';
      dCtx.fillRect(0, fy + 6, w, floorH - 6);
      dCtx.fillStyle = '#2d3545';
      for (let ly = fy + 9; ly < fy + floorH - 2; ly += 4) {
        dCtx.fillRect(4, ly, w - 8, 2);
      }
      continue;
    }

    // Coherent office-suite floor occupancy (suites span 2-4 bays instead of random 1px noise!)
    const floorSeed = ((f * 73 + (isGlass ? 17 : 53)) ^ (f * 19)) & 255;
    const floorLitProb = floorSeed > 95 ? 0.56 : 0.16;

    for (let c = 0; c < cols; c++) {
      const suite = Math.floor(c / 2);
      const hash = ((f * 41 + suite * 29 + (isGlass ? 11 : 71)) ^ (f * suite * 7 + c * 13)) & 255;
      const wx = c * colW + (isGlass ? 2.5 : 4.5);
      const wy = fy + (isGlass ? 8 : 11);
      const ww = colW - (isGlass ? 5 : 9);
      const wh = floorH - (isGlass ? 10 : 14);

      // Glass reflection pane (daytime sky-tinted architectural glazing)
      const skyTint = 52 + (hash % 30);
      dCtx.fillStyle = isGlass
        ? `rgb(${skyTint - 8}, ${skyTint + 14}, ${skyTint + 38})`
        : `rgb(${skyTint - 14}, ${skyTint - 2}, ${skyTint + 14})`;
      dCtx.fillRect(wx, wy, ww, wh);

      // Subtle diagonal glass specular reflection streak on upper window half
      dCtx.fillStyle = isGlass ? 'rgba(210, 236, 255, 0.20)' : 'rgba(190, 215, 240, 0.12)';
      dCtx.fillRect(wx + 1, wy + 1, ww - 2, Math.max(2, wh * 0.42));

      // Interior blinds / room depth shadow
      if ((hash & 7) < 3) {
        dCtx.fillStyle = 'rgba(12, 18, 28, 0.34)';
        dCtx.fillRect(wx, wy, ww, wh * 0.55);
      }

      // Illuminated interior window in emissiveMap (shines at Night & Rain, turned off in Day!)
      const isLit = (hash / 255) < floorLitProb && ((hash * 17) & 15) > 2;
      if (isLit) {
        const useWarm = isGlass ? (hash & 3) === 0 : (hash & 3) !== 0;
        const pal = useWarm ? warmLit : coolLit;
        const col = pal[hash % pal.length];
        const alpha = 0.52 + ((hash % 45) / 100);
        eCtx.fillStyle = col;
        eCtx.globalAlpha = alpha;
        // Slight interior ceiling glow gradient (brighter near upper ceiling fixture)
        eCtx.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
        eCtx.fillStyle = 'rgba(255, 255, 255, 0.35)';
        eCtx.fillRect(wx + 1, wy + 1, ww - 2, Math.max(2, wh * 0.32));
        eCtx.globalAlpha = 1;
      }
    }

    // Crisp mullions between glass bays
    dCtx.fillStyle = isGlass ? '#141c28' : '#3a404c';
    for (let c = 0; c <= cols; c++) {
      dCtx.fillRect(c * colW - 1, fy, 2, floorH);
    }
  }

  const map = new THREE.CanvasTexture(diffCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;

  const emissiveMap = new THREE.CanvasTexture(emCanvas);
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  return { map, emissiveMap };
}

function createSkyBackdropTexture(mode) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 512);

  if (mode === 'day') {
    g.addColorStop(0.0, '#1c5eb5');
    g.addColorStop(0.32, '#4a93db');
    g.addColorStop(0.62, '#9ec9ed');
    g.addColorStop(0.82, '#cde3f6');
    g.addColorStop(1.0, '#b9d4ea');
  } else if (mode === 'rain') {
    g.addColorStop(0.0, '#070d19');
    g.addColorStop(0.38, '#101b2e');
    g.addColorStop(0.70, '#1b2b42');
    g.addColorStop(0.88, '#19263a');
    g.addColorStop(1.0, '#0b1322');
  } else {
    g.addColorStop(0.0, '#030612');
    g.addColorStop(0.38, '#081028');
    g.addColorStop(0.70, '#161b3c');
    g.addColorStop(0.86, '#2b1940');
    g.addColorStop(1.0, '#080c1c');
  }

  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 512);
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
    opacity: 0.68,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const hlSpriteL = new THREE.Sprite(hlSpriteMat);
  hlSpriteL.position.set(-w * 0.34, 0.62, -halfL - 0.06);
  hlSpriteL.scale.set(0.88, 0.48, 1);
  const hlSpriteR = new THREE.Sprite(hlSpriteMat);
  hlSpriteR.position.set(w * 0.34, 0.62, -halfL - 0.06);
  hlSpriteR.scale.set(0.88, 0.48, 1);
  bodyGroup.add(hlSpriteL, hlSpriteR);

  const beamMat = new THREE.MeshBasicMaterial({
    map: getDualHeadlightBeamTexture(),
    color: 0xd4f1ff,
    transparent: true,
    opacity: 0.32,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const headlightBeam = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 28), beamMat);
  headlightBeam.rotation.x = -Math.PI / 2;
  headlightBeam.position.set(0, 0.032, -16.0);
  root.add(headlightBeam);

  const headlightSpot = new THREE.SpotLight(0xe4f5ff, 56, 72, Math.PI * 0.28, 0.65, 1.3);
  headlightSpot.position.set(0, 0.78, -halfL + 0.1);
  headlightSpot.target.position.set(0, 0.15, -30);
  root.add(headlightSpot, headlightSpot.target);

  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(w * 0.86, 0.08, 0.07), tailLightMat);
  tailBar.position.set(0, 0.72, halfL);
  const brakeGeo = new THREE.BoxGeometry(0.46, 0.12, 0.08);
  const brakeL = new THREE.Mesh(brakeGeo, brakeLightMat);
  brakeL.position.set(-w * 0.32, 0.72, halfL + 0.01);
  const brakeR = new THREE.Mesh(brakeGeo, brakeLightMat);
  brakeR.position.set(w * 0.32, 0.72, halfL + 0.01);
  bodyGroup.add(tailBar, brakeL, brakeR);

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

export function createScene(canvas, options = {}) {
  const { onModelLoadState = null } = options;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    alpha: false,
  });
  // Cap DPR at 1.5x for silky 60-144 FPS on 1440p/4K laptops while staying razor crisp with MSAA
  const maxDpr = 1.5;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.24;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050814);
  scene.fog = new THREE.FogExp2(0x060a19, 0.0046);

  // Cached PMREM EnvMaps per environment mode (night built immediately; day & rain lazy-built on first use)
  const nightEnvMap = createNightHighwayEnvMap(renderer);
  const envMapCache = {
    night: nightEnvMap,
    day: null,
    rain: null,
  };
  if (nightEnvMap) {
    scene.environment = nightEnvMap;
    scene.environmentIntensity = 1.25;
  }

  const camera = new THREE.PerspectiveCamera(
    64,
    window.innerWidth / Math.max(1, window.innerHeight),
    0.15,
    460
  );

  // Selective HDR Bloom Post-Processing Pipeline (2x MSAA HalfFloat + Half-Res Bloom cuts GPU cost ~70%!)
  let composer = null;
  let bloomPass = null;
  try {
    const dpr = renderer.getPixelRatio();
    const rtW = Math.max(2, Math.floor(window.innerWidth * dpr));
    const rtH = Math.max(2, Math.floor(window.innerHeight * dpr));
    const renderTarget = new THREE.WebGLRenderTarget(rtW, rtH, {
      type: THREE.HalfFloatType,
      samples: renderer.capabilities.isWebGL2 ? 2 : 0,
    });
    composer = new EffectComposer(renderer, renderTarget);
    composer.setPixelRatio(dpr);
    composer.setSize(window.innerWidth, window.innerHeight);
    composer.addPass(new RenderPass(scene, camera));
    bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(2, Math.floor(window.innerWidth * 0.5)), Math.max(2, Math.floor(window.innerHeight * 0.5))),
      0.34, // refined cinematic glow without blowing out glossy paint/chrome
      0.36, // tight realistic optical halation radius
      1.08  // strict HDR threshold: only true emissive lights, flames & streetlamps bloom!
    );
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());
  } catch {
    composer = null;
    bloomPass = null;
  }

  // Ambient & Sky/Moon/Sun hemisphere light
  const hemiLight = new THREE.HemisphereLight(0x6386cc, 0x12182b, 1.05);
  scene.add(hemiLight);

  // Key directional sun / moonlight casting crisp soft shadow under player car
  const moonDir = new THREE.DirectionalLight(0xaac8ff, 1.35);
  moonDir.position.set(-10, 22, 12);
  moonDir.castShadow = true;
  moonDir.shadow.mapSize.set(1024, 1024);
  moonDir.shadow.bias = -0.0005;
  moonDir.shadow.normalBias = 0.025;
  moonDir.shadow.camera.left = -6.5;
  moonDir.shadow.camera.right = 6.5;
  moonDir.shadow.camera.top = 7.5;
  moonDir.shadow.camera.bottom = -7.5;
  moonDir.shadow.camera.near = 4;
  moonDir.shadow.camera.far = 48;
  scene.add(moonDir);
  scene.add(moonDir.target);

  // Subtle rear-quarter rim fill so Chase-cam rear curves, carbon diffusers & badges gleam crisply
  const chaseRimDir = new THREE.DirectionalLight(0x88b4ff, 0.82);
  chaseRimDir.position.set(8, 7, 16);
  scene.add(chaseRimDir);

  // Pooled overhead moving streetlights (3 real PointLights for liquid specular hood/roof reflections!)
  const dynamicLightA = new THREE.PointLight(0xffba70, 38, 52, 1.45);
  dynamicLightA.position.set(0, 8.6, -12);
  scene.add(dynamicLightA);

  const dynamicLightB = new THREE.PointLight(0x88dbff, 34, 52, 1.45);
  dynamicLightB.position.set(0, 8.6, -44);
  scene.add(dynamicLightB);

  const dynamicLightC = new THREE.PointLight(0xffc27d, 30, 44, 1.45);
  dynamicLightC.position.set(0, 8.6, 16);
  scene.add(dynamicLightC);

  // Shared procedural textures
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const asphaltBundle = createAsphaltTexture(maxAniso);
  const asphaltTex = asphaltBundle.map;
  const asphaltRoughTex = asphaltBundle.roughnessMap;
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
  const glassFacadeTex = createArchitecturalFacadeTextures('glass');
  const concreteFacadeTex = createArchitecturalFacadeTextures('concrete');
  const signTex = createHighwaySignTexture();
  const stagingPadTex = createStagingPadTexture(maxAniso);
  const stagingSignTex = createStagingSignTexture();
  const skyTextures = {
    night: createSkyBackdropTexture('night'),
    day: createSkyBackdropTexture('day'),
    rain: createSkyBackdropTexture('rain'),
  };

  // Smooth sky gradient dome around the expressway (follows horizon cleanly in Day / Night / Rain!)
  const skyDomeMat = new THREE.MeshBasicMaterial({
    map: skyTextures.night,
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
  });
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(410, 24, 14), skyDomeMat);
  skyDome.position.set(0, 10, -40);
  scene.add(skyDome);

  // ---- Endless Wet Reflective Night / Sunlit Day / Soaked Rain Asphalt Highway ----
  const ROAD_LENGTH = 340;
  const roadMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: asphaltTex,
    roughnessMap: asphaltRoughTex,
    roughness: 0.96,
    metalness: 0.16,
    envMapIntensity: 1.15,
  });
  const roadMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(ROAD_HALF_WIDTH * 2, ROAD_LENGTH),
    roadMat
  );
  roadMesh.rotation.x = -Math.PI / 2;
  roadMesh.position.set(0, 0, -130);
  roadMesh.receiveShadow = true;
  scene.add(roadMesh);

  // Outer urban terrain ground outside highway
  const groundMat = new THREE.MeshBasicMaterial({ color: 0x050711 });
  const groundMesh = new THREE.Mesh(new THREE.PlaneGeometry(420, ROAD_LENGTH + 80), groundMat);
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.position.set(0, -0.08, -140);
  scene.add(groundMesh);

  // ---- Continuous Left Guardrail + Split Right Guardrail (Real Opening at Staging Area Merge Ramp!) ----
  const barrierMat = new THREE.MeshStandardMaterial({
    color: 0x262d3d,
    roughness: 0.72,
    metalness: 0.22,
  });
  const railMetalMat = new THREE.MeshStandardMaterial({
    color: 0x7b89a6,
    roughness: 0.35,
    metalness: 0.78,
  });

  const leftBarrier = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.65, ROAD_LENGTH), barrierMat);
  leftBarrier.position.set(-(GUARDRAIL_X + 0.25), 0.32, -130);
  scene.add(leftBarrier);
  const leftRail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, ROAD_LENGTH), railMetalMat);
  leftRail.position.set(-(GUARDRAIL_X - 0.02), 0.74, -130);
  scene.add(leftRail);

  // Unit-length right barrier/rail segments scaled dynamically around [STAGING_OPEN_W, STAGING_MERGE_END_W]
  const unitBarrierGeo = new THREE.BoxGeometry(0.45, 0.65, 1);
  const unitRailGeo = new THREE.BoxGeometry(0.14, 0.24, 1);
  const rightBarrierPre = new THREE.Mesh(unitBarrierGeo, barrierMat);
  const rightRailPre = new THREE.Mesh(unitRailGeo, railMetalMat);
  const rightBarrierPost = new THREE.Mesh(unitBarrierGeo, barrierMat);
  const rightRailPost = new THREE.Mesh(unitRailGeo, railMetalMat);
  scene.add(rightBarrierPre, rightRailPre, rightBarrierPost, rightRailPost);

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

  // ---- GPU-Instanced Streetlights (5 draw calls total instead of 110!) ----
  const LIGHT_COUNT = 11;
  const LIGHT_SPACING = 32;
  const LIGHT_LOOP = LIGHT_COUNT * LIGHT_SPACING;
  const poleMat = new THREE.MeshStandardMaterial({
    color: 0x202736,
    roughness: 0.45,
    metalness: 0.72,
  });
  const lampHeadMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 1.55, 1.15), toneMapped: false });
  const poolMat = new THREE.MeshBasicMaterial({
    map: glowTexWarm,
    color: 0xffbd75,
    transparent: true,
    opacity: 0.16,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const poleGeo = new THREE.CylinderGeometry(0.11, 0.15, 9.2, 6);
  const armGeo = new THREE.BoxGeometry(3.2, 0.14, 0.16);
  const headGeo = new THREE.BoxGeometry(0.85, 0.12, 0.34);
  const lightPoolGeo = new THREE.PlaneGeometry(8.5, 14.5);
  lightPoolGeo.rotateX(-Math.PI / 2);

  const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, LIGHT_COUNT * 2);
  const armInst = new THREE.InstancedMesh(armGeo, poleMat, LIGHT_COUNT * 2);
  const headInst = new THREE.InstancedMesh(headGeo, lampHeadMat, LIGHT_COUNT * 2);
  const poolInst = new THREE.InstancedMesh(lightPoolGeo, poolMat, LIGHT_COUNT * 2);
  poleInst.frustumCulled = false;
  armInst.frustumCulled = false;
  headInst.frustumCulled = false;
  poolInst.frustumCulled = false;
  scene.add(poleInst, armInst, headInst, poolInst);

  // Single Points draw call for all 22 overhead streetlamp optical glow halos
  const lampHaloPositions = new Float32Array(LIGHT_COUNT * 2 * 3);
  const lampHaloGeo = new THREE.BufferGeometry();
  lampHaloGeo.setAttribute('position', new THREE.BufferAttribute(lampHaloPositions, 3));
  const lampHaloMat = new THREE.PointsMaterial({
    map: glowTexWarm,
    color: 0xffcc88,
    size: 4.2,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.62,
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
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(stagingPadW + 0.6, 0.9, 0.55), barrierMat);
  backWall.position.set(ROAD_HALF_WIDTH + stagingPadW * 0.5, 0.45, -STAGING_BACK_W);
  stagingGroup.add(backWall);

  const outerPadWall = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.9, stagingPadLen), barrierMat);
  outerPadWall.position.set(STAGING_OUTER_X + 0.22, 0.45, -(STAGING_BACK_W + stagingPadLen * 0.5));
  stagingGroup.add(outerPadWall);

  const taperDx = GUARDRAIL_X - STAGING_OUTER_X; // -15.55m
  const taperDz = -rampLen; // -117m
  const taperLen = Math.hypot(taperDx, taperDz);
  const taperYaw = Math.atan2(-taperDx, -taperDz);
  const taperWall = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.76, taperLen), barrierMat);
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

  // ---- Realistic Scrolling Multi-Tier Metropolitan City Skyline (GPU-Instanced, ~7 draw calls!) ----
  const CITY_LOOP = 480;
  const FLANK_COUNT = 52; // 26 left + 26 right scrolling skyscrapers
  const HORIZON_COUNT = 18;
  const TOTAL_TOWERS = FLANK_COUNT + HORIZON_COUNT;

  const glassTowerMat = new THREE.MeshStandardMaterial({
    color: 0xb8cde4,
    map: glassFacadeTex.map,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: glassFacadeTex.emissiveMap,
    emissiveIntensity: 1.15,
    roughness: 0.22,
    metalness: 0.62,
    envMapIntensity: 1.25,
    fog: true,
  });
  const concreteTowerMat = new THREE.MeshStandardMaterial({
    color: 0xb6beca,
    map: concreteFacadeTex.map,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: concreteFacadeTex.emissiveMap,
    emissiveIntensity: 1.1,
    roughness: 0.62,
    metalness: 0.22,
    envMapIntensity: 0.75,
    fog: true,
  });
  const crownAccentMat = new THREE.MeshBasicMaterial({
    color: 0x38e8ff,
    toneMapped: false,
    fog: true,
  });
  const spireMat = new THREE.MeshStandardMaterial({
    color: 0x8a95a8,
    roughness: 0.4,
    metalness: 0.8,
    fog: true,
  });

  // Deterministic architectural specs for scrolling flank towers & fixed horizon mega-towers
  const glassTowers = [];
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
      x = -195 + hi * 23 + ((hHash % 11) - 5);
      baseZ = -345 - (hHash % 55);
      w = 14 + (hHash % 14);
      d = 14 + ((hHash >>> 4) % 12);
      h = 54 + ((hHash >>> 8) % 92);
    } else {
      const side = i % 2 === 0 ? -1 : 1;
      const rank = Math.floor(i / 2);
      const row = (hHash >>> 3) & 1; // front avenue row + deeper urban row
      const minX = side > 0 ? 34 : 26; // keep clear of Staging Area on right side!
      x = side * (minX + row * 22 + ((hHash >>> 6) % 18));
      baseZ = -rank * (CITY_LOOP / (FLANK_COUNT * 0.5)) - ((hHash >>> 10) % 12);
      w = 11 + ((hHash >>> 4) % 14);
      d = 11 + ((hHash >>> 8) % 14);
      h = (row === 0 ? 28 : 48) + ((hHash >>> 12) % 58);
    }

    const spec = { isHorizon, x, baseZ, w, d, h, hasCrown, hasSpire, accentHex: (hHash & 1) ? 0x38e8ff : (hHash & 2 ? 0xff3b5c : 0xffbe4f) };
    if (isGlass) glassTowers.push(spec);
    else concreteTowers.push(spec);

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

  const glassCount = glassTowers.length * 2; // shaft + optional stepped crown
  const concreteCount = concreteTowers.length * 2;
  const glassInst = new THREE.InstancedMesh(unitBoxGeo, glassTowerMat, Math.max(1, glassCount));
  const concreteInst = new THREE.InstancedMesh(unitBoxGeo, concreteTowerMat, Math.max(1, concreteCount));
  const spireInst = new THREE.InstancedMesh(spireGeo, spireMat, Math.max(1, spireSpecs.length));
  const crownAccentInst = new THREE.InstancedMesh(unitBoxGeo, crownAccentMat, Math.max(1, crownAccentSpecs.length));
  glassInst.frustumCulled = false;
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

  scene.add(glassInst, concreteInst, spireInst, crownAccentInst, beaconPoints);

  // ---- 3D GPU Falling Rain Streaks (1 draw call, zero per-frame allocations!) ----
  const RAIN_COUNT = 820;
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
      scene.fog.color.setHex(0xa8cce8);
      scene.fog.density = 0.0021;
      scene.environmentIntensity = 1.05;
      renderer.toneMappingExposure = 1.05;

      hemiLight.color.setHex(0xb4dcff);
      hemiLight.groundColor.setHex(0x464e5a);
      hemiLight.intensity = 1.35;

      moonDir.color.setHex(0xfff5e0);
      moonDir.intensity = 2.75;
      chaseRimDir.color.setHex(0xc8e4ff);
      chaseRimDir.intensity = 0.55;

      dynamicLightA.intensity = 0;
      dynamicLightB.intensity = 0;
      dynamicLightC.intensity = 0;

      roadMat.color.setHex(0xd8dde6);
      roadMat.roughness = 0.88;
      roadMat.metalness = 0.08;
      roadMat.envMapIntensity = 0.45;
      groundMat.color.setHex(0x3a434d);
      barrierMat.color.setHex(0x7c8491);
      railMetalMat.color.setHex(0xb2bccb);
      poleMat.color.setHex(0x5d6674);
      rampMat.color.setHex(0x464d59);
      stagingPadMat.color.setHex(0xd4dae2);

      glassTowerMat.color.setHex(0xa6c8e8);
      glassTowerMat.emissiveIntensity = 0.0;
      glassTowerMat.roughness = 0.16;
      concreteTowerMat.color.setHex(0xc8cfd9);
      concreteTowerMat.emissiveIntensity = 0.0;

      lampHeadMat.color.setHex(0x9aa4b2);
      poolInst.visible = false;
      lampHaloPoints.visible = false;
      stagingLightPools.visible = false;
      beaconPoints.visible = false;
      crownAccentInst.visible = false;
      rainLines.visible = false;

      if (bloomPass) {
        bloomPass.strength = 0.14;
        bloomPass.threshold = 1.25;
      }
    } else if (isRain) {
      scene.background.setHex(0x09111f);
      scene.fog.color.setHex(0x0c1626);
      scene.fog.density = 0.0064;
      scene.environmentIntensity = 1.4;
      renderer.toneMappingExposure = 1.18;

      hemiLight.color.setHex(0x5478a8);
      hemiLight.groundColor.setHex(0x101826);
      hemiLight.intensity = 0.92;

      moonDir.color.setHex(0x90b4e8);
      moonDir.intensity = 1.05;
      chaseRimDir.color.setHex(0x7aa4dc);
      chaseRimDir.intensity = 0.72;

      dynamicLightA.intensity = 42;
      dynamicLightB.intensity = 38;
      dynamicLightC.intensity = 32;

      // Mirror-slick soaked asphalt reflections!
      roadMat.color.setHex(0xdce6f5);
      roadMat.roughness = 0.34;
      roadMat.metalness = 0.34;
      roadMat.envMapIntensity = 2.05;
      groundMat.color.setHex(0x070d18);
      barrierMat.color.setHex(0x283244);
      railMetalMat.color.setHex(0x8899b8);
      poleMat.color.setHex(0x202a3b);
      rampMat.color.setHex(0x16202e);
      stagingPadMat.color.setHex(0xd6e2f2);

      glassTowerMat.color.setHex(0x98b4d6);
      glassTowerMat.emissiveIntensity = 1.35;
      glassTowerMat.roughness = 0.14;
      concreteTowerMat.color.setHex(0x8a95a8);
      concreteTowerMat.emissiveIntensity = 1.25;

      lampHeadMat.color.setRGB(1.9, 1.58, 1.22);
      poolInst.visible = true;
      poolMat.opacity = 0.24;
      lampHaloPoints.visible = true;
      stagingLightPools.visible = true;
      beaconPoints.visible = true;
      crownAccentInst.visible = true;
      rainLines.visible = true;

      if (bloomPass) {
        bloomPass.strength = 0.42;
        bloomPass.threshold = 1.02;
      }
    } else {
      // Signature midnight expressway
      scene.background.setHex(0x050814);
      scene.fog.color.setHex(0x060a19);
      scene.fog.density = 0.0046;
      scene.environmentIntensity = 1.25;
      renderer.toneMappingExposure = 1.24;

      hemiLight.color.setHex(0x6386cc);
      hemiLight.groundColor.setHex(0x12182b);
      hemiLight.intensity = 1.05;

      moonDir.color.setHex(0xaac8ff);
      moonDir.intensity = 1.35;
      chaseRimDir.color.setHex(0x88b4ff);
      chaseRimDir.intensity = 0.82;

      dynamicLightA.intensity = 38;
      dynamicLightB.intensity = 34;
      dynamicLightC.intensity = 30;

      roadMat.color.setHex(0xffffff);
      roadMat.roughness = 0.96;
      roadMat.metalness = 0.16;
      roadMat.envMapIntensity = 1.15;
      groundMat.color.setHex(0x050711);
      barrierMat.color.setHex(0x262d3d);
      railMetalMat.color.setHex(0x7b89a6);
      poleMat.color.setHex(0x202736);
      rampMat.color.setHex(0x171c26);
      stagingPadMat.color.setHex(0xffffff);

      glassTowerMat.color.setHex(0xb8cde4);
      glassTowerMat.emissiveIntensity = 1.15;
      glassTowerMat.roughness = 0.22;
      concreteTowerMat.color.setHex(0xb6beca);
      concreteTowerMat.emissiveIntensity = 1.1;

      lampHeadMat.color.setRGB(1.9, 1.55, 1.15);
      poolInst.visible = true;
      poolMat.opacity = 0.16;
      lampHaloPoints.visible = true;
      stagingLightPools.visible = true;
      beaconPoints.visible = true;
      crownAccentInst.visible = true;
      rainLines.visible = false;

      if (bloomPass) {
        bloomPass.strength = 0.34;
        bloomPass.threshold = 1.08;
      }
    }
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
    r8: { width: 2.02, height: 1.22, length: 4.39, paintHex: 0x2f6b3c, driverEye: [-0.36, 0.96, 0.16] },
    amggt: { width: 2.06, height: 1.36, length: 4.58, paintHex: 0xe86a18, driverEye: [-0.36, 1.11, 0.42] },
    m4csl: { width: 1.98, height: 1.43, length: 4.56, paintHex: 0x3a404a, driverEye: [-0.36, 1.09, 0.08] },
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
    if (!car || !car.glassMats || car.glassMats.length === 0) return;
    if (lastGlassCarRef === car && lastGlassDriverState === isDriver) return;
    lastGlassCarRef = car;
    lastGlassDriverState = isDriver;
    for (let i = 0; i < car.glassMats.length; i++) {
      const m = car.glassMats[i];
      if (!m) continue;
      m.opacity = isDriver ? 0.07 : (m.userData?.chaseOpacity ?? 0.68);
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

  // Camera state
  let cameraModeIdx = 0;
  let camShake = 0;
  let exhaustFlashTimer = 0;
  let camCurrentX = 0;
  let camCurrentRoll = 0;

  function addCameraShake(amount) {
    camShake = Math.min(1.0, camShake + amount);
  }

  function cycleCameraMode() {
    cameraModeIdx = (cameraModeIdx + 1) % CAMERA_MODES.length;
    return CAMERA_MODES[cameraModeIdx];
  }

  function getCameraMode() {
    return CAMERA_MODES[cameraModeIdx];
  }

  let lastResizeW = -1;
  let lastResizeH = -1;
  let lastResizeDpr = -1;

  function handleResize(force = false) {
    const w = Math.max(1, Math.round(canvas.clientWidth || window.innerWidth));
    const h = Math.max(1, Math.round(canvas.clientHeight || window.innerHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    if (!force && w === lastResizeW && h === lastResizeH && dpr === lastResizeDpr) {
      return;
    }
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
      bloomPass.setSize(Math.max(2, Math.floor(w * 0.5)), Math.max(2, Math.floor(h * 0.5)));
    }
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

  function update(dt, physicsState, flashHeld = false) {
    const dist = physicsState.distance;
    const speed = Math.abs(physicsState.speed);
    strobeClock += dt;

    // 1. Scroll wet night asphalt & roughness map smoothly toward camera (+V increases offset.y)
    const metersPerRepeat = ROAD_LENGTH / 16;
    const roadOffsetY = posMod(dist / metersPerRepeat, 1);
    asphaltTex.offset.y = roadOffsetY;
    asphaltRoughTex.offset.y = roadOffsetY;

    // 1b. Update Staging Area position & split right guardrail around the physical merge opening (W = 48..165m)
    stagingGroup.visible = dist < 440;
    if (stagingGroup.visible) {
      stagingGroup.position.z = dist;
    }
    const visWMin = dist - 40;
    const visWMax = dist + 300;
    const preEnd = Math.min(visWMax, STAGING_OPEN_W);
    if (preEnd > visWMin + 0.2) {
      const len = preEnd - visWMin;
      const zCenter = dist - (visWMin + preEnd) * 0.5;
      rightBarrierPre.visible = true;
      rightRailPre.visible = true;
      rightBarrierPre.scale.set(1, 1, len);
      rightBarrierPre.position.set(GUARDRAIL_X + 0.25, 0.32, zCenter);
      rightRailPre.scale.set(1, 1, len);
      rightRailPre.position.set(GUARDRAIL_X - 0.02, 0.74, zCenter);
    } else {
      rightBarrierPre.visible = false;
      rightRailPre.visible = false;
    }
    const postStart = Math.max(visWMin, STAGING_MERGE_END_W);
    if (visWMax > postStart + 0.2) {
      const len = visWMax - postStart;
      const zCenter = dist - (postStart + visWMax) * 0.5;
      rightBarrierPost.visible = true;
      rightRailPost.visible = true;
      rightBarrierPost.scale.set(1, 1, len);
      rightBarrierPost.position.set(GUARDRAIL_X + 0.25, 0.32, zCenter);
      rightRailPost.scale.set(1, 1, len);
      rightRailPost.position.set(GUARDRAIL_X - 0.02, 0.74, zCenter);
    } else {
      rightBarrierPost.visible = false;
      rightRailPost.visible = false;
    }

    // 2. Scroll GPU-instanced guardrail posts & reflectors (hide right-side posts across merge opening!)
    const postOffset = posMod(dist, POST_SPACING);
    for (let i = 0; i < POST_COUNT; i++) {
      const rawZ = 34 - i * POST_SPACING + postOffset;
      const z = rawZ > 36 ? rawZ - POST_LOOP : rawZ;
      const worldW = dist - z;

      // Left post + red reflector
      _instMatrix.makeTranslation(-(GUARDRAIL_X + 0.06), 0.46, z);
      postInst.setMatrixAt(i * 2, _instMatrix);
      _instMatrix.makeTranslation(-(GUARDRAIL_X - 0.08), 0.78, z);
      refLeftInst.setMatrixAt(i, _instMatrix);

      // Right post + amber reflector (skip across Staging Area merge opening [46..166])
      if (worldW > STAGING_OPEN_W - 2 && worldW < STAGING_MERGE_END_W + 1) {
        _instMatrix.compose(_instPos.set(0, -20, 0), _instQuat, _zeroScale);
        postInst.setMatrixAt(i * 2 + 1, _instMatrix);
        refRightInst.setMatrixAt(i, _instMatrix);
      } else {
        _instMatrix.makeTranslation(GUARDRAIL_X + 0.06, 0.46, z);
        postInst.setMatrixAt(i * 2 + 1, _instMatrix);
        _instMatrix.makeTranslation(GUARDRAIL_X - 0.08, 0.78, z);
        refRightInst.setMatrixAt(i, _instMatrix);
      }
    }
    postInst.instanceMatrix.needsUpdate = true;
    refLeftInst.instanceMatrix.needsUpdate = true;
    refRightInst.instanceMatrix.needsUpdate = true;

    // 3. Scroll GPU-instanced streetlights + leapfrog dynamic overhead PointLights across car clearcoat!
    const lightOffset = posMod(dist, LIGHT_SPACING);
    for (let i = 0; i < LIGHT_COUNT; i++) {
      let z = 32 - i * LIGHT_SPACING + lightOffset;
      if (z > 36) z -= LIGHT_LOOP;
      const worldW = dist - z;

      for (let s = 0; s < 2; s++) {
        const side = s === 0 ? -1 : 1;
        const idx = i * 2 + s;
        // Keep right-side streetlight poles clear of the Staging Area & merge ramp
        const hideRightPole = side === 1 && worldW > STAGING_BACK_W - 2 && worldW < STAGING_MERGE_END_W + 3;
        if (hideRightPole) {
          _instMatrix.compose(_instPos.set(0, -30, 0), _instQuat, _zeroScale);
          poleInst.setMatrixAt(idx, _instMatrix);
          armInst.setMatrixAt(idx, _instMatrix);
          headInst.setMatrixAt(idx, _instMatrix);
          poolInst.setMatrixAt(idx, _instMatrix);
          lampHaloPositions[idx * 3] = 0;
          lampHaloPositions[idx * 3 + 1] = -30;
          lampHaloPositions[idx * 3 + 2] = 0;
        } else {
          _instMatrix.makeTranslation(side * (GUARDRAIL_X + 0.85), 4.6, z);
          poleInst.setMatrixAt(idx, _instMatrix);
          _instMatrix.makeTranslation(side * (GUARDRAIL_X - 0.6), 9.1, z);
          armInst.setMatrixAt(idx, _instMatrix);
          _instMatrix.makeTranslation(side * (GUARDRAIL_X - 2.0), 8.98, z);
          headInst.setMatrixAt(idx, _instMatrix);
          _instMatrix.makeTranslation(side * 5.2, 0.02, z);
          poolInst.setMatrixAt(idx, _instMatrix);
          lampHaloPositions[idx * 3] = side * (GUARDRAIL_X - 2.0);
          lampHaloPositions[idx * 3 + 1] = 8.88;
          lampHaloPositions[idx * 3 + 2] = z;
        }
      }
    }
    poleInst.instanceMatrix.needsUpdate = true;
    armInst.instanceMatrix.needsUpdate = true;
    headInst.instanceMatrix.needsUpdate = true;
    poolInst.instanceMatrix.needsUpdate = true;
    lampHaloGeo.attributes.position.needsUpdate = true;

    const nearLightZ = -18 + lightOffset;
    dynamicLightA.position.set(physicsState.x * 0.45, 8.6, nearLightZ);
    dynamicLightB.position.set(physicsState.x * 0.45, 8.6, nearLightZ - LIGHT_SPACING);
    dynamicLightC.position.set(physicsState.x * 0.45, 8.6, nearLightZ + LIGHT_SPACING);

    // Keep tight real-time shadow frustum centered cleanly on the player car
    if (envMode === 'day') {
      moonDir.position.set(physicsState.x - 16, 28, 14);
    } else {
      moonDir.position.set(physicsState.x - 10, 22, 12);
    }
    moonDir.target.position.set(physicsState.x, 0, 0);
    moonDir.target.updateMatrixWorld();

    // 4. Scroll overhead highway gantries (skip gantry overlapping Staging Area exit at W=46)
    const gantryOffset = posMod(dist, GANTRY_LOOP);
    for (let i = 0; i < GANTRY_COUNT; i++) {
      let z = -60 - i * GANTRY_SPACING + gantryOffset;
      if (z > 32) z -= GANTRY_LOOP;
      const worldW = dist - z;
      gantries[i].visible = !(worldW > STAGING_BACK_W - 6 && worldW < STAGING_MERGE_END_W + 6);
      gantries[i].position.z = z;
    }

    // 4b. Scroll realistic multi-tier instanced metropolitan skyline + rooftop spires & aviation beacons
    const cityShift = posMod(dist * 0.85, CITY_LOOP);
    const updateTowerInst = (list, instMesh) => {
      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        let z = t.baseZ;
        if (!t.isHorizon) {
          z = t.baseZ + cityShift;
          if (z > 42) z -= CITY_LOOP;
        }
        // Main shaft
        _instMatrix.compose(
          _instPos.set(t.x, t.h * 0.5 - 1, z),
          _instQuat,
          _instScale.set(t.w, t.h, t.d)
        );
        instMesh.setMatrixAt(i * 2, _instMatrix);

        // Stepped upper crown / penthouse tier
        if (t.hasCrown) {
          const cw = t.w * 0.68;
          const cd = t.d * 0.68;
          const ch = Math.max(6, t.h * 0.18);
          _instMatrix.compose(
            _instPos.set(t.x, t.h + ch * 0.5 - 1.2, z),
            _instQuat,
            _instScale.set(cw, ch, cd)
          );
          instMesh.setMatrixAt(i * 2 + 1, _instMatrix);
        } else {
          _instMatrix.compose(_instPos.set(0, -100, 0), _instQuat, _zeroScale);
          instMesh.setMatrixAt(i * 2 + 1, _instMatrix);
        }
      }
      instMesh.instanceMatrix.needsUpdate = true;
    };
    updateTowerInst(glassTowers, glassInst);
    updateTowerInst(concreteTowers, concreteInst);

    for (let i = 0; i < spireSpecs.length; i++) {
      const t = spireSpecs[i];
      let z = t.baseZ;
      if (!t.isHorizon) {
        z = t.baseZ + cityShift;
        if (z > 42) z -= CITY_LOOP;
      }
      const topY = t.h + (t.hasCrown ? Math.max(6, t.h * 0.18) : 0) - 1.2;
      const spireH = 12 + (i % 4) * 4;
      _instMatrix.compose(
        _instPos.set(t.x, topY + spireH * 0.5, z),
        _instQuat,
        _instScale.set(1, spireH, 1)
      );
      spireInst.setMatrixAt(i, _instMatrix);

      beaconPositions[i * 3] = t.x;
      beaconPositions[i * 3 + 1] = topY + spireH + 0.4;
      beaconPositions[i * 3 + 2] = z;
    }
    spireInst.instanceMatrix.needsUpdate = true;
    beaconGeo.attributes.position.needsUpdate = true;
    if (beaconPoints.visible) {
      beaconMat.opacity = 0.35 + 0.65 * Math.max(0, Math.sin(strobeClock * 3.1));
    }

    if (crownAccentInst.visible) {
      for (let i = 0; i < crownAccentSpecs.length; i++) {
        const t = crownAccentSpecs[i];
        let z = t.baseZ;
        if (!t.isHorizon) {
          z = t.baseZ + cityShift;
          if (z > 42) z -= CITY_LOOP;
        }
        const ch = Math.max(6, t.h * 0.18);
        const topY = t.h + ch - 1.5;
        _instMatrix.compose(
          _instPos.set(t.x, topY, z),
          _instQuat,
          _instScale.set(t.w * 0.70, 0.55, t.d * 0.70)
        );
        crownAccentInst.setMatrixAt(i, _instMatrix);
      }
      crownAccentInst.instanceMatrix.needsUpdate = true;
    }

    // 4c. Animate 3D falling rain streaks when Rain mode is active (1 draw call, zero allocs!)
    if (rainLines.visible) {
      const px = physicsState.x;
      const forwardDz = Math.max(4, physicsState.speed) * dt;
      const streakZ = 0.25 + Math.min(2.6, speed * 0.028);
      const streakY = 1.05;
      for (let i = 0; i < RAIN_COUNT; i++) {
        const si = i * 4;
        let rx = rainState[si];
        let ry = rainState[si + 1] - rainState[si + 3] * dt;
        let rz = rainState[si + 2] + forwardDz;

        if (ry < 0) {
          ry += RAIN_SPAN_Y;
          rx = px + (Math.random() - 0.5) * RAIN_SPAN_X;
          rz = -Math.random() * RAIN_SPAN_Z + 12;
        }
        if (rz > 12) {
          rz -= RAIN_SPAN_Z;
          rx = px + (Math.random() - 0.5) * RAIN_SPAN_X;
        } else if (rz < 12 - RAIN_SPAN_Z) {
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

    // 5. Update player coupe transform, wheel steering/spin & dynamic lighting
    playerCar.root.position.set(physicsState.x, 0, 0);
    playerCar.root.rotation.y = physicsState.yawVisual;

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
      playerCar.steeringWheelSpin.rotation.z = -physicsState.steerAngle * 1.55;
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
      // Aggressive alternating left/right tactical LED wig-wag highway strobes!
      const phase = Math.floor(strobeClock * 26) % 4;
      const leftFlash = phase === 0 || phase === 1;
      const rightFlash = phase === 2 || phase === 3;
      const subPulse = Math.floor(strobeClock * 52) % 2 === 0;

      playerCar.headlightSpot.intensity = subPulse ? 195 : 42;
      playerCar.headlightSpot.distance = 160;
      playerCar.headlightSpot.angle = Math.PI * 0.34;
      playerCar.headlightSpot.color.setHex(leftFlash ? 0xffffff : 0x72e6ff);

      playerCar.beamMat.opacity = subPulse ? 0.68 : 0.16;
      playerCar.beamMat.color.setHex(leftFlash ? 0xffffff : 0x72e6ff);
      playerCar.headlightBeam.scale.set(1.55, 1.95, 1);

      playerCar.hlSpriteL.scale.set(leftFlash && subPulse ? 2.45 : 0.75, leftFlash && subPulse ? 1.55 : 0.45, 1);
      playerCar.hlSpriteR.scale.set(rightFlash && subPulse ? 2.45 : 0.75, rightFlash && subPulse ? 1.55 : 0.45, 1);
      playerCar.hlSpriteMat.opacity = 1.0;
      playerCar.headlightMat.color.setHex(subPulse ? 0xffffff : 0x8adfff);
      if (hlMats) {
        for (let i = 0; i < hlMats.length; i++) {
          hlMats[i].emissiveIntensity = subPulse ? 6.2 : 1.6;
          hlMats[i].emissive.setHex(leftFlash ? 0xffffff : 0x7ce6ff);
        }
      }
    } else if (effectiveMode === 'HIGH') {
      // Blinding high-beam highway throw!
      playerCar.headlightSpot.intensity = 158;
      playerCar.headlightSpot.distance = 150;
      playerCar.headlightSpot.angle = Math.PI * 0.33;
      playerCar.headlightSpot.color.setHex(0xf4fbff);

      playerCar.beamMat.opacity = 0.62;
      playerCar.beamMat.color.setHex(0xebfbff);
      playerCar.headlightBeam.scale.set(1.48, 1.85, 1);

      playerCar.hlSpriteL.scale.set(2.05, 1.25, 1);
      playerCar.hlSpriteR.scale.set(2.05, 1.25, 1);
      playerCar.hlSpriteMat.opacity = 0.98;
      playerCar.headlightMat.color.setHex(0xffffff);
      if (hlMats) {
        for (let i = 0; i < hlMats.length; i++) {
          hlMats[i].emissiveIntensity = 5.4;
          hlMats[i].emissive.setHex(0xf4fbff);
        }
      }
    } else {
      // Crisp night low-beams (subtle daytime running lamps in bright daylight)
      const isDay = envMode === 'day';
      playerCar.headlightSpot.intensity = isDay ? 0 : 56;
      playerCar.headlightSpot.distance = 72;
      playerCar.headlightSpot.angle = Math.PI * 0.28;
      playerCar.headlightSpot.color.setHex(0xe2f5ff);

      playerCar.beamMat.opacity = isDay ? 0.0 : 0.34;
      playerCar.beamMat.color.setHex(0xd4f1ff);
      playerCar.headlightBeam.scale.set(1.0, 1.0, 1);

      playerCar.hlSpriteL.scale.set(0.92, 0.52, 1);
      playerCar.hlSpriteR.scale.set(0.92, 0.52, 1);
      playerCar.hlSpriteMat.opacity = isDay ? 0.25 : 0.72;
      playerCar.headlightMat.color.setHex(0xeaf8ff);
      if (hlMats) {
        for (let i = 0; i < hlMats.length; i++) {
          hlMats[i].emissiveIntensity = isDay ? 0.95 : 2.2;
          hlMats[i].emissive.setHex(hlMats[i].userData?.isYellowDrl ? 0xffcc22 : 0xdcf3ff);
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
      for (let i = 0; i < STREAK_COUNT; i++) {
        const s = streaks[i];
        s.visible = true;
        s.position.z += dz;
        if (s.position.z > 8) {
          s.position.z -= 72;
        }
      }
    } else {
      for (let i = 0; i < STREAK_COUNT; i++) {
        streaks[i].visible = false;
      }
    }

    // 6. Camera modes & dynamic speed FOV (strictly using pre-allocated vectors)
    const mode = CAMERA_MODES[cameraModeIdx];
    const isDriverPov = mode === 'DRIVER';
    syncPlayerGlassForCamera(playerCar, isDriverPov);

    const desiredNear = isDriverPov ? 0.06 : 0.15;
    if (camera.near !== desiredNear) {
      camera.near = desiredNear;
    }

    const speedRatio = Math.min(1, Math.max(0, physicsState.speed) / 88);

    camShake = Math.max(0, camShake - dt * 2.6);
    const shakeAmp = camShake * camShake * 0.28 + speedRatio * speedRatio * 0.014;
    const shakeX = (Math.random() - 0.5) * 2 * shakeAmp;
    const shakeY = (Math.random() - 0.5) * 2 * shakeAmp * 0.7;

    if (mode === 'CHASE') {
      playerCar.root.visible = true;
      camCurrentX += (physicsState.x * 0.88 - camCurrentX) * Math.min(1, 9.5 * dt);
      _camPos.set(camCurrentX + shakeX, 2.58 - speedRatio * 0.14 + shakeY, 6.2 + speedRatio * 0.55);
      _camLook.set(physicsState.x * 0.96 - physicsState.slipAngle * 2.2, 0.84, -20);
      const targetFov = 62 + speedRatio * 23;
      camera.fov += (targetFov - camera.fov) * Math.min(1, 7 * dt);
    } else if (isDriverPov) {
      // First-person interior Driver Seat POV (LHD on Ateca/M8/M4 GT3, RHD on JDM GT-R R34!)
      playerCar.root.visible = true;
      camCurrentX = physicsState.x;
      const eye = playerCar.driverEye || [-0.36, 1.04, 0.08];
      const yaw = physicsState.yawVisual;
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const headLeanX = Math.max(-0.028, Math.min(0.028, -physicsState.vx * 0.0022));
      const lx = eye[0] + headLeanX;
      const ly = eye[1] + engineVib - physicsState.pitch * eye[2] + shakeY * 0.14;
      const lz = eye[2];
      const wx = physicsState.x + lx * cosY + lz * sinY;
      const wz = -lx * sinY + lz * cosY;
      _camPos.set(wx + shakeX * 0.14, ly, wz);
      const lookYaw = yaw - physicsState.steerAngle * 0.055;
      _camLook.set(
        wx - Math.sin(lookYaw) * 36,
        ly - 0.10 + physicsState.pitch * 6.5,
        wz - Math.cos(lookYaw) * 36
      );
      const targetFov = 68 + speedRatio * 14;
      camera.fov += (targetFov - camera.fov) * Math.min(1, 8 * dt);
    } else if (mode === 'HOOD') {
      playerCar.root.visible = true;
      camCurrentX = physicsState.x;
      const hoodY = playerCar.dims ? Math.max(1.28, playerCar.dims.y * 0.96) : 1.34;
      _camPos.set(physicsState.x + shakeX * 0.45, hoodY + shakeY * 0.45, -0.32);
      _camLook.set(physicsState.x - physicsState.yawVisual * 14, hoodY - 0.44, -32);
      const targetFov = 68 + speedRatio * 20;
      camera.fov += (targetFov - camera.fov) * Math.min(1, 8 * dt);
    } else {
      // BUMPER
      playerCar.root.visible = false;
      camCurrentX = physicsState.x;
      _camPos.set(physicsState.x + shakeX * 0.4, 0.62 + shakeY * 0.4, -2.15);
      _camLook.set(physicsState.x - physicsState.yawVisual * 14, 0.56, -34);
      const targetFov = 72 + speedRatio * 20;
      camera.fov += (targetFov - camera.fov) * Math.min(1, 8 * dt);
    }

    camera.position.copy(_camPos);
    camera.lookAt(_camLook);

    // Subtle banking roll into aggressive weaves (gentler inside cockpit so horizon feels natural)
    const targetBank = isDriverPov ? physicsState.roll * 0.42 : -physicsState.vx * 0.0045;
    camCurrentRoll += (targetBank - camCurrentRoll) * Math.min(1, 8 * dt);
    camera.rotation.z += camCurrentRoll;
    camera.updateProjectionMatrix();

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
    getCameraMode,
    laneCount: LANE_COUNT,
  };
}
