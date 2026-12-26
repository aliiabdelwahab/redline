import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { attachCarLicensePlates } from './licensePlate.js';
import {
  upgradeM4CSLInteriorMaterials,
  upgradeR8InteriorMaterials,
  buildHighPolyR8SteeringWheel,
  attachSteeringWheelExtras,
  attachM4CSLCurvedDisplay,
  attachR8VirtualCockpit,
  attachDriverHandsRig,
} from './cockpitEnhancements.js';
import { PERF } from './perf.js';

// ============================================================================
// Redline 3D GLB Car Asset Loader, Auto-Normalizer, Wheel Rigger & PBR Enhancer
// Supports Meshopt & Draco compressed GLB models with graceful fallback.
// ============================================================================

let sharedLoader = null;
function getLoader() {
  if (sharedLoader) return sharedLoader;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  try {
    const draco = new DRACOLoader();
    draco.setDecoderPath('./vendor/three/addons/libs/draco/gltf/');
    loader.setDRACOLoader(draco);
  } catch {
    // Draco optional — Meshopt models load without it
  }
  sharedLoader = loader;
  return sharedLoader;
}

// Per-player-car model metadata & rigging configuration (all 4 feature full 3D interiors for Driver POV!)
export const PLAYER_MODEL_CONFIGS = Object.freeze({
  ateca: Object.freeze({
    url: './assets/models/ateca.glb',
    targetLength: 4.38,
    maxWidth: 1.94,
    skipAutoFlip: true,
    extraYaw: Math.PI,
    paintMatch: /^Chapa$/i,
    headlightMatch: /Cristales_Faros|LEDs/i,
    taillightMatch: /FarosTraserosRojos|Cromado_Rojo/i,
    brakeLightMatch: /FarosTraserosRojos|Cromado_Rojo/i,
    glassMatch: /^Cristales$|^Cristales_Tintados/i,
    carbonMatch: /carbon/i,
    tireMatch: /^Neumatico$/i,
    wheelNodeMatch: /Neumatico|LLANTA/i,
    steerWheelMatch: /INT_VOLANTE|VOLANTE/i,
    steerTilt: 0.36,
    driverEye: [-0.376, 1.22, -0.07],
    headlightPos: [0.66, 0.79, -1.90],
    taillightPos: [0.62, 0.95, 1.98],
    exhaustOffsets: [-0.56, 0.56],
    exhaustY: 0.28,
    exhaustZ: 2.04,
    flameStyle: 'ateca',
    shadowScale: [2.36, 4.88],
    hidePlateMatch: /MATRICULA/i,
    plates: Object.freeze({
      rear: Object.freeze({ pos: [0, 0.870, 1.966], size: [0.30, 0.164], tiltX: -0.356 }),
      front: Object.freeze({ pos: [0, 0.520, -2.064], size: [0.28, 0.153], tiltX: 0.05 }),
    }),
  }),
  r34: Object.freeze({
    url: './assets/models/r34.glb',
    targetLength: 4.60,
    maxWidth: 1.94,
    skipAutoFlip: true,
    extraYaw: Math.PI,
    paintMatch: /^EXT_Carpaint$/i,
    headlightMatch: /EXT_Chrome_Light|EXT_Lights_Alfa\.001/i,
    taillightMatch: /^EXT_Lights_Alfa$|EXT_Chrome_Light/i,
    brakeLightMatch: /^EXT_Lights_Alfa$|EXT_Chrome_Light/i,
    glassMatch: /^window$|^glass$|^INT_Windows$/i,
    carbonMatch: /EXT_Carpaint_Carbon|^carb$/i,
    tireMatch: /EXT_TYRE/i,
    wheelNodeMatch: /EXT_TYRE|TC-III|EXT_Wheel_Lip_Chrome|tciiicenter/i,
    steerWheelMatch: /sw_leather|sw_metal|sw_wheel_center_strip|sw_logos/i,
    steerTilt: 0.32,
    driverEye: [0.368, 0.99, 0.04], // Authentic JDM RHD cockpit!
    headlightPos: [0.64, 0.60, -2.02],
    taillightPos: [0.58, 0.78, 2.13],
    exhaustOffsets: [-0.48], // Iconic single left titanium cannon exhaust!
    exhaustY: 0.25,
    exhaustZ: 2.22,
    flameStyle: 'r34',
    shadowScale: [2.36, 5.10],
    plates: Object.freeze({
      rear: Object.freeze({ pos: [0, 0.435, 2.181], size: [0.295, 0.161], tiltX: -0.18 }),
      front: Object.freeze({ pos: [0, 0.430, -2.246], size: [0.265, 0.145], tiltX: 0 }),
    }),
  }),
  m8: Object.freeze({
    url: './assets/models/m8.glb',
    targetLength: 4.86,
    maxWidth: 2.08,
    skipAutoFlip: true,
    extraYaw: 0,
    paintMatch: /Paint_Material|Coloured_Material/i,
    preservePaintTexture: true,
    headlightMatch: /^whitelight$/i,
    taillightMatch: /^redlight$/i,
    brakeLightMatch: /^redlight$/i,
    glassMatch: /Window_Material|WindowInside_Material/i,
    carbonMatch: /Carbon1_Material/i,
    tireMatch: /tire\.001/i,
    wheelNodeMatch: /rim\.001|tire\.001/i,
    steerWheelMatch: null,
    steerTilt: 0.34,
    driverEye: [-0.38, 0.97, 0.22],
    headlightPos: [0.68, 0.55, -2.05],
    taillightPos: [0.66, 0.73, 2.12],
    exhaustOffsets: [-0.62, 0.62],
    exhaustY: 0.28,
    exhaustZ: 2.34,
    flameStyle: 'm8',
    shadowScale: [2.52, 5.42],
    hidePlateMatch: /LicensePlate/i,
    plates: Object.freeze({
      rear: Object.freeze({ pos: [0, 0.495, 2.235], size: [0.29, 0.155], tiltX: -0.274 }),
      front: Object.freeze({ pos: [0, 0.365, -2.340], size: [0.26, 0.142], tiltX: 0 }),
    }),
  }),
  m4gt3: Object.freeze({
    url: './assets/models/m4gt3.glb',
    targetLength: 4.92,
    maxWidth: 2.08,
    skipAutoFlip: true,
    extraYaw: Math.PI,
    paintMatch: /EXT_Carpaint/i,
    preservePaintTexture: true,
    headlightMatch: /EXT_Emissive_Light_Front|EXT_Glass_Emissive_Front/i,
    taillightMatch: /EXT_Glass_Emissive_Rear|refractrear/i,
    brakeLightMatch: /EXT_Glass_Emissive_Rear|refractrear/i,
    glassMatch: /^EXT_Windows$|^INT_Windows$|^INT_Windshield$|^INT_Glass$|^TRANSPARENTE$/i,
    carbonMatch: /^carbon$|^INT_Carbon|INT_Carbon_Kevlar/i,
    tireMatch: /^EXT_Tyre$/i,
    wheelNodeMatch: /EXT_Tyre|EXT_RIM/i,
    steerWheelMatch: /INT_Steer|LED_STEER|BTN_STTER/i,
    steerTilt: 0.28,
    driverEye: [-0.304, 1.00, 0.22],
    headlightPos: [0.70, 0.56, -2.14],
    taillightPos: [0.66, 0.71, 2.22],
    exhaustOffsets: [-0.56, 0.56],
    exhaustY: 0.26,
    exhaustZ: 2.38,
    flameStyle: 'm4gt3',
    shadowScale: [2.52, 5.52],
    plates: Object.freeze({
      rear: Object.freeze({ pos: [0, 0.638, 2.244], size: [0.28, 0.152], tiltX: -0.252 }),
      front: Object.freeze({ pos: [0, 0.405, -2.384], size: [0.27, 0.147], tiltX: 0.10 }),
    }),
  }),
  supra: Object.freeze({
    url: './assets/models/supra.glb',
    targetLength: 4.52,
    maxWidth: 1.98,
    skipAutoFlip: true,
    extraYaw: 0,
    paintMatch: /PaintTNR_Material|Coloured_Material/i,
    preservePaintTexture: true,
    headlightMatch: null,
    taillightMatch: null,
    brakeLightMatch: null,
    glassMatch: /^coloured_window$|WindowInside_Material/i,
    carbonMatch: /Carbon1|Carbon2/i,
    tireMatch: /ProxesR888/i,
    wheelNodeMatch: /rims|spoke|ProxesR888|CSR2_BrakeDisc/i,
    steerWheelMatch: null,
    steerTilt: 0.34,
    driverEye: [-0.36, 0.90, 0.22],
    headlightPos: [0.64, 0.54, -2.02],
    taillightPos: [0.60, 0.64, 2.08],
    exhaustOffsets: [-0.46, 0.46],
    exhaustY: 0.22,
    exhaustZ: 2.18,
    flameStyle: 'supra',
    shadowScale: [2.36, 5.06],
    plates: Object.freeze({
      rear: Object.freeze({ pos: [0, 0.435, 2.174], size: [0.285, 0.155], tiltX: 0 }),
      front: Object.freeze({ pos: [0, 0.280, -2.212], size: [0.255, 0.139], tiltX: 0.04 }),
    }),
  }),
  r8: Object.freeze({
    url: './assets/models/r8.glb',
    targetLength: 4.46,
    maxWidth: 2.04,
    skipAutoFlip: true,
    extraYaw: Math.PI,
    paintMatch: /^rM_CarPaint_Max1$/i,
    preservePaintTexture: false,
    headlightMatch: /^rM_Light_Max1$/i,
    taillightMatch: /^rM_LightGlass_Red_Low_002$|rTailLight.*M_Light_Max_004/i,
    brakeLightMatch: /^rM_LightGlass_Red_Low_002$|rTailLight.*M_Light_Max_004/i,
    glassMatch: /^rM_Glass_WindowRear_Low1$/i,
    carbonMatch: /^rM_CarPaint_Trim_CarbonA_Max_002$/i,
    tireMatch: /^R83DWheel_Front_LSG3$/i,
    wheelNodeMatch: /R83DWheel|WheelFL6|WheelRL6|rWheelFL6|rWheelRL6|rM_Rim_/i,
    steerWheelMatch: /rSteeringWheel/i,
    steerTilt: 0.291,
    steerPivotOffset: [0, -0.016, 0.010],
    driverEye: [-0.352, 0.946, 0.075],
    headlightPos: [0.64, 0.56, -1.96],
    taillightPos: [0.60, 0.72, 2.08],
    exhaustOffsets: [-0.65, 0.65],
    exhaustY: 0.31,
    exhaustZ: 2.09,
    flameStyle: 'r8',
    shadowScale: [2.46, 5.02],
    plates: Object.freeze({
      rear: Object.freeze({ pos: [0, 0.598, 2.132], size: [0.29, 0.152], tiltX: -0.08 }),
      front: Object.freeze({ pos: [0, 0.405, -2.206], size: [0.265, 0.144], tiltX: -0.04 }),
    }),
  }),
  amggt: Object.freeze({
    url: './assets/models/amggt.glb',
    targetLength: 4.58,
    maxWidth: 2.08,
    skipAutoFlip: true,
    extraYaw: Math.PI,
    paintMatch: /^M_CarPaint_Max$/i,
    preservePaintTexture: true,
    headlightMatch: null,
    taillightMatch: null,
    brakeLightMatch: null,
    glassMatch: /^Window$|^Glass$/i,
    carbonMatch: /^Gloss_Carbon$/i,
    tireMatch: /^Material\.006$/i,
    wheelNodeMatch: /M_Rim_Main|M_Tire_Max|M_RimBadge/i,
    steerWheelMatch: null,
    steerTilt: 0.34,
    driverEye: [-0.36, 1.11, 0.42],
    headlightPos: [0.72, 0.66, -2.02],
    taillightPos: [0.68, 0.80, 2.04],
    exhaustOffsets: [-0.62, 0.62],
    exhaustY: 0.30,
    exhaustZ: 2.12,
    flameStyle: 'amggt',
    shadowScale: [2.52, 5.14],
    hidePlateMatch: /M_LicensePlate/i,
    plates: Object.freeze({
      rear: Object.freeze({ pos: [0.014, 0.587, 2.124], size: [0.285, 0.154], tiltX: -0.07 }),
      front: Object.freeze({ pos: [0.014, 0.358, -2.148], size: [0.245, 0.134], tiltX: 0.04 }),
    }),
  }),
  m4csl: Object.freeze({
    url: './assets/models/m4csl.glb',
    targetLength: 4.80,
    maxWidth: 2.08,
    skipAutoFlip: true,
    extraYaw: Math.PI,
    paintMatch: /^Carboncolor$|^EXT_CARPAINT$/i,
    preservePaintTexture: true,
    headlightMatch: /^EXT_HL_DRL_FRONT_NM$|^EXT_HL_DRL_GLASS_LESS_TRANSPARENT$/i,
    headlightGlowHex: 0xff2238,
    taillightMatch: /^EXT_TL_EMISSIVE_AO$/i,
    brakeLightMatch: /^EXT_TL_EMISSIVE_AO$/i,
    glassMatch: /^EXT_GLASS$|^INT_GLASS$/i,
    carbonMatch: /^Carbonblack$|^INT_SW_CARBON_AO$/i,
    tireMatch: /^Material_96_27$/i,
    wheelNodeMatch: /WHEEL_[LR][FR]/i,
    steerWheelMatch: /STEER_HR/i,
    steerTilt: 0.34,
    driverEye: [-0.358, 1.015, 0.155],
    headlightPos: [0.68, 0.59, -2.06],
    taillightPos: [0.66, 0.81, 2.18],
    exhaustOffsets: [-0.34, 0.34],
    exhaustY: 0.28,
    exhaustZ: 2.34,
    flameStyle: 'm4csl',
    shadowScale: [2.46, 5.34],
    hidePlateMatch: /^Object_690$|^Object_691$/,
    plates: Object.freeze({
      rear: Object.freeze({ pos: [0, 0.742, 2.262], size: [0.31, 0.168], tiltX: -0.258 }),
      front: Object.freeze({ pos: [0, 0.415, -2.339], size: [0.275, 0.150], tiltX: 0.10 }),
    }),
  }),
});

