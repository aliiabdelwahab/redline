import * as THREE from 'three';
import { ROAD_HALF_WIDTH, GUARDRAIL_X } from './physics.js';
import {
  CIRCUIT_LENGTH,
  HIGHWAY_ZONES,
  TUNNEL_START,
  TUNNEL_END,
  wrapCircuitDistance,
  projectHighwayPoint,
  getZoneAt,
  isInsideTunnelSpan,
} from './highway.js';
import { PERF } from './perf.js';

// ============================================================================
// Redline 5-Zone Egyptian Expressway 3D World Builder & Per-Frame Updater
// Dynamic curved road + barriers + flank terrain + Al-Azhar Curved Tunnel +
// Tahya Masr Nile Cable-Stayed Bridge + Giza Pyramids & Desert + Alex Corniche
// ============================================================================

const SEG_COUNT = PERF.ribbonSegments;
const SEG_LEN = PERF.ribbonSegLen;
const SPINE_N = SEG_COUNT + 1;
const STAGING_OPEN_W = 48;
const STAGING_MERGE_END_W = 165;

// Shared per-frame curved road spine cache (evaluated ONCE per frame instead of 1,600+ times across 8 ribbons!)
const spineX = new Float32Array(SPINE_N);
const spineY = new Float32Array(SPINE_N);
const spineZ = new Float32Array(SPINE_N);
const spineCosH = new Float32Array(SPINE_N);
const spineSinH = new Float32Array(SPINE_N);
const spineSinP = new Float32Array(SPINE_N);
const spineCosP = new Float32Array(SPINE_N);
const spineWorldS = new Float32Array(SPINE_N);

function updateSharedSpine(dist, dsStart) {
  for (let i = 0; i < SPINE_N; i++) {
    const ds = dsStart + i * SEG_LEN;
    projectHighwayPoint(0, 0, ds, _pA);
    spineX[i] = _pA.x;
    spineY[i] = _pA.y;
    spineZ[i] = _pA.z;
    spineCosH[i] = Math.cos(_pA.heading);
    spineSinH[i] = Math.sin(_pA.heading);
    spineSinP[i] = Math.sin(_pA.pitch);
    spineCosP[i] = Math.cos(_pA.pitch);
    spineWorldS[i] = dist + ds;
  }
}

const _pA = { x: 0, y: 0, z: 0, heading: 0, pitch: 0 };
const _pB = { x: 0, y: 0, z: 0, heading: 0, pitch: 0 };
const _mat = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _posB = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _upVec = Object.freeze(new THREE.Vector3(0, 1, 0));
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _scale = new THREE.Vector3(1, 1, 1);
const _oneScale = Object.freeze(new THREE.Vector3(1, 1, 1));
const _zeroScale = Object.freeze(new THREE.Vector3(0, 0, 0));

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / Math.max(1e-6, e1 - e0)));
  return t * t * (3 - 2 * t);
}

function windowSmooth(s, a, b, ramp) {
  return smoothstep(a, a + ramp, s) * (1 - smoothstep(b - ramp, b, s));
}

// Nearest signed deltaS (within [-CIRCUIT_LENGTH/2, +CIRCUIT_LENGTH/2]) from playerS to a circuit landmark at csTarget
function nearestCircuitDelta(playerS, csTarget, minWorldS = 0) {
  const baseLap = Math.floor(Math.max(0, playerS) / CIRCUIT_LENGTH);
  let bestDs = 1e9;
  for (let dl = -1; dl <= 1; dl++) {
    const worldS = (baseLap + dl) * CIRCUIT_LENGTH + csTarget;
    if (worldS < minWorldS) continue;
    const ds = worldS - playerS;
    if (Math.abs(ds) < Math.abs(bestDs)) {
      bestDs = ds;
    }
  }
  return bestDs;
}

// Fast O(1) lap-aware overlap test: does [dist + visMin, dist + visMax] intersect [spanStart, spanEnd] mod CIRCUIT_LENGTH?
function circuitSpanOverlaps(dist, visMin, visMax, spanStart, spanEnd, minWorldS = 0) {
  const wMax = dist + visMax;
  if (wMax < minWorldS) return false;
  const a = Math.max(dist + visMin, minWorldS);
  const lapMin = Math.floor(a / CIRCUIT_LENGTH);
  const lapMax = Math.floor(wMax / CIRCUIT_LENGTH);
  for (let lap = lapMin; lap <= lapMax; lap++) {
    const lo = lap * CIRCUIT_LENGTH + spanStart;
    const hi = lap * CIRCUIT_LENGTH + spanEnd;
    if (wMax >= lo && a <= hi) return true;
  }
  return false;
}

// ============================================================================
// Procedural Textures: Tunnel Interior, Portal Signs, Pyramids, Bilingual Gantries
// ============================================================================

function createTunnelTextures(maxAnisotropy) {
  const w = 512;
  const h = 512;

  const albedo = document.createElement('canvas');
  albedo.width = w;
  albedo.height = h;
  const ctx = albedo.getContext('2d');

  // Dark acoustic arched concrete vault in middle band (v = 0.28..0.72)
  ctx.fillStyle = '#252932';
  ctx.fillRect(0, 0, w, h);

  // Subtle vertical concrete arch joint lines & soot streaks on vault
  for (let x = 0; x < w; x += 64) {
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(x, 0, 4, h);
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    ctx.fillRect(x + 4, 0, 2, h);
  }
  for (let y = 0; y < h; y += 32) {
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(0, y, w, 2);
  }

  // Left & right ceramic tiled tunnel side walls (bottom y=0..150 and top y=362..512 in UV V-wrap)
  const drawWallBand = (yStart, yEnd, flip) => {
    const bandH = yEnd - yStart;
    // Lower glazed expressway ceramic tile cladding
    const grad = ctx.createLinearGradient(0, flip ? yEnd : yStart, 0, flip ? yStart : yEnd);
    grad.addColorStop(0.0, '#383d46'); // dark curb kickplate
    grad.addColorStop(0.18, '#b8bec8'); // ceramic wall tiles
    grad.addColorStop(0.84, '#cdd3dc');
    grad.addColorStop(1.0, '#4a505c'); // upper dark concrete transition
    ctx.fillStyle = grad;
    ctx.fillRect(0, yStart, w, bandH);

    // Crisp horizontal & vertical tile grout lines
    ctx.strokeStyle = 'rgba(30, 38, 48, 0.28)';
    ctx.lineWidth = 1.5;
    for (let y = yStart + 18; y < yEnd - 12; y += 16) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    for (let x = 0; x < w; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, yStart + 14);
      ctx.lineTo(x, yEnd - 10);
      ctx.stroke();
    }

    // Iconic Al-Azhar amber/orange reflective tunnel guide stripe
    const stripeY = flip ? yEnd - bandH * 0.44 : yStart + bandH * 0.40;
    ctx.fillStyle = '#ff9818';
    ctx.fillRect(0, stripeY, w, 12);
    // Subtle dark chevron breaks along guide stripe
    ctx.fillStyle = '#20242c';
    for (let x = 0; x < w; x += 64) {
      ctx.fillRect(x, stripeY, 12, 12);
    }
  };
  drawWallBand(0, 148, false);
  drawWallBand(364, 512, true);

  // Matching emissive map: glowing amber side-wall guide strips + faint overhead light wash
  const emCanvas = document.createElement('canvas');
  emCanvas.width = w;
  emCanvas.height = h;
  const ectx = emCanvas.getContext('2d');
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);

  // Warm ambient glow along the two side amber safety strips
  const drawGlowStrip = (sy) => {
    const g = ectx.createLinearGradient(0, sy - 18, 0, sy + 28);
    g.addColorStop(0, 'rgba(255, 140, 20, 0)');
    g.addColorStop(0.45, 'rgba(255, 155, 36, 0.72)');
    g.addColorStop(0.55, 'rgba(255, 165, 48, 0.72)');
    g.addColorStop(1, 'rgba(255, 140, 20, 0)');
    ectx.fillStyle = g;
    ectx.fillRect(0, sy - 18, w, 46);
  };
  drawGlowStrip(Math.round(148 * 0.40));
  drawGlowStrip(Math.round(512 - 148 * 0.44));

  // Subtle warm ceiling light spill bands near arch crown
  for (const cy of [205, 307]) {
    const cg = ectx.createLinearGradient(0, cy - 36, 0, cy + 36);
    cg.addColorStop(0, 'rgba(255, 224, 175, 0)');
    cg.addColorStop(0.5, 'rgba(255, 224, 175, 0.14)');
    cg.addColorStop(1, 'rgba(255, 224, 175, 0)');
    ectx.fillStyle = cg;
    ectx.fillRect(0, cy - 36, w, 72);
  }

  const map = new THREE.CanvasTexture(albedo);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(8, maxAnisotropy);

  const emissiveMap = new THREE.CanvasTexture(emCanvas);
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.ClampToEdgeWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.anisotropy = Math.min(4, maxAnisotropy);

  return { map, emissiveMap };
}

