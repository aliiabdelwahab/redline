import * as THREE from 'three';
import { PERF } from './perf.js';

// ============================================================================
// Redline Photorealistic Cockpit Enhancements
// 1. BMW M4 CSL (G82 LCI) Interior Material & Texture Restoration
//    - Restores flat-grey collapsed Sketchfab GLB meshes to true-scale 2x2
//      glossy twill carbon fiber, charcoal Alcantara, fine Merino leather,
//      crimson M stitching & bucket-seat bolsters, brushed aluminum, red M1/M2
//      & Start/Stop accents, and glowing crimson M ambient dash lighting.
// 2. Continuous BMW Curved Display (iDrive 8 / 8.5)
//    - Live M Track Digital Instrument Cluster (speed, gear, sweeping RPM bar,
//      shift lights, TCS/MDM state) + iconic M MODE: TRACK touchscreen with
//      curved red-and-white racing kerb graphic & climate bar.
// 3. Sculpted 3D Driver Hands, Wristwatch & Two-Point IK Forearms
//    - Anatomically sculpted hands with wrapped articulated fingers & thumbs
//      gripping the steering wheel at 9 & 3, spinning 1:1 with steering input
//      while two-point IK forearms track naturally from seated elbow anchors.
// ============================================================================

const sharedTextureCache = {
  carbonMap: null,
  carbonRough: null,
  carbonNormal: null,
  alcantaraMap: null,
  leatherMap: null,
  leatherNormal: null,
  perfNormal: null,
  brushedAluMap: null,
  skinMap: null,
  sleeveMap: null,
  r8PhotoTex: new Map(),
};

let sharedImgLoader = null;
function loadR8PhotoTex(filename, { repeat = null, srgb = true } = {}) {
  const key = `${filename}|${repeat ? repeat.join(',') : 'clamp'}|${srgb ? 's' : 'l'}`;
  if (sharedTextureCache.r8PhotoTex.has(key)) return sharedTextureCache.r8PhotoTex.get(key);
  if (!sharedImgLoader) sharedImgLoader = new THREE.TextureLoader();
  const tex = sharedImgLoader.load(`./assets/textures/r8/${filename}`);
  tex.anisotropy = Math.min(8, PERF.maxAnisotropy || 4);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat[0], repeat[1]);
  } else {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  }
  sharedTextureCache.r8PhotoTex.set(key, tex);
  return tex;
}