// Per-traffic-archetype GLB metadata (lightweight real vehicles, cloneable per pool slot)
export const TRAFFIC_MODEL_CONFIGS = Object.freeze([
  Object.freeze({
    type: 'sedan',
    url: './assets/models/traffic-sedan.glb',
    targetLength: 4.46,
    w: 1.84,
    l: 4.46,
    extraYaw: 0,
    paintMaterials: ['Body'],
    headlightMatch: /frontLamp/i,
    taillightMatch: /rearLamp/i,
    glassMatch: /Kaca|TransLampu/i,
    tireMatch: /ban_Material/i,
    lightY: 0.68,
    hidePlateMatch: /^license_/i,
    plates: Object.freeze({
      rear: Object.freeze({ pos: [0, 0.840, 2.147], size: [0.30, 0.164], tiltX: -0.20 }),
      front: Object.freeze({ pos: [0, 0.470, -2.228], size: [0.28, 0.153], tiltX: 0 }),
    }),
  }),
  Object.freeze({
    type: 'sedan2',
    url: './assets/models/traffic-sedan2.glb',
    targetLength: 4.72,
    w: 1.88,
    l: 4.72,
    extraYaw: 0,
    paintMaterials: ['CAMRY'],
    // Verified in browser: CAMRY_luz is front headlights, CAMRY_luz2 is rear taillights!
    headlightMatch: /CAMRY_luz$/i,
    taillightMatch: /CAMRY_luz2/i,
    glassMatch: /vidrios/i,
    tireMatch: /Mold-Tech/i,
    lightY: 0.70,
    plates: Object.freeze({
      rear: Object.freeze({ pos: [0, 0.795, 2.273], size: [0.30, 0.164], tiltX: -0.21 }),
      front: Object.freeze({ pos: [0, 0.440, -2.364], size: [0.28, 0.153], tiltX: -0.04 }),
    }),
  }),
  Object.freeze({
    type: 'coupe',
    url: './assets/models/traffic-coupe.glb',
    targetLength: 4.24,
    w: 1.88,
    l: 4.24,
    extraYaw: 0,
    paintMaterials: ['metal', 'varnish'],
    headlightMatch: /front_lamps/i,
    taillightMatch: /brakelights_red/i,
    glassMatch: /^glass$/i,
    tireMatch: /wheel_rubber/i,
    lightY: 0.64,
    plates: Object.freeze({
      rear: Object.freeze({ pos: [0, 0.725, 2.058], size: [0.29, 0.158], tiltX: -0.16 }),
      front: Object.freeze({ pos: [0, 0.525, -2.092], size: [0.275, 0.150], tiltX: -0.12 }),
    }),
  }),
  Object.freeze({
    type: 'suv',
    url: './assets/models/traffic-suv.glb',
    targetLength: 4.56,
    w: 1.98,
    l: 4.56,
    // Verified in browser: raw Audi Q3 pointed toward -X; rotate -90° around Y to point straight ahead (-Z)!
    extraYaw: -Math.PI / 2,
    skipAutoAxis: true,
    skipAutoFlip: true,
    paintMaterials: ['Carpaint_Pearl_Orange'],
    headlightMatch: /glass_light/i,
    taillightMatch: /Red_Light|Back_light_Glass/i,
    glassMatch: /glass_w|glass11/i,
    tireMatch: /Rubber_Rough/i,
    lightY: 0.86,
    hidePlateMatch: /^desirefxme_002_|^desirefxme_003_/i,
    plates: Object.freeze({
      rear: Object.freeze({ pos: [0, 0.965, 2.148], size: [0.30, 0.164], tiltX: -0.274 }),
      front: Object.freeze({ pos: [0, 0.540, -2.256], size: [0.28, 0.153], tiltX: -0.10 }),
    }),
  }),
  Object.freeze({
    type: 'van',
    url: './assets/models/traffic-van.glb',
    targetLength: 5.38,
    w: 2.08,
    l: 5.38,
    extraYaw: 0,
    paintMaterials: ['metal', 'varnish'],
    headlightMatch: /front_lamps/i,
    taillightMatch: /brakelights_red/i,
    glassMatch: /^glass$/i,
    tireMatch: /wheel_rubber/i,
    lightY: 0.92,
    plates: Object.freeze({
      rear: Object.freeze({ pos: [-0.425, 0.855, 2.573], size: [0.31, 0.169], tiltX: 0 }),
      front: Object.freeze({ pos: [0, 0.535, -2.694], size: [0.30, 0.164], tiltX: 0 }),
    }),
  }),
]);