function createPortalSignTexture(titleEn, titleAr, subtitle, bgHex, showLaneArrows = true) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  const bgGrad = ctx.createLinearGradient(0, 0, 0, 256);
  bgGrad.addColorStop(0, bgHex);
  bgGrad.addColorStop(1, '#071b2c');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, 1024, 256);

  ctx.strokeStyle = '#eaf4ff';
  ctx.lineWidth = 10;
  ctx.strokeRect(12, 12, 1000, 232);

  // Bilingual top header
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.font = '800 54px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(titleEn, 44, 86);

  ctx.save();
  ctx.direction = 'rtl';
  ctx.font = '800 58px "Tahoma", "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffe08a';
  ctx.fillText(titleAr, 980, 84);
  ctx.restore();

  // Horizontal rule
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.fillRect(36, 134, 952, 4);

  if (showLaneArrows) {
    // 5 glowing green overhead expressway lane arrows
    ctx.fillStyle = '#48ff9b';
    ctx.font = '900 62px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    const laneXs = [150, 331, 512, 693, 874];
    for (let i = 0; i < laneXs.length; i++) {
      ctx.fillText('↓', laneXs[i], 192);
    }
  } else {
    ctx.fillStyle = '#bce6ff';
    ctx.font = '700 40px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(subtitle, 512, 192);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createZoneGantrySignTexture(zone) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = zone.signBg || '#0b4b32';
  ctx.fillRect(0, 0, 1024, 256);

  ctx.strokeStyle = '#f2f7ff';
  ctx.lineWidth = 10;
  ctx.strokeRect(12, 12, 1000, 232);

  // Subtle inner accent bar
  ctx.fillStyle = zone.accent || '#38e8ff';
  ctx.fillRect(26, 26, 972, 8);

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 50px "Tahoma", "Segoe UI", Arial, sans-serif';
  ctx.fillText(zone.signTop, 512, 98);

  ctx.fillStyle = '#ffe18a';
  ctx.font = '700 38px "Segoe UI", Arial, sans-serif';
  ctx.fillText(zone.signBottom, 512, 178);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPyramidLimestoneTexture(maxAnisotropy) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, '#e0c48e'); // lighter capstone apex
  grad.addColorStop(0.24, '#cfa86c');
  grad.addColorStop(0.7, '#ba8e54');
  grad.addColorStop(1.0, '#9a713e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Stepped horizontal limestone block courses
  for (let y = 0; y < 512; y += 12) {
    ctx.fillStyle = y % 24 === 0 ? 'rgba(42, 26, 12, 0.28)' : 'rgba(42, 26, 12, 0.16)';
    ctx.fillRect(0, y, 512, 2);
    ctx.fillStyle = 'rgba(255, 240, 200, 0.10)';
    ctx.fillRect(0, y + 2, 512, 2);
    const offset = ((y / 12) % 2) * 18;
    for (let x = offset; x < 512; x += 36) {
      ctx.fillStyle = 'rgba(45, 28, 12, 0.15)';
      ctx.fillRect(x, y, 2, 12);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

function createDesertSandTexture(maxAnisotropy) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  // Warm Saharan golden sand gradient from shaded trough to sunlit dune ridge crest
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, '#edd09c');
  grad.addColorStop(0.32, '#d8ae6e');
  grad.addColorStop(0.72, '#bc8e4f');
  grad.addColorStop(1.0, '#916734');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Sculpted wind-swept sand ripple strata
  for (let y = 0; y < 512; y += 8) {
    ctx.strokeStyle = y % 16 === 0 ? 'rgba(255, 240, 200, 0.16)' : 'rgba(72, 46, 18, 0.15)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 32; x <= 512; x += 32) {
      ctx.lineTo(x, y + Math.sin(x * 0.025 + y * 0.08) * 3.5);
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

// Organic sculpted Sahara sand-mountain ridge geometry (normalized so max horizontal radius <= 1.0, zero degenerate normals!)
function createSandMountainGeometry() {
  const geo = new THREE.CylinderGeometry(0.10, 1.0, 1.0, 10, 4, false);
  const pos = geo.attributes.position;
  let maxHoriz = 1e-5;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i); // -0.5 (base) .. +0.5 (crest)
    let z = pos.getZ(i);
    const t = y + 0.5; // 0 at base, 1 at crest
    const angle = Math.atan2(z, x);
    // Natural wind-sculpted asymmetric dune ridge undulation
    const ridgeScale = 1.0 + (1.0 - t * 0.65) * (Math.sin(angle * 2.0 + 0.4) * 0.22 + Math.cos(angle * 3.0) * 0.10);
    x = x * ridgeScale + t * 0.12;
    z = z * ridgeScale - t * 0.08;
    pos.setXYZ(i, x, y, z);
    const r = Math.hypot(x, z);
    if (r > maxHoriz) maxHoriz = r;
  }
  // Normalize horizontal footprint strictly to <= 1.0 so scale (sx, sz) is an exact hard radius bound!
  const invMax = 1.0 / maxHoriz;
  for (let i = 0; i < pos.count; i++) {
    pos.setX(i, pos.getX(i) * invMax);
    pos.setZ(i, pos.getZ(i) * invMax);
  }
  geo.computeVertexNormals();
  return geo;
}

// Neutral micro-ripple & grain detail map so flank vertexColors (turquoise sea, golden sand, stone promenade) render true and vivid!
function createWaterTexture(maxAnisotropy) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#dde3ea';
  ctx.fillRect(0, 0, 256, 256);

  // Deterministic wave & surface shimmer bands
  for (let i = 0; i < 460; i++) {
    const h = ((i * 2654435761) >>> 0);
    const x = h & 255;
    const y = (h >>> 8) & 255;
    const rw = 12 + ((h >>> 16) % 34);
    const rh = 1 + ((h >>> 22) % 3);
    const bright = (i & 1) === 0;
    ctx.fillStyle = bright ? 'rgba(255, 255, 255, 0.26)' : 'rgba(120, 136, 156, 0.22)';
    ctx.fillRect(x, y, rw, rh);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 24);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

// Procedural foaming white Mediterranean surf wave strip texture
function createMediterraneanSurfTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, 128, 256);
  const g = ctx.createLinearGradient(0, 0, 128, 0);
  g.addColorStop(0.0, 'rgba(255, 255, 255, 0)');
  g.addColorStop(0.28, 'rgba(225, 250, 255, 0.42)');
  g.addColorStop(0.52, 'rgba(255, 255, 255, 0.88)');
  g.addColorStop(0.75, 'rgba(210, 246, 255, 0.35)');
  g.addColorStop(1.0, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(8, 0, 112, 256);

  // Organic broken sea-foamlace along the wave crest
  for (let i = 0; i < 220; i++) {
    const h = ((i * 2246822519) >>> 0);
    const x = 18 + (h % 92);
    const y = (h >>> 8) & 255;
    const rw = 6 + ((h >>> 16) % 18);
    const rh = 10 + ((h >>> 20) % 26);
    ctx.fillStyle = (i & 3) === 0 ? 'rgba(20, 130, 160, 0.25)' : 'rgba(255, 255, 255, 0.55)';
    ctx.fillRect(x, y, rw, rh);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Authentic Alexandria Corniche Residential Apartment Facade (16 stories of recessed balconies, shutters & warm coastal night windows!)
function createAlexandriaApartmentTextures(maxAnisotropy) {
  const w = 256;
  const h = 512;

  const albedo = document.createElement('canvas');
  albedo.width = w;
  albedo.height = h;
  const ctx = albedo.getContext('2d');

  // Neutral warm plaster base (multiplied by per-building cream / ochre / terracotta instance color!)
  ctx.fillStyle = '#e8dfd0';
  ctx.fillRect(0, 0, w, h);

  const emCanvas = document.createElement('canvas');
  emCanvas.width = w;
  emCanvas.height = h;
  const ectx = emCanvas.getContext('2d');
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);

  const floors = 16;
  const cols = 6;
  const floorH = Math.floor((h - 28) / floors);
  const colW = Math.floor(w / cols);

  for (let f = 0; f < floors; f++) {
    const fy = 10 + f * floorH;
    // Floor slab shadow line & sun-bleached balcony parapet band
    ctx.fillStyle = 'rgba(55, 40, 26, 0.34)';
    ctx.fillRect(0, fy, w, 2);
    ctx.fillStyle = 'rgba(255, 250, 240, 0.35)';
    ctx.fillRect(0, fy + floorH - 10, w, 9);

    for (let c = 0; c < cols; c++) {
      const cx = c * colW;
      const hash = ((f * 73 + c * 151) * 2654435761) >>> 0;
      const isBalconyBay = c % 2 === 0 || c === 3;

      if (isBalconyBay) {
        // Recessed shaded Mediterranean balcony loggia
        ctx.fillStyle = 'rgba(44, 32, 22, 0.56)';
        ctx.fillRect(cx + 4, fy + 4, colW - 8, floorH - 13);
        // Dark sliding glass / wooden shutter doors inside balcony
        ctx.fillStyle = 'rgba(24, 20, 18, 0.75)';
        ctx.fillRect(cx + 8, fy + 6, colW - 16, floorH - 16);
        // Balcony solid plaster/railing balustrade at bottom of bay
        ctx.fillStyle = '#efe7d8';
        ctx.fillRect(cx + 3, fy + floorH - 11, colW - 6, 9);
        ctx.fillStyle = 'rgba(65, 48, 32, 0.30)';
        ctx.fillRect(cx + 3, fy + floorH - 11, colW - 6, 2);
      } else {
        // Classic shuttered apartment window
        ctx.fillStyle = 'rgba(36, 28, 22, 0.72)';
        ctx.fillRect(cx + 10, fy + 6, colW - 20, floorH - 15);
        ctx.fillStyle = 'rgba(255, 248, 236, 0.25)';
        ctx.fillRect(cx + 9, fy + floorH - 9, colW - 18, 3);
      }

      // Warm cozy lived-in apartment lights at night (~38% of bays lit in warm golden/cream tones)
      if ((hash & 7) < 3) {
        ectx.fillStyle = (hash & 1) ? '#ffd28a' : '#ffeac4';
        ectx.fillRect(cx + 9, fy + 7, colW - 18, floorH - 17);
      }
    }
  }

  // Ground-floor Corniche cafés & shopfront awning band
  ctx.fillStyle = '#2d2622';
  ctx.fillRect(0, h - 18, w, 18);
  ctx.fillStyle = '#b84a32';
  ctx.fillRect(0, h - 19, w, 4);
  ectx.fillStyle = '#ffcf86';
  for (let x = 8; x < w - 16; x += 32) {
    ectx.fillRect(x, h - 14, 20, 10);
  }

  const map = new THREE.CanvasTexture(albedo);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(8, maxAnisotropy);

  const emissiveMap = new THREE.CanvasTexture(emCanvas);
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.ClampToEdgeWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.anisotropy = Math.min(4, maxAnisotropy);

  return { map, emissiveMap };
}

// ============================================================================
// Dynamic Segmented Curved Ribbon Builders (Zero Runtime Allocations!)
// ============================================================================

function createCurvedRoadRibbon(roadMat) {
  const vertCount = (SEG_COUNT + 1) * 2;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices = new Uint16Array(SEG_COUNT * 6);

  for (let i = 0; i < SEG_COUNT; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    const idx = i * 6;
    indices[idx] = a;
    indices[idx + 1] = b;
    indices[idx + 2] = d;
    indices[idx + 3] = a;
    indices[idx + 4] = d;
    indices[idx + 5] = c;
  }

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  const normAttr = new THREE.BufferAttribute(normals, 3);
  const uvAttr = new THREE.BufferAttribute(uvs, 2);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  normAttr.setUsage(THREE.DynamicDrawUsage);
  uvAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('normal', normAttr);
  geo.setAttribute('uv', uvAttr);
  geo.setIndex(new THREE.BufferAttribute(indices, 1));

  const mesh = new THREE.Mesh(geo, roadMat);
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  const TILE_METERS = 21.25;

  function update() {
    for (let i = 0; i <= SEG_COUNT; i++) {
      const cx = spineX[i];
      const cy = spineY[i];
      const cz = spineZ[i];
      const cosH = spineCosH[i];
      const sinH = spineSinH[i];
      const sinP = spineSinP[i];
      const cosP = spineCosP[i];
      const dx = ROAD_HALF_WIDTH * cosH;
      const dz = ROAD_HALF_WIDTH * sinH;

      const nx = -sinH * sinP;
      const ny = cosP;
      const nz = cosH * sinP;

      const v0 = i * 2;
      const v1 = v0 + 1;
      positions[v0 * 3] = cx - dx;
      positions[v0 * 3 + 1] = cy;
      positions[v0 * 3 + 2] = cz - dz;
      positions[v1 * 3] = cx + dx;
      positions[v1 * 3 + 1] = cy;
      positions[v1 * 3 + 2] = cz + dz;

      normals[v0 * 3] = nx;
      normals[v0 * 3 + 1] = ny;
      normals[v0 * 3 + 2] = nz;
      normals[v1 * 3] = nx;
      normals[v1 * 3 + 1] = ny;
      normals[v1 * 3 + 2] = nz;

      const vCoord = spineWorldS[i] / TILE_METERS;
      uvs[v0 * 2] = 0;
      uvs[v0 * 2 + 1] = vCoord;
      uvs[v1 * 2] = 1;
      uvs[v1 * 2 + 1] = vCoord;
    }
    posAttr.needsUpdate = true;
    normAttr.needsUpdate = true;
    uvAttr.needsUpdate = true;
  }

  return { mesh, update };
}

// Independent per-segment barrier/rail ribbon (allows razor-clean cuts at Staging Area merge opening!)
// Each segment renders 2 visible faces: top face + inward road-facing face (8 verts, 4 tris per segment)
function createCurvedBarrierRibbon(material, uInner, uOuter, yBottom, yTop, isRightSide) {
  const vertsPerSeg = 8;
  const trisPerSeg = 4;
  const positions = new Float32Array(SEG_COUNT * vertsPerSeg * 3);
  const normals = new Float32Array(SEG_COUNT * vertsPerSeg * 3);
  const uvs = new Float32Array(SEG_COUNT * vertsPerSeg * 2);
  const indices = new Uint16Array(SEG_COUNT * trisPerSeg * 3);

  for (let i = 0; i < SEG_COUNT; i++) {
    const base = i * vertsPerSeg;
    const idx = i * trisPerSeg * 3;
    // Face 1: inward road-facing vertical wall (verts 0..3)
    if (isRightSide) {
      indices[idx] = base + 0;
      indices[idx + 1] = base + 3;
      indices[idx + 2] = base + 2;
      indices[idx + 3] = base + 0;
      indices[idx + 4] = base + 1;
      indices[idx + 5] = base + 3;
    } else {
      indices[idx] = base + 0;
      indices[idx + 1] = base + 2;
      indices[idx + 2] = base + 3;
      indices[idx + 3] = base + 0;
      indices[idx + 4] = base + 3;
      indices[idx + 5] = base + 1;
    }
    // Face 2: top horizontal cap (verts 4..7)
    if (isRightSide) {
      indices[idx + 6] = base + 4;
      indices[idx + 7] = base + 5;
      indices[idx + 8] = base + 7;
      indices[idx + 9] = base + 4;
      indices[idx + 10] = base + 7;
      indices[idx + 11] = base + 6;
    } else {
      indices[idx + 6] = base + 4;
      indices[idx + 7] = base + 7;
      indices[idx + 8] = base + 5;
      indices[idx + 9] = base + 4;
      indices[idx + 10] = base + 6;
      indices[idx + 11] = base + 7;
    }
  }

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  const normAttr = new THREE.BufferAttribute(normals, 3);
  const uvAttr = new THREE.BufferAttribute(uvs, 2);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  normAttr.setUsage(THREE.DynamicDrawUsage);
  uvAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('normal', normAttr);
  geo.setAttribute('uv', uvAttr);
  geo.setIndex(new THREE.BufferAttribute(indices, 1));

  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;

  const p0In = { x: 0, y: 0, z: 0, heading: 0, pitch: 0 };
  const p1In = { x: 0, y: 0, z: 0, heading: 0, pitch: 0 };
  const p0Out = { x: 0, y: 0, z: 0, heading: 0, pitch: 0 };
  const p1Out = { x: 0, y: 0, z: 0, heading: 0, pitch: 0 };

  function writeVert(vIdx, x, y, z, nx, ny, nz, u, v) {
    positions[vIdx * 3] = x;
    positions[vIdx * 3 + 1] = y;
    positions[vIdx * 3 + 2] = z;
    normals[vIdx * 3] = nx;
    normals[vIdx * 3 + 1] = ny;
    normals[vIdx * 3 + 2] = nz;
    uvs[vIdx * 2] = u;
    uvs[vIdx * 2 + 1] = v;
  }

  function update() {
    const nSign = isRightSide ? -1 : 1;
    for (let i = 0; i < SEG_COUNT; i++) {
      const w0 = spineWorldS[i];
      const w1 = spineWorldS[i + 1];
      const wMid = (w0 + w1) * 0.5;
      const base = i * vertsPerSeg;

      // Cleanly cut out the right-side barrier across the Lap-1 Staging Area merge opening!
      const hideSeg = isRightSide && wMid > STAGING_OPEN_W && wMid < STAGING_MERGE_END_W;
      if (hideSeg) {
        for (let k = 0; k < vertsPerSeg; k++) {
          writeVert(base + k, 0, -40, 0, 0, 1, 0, 0, 0);
        }
        continue;
      }

      const cx0 = spineX[i], cy0 = spineY[i], cz0 = spineZ[i], c0 = spineCosH[i], s0 = spineSinH[i];
      const cx1 = spineX[i + 1], cy1 = spineY[i + 1], cz1 = spineZ[i + 1], c1 = spineCosH[i + 1], s1 = spineSinH[i + 1];

      const in0X = cx0 + uInner * c0, in0Z = cz0 + uInner * s0;
      const in1X = cx1 + uInner * c1, in1Z = cz1 + uInner * s1;
      const out0X = cx0 + uOuter * c0, out0Z = cz0 + uOuter * s0;
      const out1X = cx1 + uOuter * c1, out1Z = cz1 + uOuter * s1;

      const nx0 = nSign * c0;
      const nz0 = nSign * s0;
      const nx1 = nSign * c1;
      const nz1 = nSign * s1;

      const u0 = w0 / 9.5;
      const u1 = w1 / 9.5;

      // Inward side face
      writeVert(base + 0, in0X, cy0 + yBottom, in0Z, nx0, 0, nz0, u0, 0);
      writeVert(base + 1, in0X, cy0 + yTop, in0Z, nx0, 0, nz0, u0, 1);
      writeVert(base + 2, in1X, cy1 + yBottom, in1Z, nx1, 0, nz1, u1, 0);
      writeVert(base + 3, in1X, cy1 + yTop, in1Z, nx1, 0, nz1, u1, 1);

      // Top face
      writeVert(base + 4, in0X, cy0 + yTop, in0Z, 0, 1, 0, u0, 0);
      writeVert(base + 5, out0X, cy0 + yTop, out0Z, 0, 1, 0, u0, 0.35);
      writeVert(base + 6, in1X, cy1 + yTop, in1Z, 0, 1, 0, u1, 0);
      writeVert(base + 7, out1X, cy1 + yTop, out1Z, 0, 1, 0, u1, 0.35);
    }
    posAttr.needsUpdate = true;
    normAttr.needsUpdate = true;
    uvAttr.needsUpdate = true;
  }

  return { mesh, update };
}

// ============================================================================
// Dynamic Multi-Band Curved Flank Terrain Ribbon (Elevation + Zone-Aware Vertex Colors!)
// Left flank: Urban -> Nile Water (-15m) -> Golden Desert -> Alex Corniche Promenade + Sandy Beach + Turquoise Sea!
// Right flank: Urban -> Nile Water (-15m) -> Golden Desert -> Alex Corniche Urban Boulevard Sidewalk!
// ============================================================================

function createCurvedFlankTerrain(isRightSide, waterTex) {
  const COLS = 5; // 4 lateral strips per side (Solid Promenade -> Seawall Drop -> Golden Beach -> Turquoise Surf & Sea on left!)
  const QUADS_ACROSS = COLS - 1;
  const vertCount = (SEG_COUNT + 1) * COLS;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices = new Uint16Array(SEG_COUNT * QUADS_ACROSS * 6);

  let idx = 0;
  for (let i = 0; i < SEG_COUNT; i++) {
    for (let c = 0; c < QUADS_ACROSS; c++) {
      const a = i * COLS + c;
      const b = a + 1;
      const cNext = (i + 1) * COLS + c;
      const d = cNext + 1;
      if (isRightSide) {
        indices[idx++] = a;
        indices[idx++] = b;
        indices[idx++] = d;
        indices[idx++] = a;
        indices[idx++] = d;
        indices[idx++] = cNext;
      } else {
        indices[idx++] = a;
        indices[idx++] = d;
        indices[idx++] = b;
        indices[idx++] = a;
        indices[idx++] = cNext;
        indices[idx++] = d;
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  for (let i = 0; i < vertCount; i++) {
    normals[i * 3] = 0;
    normals[i * 3 + 1] = 1;
    normals[i * 3 + 2] = 0;
  }
  const posAttr = new THREE.BufferAttribute(positions, 3);
  const normAttr = new THREE.BufferAttribute(normals, 3);
  const colAttr = new THREE.BufferAttribute(colors, 3);
  const uvAttr = new THREE.BufferAttribute(uvs, 2);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  uvAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('normal', normAttr);
  geo.setAttribute('color', colAttr);
  geo.setAttribute('uv', uvAttr);
  geo.setIndex(new THREE.BufferAttribute(indices, 1));

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: waterTex,
    roughness: 0.56,
    metalness: 0.22,
    envMapIntensity: 1.15,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;

  // Zone palette tables per environment mode (Night / Day / Rain)
  const PALETTES = {
    night: {
      urban: [0.10, 0.13, 0.20],
      nile: [0.05, 0.18, 0.34],
      tunnel: [0.04, 0.05, 0.07],
      desert: [0.44, 0.33, 0.20],
      promenade: [0.24, 0.26, 0.31],
      beach: [0.42, 0.32, 0.20],
      surf: [0.10, 0.36, 0.46],
      sea: [0.04, 0.18, 0.34],
      cornicheCity: [0.17, 0.18, 0.22],
    },
    day: {
      urban: [0.46, 0.50, 0.55],
      nile: [0.10, 0.42, 0.64],
      tunnel: [0.18, 0.20, 0.24],
      desert: [0.88, 0.72, 0.47],
      promenade: [0.68, 0.66, 0.62],
      beach: [0.87, 0.71, 0.46],
      surf: [0.20, 0.74, 0.80],
      sea: [0.06, 0.44, 0.70],
      cornicheCity: [0.58, 0.56, 0.52],
    },
    rain: {
      urban: [0.08, 0.11, 0.17],
      nile: [0.05, 0.16, 0.28],
      tunnel: [0.04, 0.05, 0.07],
      desert: [0.30, 0.24, 0.16],
      promenade: [0.18, 0.21, 0.26],
      beach: [0.30, 0.24, 0.16],
      surf: [0.10, 0.32, 0.40],
      sea: [0.04, 0.17, 0.30],
      cornicheCity: [0.14, 0.16, 0.20],
    },
  };

  let curPalette = PALETTES.night;
  const baseNear = 9.82; // Strictly outside 9.65m road surface, tucked cleanly under 9.47..9.93m barrier cap!
  const uOffsets = [0, 8.8, 9.6, 28.5, 245.0]; // Promenade (0..8.8m), Seawall drop (8.8..9.6m), Golden Beach (9.6..28.5m), Open Sea (28.5..245m)
  const uTexCols = [0, 0.65, 0.72, 2.0, 7.2];

  function setEnv(mode) {
    curPalette = PALETTES[mode] || PALETTES.night;
    mat.roughness = mode === 'day' ? 0.60 : mode === 'rain' ? 0.24 : 0.46;
    mat.metalness = mode === 'day' ? 0.16 : 0.30;
  }

  function update() {
    const pal = curPalette;
    const sign = isRightSide ? 1 : -1;
    for (let i = 0; i <= SEG_COUNT; i++) {
      const worldS = spineWorldS[i];
      const cs = wrapCircuitDistance(Math.max(0, worldS));

      // Compute smooth zone terrain weights
      const wBridge = worldS > 600 ? windowSmooth(cs, 1180, 2500, 140) : 0;
      const wTunnel = worldS > 2000 ? windowSmooth(cs, 2480, 3900, 90) : 0;
      const wDesert = worldS > 3200 ? windowSmooth(cs, 3860, 5420, 140) : 0;
      const wCorniche = worldS > 4800 ? windowSmooth(cs, 5360, 6780, 150) : 0;
      const wUrban = Math.max(0, 1 - wBridge - wTunnel - wDesert - wCorniche);
      const sumW = wUrban + wBridge + wTunnel + wDesert + wCorniche || 1;

      const baseDrop = -0.32 - wBridge * 14.8 - wTunnel * 2.2;
      // On Lap-1 Staging Area (worldS = -25..180), push right flank outside the Staging Area outer wall (u = +25.5)
      const nearAbs = isRightSide && worldS > -25 && worldS < 180 ? 25.5 : baseNear;

      const cx = spineX[i];
      const cy = spineY[i];
      const cz = spineZ[i];
      const cosH = spineCosH[i];
      const sinH = spineSinH[i];
      const vCoord = worldS / 44;

      for (let c = 0; c < COLS; c++) {
        const u = sign * (nearAbs + uOffsets[c]);

        // Corniche profile:
        // Left side (u < 0): Solid stone promenade (c=0..1 at +0.06m) -> 3D seawall drop -> Golden Beach (c=2..3) -> Turquoise Surf & Deep Sea (c=3..4)!
        // Right side (u > 0): Paved coastal boulevard sidewalk (c=0..1) + level apartment block ground (c=2..4)!
        let cornicheY = c <= 1 ? 0.04 : -0.18;
        let cornicheCol = c <= 1 ? pal.promenade : pal.cornicheCity;
        if (!isRightSide) {
          if (c === 0 || c === 1) {
            cornicheY = 0.06;
            cornicheCol = pal.promenade;
          } else if (c === 2) {
            cornicheY = -1.35;
            cornicheCol = pal.beach;
          } else if (c === 3) {
            cornicheY = -2.72;
            cornicheCol = pal.surf;
          } else {
            cornicheY = -2.88;
            cornicheCol = pal.sea;
          }
        }

        const nonCornicheW = wUrban + wBridge + wTunnel + wDesert;
        const yOff = (nonCornicheW * (baseDrop - (c === 4 ? 0.2 : 0)) + wCorniche * cornicheY) / sumW;

        const r =
          (wUrban * pal.urban[0] +
            wBridge * pal.nile[0] +
            wTunnel * pal.tunnel[0] +
            wDesert * pal.desert[0] +
            wCorniche * cornicheCol[0]) /
          sumW;
        const g =
          (wUrban * pal.urban[1] +
            wBridge * pal.nile[1] +
            wTunnel * pal.tunnel[1] +
            wDesert * pal.desert[1] +
            wCorniche * cornicheCol[1]) /
          sumW;
        const b =
          (wUrban * pal.urban[2] +
            wBridge * pal.nile[2] +
            wTunnel * pal.tunnel[2] +
            wDesert * pal.desert[2] +
            wCorniche * cornicheCol[2]) /
          sumW;

        const v = i * COLS + c;
        positions[v * 3] = cx + u * cosH;
        positions[v * 3 + 1] = cy + yOff;
        positions[v * 3 + 2] = cz + u * sinH;

        const farFade = c === 4 ? 0.88 : 1.0;
        colors[v * 3] = r * farFade;
        colors[v * 3 + 1] = g * farFade;
        colors[v * 3 + 2] = b * farFade;

        uvs[v * 2] = uTexCols[c];
        uvs[v * 2 + 1] = vCoord;
      }
    }

    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    uvAttr.needsUpdate = true;
  }

  return { mesh, update, setEnv };
}

// ============================================================================
// Dynamic Curved Al-Azhar Tunnel Shell (Arched Concrete Vault + Tiled Walls!)
// ============================================================================

// Widened, deeply-sealed arched tunnel profile (±11.2m clear of ±10.31m barriers, -0.6m buried wall skirt!)
const TUNNEL_PROFILE = [
  [-11.2, -0.6, 0.0],
  [-11.2, 4.2, 0.24],
  [-10.0, 6.7, 0.34],
  [-5.5, 8.65, 0.43],
  [0.0, 9.25, 0.5],
  [5.5, 8.65, 0.57],
  [10.0, 6.7, 0.66],
  [11.2, 4.2, 0.76],
  [11.2, -0.6, 1.0],
];

function createCurvedTunnelShell(tunnelTex) {
  const ringPts = TUNNEL_PROFILE.length; // 9 points -> 8 wall quads per segment
  const vertsPerSeg = ringPts * 2; // 18
  const quadsPerSeg = ringPts - 1; // 8
  const positions = new Float32Array(SEG_COUNT * vertsPerSeg * 3);
  const normals = new Float32Array(SEG_COUNT * vertsPerSeg * 3);
  const uvs = new Float32Array(SEG_COUNT * vertsPerSeg * 2);
  const indices = new Uint16Array(SEG_COUNT * quadsPerSeg * 6);

  // Precompute inward-facing 2D profile normals
  const profN = [];
  for (let p = 0; p < ringPts; p++) {
    const pPrev = TUNNEL_PROFILE[Math.max(0, p - 1)];
    const pNext = TUNNEL_PROFILE[Math.min(ringPts - 1, p + 1)];
    const du = pNext[0] - pPrev[0];
    const dh = pNext[1] - pPrev[1];
    // Inward normal pointing toward (0, 3.5)
    let nu = dh;
    let nh = -du;
    const len = Math.hypot(nu, nh) || 1;
    nu /= len;
    nh /= len;
    if (nu * (0 - TUNNEL_PROFILE[p][0]) + nh * (3.5 - TUNNEL_PROFILE[p][1]) < 0) {
      nu = -nu;
      nh = -nh;
    }
    profN.push([nu, nh]);
  }

  for (let i = 0; i < SEG_COUNT; i++) {
    const base = i * vertsPerSeg;
    let idx = i * quadsPerSeg * 6;
    for (let q = 0; q < quadsPerSeg; q++) {
      const a0 = base + q;
      const a1 = base + q + 1;
      const b0 = base + ringPts + q;
      const b1 = base + ringPts + q + 1;
      // Inward-facing winding (visible from inside the tunnel!)
      indices[idx++] = a0;
      indices[idx++] = b0;
      indices[idx++] = b1;
      indices[idx++] = a0;
      indices[idx++] = b1;
      indices[idx++] = a1;
    }
  }

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  const normAttr = new THREE.BufferAttribute(normals, 3);
  const uvAttr = new THREE.BufferAttribute(uvs, 2);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  normAttr.setUsage(THREE.DynamicDrawUsage);
  uvAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('normal', normAttr);
  geo.setAttribute('uv', uvAttr);
  geo.setIndex(new THREE.BufferAttribute(indices, 1));

  const mat = new THREE.MeshStandardMaterial({
    map: tunnelTex.map,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: tunnelTex.emissiveMap,
    emissiveIntensity: 1.05,
    roughness: 0.68,
    metalness: 0.14,
    envMapIntensity: 0.65,
    side: THREE.FrontSide, // Strictly inward-facing: prevents exterior-wall overlap on sharp S-curves!
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;

  const pCenter0 = { x: 0, y: 0, z: 0, heading: 0, pitch: 0 };
  const pCenter1 = { x: 0, y: 0, z: 0, heading: 0, pitch: 0 };

  function update(dist, dsStart) {
    if (!circuitSpanOverlaps(dist, dsStart, dsStart + SEG_COUNT * SEG_LEN, TUNNEL_START, TUNNEL_END, 2000)) {
      mesh.visible = false;
      return;
    }
    let anyVisible = false;
    for (let i = 0; i < SEG_COUNT; i++) {
      const w0 = spineWorldS[i];
      const w1 = spineWorldS[i + 1];
      const base = i * vertsPerSeg;

      // Exact sub-segment clipping to [TUNNEL_START, TUNNEL_END] mod CIRCUIT_LENGTH:
      // eliminates 5.5m popping, portal sky gaps, and roof poke-through!
      let c0 = 0;
      let c1 = 0;
      if (w1 > 2000) {
        const lap = Math.floor(Math.max(0, w0) / CIRCUIT_LENGTH);
        const tStart = lap * CIRCUIT_LENGTH + TUNNEL_START;
        const tEnd = lap * CIRCUIT_LENGTH + TUNNEL_END;
        c0 = Math.max(w0, tStart);
        c1 = Math.min(w1, tEnd);
      }

      if (c1 <= c0 + 0.05) {
        for (let k = 0; k < vertsPerSeg; k++) {
          const v = base + k;
          positions[v * 3] = 0;
          positions[v * 3 + 1] = -80;
          positions[v * 3 + 2] = 0;
        }
        continue;
      }

      anyVisible = true;
      let cx0, cy0, cz0, cos0, sin0;
      let cx1, cy1, cz1, cos1, sin1;
      if (c0 === w0) {
        cx0 = spineX[i]; cy0 = spineY[i]; cz0 = spineZ[i]; cos0 = spineCosH[i]; sin0 = spineSinH[i];
      } else {
        projectHighwayPoint(0, 0, c0 - dist, pCenter0);
        cx0 = pCenter0.x; cy0 = pCenter0.y; cz0 = pCenter0.z;
        cos0 = Math.cos(pCenter0.heading); sin0 = Math.sin(pCenter0.heading);
      }
      if (c1 === w1) {
        cx1 = spineX[i + 1]; cy1 = spineY[i + 1]; cz1 = spineZ[i + 1]; cos1 = spineCosH[i + 1]; sin1 = spineSinH[i + 1];
      } else {
        projectHighwayPoint(0, 0, c1 - dist, pCenter1);
        cx1 = pCenter1.x; cy1 = pCenter1.y; cz1 = pCenter1.z;
        cos1 = Math.cos(pCenter1.heading); sin1 = Math.sin(pCenter1.heading);
      }
      const uTex0 = c0 / 14;
      const uTex1 = c1 / 14;

      for (let p = 0; p < ringPts; p++) {
        const [pu, ph, pv] = TUNNEL_PROFILE[p];
        const [nu, nh] = profN[p];

        const vA = base + p;
        positions[vA * 3] = cx0 + pu * cos0;
        positions[vA * 3 + 1] = cy0 + ph;
        positions[vA * 3 + 2] = cz0 + pu * sin0;
        normals[vA * 3] = nu * cos0;
        normals[vA * 3 + 1] = nh;
        normals[vA * 3 + 2] = nu * sin0;
        uvs[vA * 2] = uTex0;
        uvs[vA * 2 + 1] = pv;

        const vB = base + ringPts + p;
        positions[vB * 3] = cx1 + pu * cos1;
        positions[vB * 3 + 1] = cy1 + ph;
        positions[vB * 3 + 2] = cz1 + pu * sin1;
        normals[vB * 3] = nu * cos1;
        normals[vB * 3 + 1] = nh;
        normals[vB * 3 + 2] = nu * sin1;
        uvs[vB * 2] = uTex1;
        uvs[vB * 2 + 1] = pv;
      }
    }

    mesh.visible = anyVisible;
    if (anyVisible) {
      posAttr.needsUpdate = true;
      normAttr.needsUpdate = true;
      uvAttr.needsUpdate = true;
    }
  }

  return { mesh, mat, update };
}

// ============================================================================
// Grand Concrete Tunnel Entry / Exit Portal Builder
// ============================================================================

function buildTunnelPortal(signTex, concreteMat, rockMat, isExit = false) {
  const g = new THREE.Group();

  // Heavy left & right concrete portal buttresses framing the ±11.2m tunnel walls (buried -1.5m so they never float on grades!)
  const sideGeo = new THREE.BoxGeometry(5.6, 15.6, 5.4);
  const leftButtress = new THREE.Mesh(sideGeo, concreteMat);
  leftButtress.position.set(-13.85, 6.3, 0);
  const rightButtress = new THREE.Mesh(sideGeo, concreteMat);
  rightButtress.position.set(13.85, 6.3, 0);
  g.add(leftButtress, rightButtress);

  // Thick concrete overhead portal lintel beam (bottom at y=9.35, cleanly ABOVE the 9.25m vault ceiling -> zero Z-fighting!)
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(33.4, 4.8, 5.4), concreteMat);
  lintel.position.set(0, 11.75, 0);
  g.add(lintel);

  // Dark sculptural rock/overpass ridge mound crowning the portal outside the tunnel shell
  const cap = new THREE.Mesh(new THREE.BoxGeometry(72, 10.0, 16), rockMat);
  cap.position.set(0, 17.8, isExit ? 6.5 : -6.5);
  g.add(cap);

  const slopeL = new THREE.Mesh(new THREE.BoxGeometry(24, 16, 16), rockMat);
  slopeL.position.set(-26.5, 6.5, isExit ? 6.5 : -6.5);
  const slopeR = new THREE.Mesh(new THREE.BoxGeometry(24, 16, 16), rockMat);
  slopeR.position.set(26.5, 6.5, isExit ? 6.5 : -6.5);
  g.add(slopeL, slopeR);

  if (isExit) {
    // Exit Portal: crisp overhead fascia sign framed cleanly inside the 9.25m arch opening facing exiting drivers (+Z)
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(12.2, 1.85),
      new THREE.MeshBasicMaterial({ map: signTex, toneMapped: false })
    );
    sign.position.set(0, 8.15, 2.74);
    g.add(sign);

    const browLed = new THREE.Mesh(
      new THREE.BoxGeometry(12.6, 0.16, 0.24),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0.55, 1.85, 1.25), toneMapped: false })
    );
    browLed.position.set(0, 7.16, 2.74);
    g.add(browLed);
  } else {
    // Entry Portal: grand illuminated bilingual fascia sign on the concrete lintel above the arch opening (+Z)
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(16.8, 3.4),
      new THREE.MeshBasicMaterial({ map: signTex, toneMapped: false })
    );
    sign.position.set(0, 11.75, 2.78);
    g.add(sign);

    // Warm architectural portal brow LED strip
    const browLed = new THREE.Mesh(
      new THREE.BoxGeometry(22.2, 0.22, 0.35),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(1.85, 1.38, 0.70), toneMapped: false })
    );
    browLed.position.set(0, 9.42, 2.74);
    g.add(browLed);
  }

  return g;
}

