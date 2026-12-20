import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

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
    draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
    loader.setDRACOLoader(draco);
  } catch {
    // Draco optional — Meshopt models load without it
  }
  sharedLoader = loader;
  return sharedLoader;
}

// Per-player-car model metadata & rigging configuration
export const PLAYER_MODEL_CONFIGS = Object.freeze({
  gt3rs: Object.freeze({
    url: './assets/models/gt3rs.glb',
    targetLength: 4.58,
    maxWidth: 2.02,
    extraYaw: 0,
    paintMatch: /carPaint/i,
    headlightMatch: /headlight_1|headlight_high/i,
    taillightMatch: /taillight_running/i,
    brakeLightMatch: /brakelight_1/i,
    glassMatch: /glass|backlight_tint/i,
    carbonMatch: /carbon/i,
    tireMatch: /rubber|tire|tyre|gt3rs_black/i,
    wheelNodeMatch: /wheels_20x9|wheel|tire|tyre|rim/i,
    headlightPos: [0.68, 0.60, -2.14],
    taillightPos: [0.62, 0.72, 2.20],
    exhaustOffsets: [-0.11, 0.11],
    exhaustY: 0.30,
    exhaustZ: 2.24,
    flameStyle: 'gt3',
    shadowScale: [2.42, 5.15],
  }),
  svj: Object.freeze({
    url: './assets/models/svj.glb',
    targetLength: 4.86,
    maxWidth: 2.12,
    extraYaw: 0,
    paintMatch: /CARROSSERIE/i,
    headlightMatch: /HdLightsLens|LightEmissiveWhite/i,
    taillightMatch: /GlassRedLights/i,
    brakeLightMatch: /GlassRedLights/i,
    glassMatch: /^GLASS$|^GLS_MR$/i,
    carbonMatch: /CARBONE/i,
    tireMatch: /WheelTireBump|tire|rubber/i,
    wheelNodeMatch: /Wheel(Fr|Rear)/i,
    headlightPos: [0.74, 0.54, -2.26],
    taillightPos: [0.72, 0.68, 2.32],
    exhaustOffsets: [-0.18, 0.18],
    exhaustY: 0.56,
    exhaustZ: 2.36,
    flameStyle: 'svj',
    shadowScale: [2.58, 5.45],
  }),
  m3gtr: Object.freeze({
    url: './assets/models/m3gtr.glb',
    targetLength: 4.60,
    maxWidth: 2.02,
    extraYaw: 0,
    paintMatch: /KIT00_BODY|caroceria|1_car_paint/i,
    preservePaintTexture: true,
    headlightMatch: /HEADLIGHTREFLECTOR/i,
    taillightMatch: /BRAKELIGHT_BRAKELIGHT/i,
    brakeLightMatch: /BRAKELIGHT_BRAKELIGHT/i,
    preserveTailTexture: true,
    glassMatch: /GL_basic_glass/i,
    carbonMatch: /SPOILER|REJA/i,
    tireMatch: /TIRE|rubber|Material\.006|Material\.008|Material\.009/i,
    wheelNodeMatch: /FRONT_TIRE|REAR_TIRE|WHEEL|RIM/i,
    headlightPos: [0.66, 0.62, -2.18],
    taillightPos: [0.60, 0.72, 2.20],
    exhaustOffsets: [-0.36, 0.36],
    exhaustY: 0.30,
    exhaustZ: 2.24,
    flameStyle: 'm3gtr',
    shadowScale: [2.44, 5.15],
  }),
  elantra: Object.freeze({
    url: './assets/models/elantra.glb',
    targetLength: 4.66,
    maxWidth: 1.94,
    extraYaw: Math.PI, // Verified in browser: raw elantra.glb faces +Z after auto-detect; flip 180° to face -Z!
    paintMatch: /Paint_Material1|Coloured_Material1/i,
    tintColor: 0x8f7257, // Authentic Hazel / Espresso Bronze Metallic sleeper finish
    headlightMatch: /LightA_Material/i,
    taillightMatch: /^red_glass$/i,
    brakeLightMatch: /^red_glass$/i,
    glassMatch: /Window_Material/i,
    carbonMatch: /Carbon1_Material/i,
    tireMatch: /Base_Material|tire|tyre|rubber/i,
    wheelNodeMatch: /Wheel1A|3DWheel|wheel|tire|tyre|rim/i,
    headlightPos: [0.68, 0.62, -2.18],
    taillightPos: [0.64, 0.84, 2.24],
    exhaustOffsets: [-0.46, 0.46],
    exhaustY: 0.28,
    exhaustZ: 2.24,
    flameStyle: 'elantra',
    shadowScale: [2.36, 5.15],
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

function toPhysicalMaterial(srcMat, overrides) {
  const phys = new THREE.MeshPhysicalMaterial({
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
  });

  if (overrides) {
    Object.assign(phys, overrides);
  }
  return phys;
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

  const paintSet = config.paintMaterials ? new Set(config.paintMaterials) : null;

  container.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = castShadow;
    obj.receiveShadow = receiveShadow;

    const meshInfo = computeMeshCenterInSpace(obj, invContainer);
    const cz = meshInfo ? meshInfo.center.z : 0;
    const cy = meshInfo ? meshInfo.center.y : 0.6;
    const inFrontZone = cz < -0.75; // Only front lamps qualify for headlight HDR glow!
    const inRearZone = cz > 0.75 && cy < 1.18; // Only rear lamp housings qualify for tail/brake glow!

    const origList = Array.isArray(obj.material) ? obj.material : [obj.material];
    const nextList = origList.map((mat) => {
      if (!mat) return mat;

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
        });
        taillightMats.push(lightMat);
        if (role === 'brake') brakeLightMats.push(lightMat);
        upgradedCache.set(cacheKey, lightMat);
        return lightMat;
      }

      // 2. Headlights (crisp HDR cool-white beam glow on front headlamps ONLY!)
      if (role === 'head') {
        const hlMat = toPhysicalMaterial(mat, {
          color: new THREE.Color(0xf4fbff),
          emissive: new THREE.Color(0xdcf3ff),
          emissiveIntensity: isPlayer ? 2.0 : 1.7,
          roughness: 0.08,
          metalness: 0.15,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          envMapIntensity: 1.4,
          toneMapped: false,
        });
        headlightMats.push(hlMat);
        upgradedCache.set(cacheKey, hlMat);
        return hlMat;
      }

      // 3. Glass / Windows / Windshield (glossy smoked reflections)
      if (role === 'glass') {
        const gMat = toPhysicalMaterial(mat, {
          color: new THREE.Color(0x0b1220),
          roughness: 0.06,
          metalness: 0.12,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          transparent: true,
          opacity: isPlayer ? 0.82 : 0.88,
          envMapIntensity: 1.75,
        });
        upgradedCache.set(cacheKey, gMat);
        return gMat;
      }

      // 4. Tires / Matte Rubber
      if (role === 'tire') {
        const tMat = mat.clone();
        tMat.roughness = 0.84;
        tMat.metalness = 0.05;
        tMat.envMapIntensity = 0.4;
        upgradedCache.set(cacheKey, tMat);
        return tMat;
      }

      // 5. Carbon Fiber
      if (role === 'carbon') {
        const cMat = toPhysicalMaterial(mat, {
          roughness: Math.min(mat.roughness !== undefined ? mat.roughness : 0.3, 0.28),
          metalness: Math.max(mat.metalness !== undefined ? mat.metalness : 0.3, 0.35),
          clearcoat: 0.85,
          clearcoatRoughness: 0.12,
          envMapIntensity: 1.35,
        });
        upgradedCache.set(cacheKey, cMat);
        return cMat;
      }

      // 6. Automotive Body Paint (clearcoat metallic showroom finish without harsh bloom clipping!)
      if (role === 'paint') {
        const hasTex = Boolean(mat.map);
        const pMat = toPhysicalMaterial(mat, {
          roughness: Math.min(mat.roughness !== undefined ? mat.roughness : 0.24, 0.24),
          metalness: hasTex ? Math.max(mat.metalness || 0, 0.42) : Math.max(mat.metalness || 0, 0.58),
          clearcoat: 1.0,
          clearcoatRoughness: 0.065,
          envMapIntensity: 1.45,
        });
        if (paintOverrideHex !== null && paintOverrideHex !== undefined) {
          pMat.color.setHex(paintOverrideHex);
          if (hasTex) pMat.color.multiplyScalar(1.3);
        } else if (config.tintColor && !config.preservePaintTexture) {
          pMat.color.setHex(config.tintColor);
          if (hasTex) pMat.color.multiplyScalar(1.35);
        }
        paintMats.push(pMat);
        upgradedCache.set(cacheKey, pMat);
        return pMat;
      }

      // 7. Chrome / Alloy / Exhaust / Metal trim
      if (role === 'metal') {
        const mMat = toPhysicalMaterial(mat, {
          roughness: Math.min(mat.roughness !== undefined ? mat.roughness : 0.25, 0.25),
          metalness: Math.max(mat.metalness !== undefined ? mat.metalness : 0.78, 0.78),
          clearcoat: 0.45,
          clearcoatRoughness: 0.10,
          envMapIntensity: 1.35,
        });
        upgradedCache.set(cacheKey, mMat);
        return mMat;
      }

      // 8. General exterior/trim materials — clean night reflections, never blown out!
      const gMat = mat.clone();
      if ('envMapIntensity' in gMat) {
        gMat.envMapIntensity = Math.min(1.15, Math.max(gMat.envMapIntensity || 0.85, 0.9));
      }
      // Kill any accidentally baked overly-bright emissives on non-light parts (like side mirrors or rear badges!)
      if (gMat.emissive && gMat.emissiveIntensity > 0.6) {
        gMat.emissiveIntensity = 0.25;
      }
      upgradedCache.set(cacheKey, gMat);
      return gMat;
    });

    obj.material = Array.isArray(obj.material) ? nextList : nextList[0];
  });

  return { headlightMats, taillightMats, brakeLightMats, paintMats };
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