// ============================================================================
// Soft Feathered Multi-Layer Ground Contact AO Shadow Texture (kills fake black boxes!)
// ============================================================================
let cachedShadowTex = null;
export function getFeatheredShadowTexture() {
  if (cachedShadowTex) return cachedShadowTex;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 512);

  // Outer soft ambient penumbra
  ctx.save();
  ctx.translate(128, 256);
  ctx.scale(112, 232);
  const outer = ctx.createRadialGradient(0, 0, 0.25, 0, 0, 1);
  outer.addColorStop(0.0, 'rgba(0, 0, 0, 0.86)');
  outer.addColorStop(0.55, 'rgba(0, 0, 0, 0.62)');
  outer.addColorStop(0.80, 'rgba(0, 0, 0, 0.22)');
  outer.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = outer;
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Tight dark under-chassis occlusion core (rounded rectangle)
  ctx.save();
  ctx.filter = 'blur(14px)';
  ctx.fillStyle = 'rgba(0, 0, 0, 0.88)';
  const rx = 56;
  const ry = 66;
  const rw = 144;
  const rh = 380;
  const r = 34;
  ctx.beginPath();
  ctx.moveTo(rx + r, ry);
  ctx.lineTo(rx + rw - r, ry);
  ctx.quadraticCurveTo(rx + rw, ry, rx + rw, ry + r);
  ctx.lineTo(rx + rw, ry + rh - r);
  ctx.quadraticCurveTo(rx + rw, ry + rh, rx + rw - r, ry + rh);
  ctx.lineTo(rx + r, ry + rh);
  ctx.quadraticCurveTo(rx, ry + rh, rx, ry + rh - r);
  ctx.lineTo(rx, ry + r);
  ctx.quadraticCurveTo(rx, ry, rx + r, ry);
  ctx.closePath();
  ctx.fill();

  // Extra contact darkening directly under the 4 tires
  const wheels = [
    [60, 134],
    [196, 134],
    [60, 378],
    [196, 378],
  ];
  ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
  for (let i = 0; i < wheels.length; i++) {
    ctx.beginPath();
    ctx.ellipse(wheels[i][0], wheels[i][1], 22, 42, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedShadowTex = tex;
  return tex;
}

// ============================================================================
// Dual-Cone Realistic Volumetric Headlight Road Projection Texture (Silky Feathered Edges!)
// ============================================================================
let cachedBeamTex = null;
export function getDualHeadlightBeamTexture() {
  if (cachedBeamTex) return cachedBeamTex;

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 512, 512);

  // Two smooth overlapping forward headlamp ellipses (y=512 is car nose, y=0 is far road)
  // Softly blurred radial cones that fade smoothly to 0 well inside canvas borders (zero hard polygon edges!)
  const sources = [
    { x: 204, spreadX: 118, tilt: -0.07 },
    { x: 308, spreadX: 118, tilt: 0.07 },
  ];

  for (let i = 0; i < sources.length; i++) {
    const s = sources[i];
    ctx.save();
    ctx.translate(s.x, 468);
    ctx.rotate(s.tilt);
    ctx.scale(s.spreadX, 415);
    const g = ctx.createRadialGradient(0, 0.08, 0.03, 0, -0.34, 0.72);
    g.addColorStop(0.0, 'rgba(248, 253, 255, 0.86)');
    g.addColorStop(0.22, 'rgba(216, 242, 255, 0.50)');
    g.addColorStop(0.54, 'rgba(164, 218, 255, 0.17)');
    g.addColorStop(0.82, 'rgba(130, 195, 255, 0.04)');
    g.addColorStop(1.0, 'rgba(110, 180, 255, 0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, -0.32, 0.75, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Smooth horizontal & bottom-edge alpha mask so edges NEVER clip against the road plane quad!
  ctx.globalCompositeOperation = 'destination-in';
  const hMask = ctx.createLinearGradient(0, 0, 512, 0);
  hMask.addColorStop(0.0, 'rgba(255,255,255,0)');
  hMask.addColorStop(0.18, 'rgba(255,255,255,1)');
  hMask.addColorStop(0.82, 'rgba(255,255,255,1)');
  hMask.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = hMask;
  ctx.fillRect(0, 0, 512, 512);

  const vMask = ctx.createLinearGradient(0, 0, 0, 512);
  vMask.addColorStop(0.0, 'rgba(255,255,255,0)');
  vMask.addColorStop(0.22, 'rgba(255,255,255,1)');
  vMask.addColorStop(0.92, 'rgba(255,255,255,1)');
  vMask.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = vMask;
  ctx.fillRect(0, 0, 512, 512);
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedBeamTex = tex;
  return tex;
}

// ============================================================================
// Orientation, Scaling & Grounding Helpers
// ============================================================================

function computeMeshCenterInSpace(mesh, refInverseMatrix) {
  const geo = mesh.geometry;
  if (!geo) return null;
  if (!geo.boundingBox) geo.computeBoundingBox();
  if (!geo.boundingBox || geo.boundingBox.isEmpty()) return null;
  const box = geo.boundingBox.clone();
  const mat = new THREE.Matrix4().multiplyMatrices(refInverseMatrix, mesh.matrixWorld);
  box.applyMatrix4(mat);
  const center = new THREE.Vector3();
  const size = new THREE.Vector3();
  box.getCenter(center);
  box.getSize(size);
  return { center, size, box };
}

function detectFrontFlip(modelRoot, config) {
  modelRoot.updateMatrixWorld(true);
  const invRoot = modelRoot.matrixWorld.clone().invert();
  const headPattern = config.headlightMatch || /headlight|front_lamp|frontlamp|hdlight|drl/i;
  const tailPattern = config.taillightMatch || /taillight|brakelight|rear_?lamp|red_light|back_light/i;

  let headZSum = 0;
  let headCount = 0;
  let tailZSum = 0;
  let tailCount = 0;

  modelRoot.traverse((obj) => {
    if (!obj.isMesh) return;
    const matNames = (Array.isArray(obj.material) ? obj.material : [obj.material])
      .map((m) => (m && m.name ? m.name : ''))
      .join(' ');
    const fullTag = `${obj.name || ''} ${matNames}`;
    if (/pedal|line|caliper|disc|rotor|brake_?disk/i.test(fullTag)) return;

    const info = computeMeshCenterInSpace(obj, invRoot);
    if (!info) return;

    if (headPattern.test(fullTag) && !tailPattern.test(fullTag)) {
      headZSum += info.center.z;
      headCount += 1;
    } else if (tailPattern.test(fullTag)) {
      tailZSum += info.center.z;
      tailCount += 1;
    }
  });

  if (headCount > 0 && tailCount > 0) {
    const avgHeadZ = headZSum / headCount;
    const avgTailZ = tailZSum / tailCount;
    // In Redline, front = -Z, rear = +Z. If headlights have larger Z than taillights, flip 180 deg!
    return avgHeadZ > avgTailZ;
  }
  if (headCount > 0) {
    return headZSum / headCount > 0.15;
  }
  if (tailCount > 0) {
    return tailZSum / tailCount < -0.15;
  }
  return false;
}

// Remove baked studio floor / ground shadow quads present in some Sketchfab exports before Box3 normalization
function stripBakedShadowPlanes(root) {
  const toRemove = [];
  root.traverse((obj) => {
    const name = obj.name || '';
    const matNames = obj.isMesh
      ? (Array.isArray(obj.material) ? obj.material : [obj.material])
          .map((m) => (m && m.name ? m.name : ''))
          .join(' ')
      : '';
    if (/(^|_)shadow(_|$)|shadow_1Material|ground_?plane|studio_?floor/i.test(`${name} ${matNames}`)) {
      toRemove.push(obj);
    }
  });
  for (let i = 0; i < toRemove.length; i++) {
    const obj = toRemove[i];
    if (obj.parent) obj.parent.remove(obj);
  }
}

function normalizeModelTransform(rawScene, config) {
  stripBakedShadowPlanes(rawScene);

  // Always rotate via clean identity wrapper groups (never mutate rawScene.rotation which may hold Sketchfab X-up rotations!)
  const axisWrapper = new THREE.Group();
  axisWrapper.add(rawScene);
  axisWrapper.updateMatrixWorld(true);

  // Step 1: Orient longest horizontal axis along Z
  let box = new THREE.Box3().setFromObject(axisWrapper);
  let size = box.getSize(new THREE.Vector3());
  if (!config.skipAutoAxis && size.x > size.z * 1.12) {
    axisWrapper.rotation.y += Math.PI / 2;
    axisWrapper.updateMatrixWorld(true);
    box = new THREE.Box3().setFromObject(axisWrapper);
    size = box.getSize(new THREE.Vector3());
  }

  // Step 2: Apply explicit verified yaw correction (if any) BEFORE final scale/grounding
  const yawWrapper = new THREE.Group();
  yawWrapper.add(axisWrapper);
  yawWrapper.updateMatrixWorld(true);

  if (!config.skipAutoFlip) {
    const needsFlip = detectFrontFlip(yawWrapper, config);
    if (needsFlip) {
      yawWrapper.rotation.y += Math.PI;
    }
  }
  if (config.extraYaw) {
    yawWrapper.rotation.y += config.extraYaw;
  }
  yawWrapper.updateMatrixWorld(true);

  // Step 3: Uniform scale to target length (along Z) and respect maxWidth (along X)
  box = new THREE.Box3().setFromObject(yawWrapper);
  size = box.getSize(new THREE.Vector3());
  const rawLength = Math.max(0.001, size.z);
  let scale = config.targetLength / rawLength;
  if (config.maxWidth && size.x * scale > config.maxWidth) {
    scale = config.maxWidth / Math.max(0.001, size.x);
  }
  yawWrapper.scale.multiplyScalar(scale);
  yawWrapper.updateMatrixWorld(true);

  // Step 4: Center X/Z at 0 and sit tires flush on Y = 0
  const outer = new THREE.Group();
  outer.add(yawWrapper);
  outer.updateMatrixWorld(true);
  const finalBox = new THREE.Box3().setFromObject(yawWrapper);
  const finalCenter = finalBox.getCenter(new THREE.Vector3());
  yawWrapper.position.x -= finalCenter.x;
  yawWrapper.position.z -= finalCenter.z;
  yawWrapper.position.y -= finalBox.min.y;
  outer.updateMatrixWorld(true);

  const dims = finalBox.getSize(new THREE.Vector3());
  return { container: outer, dims };
}

// ============================================================================
// Material PBR Upgrade Pass (Clearcoat Paint, Smoked Glass, HDR Emissive Lights)
// ============================================================================

function boostMaterialAnisotropy(mat, anisotropy = 8) {
  if (!mat) return;
  const capped = Math.min(anisotropy, PERF.maxAnisotropy);
  const maps = [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap, mat.aoMap, mat.emissiveMap];
  for (let i = 0; i < maps.length; i++) {
    const t = maps[i];
    if (t && typeof t === 'object' && 'anisotropy' in t) {
      if ((t.anisotropy || 1) < capped) {
        t.anisotropy = capped;
        t.needsUpdate = true;
      }
    }
  }
}

function toPhysicalMaterial(srcMat, overrides, useClearcoat = true) {
  const baseParams = {
    name: srcMat.name,
    color: srcMat.color ? srcMat.color.clone() : new THREE.Color(0xffffff),
    map: srcMat.map || null,
    normalMap: srcMat.normalMap || null,
    normalScale: srcMat.normalScale ? srcMat.normalScale.clone() : new THREE.Vector2(1, 1),
    roughnessMap: srcMat.roughnessMap || null,
    metalnessMap: srcMat.metalnessMap || null,
    aoMap: srcMat.aoMap || null,
    aoMapIntensity: srcMat.aoMapIntensity !== undefined ? srcMat.aoMapIntensity : 1,
    emissive: srcMat.emissive ? srcMat.emissive.clone() : new THREE.Color(0x000000),
    emissiveMap: srcMat.emissiveMap || null,
    emissiveIntensity: srcMat.emissiveIntensity !== undefined ? srcMat.emissiveIntensity : 1,
    metalness: srcMat.metalness !== undefined ? srcMat.metalness : 0.4,
    roughness: srcMat.roughness !== undefined ? srcMat.roughness : 0.35,
    transparent: Boolean(srcMat.transparent),
    opacity: srcMat.opacity !== undefined ? srcMat.opacity : 1,
    side: srcMat.side !== undefined ? srcMat.side : THREE.FrontSide,
    alphaTest: srcMat.alphaTest || 0,
    depthWrite: srcMat.depthWrite !== undefined ? srcMat.depthWrite : true,
  };

  const mat = useClearcoat
    ? new THREE.MeshPhysicalMaterial(baseParams)
    : new THREE.MeshStandardMaterial(baseParams);

  if (overrides) {
    if (useClearcoat) {
      Object.assign(mat, overrides);
    } else {
      for (const [k, v] of Object.entries(overrides)) {
        if (k === 'clearcoat' || k === 'clearcoatRoughness') continue;
        mat[k] = v;
      }
    }
  }
  boostMaterialAnisotropy(mat, 8);
  return mat;
}

function enhanceCarMaterials(container, config, options = {}) {
  const {
    isPlayer = false,
    paintOverrideHex = null,
    castShadow = false,
    receiveShadow = false,
  } = options;

  container.updateMatrixWorld(true);
  const invContainer = container.matrixWorld.clone().invert();

  // Cache upgraded materials by (material UUID + semantic role) so a shared material on a light mesh
  // NEVER contaminates window moldings, side mirrors, or exhaust tips elsewhere on the car!
  const upgradedCache = new Map();
  const headlightMats = [];
  const taillightMats = [];
  const brakeLightMats = [];
  const paintMats = [];
  const glassMats = [];

  const paintSet = config.paintMaterials ? new Set(config.paintMaterials) : null;
  const allowClearcoat = isPlayer ? PERF.usePlayerClearcoat : PERF.useTrafficClearcoat;
  // Glowing HDR lights & metallic chrome look identical on MeshStandardMaterial; save double-lobe clearcoat shader on mobile!
  const allowSecondaryClearcoat = PERF.isMobile ? false : allowClearcoat;

  container.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = castShadow;
    obj.receiveShadow = receiveShadow;

    const meshInfo = computeMeshCenterInSpace(obj, invContainer);
    const cz = meshInfo ? meshInfo.center.z : 0;
    const cy = meshInfo ? meshInfo.center.y : 0.6;
    const inFrontZone = cz < -1.25; // Only front headlamp housings qualify for headlight HDR glow!
    const inRearZone = cz > 0.75 && cy < 1.48; // Rear lamps & SUV 3rd brake lights qualify for tail/brake glow!

    const origList = Array.isArray(obj.material) ? obj.material : [obj.material];
    const nextList = origList.map((mat) => {
      if (!mat) return mat;

      // Preserve bespoke upgraded interior materials (e.g. M4 CSL twill carbon, Alcantara, M red accents)
      if (mat.userData?.redlineCustomInterior) {
        boostMaterialAnisotropy(mat, 8);
        return mat;
      }

      const mName = mat.name || '';
      const oName = obj.name || '';
      const tag = `${mName} ${oName}`;

      // Classify semantic role with spatial guards to prevent false blooms on mirrors/trim/exhausts!
      const notMechanical = !/pedal|line|caliper|disc|disk|rotor|mirror|exhaust|muffler|skirt|side|roof/i.test(tag);
      const isBrake = inRearZone && notMechanical && config.brakeLightMatch && config.brakeLightMatch.test(mName);
      const isTail = inRearZone && notMechanical && config.taillightMatch && (config.taillightMatch.test(mName) || config.taillightMatch.test(oName));
      const isHead = inFrontZone && notMechanical && config.headlightMatch && (config.headlightMatch.test(mName) || config.headlightMatch.test(oName)) && !isTail && !isBrake;

      let role = 'general';
      if (isBrake) role = 'brake';
      else if (isTail) role = 'tail';
      else if (isHead) role = 'head';
      else if (config.glassMatch && config.glassMatch.test(mName)) role = 'glass';
      else if (config.tireMatch && config.tireMatch.test(mName)) role = 'tire';
      else if (config.carbonMatch && config.carbonMatch.test(mName)) role = 'carbon';
      else if (
        (paintSet && paintSet.has(mName)) ||
        (config.paintMatch && config.paintMatch.test(mName) && !/interior|plastic|rubber|stitch|leather|carpet|speaker/i.test(mName))
      ) {
        role = 'paint';
      } else if (/chrome|cromo|alloy|wheel|rim|exhaust|alu|caliper|mirror/i.test(mName)) {
        role = 'metal';
      }

      const cacheKey = `${mat.uuid}::${role}`;
      if (upgradedCache.has(cacheKey)) return upgradedCache.get(cacheKey);

      // 1. Brake / Taillights (vivid HDR crimson glow for UnrealBloomPass, preserving textured lens detail!)
      if (role === 'brake' || role === 'tail') {
        const keepTex = Boolean(config.preserveTailTexture && mat.map);
        const lightMat = toPhysicalMaterial(mat, {
          color: keepTex ? new THREE.Color(0xffffff) : new THREE.Color(0xd81226),
          emissive: new THREE.Color(keepTex ? 0xba0a1e : 0xee1026),
          emissiveMap: keepTex ? mat.map : null,
          emissiveIntensity: keepTex ? 1.55 : (isPlayer ? 2.1 : 2.3),
          roughness: 0.14,
          metalness: 0.1,
          clearcoat: 1.0,
          clearcoatRoughness: 0.05,
          envMapIntensity: 1.2,
          toneMapped: false,
        }, allowSecondaryClearcoat);
        lightMat.userData.redlineRole = role;
        taillightMats.push(lightMat);
        if (role === 'brake') brakeLightMats.push(lightMat);
        upgradedCache.set(cacheKey, lightMat);
        return lightMat;
      }

      // 2. Headlights (crisp HDR cool-white beam glow on front headlamps, plus yellow/red custom DRLs!)
      if (role === 'head') {
        const isYellowDrl = /runningY/i.test(mName);
        const isRedDrl = /EXT_HL_DRL_FRONT_NM|EXT_HL_DRL_GLASS_LESS_TRANSPARENT/i.test(mName);
        const isRedDrlSoft = /LESS_TRANSPARENT/i.test(mName);
        const hlMat = toPhysicalMaterial(mat, {
          color: new THREE.Color(isRedDrl ? 0xff1c2e : isYellowDrl ? 0xffe45c : 0xf4fbff),
          emissive: new THREE.Color(isRedDrl ? 0xff1224 : isYellowDrl ? 0xffcc22 : 0xdcf3ff),
          emissiveIntensity: isRedDrl ? (isRedDrlSoft ? 1.85 : 3.2) : isYellowDrl ? 2.6 : (isPlayer ? 2.0 : 1.7),
          roughness: 0.08,
          metalness: 0.15,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          envMapIntensity: 1.4,
          toneMapped: false,
        }, allowSecondaryClearcoat);
        hlMat.userData.redlineRole = role;
        hlMat.userData.isYellowDrl = isYellowDrl;
        hlMat.userData.isRedDrl = isRedDrl;
        hlMat.userData.isRedDrlSoft = isRedDrlSoft;
        headlightMats.push(hlMat);
        upgradedCache.set(cacheKey, hlMat);
        return hlMat;
      }

      // 3. Glass / Windows / Windshield (glossy smoked exterior, dynamically cleared in Driver POV!)
      if (role === 'glass') {
        const isInteriorGlass = /INT_Windows|INT_Windshield|INT_Glass|WindowInside|TRANSPARENTE/i.test(mName);
        const chaseOpacity = isPlayer ? (isInteriorGlass ? 0.12 : 0.72) : 0.86;
        const gMat = toPhysicalMaterial(mat, {
          color: new THREE.Color(isInteriorGlass ? 0x1a283c : 0x09101c),
          roughness: 0.04,
          metalness: 0.14,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          transparent: true,
          opacity: chaseOpacity,
          depthWrite: false,
          envMapIntensity: isInteriorGlass ? 0.9 : 2.05,
        }, allowClearcoat);
        gMat.userData.redlineRole = role;
        gMat.userData.chaseOpacity = chaseOpacity;
        gMat.userData.isInteriorGlass = isInteriorGlass;
        glassMats.push(gMat);
        upgradedCache.set(cacheKey, gMat);
        return gMat;
      }

      // 4. Tires / Matte Rubber (always fast MeshStandardMaterial — never inherit GLB MeshPhysicalMaterial!)
      if (role === 'tire') {
        const tMat = toPhysicalMaterial(mat, {
          roughness: 0.84,
          metalness: 0.05,
          envMapIntensity: 0.45,
        }, false);
        tMat.userData.redlineRole = role;
        upgradedCache.set(cacheKey, tMat);
        return tMat;
      }

      // 5. Carbon Fiber
      if (role === 'carbon') {
        const cMat = toPhysicalMaterial(mat, {
          roughness: Math.min(mat.roughness !== undefined ? mat.roughness : 0.26, 0.24),
          metalness: Math.max(mat.metalness !== undefined ? mat.metalness : 0.32, 0.38),
          clearcoat: 0.95,
          clearcoatRoughness: 0.08,
          envMapIntensity: 1.6,
        }, allowClearcoat);
        cMat.userData.redlineRole = role;
        upgradedCache.set(cacheKey, cMat);
        return cMat;
      }

      // 6. Automotive Body Paint (liquid showroom metallic clearcoat finish!)
      if (role === 'paint') {
        const hasTex = Boolean(mat.map);
        const pMat = toPhysicalMaterial(mat, {
          roughness: Math.min(mat.roughness !== undefined ? mat.roughness : 0.20, 0.19),
          metalness: hasTex ? Math.max(mat.metalness || 0, 0.46) : Math.max(mat.metalness || 0, 0.64),
          clearcoat: 1.0,
          clearcoatRoughness: 0.038,
          envMapIntensity: 1.85,
        }, allowClearcoat);
        if (paintOverrideHex !== null && paintOverrideHex !== undefined) {
          pMat.color.setHex(paintOverrideHex);
          if (hasTex) pMat.color.multiplyScalar(1.3);
        } else if (config.tintColor && !config.preservePaintTexture) {
          pMat.color.setHex(config.tintColor);
          if (hasTex) pMat.color.multiplyScalar(1.35);
        }
        pMat.userData.redlineRole = role;
        paintMats.push(pMat);
        upgradedCache.set(cacheKey, pMat);
        return pMat;
      }

      // 7. Chrome / Alloy / Exhaust / Metal trim
      if (role === 'metal') {
        const mMat = toPhysicalMaterial(mat, {
          roughness: Math.min(mat.roughness !== undefined ? mat.roughness : 0.20, 0.18),
          metalness: Math.max(mat.metalness !== undefined ? mat.metalness : 0.84, 0.86),
          clearcoat: 0.55,
          clearcoatRoughness: 0.08,
          envMapIntensity: 1.78,
        }, allowSecondaryClearcoat);
        mMat.userData.redlineRole = role;
        upgradedCache.set(cacheKey, mMat);
        return mMat;
      }

      // 8. General exterior/interior trim materials — fast MeshStandardMaterial + crisp anisotropic filtering!
      const isCockpitDisplay = /cockpit|dial|disp|dash|lcd|led_rpm|led_steer|gauge|gforce|btn_stter/i.test(mName);
      let nextEmissiveIntensity = mat.emissiveIntensity !== undefined ? mat.emissiveIntensity : 1;
      if (isCockpitDisplay && (mat.emissiveMap || (mat.emissive && mat.emissive.getHex() > 0))) {
        nextEmissiveIntensity = Math.min(0.95, Math.max(nextEmissiveIntensity || 0.65, 0.72));
      } else if (mat.emissive && nextEmissiveIntensity > 0.6) {
        nextEmissiveIntensity = 0.25;
      }
      const gMat = toPhysicalMaterial(mat, {
        envMapIntensity: Math.min(1.25, Math.max(mat.envMapIntensity || 0.9, 0.95)),
        emissiveIntensity: nextEmissiveIntensity,
      }, false);
      gMat.userData.redlineRole = role;
      upgradedCache.set(cacheKey, gMat);
      return gMat;
    });

    obj.material = Array.isArray(obj.material) ? nextList : nextList[0];
  });

  return { headlightMats, taillightMats, brakeLightMats, paintMats, glassMats };
}