// ============================================================================
// Tahya Masr Nile Cable-Stayed Suspension Bridge Pylon Builder
// ============================================================================

function buildBridgePylon(concreteMat, ledMat, beaconMat) {
  const g = new THREE.Group();

  // Twin massive A-frame concrete legs rising outside the ±10.31m barriers from -18m (Nile piers) to +54m apex!
  const legGeo = new THREE.BoxGeometry(2.4, 72, 3.4);
  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(legGeo, concreteMat);
    leg.position.set(side * 12.0, 17.0, 0);
    leg.rotation.z = side * 0.085; // Clean A-frame taper keeping cables well outside all 5 lanes!
    g.add(leg);

    // Lower river pier plinth
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(4.2, 18, 6.4), concreteMat);
    plinth.position.set(side * 13.4, -9.5, 0);
    g.add(plinth);

    // Vertical glowing cyan/gold architectural LED accent strip up each pylon face
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.38, 52, 0.38), ledMat);
    strip.position.set(side * 11.1, 25.5, 1.85);
    strip.rotation.z = side * 0.085;
    g.add(strip);
  }

  // Three horizontal structural portal crossbeams connecting the A-frame legs
  const beamLow = new THREE.Mesh(new THREE.BoxGeometry(23.6, 2.0, 2.6), concreteMat);
  beamLow.position.set(0, 14.5, 0);
  const beamMid = new THREE.Mesh(new THREE.BoxGeometry(20.6, 2.2, 2.6), concreteMat);
  beamMid.position.set(0, 32.0, 0);
  const beamTop = new THREE.Mesh(new THREE.BoxGeometry(17.4, 3.4, 3.2), concreteMat);
  beamTop.position.set(0, 50.5, 0);
  g.add(beamLow, beamMid, beamTop);

  // Glowing crown LED bar + red aviation warning beacon atop the pylon
  const crownLed = new THREE.Mesh(new THREE.BoxGeometry(16.8, 0.55, 3.5), ledMat);
  crownLed.position.set(0, 52.3, 0);
  const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.9), beaconMat);
  beacon.position.set(0, 54.0, 0);
  g.add(crownLed, beacon);

  return g;
}