// Convert a grayscale height canvas into a true tangent-space RGB normal map (gives real 3D leather/carbon/dimple micro-specular!)
function heightCanvasToNormalTexture(heightCanvas, strength = 2.2, repeat = [1, 1]) {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const hctx = heightCanvas.getContext('2d');
  const normCanvas = createCanvas2D(w, h);
  const nctx = normCanvas.getContext('2d');
  if (!hctx || !nctx) return finalizeTexture(normCanvas, { repeat, srgb: false });

  const src = hctx.getImageData(0, 0, w, h).data;
  const out = nctx.createImageData(w, h);
  const dst = out.data;

  const sample = (x, y) => {
    const xx = ((x % w) + w) % w;
    const yy = ((y % h) + h) % h;
    return src[(yy * w + xx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (sample(x + 1, y) - sample(x - 1, y)) * strength;
      const dy = (sample(x, y + 1) - sample(x, y - 1)) * strength;
      let nx = -dx;
      let ny = -dy;
      let nz = 1.0;
      const inv = 1 / Math.hypot(nx, ny, nz);
      nx *= inv;
      ny *= inv;
      nz *= inv;
      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }
  nctx.putImageData(out, 0, 0);
  return finalizeTexture(normCanvas, { repeat, srgb: false });
}

// True 2x2 diagonal twill carbon weave tangent-space normal map
function getCarbonNormalMap() {
  if (sharedTextureCache.carbonNormal) return sharedTextureCache.carbonNormal;
  const size = 256;
  const hc = createCanvas2D(size, size);
  const ctx = hc.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#404040';
    ctx.fillRect(0, 0, size, size);
    const cell = 16;
    const cols = size / cell;
    for (let y = 0; y < cols; y++) {
      for (let x = 0; x < cols; x++) {
        const isWarp = ((x + y) & 3) < 2;
        const px = x * cell;
        const py = y * cell;
        if (isWarp) {
          const g = ctx.createLinearGradient(px, py, px + cell, py);
          g.addColorStop(0.0, '#444444');
          g.addColorStop(0.5, '#e8e8e8');
          g.addColorStop(1.0, '#444444');
          ctx.fillStyle = g;
          ctx.fillRect(px + 0.5, py + 1, cell - 1, cell - 2);
        } else {
          const g = ctx.createLinearGradient(px, py, px, py + cell);
          g.addColorStop(0.0, '#3a3a3a');
          g.addColorStop(0.5, '#c8c8c8');
          g.addColorStop(1.0, '#3a3a3a');
          ctx.fillStyle = g;
          ctx.fillRect(px + 1, py + 0.5, cell - 2, cell - 1);
        }
      }
    }
  }
  sharedTextureCache.carbonNormal = heightCanvasToNormalTexture(hc, 1.8);
  return sharedTextureCache.carbonNormal;
}

// True Fine Nappa leather pebble micro-grain tangent-space normal map
function getLeatherNormalMap() {
  if (sharedTextureCache.leatherNormal) return sharedTextureCache.leatherNormal;
  const size = 256;
  const hc = createCanvas2D(size, size);
  const ctx = hc.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#707070';
    ctx.fillRect(0, 0, size, size);
    let seed = 0x73c1b5;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 2800; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 1.2 + rand() * 2.1;
      const g = ctx.createRadialGradient(x, y, 0.2, x, y, r);
      g.addColorStop(0.0, '#dcdcdc');
      g.addColorStop(0.7, '#9c9c9c');
      g.addColorStop(1.0, '#505050');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  sharedTextureCache.leatherNormal = heightCanvasToNormalTexture(hc, 1.6);
  return sharedTextureCache.leatherNormal;
}

// True perforated steering-wheel leather dimple normal map
function getPerfLeatherNormalMap() {
  if (sharedTextureCache.perfNormal) return sharedTextureCache.perfNormal;
  const size = 128;
  const hc = createCanvas2D(size, size);
  const ctx = hc.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#cccccc';
    ctx.fillRect(0, 0, size, size);
    const step = 16;
    for (let row = 0; row < size / step; row++) {
      for (let col = 0; col < size / step; col++) {
        const cx = col * step + ((row & 1) ? step * 0.5 : 0) + step * 0.25;
        const cy = row * step + step * 0.5;
        const g = ctx.createRadialGradient(cx, cy, 0.5, cx, cy, 4.4);
        g.addColorStop(0.0, '#181818');
        g.addColorStop(0.65, '#484848');
        g.addColorStop(1.0, '#cccccc');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, 4.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  sharedTextureCache.perfNormal = heightCanvasToNormalTexture(hc, 2.6, [1, 1]);
  return sharedTextureCache.perfNormal;
}

function createCanvas2D(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function finalizeTexture(canvas, { repeat = [1, 1], srgb = true, wrap = THREE.RepeatWrapping } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = Math.min(8, PERF.maxAnisotropy || 4);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Crisp procedural 2x2 diagonal twill carbon fiber weave (albedo + specular roughness map)
function getCarbonFiberTextures() {
  if (sharedTextureCache.carbonMap && sharedTextureCache.carbonRough) {
    return { map: sharedTextureCache.carbonMap, roughnessMap: sharedTextureCache.carbonRough };
  }

  const size = 256;
  const mapCanvas = createCanvas2D(size, size);
  const roughCanvas = createCanvas2D(size, size);
  const mctx = mapCanvas.getContext('2d');
  const rctx = roughCanvas.getContext('2d');

  if (mctx && rctx) {
    // Deep resin base
    mctx.fillStyle = '#0c0e13';
    mctx.fillRect(0, 0, size, size);
    rctx.fillStyle = '#383838';
    rctx.fillRect(0, 0, size, size);

    // 2x2 twill weave cell grid (16x16 strands -> 4 full 2x2 twill repeats per tile)
    const cell = 16;
    const cols = size / cell;
    for (let y = 0; y < cols; y++) {
      for (let x = 0; x < cols; x++) {
        // 2x2 twill diagonal phase: (x + y) mod 4 in {0,1} = warp (horizontal sheen), {2,3} = weft (vertical sheen)
        const phase = (x + y) & 3;
        const isWarp = phase < 2;
        const px = x * cell;
        const py = y * cell;

        if (isWarp) {
          const g = mctx.createLinearGradient(px, py, px + cell, py);
          g.addColorStop(0.0, '#0e0f12');
          g.addColorStop(0.28, '#26282e');
          g.addColorStop(0.55, '#3f424a');
          g.addColorStop(0.84, '#202227');
          g.addColorStop(1.0, '#0d0e11');
          mctx.fillStyle = g;
          mctx.fillRect(px + 0.5, py + 1, cell - 1, cell - 2);

          // Micro carbon filament sheen lines
          mctx.fillStyle = 'rgba(225, 228, 234, 0.08)';
          for (let sy = 3; sy < cell - 2; sy += 3) {
            mctx.fillRect(px + 1, py + sy, cell - 2, 1);
          }

          rctx.fillStyle = '#242424';
          rctx.fillRect(px + 0.5, py + 1, cell - 1, cell - 2);
        } else {
          const g = mctx.createLinearGradient(px, py, px, py + cell);
          g.addColorStop(0.0, '#0c0d10');
          g.addColorStop(0.30, '#1e2025');
          g.addColorStop(0.55, '#2e3138');
          g.addColorStop(0.85, '#17191d');
          g.addColorStop(1.0, '#0b0c0f');
          mctx.fillStyle = g;
          mctx.fillRect(px + 1, py + 0.5, cell - 2, cell - 1);

          mctx.fillStyle = 'rgba(200, 204, 212, 0.06)';
          for (let sx = 3; sx < cell - 2; sx += 3) {
            mctx.fillRect(px + sx, py + 1, 1, cell - 2);
          }

          rctx.fillStyle = '#484848';
          rctx.fillRect(px + 1, py + 0.5, cell - 2, cell - 1);
        }
      }
    }
  }

  sharedTextureCache.carbonMap = finalizeTexture(mapCanvas, { srgb: true });
  sharedTextureCache.carbonRough = finalizeTexture(roughCanvas, { srgb: false });
  return { map: sharedTextureCache.carbonMap, roughnessMap: sharedTextureCache.carbonRough };
}

// Fine charcoal Alcantara micro-suede texture (for M steering wheel rim & seat inserts)
function getAlcantaraTexture() {
  if (sharedTextureCache.alcantaraMap) return sharedTextureCache.alcantaraMap;
  const size = 256;
  const canvas = createCanvas2D(size, size);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#24272f';
    ctx.fillRect(0, 0, size, size);
    // Deterministic seeded suede micro-nap & subtle hand-brushed tonal mottling
    let seed = 0x51a9c3;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 42; i++) {
      const cx = rand() * size;
      const cy = rand() * size;
      const rad = 18 + rand() * 34;
      const shade = rand() > 0.5 ? 'rgba(66,72,84,0.14)' : 'rgba(12,14,18,0.16)';
      const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, rad);
      g.addColorStop(0, shade);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 4200; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const v = 24 + Math.floor(rand() * 34);
      ctx.fillStyle = `rgb(${v},${v + 1},${v + 4})`;
      ctx.fillRect(x, y, 1.4, 1.4);
    }
  }
  sharedTextureCache.alcantaraMap = finalizeTexture(canvas, { srgb: true });
  return sharedTextureCache.alcantaraMap;
}

// Fine BMW Merino pebble leather grain texture (works tinted black OR crimson M red!)
function getMerinoLeatherTexture() {
  if (sharedTextureCache.leatherMap) return sharedTextureCache.leatherMap;
  const size = 256;
  const canvas = createCanvas2D(size, size);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#d4d4d4';
    ctx.fillRect(0, 0, size, size);
    let seed = 0x91e377;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 2400; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 1.1 + rand() * 1.9;
      const tone = 185 + Math.floor(rand() * 58);
      ctx.fillStyle = `rgb(${tone},${tone},${tone})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(110,110,110,0.22)';
      ctx.lineWidth = 0.6;
      ctx.stroke();
    }
  }
  sharedTextureCache.leatherMap = finalizeTexture(canvas, { srgb: true });
  return sharedTextureCache.leatherMap;
}

// Fine horizontal brushed satin aluminum texture (vents, door pulls, console trim, pedals)
function getBrushedAluTexture() {
  if (sharedTextureCache.brushedAluMap) return sharedTextureCache.brushedAluMap;
  const size = 256;
  const canvas = createCanvas2D(size, size);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#d2dae4';
    ctx.fillRect(0, 0, size, size);
    let seed = 0x2c4b7f;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let y = 0; y < size; y++) {
      const v = 192 + Math.floor(rand() * 44);
      ctx.fillStyle = `rgb(${v},${v + 4},${v + 9})`;
      ctx.fillRect(0, y, size, 1);
    }
  }
  sharedTextureCache.brushedAluMap = finalizeTexture(canvas, { srgb: true });
  return sharedTextureCache.brushedAluMap;
}

// Realistic shaded human skin texture (natural warm olive/tan tone, never chalky under cabin light)
function getSkinTexture() {
  if (sharedTextureCache.skinMap) return sharedTextureCache.skinMap;
  const size = 128;
  const canvas = createCanvas2D(size, size);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createLinearGradient(0, 0, size, size);
    g.addColorStop(0.0, '#b07b5e');
    g.addColorStop(0.5, '#a06c50');
    g.addColorStop(1.0, '#8d5b42');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    let seed = 0x44f19a;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 1100; i++) {
      const x = rand() * size;
      const y = rand() * size;
      ctx.fillStyle = rand() > 0.5 ? 'rgba(218,162,130,0.09)' : 'rgba(92,46,28,0.11)';
      ctx.fillRect(x, y, 2, 2);
    }
  }
  sharedTextureCache.skinMap = finalizeTexture(canvas, { srgb: true });
  return sharedTextureCache.skinMap;
}

// Dark charcoal motorsport technical jacket weave for driver sleeves
function getSleeveFabricTexture() {
  if (sharedTextureCache.sleeveMap) return sharedTextureCache.sleeveMap;
  const size = 128;
  const canvas = createCanvas2D(size, size);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#1b1f28';
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = 'rgba(255,255,255,0.045)';
    for (let y = 0; y < size; y += 4) {
      for (let x = (y % 8 === 0 ? 0 : 2); x < size; x += 4) {
        ctx.fillRect(x, y, 2, 2);
      }
    }
    // Subtle matte seam sheen lines
    ctx.strokeStyle = 'rgba(90,104,128,0.14)';
    ctx.lineWidth = 1;
    for (let x = 0; x < size; x += 16) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, size);
      ctx.stroke();
    }
  }
  sharedTextureCache.sleeveMap = finalizeTexture(canvas, { repeat: [3, 6], srgb: true });
  return sharedTextureCache.sleeveMap;
}

// Generate clean box-projected car-space UVs so untextured GLB trim meshes (INT_CARBON_85, INT_ALU_78, etc.)
// display razor-sharp real-world-scale 2x2 carbon fiber weave, Alcantara, Merino leather, and brushed aluminum!
function applyBoxProjectedCarUVs(mesh, invContainer, tileMeters = 0.045) {
  const srcGeo = mesh.geometry;
  if (!srcGeo || !srcGeo.attributes || !srcGeo.attributes.position) return;

  // Clone geometry if shared across multiple meshes before mutating UV attribute
  const geo = srcGeo.clone();
  mesh.geometry = geo;

  const posAttr = geo.attributes.position;
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const normAttr = geo.attributes.normal;

  const toCar = new THREE.Matrix4().multiplyMatrices(invContainer, mesh.matrixWorld);
  const normalMat = new THREE.Matrix3().getNormalMatrix(toCar);
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();

  const uvs = new Float32Array(posAttr.count * 2);
  const invScale = 1 / Math.max(0.005, tileMeters);

  for (let i = 0; i < posAttr.count; i++) {
    v.fromBufferAttribute(posAttr, i).applyMatrix4(toCar);
    n.fromBufferAttribute(normAttr, i).applyMatrix3(normalMat);
    const ax = Math.abs(n.x);
    const ay = Math.abs(n.y);
    const az = Math.abs(n.z);

    let uu, vv;
    if (ay >= ax && ay >= az) {
      // Top/bottom surfaces (dash top, console top)
      uu = v.x * invScale;
      vv = v.z * invScale;
    } else if (az >= ax) {
      // Forward/aft surfaces (dash face, steering spokes, paddles)
      uu = v.x * invScale;
      vv = v.y * invScale;
    } else {
      // Side surfaces (doors, console flanks)
      uu = v.z * invScale;
      vv = v.y * invScale;
    }
    uvs[i * 2] = uu;
    uvs[i * 2 + 1] = vv;
  }

  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.attributes.uv.needsUpdate = true;
}

// ============================================================================
// 1. BMW M4 CSL Interior Material Restoration Pass (runs before enhanceCarMaterials)
// ============================================================================
export function upgradeM4CSLInteriorMaterials(container) {
  container.updateMatrixWorld(true);
  const invContainer = container.matrixWorld.clone().invert();
  const allowClearcoat = Boolean(PERF.usePlayerClearcoat);

  const carbonTex = getCarbonFiberTextures();
  const alcantaraTex = getAlcantaraTexture();
  const leatherTex = getMerinoLeatherTexture();
  const aluTex = getBrushedAluTexture();

  const makeMat = (PhysicalOrStd, params) => {
    const m = new PhysicalOrStd(params);
    m.userData.redlineCustomInterior = true;
    m.userData.redlineRole = 'interior';
    return m;
  };

  // Glossy 2x2 diagonal twill carbon fiber (dash strip, center console waterfall, wheel bezel, paddles!)
  const carbonMat = allowClearcoat
    ? makeMat(THREE.MeshPhysicalMaterial, {
        name: 'm4csl_int_carbon_twill',
        color: 0xffffff,
        map: carbonTex.map,
        roughnessMap: carbonTex.roughnessMap,
        roughness: 0.24,
        metalness: 0.18,
        clearcoat: 0.95,
        clearcoatRoughness: 0.08,
        envMapIntensity: 1.12,
      })
    : makeMat(THREE.MeshStandardMaterial, {
        name: 'm4csl_int_carbon_twill',
        color: 0xffffff,
        map: carbonTex.map,
        roughnessMap: carbonTex.roughnessMap,
        roughness: 0.24,
        metalness: 0.24,
        envMapIntensity: 1.12,
      });

  // Charcoal Alcantara micro-suede (steering wheel rim & seat inserts)
  const alcantaraMat = makeMat(THREE.MeshStandardMaterial, {
    name: 'm4csl_int_alcantara',
    color: 0xbfc5d0,
    map: alcantaraTex,
    roughness: 0.93,
    metalness: 0.02,
    envMapIntensity: 0.42,
  });

  // Deep fine-grain BMW Merino black leather (dash upper, doors, airbag hub, shift boot, seat shells)
  const blackLeatherMat = makeMat(THREE.MeshStandardMaterial, {
    name: 'm4csl_int_merino_black',
    color: 0x1d2027,
    map: leatherTex,
    roughness: 0.56,
    metalness: 0.05,
    envMapIntensity: 0.82,
  });

  // Slightly richer matte charcoal lower dash / door leather for realistic tonal separation
  const darkSlateLeatherMat = makeMat(THREE.MeshStandardMaterial, {
    name: 'm4csl_int_merino_slate',
    color: 0x242832,
    map: leatherTex,
    roughness: 0.62,
    metalness: 0.04,
    envMapIntensity: 0.72,
  });

  // Iconic BMW M4 CSL Mugello / Kyalami Crimson-Red bucket seat shoulder bolsters (matching photo!)
  const seatRedLeatherMat = makeMat(THREE.MeshStandardMaterial, {
    name: 'm4csl_int_seat_red_leather',
    color: 0xc81e2e,
    map: leatherTex,
    roughness: 0.52,
    metalness: 0.06,
    envMapIntensity: 0.88,
  });

  // Brushed satin silver aluminum (AC vent frames, door handles, iDrive ring, steering dials, pedals)
  const brushedAluMat = makeMat(THREE.MeshStandardMaterial, {
    name: 'm4csl_int_brushed_alu',
    color: 0xe6edf6,
    map: aluTex,
    roughness: 0.24,
    metalness: 0.88,
    envMapIntensity: 1.65,
  });

  // Deep piano-black glossy interior trim (dash vent bezel, console surround, wheel spoke accents)
  const pianoBlackMat = allowClearcoat
    ? makeMat(THREE.MeshPhysicalMaterial, {
        name: 'm4csl_int_piano_black',
        color: 0x090b10,
        roughness: 0.10,
        metalness: 0.14,
        clearcoat: 0.95,
        clearcoatRoughness: 0.04,
        envMapIntensity: 1.65,
      })
    : makeMat(THREE.MeshStandardMaterial, {
        name: 'm4csl_int_piano_black',
        color: 0x0a0c12,
        roughness: 0.12,
        metalness: 0.22,
        envMapIntensity: 1.55,
      });

  // Soft-touch satin automotive charcoal plastic (stalks, door pocket surrounds, wheel button pods)
  const satinTrimMat = makeMat(THREE.MeshStandardMaterial, {
    name: 'm4csl_int_satin_charcoal',
    color: 0x161920,
    roughness: 0.58,
    metalness: 0.06,
    envMapIntensity: 0.72,
  });

  // Deep charcoal headliner / A-pillar Anthracite Alcantara (stays dark & sleek at night)
  const headlinerMat = makeMat(THREE.MeshStandardMaterial, {
    name: 'm4csl_int_headliner',
    color: 0x0c0d11,
    roughness: 0.96,
    metalness: 0.01,
    envMapIntensity: 0.14,
  });

  // Vivid BMW Motorsport Red (M1/M2 steering wheel buttons, red paddle inlays, Start/Stop accents)
  const mRedAccentMat = makeMat(THREE.MeshStandardMaterial, {
    name: 'm4csl_int_m_red_accent',
    color: 0xe8172c,
    emissive: 0x620610,
    emissiveIntensity: 0.42,
    roughness: 0.34,
    metalness: 0.14,
    envMapIntensity: 1.15,
  });

  // HDR Crimson-Red M Ambient Dashboard Light Strip (subtle premium LED glow!)
  const ambientRedMat = makeMat(THREE.MeshStandardMaterial, {
    name: 'm4csl_int_ambient_red',
    color: 0xff2c42,
    emissive: 0xff1630,
    emissiveIntensity: 1.38,
    roughness: 0.20,
    metalness: 0.05,
    toneMapped: false,
  });

  // BMW M Tricolor badges (restored from collapsed #111111!)
  const mLightBlueMat = makeMat(THREE.MeshStandardMaterial, {
    name: 'm4csl_int_m_lightblue',
    color: 0x009ada,
    roughness: 0.28,
    metalness: 0.22,
  });
  const mDarkBlueMat = makeMat(THREE.MeshStandardMaterial, {
    name: 'm4csl_int_m_darkblue',
    color: 0x11369e,
    roughness: 0.28,
    metalness: 0.22,
  });
  const mBadgeRedMat = makeMat(THREE.MeshStandardMaterial, {
    name: 'm4csl_int_m_red',
    color: 0xe2182b,
    roughness: 0.28,
    metalness: 0.22,
  });

  // Auto-dimming reflective interior rearview mirror
  const mirrorMat = makeMat(THREE.MeshStandardMaterial, {
    name: 'm4csl_int_mirror_glass',
    color: 0x2a3648,
    roughness: 0.05,
    metalness: 0.96,
    envMapIntensity: 1.9,
  });

  // Cloned crimson-tinted stitch materials & soft backlit decal materials (preserving original alpha/decal maps!)
  const stitchMatCache = new Map();
  const decalMatCache = new Map();

  const getCrimsonStitchMat = (srcMat) => {
    const key = srcMat ? srcMat.uuid : 'none';
    if (stitchMatCache.has(key)) return stitchMatCache.get(key);
    const m = makeMat(THREE.MeshStandardMaterial, {
      name: `m4csl_int_crimson_stitch_${stitchMatCache.size}`,
      color: 0xe42236,
      map: srcMat?.map || null,
      alphaMap: srcMat?.alphaMap || null,
      transparent: Boolean(srcMat?.transparent),
      alphaTest: srcMat?.alphaTest || (srcMat?.map ? 0.15 : 0),
      roughness: 0.72,
      metalness: 0.04,
      side: srcMat?.side ?? THREE.FrontSide,
    });
    stitchMatCache.set(key, m);
    return m;
  };

  const getBacklitDecalMat = (srcMat, intensity = 0.72) => {
    const key = `${srcMat ? srcMat.uuid : 'none'}_${intensity}`;
    if (decalMatCache.has(key)) return decalMatCache.get(key);
    const m = makeMat(THREE.MeshStandardMaterial, {
      name: `m4csl_int_backlit_decal_${decalMatCache.size}`,
      color: 0xffffff,
      map: srcMat?.map || null,
      emissive: new THREE.Color(0xffe6dc),
      emissiveMap: srcMat?.map || null,
      emissiveIntensity: intensity,
      transparent: Boolean(srcMat?.transparent),
      alphaTest: srcMat?.alphaTest || 0.08,
      roughness: 0.42,
      metalness: 0.06,
      side: srcMat?.side ?? THREE.FrontSide,
    });
    decalMatCache.set(key, m);
    return m;
  };

  container.traverse((obj) => {
    if (!obj.isMesh) return;
    const pName = obj.parent ? obj.parent.name || '' : '';
    const gpName = obj.parent && obj.parent.parent ? obj.parent.parent.name || '' : '';
    const tag = `${pName} ${obj.name || ''}`;

    // Skip exterior & hidden under-hood engine meshes completely
    if (/INT_ENGINE_|INT_TRUNK_/i.test(pName)) return;
    if (!/INT_|STEER_HR|MIRROR_INT/i.test(`${pName} ${gpName}`)) return;

    // Hide the old low-res pre-LCI split screens (replaced by our seamless live BMW Curved Display!)
    if (/^INT_CLUSTER_DISPLAY_87$|^INT_NAVI_SCREEN_101$/i.test(pName)) {
      obj.visible = false;
      return;
    }

    const srcMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;

    // 1. Glossy 2x2 Twill Carbon Fiber (dash trim, center console, steering wheel bezel, shift paddles)
    if (
      /^INT_CARBON_85$|^INT_SW_CARBON_GLOSSY_119$|^INT_SW_PEDAL_CARBON_R001_132$|^INT_SW_PEDAL_CARBON_R_137$/i.test(
        pName
      )
    ) {
      applyBoxProjectedCarUVs(obj, invContainer, 0.036);
      obj.material = carbonMat;
      return;
    }

    // 2. Charcoal Alcantara Steering Wheel Rim & Seat Centers
    if (/^INT_SW_LEATHER_T_124$|^INT_SEAT_ALCANTARA_0$/i.test(pName)) {
      applyBoxProjectedCarUVs(obj, invContainer, 0.09);
      obj.material = alcantaraMat;
      return;
    }

    // 3. Vivid BMW M Red Accents (M1/M2 buttons, paddle +/- red accents, Start/Stop button)
    if (
      /^INT_SW_RED_PL_128$|^INT_SW_CARBON_PEDAL_RED_L_131$|^INT_SW_CARBON_PEDAL_RED_R_136$|^INT_RED_BUTTON_105$/i.test(
        pName
      )
    ) {
      obj.material = mRedAccentMat;
      return;
    }

    // 4. Crimson-Red M Ambient Dashboard Light Strip
    if (/^INT_AMBIENTLIGHT_EMISSIVE_80$/i.test(pName)) {
      obj.material = ambientRedMat;
      return;
    }

    // 5. Brushed Satin Silver Aluminum (air vents, door handles, iDrive ring, wheel trim ring, pedals)
    if (
      /^INT_ALU_78$|^INT_ALU_T_79$|^INT_DOOR_ALU_L_316$|^INT_DOOR_ALU_R_217$|^INT_SW_METAL_126$|^INT_DIAL_NM_92$|^INT_SW_DIAL_NM_122$|^INT_METAL_98$|^INT_DOOR_METAL_94$/i.test(
        pName
      )
    ) {
      applyBoxProjectedCarUVs(obj, invContainer, 0.14);
      obj.material = brushedAluMat;
      return;
    }

    // 6. Crimson-Red M Carbon Bucket Seat Bolsters (signature M4 CSL red shoulders!)
    if (/^INT_SEAT_COLORED_LEATHER_1_107$/i.test(pName)) {
      applyBoxProjectedCarUVs(obj, invContainer, 0.12);
      obj.material = seatRedLeatherMat;
      return;
    }

    // 7. Fine-grain Black Merino Leather (dashboard, airbag hub, shift knob, seat bolsters, upper doors)
    if (
      /^INT_DASHBOARD_LEATHER_89$|^INT_SW_CENTER_LEATHER_T_120$|^INT_SHIFTKNOB_LEATHER_110$|^INT_SEAT_COLORED_LEATHER_2_108$|^INT_DOOR_DASH_L_320$|^INT_DOOR_DASH_R_220$|^INT_DOOR_DASH_DETACH_250$/i.test(
        pName
      )
    ) {
      applyBoxProjectedCarUVs(obj, invContainer, 0.11);
      obj.material = blackLeatherMat;
      return;
    }

    // 8. Lower Dash & Door Leather Panels (subtle dark slate contrast)
    if (
      /^INT_DASH_COLORED_LEATHER_88$|^INT_DOOR_COLORED_L_319$|^INT_DOOR_COLORED_R_219$|^INT_PL_LEATHER_L_329$|^INT_PL_LEATHER_R_230$/i.test(
        pName
      )
    ) {
      applyBoxProjectedCarUVs(obj, invContainer, 0.11);
      obj.material = darkSlateLeatherMat;
      return;
    }

    // 9. Crimson-Red M Contrast Stitching (doors, seats, console armrest, steering wheel!)
    if (
      /^INT_STITCHES_T_342$|^INT_STITCHES_DOOR_L_331$|^INT_STITCHES_DOOR_R_232$|^INT_STITCH_ALPHA_SEAT_113$|^INT_SW_STITCHES_COLOR_129$/i.test(
        pName
      )
    ) {
      obj.material = getCrimsonStitchMat(srcMat);
      return;
    }

    // 10. Piano-Black Gloss Surround (center vent bezel, seat carbon/gloss inlays)
    if (/^INT_PL_GLOSSY_104$|^INT_SEAT_GLOSSY_PL_109$/i.test(pName)) {
      obj.material = pianoBlackMat;
      return;
    }

    // 11. Backlit Cockpit Switchgear & Steering Multifunction Button Icons
    if (
      /^INT_DECALS_EMISSIVE_90$|^INT_DOOR_EMISSIVE_DECALS_ALPHA_L_321$|^INT_DOOR_EMISSIVE_DECALS_ALPHA_R_221$|^INT_SW_DECAL_121$|^INT_DIGITAL_DISPLAY_2_93$|^INT_CLUSTER_LIGHTS_EMISSIVE/i.test(
        pName
      )
    ) {
      const intensity = /INT_DIGITAL_DISPLAY_2/i.test(pName) ? 0.95 : 0.72;
      obj.material = getBacklitDecalMat(srcMat, intensity);
      return;
    }

    // 12. BMW M Tricolor Interior Badges
    if (/^INT_BMW_COLORED_LOGO_LIGHTBLUE_83$/i.test(pName)) {
      obj.material = mLightBlueMat;
      return;
    }
    if (/^INT_BMW_COLORED_LOGO_DARKBLUE_82$/i.test(pName)) {
      obj.material = mDarkBlueMat;
      return;
    }
    if (/^INT_BMW_COLORED_LOGO_RED_84$/i.test(pName)) {
      obj.material = mBadgeRedMat;
      return;
    }

    // 13. Auto-Dimming Reflective Rearview Mirror
    if (/^MIRROR_INT_65$/i.test(pName)) {
      obj.material = mirrorMat;
      return;
    }

    // 14. Headliner / Anthracite A-Pillars
    if (/^INT_HEADLINER_96$/i.test(pName)) {
      obj.material = headlinerMat;
      return;
    }

    // 15. Remaining collapsed EXT_DEFROSTER / flat-grey interior plastics -> deep satin charcoal trim
    if (
      /^INT_PL_102$|^INT_DOOR_PL_L_326$|^INT_DOOR_PL_R_226$|^INT_DOOR_RUBBER_|^INT_SW_BLACK_117$|^INT_SW_LEATHER_PL_123$|^INT_SW_PL_BUTTON_127$|^INT_SW_PEDAL_PL_|^INT_BLACK_81$|^INT_BLACK_DOOR_|^INT_MOTTLE_RUBBER_100$|^INT_RUBBER_106$/i.test(
        tag
      )
    ) {
      obj.material = satinTrimMat;
    }
  });
}

// Cull choppy low-poly triangles inside a car-space bounding box (used to remove blocky GLB hex dials cleanly!)
function cullTrianglesInCarBox(mesh, invContainer, boxMin, boxMax) {
  const srcGeo = mesh.geometry;
  if (!srcGeo || !srcGeo.attributes?.position) return;
  const geo = srcGeo.clone();
  mesh.geometry = geo;

  const posAttr = geo.attributes.position;
  const toCar = new THREE.Matrix4().multiplyMatrices(invContainer, mesh.matrixWorld);
  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();

  const inBox = (p) =>
    p.x >= boxMin[0] && p.x <= boxMax[0] &&
    p.y >= boxMin[1] && p.y <= boxMax[1] &&
    p.z >= boxMin[2] && p.z <= boxMax[2];

  if (geo.index) {
    const idx = geo.index;
    const kept = [];
    for (let t = 0; t < idx.count; t += 3) {
      const a = idx.getX(t);
      const b = idx.getX(t + 1);
      const c = idx.getX(t + 2);
      v0.fromBufferAttribute(posAttr, a).applyMatrix4(toCar);
      v1.fromBufferAttribute(posAttr, b).applyMatrix4(toCar);
      v2.fromBufferAttribute(posAttr, c).applyMatrix4(toCar);
      // Remove triangle if centroid or majority of its vertices sit in the choppy hex dial protrusion zone
      const cx = (v0.x + v1.x + v2.x) / 3;
      const cy = (v0.y + v1.y + v2.y) / 3;
      const cz = (v0.z + v1.z + v2.z) / 3;
      if (inBox({ x: cx, y: cy, z: cz })) continue;
      kept.push(a, b, c);
    }
    const nextIdx = posAttr.count <= 65535 ? new Uint16Array(kept) : new Uint32Array(kept);
    geo.setIndex(new THREE.BufferAttribute(nextIdx, 1));
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
  }
}

// ============================================================================
// 1b. 2019 Audi R8 V10 Performance Quattro Interior Material Restoration Pass
// ============================================================================
export function upgradeR8InteriorMaterials(container) {
  container.updateMatrixWorld(true);
  const invContainer = container.matrixWorld.clone().invert();
  const allowClearcoat = Boolean(PERF.usePlayerClearcoat);

  const carbonTex = getCarbonFiberTextures();
  const alcantaraTex = getAlcantaraTexture();

  const makeMat = (Ctor, params) => {
    const m = new Ctor(params);
    m.userData.redlineCustomInterior = true;
    m.userData.redlineRole = 'interior';
    return m;
  };

  // Glossy 2x2 twill carbon fiber with true tangent-space weave normal map (monoposto, console, door inserts)
  const carbonNorm = getCarbonNormalMap();
  const r8CarbonMat = allowClearcoat
    ? makeMat(THREE.MeshPhysicalMaterial, {
        name: 'r8_int_carbon_twill',
        color: 0xffffff,
        map: carbonTex.map,
        roughnessMap: carbonTex.roughnessMap,
        normalMap: carbonNorm,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughness: 0.24,
        metalness: 0.18,
        clearcoat: 0.96,
        clearcoatRoughness: 0.08,
        envMapIntensity: 1.15,
      })
    : makeMat(THREE.MeshStandardMaterial, {
        name: 'r8_int_carbon_twill',
        color: 0xffffff,
        map: carbonTex.map,
        roughnessMap: carbonTex.roughnessMap,
        normalMap: carbonNorm,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughness: 0.24,
        metalness: 0.24,
        envMapIntensity: 1.15,
      });

  // Charcoal Alcantara micro-suede (flat-bottom steering wheel rim & bucket seat inserts)
  const r8AlcantaraMat = makeMat(THREE.MeshStandardMaterial, {
    name: 'r8_int_alcantara',
    color: 0xc2c8d2,
    map: alcantaraTex,
    roughness: 0.93,
    metalness: 0.02,
    envMapIntensity: 0.36,
  });

  // Auto-dimming reflective interior rearview mirror
  const r8MirrorMat = makeMat(THREE.MeshStandardMaterial, {
    name: 'r8_int_mirror_glass',
    color: 0x2a3648,
    roughness: 0.05,
    metalness: 0.96,
    envMapIntensity: 1.9,
  });

  // Glossy Audi Ceramic Red brake calipers (pops cleanly behind dark machined wheels!)
  const r8CaliperMat = makeMat(THREE.MeshStandardMaterial, {
    name: 'r8_ceramic_caliper_red',
    color: 0xd80e1c,
    roughness: 0.24,
    metalness: 0.45,
    envMapIntensity: 1.35,
  });

  let calibratedMainInteriorMat = null;

  container.traverse((obj) => {
    if (!obj.isMesh) return;
    const pName = obj.parent ? obj.parent.name || '' : '';
    const srcMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    const mName = srcMat ? srcMat.name || '' : '';

    // Glossy red ceramic brake calipers
    if (/^R8CalliperExotic6_Front_LSG3$/i.test(mName)) {
      obj.material = r8CaliperMat;
      return;
    }

    // Interior rearview mirror glass
    if (/^rInterior1_Mesh_007_M_Interior_Max3$/i.test(pName)) {
      obj.material = r8MirrorMat;
      return;
    }

    // Steering wheel Alcantara rim & seat Alcantara inserts
    if (/^rM_InteriorTiledSimple_Max1$/i.test(mName)) {
      applyBoxProjectedCarUVs(obj, invContainer, 0.085);
      obj.material = r8AlcantaraMat;
      return;
    }

    // Glossy 2x2 twill carbon fiber interior trim (monoposto surround, center console, door inserts)
    if (/^rM_InteriorTiled_Common_Max1$/i.test(mName)) {
      applyBoxProjectedCarUVs(obj, invContainer, 0.036);
      obj.material = r8CarbonMat;
      return;
    }

    // Calibrate main textured Forza interior leather/dash & cull choppy hex climate dial bumps
    if (/^rM_Interior_Max1$/i.test(mName)) {
      if (/^rInterior1_Mesh_007_M_Interior_Max$/i.test(pName)) {
        // Cleanly strip the 3 choppy 6-sided climate dial protrusions so our smooth sculpted teardrop dials sit flush!
        cullTrianglesInCarBox(obj, invContainer, [-0.105, 0.595, -0.512], [0.140, 0.708, -0.440]);
      }
      if (!calibratedMainInteriorMat) {
        calibratedMainInteriorMat = makeMat(THREE.MeshStandardMaterial, {
          name: 'r8_int_leather_main',
          color: 0xd0d6e0,
          map: srcMat.map || null,
          normalMap: srcMat.normalMap || getLeatherNormalMap(),
          normalScale: new THREE.Vector2(0.75, 0.75),
          roughness: 0.68,
          metalness: 0.05,
          envMapIntensity: 0.48,
        });
      }
      obj.material = calibratedMainInteriorMat;
    }
  });
}

// ============================================================================
// 2. Photorealistic 2019 Audi R8 V10 Performance Flat-Bottom Steering Wheel
//    Uses REAL photographed Audi R8 4S cockpit textures (perforated leather,
//    stitched Fine Nappa airbag hub + Audi 4-rings + AIRBAG, left/right wing
//    multifunction switch clusters, red START ENGINE STOP, drive select,
//    checkered Performance Mode, exhaust valve, and macro R8 badge) mapped
//    onto smooth high-poly contoured geometry with true normal maps!
// ============================================================================

function createR8QuattroPlaqueTexture() {
  const c = createCanvas2D(256, 72);
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0e1015';
    ctx.fillRect(0, 0, 256, 72);
    ctx.fillStyle = '#c8d2de';
    ctx.font = 'italic 700 38px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('quattro', 128, 48);
  }
  return finalizeTexture(c, { srgb: true, wrap: THREE.ClampToEdgeWrapping });
}

// Smooth 84-segment D-shaped flat-bottom Audi R8 perforated Nappa leather rim with 10-and-2 thumb bolsters!
function buildFlatBottomR8RimGeometry(majorSegs = 84, minorSegs = 20) {
  const R = 0.156;
  const ringPts = [];

  for (let i = 0; i < majorSegs; i++) {
    const theta = (i / majorSegs) * Math.PI * 2;
    const cx = Math.cos(theta);
    const sy = Math.sin(theta);

    let x = cx * R;
    let y = sy * R;

    // Authentic Audi R8 flat-bottom contour along lower arc
    if (sy < -0.74) {
      const flatBlend = Math.min(1, (-sy - 0.74) / 0.26);
      const s = flatBlend * flatBlend * (3 - 2 * flatBlend);
      y = y * (1 - s * 0.14) - 0.139 * (s * 0.14);
      y = Math.max(-0.141, y);
    }
    ringPts.push(new THREE.Vector3(x, y, 0));
  }

  const curve = new THREE.CatmullRomCurve3(ringPts, true, 'centripetal');
  const frames = curve.computeFrenetFrames(majorSegs, true);
  const positions = [];
  const uvs = [];
  const indices = [];
  const pt = new THREE.Vector3();

  for (let i = 0; i <= majorSegs; i++) {
    const t = i / majorSegs;
    const idx = i % majorSegs;
    curve.getPointAt(t % 1, pt);
    const angle = Math.atan2(pt.y, pt.x);

    // Ergonomic sculpted 10-and-2 & 4-and-8 sport thumb contours matching real R8 4S photo
    const bolsterUL = Math.exp(-Math.pow(angle - 2.50, 2) / 0.055);
    const bolsterUR = Math.exp(-Math.pow(angle - 0.64, 2) / 0.055);
    const bolsterLL = Math.exp(-Math.pow(angle + 2.48, 2) / 0.07);
    const bolsterLR = Math.exp(-Math.pow(angle + 0.66, 2) / 0.07);
    const bolster = (bolsterUL + bolsterUR) * 0.0026 + (bolsterLL + bolsterLR) * 0.0014;

    const rRadial = 0.0176 + bolster;
    const rDepth = 0.0196 + bolster * 0.5;
    const N = frames.normals[idx];
    const B = frames.binormals[idx];

    for (let j = 0; j <= minorSegs; j++) {
      const phi = (j / minorSegs) * Math.PI * 2;
      const cp = Math.cos(phi);
      const sp = Math.sin(phi);
      const px = pt.x + cp * rRadial * N.x + sp * rDepth * B.x;
      const py = pt.y + cp * rRadial * N.y + sp * rDepth * B.y;
      const pz = pt.z + cp * rRadial * N.z + sp * rDepth * B.z;
      positions.push(px, py, pz);
      uvs.push(t * 14, (j / minorSegs) * 2.2);
    }
  }

  const stride = minorSegs + 1;
  for (let i = 0; i < majorSegs; i++) {
    for (let j = 0; j < minorSegs; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

export function buildHighPolyR8SteeringWheel() {
  const wheel = new THREE.Group();
  wheel.name = 'r8_highpoly_steering_wheel';

  const perfLeatherTex = loadR8PhotoTex('perf_leather.png', { repeat: [1, 1], srgb: true });
  const perfLeatherMat = new THREE.MeshStandardMaterial({
    name: 'r8_hp_sw_perf_leather',
    color: 0xd8dce2,
    map: perfLeatherTex,
    normalMap: getPerfLeatherNormalMap(),
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.72,
    metalness: 0.04,
    envMapIntensity: 0.42,
  });

  const hubSideLeatherMat = new THREE.MeshStandardMaterial({
    name: 'r8_hp_sw_leather_side',
    color: 0x1b1e25,
    map: getMerinoLeatherTexture(),
    normalMap: getLeatherNormalMap(),
    normalScale: new THREE.Vector2(0.6, 0.6),
    roughness: 0.62,
    metalness: 0.04,
    envMapIntensity: 0.50,
  });

  const darkSatinMat = new THREE.MeshStandardMaterial({
    name: 'r8_hp_sw_dark_satin',
    color: 0x14171e,
    roughness: 0.48,
    metalness: 0.18,
    envMapIntensity: 0.55,
  });

  // Realistic dark-satin brushed Audi aluminum (reflects realistically without glowing neon white!)
  const satinAluMat = new THREE.MeshStandardMaterial({
    name: 'r8_hp_sw_satin_alu',
    color: 0xaeb6c2,
    map: getBrushedAluTexture(),
    roughness: 0.28,
    metalness: 0.86,
    envMapIntensity: 1.05,
  });

  const darkChromeMat = new THREE.MeshStandardMaterial({
    name: 'r8_hp_sw_dark_chrome',
    color: 0xc2ccd8,
    roughness: 0.16,
    metalness: 0.92,
    envMapIntensity: 1.15,
  });

  // 1. Silky-smooth 84-segment flat-bottom real perforated Nappa leather rim
  wheel.add(new THREE.Mesh(buildFlatBottomR8RimGeometry(84, 20), perfLeatherMat));

  // 2. Smooth 48-segment round domed Fine Nappa leather airbag hub positioned at real-world y = -0.011m!
  //    (Opens up the upper steering-wheel window so the 12.3" Virtual Cockpit is wide & unobstructed!)
  const hubY = -0.011;
  const lathePts = [
    new THREE.Vector2(0.036, -0.044),
    new THREE.Vector2(0.053, -0.026),
    new THREE.Vector2(0.059, -0.006),
    new THREE.Vector2(0.058, 0.016),
    new THREE.Vector2(0.0555, 0.0262),
    new THREE.Vector2(0.049, 0.0306),
    new THREE.Vector2(0.001, 0.0328),
  ];
  const hubGeo = new THREE.LatheGeometry(lathePts, 48);
  hubGeo.rotateX(Math.PI / 2);
  const hubMesh = new THREE.Mesh(hubGeo, hubSideLeatherMat);
  hubMesh.position.y = hubY;
  wheel.add(hubMesh);

  // Real photographed Audi R8 Fine Nappa stitched airbag front face (gently domed onto the cushion with zero lip!)
  const airbagTex = loadR8PhotoTex('airbag_hub.png');
  const airbagFaceMat = new THREE.MeshStandardMaterial({
    name: 'r8_hp_sw_airbag_photo',
    color: 0xdfe3ea,
    map: airbagTex,
    normalMap: getLeatherNormalMap(),
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughness: 0.48,
    metalness: 0.12,
    envMapIntensity: 0.65,
    transparent: true,
    alphaTest: 0.25,
  });
  // Build a smooth 4-ring domed disc so the stitched leather photo hugs the rounded airbag cushion with zero lip or clipping!
  const domeRings = 4;
  const domeSegs = 48;
  const domeR = 0.0545;
  const dPos = [0, 0, 0];
  const dUv = [0.5, 0.5];
  const dIdx = [];
  for (let ir = 1; ir <= domeRings; ir++) {
    const frac = ir / domeRings;
    const rad = domeR * frac;
    const dz = -0.0056 * frac * frac * frac * frac;
    for (let is = 0; is < domeSegs; is++) {
      const a = (is / domeSegs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      dPos.push(ca * rad, sa * rad, dz);
      dUv.push(0.5 + 0.5 * frac * ca, 0.5 + 0.5 * frac * sa);
    }
  }
  for (let is = 0; is < domeSegs; is++) {
    const next = (is + 1) % domeSegs;
    dIdx.push(0, 1 + is, 1 + next);
  }
  for (let ir = 1; ir < domeRings; ir++) {
    const r0 = 1 + (ir - 1) * domeSegs;
    const r1 = 1 + ir * domeSegs;
    for (let is = 0; is < domeSegs; is++) {
      const next = (is + 1) % domeSegs;
      dIdx.push(r0 + is, r1 + is, r1 + next, r0 + is, r1 + next, r0 + next);
    }
  }
  const airbagFaceGeo = new THREE.BufferGeometry();
  airbagFaceGeo.setAttribute('position', new THREE.Float32BufferAttribute(dPos, 3));
  airbagFaceGeo.setAttribute('uv', new THREE.Float32BufferAttribute(dUv, 2));
  airbagFaceGeo.setIndex(dIdx);
  airbagFaceGeo.computeVertexNormals();
  airbagFaceGeo.computeBoundingSphere();

  const airbagFace = new THREE.Mesh(airbagFaceGeo, airbagFaceMat);
  airbagFace.position.set(0, hubY, 0.0338);
  wheel.add(airbagFace);

  // Subtle physical metallic trim bezel kissing the photo's chrome inner ring so real cabin light catches it
  const hubRing = new THREE.Mesh(new THREE.TorusGeometry(0.0392, 0.0013, 10, 48), darkChromeMat);
  hubRing.position.set(0, hubY, 0.0324);
  wheel.add(hubRing);

  // 3. Sculpted Aerodynamic Left & Right Wing Spokes + Real Photographed Audi Multifunction Button Clusters!
  const buildRealWingSpoke = (side) => {
    const s = side;
    // Exact tapered swept-wing shape matching Audi_R8_4S_Cockpit.JPG
    const wingShape = new THREE.Shape();
    wingShape.moveTo(s * 0.054, 0.022);
    wingShape.lineTo(s * 0.126, 0.014);
    wingShape.quadraticCurveTo(s * 0.146, 0.002, s * 0.144, -0.020);
    wingShape.quadraticCurveTo(s * 0.140, -0.032, s * 0.124, -0.031);
    wingShape.lineTo(s * 0.052, -0.027);
    wingShape.closePath();

    // Slim brushed-aluminum wing backframe peeking cleanly along the curved perimeter
    const frameGeo = new THREE.ExtrudeGeometry(wingShape, {
      depth: 0.015,
      bevelEnabled: true,
      bevelThickness: 0.0024,
      bevelSize: 0.0022,
      bevelSegments: 4,
    });
    const frameMesh = new THREE.Mesh(frameGeo, satinAluMat);
    frameMesh.position.z = -0.007;
    wheel.add(frameMesh);

    // Recessed dark-satin inner switch body
    const bodyGeo = new THREE.ExtrudeGeometry(wingShape, {
      depth: 0.016,
      bevelEnabled: true,
      bevelThickness: 0.0020,
      bevelSize: 0.0005,
      bevelSegments: 3,
    });
    const bodyMesh = new THREE.Mesh(bodyGeo, darkSatinMat);
    bodyMesh.position.z = -0.004;
    wheel.add(bodyMesh);

    // Real photographed Audi wing button cluster (alpha-masked to exact wing silhouette, subtle backlit glow!)
    const podTex = loadR8PhotoTex(s < 0 ? 'btn_left.png' : 'btn_right.png');
    const podMat = new THREE.MeshStandardMaterial({
      name: s < 0 ? 'r8_hp_sw_pod_left' : 'r8_hp_sw_pod_right',
      color: 0xe6eaf2,
      map: podTex,
      emissive: 0xd0dfff,
      emissiveMap: podTex,
      emissiveIntensity: 0.18,
      roughness: 0.46,
      metalness: 0.10,
      envMapIntensity: 0.52,
      transparent: true,
      alphaTest: 0.25,
    });
    const podFace = new THREE.Mesh(new THREE.PlaneGeometry(0.088, 0.054), podMat);
    podFace.position.set(s * 0.097, -0.005, 0.0148);
    wheel.add(podFace);
  };
  buildRealWingSpoke(-1);
  buildRealWingSpoke(+1);

  // 4. Continuous Sculpted Curved Brushed-Aluminum Lower V-Spoke Yoke (single ExtrudeGeometry with center cutout!)
  const yokeOuter = new THREE.Shape();
  yokeOuter.moveTo(-0.044, -0.052);
  yokeOuter.lineTo(-0.029, -0.126);
  yokeOuter.quadraticCurveTo(-0.026, -0.138, -0.014, -0.138);
  yokeOuter.lineTo(0.014, -0.138);
  yokeOuter.quadraticCurveTo(0.026, -0.138, 0.029, -0.126);
  yokeOuter.lineTo(0.044, -0.052);
  yokeOuter.lineTo(0.033, -0.050);
  yokeOuter.lineTo(0.020, -0.114);
  yokeOuter.quadraticCurveTo(0.018, -0.120, 0.010, -0.120);
  yokeOuter.lineTo(-0.010, -0.120);
  yokeOuter.quadraticCurveTo(-0.018, -0.120, -0.020, -0.114);
  yokeOuter.lineTo(-0.033, -0.050);
  yokeOuter.closePath();

  const yokeGeo = new THREE.ExtrudeGeometry(yokeOuter, {
    depth: 0.013,
    bevelEnabled: true,
    bevelThickness: 0.0022,
    bevelSize: 0.0018,
    bevelSegments: 4,
  });
  const yokeMesh = new THREE.Mesh(yokeGeo, satinAluMat);
  yokeMesh.position.z = -0.005;
  wheel.add(yokeMesh);

  // Recessed dark badge pocket + REAL studio-macro photographed brushed-chrome R8 red-rhombus emblem!
  const badgePocket = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.016, 0.004), darkSatinMat);
  badgePocket.position.set(0, -0.129, 0.009);
  wheel.add(badgePocket);

  const r8BadgeTex = loadR8PhotoTex('r8_badge.png');
  const r8BadgeMat = new THREE.MeshStandardMaterial({
    name: 'r8_hp_sw_r8badge',
    color: 0xffffff,
    map: r8BadgeTex,
    emissive: 0xffffff,
    emissiveMap: r8BadgeTex,
    emissiveIntensity: 0.14,
    roughness: 0.28,
    metalness: 0.22,
  });
  const badgePlate = new THREE.Mesh(new THREE.PlaneGeometry(0.035, 0.014), r8BadgeMat);
  badgePlate.position.set(0, -0.129, 0.0114);
  wheel.add(badgePlate);

  // 5. All 4 Iconic 36-Segment Machined Satellite Controls using REAL photographed button faces!
  const addRealSatellite = (x, y, z, radius, depth, texFile, emHex, emInt) => {
    const pod = new THREE.Group();
    pod.position.set(x, y, z);

    const barrelGeo = new THREE.CylinderGeometry(radius * 0.96, radius * 1.05, depth, 36);
    barrelGeo.rotateX(Math.PI / 2);
    pod.add(new THREE.Mesh(barrelGeo, darkSatinMat));

    // Machined brushed-chrome outer bezel collar
    const bezel = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.95, 0.0016, 10, 36), darkChromeMat);
    bezel.position.z = depth * 0.5;
    pod.add(bezel);

    const tex = loadR8PhotoTex(texFile);
    const faceMat = new THREE.MeshStandardMaterial({
      name: `r8_hp_sw_${texFile.replace('.png', '')}`,
      color: 0xffffff,
      map: tex,
      emissive: new THREE.Color(emHex),
      emissiveMap: tex,
      emissiveIntensity: emInt,
      roughness: 0.34,
      metalness: 0.08,
      transparent: true,
      alphaTest: 0.2,
    });
    const face = new THREE.Mesh(new THREE.CircleGeometry(radius * 0.90, 36), faceMat);
    face.position.z = depth * 0.5 + 0.0007;
    pod.add(face);
    wheel.add(pod);
  };

  // Exact positions measured from Audi_R8_4S_Cockpit.JPG!
  addRealSatellite(0.073, -0.044, 0.016, 0.0150, 0.014, 'btn_start.png', 0xff2238, 0.32);
  addRealSatellite(-0.073, -0.045, 0.016, 0.0150, 0.014, 'btn_drive.png', 0xc8daff, 0.18);
  addRealSatellite(-0.058, -0.078, 0.012, 0.0112, 0.012, 'btn_perf.png', 0xc8daff, 0.16);
  addRealSatellite(0.058, -0.077, 0.012, 0.0112, 0.012, 'btn_exhaust.png', 0xc8daff, 0.16);

  // 6. Sculpted Curved Satin-Aluminum Shift Paddles peeking neatly above the inner wings (matches Photo 1 & 4S!)
  const paddleShape = new THREE.Shape();
  paddleShape.moveTo(0, -0.016);
  paddleShape.lineTo(0.024, -0.020);
  paddleShape.quadraticCurveTo(0.032, 0.012, 0.020, 0.048);
  paddleShape.quadraticCurveTo(0.008, 0.052, 0.002, 0.036);
  paddleShape.closePath();
  const paddleGeo = new THREE.ExtrudeGeometry(paddleShape, {
    depth: 0.004,
    bevelEnabled: true,
    bevelThickness: 0.0014,
    bevelSize: 0.0014,
    bevelSegments: 3,
  });
  const padR = new THREE.Mesh(paddleGeo, satinAluMat);
  padR.position.set(0.076, 0.016, -0.024);
  padR.rotation.y = -0.18;
  wheel.add(padR);

  const padL = new THREE.Mesh(paddleGeo, satinAluMat);
  padL.scale.x = -1;
  padL.position.set(-0.076, 0.016, -0.024);
  padL.rotation.y = 0.18;
  wheel.add(padL);

  // Bake static parts by material for lean mobile draw calls (only ~11 merged meshes total!)
  bakeMeshesByMaterial(wheel);
  return wheel;
}

// ============================================================================
// 2b. Steering Wheel Hero Extras (M4 CSL 12-o'clock red center stripe)
// ============================================================================
export function attachSteeringWheelExtras(carId, swSpin) {
  if (carId !== 'm4csl' || !swSpin) return null;

  // Measured top rim center in m4csl steeringWheelSpin local space: (0, +0.1659, -0.0028)
  // Cross-section at 12-o'clock: rY ≈ 0.0165m, rZ ≈ 0.0188m. Wrap slightly proud (+0.9mm) for zero Z-fighting.
  const stripeMat = new THREE.MeshStandardMaterial({
    name: 'm4csl_sw_red_12oclock',
    color: 0xe21629,
    emissive: 0x380308,
    emissiveIntensity: 0.25,
    roughness: 0.44,
    metalness: 0.05,
    envMapIntensity: 0.95,
  });

  // Slightly curved collar along the top arc of the steering wheel rim
  const segsU = 18;
  const segsV = 6;
  const wheelR = 0.166;
  const arcHalf = 0.056; // ~18.5mm wide vivid red leather 12-o'clock band
  const tubeRY = 0.0174;
  const tubeRZ = 0.0198;

  const positions = [];
  const normals = [];
  const indices = [];

  for (let iv = 0; iv <= segsV; iv++) {
    const theta = -arcHalf + (iv / segsV) * arcHalf * 2; // angle around wheel center from 12-o'clock
    const cx = Math.sin(theta) * wheelR;
    const cy = Math.cos(theta) * wheelR;
    const cz = -0.0028;

    const radX = Math.sin(theta);
    const radY = Math.cos(theta);

    for (let iu = 0; iu <= segsU; iu++) {
      const phi = (iu / segsU) * Math.PI * 2;
      const cosP = Math.cos(phi);
      const sinP = Math.sin(phi);

      const px = cx + radX * cosP * tubeRY;
      const py = cy + radY * cosP * tubeRY;
      const pz = cz + sinP * tubeRZ;
      positions.push(px, py, pz);

      const nx = radX * cosP;
      const ny = radY * cosP;
      const nz = sinP;
      const nl = Math.hypot(nx, ny, nz) || 1;
      normals.push(nx / nl, ny / nl, nz / nl);
    }
  }

  const row = segsU + 1;
  for (let iv = 0; iv < segsV; iv++) {
    for (let iu = 0; iu < segsU; iu++) {
      const a = iv * row + iu;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setIndex(indices);
  geo.computeBoundingSphere();

  const stripeMesh = new THREE.Mesh(geo, stripeMat);
  stripeMesh.name = 'm4csl_sw_red_12oclock_stripe';
  swSpin.add(stripeMesh);
  return stripeMesh;
}

// ============================================================================
// 3. Continuous Live BMW Curved Display (iDrive 8 / 8.5 M Track Cockpit)
// ============================================================================

function drawRoundedRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

// Pre-render the static right-side "M MODE: TRACK" display + static cluster frame once
function buildStaticCurvedDisplayBackdrop(w, h) {
  const canvas = createCanvas2D(w, h);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  // Deep OLED jet-black canvas
  ctx.fillStyle = '#03050a';
  ctx.fillRect(0, 0, w, h);

  // ---- LEFT SIDE STATIC CLUSTER BACKDROP (x: 12..444) ----
  const clBg = ctx.createLinearGradient(12, 0, 444, h);
  clBg.addColorStop(0.0, '#040914');
  clBg.addColorStop(0.5, '#071328');
  clBg.addColorStop(1.0, '#090710');
  ctx.fillStyle = clBg;
  ctx.fillRect(12, 10, 432, h - 20);

  // Subtle ambient red/blue motorsport horizon glow behind the center gear/speed readout
  const cGlow = ctx.createRadialGradient(236, 136, 14, 236, 136, 148);
  cGlow.addColorStop(0.0, 'rgba(38, 105, 225, 0.34)');
  cGlow.addColorStop(0.55, 'rgba(180, 22, 46, 0.16)');
  cGlow.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = cGlow;
  ctx.fillRect(12, 10, 432, h - 20);

  // Subtle diagonal BMW M tricolor accent bars at left cluster edge
  const mColors = ['#35a7ff', '#1b47b8', '#e61c32'];
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = mColors[i];
    ctx.beginPath();
    ctx.moveTo(22 + i * 8, 22);
    ctx.lineTo(27 + i * 8, 22);
    ctx.lineTo(20 + i * 8, 42);
    ctx.lineTo(15 + i * 8, 42);
    ctx.closePath();
    ctx.fill();
  }

  // Left-side BMW M mode list (positioned cleanly inside wheel opening so rim never clips text!)
  const modeItems = [
    { label: 'SPORT+', active: true },
    { label: 'TRACK', active: false },
    { label: 'MDM', active: false },
    { label: 'M1', active: false },
  ];
  ctx.font = '600 10px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'left';
  for (let i = 0; i < modeItems.length; i++) {
    const yy = 86 + i * 22;
    if (modeItems[i].active) {
      ctx.fillStyle = 'rgba(46, 130, 255, 0.24)';
      drawRoundedRect(ctx, 84, yy - 11, 66, 16, 4);
      ctx.fill();
      ctx.fillStyle = '#3ea8ff';
      ctx.fillRect(84, yy - 11, 3, 16);
      ctx.fillStyle = '#eef6ff';
    } else {
      ctx.fillStyle = 'rgba(180, 198, 226, 0.72)';
    }
    ctx.fillText(modeItems[i].label, 92, yy + 1);
  }

  // Right cluster tachometer scale ticks (background outline)
  for (let i = 0; i < 16; i++) {
    const frac = i / 15;
    const x0 = 336 + frac * 76;
    const y0 = 196 - frac * 124;
    ctx.fillStyle = frac > 0.78 ? 'rgba(235, 34, 54, 0.30)' : 'rgba(130, 165, 220, 0.22)';
    ctx.save();
    ctx.translate(x0, y0);
    ctx.rotate(-0.34);
    ctx.fillRect(0, 0, 14 + frac * 8, 4.5);
    ctx.restore();
  }

  // ---- SEAMLESS GLOSS BLACK BRIDGE GAP (x: 444..470) ----
  ctx.fillStyle = '#030407';
  ctx.fillRect(444, 0, 26, h);

  // ---- RIGHT SIDE CENTER TOUCHSCREEN: AUTHENTIC "M MODE: TRACK" (x: 470..1012) ----
  const rx = 472;
  const rw = 538;
  const rBg = ctx.createLinearGradient(rx, 10, rx + rw, h - 10);
  rBg.addColorStop(0.0, '#060c1a');
  rBg.addColorStop(0.55, '#071022');
  rBg.addColorStop(1.0, '#130710');
  ctx.fillStyle = rBg;
  ctx.fillRect(rx, 10, rw, h - 20);

  // Left vertical iDrive 8 sidebar rail
  ctx.fillStyle = 'rgba(12, 24, 48, 0.85)';
  ctx.fillRect(rx, 10, 38, h - 46);
  ctx.strokeStyle = 'rgba(95, 135, 200, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(rx + 38, 10);
  ctx.lineTo(rx + 38, h - 36);
  ctx.stroke();

  // Sidebar crisp mini icons
  ctx.fillStyle = '#7bb4ff';
  drawRoundedRect(ctx, rx + 8, 34, 22, 22, 4);
  ctx.fill();
  ctx.fillStyle = '#071226';
  ctx.font = 'bold 12px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('M', rx + 19, 49);

  ctx.fillStyle = 'rgba(190, 212, 240, 0.68)';
  ctx.font = '600 9px "Segoe UI", Arial, sans-serif';
  ctx.fillText('SETUP', rx + 19, 86);
  ctx.fillText('TRACK', rx + 19, 122);
  ctx.fillText('LAP', rx + 19, 158);

  // Top iDrive status bar
  ctx.fillStyle = 'rgba(185, 208, 240, 0.72)';
  ctx.font = '600 11px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('<   M MODE', rx + 50, 28);
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(210, 224, 245, 0.80)';
  ctx.fillText('5G   M-DRIFT   21:42', rx + rw - 16, 28);

  // Center-left "TRACK" heading & description (compact so red-and-white racing kerb sits clearly in Driver POV!)
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 22px "Segoe UI", Arial, sans-serif';
  ctx.fillText('TRACK', rx + 50, 70);

  ctx.fillStyle = 'rgba(195, 210, 232, 0.78)';
  ctx.font = '400 11px "Segoe UI", Arial, sans-serif';
  ctx.fillText('M Track Mode active. Race telemetry', rx + 50, 92);
  ctx.fillText('and shift lights tuned for maximum', rx + 50, 108);
  ctx.fillText('driver focus.', rx + 50, 124);

  // Mode Selector Pills: ROAD | SPORT | TRACK (highlighted bright blue pill matching photo!)
  const pillY = 156;
  ctx.font = '700 11px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';

  // ROAD
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  drawRoundedRect(ctx, rx + 48, pillY, 56, 22, 5);
  ctx.fill();
  ctx.fillStyle = 'rgba(215, 226, 242, 0.78)';
  ctx.fillText('ROAD', rx + 76, pillY + 15);

  // SPORT (crimson M text matching photo!)
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  drawRoundedRect(ctx, rx + 110, pillY, 60, 22, 5);
  ctx.fill();
  ctx.fillStyle = '#f03044';
  ctx.fillText('SPORT', rx + 140, pillY + 15);

  // TRACK (active illuminated blue pill!)
  const pillGrad = ctx.createLinearGradient(rx + 176, pillY, rx + 240, pillY + 22);
  pillGrad.addColorStop(0.0, '#1e6df0');
  pillGrad.addColorStop(1.0, '#2e8cff');
  ctx.fillStyle = pillGrad;
  drawRoundedRect(ctx, rx + 176, pillY, 64, 22, 5);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillText('TRACK', rx + 208, pillY + 15);

  // ---- ICONIC CURVED RED-AND-WHITE RACING KERB GRAPHIC (placed prominently in Driver POV sightline!) ----
  const kx = rx + 346;
  const ky = 116;

  // Crimson radial ambient glow behind kerb chicane
  const kerbGlow = ctx.createRadialGradient(kx, ky, 10, kx, ky, 98);
  kerbGlow.addColorStop(0.0, 'rgba(225, 26, 48, 0.54)');
  kerbGlow.addColorStop(0.55, 'rgba(135, 14, 34, 0.26)');
  kerbGlow.addColorStop(1.0, 'rgba(6, 10, 20, 0)');
  ctx.fillStyle = kerbGlow;
  ctx.beginPath();
  ctx.arc(kx, ky, 98, 0, Math.PI * 2);
  ctx.fill();

  // Concentric glowing red orbital track ring
  ctx.strokeStyle = 'rgba(240, 38, 60, 0.78)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(kx, ky, 76, -Math.PI * 0.84, Math.PI * 0.40);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 85, 105, 0.34)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(kx, ky, 65, -Math.PI * 0.90, Math.PI * 0.55);
  ctx.stroke();

  // Dark asphalt track ribbon sweeping around the apex
  ctx.strokeStyle = '#181e2c';
  ctx.lineWidth = 30;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(kx + 6, ky + 24, 58, -Math.PI * 0.85, -Math.PI * 0.08);
  ctx.stroke();

  // Subtle track lane white edge line
  ctx.strokeStyle = 'rgba(220, 232, 248, 0.48)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(kx + 6, ky + 24, 71, -Math.PI * 0.84, -Math.PI * 0.10);
  ctx.stroke();

  // Alternating vivid crimson & bright white apex racing kerb blocks (exact visual signature from user's photo!)
  const kerbCount = 11;
  const aStart = -Math.PI * 0.86;
  const aEnd = -Math.PI * 0.08;
  const stepA = (aEnd - aStart) / kerbCount;
  for (let i = 0; i < kerbCount; i++) {
    const a0 = aStart + i * stepA;
    const a1 = a0 + stepA * 0.92;
    ctx.strokeStyle = i % 2 === 0 ? '#e61c30' : '#f4f7fc';
    ctx.lineWidth = 12;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.arc(kx + 6, ky + 24, 47, a0, a1);
    ctx.stroke();
  }

  // ---- BOTTOM iDRIVE 8 CLIMATE BAR (- 21.0° +  |  icons  |  - 21.0° +) lifted cleanly above bezel ----
  ctx.fillStyle = 'rgba(4, 8, 16, 0.94)';
  ctx.fillRect(rx, h - 42, rw, 32);
  ctx.strokeStyle = 'rgba(110, 145, 200, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(rx, h - 42);
  ctx.lineTo(rx + rw, h - 42);
  ctx.stroke();

  ctx.fillStyle = '#dce8fa';
  ctx.font = '600 13px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('−  21.0°  +', rx + 46, h - 22);
  ctx.textAlign = 'right';
  ctx.fillText('−  21.0°  +', rx + rw - 24, h - 22);

  // Center shortcut dock icons
  ctx.fillStyle = 'rgba(205, 220, 244, 0.72)';
  const dockCx = rx + rw * 0.52;
  for (let d = -2; d <= 2; d++) {
    drawRoundedRect(ctx, dockCx + d * 24 - 4, h - 31, 9, 9, 2);
    ctx.fill();
  }

  return canvas;
}

// Build a gently concave curved panel mesh facing the driver (+Z side)
function buildCurvedPanelGeometry(xLeft, xRight, yBottom, yTop, segsX, zCurveFn, topTiltDz = -0.009) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  const dx = xRight - xLeft;
  for (let iy = 0; iy <= 1; iy++) {
    const v = iy;
    const y = yBottom + v * (yTop - yBottom);
    const zTilt = (v - 0.5) * topTiltDz;
    for (let ix = 0; ix <= segsX; ix++) {
      const u = ix / segsX;
      const x = xLeft + u * dx;
      const z = zCurveFn(u) + zTilt;
      positions.push(x, y, z);
      uvs.push(u, v);

      // Finite-difference surface tangent for smooth specular reflections
      const eps = 0.01;
      const zPrev = zCurveFn(Math.max(0, u - eps));
      const zNext = zCurveFn(Math.min(1, u + eps));
      const tx = dx * (Math.min(1, u + eps) - Math.max(0, u - eps));
      const tz = zNext - zPrev;
      // Normal = cross(T_x, T_y) where T_y ≈ (0, yTop - yBottom, topTiltDz)
      const nx = -tz;
      const ny = -(topTiltDz / (yTop - yBottom)) * tx;
      const nz = tx;
      const nl = Math.hypot(nx, ny, nz) || 1;
      normals.push(nx / nl, ny / nl, nz / nl);
    }
  }

  const row = segsX + 1;
  for (let ix = 0; ix < segsX; ix++) {
    const a = ix;
    const b = ix + 1;
    const c = row + ix;
    const d = row + ix + 1;
    indices.push(a, b, c, b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

// Build slim solid curved glass bezel + anodized rear shell for the BMW Curved Display
function buildCurvedBezelShellGeometry(xLeft, xRight, yBottom, yTop, segsX, zCurveFn, thickness = 0.009, topTiltDz = -0.009) {
  const positions = [];
  const indices = [];
  const dx = xRight - xLeft;

  // 4 perimeter strips: front face (2 rows) + back face (2 rows) + top/bottom/left/right caps
  const pushGrid = (zOff) => {
    const base = positions.length / 3;
    for (let iy = 0; iy <= 1; iy++) {
      const y = yBottom + iy * (yTop - yBottom);
      const zTilt = (iy - 0.5) * topTiltDz;
      for (let ix = 0; ix <= segsX; ix++) {
        const u = ix / segsX;
        positions.push(xLeft + u * dx, y, zCurveFn(u) + zTilt + zOff);
      }
    }
    return base;
  };

  const row = segsX + 1;
  const fBase = pushGrid(-0.0012); // Front bezel flush right behind active OLED plane
  const bBase = pushGrid(-0.0012 - thickness); // Solid rear housing

  for (let ix = 0; ix < segsX; ix++) {
    // Front (+Z)
    indices.push(fBase + ix, fBase + ix + 1, fBase + row + ix);
    indices.push(fBase + ix + 1, fBase + row + ix + 1, fBase + row + ix);
    // Back (-Z)
    indices.push(bBase + ix, bBase + row + ix, bBase + ix + 1);
    indices.push(bBase + ix + 1, bBase + row + ix, bBase + row + ix + 1);
    // Top (+Y)
    indices.push(fBase + row + ix, fBase + row + ix + 1, bBase + row + ix);
    indices.push(fBase + row + ix + 1, bBase + row + ix + 1, bBase + row + ix);
    // Bottom (-Y)
    indices.push(fBase + ix, bBase + ix, fBase + ix + 1);
    indices.push(fBase + ix + 1, bBase + ix, bBase + ix + 1);
  }
  // Left edge (-X)
  indices.push(bBase, fBase, bBase + row, fBase, fBase + row, bBase + row);
  // Right edge (+X)
  indices.push(fBase + segsX, bBase + segsX, fBase + row + segsX, bBase + segsX, bBase + row + segsX, fBase + row + segsX);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

export function attachM4CSLCurvedDisplay(bodyGroup) {
  if (!bodyGroup) return null;

  const W = 1024;
  const H = 256;
  const staticBackdrop = buildStaticCurvedDisplayBackdrop(W, H);
  const liveCanvas = createCanvas2D(W, H);
  const ctx = liveCanvas.getContext('2d');
  if (ctx) {
    ctx.drawImage(staticBackdrop, 0, 0);
  }

  const screenTex = new THREE.CanvasTexture(liveCanvas);
  screenTex.colorSpace = THREE.SRGBColorSpace;
  screenTex.anisotropy = Math.min(8, PERF.maxAnisotropy || 4);
  screenTex.minFilter = THREE.LinearFilter;
  screenTex.magFilter = THREE.LinearFilter;

  // Measured exact sweet spot in m4csl.glb:
  // Proud of the old gauge hood (z <= -0.475) and clear of steering wheel paddles (z >= -0.408),
  // sitting just above the glossy carbon dash & vents and below the driver's forward road sightline!
  const xLeft = -0.548;
  const xRight = 0.212;
  const yBottom = 0.842;
  const yTop = 0.978;
  const zCurve = (u) => -0.461 + 0.048 * (u - 0.28) * (u - 0.28);

  const group = new THREE.Group();
  group.name = 'm4csl_curved_display';

  // Slim gloss-black glass bezel & anodized backing shell
  const bezelGeo = buildCurvedBezelShellGeometry(
    xLeft - 0.008,
    xRight + 0.008,
    yBottom - 0.007,
    yTop + 0.007,
    18,
    zCurve,
    0.009,
    -0.008
  );
  const bezelMat = new THREE.MeshStandardMaterial({
    name: 'm4csl_curved_display_bezel',
    color: 0x07090d,
    roughness: 0.14,
    metalness: 0.42,
    envMapIntensity: 1.5,
  });
  const bezelMesh = new THREE.Mesh(bezelGeo, bezelMat);
  group.add(bezelMesh);

  // Subtle dark rear mounting brackets connecting display bottom cleanly onto dash top
  const footGeo = new THREE.BoxGeometry(0.055, 0.048, 0.016);
  for (const fx of [-0.40, -0.02]) {
    const u = (fx - xLeft) / (xRight - xLeft);
    const foot = new THREE.Mesh(footGeo, bezelMat);
    foot.position.set(fx, yBottom - 0.022, zCurve(u) - 0.012);
    group.add(foot);
  }

  // Active self-lit OLED screen surface (crisp, vivid, never washes out into bloom haze)
  const screenGeo = buildCurvedPanelGeometry(xLeft, xRight, yBottom, yTop, 18, zCurve, -0.008);
  const screenMat = new THREE.MeshBasicMaterial({
    name: 'm4csl_curved_display_oled',
    map: screenTex,
    color: 0xf4f8ff,
    toneMapped: false,
  });
  const screenMesh = new THREE.Mesh(screenGeo, screenMat);
  group.add(screenMesh);

  bodyGroup.add(group);

  let lastDrawMs = -1;
  let lastKey = '';

  function renderTelemetry(state) {
    if (!ctx) return;

    const speedKmh = Math.max(0, Math.round(state ? state.speedKmh || 0 : 0));
    const rpm = Math.max(0, Math.min(1, state ? state.rpm || 0 : 0.12));
    const gearNum = state && state.inReverse ? 'R' : speedKmh < 1 && (!state || state.throttle < 0.05) ? 'P' : String(state ? state.gear || 1 : 1);
    const tcsOn = state ? state.tcsEnabled !== false : true;
    const braking = state ? state.brake > 0.08 : false;

    // Only redraw the dynamic left cluster region (x: 0..446) from static backdrop — ultra-fast!
    ctx.drawImage(staticBackdrop, 0, 0, 446, H, 0, 0, 446, H);

    // 1. BMW M Shift-Light Bar across top of instrument cluster
    const ledCount = 14;
    const activeLeds = Math.round(Math.max(0, (rpm - 0.42) / 0.58) * ledCount);
    const redlineFlash = rpm > 0.93 && ((Date.now() >> 6) & 1) === 0;
    for (let i = 0; i < ledCount; i++) {
      const lx = 132 + i * 16;
      const ly = 24;
      const lit = i < activeLeds;
      let col = 'rgba(85, 112, 155, 0.22)';
      if (lit) {
        if (i < 7) col = '#26e878';
        else if (i < 11) col = '#ffc424';
        else col = redlineFlash ? '#ffffff' : '#ff1f38';
      }
      ctx.fillStyle = col;
      drawRoundedRect(ctx, lx, ly, 12, 8, 2);
      ctx.fill();
    }

    // 2. Hero Center GEAR Display (bold white matching the photo's P / Gear readout!)
    ctx.textAlign = 'center';
    ctx.fillStyle = rpm > 0.90 ? '#ff3348' : '#ffffff';
    ctx.font = '800 58px "Segoe UI", Arial, sans-serif';
    ctx.fillText(gearNum, 236, 128);

    // 3. Live Digital KM/H Speed Readout right beneath Gear
    ctx.fillStyle = '#eaf4ff';
    ctx.font = '700 42px "Segoe UI", Arial, sans-serif';
    ctx.fillText(String(speedKmh), 236, 178);

    ctx.fillStyle = 'rgba(166, 194, 232, 0.78)';
    ctx.font = '600 13px "Segoe UI", Arial, sans-serif';
    ctx.fillText('km/h', 236, 198);

    // 4. Sweeping Angular BMW M Tachometer Bars (right side of cluster)
    const litBars = Math.round(rpm * 16);
    for (let i = 0; i < litBars; i++) {
      const frac = i / 15;
      const x0 = 336 + frac * 76;
      const y0 = 196 - frac * 124;
      ctx.fillStyle = frac > 0.78 ? '#ff243c' : frac > 0.52 ? '#ff6a3a' : '#35a8ff';
      ctx.save();
      ctx.translate(x0, y0);
      ctx.rotate(-0.34);
      ctx.fillRect(0, 0, 14 + frac * 8, 4.8);
      ctx.restore();
    }

    // 5. Crisp Bottom Telemetry Status Strip (shifted cleanly inside wheel opening!)
    ctx.textAlign = 'left';
    ctx.font = '700 11px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = tcsOn ? '#38d896' : '#ff4d5e';
    ctx.fillText(tcsOn ? 'MDM' : 'DSC OFF', 86, 218);

    ctx.fillStyle = braking ? '#ff2d46' : 'rgba(158, 184, 222, 0.72)';
    ctx.fillText(braking ? 'BRAKE' : 'M TRACK', 142, 218);

    // Dynamic RPM numeric readout bottom-right of cluster
    const rpmValue = Math.round(900 + rpm * 6500);
    ctx.textAlign = 'right';
    ctx.fillStyle = rpm > 0.88 ? '#ff384e' : 'rgba(204, 222, 248, 0.84)';
    ctx.fillText(`${rpmValue} RPM`, 418, 218);

    screenTex.needsUpdate = true;
  }

  // Paint initial idle/ready frame immediately
  renderTelemetry({ speedKmh: 0, rpm: 0.12, gear: 1, throttle: 0, tcsEnabled: true });

  return {
    group,
    update(physicsState, nowMs = performance.now()) {
      if (!physicsState) return;
      // Throttle canvas upload to ~20 Hz for buttery-smooth mobile performance
      if (lastDrawMs >= 0 && nowMs - lastDrawMs < 48) return;
      const sp = Math.round(physicsState.speedKmh || 0);
      const rpmBucket = Math.round(Math.max(0, Math.min(1, physicsState.rpm || 0)) * 40);
      const gearKey = physicsState.inReverse ? 'R' : sp < 1 && physicsState.throttle < 0.05 ? 'P' : physicsState.gear || 1;
      const tcsKey = physicsState.tcsEnabled !== false ? 1 : 0;
      const brkKey = physicsState.brake > 0.08 ? 1 : 0;
      const key = `${sp}|${rpmBucket}|${gearKey}|${tcsKey}|${brkKey}`;
      if (key === lastKey && rpmBucket < 38) return;
      lastDrawMs = nowMs;
      lastKey = key;
      renderTelemetry(physicsState);
    },
  };
}

// ============================================================================
// 3b. Live 12.3" Audi Virtual Cockpit (R8 V10 Performance Monoposto Cluster!)
//     Matches Photos 1, 2 & 3: central sweeping 0-10 x1000 RPM V10 tachometer,
//     bold center gear box + digital km/h, shift lights, G-meter, Power/Torque!
// ============================================================================

function buildR8VirtualCockpitBackdrop(w, h) {
  const c = createCanvas2D(w, h);
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  // Jet-black Audi OLED base
  ctx.fillStyle = '#030508';
  ctx.fillRect(0, 0, w, h);

  // Subtle Audi Virtual Cockpit dark-gunmetal trapezoidal frame gradient
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.52, 24, w * 0.5, h * 0.52, w * 0.48);
  bg.addColorStop(0.0, '#0b1019');
  bg.addColorStop(0.58, '#060910');
  bg.addColorStop(1.0, '#020306');
  ctx.fillStyle = bg;
  ctx.fillRect(10, 10, w - 20, h - 20);

  // Crisp top Virtual Cockpit header bar (status + time + Performance mode)
  ctx.strokeStyle = 'rgba(205, 220, 240, 0.16)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(42, 42);
  ctx.lineTo(w - 42, 42);
  ctx.stroke();

  ctx.fillStyle = 'rgba(220, 232, 248, 0.84)';
  ctx.font = '700 16px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('19:01', 54, 33);
  ctx.fillStyle = '#e62236';
  ctx.fillText('PERFORMANCE', 130, 33);

  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(208, 222, 242, 0.80)';
  ctx.fillText('QUATTRO  •  5.2 V10 FSI', w - 54, 33);

  // ---- CENTRAL GIANT V10 TACHOMETER DIAL RING (0..10 x1000 RPM) ----
  const cx = w * 0.5;
  const cy = h * 0.56;
  const radOuter = 136;

  // Subtle crimson halo around central V10 dial
  const dialGlow = ctx.createRadialGradient(cx, cy, radOuter * 0.55, cx, cy, radOuter + 24);
  dialGlow.addColorStop(0.0, 'rgba(225, 26, 46, 0.0)');
  dialGlow.addColorStop(0.75, 'rgba(215, 24, 44, 0.16)');
  dialGlow.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = dialGlow;
  ctx.beginPath();
  ctx.arc(cx, cy, radOuter + 24, 0, Math.PI * 2);
  ctx.fill();

  // Outer metallic chrome-silver bezel arc
  ctx.strokeStyle = 'rgba(210, 222, 238, 0.38)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, radOuter, Math.PI * 0.74, Math.PI * 2.26);
  ctx.stroke();

  // Inner dark metallic dial face
  ctx.fillStyle = 'rgba(8, 12, 20, 0.92)';
  ctx.beginPath();
  ctx.arc(cx, cy, radOuter - 18, 0, Math.PI * 2);
  ctx.fill();

  // Redline zone arc (8.5 .. 10.0 x1000 RPM!)
  const startA = Math.PI * 0.76;
  const sweepA = Math.PI * 1.48;
  const redStartA = startA + sweepA * 0.84;
  ctx.strokeStyle = '#e81c30';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(cx, cy, radOuter - 10, redStartA, startA + sweepA);
  ctx.stroke();

  // Crisp radial ticks & 0..10 RPM numerals around perimeter (matching Photo 1!)
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= 20; i++) {
    const frac = i / 20;
    const a = startA + frac * sweepA;
    const isMajor = i % 2 === 0;
    const r0 = radOuter - (isMajor ? 22 : 15);
    const r1 = radOuter - 4;
    ctx.strokeStyle = frac >= 0.84 ? '#ff2c42' : isMajor ? '#eef4ff' : 'rgba(180,196,220,0.45)';
    ctx.lineWidth = isMajor ? 2.6 : 1.4;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();

    if (isMajor) {
      const num = i / 2;
      const rTxt = radOuter - 36;
      ctx.fillStyle = num >= 9 ? '#ff2a40' : '#eef5ff';
      ctx.font = num >= 9 ? '800 18px "Segoe UI", Arial, sans-serif' : '700 17px "Segoe UI", Arial, sans-serif';
      ctx.fillText(String(num), cx + Math.cos(a) * rTxt, cy + Math.sin(a) * rTxt);
    }
  }
  ctx.textBaseline = 'alphabetic';

  // Iconic Audi Sport red rhombus + R8 badge at upper inner center of tach (matching Photo 3!)
  ctx.fillStyle = '#e41c30';
  ctx.beginPath();
  ctx.moveTo(cx - 26, cy - 58);
  ctx.lineTo(cx - 19, cy - 76);
  ctx.lineTo(cx - 12, cy - 76);
  ctx.lineTo(cx - 19, cy - 58);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'italic 900 18px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('R8', cx - 10, cy - 60);

  // ---- LEFT WING STATIC FRAME: G-METER & TELEMETRY (matching Photo 1!) ----
  const gx = 196;
  const gy = h * 0.56;
  ctx.strokeStyle = 'rgba(205, 220, 240, 0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(gx, gy, 74, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(205, 220, 240, 0.14)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(gx, gy, 42, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(gx - 74, gy);
  ctx.lineTo(gx + 74, gy);
  ctx.moveTo(gx, gy - 74);
  ctx.lineTo(gx, gy + 74);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(195, 212, 238, 0.78)';
  ctx.font = '700 13px "Segoe UI", Arial, sans-serif';
  ctx.fillText('G-METER', gx, gy - 88);

  // ---- RIGHT WING STATIC FRAME: AUTHENTIC CIRCULAR POWER & TORQUE MINI-DIALS (exact Photo 1!) ----
  const pCx = w - 252;
  const tCx = w - 132;
  const mCy = h * 0.56;
  const mRad = 48;
  for (const [mcx, title, unit] of [[pCx, 'POWER', 'PS'], [tCx, 'TORQUE', 'Nm']]) {
    ctx.strokeStyle = 'rgba(205, 220, 240, 0.24)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(mcx, mCy, mRad, Math.PI * 0.78, Math.PI * 2.22);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(195, 212, 238, 0.80)';
    ctx.font = '700 12px "Segoe UI", Arial, sans-serif';
    ctx.fillText(title, mcx, mCy - 60);
    ctx.fillStyle = 'rgba(160, 180, 210, 0.72)';
    ctx.font = '600 11px "Segoe UI", Arial, sans-serif';
    ctx.fillText(unit, mcx, mCy + 24);
  }

  // Far-left Coolant Temp & Far-right Fuel vertical LED segment strips (exact Photo 3!)
  for (let s = 0; s < 8; s++) {
    const sy = 104 + s * 22;
    ctx.fillStyle = s === 0 ? 'rgba(235, 34, 56, 0.75)' : s >= 4 ? 'rgba(220, 235, 255, 0.65)' : 'rgba(140, 165, 200, 0.16)';
    ctx.fillRect(26, sy, 8, 14);
    ctx.fillStyle = s >= 2 ? 'rgba(220, 235, 255, 0.68)' : 'rgba(140, 165, 200, 0.16)';
    ctx.fillRect(w - 34, sy, 8, 14);
  }

  // Bottom bar strip (Temp / Odometer / Fuel)
  ctx.strokeStyle = 'rgba(205, 220, 240, 0.14)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(42, h - 38);
  ctx.lineTo(w - 42, h - 38);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(185, 202, 228, 0.75)';
  ctx.font = '600 14px "Segoe UI", Arial, sans-serif';
  ctx.fillText('OIL 96°C', 56, h - 16);
  ctx.textAlign = 'right';
  ctx.fillText('22.5°C', w - 56, h - 16);

  return c;
}

// Build an arch-topped curved screen geometry that follows the Audi R8 monoposto hood contour cleanly!
function buildArchedCockpitPanelGeometry(xLeft, xRight, yBottom, yTopFn, segsX, zCurveFn, topTiltDz = -0.010) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  const dx = xRight - xLeft;

  for (let iy = 0; iy <= 1; iy++) {
    const v = iy;
    const zTilt = (v - 0.5) * topTiltDz;
    for (let ix = 0; ix <= segsX; ix++) {
      const u = ix / segsX;
      const x = xLeft + u * dx;
      const yTop = yTopFn(u);
      const y = yBottom + v * (yTop - yBottom);
      const z = zCurveFn(u) + zTilt;
      positions.push(x, y, z);
      uvs.push(u, v);

      const eps = 0.01;
      const zPrev = zCurveFn(Math.max(0, u - eps));
      const zNext = zCurveFn(Math.min(1, u + eps));
      const tx = dx * (Math.min(1, u + eps) - Math.max(0, u - eps));
      const tz = zNext - zPrev;
      const nx = -tz;
      const ny = -(topTiltDz / Math.max(0.05, yTop - yBottom)) * tx;
      const nz = tx;
      const nl = Math.hypot(nx, ny, nz) || 1;
      normals.push(nx / nl, ny / nl, nz / nl);
    }
  }

  const row = segsX + 1;
  for (let ix = 0; ix < segsX; ix++) {
    const a = ix;
    const b = ix + 1;
    const c = row + ix;
    const d = row + ix + 1;
    indices.push(a, b, c, b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

export function attachR8VirtualCockpit(bodyGroup) {
  if (!bodyGroup) return null;

  const W = 1024;
  const H = 360;
  const staticBackdrop = buildR8VirtualCockpitBackdrop(W, H);
  const liveCanvas = createCanvas2D(W, H);
  const ctx = liveCanvas.getContext('2d');
  if (ctx) ctx.drawImage(staticBackdrop, 0, 0);

  const screenTex = new THREE.CanvasTexture(liveCanvas);
  screenTex.colorSpace = THREE.SRGBColorSpace;
  screenTex.anisotropy = Math.min(8, PERF.maxAnisotropy || 4);
  screenTex.minFilter = THREE.LinearFilter;
  screenTex.magFilter = THREE.LinearFilter;

  // Measured exact monoposto arch contour in 2019_audi_r8_v10_performance_quattro.glb:
  // Arch slopes cleanly from y = 0.872 at center down to y = 0.826 at outer edges (100% tucked inside hood!)
  const xLeft = -0.494;
  const xRight = -0.222;
  const yBottom = 0.764;
  const yTopArch = (u) => {
    const d = (u - 0.5) * 2;
    return 0.870 - 0.046 * d * d;
  };
  const zCurve = (u) => -0.584 + 0.012 * (u - 0.5) * (u - 0.5);

  const group = new THREE.Group();
  group.name = 'r8_virtual_cockpit';

  // Slim dark recessed bezel tucked cleanly behind active OLED surface following exact hood arch
  const bezelGeo = buildArchedCockpitPanelGeometry(
    xLeft - 0.006,
    xRight + 0.006,
    yBottom - 0.005,
    (u) => yTopArch(u) + 0.005,
    16,
    (u) => zCurve(u) - 0.003,
    -0.010
  );
  const bezelMat = new THREE.MeshStandardMaterial({
    name: 'r8_virtual_cockpit_bezel',
    color: 0x0b0e14,
    roughness: 0.22,
    metalness: 0.52,
    envMapIntensity: 1.35,
  });
  group.add(new THREE.Mesh(bezelGeo, bezelMat));

  // Active self-lit 12.3" OLED Audi Virtual Cockpit screen surface
  const screenGeo = buildArchedCockpitPanelGeometry(xLeft, xRight, yBottom, yTopArch, 16, zCurve, -0.010);
  const screenMat = new THREE.MeshBasicMaterial({
    name: 'r8_virtual_cockpit_oled',
    map: screenTex,
    color: 0xf6f9ff,
    toneMapped: false,
  });
  group.add(new THREE.Mesh(screenGeo, screenMat));

  // ---- PHOTOREALISTIC COCKPIT HARDWARE (Teardrop Jet-Turbine Climate Dials, Flush Carbon Vents, Stalks & Monoposto Trim!) ----
  const hwGroup = new THREE.Group();
  hwGroup.name = 'r8_highpoly_cockpit_hardware';

  const satinAluMat = new THREE.MeshStandardMaterial({
    name: 'r8_hp_dash_alu',
    color: 0xaeb7c4,
    map: getBrushedAluTexture(),
    roughness: 0.28,
    metalness: 0.86,
    envMapIntensity: 1.05,
  });
  const darkChromeMat = new THREE.MeshStandardMaterial({
    name: 'r8_hp_dash_chrome',
    color: 0xc0cad6,
    roughness: 0.16,
    metalness: 0.92,
    envMapIntensity: 1.18,
  });
  const darkHousingMat = new THREE.MeshStandardMaterial({
    name: 'r8_hp_dash_housing',
    color: 0x10131a,
    roughness: 0.48,
    metalness: 0.18,
    envMapIntensity: 0.45,
  });
  const carbonTex = getCarbonFiberTextures();
  const dashCarbonMat = new THREE.MeshStandardMaterial({
    name: 'r8_hp_dash_carbon',
    color: 0xffffff,
    map: carbonTex.map,
    roughnessMap: carbonTex.roughnessMap,
    normalMap: getCarbonNormalMap(),
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.24,
    metalness: 0.22,
    envMapIntensity: 1.08,
  });

  // 1. Sleek Dark-Chrome Inner Arch Trim Rib framing the Virtual Cockpit monoposto (matches Photos 1 & 3!)
  const archPts = [];
  for (let i = 0; i <= 28; i++) {
    const u = i / 28;
    const ax = xLeft - 0.004 + u * (xRight - xLeft + 0.008);
    const ay = yTopArch(u) + 0.003;
    const az = zCurve(u) - 0.002;
    archPts.push(new THREE.Vector3(ax, ay, az));
  }
  const archRibGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(archPts), 30, 0.0028, 8, false);
  hwGroup.add(new THREE.Mesh(archRibGeo, darkChromeMat));

  // Steering Column Turn-Signal & Wiper Stalks peeking realistically behind 9 & 3 spokes (matches Audi_R8_4S_Cockpit.JPG!)
  const stalkGeo = new THREE.CapsuleGeometry(0.0072, 0.088, 6, 12);
  stalkGeo.rotateZ(Math.PI / 2);
  const stalkL = new THREE.Mesh(stalkGeo, darkHousingMat);
  stalkL.position.set(-0.462, 0.770, -0.455);
  stalkL.rotation.set(0, 0.16, -0.08);
  hwGroup.add(stalkL);
  const stalkR = new THREE.Mesh(stalkGeo, darkHousingMat);
  stalkR.position.set(-0.254, 0.770, -0.455);
  stalkR.rotation.set(0, -0.16, 0.08);
  hwGroup.add(stalkR);

  // 2. Three Authentic Sculpted Audi R8 Teardrop Jet-Turbine Climate Nacelles (NO bulky rectangular box!)
  //    Uses REAL photographed OLED dial faces (climate_left.png, climate_center.png 22.5 AUTO, climate_right.png)!
  // Subtle recessed dark cove seamlessly sealing the culled hex area flush with the dashboard
  const recessPatch = new THREE.Mesh(new THREE.PlaneGeometry(0.236, 0.092), darkHousingMat);
  recessPatch.position.set(0.018, 0.650, -0.514);
  recessPatch.rotation.y = -0.108;
  hwGroup.add(recessPatch);

  // Sculpted teardrop chin shape matching Photo 3 & Audi_R8_4S_Cockpit.JPG right edge
  const chinShape = new THREE.Shape();
  chinShape.moveTo(-0.017, 0.0);
  chinShape.lineTo(-0.011, -0.032);
  chinShape.quadraticCurveTo(0.0, -0.039, 0.011, -0.032);
  chinShape.lineTo(0.017, 0.0);
  chinShape.closePath();
  const chinBezelGeo = new THREE.ExtrudeGeometry(chinShape, {
    depth: 0.022,
    bevelEnabled: true,
    bevelThickness: 0.0018,
    bevelSize: 0.0016,
    bevelSegments: 3,
  });
  const chinBodyGeo = new THREE.ExtrudeGeometry(chinShape, {
    depth: 0.024,
    bevelEnabled: true,
    bevelThickness: 0.0014,
    bevelSize: 0.0002,
    bevelSegments: 2,
  });

  const dialConfigs = [
    { x: -0.056, y: 0.658, z: -0.494, texFile: 'climate_left.png' },
    { x: 0.018, y: 0.658, z: -0.486, texFile: 'climate_center.png' },
    { x: 0.092, y: 0.658, z: -0.478, texFile: 'climate_right.png' },
  ];
  for (let i = 0; i < dialConfigs.length; i++) {
    const dc = dialConfigs[i];
    const dial = new THREE.Group();
    dial.position.set(dc.x, dc.y, dc.z);
    dial.rotation.set(0.08, -0.108, 0);

    // Sculpted chrome-rimmed teardrop lower chin housing the recessed climate toggle (exact Photo 3!)
    const chinTrim = new THREE.Mesh(chinBezelGeo, darkChromeMat);
    chinTrim.position.set(0, -0.002, -0.016);
    dial.add(chinTrim);
    const chinInner = new THREE.Mesh(chinBodyGeo, darkHousingMat);
    chinInner.position.set(0, -0.002, -0.015);
    dial.add(chinInner);

    // Smooth 36-segment cylindrical jet-turbine housing barrel
    const barrelGeo = new THREE.CylinderGeometry(0.0222, 0.0245, 0.034, 36);
    barrelGeo.rotateX(Math.PI / 2);
    dial.add(new THREE.Mesh(barrelGeo, darkHousingMat));

    // Machined brushed-titanium outer knurled bezel ring (realistic metallic sheen!)
    const outerRing = new THREE.Mesh(new THREE.TorusGeometry(0.0218, 0.0024, 12, 36), satinAluMat);
    outerRing.position.z = 0.0162;
    dial.add(outerRing);

    // Real photographed Audi OLED climate display center face!
    const dTex = loadR8PhotoTex(dc.texFile);
    const dMat = new THREE.MeshBasicMaterial({
      name: `r8_hp_${dc.texFile.replace('.png', '')}`,
      map: dTex,
      color: 0xeaf2ff,
      transparent: true,
      alphaTest: 0.2,
      toneMapped: false,
    });
    const dFace = new THREE.Mesh(new THREE.CircleGeometry(0.0192, 36), dMat);
    dFace.position.z = 0.0178;
    dial.add(dFace);

    hwGroup.add(dial);
  }

  // 3. Flush-Inset Recessed Slanted Carbon Fiber Center Air Vent (matches Photo 3 — ZERO floating box!)
  const ventGroup = new THREE.Group();
  ventGroup.position.set(0.022, 0.752, -0.506);
  ventGroup.rotation.set(-0.32, -0.108, 0);

  const vW = 0.214;
  const vH = 0.056;
  const vT = 0.007;
  const topBar = new THREE.Mesh(new THREE.BoxGeometry(vW, vT, 0.008), dashCarbonMat);
  topBar.position.set(0, vH * 0.5, 0);
  const botBar = new THREE.Mesh(new THREE.BoxGeometry(vW, vT, 0.008), dashCarbonMat);
  botBar.position.set(0, -vH * 0.5, 0);
  const leftBar = new THREE.Mesh(new THREE.BoxGeometry(vT, vH, 0.008), dashCarbonMat);
  leftBar.position.set(-vW * 0.5, 0, 0);
  const rightBar = new THREE.Mesh(new THREE.BoxGeometry(vT, vH, 0.008), dashCarbonMat);
  rightBar.position.set(vW * 0.5, 0, 0);
  const midDivider = new THREE.Mesh(new THREE.BoxGeometry(0.016, vH - 0.006, 0.009), darkHousingMat);
  const ventBack = new THREE.Mesh(new THREE.PlaneGeometry(vW - 0.008, vH - 0.008), darkHousingMat);
  ventBack.position.z = -0.004;
  ventGroup.add(topBar, botBar, leftBar, rightBar, midDivider, ventBack);

  // Ultra-thin recessed matte-black vertical louver slats + subtle dark-chrome mini slider accents
  const finGeo = new THREE.BoxGeometry(0.0018, vH - 0.012, 0.009);
  for (const fx of [-0.088, -0.068, -0.048, -0.028, 0.028, 0.048, 0.068, 0.088]) {
    const fin = new THREE.Mesh(finGeo, darkHousingMat);
    fin.position.set(fx, 0, 0.001);
    ventGroup.add(fin);
  }
  const sliderGeo = new THREE.BoxGeometry(0.003, 0.010, 0.004);
  const slL = new THREE.Mesh(sliderGeo, satinAluMat);
  slL.position.set(-0.048, 0, 0.005);
  const slR = new THREE.Mesh(sliderGeo, satinAluMat);
  slR.position.set(0.048, 0, 0.005);
  ventGroup.add(slL, slR);
  hwGroup.add(ventGroup);

  // 4. Crisp Dark-Chrome "quattro" Passenger Dash Plaque (flush on passenger dash)
  const qTex = createR8QuattroPlaqueTexture();
  const qMat = new THREE.MeshStandardMaterial({
    name: 'r8_hp_quattro_badge',
    color: 0xffffff,
    map: qTex,
    roughness: 0.30,
    metalness: 0.45,
  });
  const qPlaque = new THREE.Mesh(new THREE.BoxGeometry(0.094, 0.019, 0.005), darkHousingMat);
  qPlaque.position.set(0.266, 0.720, -0.491);
  qPlaque.rotation.y = -0.14;
  hwGroup.add(qPlaque);
  const qFace = new THREE.Mesh(new THREE.PlaneGeometry(0.082, 0.014), qMat);
  qFace.position.set(0.266, 0.720, -0.4882);
  qFace.rotation.y = -0.14;
  hwGroup.add(qFace);

  bakeMeshesByMaterial(hwGroup);
  group.add(hwGroup);

  bodyGroup.add(group);

  let lastDrawMs = -1;
  let lastKey = '';

  function renderTelemetry(state) {
    if (!ctx) return;

    const speedKmh = Math.max(0, Math.round(state ? state.speedKmh || 0 : 0));
    const rpm = Math.max(0, Math.min(1, state ? state.rpm || 0 : 0.12));
    const throttle = Math.max(0, Math.min(1, state ? state.throttle || 0 : 0));
    const brake = Math.max(0, Math.min(1, state ? state.brake || 0 : 0));
    const steer = Math.max(-1, Math.min(1, state ? state.steerAngle || 0 : 0));
    const gearText =
      state && state.inReverse
        ? 'R'
        : speedKmh < 1 && throttle < 0.05
          ? 'P'
          : String(state ? state.gear || 1 : 1);
    const tcsOn = state ? state.tcsEnabled !== false : true;

    ctx.drawImage(staticBackdrop, 0, 0);

    const cx = W * 0.5;
    const cy = H * 0.56;
    const radOuter = 136;
    const startA = Math.PI * 0.76;
    const sweepA = Math.PI * 1.48;
    // Scale normalized RPM [0..1] to V10 8,700 RPM on the 0..10 scale (0.87 * sweepA)
    const rpmFrac = Math.min(0.95, 0.08 + rpm * 0.81);
    const curA = startA + rpmFrac * sweepA;

    // 1. Dynamic Illuminated Sweeping RPM Arc + Glowing Crimson Needle
    ctx.strokeStyle = rpm > 0.88 ? '#ff1f38' : '#e62438';
    ctx.lineWidth = 10;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.arc(cx, cy, radOuter - 10, startA, curA);
    ctx.stroke();

    // Crisp bright glowing needle tip
    ctx.strokeStyle = '#ff3248';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(curA) * (radOuter - 46), cy + Math.sin(curA) * (radOuter - 46));
    ctx.lineTo(cx + Math.cos(curA) * (radOuter - 2), cy + Math.sin(curA) * (radOuter - 2));
    ctx.stroke();

    // 2. Audi Sport Top Shift-Light Bar inside upper tach crown (green -> amber -> flashing crimson!)
    const ledCount = 10;
    const litLeds = Math.round(Math.max(0, (rpm - 0.52) / 0.48) * ledCount);
    const flash = rpm > 0.93 && ((Date.now() >> 6) & 1) === 0;
    for (let i = 0; i < ledCount; i++) {
      const lx = cx - 74 + i * 15;
      const ly = 54;
      let col = 'rgba(130, 150, 185, 0.18)';
      if (i < litLeds) {
        if (i < 5) col = '#2ae67c';
        else if (i < 8) col = '#ffbe26';
        else col = flash ? '#ffffff' : '#ff1e36';
      }
      ctx.fillStyle = col;
      drawRoundedRect(ctx, lx, ly, 11, 7, 2);
      ctx.fill();
    }

    // 3. Center Bold Audi Sport Gear Box + Crisp Digital Speed Readout (matching Photo 1!)
    ctx.strokeStyle = rpm > 0.89 ? '#ff243a' : 'rgba(235, 34, 56, 0.85)';
    ctx.lineWidth = 2.4;
    ctx.fillStyle = 'rgba(18, 22, 32, 0.92)';
    drawRoundedRect(ctx, cx - 32, cy - 42, 64, 52, 9);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = rpm > 0.90 ? '#ff344a' : '#ffffff';
    ctx.font = '800 42px "Segoe UI", Arial, sans-serif';
    ctx.fillText(gearText, cx, cy - 2);

    ctx.fillStyle = '#f2f7ff';
    ctx.font = '700 40px "Segoe UI", Arial, sans-serif';
    ctx.fillText(String(speedKmh), cx, cy + 52);

    ctx.fillStyle = 'rgba(175, 196, 226, 0.80)';
    ctx.font = '600 13px "Segoe UI", Arial, sans-serif';
    ctx.fillText('km/h', cx, cy + 72);

    // 4. Live Left G-Meter Dot & ESC/TCS Status
    const gx = 196;
    const gy = H * 0.56;
    const gLat = Math.max(-1, Math.min(1, steer * Math.min(1, speedKmh / 140)));
    const gLong = Math.max(-1, Math.min(1, brake * 0.95 - throttle * 0.65));
    const dotX = gx + gLat * 54;
    const dotY = gy + gLong * 54;

    ctx.fillStyle = 'rgba(235, 34, 56, 0.35)';
    ctx.beginPath();
    ctx.arc(dotX, dotY, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ff2a40';
    ctx.beginPath();
    ctx.arc(dotX, dotY, 6, 0, Math.PI * 2);
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.font = '700 13px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = tcsOn ? '#38d896' : '#ff4658';
    ctx.fillText(tcsOn ? 'ESC SPORT' : 'ESC OFF', gx, gy + 100);

    // 5. Live Right Circular Audi Sport Power & Torque Mini-Dials (exact Photo 1!)
    const pCx = W - 252;
    const tCx = W - 132;
    const mCy = H * 0.56;
    const mRad = 48;
    const mStartA = Math.PI * 0.78;
    const mSweep = Math.PI * 1.44;
    const powerFill = Math.max(0.05, Math.min(1, rpm * (0.35 + throttle * 0.65)));
    const torqueFill = Math.max(0.06, Math.min(1, (0.25 + throttle * 0.75) * (0.45 + Math.sin(rpm * Math.PI * 0.85) * 0.55)));

    ctx.lineCap = 'butt';
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#ef2238';
    ctx.beginPath();
    ctx.arc(pCx, mCy, mRad, mStartA, mStartA + powerFill * mSweep);
    ctx.stroke();

    ctx.strokeStyle = '#dce8ff';
    ctx.beginPath();
    ctx.arc(tCx, mCy, mRad, mStartA, mStartA + torqueFill * mSweep);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 22px "Segoe UI", Arial, sans-serif';
    ctx.fillText(String(Math.round(powerFill * 620)), pCx, mCy + 4);
    ctx.fillText(String(Math.round(torqueFill * 580)), tCx, mCy + 4);

    // Live numeric RPM bottom-center
    const rpmVal = Math.round(1100 + rpm * 7600);
    ctx.textAlign = 'center';
    ctx.fillStyle = rpm > 0.88 ? '#ff384e' : 'rgba(206, 222, 248, 0.85)';
    ctx.font = '700 14px "Segoe UI", Arial, sans-serif';
    ctx.fillText(`${rpmVal} RPM`, cx, H - 16);

    screenTex.needsUpdate = true;
  }

  renderTelemetry({ speedKmh: 0, rpm: 0.12, gear: 1, throttle: 0, brake: 0, steerAngle: 0, tcsEnabled: true });

  return {
    group,
    update(physicsState, nowMs = performance.now()) {
      if (!physicsState) return;
      if (lastDrawMs >= 0 && nowMs - lastDrawMs < 48) return;
      const sp = Math.round(physicsState.speedKmh || 0);
      const rpmBucket = Math.round(Math.max(0, Math.min(1, physicsState.rpm || 0)) * 40);
      const stBucket = Math.round((physicsState.steerAngle || 0) * 10);
      const thrBucket = Math.round((physicsState.throttle || 0) * 10);
      const brkBucket = Math.round((physicsState.brake || 0) * 10);
      const gearKey = physicsState.inReverse ? 'R' : sp < 1 && physicsState.throttle < 0.05 ? 'P' : physicsState.gear || 1;
      const tcsKey = physicsState.tcsEnabled !== false ? 1 : 0;
      const key = `${sp}|${rpmBucket}|${stBucket}|${thrBucket}|${brkBucket}|${gearKey}|${tcsKey}`;
      if (key === lastKey && rpmBucket < 38) return;
      lastDrawMs = nowMs;
      lastKey = key;
      renderTelemetry(physicsState);
    },
  };
}

// ============================================================================
// 4. Sculpted 3D Driver Hands, Wristwatch & Two-Point IK Forearms
//    - Grips the steering wheel cleanly at 9-o'clock & 3-o'clock.
//    - Hands turn 1:1 as children of steeringWheelSpin; forearms track seamlessly
//      from seated driver elbow anchors into moving wrist sockets every frame!
//    - Rendered ONLY in Driver POV (zero overhead in Chase/Hood/Bumper!).
// ============================================================================

// Lightweight indexed mesh merger for static hand sub-parts (collapses ~22 skin capsules -> 1 draw call!)
function bakeMeshesByMaterial(rootGroup) {
  rootGroup.updateMatrixWorld(true);
  const invRoot = rootGroup.matrixWorld.clone().invert();
  const buckets = new Map();
  const toRemove = [];

  rootGroup.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry || !obj.geometry.attributes?.position) return;
    const mat = obj.material;
    let list = buckets.get(mat);
    if (!list) {
      list = [];
      buckets.set(mat, list);
    }
    list.push(obj);
    toRemove.push(obj);
  });

  if (toRemove.length <= buckets.size) return;

  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const normMat = new THREE.Matrix3();
  const bakedMeshes = [];

  for (const [mat, meshes] of buckets.entries()) {
    let totalVerts = 0;
    let totalIdx = 0;
    for (let i = 0; i < meshes.length; i++) {
      const g = meshes[i].geometry;
      totalVerts += g.attributes.position.count;
      totalIdx += g.index ? g.index.count : g.attributes.position.count;
    }

    const pos = new Float32Array(totalVerts * 3);
    const norm = new Float32Array(totalVerts * 3);
    const uv = new Float32Array(totalVerts * 2);
    const anyColor = meshes.some((m) => Boolean(m.geometry.attributes.color));
    const col = anyColor ? new Float32Array(totalVerts * 3) : null;
    const idx = totalVerts <= 65535 ? new Uint16Array(totalIdx) : new Uint32Array(totalIdx);

    let vWrite = 0;
    let iWrite = 0;
    for (let i = 0; i < meshes.length; i++) {
      const mesh = meshes[i];
      const g = mesh.geometry;
      const pAttr = g.attributes.position;
      if (!g.attributes.normal) g.computeVertexNormals();
      const nAttr = g.attributes.normal;
      const uAttr = g.attributes.uv;
      const cAttr = g.attributes.color;
      const toRoot = new THREE.Matrix4().multiplyMatrices(invRoot, mesh.matrixWorld);
      normMat.getNormalMatrix(toRoot);
      const flip = toRoot.determinant() < 0;
      const baseV = vWrite;

      for (let vi = 0; vi < pAttr.count; vi++) {
        v.fromBufferAttribute(pAttr, vi).applyMatrix4(toRoot);
        n.fromBufferAttribute(nAttr, vi).applyMatrix3(normMat).normalize();
        const o3 = vWrite * 3;
        pos[o3] = v.x;
        pos[o3 + 1] = v.y;
        pos[o3 + 2] = v.z;
        norm[o3] = n.x;
        norm[o3 + 1] = n.y;
        norm[o3 + 2] = n.z;
        if (uAttr) {
          const o2 = vWrite * 2;
          uv[o2] = uAttr.getX(vi);
          uv[o2 + 1] = uAttr.getY(vi);
        }
        if (col) {
          if (cAttr) {
            col[o3] = cAttr.getX(vi);
            col[o3 + 1] = cAttr.getY(vi);
            col[o3 + 2] = cAttr.getZ(vi);
          } else {
            col[o3] = 0.88;
            col[o3 + 1] = 0.85;
            col[o3 + 2] = 0.83;
          }
        }
        vWrite++;
      }

      if (g.index) {
        const gIdx = g.index;
        for (let t = 0; t < gIdx.count; t += 3) {
          idx[iWrite++] = baseV + gIdx.getX(t);
          idx[iWrite++] = baseV + gIdx.getX(t + (flip ? 2 : 1));
          idx[iWrite++] = baseV + gIdx.getX(t + (flip ? 1 : 2));
        }
      } else {
        for (let t = 0; t < pAttr.count; t += 3) {
          idx[iWrite++] = baseV + t;
          idx[iWrite++] = baseV + t + (flip ? 2 : 1);
          idx[iWrite++] = baseV + t + (flip ? 1 : 2);
        }
      }
    }

    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
    merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (col) merged.setAttribute('color', new THREE.BufferAttribute(col, 3));
    merged.setIndex(new THREE.BufferAttribute(idx, 1));
    merged.computeBoundingSphere();
    bakedMeshes.push(new THREE.Mesh(merged, mat));
  }

  for (let i = 0; i < toRemove.length; i++) {
    const m = toRemove[i];
    if (m.parent) m.parent.remove(m);
  }
  for (let i = 0; i < bakedMeshes.length; i++) {
    rootGroup.add(bakedMeshes[i]);
  }
}

// Build a smooth, unbroken lofted organic hand shell (wrist -> palm/metacarpals -> rounded knuckle arch)
// Zero segmented ball/cylinder seams!
function buildOrganicPalmAndWristGeometry(side, tubeR) {
  // Cross-section rings along hand axis from wrist end (s=0) forward to knuckle crest (s=1)
  const rings = [
    // [xCenter, yCenter, zCenter, rx, ry, rzTilt, shade]
    { cx: side * (tubeR + 0.005), cy: -0.056, cz: 0.072, rx: 0.022, ry: 0.024, tiltY: -side * 0.12, shade: 0.78 },
    { cx: side * (tubeR + 0.007), cy: -0.044, cz: 0.054, rx: 0.020, ry: 0.025, tiltY: -side * 0.16, shade: 0.86 },
    { cx: side * (tubeR + 0.011), cy: -0.028, cz: 0.036, rx: 0.018, ry: 0.031, tiltY: -side * 0.22, shade: 0.94 },
    { cx: side * (tubeR + 0.013), cy: -0.008, cz: 0.020, rx: 0.016, ry: 0.037, tiltY: -side * 0.24, shade: 1.00 },
    { cx: side * (tubeR + 0.013), cy: 0.006, cz: 0.007, rx: 0.014, ry: 0.038, tiltY: -side * 0.18, shade: 0.98 },
    { cx: side * (tubeR + 0.009), cy: 0.005, cz: -0.004, rx: 0.009, ry: 0.033, tiltY: -side * 0.08, shade: 0.86 },
  ];

  const radialSegs = 16;
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  for (let r = 0; r < rings.length; r++) {
    const rg = rings[r];
    const cosT = Math.cos(rg.tiltY);
    const sinT = Math.sin(rg.tiltY);
    const vCoord = r / (rings.length - 1);

    for (let i = 0; i <= radialSegs; i++) {
      const uCoord = i / radialSegs;
      const a = uCoord * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);

      // Subtle anatomical palm concavity on the rim-facing inner side + gentle knuckle undulation at r >= 3
      const facingInner = (side > 0 ? ca < 0 : ca > 0);
      let lx = ca * rg.rx * (facingInner && r >= 2 ? 0.72 : 1.0);
      let ly = sa * rg.ry;
      if (r >= 3 && !facingInner) {
        // Gentle anatomical 4-knuckle dorsal contour
        lx += side * Math.max(0, Math.sin((sa + 1) * Math.PI * 2)) * 0.0016;
      }

      const px = rg.cx + lx * cosT;
      const py = rg.cy + ly;
      const pz = rg.cz - lx * sinT;
      positions.push(px, py, pz);
      uvs.push(uCoord, vCoord);

      // Subtle anatomical shading: smooth transition across palm & dorsal knuckles (matches thumb blend!)
      const dorsalBoost = facingInner ? 0.92 : 1.01;
      const c = Math.min(1.04, rg.shade * dorsalBoost);
      colors.push(c, c * 0.97, c * 0.95);
    }
  }

  const stride = radialSegs + 1;
  for (let r = 0; r < rings.length - 1; r++) {
    for (let i = 0; i < radialSegs; i++) {
      const a = r * stride + i;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  // Smoothly cap the knuckle end and wrist end
  const capFrontCenter = positions.length / 3;
  const lastR = rings[rings.length - 1];
  positions.push(lastR.cx, lastR.cy, lastR.cz - 0.005);
  uvs.push(0.5, 1);
  colors.push(0.84, 0.80, 0.78);
  const frontRingStart = (rings.length - 1) * stride;
  for (let i = 0; i < radialSegs; i++) {
    indices.push(frontRingStart + i, capFrontCenter, frontRingStart + i + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

// Build a single continuous smoothly-tapered curved anatomical tube (used for unbroken fingers & thumb!)
function buildTaperedCurvedFingerGeometry(points, rBase, rTip, tubularSegs = 14, radialSegs = 10) {
  const curve = new THREE.CatmullRomCurve3(points);
  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];
  const pt = new THREE.Vector3();

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    curve.getPointAt(t, pt);
    // Smooth organic finger taper + closed hemispherical fingertip dome at t -> 1
    let rad = rBase + (rTip - rBase) * t;
    if (t > 0.86) {
      const capT = (t - 0.86) / 0.14;
      rad *= Math.sqrt(Math.max(0.08, 1 - capT * capT * 0.88));
    }
    const N = frames.normals[i];
    const B = frames.binormals[i];
    const shade = 0.96 - t * 0.06;

    for (let j = 0; j <= radialSegs; j++) {
      const a = (j / radialSegs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const px = pt.x + rad * (ca * N.x + sa * B.x);
      const py = pt.y + rad * (ca * N.y + sa * B.y);
      const pz = pt.z + rad * (ca * N.z + sa * B.z);
      positions.push(px, py, pz);
      uvs.push(j / radialSegs, t);
      colors.push(shade, shade * 0.96, shade * 0.94);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  // Close the fingertip cleanly with a rounded pole vertex (eliminates dark open tube holes at tips!)
  const tipPt = curve.getPointAt(1);
  const tipTan = frames.tangents[tubularSegs];
  const tipCenterIdx = positions.length / 3;
  positions.push(
    tipPt.x + tipTan.x * rTip * 0.55,
    tipPt.y + tipTan.y * rTip * 0.55,
    tipPt.z + tipTan.z * rTip * 0.55
  );
  uvs.push(0.5, 1.0);
  colors.push(0.90, 0.86, 0.84);
  const lastRingStart = tubularSegs * stride;
  for (let j = 0; j < radialSegs; j++) {
    indices.push(lastRingStart + j, lastRingStart + j + 1, tipCenterIdx);
  }

  // Close the base end cleanly inside the palm so no back-face ever shows
  const basePt = curve.getPointAt(0);
  const baseCenterIdx = positions.length / 3;
  positions.push(basePt.x, basePt.y, basePt.z);
  uvs.push(0.5, 0.0);
  colors.push(0.94, 0.90, 0.88);
  for (let j = 0; j < radialSegs; j++) {
    indices.push(j + 1, j, baseCenterIdx);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function buildSculptedHand(side, rimR, tubeR, skinMat, gloveMat, isGloved, watchMats) {
  // side = -1 (Left hand at 9-o'clock), +1 (Right hand at 3-o'clock)
  const handMat = isGloved ? gloveMat : skinMat;
  const handRoot = new THREE.Group();
  handRoot.name = side < 0 ? 'driver_hand_left' : 'driver_hand_right';

  // Position anchored cleanly on the 9-o'clock / 3-o'clock steering wheel rim
  handRoot.position.set(side * rimR, 0.002, 0.0);

  // 1. Continuous lofted wrist + palm + dorsal metacarpals (single smooth sculpted mesh, zero seams!)
  const palmMesh = new THREE.Mesh(buildOrganicPalmAndWristGeometry(side, tubeR), handMat);
  handRoot.add(palmMesh);

  // Subtle sculpted thumb curving seamlessly out of the palm onto the steering wheel thumb-rest
  const thenarGeo = buildTaperedCurvedFingerGeometry(
    [
      new THREE.Vector3(side * (tubeR + 0.006), -0.018, 0.032),
      new THREE.Vector3(side * (tubeR - 0.001), -0.003, 0.026),
      new THREE.Vector3(side * (tubeR - 0.010), 0.011, 0.022),
      new THREE.Vector3(side * (tubeR - 0.021), 0.022, 0.018),
      new THREE.Vector3(side * (tubeR - 0.034), 0.029, 0.013),
    ],
    0.0118,
    0.0074,
    14,
    10
  );
  handRoot.add(new THREE.Mesh(thenarGeo, handMat));

  // Carbon/red knuckle armor strip for GT3 racing gloves
  if (isGloved && watchMats?.redAccentMat) {
    const knuckleGuard = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.0065, 0.044, 4, 8),
      watchMats.redAccentMat
    );
    knuckleGuard.position.set(side * (tubeR + 0.020), 0.002, 0.001);
    knuckleGuard.rotation.set(0.08, -side * 0.16, side * 0.06);
    handRoot.add(knuckleGuard);
  }

  // 2. 4 Continuous Unbroken Curved Fingers hugging tightly around the FRONT (-Z) of the rim!
  const fingerSpecs = [
    { y: 0.029, rBase: 0.0080, rTip: 0.0062, reach: 1.00 }, // Index
    { y: 0.010, rBase: 0.0084, rTip: 0.0064, reach: 1.05 }, // Middle
    { y: -0.009, rBase: 0.0078, rTip: 0.0060, reach: 0.98 }, // Ring
    { y: -0.026, rBase: 0.0068, rTip: 0.0052, reach: 0.86 }, // Pinky
  ];

  for (let i = 0; i < fingerSpecs.length; i++) {
    const f = fingerSpecs[i];
    const outerX = side * (tubeR + 0.012);
    const frontZ = -(tubeR + 0.0085);
    const innerX = side * (-tubeR * 0.95 - 0.004 * f.reach);
    const fGeo = buildTaperedCurvedFingerGeometry(
      [
        new THREE.Vector3(outerX, f.y, 0.011),
        new THREE.Vector3(outerX - side * 0.003, f.y + 0.001, -0.006),
        new THREE.Vector3(side * (tubeR * 0.35), f.y, frontZ),
        new THREE.Vector3(innerX + side * 0.006, f.y - 0.001, frontZ * 0.72),
        new THREE.Vector3(innerX, f.y - 0.002, -0.004),
      ],
      f.rBase,
      f.rTip,
      14,
      10
    );
    handRoot.add(new THREE.Mesh(fGeo, handMat));
  }

  // Smooth rounded wrist transition sphere right at the sleeve cuff socket (eliminates wrist/cuff gaps on turns!)
  const wristBallPos = new THREE.Vector3(side * (tubeR + 0.005), -0.056, 0.072);
  const wristJointGeo = new THREE.SphereGeometry(0.0235, 12, 10);
  const wristJointMesh = new THREE.Mesh(wristJointGeo, handMat);
  wristJointMesh.position.copy(wristBallPos);
  wristJointMesh.scale.set(0.92, 1.0, 1.06);
  handRoot.add(wristJointMesh);

  // Slim, flush brushed-titanium chronograph wristwatch on the Left wrist (road cars only!)
  if (side < 0 && !isGloved && watchMats) {
    const watchGroup = new THREE.Group();
    watchGroup.position.set(wristBallPos.x, wristBallPos.y + 0.005, wristBallPos.z - 0.012);
    watchGroup.rotation.set(0.46, 0.14, 0);

    // Snug matte dark rubber/leather strap flush around wrist
    const strap = new THREE.Mesh(
      new THREE.TorusGeometry(0.0235, 0.0032, 8, 20),
      watchMats.strapMat
    );
    strap.scale.set(0.94, 1.04, 1.35);
    watchGroup.add(strap);

    // Slim brushed dark-steel chronograph case sitting neatly atop outer-top wrist
    const caseMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0145, 0.0155, 0.0065, 18),
      watchMats.steelMat
    );
    caseMesh.position.set(-0.014, 0.015, 0);
    caseMesh.rotation.z = 0.74;
    watchGroup.add(caseMesh);

    // Crisp dark midnight dial (non-blooming!)
    const dialMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0122, 0.0122, 0.0070, 16),
      watchMats.dialMat
    );
    dialMesh.position.copy(caseMesh.position);
    dialMesh.rotation.copy(caseMesh.rotation);
    watchGroup.add(dialMesh);

    handRoot.add(watchGroup);
  }

  // Exact IK wrist attachment socket centered directly inside the rounded wrist joint ball!
  const wristSocket = new THREE.Object3D();
  wristSocket.name = side < 0 ? 'driver_wrist_socket_L' : 'driver_wrist_socket_R';
  wristSocket.position.copy(wristBallPos);
  handRoot.add(wristSocket);

  // Merge all static hand meshes by material (keeps draw calls ultra-lean on mobile!)
  bakeMeshesByMaterial(handRoot);

  return { handRoot, wristSocket };
}

// Build tailored tapered jacket forearm sleeve + smooth rounded cuff collar (aligned along +Z from 0 to 1m)
function buildForearmSleeveMesh(sleeveMat, cuffMat) {
  const armGroup = new THREE.Group();

  // Smoothly tapered forearm sleeve hugging closely down to the wrist (0.0265m at wrist -> 0.041m at elbow!)
  const forearmGeo = new THREE.CylinderGeometry(0.0265, 0.041, 1.0, 14, 1, false);
  forearmGeo.rotateX(Math.PI / 2);
  forearmGeo.translate(0, 0, 0.5);
  const forearmMesh = new THREE.Mesh(forearmGeo, sleeveMat);
  forearmMesh.scale.set(0.94, 1.02, 1.0);
  armGroup.add(forearmMesh);

  // Tailored slim cuff + rounded collar lip that wraps cleanly around the wrist joint with zero hard cylinder step!
  const cuffGroup = new THREE.Group();
  const cuffBodyGeo = new THREE.CylinderGeometry(0.0268, 0.0282, 0.052, 14);
  cuffBodyGeo.rotateX(Math.PI / 2);
  const cuffBody = new THREE.Mesh(cuffBodyGeo, cuffMat);
  cuffGroup.add(cuffBody);

  const cuffLipGeo = new THREE.TorusGeometry(0.0258, 0.0028, 8, 18);
  const cuffLip = new THREE.Mesh(cuffLipGeo, cuffMat);
  cuffLip.position.z = 0.025;
  cuffGroup.add(cuffLip);

  cuffGroup.scale.set(0.94, 1.02, 1.0);
  armGroup.add(cuffGroup);

  // Rounded elbow joint cap & subtle upper-arm continuation toward seat shoulder so sleeve never looks hollow
  const elbowCap = new THREE.Mesh(new THREE.SphereGeometry(0.041, 10, 8), sleeveMat);
  elbowCap.scale.set(0.94, 1.02, 1.08);
  armGroup.add(elbowCap);

  const upperGeo = new THREE.CylinderGeometry(0.041, 0.049, 0.24, 10);
  upperGeo.rotateX(Math.PI / 2);
  upperGeo.translate(0, 0, -0.11);
  const upperMesh = new THREE.Mesh(upperGeo, sleeveMat);
  upperMesh.rotation.x = -0.22;
  armGroup.add(upperMesh);

  return { armGroup, forearmMesh, cuffMesh: cuffGroup };
}

export function attachDriverHandsRig(bodyGroup, swPivot, swSpin, options = {}) {
  if (!bodyGroup || !swPivot || !swSpin) return null;

  const {
    carId = 'm4csl',
    rimRadius = 0.155,
    tubeRadius = 0.0185,
  } = options;

  const isGloved = carId === 'm4gt3';

  const skinMat = new THREE.MeshStandardMaterial({
    name: 'driver_hand_skin',
    color: 0xffffff,
    map: getSkinTexture(),
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.0,
    envMapIntensity: 0.22,
  });

  const gloveMat = new THREE.MeshStandardMaterial({
    name: 'driver_racing_glove',
    color: 0x1c1f26,
    map: getAlcantaraTexture(),
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.04,
    envMapIntensity: 0.35,
  });

  const sleeveMat = new THREE.MeshStandardMaterial({
    name: 'driver_jacket_sleeve',
    color: 0xd4d8e2,
    map: getSleeveFabricTexture(),
    roughness: 0.88,
    metalness: 0.03,
    envMapIntensity: 0.28,
  });

  const cuffMat = new THREE.MeshStandardMaterial({
    name: 'driver_jacket_cuff',
    color: 0x11141a,
    roughness: 0.90,
    metalness: 0.03,
    envMapIntensity: 0.24,
  });

  const watchMats = {
    strapMat: new THREE.MeshStandardMaterial({
      name: 'driver_watch_strap',
      color: 0x101217,
      roughness: 0.76,
      metalness: 0.08,
    }),
    steelMat: new THREE.MeshStandardMaterial({
      name: 'driver_watch_steel',
      color: 0x9ca6b4,
      roughness: 0.28,
      metalness: 0.86,
      envMapIntensity: 0.95,
    }),
    dialMat: new THREE.MeshStandardMaterial({
      name: 'driver_watch_dial',
      color: 0x0a1322,
      emissive: 0x10284a,
      emissiveIntensity: 0.22,
      roughness: 0.16,
      metalness: 0.25,
    }),
    redAccentMat: new THREE.MeshStandardMaterial({
      name: 'driver_glove_knuckle_red',
      color: 0xd81b2c,
      roughness: 0.42,
      metalness: 0.12,
    }),
  };

  // Mount Left & Right sculpted hands inside steeringWheelSpin so they grip and spin 1:1 with the wheel
  const handsSpinGroup = new THREE.Group();
  handsSpinGroup.name = 'driver_hands_on_wheel';
  const leftHand = buildSculptedHand(-1, rimRadius, tubeRadius, skinMat, gloveMat, isGloved, watchMats);
  const rightHand = buildSculptedHand(+1, rimRadius, tubeRadius, skinMat, gloveMat, isGloved, watchMats);
  handsSpinGroup.add(leftHand.handRoot, rightHand.handRoot);
  swSpin.add(handsSpinGroup);

  // Mount Left & Right two-point IK forearm sleeves in bodyGroup space
  const armsBodyGroup = new THREE.Group();
  armsBodyGroup.name = 'driver_arms_body';
  const leftArm = buildForearmSleeveMesh(sleeveMat, cuffMat);
  const rightArm = buildForearmSleeveMesh(sleeveMat, cuffMat);
  armsBodyGroup.add(leftArm.armGroup, rightArm.armGroup);
  bodyGroup.add(armsBodyGroup);

  // Seated anatomical elbow anchors positioned lower & back like a real driver in bucket seats!
  const pivot = swPivot.position;
  const baseElbowL = new THREE.Vector3(pivot.x - 0.255, pivot.y - 0.285, pivot.z + 0.365);
  const baseElbowR = new THREE.Vector3(pivot.x + 0.255, pivot.y - 0.285, pivot.z + 0.365);

  // Capture straight-ahead rest wrist positions in bodyGroup space for natural elbow drift calculation
  const baseWristL = new THREE.Vector3();
  const baseWristR = new THREE.Vector3();
  const _wristPos = new THREE.Vector3();
  const _elbowPos = new THREE.Vector3();
  const _dir = new THREE.Vector3();

  const computeSocketInBody = (socket, outVec) => {
    // Transform socket position from swSpin -> swPivot -> bodyGroup using local matrices (immune to car world pos!)
    outVec.copy(socket.position);
    outVec.applyMatrix4(socket.parent.matrix); // handRoot -> handsSpinGroup
    outVec.applyMatrix4(handsSpinGroup.matrix); // handsSpinGroup -> swSpin
    outVec.applyMatrix4(swSpin.matrix); // swSpin -> swPivot
    outVec.applyMatrix4(swPivot.matrix); // swPivot -> bodyGroup
    return outVec;
  };

  swPivot.updateMatrix();
  swSpin.updateMatrix();
  handsSpinGroup.updateMatrix();
  leftHand.handRoot.updateMatrix();
  rightHand.handRoot.updateMatrix();
  computeSocketInBody(leftHand.wristSocket, baseWristL);
  computeSocketInBody(rightHand.wristSocket, baseWristR);

  // Pre-allocated vectors for zero-GC per-frame IK solve
  const _up = new THREE.Vector3(0, 1, 0);
  const _lookMat = new THREE.Matrix4();

  function solveForearm(arm, socket, baseElbow, baseWrist) {
    computeSocketInBody(socket, _wristPos);

    // Subtle organic elbow tracking so arms move naturally across steering turns without swinging wide
    _elbowPos.set(
      baseElbow.x + (_wristPos.x - baseWrist.x) * 0.28,
      baseElbow.y + (_wristPos.y - baseWrist.y) * 0.30,
      baseElbow.z + (_wristPos.z - baseWrist.z) * 0.22
    );

    _dir.subVectors(_wristPos, _elbowPos);
    const len = Math.max(0.12, _dir.length());

    arm.armGroup.position.copy(_elbowPos);
    // Orient +Z of armGroup cleanly from _elbowPos straight into _wristPos!
    // Note: Matrix4.lookAt points -Z toward target, so pass (_wristPos, _elbowPos) to point +Z toward _wristPos!
    _lookMat.lookAt(_wristPos, _elbowPos, _up);
    arm.armGroup.quaternion.setFromRotationMatrix(_lookMat);

  // Scale only the main forearm shaft & seat cuff smoothly overlapping the wrist ball (zero seam!)
    arm.forearmMesh.scale.set(0.94, 1.02, len);
    arm.cuffMesh.position.set(0, 0, Math.max(0.04, len - 0.018));
  }

  let visibleState = false;
  handsSpinGroup.visible = false;
  armsBodyGroup.visible = false;

  // Initial pose at steering angle 0
  solveForearm(leftArm, leftHand.wristSocket, baseElbowL, baseWristL);
  solveForearm(rightArm, rightHand.wristSocket, baseElbowR, baseWristR);

  return {
    handsSpinGroup,
    armsBodyGroup,
    leftWristSocket: leftHand.wristSocket,
    rightWristSocket: rightHand.wristSocket,
    setVisible(isDriverPov) {
      const next = Boolean(isDriverPov);
      if (visibleState === next) return;
      visibleState = next;
      handsSpinGroup.visible = next;
      armsBodyGroup.visible = next;
    },
    update() {
      if (!visibleState) return;
      swSpin.updateMatrix();
      solveForearm(leftArm, leftHand.wristSocket, baseElbowL, baseWristL);
      solveForearm(rightArm, rightHand.wristSocket, baseElbowR, baseWristR);
    },
    // Helper for automated geometry tests
    getDiagnostics() {
      swPivot.updateMatrix();
      swSpin.updateMatrix();
      const lw = computeSocketInBody(leftHand.wristSocket, new THREE.Vector3());
      const rw = computeSocketInBody(rightHand.wristSocket, new THREE.Vector3());
      return {
        leftWrist: lw,
        rightWrist: rw,
        leftElbow: leftArm.armGroup.position.clone(),
        rightElbow: rightArm.armGroup.position.clone(),
        leftLen: leftArm.forearmMesh.scale.z,
        rightLen: rightArm.forearmMesh.scale.z,
      };
    },
  };
}