// ============================================================================
// Automatic 4-Wheel Detection & Steering/Spin Rigging (Handles Both Individual & Merged Wheels!)
// ============================================================================

function splitMergedWheelIntoCorners(mesh, containerInvMatrix, cornerParts) {
  const geo = mesh.geometry;
  if (!geo || !geo.attributes || !geo.attributes.position) return false;

  const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
  const posAttr = nonIndexed.attributes.position;
  const normAttr = nonIndexed.attributes.normal;
  const uvAttr = nonIndexed.attributes.uv;
  const toCar = new THREE.Matrix4().multiplyMatrices(containerInvMatrix, mesh.matrixWorld);
  const normalMat = new THREE.Matrix3().getNormalMatrix(toCar);

  const buckets = {
    FL: { pos: [], norm: [], uv: [] },
    FR: { pos: [], norm: [], uv: [] },
    RL: { pos: [], norm: [], uv: [] },
    RR: { pos: [], norm: [], uv: [] },
  };

  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const n0 = new THREE.Vector3();
  const n1 = new THREE.Vector3();
  const n2 = new THREE.Vector3();

  let matchedCount = 0;
  for (let i = 0; i < posAttr.count; i += 3) {
    v0.fromBufferAttribute(posAttr, i).applyMatrix4(toCar);
    v1.fromBufferAttribute(posAttr, i + 1).applyMatrix4(toCar);
    v2.fromBufferAttribute(posAttr, i + 2).applyMatrix4(toCar);

    const cx = (v0.x + v1.x + v2.x) / 3;
    const cy = (v0.y + v1.y + v2.y) / 3;
    const cz = (v0.z + v1.z + v2.z) / 3;

    // Must lie cleanly within wheel-well coordinates
    if (cy > 0.88 || Math.abs(cx) < 0.42 || Math.abs(cz) < 0.55) continue;

    const key = `${cz < 0 ? 'F' : 'R'}${cx < 0 ? 'L' : 'R'}`;
    const b = buckets[key];
    b.pos.push(v0.x, v0.y, v0.z, v1.x, v1.y, v1.z, v2.x, v2.y, v2.z);

    if (normAttr) {
      n0.fromBufferAttribute(normAttr, i).applyMatrix3(normalMat).normalize();
      n1.fromBufferAttribute(normAttr, i + 1).applyMatrix3(normalMat).normalize();
      n2.fromBufferAttribute(normAttr, i + 2).applyMatrix3(normalMat).normalize();
      b.norm.push(n0.x, n0.y, n0.z, n1.x, n1.y, n1.z, n2.x, n2.y, n2.z);
    }
    if (uvAttr) {
      b.uv.push(
        uvAttr.getX(i), uvAttr.getY(i),
        uvAttr.getX(i + 1), uvAttr.getY(i + 1),
        uvAttr.getX(i + 2), uvAttr.getY(i + 2)
      );
    }
    matchedCount += 1;
  }

  if (matchedCount < 12) return false;

  // Check that at least 2 distinct corners received triangles
  const activeKeys = Object.keys(buckets).filter((k) => buckets[k].pos.length > 0);
  if (activeKeys.length < 2) return false;

  mesh.visible = false;

  for (const key of activeKeys) {
    const b = buckets[key];
    const subGeo = new THREE.BufferGeometry();
    subGeo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    if (b.norm.length === b.pos.length) {
      subGeo.setAttribute('normal', new THREE.Float32BufferAttribute(b.norm, 3));
    } else {
      subGeo.computeVertexNormals();
    }
    if (b.uv.length === (b.pos.length / 3) * 2) {
      subGeo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    }
    subGeo.computeBoundingBox();

    const subMesh = new THREE.Mesh(subGeo, mesh.material);
    subMesh.castShadow = mesh.castShadow;
    subMesh.receiveShadow = mesh.receiveShadow;
    cornerParts[key].push({ mesh: subMesh, box: subGeo.boundingBox.clone(), inCarSpace: true });
  }
  return true;
}

// ============================================================================
// Geometry Merging Pass — Indexed BufferGeometry Merge + Traffic Draw-Call Batching
// Preserves shared vertex indices (4x-5x fewer vertex shader transforms on mobile & PC!)
// and optionally collapses solid-color traffic materials into vertex-colored buckets.
// ============================================================================