// ============================================================================
// Main Scenery Factory Export
// ============================================================================

export function createHighwayScenery(scene, maxAnisotropy, shared) {
  const { roadMat, barrierMat, barrierMatRight, railMetalMat, poleMat } = shared;

  // 1. Curved dynamic 5-lane road + concrete barriers + brushed steel rails
  const roadRibbon = createCurvedRoadRibbon(roadMat);
  const leftBarrier = createCurvedBarrierRibbon(barrierMat, -(GUARDRAIL_X + 0.02), -(GUARDRAIL_X + 0.48), 0, 0.66, false);
  const leftRail = createCurvedBarrierRibbon(railMetalMat, -(GUARDRAIL_X - 0.08), -(GUARDRAIL_X + 0.06), 0.64, 0.88, false);
  const rightBarrier = createCurvedBarrierRibbon(barrierMatRight, GUARDRAIL_X + 0.02, GUARDRAIL_X + 0.48, 0, 0.66, true);
  const rightRail = createCurvedBarrierRibbon(railMetalMat, GUARDRAIL_X - 0.08, GUARDRAIL_X + 0.06, 0.64, 0.88, true);

  scene.add(roadRibbon.mesh, leftBarrier.mesh, leftRail.mesh, rightBarrier.mesh, rightRail.mesh);

  // 2. Dynamic Curved Zone-Aware Left & Right Flank Terrains (City -> Nile Water -> Desert -> Coast/Sea!)
  const waterTex = createWaterTexture(maxAnisotropy);
  const leftFlank = createCurvedFlankTerrain(false, waterTex, maxAnisotropy);
  const rightFlank = createCurvedFlankTerrain(true, waterTex, maxAnisotropy);
  scene.add(leftFlank.mesh, rightFlank.mesh);

  // 3. Al-Azhar Curved Tunnel Shell + Portals + Instanced Ribs, Ceiling Lights & Exit Signs
  const tunnelTex = createTunnelTextures(maxAnisotropy);
  const tunnelShell = createCurvedTunnelShell(tunnelTex);
  scene.add(tunnelShell.mesh);

  const portalConcreteMat = new THREE.MeshStandardMaterial({
    color: 0x525a68,
    roughness: 0.78,
    metalness: 0.12,
  });
  const portalRockMat = new THREE.MeshStandardMaterial({
    color: 0x2a2f3a,
    roughness: 0.92,
    metalness: 0.06,
  });

  const entrySignTex = createPortalSignTexture('AL-AZHAR TUNNEL', 'نفق الأزهر', '', '#0e3c62', true);
  const exitSignTex = createPortalSignTexture('GIZA PLATEAU', 'هضبة الجيزة', 'PYRAMIDS EXPRESSWAY  •  OPEN ROAD AHEAD ↑', '#0b4b32', false);

  const entryPortal = buildTunnelPortal(entrySignTex, portalConcreteMat, portalRockMat, false);
  const exitPortal = buildTunnelPortal(exitSignTex, portalConcreteMat, portalRockMat, true);
  entryPortal.visible = false;
  exitPortal.visible = false;
  scene.add(entryPortal, exitPortal);

  // Instanced Tunnel Ceiling Light Bars, Side Pilasters, Jet Fans & Green Emergency Exit Doors
  // Sized strictly inside the widened ±11.2m × 9.25m curved vault so ZERO fixtures ever poke through walls or ceiling!
  const TUNNEL_FIXTURE_SPACING = 22;
  const TUNNEL_FIXTURE_SLOTS = 18;
  const tunnelLightBarGeo = new THREE.BoxGeometry(0.38, 0.14, 7.2);
  const tunnelLightBarMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.85, 1.56, 1.22),
    toneMapped: false,
  });
  const tunnelRibPillarGeo = new THREE.BoxGeometry(0.50, 4.3, 0.58);
  const tunnelRibBeamGeo = new THREE.BoxGeometry(10.0, 0.42, 0.56);
  const tunnelRibMat = new THREE.MeshStandardMaterial({
    color: 0x2b313c,
    roughness: 0.72,
    metalness: 0.2,
  });
  const tunnelExitGeo = new THREE.BoxGeometry(0.16, 2.1, 1.4);
  const tunnelExitMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.26, 1.85, 0.76),
    toneMapped: false,
  });
  const tunnelFanGeo = new THREE.CylinderGeometry(0.48, 0.48, 2.2, 8);
  tunnelFanGeo.rotateX(Math.PI / 2);

  const tunnelLightInst = new THREE.InstancedMesh(tunnelLightBarGeo, tunnelLightBarMat, TUNNEL_FIXTURE_SLOTS * 2);
  const tunnelPillarInst = new THREE.InstancedMesh(tunnelRibPillarGeo, tunnelRibMat, TUNNEL_FIXTURE_SLOTS * 2);
  const tunnelBeamInst = new THREE.InstancedMesh(tunnelRibBeamGeo, tunnelRibMat, TUNNEL_FIXTURE_SLOTS);
  const tunnelExitInst = new THREE.InstancedMesh(tunnelExitGeo, tunnelExitMat, TUNNEL_FIXTURE_SLOTS);
  const tunnelFanInst = new THREE.InstancedMesh(tunnelFanGeo, poleMat, TUNNEL_FIXTURE_SLOTS);
  tunnelLightInst.frustumCulled = false;
  tunnelPillarInst.frustumCulled = false;
  tunnelBeamInst.frustumCulled = false;
  tunnelExitInst.frustumCulled = false;
  tunnelFanInst.frustumCulled = false;
  scene.add(tunnelLightInst, tunnelPillarInst, tunnelBeamInst, tunnelExitInst, tunnelFanInst);

  // 4. Tahya Masr Nile Cable-Stayed Suspension Bridge (3 Monumental Pylons + Fanned Stay Cables!)
  const bridgeConcreteMat = new THREE.MeshStandardMaterial({
    color: 0xbac4d4,
    roughness: 0.58,
    metalness: 0.18,
  });
  const bridgeCableMat = new THREE.MeshStandardMaterial({
    color: 0xd0dced,
    roughness: 0.26,
    metalness: 0.86,
    envMapIntensity: 1.4,
  });
  const bridgeLedMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.42, 1.75, 2.25),
    toneMapped: false,
  });
  const bridgeBeaconMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.4, 0.22, 0.32),
    toneMapped: false,
  });

  const BRIDGE_PYLON_CS = [1460, 1840, 2220];
  const bridgePylons = BRIDGE_PYLON_CS.map((csPos) => {
    const pylon = buildBridgePylon(bridgeConcreteMat, bridgeLedMat, bridgeBeaconMat);
    pylon.visible = false;
    scene.add(pylon);
    return { csPos, group: pylon };
  });

  // Dynamic curve-following GPU-instanced stay cables (72 cables in 1 draw call, locked to LEFT & RIGHT outer guardrails!)
  const BRIDGE_CABLE_SPECS = [];
  for (let pIdx = 0; pIdx < BRIDGE_PYLON_CS.length; pIdx++) {
    for (const side of [-1, 1]) {
      for (const sDir of [-1, 1]) {
        for (let c = 0; c < 6; c++) {
          const anchorY = 27.0 + c * 4.2;
          const anchorU = side * (12.0 - (anchorY - 17.0) * 0.085);
          const sOffset = sDir * (18 + c * 15); // 18..93m along curved deck
          const deckU = side * (GUARDRAIL_X + 1.35); // Cleanly mounted on outer deck stay-brackets outside ±10.31m barriers!
          BRIDGE_CABLE_SPECS.push({ pIdx, anchorU, anchorY, sOffset, deckU });
        }
      }
    }
  }
  const bridgeCableGeo = new THREE.CylinderGeometry(0.09, 0.09, 1, 5);
  const bridgeCableInst = new THREE.InstancedMesh(bridgeCableGeo, bridgeCableMat, BRIDGE_CABLE_SPECS.length);
  bridgeCableInst.frustumCulled = false;
  bridgeCableInst.visible = false;
  scene.add(bridgeCableInst);

  // 5. Giza Desert: The 3 Great Pyramids of Giza on the LEFT + Sculpted Golden Sand Mountains on the RIGHT!
  const pyramidTex = createPyramidLimestoneTexture(maxAnisotropy);
  const pyramidMat = new THREE.MeshStandardMaterial({
    map: pyramidTex,
    color: 0xe6c88e,
    emissive: new THREE.Color(0x5e3e16), // Warm golden Giza Sound & Light architectural night uplighting!
    emissiveIntensity: 0.60,
    roughness: 0.84,
    metalness: 0.06,
  });

  // All 3 Great Pyramids positioned heroically on the LEFT side (u < 0), >= 74m clear of the road!
  const PYRAMID_SPECS = [
    { cs: 4320, u: -152, radius: 78, height: 92 }, // Khufu (Great Pyramid)
    { cs: 4680, u: -196, radius: 70, height: 84 }, // Khafre
    { cs: 5000, u: -136, radius: 46, height: 54 }, // Menkaure
  ];
  const pyramids = PYRAMID_SPECS.map((spec) => {
    const geo = new THREE.ConeGeometry(spec.radius, spec.height, 4);
    geo.rotateY(Math.PI / 4);
    const mesh = new THREE.Mesh(geo, pyramidMat);
    mesh.visible = false;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return { spec, mesh };
  });

  // Sculpted Golden Sahara Sand Mountains & Rolling Dunes exclusively on the RIGHT side (u > 0, Zone 4: 3930..5360m)!
  // Hard mathematical clearance: u >= 30 + max(sx, sz) -> EVERY single sand vertex stays >= 30m from road center (>20m outside right barrier)!
  const MESA_SPECS = [];
  // Foreground rolling golden dune ridges along right desert plain (22 dunes, inner base >= +30m!)
  for (let i = 0; i < 22; i++) {
    const h = ((i * 2654435761 + 17) >>> 0);
    const cs = 3935 + i * 64 + (h % 20);
    const sx = 14 + ((h >>> 8) % 10); // radius 14..23m
    const sy = 9 + ((h >>> 12) % 10); // height 9..18m
    const sz = 18 + ((h >>> 16) % 10); // radius 18..27m
    const maxR = Math.max(sx, sz);
    const u = 30 + maxR + ((h >>> 4) % 14); // inner base edge strictly >= +30m!
    MESA_SPECS.push({ cs, u, sx, sy, sz, yaw: ((h % 100) / 100) * Math.PI });
  }
  // Towering background Sand Mountains rising dramatically on the right horizon (24 grand peaks, inner base >= +58m!)
  for (let i = 0; i < 24; i++) {
    const h = ((i * 2246822519 + 97) >>> 0);
    const cs = 3925 + i * 61 + (h % 18);
    const sx = 32 + ((h >>> 8) % 20); // radius 32..51m
    const sy = 28 + ((h >>> 12) % 30); // height 28..57m
    const sz = 36 + ((h >>> 16) % 22); // radius 36..57m
    const maxR = Math.max(sx, sz);
    const u = 58 + maxR + ((h >>> 4) % 36); // inner base edge strictly >= +58m!
    MESA_SPECS.push({ cs, u, sx, sy, sz, yaw: ((h % 100) / 100) * Math.PI });
  }
  const desertSandTex = createDesertSandTexture(maxAnisotropy);
  const mesaGeo = createSandMountainGeometry();
  const mesaMat = new THREE.MeshStandardMaterial({
    map: desertSandTex,
    color: 0xdcb474,
    emissive: new THREE.Color(0x3a2610),
    emissiveIntensity: 0.24,
    roughness: 0.92,
    metalness: 0.04,
  });
  const mesaInst = new THREE.InstancedMesh(mesaGeo, mesaMat, MESA_SPECS.length);
  mesaInst.frustumCulled = false;
  scene.add(mesaInst);

  // 6. Authentic Alexandria Coastal Corniche (Zone 5: 5400..6780m):
  // LEFT side (u < 0): Promenade + White/Terracotta Beach Pergolas/Gazebos + Golden Beach + Foaming Mediterranean Sea!
  // RIGHT side (u > 0): Dense Curving Wall of Cream / Sandy-Beige / Terracotta Alexandria Seafront Apartment High-Rises!
  const alexAptTex = createAlexandriaApartmentTextures(maxAnisotropy);
  const cornicheBldgMat = new THREE.MeshStandardMaterial({
    map: alexAptTex.map,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: alexAptTex.emissiveMap,
    emissiveIntensity: 0.95,
    roughness: 0.82,
    metalness: 0.08,
  });
  const CORNICHE_PALETTE = [
    0xf2dfc0, // sunlit Alexandria sandy cream
    0xe5c18d, // warm Mediterranean ochre-beige
    0xdca47a, // coastal terracotta-peach
    0xf0e9dc, // classic limestone off-white
    0xd4ae7e, // warm golden tan
  ];
  const CORNICHE_BLDG_SPECS = [];
  // Front seafront avenue wall of shoulder-to-shoulder Alexandria apartment towers (62 buildings, front wall >= +19.2m!)
  for (let i = 0; i < 62; i++) {
    const h = ((i * 2654435761 + 53) >>> 0);
    const cs = 5400 + i * 21.6;
    const sx = 15 + (h % 6); // depth 15..20m
    const sy = 36 + ((h >>> 4) % 30); // height 36..65m (12..21 stories)
    const sz = 20 + ((h >>> 10) % 3); // width along road 20..22m
    const u = 19.2 + sx * 0.5 + ((h >>> 14) % 3); // front facade strictly >= +19.2m (>9m outside right barrier!)
    const tint = CORNICHE_PALETTE[i % CORNICHE_PALETTE.length];
    CORNICHE_BLDG_SPECS.push({ cs, u, sx, sy, sz, tint });
  }
  // Second staggered urban skyline row behind front buildings (32 taller residential blocks, front wall >= +43m!)
  for (let i = 0; i < 32; i++) {
    const h = ((i * 2246822519 + 131) >>> 0);
    const cs = 5412 + i * 41.5;
    const sx = 18 + (h % 7);
    const sy = 44 + ((h >>> 5) % 28);
    const sz = 22 + ((h >>> 11) % 7);
    const u = 43 + sx * 0.5 + ((h >>> 15) % 10);
    const tint = CORNICHE_PALETTE[(i + 2) % CORNICHE_PALETTE.length];
    CORNICHE_BLDG_SPECS.push({ cs, u, sx, sy, sz, tint });
  }
  const cornicheBldgGeo = new THREE.BoxGeometry(1, 1, 1);
  // Map top (+Y) & bottom (-Y) roof/base UVs to solid plaster border ( zero roof window glow!)
  const bldgUv = cornicheBldgGeo.attributes.uv;
  for (let v = 8; v < 16; v++) {
    bldgUv.setXY(v, 0.02, 0.99);
  }
  const cornicheBldgInst = new THREE.InstancedMesh(cornicheBldgGeo, cornicheBldgMat, CORNICHE_BLDG_SPECS.length);
  cornicheBldgInst.frustumCulled = false;
  const _bldgColor = new THREE.Color();
  for (let i = 0; i < CORNICHE_BLDG_SPECS.length; i++) {
    _bldgColor.setHex(CORNICHE_BLDG_SPECS[i].tint);
    cornicheBldgInst.setColorAt(i, _bldgColor);
  }
  if (cornicheBldgInst.instanceColor) cornicheBldgInst.instanceColor.needsUpdate = true;
  cornicheBldgInst.visible = false;
  scene.add(cornicheBldgInst);

  // Left Promenade Staggered Double-Row Red-Roofed White Beach Pergolas / Gazebos (u = -12.9m & -16.1m, matching Corniche photo!)
  const GAZEBO_SPECS = [];
  for (let cs = 5420; cs <= 6716; cs += 36) {
    GAZEBO_SPECS.push({ cs, u: -12.9 });
    GAZEBO_SPECS.push({ cs: cs + 18, u: -16.1 });
  }
  const gazeboRoofGeo = new THREE.ConeGeometry(1.85, 1.10, 4);
  gazeboRoofGeo.rotateY(Math.PI / 4);
  const gazeboRoofMat = new THREE.MeshStandardMaterial({
    color: 0xc95b3c, // Terracotta roof tiles matching real Corniche photo!
    roughness: 0.78,
    metalness: 0.06,
  });
  const gazeboPillarGeo = new THREE.BoxGeometry(0.22, 2.55, 0.22);
  const gazeboPillarMat = new THREE.MeshStandardMaterial({
    color: 0xf0ece2,
    emissive: new THREE.Color(0x3a2e1c),
    emissiveIntensity: 0.25,
    roughness: 0.70,
    metalness: 0.05,
  });
  const gazeboRoofInst = new THREE.InstancedMesh(gazeboRoofGeo, gazeboRoofMat, GAZEBO_SPECS.length);
  const gazeboPillarInst = new THREE.InstancedMesh(gazeboPillarGeo, gazeboPillarMat, GAZEBO_SPECS.length * 4);
  gazeboRoofInst.frustumCulled = false;
  gazeboPillarInst.frustumCulled = false;
  gazeboRoofInst.visible = false;
  gazeboPillarInst.visible = false;
  scene.add(gazeboRoofInst, gazeboPillarInst);

  // Left Mediterranean Foaming White Wave Crests rolling onto the Golden Beach (u = -42m .. -96m!)
  const SURF_SPECS = [];
  const surfLanes = [-42, -64, -92];
  for (let r = 0; r < surfLanes.length; r++) {
    const uBase = surfLanes[r];
    for (let cs = 5400 + r * 18; cs <= 6755; cs += 54) {
      SURF_SPECS.push({
        cs,
        u: uBase - ((cs * 7) % 6),
        sx: 8 + r * 2.5,
        sz: 46 + (r % 2) * 8,
      });
    }
  }
  const surfGeo = new THREE.PlaneGeometry(1, 1);
  surfGeo.rotateX(-Math.PI / 2);
  const surfMat = new THREE.MeshBasicMaterial({
    map: createMediterraneanSurfTexture(),
    color: 0xffffff,
    transparent: true,
    opacity: 0.76,
    depthWrite: false,
  });
  const surfInst = new THREE.InstancedMesh(surfGeo, surfMat, SURF_SPECS.length);
  surfInst.frustumCulled = false;
  surfInst.visible = false;
  scene.add(surfInst);

  // Palm Trees (Zone 4 Desert right-shoulder palms at +16.8m + Zone 5 Corniche boulevard palms at +14.8m & -16.5m!)
  const PALM_SPECS = [];
  for (let cs = 4000; cs <= 5320; cs += 62) {
    PALM_SPECS.push({ cs, u: 16.8, h: 7.6 + ((cs * 7) % 3) });
  }
  for (let cs = 5415; cs <= 6735; cs += 48) {
    PALM_SPECS.push({ cs, u: 14.8, h: 8.2 + ((cs * 11) % 3) }); // Right apartment boulevard palms
    if (cs % 96 === 39) {
      PALM_SPECS.push({ cs: cs + 20, u: -16.6, h: 7.8 }); // Occasional left seawall palms
    }
  }
  const palmTrunkGeo = new THREE.CylinderGeometry(0.16, 0.28, 1, 6);
  const palmTrunkMat = new THREE.MeshStandardMaterial({ color: 0x5c422c, roughness: 0.9 });
  const palmCrownGeo = new THREE.ConeGeometry(2.8, 2.2, 6);
  const palmCrownMat = new THREE.MeshStandardMaterial({ color: 0x1f5232, roughness: 0.78 });
  const palmTrunkInst = new THREE.InstancedMesh(palmTrunkGeo, palmTrunkMat, PALM_SPECS.length);
  const palmCrownInst = new THREE.InstancedMesh(palmCrownGeo, palmCrownMat, PALM_SPECS.length);
  palmTrunkInst.frustumCulled = false;
  palmCrownInst.frustumCulled = false;
  scene.add(palmTrunkInst, palmCrownInst);

  // 7. Zone-Specific Bilingual Overhead Highway Gantry Materials (1 per zone!)
  const zoneGantryMats = {};
  for (let i = 0; i < HIGHWAY_ZONES.length; i++) {
    const z = HIGHWAY_ZONES[i];
    zoneGantryMats[z.id] = new THREE.MeshBasicMaterial({ map: createZoneGantrySignTexture(z) });
  }

  function getGantrySignMaterial(worldS) {
    const z = getZoneAt(worldS);
    return zoneGantryMats[z.id] || zoneGantryMats.cairo;
  }

  function setEnvironment(mode) {
    const isDay = mode === 'day';
    const isRain = mode === 'rain';

    leftFlank.setEnv(mode);
    rightFlank.setEnv(mode);

    portalConcreteMat.color.setHex(isDay ? 0x9fa8b4 : isRain ? 0x3b4352 : 0x525a68);
    portalRockMat.color.setHex(isDay ? 0x6b675c : isRain ? 0x202530 : 0x2a2f3a);
    tunnelShell.mat.emissiveIntensity = isDay ? 0.85 : 1.15;

    bridgeConcreteMat.color.setHex(isDay ? 0xdce2ec : isRain ? 0x7c8a9e : 0xbac4d4);
    bridgeLedMat.color.setRGB(
      isDay ? 0.32 : 0.42,
      isDay ? 0.72 : 1.75,
      isDay ? 0.95 : 2.25
    );

    pyramidMat.color.setHex(isDay ? 0xf2d8a6 : isRain ? 0x94846e : 0xdcb878);
    pyramidMat.emissiveIntensity = isDay ? 0.0 : isRain ? 0.28 : 0.62;
    mesaMat.color.setHex(isDay ? 0xf0cfa0 : isRain ? 0x625444 : 0x947044);
    mesaMat.emissiveIntensity = isDay ? 0.0 : isRain ? 0.10 : 0.28;

    cornicheBldgMat.color.setHex(isDay ? 0xffffff : isRain ? 0x868c98 : 0xa8aebc);
    cornicheBldgMat.emissiveIntensity = isDay ? 0.0 : isRain ? 1.15 : 1.05;
    gazeboRoofMat.color.setHex(isDay ? 0xd45e3c : isRain ? 0x6e3426 : 0x8c4230);
    gazeboPillarMat.color.setHex(isDay ? 0xf4f0e6 : isRain ? 0x8890a0 : 0xa6aebe);
    gazeboPillarMat.emissiveIntensity = isDay ? 0.0 : 0.35;
    surfMat.color.setHex(isDay ? 0xffffff : isRain ? 0x88b0c8 : 0x9cc8e0);
    surfMat.opacity = isDay ? 0.82 : 0.42;

    palmTrunkMat.color.setHex(isDay ? 0x7a593a : 0x3a2a1c);
    palmCrownMat.color.setHex(isDay ? 0x2d7846 : isRain ? 0x163824 : 0x1a442a);
  }

  function update(dist, rearViewActive) {
    const span = SEG_COUNT * SEG_LEN;
    const dsStart = rearViewActive ? -(span - 40) : -40;
    const visMin = dsStart - 20;
    const visMax = dsStart + span + 35;

    // 1. Evaluate shared road spine ONCE, then update road, barriers, flank terrain & tunnel shell!
    updateSharedSpine(dist, dsStart);
    roadRibbon.update();
    leftBarrier.update();
    leftRail.update();
    rightBarrier.update();
    rightRail.update();
    leftFlank.update();
    rightFlank.update();
    tunnelShell.update(dist, dsStart);

    // 2. Position Al-Azhar Tunnel Entry & Exit Portals (snugly outside exact vault ends -> zero Z-fighting!)
    const entryDs = nearestCircuitDelta(dist, TUNNEL_START - 0.5, 2000);
    if (entryDs >= visMin && entryDs <= visMax) {
      projectHighwayPoint(0, 0, entryDs, _pA);
      entryPortal.visible = true;
      entryPortal.position.set(_pA.x, _pA.y, _pA.z);
      entryPortal.rotation.order = 'YXZ';
      entryPortal.rotation.y = -_pA.heading;
      entryPortal.rotation.x = _pA.pitch;
    } else {
      entryPortal.visible = false;
    }

    const exitDs = nearestCircuitDelta(dist, TUNNEL_END + 0.5, 2000);
    if (exitDs >= visMin && exitDs <= visMax) {
      projectHighwayPoint(0, 0, exitDs, _pA);
      exitPortal.visible = true;
      exitPortal.position.set(_pA.x, _pA.y, _pA.z);
      exitPortal.rotation.order = 'YXZ';
      exitPortal.rotation.y = -_pA.heading;
      exitPortal.rotation.x = _pA.pitch;
    } else {
      exitPortal.visible = false;
    }

    // 3. Instanced Curved Tunnel Interior Fixtures (Dual Overhead Light Strips, Structural Ribs, Jet Fans, Exits!)
    if (
      circuitSpanOverlaps(
        dist,
        visMin - TUNNEL_FIXTURE_SPACING,
        visMax + TUNNEL_FIXTURE_SPACING,
        TUNNEL_START,
        TUNNEL_END,
        2000
      )
    ) {
      let anyTunnelFixture = false;
      const firstSlotWorld = Math.floor((dist + dsStart) / TUNNEL_FIXTURE_SPACING) * TUNNEL_FIXTURE_SPACING;
      for (let i = 0; i < TUNNEL_FIXTURE_SLOTS; i++) {
        const worldS = firstSlotWorld + i * TUNNEL_FIXTURE_SPACING;
        const ds = worldS - dist;
        const cs = wrapCircuitDistance(worldS);
        const inside = worldS >= 2000 && cs >= TUNNEL_START + 12 && cs <= TUNNEL_END - 12 && ds >= visMin && ds <= visMax;

        if (!inside) {
          _mat.compose(_pos.set(0, -100, 0), _quat.identity(), _zeroScale);
          tunnelLightInst.setMatrixAt(i * 2, _mat);
          tunnelLightInst.setMatrixAt(i * 2 + 1, _mat);
          tunnelPillarInst.setMatrixAt(i * 2, _mat);
          tunnelPillarInst.setMatrixAt(i * 2 + 1, _mat);
          tunnelBeamInst.setMatrixAt(i, _mat);
          tunnelExitInst.setMatrixAt(i, _mat);
          tunnelFanInst.setMatrixAt(i, _mat);
          continue;
        }

        anyTunnelFixture = true;
        projectHighwayPoint(0, 0, ds, _pA);
        _euler.set(_pA.pitch, -_pA.heading, 0, 'YXZ');
        _quat.setFromEuler(_euler);
        const cosH = Math.cos(_pA.heading);
        const sinH = Math.sin(_pA.heading);

        // Left & right overhead ceiling light bars (cleanly inside 8.77m curved vault at u = ±4.4!)
        _mat.compose(_pos.set(_pA.x - 4.4 * cosH, _pA.y + 8.32, _pA.z - 4.4 * sinH), _quat, _oneScale);
        tunnelLightInst.setMatrixAt(i * 2, _mat);
        _mat.compose(_pos.set(_pA.x + 4.4 * cosH, _pA.y + 8.32, _pA.z + 4.4 * sinH), _quat, _oneScale);
        tunnelLightInst.setMatrixAt(i * 2 + 1, _mat);

        // Structural lower-wall pilasters (±10.90m, clear of ±10.31m barriers) & fitted upper arch tie-beam
        _mat.compose(_pos.set(_pA.x - 10.90 * cosH, _pA.y + 2.15, _pA.z - 10.90 * sinH), _quat, _oneScale);
        tunnelPillarInst.setMatrixAt(i * 2, _mat);
        _mat.compose(_pos.set(_pA.x + 10.90 * cosH, _pA.y + 2.15, _pA.z + 10.90 * sinH), _quat, _oneScale);
        tunnelPillarInst.setMatrixAt(i * 2 + 1, _mat);
        _mat.compose(_pos.set(_pA.x, _pA.y + 8.42, _pA.z), _quat, _oneScale);
        tunnelBeamInst.setMatrixAt(i, _mat);

        // Emergency green exit doors every ~110m (flush against lower ±11.2m wall!)
        const slotIndex = Math.round(worldS / TUNNEL_FIXTURE_SPACING);
        if (slotIndex % 5 === 0) {
          const exitSide = slotIndex % 10 === 0 ? 1 : -1;
          _mat.compose(_pos.set(_pA.x + exitSide * 11.02 * cosH, _pA.y + 1.45, _pA.z + exitSide * 11.02 * sinH), _quat, _oneScale);
          tunnelExitInst.setMatrixAt(i, _mat);
        } else {
          _mat.compose(_pos.set(0, -100, 0), _quat, _zeroScale);
          tunnelExitInst.setMatrixAt(i, _mat);
        }

        // Ceiling ventilation jet fans every ~88m (centered cleanly below 9.25m crown!)
        if (slotIndex % 4 === 0) {
          _mat.compose(_pos.set(_pA.x, _pA.y + 8.10, _pA.z), _quat, _oneScale);
          tunnelFanInst.setMatrixAt(i, _mat);
        } else {
          _mat.compose(_pos.set(0, -100, 0), _quat, _zeroScale);
          tunnelFanInst.setMatrixAt(i, _mat);
        }
      }
      tunnelLightInst.visible = anyTunnelFixture;
      tunnelPillarInst.visible = anyTunnelFixture;
      tunnelBeamInst.visible = anyTunnelFixture;
      tunnelExitInst.visible = anyTunnelFixture;
      tunnelFanInst.visible = anyTunnelFixture;
      if (anyTunnelFixture) {
        tunnelLightInst.instanceMatrix.needsUpdate = true;
        tunnelPillarInst.instanceMatrix.needsUpdate = true;
        tunnelBeamInst.instanceMatrix.needsUpdate = true;
        tunnelExitInst.instanceMatrix.needsUpdate = true;
        tunnelFanInst.instanceMatrix.needsUpdate = true;
      }
    } else {
      tunnelLightInst.visible = false;
      tunnelPillarInst.visible = false;
      tunnelBeamInst.visible = false;
      tunnelExitInst.visible = false;
      tunnelFanInst.visible = false;
    }

    // 4. Tahya Masr Nile Bridge Cable-Stayed Pylons + Curve-Anchored Side Stay Cables
    const pylonDsList = [1e9, 1e9, 1e9];
    let anyPylonVisible = false;
    for (let i = 0; i < bridgePylons.length; i++) {
      const bp = bridgePylons[i];
      const ds = nearestCircuitDelta(dist, bp.csPos, 800);
      pylonDsList[i] = ds;
      if (ds >= visMin - 110 && ds <= visMax + 110 && ds >= -330 && ds <= 350) {
        projectHighwayPoint(0, 0, ds, _pA);
        bp.group.visible = true;
        bp.group.position.set(_pA.x, _pA.y, _pA.z);
        bp.group.rotation.order = 'YXZ';
        bp.group.rotation.y = -_pA.heading;
        anyPylonVisible = true;
      } else {
        bp.group.visible = false;
      }
    }

    if (anyPylonVisible) {
      let anyCableVisible = false;
      for (let i = 0; i < BRIDGE_CABLE_SPECS.length; i++) {
        const c = BRIDGE_CABLE_SPECS[i];
        const pDs = pylonDsList[c.pIdx];
        const deckDs = pDs + c.sOffset;
        if (
          pDs < -330 ||
          pDs > 350 ||
          deckDs < -330 ||
          deckDs > 350 ||
          (pDs < visMin && deckDs < visMin) ||
          (pDs > visMax && deckDs > visMax)
        ) {
          _mat.compose(_pos.set(0, -100, 0), _quat.identity(), _zeroScale);
          bridgeCableInst.setMatrixAt(i, _mat);
          continue;
        }
        anyCableVisible = true;
        projectHighwayPoint(c.anchorU, c.anchorY, pDs, _pA);
        projectHighwayPoint(c.deckU, 0.72, deckDs, _pB);
        _pos.set(_pA.x, _pA.y, _pA.z);
        _posB.set(_pB.x, _pB.y, _pB.z);
        _dir.subVectors(_posB, _pos);
        const len = _dir.length();
        if (len > 0.1) {
          _dir.multiplyScalar(1 / len);
          _quat.setFromUnitVectors(_upVec, _dir);
          _pos.add(_posB).multiplyScalar(0.5);
          _mat.compose(_pos, _quat, _scale.set(1, len, 1));
          bridgeCableInst.setMatrixAt(i, _mat);
        } else {
          _mat.compose(_pos.set(0, -100, 0), _quat.identity(), _zeroScale);
          bridgeCableInst.setMatrixAt(i, _mat);
        }
      }
      bridgeCableInst.visible = anyCableVisible;
      if (anyCableVisible) bridgeCableInst.instanceMatrix.needsUpdate = true;
    } else {
      bridgeCableInst.visible = false;
    }

    // 5. The 3 Great Pyramids of Giza on the LEFT (strictly within curved LUT, >= 74m clear of road!)
    const maxSafeDs = Math.min(visMax, 345);
    const minSafeDs = Math.max(visMin, -325);
    for (let i = 0; i < pyramids.length; i++) {
      const p = pyramids[i];
      const ds = nearestCircuitDelta(dist, p.spec.cs, 3200);
      if (ds >= -325 && ds <= 355) {
        projectHighwayPoint(p.spec.u, p.spec.height * 0.48 - 2.0, ds, _pA);
        p.mesh.visible = true;
        p.mesh.position.set(_pA.x, _pA.y, _pA.z);
        p.mesh.rotation.y = -_pA.heading;
      } else {
        p.mesh.visible = false;
      }
    }

    // 6. Giza / Alexandria Desert Road Right-Side Golden Sand Mountains (100% clear of road, >= 26m from center!)
    if (circuitSpanOverlaps(dist, minSafeDs, maxSafeDs, 3915, 5385, 3200)) {
      let anyMesa = false;
      for (let i = 0; i < MESA_SPECS.length; i++) {
        const m = MESA_SPECS[i];
        const ds = nearestCircuitDelta(dist, m.cs, 3200);
        if (ds >= minSafeDs && ds <= maxSafeDs) {
          anyMesa = true;
          projectHighwayPoint(m.u, m.sy * 0.46 - 1.0, ds, _pA);
          _euler.set(0, -_pA.heading + m.yaw, 0, 'YXZ');
          _quat.setFromEuler(_euler);
          _mat.compose(_pos.set(_pA.x, _pA.y, _pA.z), _quat, _scale.set(m.sx, m.sy, m.sz));
          mesaInst.setMatrixAt(i, _mat);
        } else {
          _mat.compose(_pos.set(0, -100, 0), _quat.identity(), _zeroScale);
          mesaInst.setMatrixAt(i, _mat);
        }
      }
      mesaInst.visible = anyMesa;
      if (anyMesa) mesaInst.instanceMatrix.needsUpdate = true;
    } else {
      mesaInst.visible = false;
    }

    // 7. Authentic Alexandria Coastal Corniche:
    // Right-side seafront apartment towers + Left-side promenade terracotta gazebos + Mediterranean foaming waves!
    if (circuitSpanOverlaps(dist, minSafeDs, maxSafeDs, 5380, 6775, 4800)) {
      let anyBldg = false;
      for (let i = 0; i < CORNICHE_BLDG_SPECS.length; i++) {
        const b = CORNICHE_BLDG_SPECS[i];
        const ds = nearestCircuitDelta(dist, b.cs, 4800);
        if (ds >= minSafeDs && ds <= maxSafeDs) {
          anyBldg = true;
          projectHighwayPoint(b.u, b.sy * 0.5 - 0.8, ds, _pA);
          _euler.set(0, -_pA.heading, 0, 'YXZ');
          _quat.setFromEuler(_euler);
          _mat.compose(_pos.set(_pA.x, _pA.y, _pA.z), _quat, _scale.set(b.sx, b.sy, b.sz));
          cornicheBldgInst.setMatrixAt(i, _mat);
        } else {
          _mat.compose(_pos.set(0, -100, 0), _quat.identity(), _zeroScale);
          cornicheBldgInst.setMatrixAt(i, _mat);
        }
      }
      cornicheBldgInst.visible = anyBldg;
      if (anyBldg) cornicheBldgInst.instanceMatrix.needsUpdate = true;

      let anyGazebo = false;
      const colOffsets = [
        [-1.02, -1.02],
        [1.02, -1.02],
        [-1.02, 1.02],
        [1.02, 1.02],
      ];
      for (let i = 0; i < GAZEBO_SPECS.length; i++) {
        const gz = GAZEBO_SPECS[i];
        const ds = nearestCircuitDelta(dist, gz.cs, 4800);
        if (ds >= minSafeDs && ds <= maxSafeDs) {
          anyGazebo = true;
          projectHighwayPoint(gz.u, 0.06, ds, _pA);
          _euler.set(0, -_pA.heading, 0, 'YXZ');
          _quat.setFromEuler(_euler);
          const cosH = Math.cos(_pA.heading);
          const sinH = Math.sin(_pA.heading);

          _mat.compose(_pos.set(_pA.x, _pA.y + 3.12, _pA.z), _quat, _oneScale);
          gazeboRoofInst.setMatrixAt(i, _mat);

          for (let c = 0; c < 4; c++) {
            const [ox, oz] = colOffsets[c];
            const wx = _pA.x + ox * cosH - oz * sinH;
            const wz = _pA.z + ox * sinH + oz * cosH;
            _mat.compose(_pos.set(wx, _pA.y + 1.28, wz), _quat, _oneScale);
            gazeboPillarInst.setMatrixAt(i * 4 + c, _mat);
          }
        } else {
          _mat.compose(_pos.set(0, -100, 0), _quat.identity(), _zeroScale);
          gazeboRoofInst.setMatrixAt(i, _mat);
          for (let c = 0; c < 4; c++) {
            gazeboPillarInst.setMatrixAt(i * 4 + c, _mat);
          }
        }
      }
      gazeboRoofInst.visible = anyGazebo;
      gazeboPillarInst.visible = anyGazebo;
      if (anyGazebo) {
        gazeboRoofInst.instanceMatrix.needsUpdate = true;
        gazeboPillarInst.instanceMatrix.needsUpdate = true;
      }

      let anySurf = false;
      for (let i = 0; i < SURF_SPECS.length; i++) {
        const sf = SURF_SPECS[i];
        const ds = nearestCircuitDelta(dist, sf.cs, 4800);
        if (ds >= minSafeDs && ds <= maxSafeDs) {
          anySurf = true;
          projectHighwayPoint(sf.u, -2.66, ds, _pA);
          _euler.set(0, -_pA.heading, 0, 'YXZ');
          _quat.setFromEuler(_euler);
          _mat.compose(_pos.set(_pA.x, _pA.y, _pA.z), _quat, _scale.set(sf.sx, 1, sf.sz));
          surfInst.setMatrixAt(i, _mat);
        } else {
          _mat.compose(_pos.set(0, -100, 0), _quat.identity(), _zeroScale);
          surfInst.setMatrixAt(i, _mat);
        }
      }
      surfInst.visible = anySurf;
      if (anySurf) surfInst.instanceMatrix.needsUpdate = true;
    } else {
      cornicheBldgInst.visible = false;
      gazeboRoofInst.visible = false;
      gazeboPillarInst.visible = false;
      surfInst.visible = false;
    }

    // 8. Giza Oasis & Alexandria Corniche Seafront Palm Trees
    if (circuitSpanOverlaps(dist, minSafeDs, maxSafeDs, 3990, 6760, 3400)) {
      let anyPalm = false;
      for (let i = 0; i < PALM_SPECS.length; i++) {
        const pm = PALM_SPECS[i];
        const ds = nearestCircuitDelta(dist, pm.cs, 3400);
        if (ds >= minSafeDs && ds <= maxSafeDs) {
          anyPalm = true;
          projectHighwayPoint(pm.u, 0, ds, _pA);
          _quat.identity();
          _mat.compose(_pos.set(_pA.x, _pA.y + pm.h * 0.5 - 0.3, _pA.z), _quat, _scale.set(1, pm.h, 1));
          palmTrunkInst.setMatrixAt(i, _mat);
          _mat.compose(_pos.set(_pA.x, _pA.y + pm.h + 0.4, _pA.z), _quat, _oneScale);
          palmCrownInst.setMatrixAt(i, _mat);
        } else {
          _mat.compose(_pos.set(0, -100, 0), _quat.identity(), _zeroScale);
          palmTrunkInst.setMatrixAt(i, _mat);
          palmCrownInst.setMatrixAt(i, _mat);
        }
      }
      palmTrunkInst.visible = anyPalm;
      palmCrownInst.visible = anyPalm;
      if (anyPalm) {
        palmTrunkInst.instanceMatrix.needsUpdate = true;
        palmCrownInst.instanceMatrix.needsUpdate = true;
      }
    } else {
      palmTrunkInst.visible = false;
      palmCrownInst.visible = false;
    }
  }

  return {
    update,
    setEnvironment,
    getGantrySignMaterial,
  };
}