function rigPlayerWheels(container, rootGroup, config) {
  container.updateMatrixWorld(true);
  const invContainer = container.matrixWorld.clone().invert();

  const wheelPattern = config.wheelNodeMatch || /wheel|tire|tyre|rim/i;
  const excludePattern = /steering|caliper|brake_?light|brakeline|brakepedal|subframe|coilover|spoiler|wing|mirror|body|door|hood|exhaust|seat|dash/i;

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
      candidateMeshes.push(obj);
    }
  });

  for (let i = 0; i < candidateMeshes.length; i++) {
    const mesh = candidateMeshes[i];
    const info = computeMeshCenterInSpace(mesh, invContainer);
    if (!info) continue;
    const { center, size, box } = info;

    // Single-wheel bounding check
    const isSingleWheel =
      size.x < 0.72 &&
      size.y > 0.25 &&
      size.y < 0.96 &&
      size.z > 0.25 &&
      size.z < 0.96 &&
      Math.abs(center.x) > 0.48 &&
      Math.abs(center.z) > 0.65 &&
      center.y < 0.68;

    if (isSingleWheel) {
      const key = `${center.z < 0 ? 'F' : 'R'}${center.x < 0 ? 'L' : 'R'}`;
      cornerParts[key].push({ mesh, box, inCarSpace: false });
    } else if ((size.x > 1.1 || size.z > 1.3) && center.y < 0.68) {
      // Merged multi-wheel mesh — cleanly split triangles into FL/FR/RL/RR!
      splitMergedWheelIntoCorners(mesh, invContainer, cornerParts);
    }
  }

  const steerPivots = [];
  const spinMeshes = [];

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
    rootGroup.add(pivot);
    rootGroup.updateMatrixWorld(true);

    for (let j = 0; j < parts.length; j++) {
      const part = parts[j];
      if (part.inCarSpace) {
        part.mesh.geometry.translate(-hub.x, -hub.y, -hub.z);
        spinGroup.add(part.mesh);
      } else {
        spinGroup.attach(part.mesh);
      }
    }

    spinMeshes.push(spinGroup);
    if (key === 'FL' || key === 'FR') {
      steerPivots.push(pivot);
    }
  }

  return { steerPivots, spinMeshes };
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

  // Headlight glow sprites (positioned on actual headlight lenses)
  const [hlX, hlY, hlZ] = config.headlightPos;
  const hlSpriteMat = new THREE.SpriteMaterial({
    map: glowTexWarm,
    color: 0xe6f8ff,
    transparent: true,
    opacity: 0.68,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const hlSpriteL = new THREE.Sprite(hlSpriteMat);
  hlSpriteL.position.set(-hlX, hlY, hlZ - 0.08);
  hlSpriteL.scale.set(0.88, 0.48, 1);
  bodyGroup.add(hlSpriteL);

  const hlSpriteR = new THREE.Sprite(hlSpriteMat);
  hlSpriteR.position.set(hlX, hlY, hlZ - 0.08);
  hlSpriteR.scale.set(0.88, 0.48, 1);
  bodyGroup.add(hlSpriteR);

  // Dual-cone realistic road headlight projection beam
  const beamMat = new THREE.MeshBasicMaterial({
    map: getDualHeadlightBeamTexture(),
    color: 0xd8f3ff,
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const headlightBeam = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 28), beamMat);
  headlightBeam.rotation.x = -Math.PI / 2;
  headlightBeam.position.set(0, 0.032, -16.0);
  root.add(headlightBeam);

  // Real forward headlight SpotLight illuminating wet asphalt & traffic cars ahead
  const headlightSpot = new THREE.SpotLight(0xe6f6ff, 58, 72, Math.PI * 0.28, 0.65, 1.3);
  headlightSpot.position.set(0, 0.78, -2.15);
  headlightSpot.target.position.set(0, 0.15, -30);
  root.add(headlightSpot);
  root.add(headlightSpot.target);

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

  // Dual-layer volumetric exhaust shift/overrun flames tailored per car (outer plume + bright plasma core!)
  let flameL;
  let flameR;
  const [exL, exR] = config.exhaustOffsets;
  const isSvjFlame = config.flameStyle === 'svj';
  const isElantraFlame = config.flameStyle === 'elantra';
  const outerFlameHex = isSvjFlame
    ? 0x3eb8ff
    : isElantraFlame
      ? 0x56d2ff
      : config.flameStyle === 'm3gtr'
        ? 0xff6a18
        : 0xff7e24;
  const coreFlameHex = isSvjFlame || isElantraFlame ? 0xe8fbff : 0xfff0c2;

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
  const outerLen = isSvjFlame ? 0.98 : isElantraFlame ? 0.76 : 0.62;
  const outerRad = isSvjFlame ? 0.135 : 0.095;
  const outerGeo = new THREE.ConeGeometry(outerRad, outerLen, 10);
  outerGeo.rotateX(Math.PI / 2);
  const innerGeo = new THREE.ConeGeometry(outerRad * 0.56, outerLen * 0.68, 8);
  innerGeo.rotateX(Math.PI / 2);

  flameL = new THREE.Group();
  flameL.position.set(exL, config.exhaustY, config.exhaustZ + outerLen * 0.48);
  flameL.add(new THREE.Mesh(outerGeo, outerMat), new THREE.Mesh(innerGeo, coreMat));
  flameL.visible = false;
  bodyGroup.add(flameL);

  flameR = new THREE.Group();
  flameR.position.set(exR, config.exhaustY, config.exhaustZ + outerLen * 0.48);
  flameR.add(new THREE.Mesh(outerGeo, outerMat), new THREE.Mesh(innerGeo, coreMat));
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

// ============================================================================
// Public Loaders: Player GLB & Traffic GLB Prototype Pool
// ============================================================================

export async function loadPlayerCarGLB(carId, glowTexWarm, glowTexRed) {
  const config = PLAYER_MODEL_CONFIGS[carId];
  if (!config) return null;

  const loader = getLoader();
  const gltf = await loader.loadAsync(config.url);
  const rawScene = gltf.scene;
  if (!rawScene) return null;

  const { container, dims } = normalizeModelTransform(rawScene, config);
  const { headlightMats, taillightMats, brakeLightMats } = enhanceCarMaterials(container, config, {
    isPlayer: true,
    castShadow: true,
    receiveShadow: true,
  });

  const rig = buildPlayerRigShell(config, glowTexWarm, glowTexRed);
  rig.bodyGroup.add(container);

  // Rig real wheels to spin & steer seamlessly!
  const { steerPivots, spinMeshes } = rigPlayerWheels(container, rig.root, config);

  return {
    ...rig,
    steerPivots,
    spinMeshes,
    headlightMats,
    taillightMats,
    brakeLightMats,
    dims,
    isGLB: true,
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
    enhanceCarMaterials(container, cfg, {
      isPlayer: false,
      castShadow: false,
      receiveShadow: true,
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