function simplifyIndexedGeometryByCell(geo, cellSize = 0.022) {
  const indexAttr = geo.index;
  const posAttr = geo.attributes.position;
  if (!indexAttr || !posAttr || indexAttr.count < 9000) return geo;

  const normAttr = geo.attributes.normal;
  const colAttr = geo.attributes.color;
  const invCell = 1 / cellSize;

  const cellToNewVert = new Map();
  const vertRemap = new Int32Array(posAttr.count);
  const sumPos = [];
  const sumNorm = [];
  const sumCol = [];
  const counts = [];

  for (let i = 0; i < posAttr.count; i++) {
    const px = posAttr.getX(i);
    const py = posAttr.getY(i);
    const pz = posAttr.getZ(i);
    const gx = Math.round(px * invCell);
    const gy = Math.round(py * invCell);
    const gz = Math.round(pz * invCell);
    let key = `${gx},${gy},${gz}`;
    // Only weld vertices whose normals roughly agree: keeps hard edges & never averages opposing normals to zero (NaN shading!)
    if (normAttr) {
      key += `|${Math.round(normAttr.getX(i) * 3)},${Math.round(normAttr.getY(i) * 3)},${Math.round(normAttr.getZ(i) * 3)}`;
    }
    if (colAttr) {
      const cr = Math.round(colAttr.getX(i) * 4);
      const cg = Math.round(colAttr.getY(i) * 4);
      const cb = Math.round(colAttr.getZ(i) * 4);
      key += `:${cr},${cg},${cb}`;
    }

    let id = cellToNewVert.get(key);
    if (id === undefined) {
      id = counts.length;
      cellToNewVert.set(key, id);
      sumPos.push(px, py, pz);
      if (normAttr) sumNorm.push(normAttr.getX(i), normAttr.getY(i), normAttr.getZ(i));
      else sumNorm.push(0, 1, 0);
      if (colAttr) sumCol.push(colAttr.getX(i), colAttr.getY(i), colAttr.getZ(i));
      counts.push(1);
    } else {
      const o = id * 3;
      sumPos[o] += px;
      sumPos[o + 1] += py;
      sumPos[o + 2] += pz;
      if (normAttr) {
        sumNorm[o] += normAttr.getX(i);
        sumNorm[o + 1] += normAttr.getY(i);
        sumNorm[o + 2] += normAttr.getZ(i);
      }
      if (colAttr) {
        sumCol[o] += colAttr.getX(i);
        sumCol[o + 1] += colAttr.getY(i);
        sumCol[o + 2] += colAttr.getZ(i);
      }
      counts[id] += 1;
    }
    vertRemap[i] = id;
  }

  const newIndices = [];
  for (let t = 0; t < indexAttr.count; t += 3) {
    const a = vertRemap[indexAttr.getX(t)];
    const b = vertRemap[indexAttr.getX(t + 1)];
    const c = vertRemap[indexAttr.getX(t + 2)];
    if (a === b || b === c || c === a) continue;
    newIndices.push(a, b, c);
  }

  if (newIndices.length < 36 || newIndices.length >= indexAttr.count * 0.9) {
    return geo;
  }

  const vCount = counts.length;
  const positions = new Float32Array(vCount * 3);
  const normals = new Float32Array(vCount * 3);
  const colors = colAttr ? new Float32Array(vCount * 3) : null;

  for (let i = 0; i < vCount; i++) {
    const invN = 1 / counts[i];
    const o = i * 3;
    positions[o] = sumPos[o] * invN;
    positions[o + 1] = sumPos[o + 1] * invN;
    positions[o + 2] = sumPos[o + 2] * invN;

    const nx = sumNorm[o];
    const ny = sumNorm[o + 1];
    const nz = sumNorm[o + 2];
    const nLen = Math.hypot(nx, ny, nz);
    if (nLen > 1e-5 && Number.isFinite(nLen)) {
      normals[o] = nx / nLen;
      normals[o + 1] = ny / nLen;
      normals[o + 2] = nz / nLen;
    } else {
      normals[o] = 0;
      normals[o + 1] = 1;
      normals[o + 2] = 0;
    }

    if (colors) {
      colors[o] = sumCol[o] * invN;
      colors[o + 1] = sumCol[o + 1] * invN;
      colors[o + 2] = sumCol[o + 2] * invN;
    }
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  if (colors) out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const idxArr = vCount <= 65535 ? new Uint16Array(newIndices) : new Uint32Array(newIndices);
  out.setIndex(new THREE.BufferAttribute(idxArr, 1));
  out.computeBoundingBox();
  out.computeBoundingSphere();
  geo.dispose();
  return out;
}

function mergeMeshesByMaterial(rootGroup, options = {}) {
  const {
    castShadow = false,
    receiveShadow = false,
    bucketTrafficMaterials = false,
    simplifyTrimOverTris = 0,
  } = options;
  rootGroup.updateMatrixWorld(true);
  const invRoot = rootGroup.matrixWorld.clone().invert();

  // Shared vertex-colored materials for collapsing untextured opaque traffic sub-materials into 3 draw calls!
  // Keyed by side so DoubleSide Sketchfab traffic shells never lose inward faces.
  const trafficBucketMats = new Map();
  const getTrafficBucketMat = (kind, side) => {
    const key = `${kind}:${side}`;
    let m = trafficBucketMats.get(key);
    if (m) return m;
    if (kind === 'lights') {
      m = new THREE.MeshBasicMaterial({
        name: 'traffic_lights_hdr',
        color: 0xffffff,
        vertexColors: true,
        toneMapped: false,
        side,
      });
    } else if (kind === 'metal') {
      m = new THREE.MeshStandardMaterial({
        name: 'traffic_metal_chrome',
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.24,
        metalness: 0.84,
        envMapIntensity: 1.65,
        side,
      });
    } else {
      m = new THREE.MeshStandardMaterial({
        name: 'traffic_trim_matte',
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.78,
        metalness: 0.08,
        envMapIntensity: 0.65,
        side,
      });
    }
    trafficBucketMats.set(key, m);
    return m;
  };

  const resolveBucket = (mat) => {
    if (!bucketTrafficMaterials) {
      return { targetMat: mat, bakeColor: null, isTrimBucket: false };
    }
    const role = mat.userData?.redlineRole || 'general';
    const hasMap = Boolean(
      mat.map || mat.normalMap || mat.roughnessMap || mat.metalnessMap || mat.emissiveMap || mat.aoMap
    );
    if (role === 'paint' || role === 'glass' || hasMap || mat.transparent || mat.alphaTest > 0) {
      return { targetMat: mat, bakeColor: null, isTrimBucket: false };
    }
    const side = mat.side !== undefined ? mat.side : THREE.FrontSide;
    if (role === 'head' || role === 'tail' || role === 'brake') {
      const ei = mat.emissiveIntensity !== undefined ? mat.emissiveIntensity : 1;
      const em = mat.emissive || mat.color;
      return {
        targetMat: getTrafficBucketMat('lights', side),
        bakeColor: [em.r * ei, em.g * ei, em.b * ei],
        isTrimBucket: true,
      };
    }
    if (role === 'metal') {
      const c = mat.color;
      return {
        targetMat: getTrafficBucketMat('metal', side),
        bakeColor: [c.r, c.g, c.b],
        isTrimBucket: true,
      };
    }
    const c = mat.color;
    return {
      targetMat: getTrafficBucketMat('trim', side),
      bakeColor: [c.r, c.g, c.b],
      isTrimBucket: true,
    };
  };

  // Group all visible mesh slices by (possibly bucketed) material instance
  const buckets = new Map();
  const bucketMeta = new Map();
  const sourceGeos = new Set();

  const pushSlice = (mat, geo, toRoot, start, count) => {
    const { targetMat, bakeColor, isTrimBucket } = resolveBucket(mat);
    let list = buckets.get(targetMat);
    if (!list) {
      list = [];
      buckets.set(targetMat, list);
      bucketMeta.set(targetMat, { isTrimBucket });
    }
    list.push({ geo, toRoot, start, count, bakeColor });
  };

  rootGroup.traverse((obj) => {
    if (!obj.isMesh || !obj.visible) return;
    const geo = obj.geometry;
    if (!geo || !geo.attributes || !geo.attributes.position) return;
    sourceGeos.add(geo);

    const toRoot = new THREE.Matrix4().multiplyMatrices(invRoot, obj.matrixWorld);
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];

    if (Array.isArray(obj.material) && geo.groups && geo.groups.length > 0) {
      for (let g = 0; g < geo.groups.length; g++) {
        const grp = geo.groups[g];
        const mat = mats[grp.materialIndex];
        if (!mat || grp.count <= 0) continue;
        pushSlice(mat, geo, toRoot, grp.start, grp.count);
      }
    } else {
      const mat = mats[0];
      if (!mat) return;
      const totalVerts = geo.index ? geo.index.count : geo.attributes.position.count;
      if (totalVerts <= 0) return;
      pushSlice(mat, geo, toRoot, 0, totalVerts);
    }
  });

  if (buckets.size === 0) return [];

  const mergedMeshes = [];
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const normalMat = new THREE.Matrix3();

  for (const [mat, entries] of buckets.entries()) {
    const meta = bucketMeta.get(mat);
    let totalUniqueVerts = 0;
    let totalIndices = 0;
    let anyUv = false;
    let anyUv1 = false;
    let anyColor = Boolean(mat.vertexColors);
    const wantUv1 = Boolean(mat.aoMap || mat.lightMap);
    const wantColor = Boolean(mat.vertexColors);

    const prepared = [];
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const triCount = Math.floor(e.count / 3) * 3;
      if (triCount <= 0) continue;
      const geo = e.geo;
      const posAttr = geo.attributes.position;
      const indexAttr = geo.index;

      if (!meta.isTrimBucket) {
        if (geo.attributes.uv) anyUv = true;
        if (wantUv1 && geo.attributes.uv1) anyUv1 = true;
      }
      if (wantColor && (geo.attributes.color || e.bakeColor)) anyColor = true;

      let remap = null;
      let uniqueList = null;
      let uniqueCount = 0;
      if (indexAttr) {
        if (e.start === 0 && triCount === indexAttr.count) {
          uniqueCount = posAttr.count;
        } else {
          remap = new Int32Array(posAttr.count);
          remap.fill(-1);
          uniqueList = [];
          const triEnd = e.start + triCount;
          for (let t = e.start; t < triEnd; t++) {
            const vi = indexAttr.getX(t);
            if (remap[vi] === -1) {
              remap[vi] = uniqueList.length;
              uniqueList.push(vi);
            }
          }
          uniqueCount = uniqueList.length;
        }
      } else {
        uniqueCount = triCount;
      }

      prepared.push({ ...e, triCount, remap, uniqueList, uniqueCount });
      totalUniqueVerts += uniqueCount;
      totalIndices += triCount;
    }

    if (totalIndices === 0 || totalUniqueVerts === 0) continue;

    const positions = new Float32Array(totalUniqueVerts * 3);
    const normals = new Float32Array(totalUniqueVerts * 3);
    const uvs = anyUv ? new Float32Array(totalUniqueVerts * 2) : null;
    const uv1s = anyUv1 ? new Float32Array(totalUniqueVerts * 2) : null;
    const colors = anyColor ? new Float32Array(totalUniqueVerts * 3) : null;
    const indices =
      totalUniqueVerts <= 65535
        ? new Uint16Array(totalIndices)
        : new Uint32Array(totalIndices);

    let writeVert = 0;
    let writeIdx = 0;

    for (let i = 0; i < prepared.length; i++) {
      const { geo, toRoot, start, triCount, bakeColor, remap, uniqueList, uniqueCount } = prepared[i];
      const posAttr = geo.attributes.position;
      if (!geo.attributes.normal) {
        geo.computeVertexNormals();
      }
      const normAttr = geo.attributes.normal;
      const uvAttr = anyUv ? geo.attributes.uv : null;
      const uv1Attr = anyUv1 ? (geo.attributes.uv1 || geo.attributes.uv) : null;
      const colAttr = anyColor ? geo.attributes.color : null;
      const indexAttr = geo.index;

      normalMat.getNormalMatrix(toRoot);
      const flipWinding = toRoot.determinant() < 0;
      const baseVert = writeVert;
      const br = bakeColor ? bakeColor[0] : 1;
      const bg = bakeColor ? bakeColor[1] : 1;
      const bb = bakeColor ? bakeColor[2] : 1;

      const copyVertex = (srcIdx) => {
        const pOff = writeVert * 3;
        v.fromBufferAttribute(posAttr, srcIdx).applyMatrix4(toRoot);
        positions[pOff] = v.x;
        positions[pOff + 1] = v.y;
        positions[pOff + 2] = v.z;

        if (normAttr) {
          n.fromBufferAttribute(normAttr, srcIdx).applyMatrix3(normalMat);
          const nl = n.length();
          if (nl > 1e-5 && Number.isFinite(nl)) {
            n.multiplyScalar(1 / nl);
          } else {
            n.set(0, 1, 0); // Degenerate source normal -> safe fallback (prevents NaN lighting pixels)
          }
          normals[pOff] = n.x;
          normals[pOff + 1] = n.y;
          normals[pOff + 2] = n.z;
        } else {
          normals[pOff + 1] = 1;
        }

        if (uvs && uvAttr) {
          const uOff = writeVert * 2;
          uvs[uOff] = uvAttr.getX(srcIdx);
          uvs[uOff + 1] = uvAttr.getY(srcIdx);
        }
        if (uv1s && uv1Attr) {
          const uOff = writeVert * 2;
          uv1s[uOff] = uv1Attr.getX(srcIdx);
          uv1s[uOff + 1] = uv1Attr.getY(srcIdx);
        }
        if (colors) {
          if (colAttr) {
            colors[pOff] = colAttr.getX(srcIdx) * br;
            colors[pOff + 1] = colAttr.getY(srcIdx) * bg;
            colors[pOff + 2] = colAttr.getZ(srcIdx) * bb;
          } else {
            colors[pOff] = br;
            colors[pOff + 1] = bg;
            colors[pOff + 2] = bb;
          }
        }
        writeVert++;
      };

      const triEnd = start + triCount;
      if (indexAttr) {
        if (uniqueList) {
          for (let u = 0; u < uniqueList.length; u++) copyVertex(uniqueList[u]);
          for (let t = start; t < triEnd; t += 3) {
            indices[writeIdx++] = baseVert + remap[indexAttr.getX(t)];
            indices[writeIdx++] = baseVert + remap[indexAttr.getX(t + (flipWinding ? 2 : 1))];
            indices[writeIdx++] = baseVert + remap[indexAttr.getX(t + (flipWinding ? 1 : 2))];
          }
        } else {
          for (let vi = 0; vi < uniqueCount; vi++) copyVertex(vi);
          for (let t = start; t < triEnd; t += 3) {
            indices[writeIdx++] = baseVert + indexAttr.getX(t);
            indices[writeIdx++] = baseVert + indexAttr.getX(t + (flipWinding ? 2 : 1));
            indices[writeIdx++] = baseVert + indexAttr.getX(t + (flipWinding ? 1 : 2));
          }
        }
      } else {
        for (let t = start; t < triEnd; t++) copyVertex(t);
        for (let k = 0; k < triCount; k += 3) {
          indices[writeIdx++] = baseVert + k;
          indices[writeIdx++] = baseVert + k + (flipWinding ? 2 : 1);
          indices[writeIdx++] = baseVert + k + (flipWinding ? 1 : 2);
        }
      }
    }

    let mergedGeo = new THREE.BufferGeometry();
    mergedGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    mergedGeo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    if (uvs) mergedGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    if (uv1s) mergedGeo.setAttribute('uv1', new THREE.BufferAttribute(uv1s, 2));
    if (colors) mergedGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    mergedGeo.setIndex(new THREE.BufferAttribute(indices, 1));
    mergedGeo.computeBoundingBox();
    mergedGeo.computeBoundingSphere();

    // Trim over-tessellated untextured traffic tire/plastic/light buckets (e.g. 138k-tri SUV!) while leaving body paint & glass untouched
    if (simplifyTrimOverTris > 0 && meta.isTrimBucket && totalIndices / 3 > simplifyTrimOverTris) {
      mergedGeo = simplifyIndexedGeometryByCell(mergedGeo, 0.022);
    }

    const mesh = new THREE.Mesh(mergedGeo, mat);
    mesh.name = mat.name ? `merged_${mat.name}` : 'merged_mesh';
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    mergedMeshes.push(mesh);
  }

  // Replace deeply-nested source hierarchy with flat merged meshes & free source buffers
  while (rootGroup.children.length > 0) {
    rootGroup.remove(rootGroup.children[0]);
  }
  for (const geo of sourceGeos) {
    geo.dispose();
  }
  for (let i = 0; i < mergedMeshes.length; i++) {
    rootGroup.add(mergedMeshes[i]);
  }
  return mergedMeshes;
}

let cachedShadowProxyMat = null;
function createCarShadowProxyMesh(dims) {
  if (!cachedShadowProxyMat) {
    cachedShadowProxyMat = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: false,
    });
  }
  const w = Math.max(1.4, (dims ? dims.x : 1.95) * 0.90);
  const h = Math.max(1.05, dims ? dims.y : 1.35);
  const l = Math.max(3.6, (dims ? dims.z : 4.55) * 0.94);

  const lowH = h * 0.44;
  const lowY0 = 0.20;
  const cabW = w * 0.78;
  const cabH = h * 0.36;
  const cabL = l * 0.50;
  const cabZ = l * 0.04;

  // Build 1 single 24-triangle indexed car silhouette (lower chassis + upper cabin)
  const positions = new Float32Array([
    // Box 0: lower body
    -w * 0.5, lowY0, -l * 0.5,
     w * 0.5, lowY0, -l * 0.5,
     w * 0.5, lowY0 + lowH, -l * 0.5,
    -w * 0.5, lowY0 + lowH, -l * 0.5,
    -w * 0.5, lowY0,  l * 0.5,
     w * 0.5, lowY0,  l * 0.5,
     w * 0.5, lowY0 + lowH,  l * 0.5,
    -w * 0.5, lowY0 + lowH,  l * 0.5,
    // Box 1: cabin greenhouse
    -cabW * 0.5, lowY0 + lowH - 0.04, cabZ - cabL * 0.5,
     cabW * 0.5, lowY0 + lowH - 0.04, cabZ - cabL * 0.5,
     cabW * 0.5, lowY0 + lowH + cabH, cabZ - cabL * 0.42,
    -cabW * 0.5, lowY0 + lowH + cabH, cabZ - cabL * 0.42,
    -cabW * 0.5, lowY0 + lowH - 0.04, cabZ + cabL * 0.5,
     cabW * 0.5, lowY0 + lowH - 0.04, cabZ + cabL * 0.5,
     cabW * 0.5, lowY0 + lowH + cabH, cabZ + cabL * 0.42,
    -cabW * 0.5, lowY0 + lowH + cabH, cabZ + cabL * 0.42,
  ]);
  const boxTris = [
    0, 2, 1, 0, 3, 2, // front
    4, 5, 6, 4, 6, 7, // back
    0, 4, 7, 0, 7, 3, // left
    1, 2, 6, 1, 6, 5, // right
    3, 7, 6, 3, 6, 2, // top
    0, 1, 5, 0, 5, 4, // bottom
  ];
  const indices = new Uint16Array(boxTris.length * 2);
  for (let i = 0; i < boxTris.length; i++) {
    indices[i] = boxTris[i];
    indices[boxTris.length + i] = boxTris[i] + 8;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const proxy = new THREE.Mesh(geo, cachedShadowProxyMat);
  proxy.name = 'car_shadow_proxy';
  proxy.castShadow = true;
  proxy.receiveShadow = false;
  return proxy;
}

function rigPlayerWheels(container, config) {
  container.updateMatrixWorld(true);
  const invContainer = container.matrixWorld.clone().invert();

  const wheelPattern = config.wheelNodeMatch || /wheel|tire|tyre|rim/i;
  const excludePattern = /steering|steeringbox|steer_stitch|sw_wheel|volante|int_steer|led_steer|btn_stter|caliper|calliper|brake_?light|brakeline|brakepedal|subframe|coilover|spoiler|wing|mirror|body|door|hood|exhaust|seat|dash/i;

  const cornerParts = { FL: [], FR: [], RL: [], RR: [] };
  const candidateMeshes = [];

  container.traverse((obj) => {
    if (!obj.isMesh || !obj.visible) return;
    // Check object + ancestors up to 3 levels for wheel naming
    let nameChain = obj.name || '';
    let p = obj.parent;
    for (let depth = 0; depth < 3 && p && p !== container; depth++) {
      nameChain += ` ${p.name || ''}`;
      p = p.parent;
    }
    const matNames = (Array.isArray(obj.material) ? obj.material : [obj.material])
      .map((m) => (m && m.name ? m.name : ''))
      .join(' ');
    const full = `${nameChain} ${matNames}`;
    if (excludePattern.test(full)) return;
    if (wheelPattern.test(full)) {
      candidateMeshes.push({ obj, full });
    }
  });

  for (let i = 0; i < candidateMeshes.length; i++) {
    const { obj: mesh, full } = candidateMeshes[i];
    const info = computeMeshCenterInSpace(mesh, invContainer);
    if (!info) continue;
    const { center, size, box } = info;

    const isWheelFragment = /Wheel1A|3DWheel|w3DWheel|TC-III|EXT_Wheel_Lip|tciiicenter|rim\.001|EXT_RIM|EXT_TYRE|M_Rim_Main|M_Tire_Max|M_RimBadge|M4xNME_wheels_enkeif|Scene_-_Root\.002|WHEEL_[LR][FR]|rims|spoke/i.test(full);
    // Single-wheel or fragmented wheel sub-part bounding check
    const isSingleWheel =
      size.x < 0.78 &&
      size.y < 1.02 &&
      size.z < 1.02 &&
      (isWheelFragment || (size.y > 0.22 && size.z > 0.22)) &&
      Math.abs(center.x) > 0.46 &&
      Math.abs(center.z) > 0.65 &&
      center.y < 0.82;

    if (isSingleWheel) {
      const key = `${center.z < 0 ? 'F' : 'R'}${center.x < 0 ? 'L' : 'R'}`;
      cornerParts[key].push({ mesh, box, inCarSpace: false });
    } else if ((size.x > 1.1 || size.z > 1.3) && center.y < 0.68) {
      // Merged multi-wheel mesh — cleanly split triangles into FL/FR/RL/RR!
      splitMergedWheelIntoCorners(mesh, invContainer, cornerParts);
    }
  }

  // Temporary root aligned with container space so spinGroup.attach preserves exact world/car transforms
  const tempRoot = new THREE.Group();
  tempRoot.updateMatrixWorld(true);

  const wheelProtos = [];
  const keys = ['FL', 'FR', 'RL', 'RR'];
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    const parts = cornerParts[key];
    if (parts.length === 0) continue;

    // Compute exact wheel hub center from union bounding box
    const union = new THREE.Box3();
    for (let j = 0; j < parts.length; j++) {
      union.union(parts[j].box);
    }
    const hub = union.getCenter(new THREE.Vector3());

    const pivot = new THREE.Group();
    pivot.position.copy(hub);
    const spinGroup = new THREE.Group();
    pivot.add(spinGroup);
    tempRoot.add(pivot);
    tempRoot.updateMatrixWorld(true);

    for (let j = 0; j < parts.length; j++) {
      const part = parts[j];
      if (part.inCarSpace) {
        part.mesh.geometry.translate(-hub.x, -hub.y, -hub.z);
        spinGroup.add(part.mesh);
      } else {
        spinGroup.attach(part.mesh);
      }
    }

    // Merge all wheel fragments per corner by material (e.g. 141 Elantra fragments -> 1 mesh per wheel!)
    const mergedWheelMeshes = mergeMeshesByMaterial(spinGroup, {
      castShadow: true,
      receiveShadow: true,
    });

    wheelProtos.push({
      key,
      hub,
      isFront: key === 'FL' || key === 'FR',
      meshes: mergedWheelMeshes.map((m) => ({ geometry: m.geometry, material: m.material })),
    });
  }

  return wheelProtos;
}

// ============================================================================
// Interior Steering Wheel Rigging (tilted steering column axis for Driver POV!)
// ============================================================================
function rigSteeringWheel(container, config) {
  if (!config.steerWheelMatch) return null;

  container.updateMatrixWorld(true);
  const invContainer = container.matrixWorld.clone().invert();
  const pattern = config.steerWheelMatch;
  const matched = [];
  const union = new THREE.Box3();

  container.traverse((obj) => {
    if (!obj.isMesh || !obj.visible) return;
    let nameChain = obj.name || '';
    let p = obj.parent;
    for (let d = 0; d < 4 && p && p !== container; d++) {
      nameChain += ` ${p.name || ''}`;
      p = p.parent;
    }
    const matNames = (Array.isArray(obj.material) ? obj.material : [obj.material])
      .map((m) => (m && m.name ? m.name : ''))
      .join(' ');
    const full = `${nameChain} ${matNames}`;
    if (!pattern.test(full)) return;

    const info = computeMeshCenterInSpace(obj, invContainer);
    if (!info) return;
    // Sanity guard: steering wheel must be compact and inside cabin coordinates
    if (info.size.x > 0.65 || info.size.y > 0.65 || info.size.z > 0.55) return;
    matched.push(obj);
    union.union(info.box);
  });

  if (matched.length === 0 || union.isEmpty()) return null;

  const pivotPos = union.getCenter(new THREE.Vector3());
  if (Array.isArray(config.steerPivotOffset)) {
    pivotPos.x += config.steerPivotOffset[0] || 0;
    pivotPos.y += config.steerPivotOffset[1] || 0;
    pivotPos.z += config.steerPivotOffset[2] || 0;
  }
  const tilt = config.steerTilt !== undefined ? config.steerTilt : 0.34;

  const tempRoot = new THREE.Group();
  const swPivot = new THREE.Group();
  swPivot.position.copy(pivotPos);
  // Tilt column axis (+Z toward driver) upward by `tilt` radians so local Z aligns with the steering shaft
  swPivot.rotation.x = -tilt;
  const swSpin = new THREE.Group();
  swPivot.add(swSpin);
  tempRoot.add(swPivot);
  tempRoot.updateMatrixWorld(true);

  for (let i = 0; i < matched.length; i++) {
    swSpin.attach(matched[i]);
  }

  const mergedMeshes = mergeMeshesByMaterial(swSpin, {
    castShadow: false,
    receiveShadow: true,
  });
  if (mergedMeshes.length === 0) return null;

  const localBox = new THREE.Box3();
  for (let i = 0; i < mergedMeshes.length; i++) {
    const g = mergedMeshes[i].geometry;
    if (g && g.boundingBox) localBox.union(g.boundingBox);
  }
  const halfSpanX = localBox.isEmpty() ? 0.175 : Math.max(Math.abs(localBox.min.x), Math.abs(localBox.max.x));
  const rimRadius = Math.max(0.12, Math.min(0.168, halfSpanX - 0.021));

  return {
    pivotPos,
    tilt,
    rimRadius,
    meshes: mergedMeshes.map((m) => ({ geometry: m.geometry, material: m.material })),
  };
}

// ============================================================================
// Exhaust Flames, Headlight Beams, Ground Glow & Shadow Attachment
// ============================================================================

function buildPlayerRigShell(config, glowTexWarm, glowTexRed) {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // Soft feathered multi-layer contact AO shadow (no hard rectangular box!)
  const shadowMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(config.shadowScale[0], config.shadowScale[1]),
    new THREE.MeshBasicMaterial({
      map: getFeatheredShadowTexture(),
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    })
  );
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.018;
  root.add(shadowMesh);

  // Headlight glow sprites (positioned strictly on front headlight lenses, sized realistically)
  const [hlX, hlY, hlZ] = config.headlightPos;
  const hlSpriteMat = new THREE.SpriteMaterial({
    map: glowTexWarm,
    color: config.headlightGlowHex || 0xe6f8ff,
    transparent: true,
    opacity: 0.62,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const hlSpriteL = new THREE.Sprite(hlSpriteMat);
  hlSpriteL.position.set(-hlX, hlY, hlZ - 0.12);
  hlSpriteL.scale.set(0.58, 0.32, 1);
  bodyGroup.add(hlSpriteL);

  const hlSpriteR = new THREE.Sprite(hlSpriteMat);
  hlSpriteR.position.set(hlX, hlY, hlZ - 0.12);
  hlSpriteR.scale.set(0.58, 0.32, 1);
  bodyGroup.add(hlSpriteR);

  // Dual-cone forward-only road headlight projection beam anchored at front bumper (scales strictly forward into -Z!)
  const noseZ = (config.targetLength || 4.6) * 0.5 + 0.08;
  const beamMat = new THREE.MeshBasicMaterial({
    map: getDualHeadlightBeamTexture(),
    color: 0xd8f3ff,
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const beamGeo = new THREE.PlaneGeometry(5.6, 28);
  beamGeo.translate(0, 14, 0);
  const headlightBeam = new THREE.Mesh(beamGeo, beamMat);
  headlightBeam.rotation.x = -Math.PI / 2;
  headlightBeam.position.set(0, 0.032, -noseZ);
  root.add(headlightBeam);

  // Real forward-focused headlight SpotLight on Desktop (skipped on Mobile where additive beam cones keep 60 FPS!)
  let headlightSpot;
  if (PERF.useHeadlightSpotLight) {
    headlightSpot = new THREE.SpotLight(0xe6f6ff, 60, 76, Math.PI * 0.16, 0.52, 1.3);
    headlightSpot.position.set(0, 0.68, -(noseZ + 0.16));
    headlightSpot.target.position.set(0, 0.0, -34);
    root.add(headlightSpot);
    root.add(headlightSpot.target);
  } else {
    headlightSpot = { intensity: 0, distance: 0, angle: 0, penumbra: 0, color: new THREE.Color(0xe6f6ff) };
  }

  // Taillight glow sprites & crimson asphalt reflection pool (tight & refined so optical UnrealBloom shines!)
  const [tlX, tlY, tlZ] = config.taillightPos;
  const tailGlowMat = new THREE.SpriteMaterial({
    map: glowTexRed,
    color: 0xff1832,
    transparent: true,
    opacity: 0.28,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const tailSpriteL = new THREE.Sprite(tailGlowMat);
  tailSpriteL.position.set(-tlX, tlY, tlZ + 0.07);
  tailSpriteL.scale.set(0.64, 0.30, 1);
  bodyGroup.add(tailSpriteL);

  const tailSpriteR = new THREE.Sprite(tailGlowMat);
  tailSpriteR.position.set(tlX, tlY, tlZ + 0.07);
  tailSpriteR.scale.set(0.64, 0.30, 1);
  bodyGroup.add(tailSpriteR);

  const rearGroundMat = new THREE.MeshBasicMaterial({
    map: glowTexRed,
    color: 0xff1630,
    transparent: true,
    opacity: 0.13,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const rearGroundGlow = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 3.1), rearGroundMat);
  rearGroundGlow.rotation.x = -Math.PI / 2;
  rearGroundGlow.position.set(0, 0.028, 3.25);
  root.add(rearGroundGlow);

  // Dual-layer volumetric exhaust shift/overrun flames tailored per car (supports 1 or 2 pipes!)
  const offsets = Array.isArray(config.exhaustOffsets) && config.exhaustOffsets.length > 0
    ? config.exhaustOffsets
    : [-0.36, 0.36];
  const singlePipe = offsets.length === 1;
  const exL = offsets[0];
  const exR = singlePipe ? offsets[0] : offsets[1];

  const isBlueFlame = config.flameStyle === 'r34' || config.flameStyle === 'supra' || config.flameStyle === 'm4csl';
  const isRaceFlame = config.flameStyle === 'm4gt3' || config.flameStyle === 'r8' || config.flameStyle === 'amggt';
  const outerFlameHex =
    config.flameStyle === 'm4csl'
      ? 0x62e2ff // Blistering 500 km/h plasma-cyan hyper-flame!
      : isBlueFlame
        ? 0x48c2ff // Iconic JDM blue titanium cannon flame (R34 / Supra 2JZ)
        : isRaceFlame
          ? 0xff7018 // Fierce GT3 / V10 / AMG Black Series anti-lag fire
          : 0xff8c2e; // Ateca TSI DSG pop flame
  const coreFlameHex = isBlueFlame ? 0xe8fbff : 0xfff0c2;

  const outerMat = new THREE.MeshBasicMaterial({
    color: outerFlameHex,
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const coreMat = new THREE.MeshBasicMaterial({
    color: coreFlameHex,
    transparent: true,
    opacity: 0.96,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const outerLen = config.flameStyle === 'm4csl' ? 1.06 : isBlueFlame ? 0.94 : isRaceFlame ? 0.88 : 0.56;
  const outerRad = config.flameStyle === 'm4csl' ? 0.135 : isBlueFlame ? 0.125 : isRaceFlame ? 0.115 : 0.092;
  const outerGeo = new THREE.ConeGeometry(outerRad, outerLen, 10);
  outerGeo.rotateX(Math.PI / 2);
  const innerGeo = new THREE.ConeGeometry(outerRad * 0.56, outerLen * 0.68, 8);
  innerGeo.rotateX(Math.PI / 2);

  const flameL = new THREE.Group();
  flameL.position.set(exL, config.exhaustY, config.exhaustZ + outerLen * 0.48);
  flameL.add(new THREE.Mesh(outerGeo, outerMat), new THREE.Mesh(innerGeo, coreMat));
  flameL.visible = false;
  bodyGroup.add(flameL);

  const flameR = new THREE.Group();
  flameR.position.set(exR, config.exhaustY, config.exhaustZ + outerLen * 0.48);
  if (!singlePipe) {
    flameR.add(new THREE.Mesh(outerGeo, outerMat), new THREE.Mesh(innerGeo, coreMat));
  }
  flameR.visible = false;
  bodyGroup.add(flameR);

  // Dummy fallback materials for unified scene.js light control
  const brakeLightMat = new THREE.MeshBasicMaterial({ color: 0x520814 });
  const headlightMat = new THREE.MeshBasicMaterial({ color: 0xeaf8ff });

  return {
    root,
    bodyGroup,
    brakeLightMat,
    headlightMat,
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
    flameL,
    flameR,
  };
}

// Hide baked original license plate meshes in GLB models before merging so Egyptian plates mount cleanly
function hideExistingPlateMeshes(container, config) {
  if (!config || !config.hidePlateMatch) return;
  const pattern = config.hidePlateMatch;
  container.traverse((obj) => {
    if (!obj.isMesh) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const mNames = mats.map((m) => (m && m.name ? m.name : '')).join(' ');
    if (pattern.test(obj.name || '') || pattern.test(mNames)) {
      obj.visible = false;
    }
  });
}

// ============================================================================
// Public Loaders: Cached Merged Player Prototypes, Remote Car Rigs & Traffic Pool
// ============================================================================

const playerPrototypeCache = new Map();

export function loadPlayerCarPrototype(carId) {
  const config = PLAYER_MODEL_CONFIGS[carId];
  if (!config) return Promise.resolve(null);
  if (playerPrototypeCache.has(carId)) {
    return playerPrototypeCache.get(carId);
  }

  const promise = (async () => {
    const loader = getLoader();
    const gltf = await loader.loadAsync(config.url);
    const rawScene = gltf.scene;
    if (!rawScene) return null;

    const { container, dims } = normalizeModelTransform(rawScene, config);
    hideExistingPlateMeshes(container, config);
    if (carId === 'm4csl') {
      upgradeM4CSLInteriorMaterials(container);
    } else if (carId === 'r8') {
      upgradeR8InteriorMaterials(container);
    }
    const useMeshShadow = PERF.useShadows && !PERF.useShadowProxy;
    const { headlightMats, taillightMats, brakeLightMats, glassMats } = enhanceCarMaterials(container, config, {
      isPlayer: true,
      castShadow: useMeshShadow,
      receiveShadow: useMeshShadow,
    });

    // Rig & merge all 4 wheels + interior steering wheel FIRST, then merge remaining static body meshes by material!
    const wheelProtos = rigPlayerWheels(container, config);
    const steeringWheelProto = rigSteeringWheel(container, config);
    const mergedBodyMeshes = mergeMeshesByMaterial(container, {
      castShadow: useMeshShadow,
      receiveShadow: useMeshShadow,
    });

    return {
      carId,
      config,
      dims,
      bodyMeshes: mergedBodyMeshes.map((m) => ({ geometry: m.geometry, material: m.material })),
      wheelProtos,
      steeringWheelProto,
      headlightMats,
      taillightMats,
      brakeLightMats,
      glassMats,
    };
  })().catch((err) => {
    playerPrototypeCache.delete(carId);
    throw err;
  });

  playerPrototypeCache.set(carId, promise);
  return promise;
}

export async function loadPlayerCarGLB(carId, glowTexWarm, glowTexRed) {
  const proto = await loadPlayerCarPrototype(carId);
  if (!proto) return null;

  const rig = buildPlayerRigShell(proto.config, glowTexWarm, glowTexRed);

  const useMeshShadow = PERF.useShadows && !PERF.useShadowProxy;
  for (let i = 0; i < proto.bodyMeshes.length; i++) {
    const entry = proto.bodyMeshes[i];
    const mesh = new THREE.Mesh(entry.geometry, entry.material);
    mesh.castShadow = useMeshShadow;
    mesh.receiveShadow = useMeshShadow;
    rig.bodyGroup.add(mesh);
  }

  // Mobile 1-draw-call silhouette shadow hull: casts crisp dynamic shadow onto asphalt without transforming 250k GLB tris!
  if (PERF.useShadows && PERF.useShadowProxy) {
    rig.bodyGroup.add(createCarShadowProxyMesh(proto.dims));
  }

  // Mount blank Egyptian front & rear license plates on the car body
  const licensePlates = attachCarLicensePlates(rig.bodyGroup, proto.config.plates, {
    castShadow: false,
    receiveShadow: useMeshShadow,
  });

  // Rigged interior steering wheel + 3D driver hands & forearms (rotates with steerAngle in Driver POV!)
  let steeringWheelSpin = null;
  let driverHands = null;
  if (proto.steeringWheelProto) {
    const swp = proto.steeringWheelProto;
    const swPivot = new THREE.Group();
    swPivot.position.copy(swp.pivotPos);
    swPivot.rotation.x = -swp.tilt;
    steeringWheelSpin = new THREE.Group();
    if (carId === 'r8') {
      // Replace the choppy 666-tri GLB steering wheel with our silky-smooth high-poly 2019 Audi R8 V10 Performance wheel!
      steeringWheelSpin.add(buildHighPolyR8SteeringWheel());
    } else {
      for (let i = 0; i < swp.meshes.length; i++) {
        const m = new THREE.Mesh(swp.meshes[i].geometry, swp.meshes[i].material);
        m.castShadow = false;
        m.receiveShadow = useMeshShadow;
        steeringWheelSpin.add(m);
      }
      attachSteeringWheelExtras(carId, steeringWheelSpin);
    }
    swPivot.add(steeringWheelSpin);
    rig.bodyGroup.add(swPivot);

    driverHands = attachDriverHandsRig(rig.bodyGroup, swPivot, steeringWheelSpin, {
      carId,
      rimRadius: carId === 'm4csl' ? 0.156 : carId === 'r8' ? 0.156 : (swp.rimRadius || 0.152),
      tubeRadius: carId === 'm4gt3' ? 0.016 : 0.0185,
    });
  }

  // Live digital cockpit displays (BMW Curved Display for M4 CSL, Audi Virtual Cockpit for R8 V10 Performance)
  const cockpitDisplay =
    carId === 'm4csl'
      ? attachM4CSLCurvedDisplay(rig.bodyGroup)
      : carId === 'r8'
        ? attachR8VirtualCockpit(rig.bodyGroup)
        : null;

  const steerPivots = [];
  const spinMeshes = [];
  for (let i = 0; i < proto.wheelProtos.length; i++) {
    const wp = proto.wheelProtos[i];
    const pivot = new THREE.Group();
    pivot.position.copy(wp.hub);
    const spinGroup = new THREE.Group();
    for (let j = 0; j < wp.meshes.length; j++) {
      const wm = new THREE.Mesh(wp.meshes[j].geometry, wp.meshes[j].material);
      wm.castShadow = useMeshShadow;
      wm.receiveShadow = useMeshShadow;
      spinGroup.add(wm);
    }
    pivot.add(spinGroup);
    rig.root.add(pivot);
    spinMeshes.push(spinGroup);
    if (wp.isFront) steerPivots.push(pivot);
  }

  return {
    ...rig,
    licensePlates,
    steerPivots,
    spinMeshes,
    steeringWheelSpin,
    driverHands,
    cockpitDisplay,
    driverEye: proto.config.driverEye || [-0.36, 1.04, 0.08],
    headlightMats: proto.headlightMats,
    taillightMats: proto.taillightMats,
    brakeLightMats: proto.brakeLightMats,
    glassMats: proto.glassMats || [],
    dims: proto.dims,
    isGLB: true,
  };
}

// Convert a heavy MeshPhysicalMaterial prototype material into a fast MeshStandardMaterial
// for remote multiplayer cars (shares GPU textures, avoids clearcoat/specular shader bloat,
// and keeps opaque meshes opaque unless closely overlapping the local car!).
function createLightweightRemoteMaterial(srcMat) {
  const role = srcMat.userData?.redlineRole || 'general';
  const mat = new THREE.MeshStandardMaterial({
    name: srcMat.name,
    color: srcMat.color ? srcMat.color.clone() : new THREE.Color(0xffffff),
    map: srcMat.map || null,
    normalMap: srcMat.normalMap || null,
    normalScale: srcMat.normalScale ? srcMat.normalScale.clone() : new THREE.Vector2(1, 1),
    roughnessMap: srcMat.roughnessMap || null,
    metalnessMap: srcMat.metalnessMap || null,
    aoMap: srcMat.aoMap || null,
    aoMapIntensity: srcMat.aoMapIntensity !== undefined ? srcMat.aoMapIntensity : 1,
    emissive: srcMat.emissive ? srcMat.emissive.clone() : new THREE.Color(0x000000),
    emissiveMap: srcMat.emissiveMap || null,
    emissiveIntensity: srcMat.emissiveIntensity !== undefined ? srcMat.emissiveIntensity : 1,
    metalness: srcMat.metalness !== undefined ? srcMat.metalness : 0.4,
    roughness: srcMat.roughness !== undefined ? srcMat.roughness : 0.35,
    envMapIntensity: srcMat.envMapIntensity !== undefined ? srcMat.envMapIntensity : 1.0,
    transparent: Boolean(srcMat.transparent),
    opacity: srcMat.opacity !== undefined ? srcMat.opacity : 1,
    side: srcMat.side !== undefined ? srcMat.side : THREE.FrontSide,
    alphaTest: srcMat.alphaTest || 0,
    depthWrite: srcMat.depthWrite !== undefined ? srcMat.depthWrite : true,
    toneMapped: srcMat.toneMapped !== undefined ? srcMat.toneMapped : true,
    vertexColors: Boolean(srcMat.vertexColors),
  });
  mat.userData.redlineRole = role;
  return mat;
}

// Instantiate an ultra-lightweight remote multiplayer car rig sharing the cached merged prototype
// (0 duplicate GLB loads, 0 duplicate GPU textures, 0 SpotLights, ~25 deduplicated materials!)
export async function loadRemoteCarRig(carId, glowTexWarm, glowTexRed) {
  const proto = await loadPlayerCarPrototype(carId);
  if (!proto) return null;

  const { config } = proto;
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const ownedMaterials = [];
  const ownedGeometries = [];
  const remoteMatMap = new Map();
  const ghostMaterials = [];
  const brakeLightMats = [];
  const taillightMats = [];

  const getRemoteMat = (protoMat) => {
    if (remoteMatMap.has(protoMat)) return remoteMatMap.get(protoMat);
    const rMat = createLightweightRemoteMaterial(protoMat);
    remoteMatMap.set(protoMat, rMat);
    ownedMaterials.push(rMat);
    ghostMaterials.push({
      mat: rMat,
      baseTransparent: rMat.transparent,
      baseOpacity: rMat.opacity,
      baseDepthWrite: rMat.depthWrite,
    });
    const role = rMat.userData.redlineRole;
    if (role === 'brake') brakeLightMats.push(rMat);
    if (role === 'tail' || role === 'brake') taillightMats.push(rMat);
    return rMat;
  };

  // Soft feathered ground contact AO shadow
  const shadowGeo = new THREE.PlaneGeometry(config.shadowScale[0], config.shadowScale[1]);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: getFeatheredShadowTexture(),
    transparent: true,
    opacity: 0.86,
    depthWrite: false,
  });
  ownedGeometries.push(shadowGeo);
  ownedMaterials.push(shadowMat);
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.018;
  root.add(shadowMesh);

  // Subtle headlight & taillight optical glow sprites (zero dynamic SpotLights!)
  const [hlX, hlY, hlZ] = config.headlightPos;
  const hlSpriteMat = new THREE.SpriteMaterial({
    map: glowTexWarm,
    color: config.headlightGlowHex || 0xe6f8ff,
    transparent: true,
    opacity: 0.62,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  ownedMaterials.push(hlSpriteMat);
  const hlSpriteL = new THREE.Sprite(hlSpriteMat);
  hlSpriteL.position.set(-hlX, hlY, hlZ - 0.08);
  hlSpriteL.scale.set(0.84, 0.45, 1);
  bodyGroup.add(hlSpriteL);
  const hlSpriteR = new THREE.Sprite(hlSpriteMat);
  hlSpriteR.position.set(hlX, hlY, hlZ - 0.08);
  hlSpriteR.scale.set(0.84, 0.45, 1);
  bodyGroup.add(hlSpriteR);

  const [tlX, tlY, tlZ] = config.taillightPos;
  const tailGlowMat = new THREE.SpriteMaterial({
    map: glowTexRed,
    color: 0xff1832,
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  ownedMaterials.push(tailGlowMat);
  const tailSpriteL = new THREE.Sprite(tailGlowMat);
  tailSpriteL.position.set(-tlX, tlY, tlZ + 0.07);
  tailSpriteL.scale.set(0.66, 0.32, 1);
  bodyGroup.add(tailSpriteL);
  const tailSpriteR = new THREE.Sprite(tailGlowMat);
  tailSpriteR.position.set(tlX, tlY, tlZ + 0.07);
  tailSpriteR.scale.set(0.66, 0.32, 1);
  bodyGroup.add(tailSpriteR);

  // Merged static body meshes (sharing cached BufferGeometries & textures)
  for (let i = 0; i < proto.bodyMeshes.length; i++) {
    const entry = proto.bodyMeshes[i];
    const mesh = new THREE.Mesh(entry.geometry, getRemoteMat(entry.material));
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    bodyGroup.add(mesh);
  }

  // Mount blank Egyptian front & rear license plates on remote multiplayer cars
  const licensePlates = attachCarLicensePlates(bodyGroup, config.plates, {
    castShadow: false,
    receiveShadow: false,
    ownedMaterials,
    ownedGeometries,
    ghostMaterials,
  });

  // Include interior steering wheel statically on remote rigs as well
  if (proto.steeringWheelProto) {
    const swp = proto.steeringWheelProto;
    const swPivot = new THREE.Group();
    swPivot.position.copy(swp.pivotPos);
    swPivot.rotation.x = -swp.tilt;
    for (let i = 0; i < swp.meshes.length; i++) {
      const mesh = new THREE.Mesh(swp.meshes[i].geometry, getRemoteMat(swp.meshes[i].material));
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      swPivot.add(mesh);
    }
    bodyGroup.add(swPivot);
  }

  // Merged per-corner wheel meshes
  const steerPivots = [];
  const spinMeshes = [];
  for (let i = 0; i < proto.wheelProtos.length; i++) {
    const wp = proto.wheelProtos[i];
    const pivot = new THREE.Group();
    pivot.position.copy(wp.hub);
    const spinGroup = new THREE.Group();
    for (let j = 0; j < wp.meshes.length; j++) {
      const wm = new THREE.Mesh(wp.meshes[j].geometry, getRemoteMat(wp.meshes[j].material));
      wm.castShadow = false;
      wm.receiveShadow = false;
      spinGroup.add(wm);
    }
    pivot.add(spinGroup);
    root.add(pivot);
    spinMeshes.push(spinGroup);
    if (wp.isFront) steerPivots.push(pivot);
  }

  const dispose = () => {
    for (let i = 0; i < ownedMaterials.length; i++) {
      ownedMaterials[i].dispose();
    }
    for (let i = 0; i < ownedGeometries.length; i++) {
      ownedGeometries[i].dispose();
    }
  };

  return {
    root,
    bodyGroup,
    licensePlates,
    steerPivots,
    spinMeshes,
    brakeLightMats: brakeLightMats.length > 0 ? brakeLightMats : taillightMats,
    taillightMats,
    tailGlowMat,
    tailSpriteL,
    tailSpriteR,
    ghostMaterials,
    dispose,
  };
}

// Load a traffic vehicle prototype once; callers clone it cheaply per pool slot!
const trafficPrototypeCache = new Map();

export async function loadTrafficPrototype(specIndex) {
  const cfg = TRAFFIC_MODEL_CONFIGS[specIndex % TRAFFIC_MODEL_CONFIGS.length];
  if (!cfg) return null;
  if (trafficPrototypeCache.has(cfg.url)) {
    return trafficPrototypeCache.get(cfg.url);
  }

  const promise = (async () => {
    const loader = getLoader();
    const gltf = await loader.loadAsync(cfg.url);
    const rawScene = gltf.scene;
    if (!rawScene) return null;

    const { container, dims } = normalizeModelTransform(rawScene, cfg);
    hideExistingPlateMeshes(container, cfg);
    enhanceCarMaterials(container, cfg, {
      isPlayer: false,
      castShadow: false,
      receiveShadow: false,
    });
    mergeMeshesByMaterial(container, {
      castShadow: false,
      receiveShadow: false,
      bucketTrafficMaterials: true,
      simplifyTrimOverTris: 15000,
    });
    attachCarLicensePlates(container, cfg.plates, {
      castShadow: false,
      receiveShadow: false,
    });

    return { container, dims, config: cfg };
  })().catch(() => null);

  trafficPrototypeCache.set(cfg.url, promise);
  return promise;
}

// Clone a pre-loaded traffic prototype with unique clearcoat paint color (shares BufferGeometries!)
export function instantiateTrafficCar(prototype, paintHex, sharedGlow) {
  const root = new THREE.Group();
  const { container, dims, config } = prototype;
  const clone = container.clone(true);

  const paintSet = new Set(config.paintMaterials || []);
  const clonedPaintMap = new Map();

  clone.traverse((obj) => {
    if (!obj.isMesh) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    let changed = false;
    const nextMats = mats.map((m) => {
      if (!m || !paintSet.has(m.name)) return m;
      changed = true;
      if (clonedPaintMap.has(m)) return clonedPaintMap.get(m);
      const uniquePaint = m.clone();
      uniquePaint.color.setHex(paintHex);
      if (uniquePaint.map) uniquePaint.color.multiplyScalar(1.25);
      clonedPaintMap.set(m, uniquePaint);
      return uniquePaint;
    });
    if (changed) {
      obj.material = Array.isArray(obj.material) ? nextMats : nextMats[0];
    }
  });

  root.add(clone);

  const halfW = Math.max(0.86, dims.x * 0.5);
  const halfL = Math.max(2.0, dims.z * 0.5);

  // Soft feathered ground contact AO shadow
  const shadow = new THREE.Mesh(sharedGlow.shadowGeo, sharedGlow.shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(dims.x * 1.24, dims.z * 1.16, 1);
  shadow.position.y = 0.018;
  root.add(shadow);

  // Subtle rear crimson taillight glow sprites tucked tightly on rear lamps
  const tailSpriteL = new THREE.Sprite(sharedGlow.tailSpriteMat);
  tailSpriteL.position.set(-halfW * 0.62, config.lightY, halfL + 0.06);
  tailSpriteL.scale.set(0.56, 0.28, 1);
  root.add(tailSpriteL);

  const tailSpriteR = new THREE.Sprite(sharedGlow.tailSpriteMat);
  tailSpriteR.position.set(halfW * 0.62, config.lightY, halfL + 0.06);
  tailSpriteR.scale.set(0.56, 0.28, 1);
  root.add(tailSpriteR);

  // Subtle red road reflection behind traffic car
  const rearPool = new THREE.Mesh(sharedGlow.rearPoolGeo, sharedGlow.rearPoolMat);
  rearPool.rotation.x = -Math.PI / 2;
  rearPool.position.set(0, 0.025, halfL + 0.95);
  root.add(rearPool);

  // Amber turn signal indicators (left & right rear corners)
  const blinkL = new THREE.Sprite(sharedGlow.blinkSpriteMat);
  blinkL.position.set(-halfW * 0.78, config.lightY, halfL + 0.07);
  blinkL.scale.set(0.46, 0.38, 1);
  blinkL.visible = false;
  root.add(blinkL);

  const blinkR = new THREE.Sprite(sharedGlow.blinkSpriteMat);
  blinkR.position.set(halfW * 0.78, config.lightY, halfL + 0.07);
  blinkR.scale.set(0.46, 0.38, 1);
  blinkR.visible = false;
  root.add(blinkR);

  return { root, blinkL, blinkR, halfW, halfL };
}
