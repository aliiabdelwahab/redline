import * as THREE from 'three';
import { getFeatheredShadowTexture } from './carModels.js';

// Ultra-detailed procedural 2016 Hyundai Elantra MD (Facelift) 3D Model
// Sculpted Fluidic Sculpture lofted bodyshell, curved fastback greenhouse, tilted sunroof,
// wrap-around 2016 MD LED taillights, swept-back projector headlights w/ LED DRL eyebrow,
// two-tier chrome Hyundai grille, Egyptian plate w/ night illumination, 5-split-spoke alloys,
// and clearcoat night-highway metallic reflections.

const FRONT_AXLE_Z = -1.36;
const REAR_AXLE_Z = 1.34;
const WHEEL_Y = 0.335;
const ARCH_RADIUS = 0.39;

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// Compute semicircular wheel-arch lift & subtle fender flare at a given Z coordinate
function getArchMod(z) {
  let lift = 0;
  let flare = 0;
  const axles = [FRONT_AXLE_Z, REAR_AXLE_Z];
  for (let i = 0; i < axles.length; i++) {
    const dz = Math.abs(z - axles[i]);
    if (dz < ARCH_RADIUS) {
      const h = Math.sqrt(ARCH_RADIUS * ARCH_RADIUS - dz * dz);
      const archY = WHEEL_Y + h;
      if (archY > lift) lift = archY;
    }
    if (dz < ARCH_RADIUS + 0.14) {
      const f = 1 - smoothstep(ARCH_RADIUS * 0.55, ARCH_RADIUS + 0.14, dz);
      if (f > flare) flare = f;
    }
  }
  return { lift, flare };
}

// Build a watertight, smoothly-shaded symmetric lofted mesh from longitudinal stations.
// Each station defines right-side profile points `pts` from bottom-outer up to centerline (x=0).
// Full ring runs left-bottom -> left-top -> center -> right-top -> right-bottom for seamless normals.
function createSymmetricLoft(stations, material) {
  const halfCount = stations[0].pts.length; // last point should be centerline x=0
  const ringCount = halfCount * 2 - 1;
  const stationCount = stations.length;

  const positions = new Float32Array(stationCount * ringCount * 3);
  const uvs = new Float32Array(stationCount * ringCount * 2);

  let pIdx = 0;
  let uIdx = 0;
  for (let i = 0; i < stationCount; i++) {
    const st = stations[i];
    const vCoord = i / Math.max(1, stationCount - 1);

    // Left half: outer-bottom (0) -> center (halfCount - 1)
    for (let j = 0; j < halfCount; j++) {
      const pt = st.pts[j];
      positions[pIdx++] = -pt[0];
      positions[pIdx++] = pt[1];
      positions[pIdx++] = pt[2] !== undefined ? pt[2] : st.z;
      uvs[uIdx++] = j / (ringCount - 1);
      uvs[uIdx++] = vCoord;
    }
    // Right half: just past center (halfCount - 2) -> outer-bottom (0)
    for (let j = halfCount - 2; j >= 0; j--) {
      const pt = st.pts[j];
      positions[pIdx++] = pt[0];
      positions[pIdx++] = pt[1];
      positions[pIdx++] = pt[2] !== undefined ? pt[2] : st.z;
      uvs[uIdx++] = (ringCount - 1 - j) / (ringCount - 1);
      uvs[uIdx++] = vCoord;
    }
  }

  const indices = [];
  for (let i = 0; i < stationCount - 1; i++) {
    for (let k = 0; k < ringCount - 1; k++) {
      const a = i * ringCount + k;
      const b = (i + 1) * ringCount + k;
      const c = i * ringCount + (k + 1);
      const d = (i + 1) * ringCount + (k + 1);
      // Outward CCW winding across left flank, top crown, right flank, nose, and tail
      indices.push(a, b, c);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, material);
}

// Build a curved 3D ribbon strip (for wrap-around taillights, swept headlights, trim moldings)
// `cols` is an array of { top: [x,y,z], bot: [x,y,z], u: 0..1 } ordered left-to-right from viewer's outside!
function createCurvedRibbon(cols, material, mirrorX = false) {
  const n = cols.length;
  const positions = new Float32Array(n * 2 * 3);
  const uvs = new Float32Array(n * 2 * 2);
  const sx = mirrorX ? -1 : 1;

  for (let i = 0; i < n; i++) {
    const col = cols[i];
    const u = col.u !== undefined ? col.u : i / Math.max(1, n - 1);
    const bi = i * 6;
    const ui = i * 4;

    // Vertex 0: top
    positions[bi] = col.top[0] * sx;
    positions[bi + 1] = col.top[1];
    positions[bi + 2] = col.top[2];
    uvs[ui] = u;
    uvs[ui + 1] = 1;

    // Vertex 1: bottom
    positions[bi + 3] = col.bot[0] * sx;
    positions[bi + 4] = col.bot[1];
    positions[bi + 5] = col.bot[2];
    uvs[ui + 2] = u;
    uvs[ui + 3] = 0;
  }

  const indices = [];
  for (let i = 0; i < n - 1; i++) {
    const t0 = i * 2;
    const b0 = i * 2 + 1;
    const t1 = (i + 1) * 2;
    const b1 = (i + 1) * 2 + 1;
    if (!mirrorX) {
      indices.push(t0, b0, t1);
      indices.push(b0, b1, t1);
    } else {
      indices.push(t0, t1, b0);
      indices.push(b0, t1, b1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, material);
}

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

  // Crisp studio-style overhead highway light ribbons (creates liquid clearcoat gleams across hoods, roofs & fenders!)
  const strips = [
    // Primary bright highway overhead gantries & LED fixtures
    { x: 180, y: 92, rx: 145, ry: 22, col: 'rgba(255, 242, 218, 0.98)' },
    { x: 512, y: 68, rx: 220, ry: 24, col: 'rgba(235, 248, 255, 1.0)' },
    { x: 844, y: 92, rx: 145, ry: 22, col: 'rgba(255, 240, 214, 0.98)' },
    // Secondary elongated longitudinal highway light-trails
    { x: 340, y: 158, rx: 185, ry: 15, col: 'rgba(255, 216, 165, 0.72)' },
    { x: 684, y: 158, rx: 185, ry: 15, col: 'rgba(182, 224, 255, 0.76)' },
    // Sharp horizon neon & sodium city sheen reflecting along sculpted car doors & quarter panels
    { x: 140, y: 242, rx: 165, ry: 18, col: 'rgba(130, 206, 255, 0.62)' },
    { x: 420, y: 246, rx: 140, ry: 14, col: 'rgba(255, 198, 138, 0.62)' },
    { x: 660, y: 246, rx: 140, ry: 14, col: 'rgba(255, 196, 136, 0.60)' },
    { x: 890, y: 242, rx: 165, ry: 18, col: 'rgba(130, 206, 255, 0.62)' },
    // Warm crimson brake/taillight horizon bounce
    { x: 512, y: 266, rx: 230, ry: 16, col: 'rgba(255, 58, 86, 0.40)' },
    // Subtle lower-flank wet asphalt bounce strips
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

  // Sharp crisp specular light-bar lines for unmistakable automotive clearcoat reflections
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

// High-resolution 2016 Elantra MD Facelift Wrap-Around LED Taillight optical texture
// u = 0 (inner trunk side) -> u = 1 (sharp outer side quarter-panel tip)
function createElantraTaillightTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  // Deep smoked polycarbonate housing base
  ctx.fillStyle = '#180509';
  ctx.fillRect(0, 0, 512, 256);

  // Vivid crimson-red sweeping upper & outer LED optical diffuser (signature 2016 MD shape!)
  const redGrad = ctx.createLinearGradient(0, 16, 0, 220);
  redGrad.addColorStop(0, '#ff2640');
  redGrad.addColorStop(0.45, '#e80c26');
  redGrad.addColorStop(1, '#7a0514');
  ctx.fillStyle = redGrad;
  ctx.beginPath();
  ctx.moveTo(14, 24);
  ctx.lineTo(492, 22);
  ctx.quadraticCurveTo(498, 96, 466, 152);
  ctx.quadraticCurveTo(380, 224, 248, 228);
  ctx.lineTo(248, 134);
  ctx.lineTo(14, 134);
  ctx.closePath();
  ctx.fill();

  // Inner upper trunk-lid red blade extension
  ctx.fillStyle = '#d90e26';
  ctx.fillRect(14, 26, 238, 108);

  // Signature glowing twin LED light-guide tubes inside the red section
  ctx.strokeStyle = '#ff6a7b';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(28, 56);
  ctx.lineTo(396, 54);
  ctx.quadraticCurveTo(448, 60, 468, 94);
  ctx.stroke();

  ctx.strokeStyle = '#ff384f';
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.moveTo(28, 102);
  ctx.lineTo(350, 102);
  ctx.quadraticCurveTo(418, 106, 438, 146);
  ctx.stroke();

  // Bright LED hot-spot core in outer brake chamber (just like Photo 5!)
  const hot = ctx.createRadialGradient(340, 128, 8, 340, 128, 95);
  hot.addColorStop(0, 'rgba(255, 220, 180, 0.95)');
  hot.addColorStop(0.3, 'rgba(255, 48, 68, 0.85)');
  hot.addColorStop(1, 'rgba(255, 16, 36, 0)');
  ctx.fillStyle = hot;
  ctx.fillRect(220, 32, 240, 195);

  // Signature 2016 Elantra MD crystal-clear silver-white lower-inner reverse & turn lens!
  const clearGrad = ctx.createLinearGradient(0, 138, 0, 232);
  clearGrad.addColorStop(0, '#eef4fc');
  clearGrad.addColorStop(0.5, '#c6d2e0');
  clearGrad.addColorStop(1, '#8c98a8');
  ctx.fillStyle = clearGrad;
  ctx.beginPath();
  ctx.moveTo(16, 138);
  ctx.lineTo(266, 138);
  ctx.quadraticCurveTo(278, 196, 236, 226);
  ctx.lineTo(44, 224);
  ctx.quadraticCurveTo(18, 210, 16, 138);
  ctx.closePath();
  ctx.fill();

  // Faceted clear optical ribs inside reverse lens
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 2;
  for (let y = 148; y <= 216; y += 11) {
    ctx.beginPath();
    ctx.moveTo(24, y);
    ctx.lineTo(254, y);
    ctx.stroke();
  }

  // Subtle dark dividing seam between trunk lamp & outer quarter lamp (authentic 2-piece split!)
  ctx.fillStyle = 'rgba(12, 6, 8, 0.85)';
  ctx.fillRect(198, 14, 7, 222);

  // Dark smoked outer perimeter bezel outline
  ctx.strokeStyle = '#12080a';
  ctx.lineWidth = 14;
  ctx.strokeRect(4, 4, 504, 248);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// High-resolution 2016 Elantra MD Facelift Swept-Back Projector Headlight + LED DRL Eyebrow texture
// u = 0 (inner grille corner) -> u = 1 (swept-back outer fender wing tip)
function createElantraHeadlightTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  // Smoked black-chrome internal projector housing
  const base = ctx.createLinearGradient(0, 0, 0, 256);
  base.addColorStop(0, '#1e2430');
  base.addColorStop(0.5, '#10141c');
  base.addColorStop(1, '#262e3c');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 512, 256);

  // Inner halogen/high-beam chrome reflector bowl
  const hb = ctx.createRadialGradient(112, 118, 10, 112, 118, 66);
  hb.addColorStop(0, '#ffffff');
  hb.addColorStop(0.45, '#d6ecff');
  hb.addColorStop(0.82, '#62738c');
  hb.addColorStop(1, 'rgba(30,38,52,0)');
  ctx.fillStyle = hb;
  ctx.beginPath();
  ctx.arc(112, 118, 68, 0, Math.PI * 2);
  ctx.fill();

  // Main outer xenon projector lens with crisp chrome shroud ring
  ctx.strokeStyle = '#d4e2f2';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(270, 112, 56, 0, Math.PI * 2);
  ctx.stroke();

  const proj = ctx.createRadialGradient(270, 112, 8, 270, 112, 50);
  proj.addColorStop(0, '#ffffff');
  proj.addColorStop(0.45, '#e2f6ff');
  proj.addColorStop(0.75, '#72c8ff');
  proj.addColorStop(1, '#1d2d44');
  ctx.fillStyle = proj;
  ctx.beginPath();
  ctx.arc(270, 112, 50, 0, Math.PI * 2);
  ctx.fill();

  // Iconic 2016 Elantra MD glowing white sweeping LED DRL eyebrow light guide (Photo 1 & Photo 6!)
  ctx.strokeStyle = '#ffffff';
  ctx.shadowColor = '#b8ecff';
  ctx.shadowBlur = 18;
  ctx.lineWidth = 18;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(42, 188);
  ctx.quadraticCurveTo(180, 212, 310, 186);
  ctx.quadraticCurveTo(418, 162, 482, 72);
  ctx.stroke();
  ctx.shadowBlur = 0;

  // Glossy clear lens top reflection streak
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.beginPath();
  ctx.moveTo(20, 20);
  ctx.lineTo(480, 20);
  ctx.lineTo(430, 62);
  ctx.lineTo(50, 56);
  ctx.closePath();
  ctx.fill();

  // Dark housing border
  ctx.strokeStyle = '#0c0f15';
  ctx.lineWidth = 12;
  ctx.strokeRect(4, 4, 504, 248);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Egyptian License Plate Texture (crisp sky-blue EGYPT / مصر header + glossy white plate body)
function createEgyptianPlateTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  // Slim black plate surround
  ctx.fillStyle = '#0d1017';
  ctx.fillRect(0, 0, 256, 128);

  // Gloss white plate body
  ctx.fillStyle = '#f3f7fc';
  ctx.fillRect(6, 6, 244, 116);

  // Authentic Egyptian sky-blue top strip
  const blueGrad = ctx.createLinearGradient(0, 6, 0, 44);
  blueGrad.addColorStop(0, '#22acef');
  blueGrad.addColorStop(1, '#1289c8');
  ctx.fillStyle = blueGrad;
  ctx.fillRect(6, 6, 244, 38);

  ctx.fillStyle = '#0c4e75';
  ctx.fillRect(6, 44, 244, 2);

  // Crisp EGYPT + مصر header typography
  ctx.fillStyle = '#071b2b';
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('EGYPT', 18, 33);
  ctx.textAlign = 'right';
  ctx.font = 'bold 21px sans-serif';
  ctx.fillText('مصر', 238, 33);

  // Subtle metallic embossing sheen on lower white area
  const sheen = ctx.createLinearGradient(0, 46, 0, 122);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.25)');
  sheen.addColorStop(1, 'rgba(176, 192, 214, 0.28)');
  ctx.fillStyle = sheen;
  ctx.fillRect(6, 46, 244, 76);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// High-res chrome Hyundai oval emblem + ELANTRA trunk lettering
function createElantraTrunkBadgesTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 112;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 512, 112);

  // Left metallic ELANTRA script (matching Photo 4 exact placement)
  ctx.fillStyle = '#eef4fc';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
  ctx.shadowBlur = 4;
  ctx.font = 'italic bold 25px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('ELANTRA', 18, 72);

  // Tiny dealership script accent just above ELANTRA (authentic detail from Photo 4)
  ctx.font = 'bold 11px sans-serif';
  ctx.fillStyle = '#cad6e6';
  ctx.fillText('GHABBOUR AUTO', 24, 46);

  // Center chrome Hyundai oval emblem
  const cx = 256;
  const cy = 56;
  ctx.strokeStyle = '#f2f7ff';
  ctx.lineWidth = 6.5;
  ctx.beginPath();
  ctx.ellipse(cx, cy, 44, 23, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Stylized slanted Hyundai 'H'
  ctx.lineWidth = 5.8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 18, cy + 13);
  ctx.lineTo(cx - 6, cy - 13);
  ctx.moveTo(cx + 6, cy + 13);
  ctx.lineTo(cx + 18, cy - 13);
  ctx.moveTo(cx - 13, cy + 1);
  ctx.lineTo(cx + 13, cy - 1);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Realistic 3D rounded tire (LatheGeometry) + 5-split-spoke silver Elantra MD alloy wheel
function buildElantraWheelRig(isRightSide, materials) {
  const pivot = new THREE.Group();
  const spinGroup = new THREE.Group();
  pivot.add(spinGroup);

  const { tireMat, alloyMat, darkAlloyMat, chromeMat, rotorMat, caliperMat } = materials;

  // 1. Rounded automotive tire profile via LatheGeometry (axis Y -> rotated to X!)
  const halfTread = 0.12;
  const rOut = 0.335;
  const rRim = 0.228;
  const tirePts = [
    new THREE.Vector2(rRim, -halfTread * 0.94),
    new THREE.Vector2(rRim + 0.04, -halfTread * 1.04),
    new THREE.Vector2(rOut - 0.025, -halfTread * 1.02),
    new THREE.Vector2(rOut, -halfTread * 0.78),
    new THREE.Vector2(rOut, halfTread * 0.78),
    new THREE.Vector2(rOut - 0.025, halfTread * 1.02),
    new THREE.Vector2(rRim + 0.04, halfTread * 1.04),
    new THREE.Vector2(rRim, halfTread * 0.94),
  ];
  const tireGeo = new THREE.LatheGeometry(tirePts, 28);
  tireGeo.rotateZ(Math.PI / 2);
  spinGroup.add(new THREE.Mesh(tireGeo, tireMat));

  // 2. Inner dark wheel barrel & bright silver outer lip
  const barrelGeo = new THREE.CylinderGeometry(rRim, rRim, halfTread * 1.82, 24, 1, true);
  barrelGeo.rotateZ(Math.PI / 2);
  spinGroup.add(new THREE.Mesh(barrelGeo, darkAlloyMat));

  const sign = isRightSide ? 1 : -1;
  const rimLipGeo = new THREE.TorusGeometry(rRim - 0.008, 0.015, 8, 28);
  rimLipGeo.rotateY(Math.PI / 2);
  const rimLip = new THREE.Mesh(rimLipGeo, alloyMat);
  rimLip.position.x = sign * (halfTread * 0.86);
  spinGroup.add(rimLip);

  // 3. Recessed steel brake rotor disc (spins with wheel!)
  const rotorGeo = new THREE.CylinderGeometry(0.165, 0.165, 0.022, 20);
  rotorGeo.rotateZ(Math.PI / 2);
  const rotor = new THREE.Mesh(rotorGeo, rotorMat);
  rotor.position.x = sign * 0.02;
  spinGroup.add(rotor);

  // 4. Center hub + chrome center cap + 5 lug nuts
  const hubGeo = new THREE.CylinderGeometry(0.056, 0.062, 0.055, 16);
  hubGeo.rotateZ(Math.PI / 2);
  const hub = new THREE.Mesh(hubGeo, alloyMat);
  hub.position.x = sign * (halfTread * 0.72);
  spinGroup.add(hub);

  const capGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.014, 14);
  capGeo.rotateZ(Math.PI / 2);
  const cap = new THREE.Mesh(capGeo, chromeMat);
  cap.position.x = sign * (halfTread * 0.88);
  spinGroup.add(cap);

  // 5. Iconic 2016 Elantra MD 5-Split-Spoke Twisted Turbine Alloy Spokes (Photo 4 & 5!)
  const spokeMainGeo = new THREE.BoxGeometry(0.024, 0.165, 0.032);
  const spokeSplitGeo = new THREE.BoxGeometry(0.02, 0.158, 0.022);
  const lugGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.022, 8);
  lugGeo.rotateZ(Math.PI / 2);

  for (let s = 0; s < 5; s++) {
    const a = (s / 5) * Math.PI * 2;
    const spokeGroup = new THREE.Group();
    spokeGroup.rotation.x = a;

    // Primary sculpted spoke blade (angled slightly like Elantra turbine alloy)
    const mSpoke = new THREE.Mesh(spokeMainGeo, alloyMat);
    mSpoke.position.set(sign * (halfTread * 0.79), 0.132, 0.015);
    mSpoke.rotation.x = 0.14;
    mSpoke.rotation.z = -sign * 0.08;
    spokeGroup.add(mSpoke);

    // Secondary split-V companion spoke
    const sSpoke = new THREE.Mesh(spokeSplitGeo, alloyMat);
    sSpoke.position.set(sign * (halfTread * 0.75), 0.134, -0.026);
    sSpoke.rotation.x = -0.22;
    sSpoke.rotation.z = -sign * 0.06;
    spokeGroup.add(sSpoke);

    // Chrome lug bolt
    const lug = new THREE.Mesh(lugGeo, chromeMat);
    lug.position.set(sign * (halfTread * 0.84), 0.044, 0);
    spokeGroup.add(lug);

    spinGroup.add(spokeGroup);
  }

  // 6. Stationary brake caliper behind spokes (attached to hub pivot, does not spin!)
  const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.11, 0.075), caliperMat);
  caliper.position.set(sign * 0.025, 0.02, 0.125);
  pivot.add(caliper);

  return { pivot, spinGroup };
}

export function buildElantraMD(glowTexWarm, glowTexRed, envMap = null) {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // ---- Physically-Based Metallic Clearcoat Materials (Hazel / Espresso Bronze Metallic) ----
  const bronzePaintMat = new THREE.MeshPhysicalMaterial({
    color: 0x7b634e, // Authentic 2016 Elantra MD Hazel / Espresso Bronze Metallic
    emissive: 0x0c0906,
    metalness: 0.72,
    roughness: 0.25,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    envMap: envMap || null,
    envMapIntensity: envMap ? 1.35 : 0.8,
  });

  const trimBlackMat = new THREE.MeshStandardMaterial({
    color: 0x14171d,
    roughness: 0.72,
    metalness: 0.22,
  });

  const glossBlackMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b0e14,
    roughness: 0.12,
    metalness: 0.45,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    envMap: envMap || null,
    envMapIntensity: envMap ? 1.2 : 0.6,
  });

  const chromeMat = new THREE.MeshPhysicalMaterial({
    color: 0xe6eef8,
    metalness: 0.96,
    roughness: 0.12,
    clearcoat: 0.6,
    envMap: envMap || null,
    envMapIntensity: envMap ? 1.5 : 0.9,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0a111c,
    roughness: 0.06,
    metalness: 0.15,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.88,
    envMap: envMap || null,
    envMapIntensity: envMap ? 1.6 : 0.9,
  });

  const sunroofGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x070b12,
    roughness: 0.05,
    metalness: 0.25,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    envMap: envMap || null,
    envMapIntensity: envMap ? 1.7 : 0.9,
  });

  const interiorMat = new THREE.MeshStandardMaterial({
    color: 0x161920,
    roughness: 0.86,
    metalness: 0.06,
  });

  const wheelMaterials = {
    tireMat: new THREE.MeshStandardMaterial({ color: 0x121419, roughness: 0.84, metalness: 0.06 }),
    alloyMat: new THREE.MeshPhysicalMaterial({
      color: 0xdce4ef,
      metalness: 0.88,
      roughness: 0.2,
      clearcoat: 0.55,
      envMap: envMap || null,
      envMapIntensity: envMap ? 1.2 : 0.8,
    }),
    darkAlloyMat: new THREE.MeshStandardMaterial({ color: 0x20252e, metalness: 0.68, roughness: 0.44 }),
    chromeMat,
    rotorMat: new THREE.MeshStandardMaterial({ color: 0x7e8794, metalness: 0.84, roughness: 0.36 }),
    caliperMat: new THREE.MeshStandardMaterial({ color: 0x9ca4b0, metalness: 0.6, roughness: 0.42 }),
  };

  const headlightMat = new THREE.MeshBasicMaterial({ color: 0xf4fbff });
  const brakeLightMat = new THREE.MeshBasicMaterial({
    color: 0x45040c,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const reflectorMat = new THREE.MeshBasicMaterial({ color: 0xd9162c });

  // Ground contact shadow (feathered AO texture)
  const shadowMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2.38, 5.15),
    new THREE.MeshBasicMaterial({
      map: getFeatheredShadowTexture(),
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    })
  );
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.02;
  root.add(shadowMesh);

  // =========================================================================
  // 1. SCULPTED FLUIDIC SCULPTURE LOWER BODYSHELL (Smooth Lofted Hull + Wheel Arches)
  // =========================================================================
  // Longitudinal keyframes describing exact 2016 Elantra MD proportions & curvature
  const bodyKeyframes = [
    // Front nose tip -> rounded bumper corners (Photo 1 & Photo 6)
    { z: -2.265, wBot: 0.0,  wLow: 0.0,  wMid: 0.0,  wBelt: 0.0,  wDeck: 0.0,  yBot: 0.23, yLow: 0.36, yMid: 0.52, yBelt: 0.62, yDeck: 0.64, yCrown: 0.64 },
    { z: -2.245, wBot: 0.44, wLow: 0.49, wMid: 0.50, wBelt: 0.47, wDeck: 0.38, yBot: 0.20, yLow: 0.34, yMid: 0.52, yBelt: 0.63, yDeck: 0.66, yCrown: 0.67 },
    { z: -2.14,  wBot: 0.70, wLow: 0.77, wMid: 0.79, wBelt: 0.74, wDeck: 0.63, yBot: 0.19, yLow: 0.34, yMid: 0.54, yBelt: 0.67, yDeck: 0.71, yCrown: 0.73 },
    { z: -1.96,  wBot: 0.83, wLow: 0.89, wMid: 0.91, wBelt: 0.86, wDeck: 0.76, yBot: 0.18, yLow: 0.36, yMid: 0.58, yBelt: 0.73, yDeck: 0.77, yCrown: 0.80 },
    // Front wheel arch (z = -1.36) tightly sampled for smooth semicircular wheel cutout
    { z: -1.76, wBot: 0.86, wLow: 0.92, wMid: 0.93, wBelt: 0.88, wDeck: 0.78, yBot: 0.18, yLow: 0.38, yMid: 0.61, yBelt: 0.77, yDeck: 0.81, yCrown: 0.84 },
    { z: -1.66, wBot: 0.87, wLow: 0.93, wMid: 0.94, wBelt: 0.88, wDeck: 0.79, yBot: 0.18, yLow: 0.39, yMid: 0.62, yBelt: 0.79, yDeck: 0.83, yCrown: 0.86 },
    { z: -1.56, wBot: 0.88, wLow: 0.94, wMid: 0.945, wBelt: 0.89, wDeck: 0.79, yBot: 0.18, yLow: 0.40, yMid: 0.63, yBelt: 0.81, yDeck: 0.84, yCrown: 0.87 },
    { z: -1.46, wBot: 0.88, wLow: 0.94, wMid: 0.95, wBelt: 0.89, wDeck: 0.80, yBot: 0.18, yLow: 0.41, yMid: 0.64, yBelt: 0.82, yDeck: 0.86, yCrown: 0.89 },
    { z: -1.36, wBot: 0.88, wLow: 0.94, wMid: 0.95, wBelt: 0.89, wDeck: 0.80, yBot: 0.18, yLow: 0.42, yMid: 0.65, yBelt: 0.83, yDeck: 0.87, yCrown: 0.90 },
    { z: -1.26, wBot: 0.88, wLow: 0.94, wMid: 0.95, wBelt: 0.89, wDeck: 0.80, yBot: 0.18, yLow: 0.41, yMid: 0.65, yBelt: 0.84, yDeck: 0.88, yCrown: 0.91 },
    { z: -1.14, wBot: 0.87, wLow: 0.93, wMid: 0.94, wBelt: 0.88, wDeck: 0.79, yBot: 0.18, yLow: 0.40, yMid: 0.65, yBelt: 0.85, yDeck: 0.89, yCrown: 0.92 },
    { z: -1.02, wBot: 0.86, wLow: 0.91, wMid: 0.93, wBelt: 0.88, wDeck: 0.78, yBot: 0.17, yLow: 0.39, yMid: 0.66, yBelt: 0.86, yDeck: 0.90, yCrown: 0.93 },
    { z: -0.94, wBot: 0.85, wLow: 0.90, wMid: 0.925, wBelt: 0.87, wDeck: 0.77, yBot: 0.17, yLow: 0.39, yMid: 0.66, yBelt: 0.87, yDeck: 0.90, yCrown: 0.92 },
    // Sculpted Fluidic 4-door flank (rising beltline & shoulder crease)
    { z: -0.60, wBot: 0.85, wLow: 0.895, wMid: 0.925, wBelt: 0.865, wDeck: 0.75, yBot: 0.17, yLow: 0.39, yMid: 0.68, yBelt: 0.885, yDeck: 0.90, yCrown: 0.90 },
    { z: -0.15, wBot: 0.85, wLow: 0.895, wMid: 0.93, wBelt: 0.865, wDeck: 0.74, yBot: 0.17, yLow: 0.40, yMid: 0.70, yBelt: 0.905, yDeck: 0.91, yCrown: 0.91 },
    { z:  0.35, wBot: 0.85, wLow: 0.90, wMid: 0.935, wBelt: 0.87, wDeck: 0.74, yBot: 0.17, yLow: 0.41, yMid: 0.72, yBelt: 0.925, yDeck: 0.92, yCrown: 0.92 },
    { z:  0.76, wBot: 0.86, wLow: 0.915, wMid: 0.945, wBelt: 0.875, wDeck: 0.75, yBot: 0.18, yLow: 0.42, yMid: 0.74, yBelt: 0.945, yDeck: 0.94, yCrown: 0.94 },
    // Rear wheel arch & muscular rear haunch (z = +1.34)
    { z:  0.94, wBot: 0.86, wLow: 0.92, wMid: 0.95, wBelt: 0.88, wDeck: 0.76, yBot: 0.18, yLow: 0.43, yMid: 0.75, yBelt: 0.955, yDeck: 0.95, yCrown: 0.95 },
    { z:  1.04, wBot: 0.87, wLow: 0.93, wMid: 0.955, wBelt: 0.88, wDeck: 0.76, yBot: 0.18, yLow: 0.44, yMid: 0.76, yBelt: 0.96, yDeck: 0.96, yCrown: 0.96 },
    { z:  1.14, wBot: 0.88, wLow: 0.94, wMid: 0.96, wBelt: 0.885, wDeck: 0.76, yBot: 0.18, yLow: 0.45, yMid: 0.76, yBelt: 0.965, yDeck: 0.97, yCrown: 0.97 },
    { z:  1.24, wBot: 0.88, wLow: 0.94, wMid: 0.96, wBelt: 0.885, wDeck: 0.76, yBot: 0.18, yLow: 0.45, yMid: 0.77, yBelt: 0.97, yDeck: 0.98, yCrown: 0.98 },
    { z:  1.34, wBot: 0.88, wLow: 0.94, wMid: 0.96, wBelt: 0.885, wDeck: 0.76, yBot: 0.18, yLow: 0.46, yMid: 0.77, yBelt: 0.975, yDeck: 0.985, yCrown: 0.99 },
    { z:  1.44, wBot: 0.88, wLow: 0.94, wMid: 0.955, wBelt: 0.88, wDeck: 0.76, yBot: 0.19, yLow: 0.46, yMid: 0.77, yBelt: 0.98, yDeck: 0.995, yCrown: 1.005 },
    { z:  1.56, wBot: 0.87, wLow: 0.93, wMid: 0.95, wBelt: 0.875, wDeck: 0.75, yBot: 0.19, yLow: 0.46, yMid: 0.77, yBelt: 0.985, yDeck: 1.005, yCrown: 1.02 },
    { z:  1.66, wBot: 0.86, wLow: 0.92, wMid: 0.94, wBelt: 0.87, wDeck: 0.74, yBot: 0.20, yLow: 0.45, yMid: 0.77, yBelt: 0.99, yDeck: 1.01, yCrown: 1.028 },
    { z:  1.75, wBot: 0.85, wLow: 0.91, wMid: 0.93, wBelt: 0.86, wDeck: 0.73, yBot: 0.20, yLow: 0.45, yMid: 0.76, yBelt: 0.99, yDeck: 1.012, yCrown: 1.032 },
    // Short high-deck Elantra MD trunk + integrated subtle ducktail kick + broad gently curved rear bumper (Photo 4 & 5)
    { z:  1.92,  wBot: 0.83, wLow: 0.89, wMid: 0.91, wBelt: 0.84, wDeck: 0.72, yBot: 0.21, yLow: 0.44, yMid: 0.74, yBelt: 0.985, yDeck: 1.015, yCrown: 1.038 },
    { z:  2.08,  wBot: 0.76, wLow: 0.83, wMid: 0.86, wBelt: 0.79, wDeck: 0.67, yBot: 0.22, yLow: 0.44, yMid: 0.73, yBelt: 0.975, yDeck: 1.012, yCrown: 1.036 },
    { z:  2.18,  wBot: 0.65, wLow: 0.74, wMid: 0.76, wBelt: 0.70, wDeck: 0.59, yBot: 0.23, yLow: 0.44, yMid: 0.72, yBelt: 0.945, yDeck: 0.99,  yCrown: 1.015 },
    { z:  2.235, wBot: 0.48, wLow: 0.54, wMid: 0.56, wBelt: 0.51, wDeck: 0.42, yBot: 0.24, yLow: 0.45, yMid: 0.70, yBelt: 0.91,  yDeck: 0.955, yCrown: 0.98 },
    { z:  2.255, wBot: 0.0,  wLow: 0.0,  wMid: 0.0,  wBelt: 0.0,  wDeck: 0.0,  yBot: 0.25, yLow: 0.46, yMid: 0.70, yBelt: 0.90,  yDeck: 0.945, yCrown: 0.96 },
  ];

  const bodyStations = bodyKeyframes.map((k) => {
    const { lift, flare } = getArchMod(k.z);
    const yBot = Math.max(k.yBot, lift);
    const yLow = Math.max(k.yLow, yBot + 0.035);
    const yMid = Math.max(k.yMid, yLow + 0.06);
    const flareAdd = k.wMid > 0.5 ? flare * 0.022 : 0;
    return {
      z: k.z,
      pts: [
        [k.wBot, yBot],
        [k.wLow + flareAdd, yLow],
        [k.wMid + flareAdd, yMid],
        [k.wBelt, k.yBelt],
        [k.wDeck, k.yDeck],
        [0, k.yCrown],
      ],
    };
  });

  const lowerShell = createSymmetricLoft(bodyStations, bronzePaintMat);
  bodyGroup.add(lowerShell);

  // Dark underbody floorpan + inner wheel-well liners (seals arches cleanly from every angle)
  const underbody = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.14, 4.18), trimBlackMat);
  underbody.position.set(0, 0.24, 0);
  bodyGroup.add(underbody);

  const archLinerGeo = new THREE.CylinderGeometry(ARCH_RADIUS - 0.018, ARCH_RADIUS - 0.018, 0.28, 16, 1, false, 0, Math.PI);
  archLinerGeo.rotateZ(Math.PI / 2);
  archLinerGeo.rotateY(Math.PI);
  const archCoords = [
    [-0.70, WHEEL_Y, FRONT_AXLE_Z],
    [0.70, WHEEL_Y, FRONT_AXLE_Z],
    [-0.70, WHEEL_Y, REAR_AXLE_Z],
    [0.70, WHEEL_Y, REAR_AXLE_Z],
  ];
  for (let i = 0; i < archCoords.length; i++) {
    const ac = archCoords[i];
    const liner = new THREE.Mesh(archLinerGeo, trimBlackMat);
    liner.position.set(ac[0], ac[1], ac[2]);
    bodyGroup.add(liner);
  }

  // Subtle rear mudflaps behind rear wheels (matching Photo 4 & Photo 5!)
  const mudGeo = new THREE.BoxGeometry(0.24, 0.14, 0.04);
  const mudL = new THREE.Mesh(mudGeo, trimBlackMat);
  mudL.position.set(-0.79, 0.24, REAR_AXLE_Z + 0.39);
  bodyGroup.add(mudL);
  const mudR = mudL.clone();
  mudR.position.x = 0.79;
  bodyGroup.add(mudR);

  // =========================================================================
  // 2. FLUIDIC ARCHED GREENHOUSE, CURVED BRONZE ROOF, PILLARS & TILTED SUNROOF
  // =========================================================================
  // Tinted curved glass cabin (continuous coupe-like Fluidic arch from Photo 2, tucked watertight into door beltline!)
  const cabinStations = [
    { z: -0.98, pts: [[0.79, 0.85],  [0.69, 0.93], [0, 0.95]] },
    { z: -0.68, pts: [[0.82, 0.86],  [0.65, 1.14], [0, 1.17]] },
    { z: -0.34, pts: [[0.82, 0.875], [0.59, 1.335], [0, 1.378]] },
    { z:  0.02, pts: [[0.82, 0.89],  [0.57, 1.382], [0, 1.422]] },
    { z:  0.44, pts: [[0.82, 0.91],  [0.56, 1.362], [0, 1.398]] },
    { z:  0.86, pts: [[0.82, 0.93],  [0.58, 1.272], [0, 1.308]] },
    { z:  1.24, pts: [[0.81, 0.95],  [0.65, 1.135], [0, 1.165]] },
    { z:  1.56, pts: [[0.78, 0.97],  [0.71, 1.01], [0, 1.028]] },
  ];
  const glassCabin = createSymmetricLoft(cabinStations, glassMat);
  bodyGroup.add(glassCabin);

  // Smoothly arched metallic bronze roof cap floating flush over the glass greenhouse
  const roofStations = [
    { z: -0.36, pts: [[0.60, 1.338], [0.46, 1.374], [0, 1.390]] },
    { z:  0.02, pts: [[0.58, 1.388], [0.44, 1.420], [0, 1.436]] },
    { z:  0.44, pts: [[0.57, 1.368], [0.43, 1.398], [0, 1.414]] },
    { z:  0.88, pts: [[0.59, 1.278], [0.46, 1.306], [0, 1.322]] },
  ];
  const roofCap = createSymmetricLoft(roofStations, bronzePaintMat);
  bodyGroup.add(roofCap);

  // Sculpted Bronze Roof Side Rails, Swept A-Pillars & Flowing C-Pillars (rear -> front so outward normals face +X/-X!)
  const archCols = [
    { top: [0.71, 1.02,  1.56], bot: [0.85, 0.97,  1.58] },
    { top: [0.64, 1.15,  1.24], bot: [0.80, 1.05,  1.26] },
    { top: [0.57, 1.29,  0.86], bot: [0.68, 1.22,  0.88] },
    { top: [0.55, 1.38,  0.44], bot: [0.60, 1.34,  0.44] },
    { top: [0.56, 1.40,  0.02], bot: [0.61, 1.36,  0.02] },
    { top: [0.58, 1.35, -0.34], bot: [0.63, 1.32, -0.34] },
    { top: [0.64, 1.15, -0.66], bot: [0.70, 1.11, -0.68] },
    { top: [0.76, 0.92, -0.96], bot: [0.81, 0.87, -0.98] },
  ];
  bodyGroup.add(createCurvedRibbon(archCols, bronzePaintMat, false));
  bodyGroup.add(createCurvedRibbon(archCols, bronzePaintMat, true));

  // Subtle curved chrome upper window arch accent (rear -> front for outward normals, matching Photo 3!)
  const chromeArchCols = [
    { top: [0.79,  1.00,   1.22], bot: [0.80,  0.985,  1.22] },
    { top: [0.70,  1.16,   0.98], bot: [0.71,  1.145,  0.98] },
    { top: [0.61,  1.325,  0.54], bot: [0.62,  1.31,   0.54] },
    { top: [0.60,  1.365,  0.14], bot: [0.61,  1.35,   0.14] },
    { top: [0.61,  1.335, -0.22], bot: [0.62,  1.32,  -0.22] },
    { top: [0.65,  1.20,  -0.52], bot: [0.66,  1.185, -0.52] },
    { top: [0.77,  0.94,  -0.84], bot: [0.78,  0.925, -0.84] },
  ];
  bodyGroup.add(createCurvedRibbon(chromeArchCols, chromeMat, false));
  bodyGroup.add(createCurvedRibbon(chromeArchCols, chromeMat, true));

  // Gloss-Black B-Pillar Window Dividers (angled dead-flush along curved tumblehome side glass!)
  const bPillarGeo = new THREE.BoxGeometry(0.028, 0.50, 0.11);
  const bPillarL = new THREE.Mesh(bPillarGeo, glossBlackMat);
  bPillarL.position.set(-0.70, 1.14, 0.08);
  bPillarL.rotation.z = -0.46;
  bodyGroup.add(bPillarL);
  const bPillarR = bPillarL.clone();
  bPillarR.position.x = 0.70;
  bPillarR.rotation.z = 0.46;
  bodyGroup.add(bPillarR);

  // Iconic Tilted-Open Dark Glass Sunroof (just like Photo 4!)
  const sunroofGroup = new THREE.Group();
  sunroofGroup.position.set(0, 1.438, -0.04);
  sunroofGroup.rotation.x = -0.11; // Rear edge popped up!
  const sunroofPanel = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.024, 0.48), sunroofGlassMat);
  const sunroofFrame = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.018, 0.52), trimBlackMat);
  sunroofFrame.position.y = -0.008;
  sunroofGroup.add(sunroofFrame, sunroofPanel);
  bodyGroup.add(sunroofGroup);

  // Subtle Dark Interior Silhouette (left-hand drive steering wheel, dash cowl, twin front seats)
  const dashCowl = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.18, 0.42), interiorMat);
  dashCowl.position.set(0, 0.98, -0.58);
  bodyGroup.add(dashCowl);

  const steeringWheel = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.022, 8, 18), interiorMat);
  steeringWheel.position.set(-0.34, 1.07, -0.38);
  steeringWheel.rotation.x = 0.32;
  bodyGroup.add(steeringWheel);

  const seatGeo = new THREE.BoxGeometry(0.42, 0.44, 0.14);
  const headGeo = new THREE.BoxGeometry(0.22, 0.16, 0.1);
  const seatL = new THREE.Mesh(seatGeo, interiorMat);
  seatL.position.set(-0.33, 1.04, 0.14);
  seatL.rotation.x = -0.2;
  const headL = new THREE.Mesh(headGeo, interiorMat);
  headL.position.set(-0.33, 1.29, 0.19);
  bodyGroup.add(seatL, headL);

  const seatR = seatL.clone();
  seatR.position.x = 0.33;
  const headR = headL.clone();
  headR.position.x = 0.33;
  bodyGroup.add(seatR, headR);

  // Windshield Wipers at Cowl Base (Photo 1 & Photo 6!)
  const wiperGeo = new THREE.BoxGeometry(0.54, 0.02, 0.025);
  const wiperL = new THREE.Mesh(wiperGeo, trimBlackMat);
  wiperL.position.set(-0.28, 0.945, -0.94);
  wiperL.rotation.y = 0.08;
  const wiperR = new THREE.Mesh(wiperGeo, trimBlackMat);
  wiperR.position.set(0.26, 0.94, -0.95);
  wiperR.rotation.y = -0.05;
  bodyGroup.add(wiperL, wiperR);

  // =========================================================================
  // 3. SIDE DETAILS: AERODYNAMIC WING MIRRORS (w/ LED SIGNALS) & DOOR HANDLES
  // =========================================================================
  const mirrorCapGeo = new THREE.BoxGeometry(0.21, 0.09, 0.13);
  const mirrorStalkGeo = new THREE.BoxGeometry(0.08, 0.045, 0.08);
  const mirrorLedGeo = new THREE.BoxGeometry(0.14, 0.016, 0.02);
  const mirrorLedMat = new THREE.MeshBasicMaterial({ color: 0xeaf6ff });

  for (let side = -1; side <= 1; side += 2) {
    const mGroup = new THREE.Group();
    mGroup.position.set(side * 0.89, 0.95, -0.58);
    const stalk = new THREE.Mesh(mirrorStalkGeo, trimBlackMat);
    stalk.position.set(-side * 0.08, -0.03, 0.01);
    const cap = new THREE.Mesh(mirrorCapGeo, bronzePaintMat);
    cap.rotation.y = -side * 0.18;
    const led = new THREE.Mesh(mirrorLedGeo, mirrorLedMat);
    led.position.set(side * 0.01, -0.005, -0.064);
    led.rotation.y = -side * 0.18;
    mGroup.add(stalk, cap, led);
    bodyGroup.add(mGroup);

    // Front & Rear Sculpted Door Handles
    const hGeo = new THREE.BoxGeometry(0.035, 0.042, 0.17);
    const hFront = new THREE.Mesh(hGeo, bronzePaintMat);
    hFront.position.set(side * 0.918, 0.825, -0.02);
    const hRear = new THREE.Mesh(hGeo, bronzePaintMat);
    hRear.position.set(side * 0.922, 0.855, 0.78);
    bodyGroup.add(hFront, hRear);
  }

  // =========================================================================
  // 4. SIGNATURE 2016 ELANTRA MD REAR END (Photo 4 & Photo 5 — Chase Cam Hero!)
  // =========================================================================
  // Curved 3D Wrap-Around LED Taillights hugging exact rear trunk & quarter contour!
  const tailTex = createElantraTaillightTexture();
  const tailLensMat = new THREE.MeshBasicMaterial({ map: tailTex });

  // Columns from u=0 (inner trunk edge) -> u=1 (sharp outer side quarter wing tip)
  const tailCols = [
    { top: [0.34, 0.925, 2.256], bot: [0.37, 0.798, 2.262], u: 0.0 },
    { top: [0.54, 0.935, 2.242], bot: [0.56, 0.795, 2.248], u: 0.28 },
    { top: [0.72, 0.945, 2.192], bot: [0.74, 0.790, 2.198], u: 0.54 },
    { top: [0.87, 0.950, 2.088], bot: [0.89, 0.810, 2.094], u: 0.74 },
    { top: [0.938, 0.952, 1.915], bot: [0.952, 0.860, 1.922], u: 0.89 },
    { top: [0.956, 0.942, 1.725], bot: [0.960, 0.910, 1.735], u: 1.0 },
  ];
  bodyGroup.add(createCurvedRibbon(tailCols, tailLensMat, false));
  bodyGroup.add(createCurvedRibbon(tailCols, tailLensMat, true));

  // Additive dynamic brake-flare ribbons laid 4mm proud over the red LED section
  const brakeCols = tailCols.map((c) => ({
    top: [c.top[0] * 1.004, c.top[1], c.top[2] + 0.005],
    bot: [c.bot[0] * 1.004, (c.top[1] + c.bot[1]) * 0.52, c.bot[2] + 0.005],
    u: c.u,
  }));
  bodyGroup.add(createCurvedRibbon(brakeCols, brakeLightMat, false));
  bodyGroup.add(createCurvedRibbon(brakeCols, brakeLightMat, true));

  // Centered high-mount LED 3rd brake light inside fastback rear glass
  const brakeCenter = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.036, 0.04), brakeLightMat);
  brakeCenter.position.set(0, 1.29, 0.91);
  bodyGroup.add(brakeCenter);

  // Curved Matte Charcoal-Black Lower Rear Bumper Valance (Photo 4 exact contour!)
  const valanceCols = [
    { top: [-0.83, 0.36, 2.11],  bot: [-0.78, 0.215, 2.09] },
    { top: [-0.67, 0.37, 2.202], bot: [-0.62, 0.225, 2.185] },
    { top: [-0.43, 0.39, 2.252], bot: [-0.40, 0.235, 2.238] },
    { top: [ 0.00, 0.40, 2.266], bot: [ 0.00, 0.242, 2.254] },
    { top: [ 0.43, 0.39, 2.252], bot: [ 0.40, 0.235, 2.238] },
    { top: [ 0.67, 0.37, 2.202], bot: [ 0.62, 0.225, 2.185] },
    { top: [ 0.83, 0.36, 2.11],  bot: [ 0.78, 0.215, 2.09] },
  ];
  bodyGroup.add(createCurvedRibbon(valanceCols, trimBlackMat, false));

  // Slim Curved Red Lower Rear Bumper Reflectors (left & right above matte valance, Photo 4 & 5!)
  const refCols = [
    { top: [0.51, 0.505, 2.246], bot: [0.51, 0.472, 2.248] },
    { top: [0.68, 0.506, 2.208], bot: [0.68, 0.474, 2.210] },
    { top: [0.81, 0.512, 2.138], bot: [0.81, 0.480, 2.140] },
  ];
  bodyGroup.add(createCurvedRibbon(refCols, reflectorMat, false));
  bodyGroup.add(createCurvedRibbon(refCols, reflectorMat, true));

  // Recessed License Plate Surround + Egyptian Sky-Blue/White Plate + Soft LED Plate Illumination
  const plateRecess = new THREE.Mesh(new THREE.BoxGeometry(0.60, 0.24, 0.036), trimBlackMat);
  plateRecess.position.set(0, 0.67, 2.246);
  bodyGroup.add(plateRecess);

  const plateTex = createEgyptianPlateTexture();
  const rearPlate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.45, 0.215),
    new THREE.MeshBasicMaterial({ map: plateTex })
  );
  rearPlate.position.set(0, 0.67, 2.268);
  bodyGroup.add(rearPlate);

  // Subtle soft white night LED license-plate light glow (looks SO real in Chase cam!)
  const plateGlowSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexWarm,
      color: 0xdff2ff,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  plateGlowSprite.position.set(0, 0.72, 2.30);
  plateGlowSprite.scale.set(0.72, 0.30, 1);
  bodyGroup.add(plateGlowSprite);

  // Curved Chrome Hyundai Oval Emblem + ELANTRA Trunk Badge hugging trunk face cleanly between taillights!
  const badgeTex = createElantraTrunkBadgesTexture();
  const badgeMat = new THREE.MeshBasicMaterial({ map: badgeTex, transparent: true, depthWrite: false });
  const badgeCols = [
    { top: [-0.45, 0.930, 2.238], bot: [-0.45, 0.815, 2.244], u: 0.0 },
    { top: [-0.23, 0.935, 2.256], bot: [-0.23, 0.818, 2.260], u: 0.25 },
    { top: [ 0.00, 0.938, 2.264], bot: [ 0.00, 0.820, 2.266], u: 0.5 },
    { top: [ 0.23, 0.935, 2.256], bot: [ 0.23, 0.818, 2.260], u: 0.75 },
    { top: [ 0.45, 0.930, 2.238], bot: [ 0.45, 0.815, 2.244], u: 1.0 },
  ];
  bodyGroup.add(createCurvedRibbon(badgeCols, badgeMat, false));

  // Rear Taillight Additive Glow Sprites & Asphalt Red Reflection Pool
  const tailGlowMat = new THREE.SpriteMaterial({
    map: glowTexRed,
    color: 0xff1c38,
    transparent: true,
    opacity: 0.68,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const tailSpriteL = new THREE.Sprite(tailGlowMat);
  tailSpriteL.position.set(-0.68, 0.87, 2.28);
  tailSpriteL.scale.set(1.26, 0.64, 1);
  bodyGroup.add(tailSpriteL);
  const tailSpriteR = new THREE.Sprite(tailGlowMat);
  tailSpriteR.position.set(0.68, 0.87, 2.28);
  tailSpriteR.scale.set(1.26, 0.64, 1);
  bodyGroup.add(tailSpriteR);

  const rearGroundMat = new THREE.MeshBasicMaterial({
    map: glowTexRed,
    color: 0xff1e3c,
    transparent: true,
    opacity: 0.18,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const rearGroundGlow = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.6), rearGroundMat);
  rearGroundGlow.rotation.x = -Math.PI / 2;
  rearGroundGlow.position.set(0, 0.035, 3.3);
  root.add(rearGroundGlow);

  // Hidden Sleeper Twin Turbo Exhausts tucked cleanly under rear valance + Cyan Turbo Flames
  const exhaustGeo = new THREE.CylinderGeometry(0.052, 0.052, 0.16, 12);
  exhaustGeo.rotateX(Math.PI / 2);
  const tipL = new THREE.Mesh(exhaustGeo, chromeMat);
  tipL.position.set(-0.48, 0.24, 2.22);
  bodyGroup.add(tipL);
  const tipR = new THREE.Mesh(exhaustGeo, chromeMat);
  tipR.position.set(0.48, 0.24, 2.22);
  bodyGroup.add(tipR);

  const flameMat = new THREE.MeshBasicMaterial({
    color: 0x6cd8ff,
    transparent: true,
    opacity: 0.94,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const flameGeo = new THREE.ConeGeometry(0.125, 0.72, 8);
  flameGeo.rotateX(Math.PI / 2);
  const flameL = new THREE.Mesh(flameGeo, flameMat);
  flameL.position.set(-0.48, 0.24, 2.64);
  flameL.visible = false;
  bodyGroup.add(flameL);
  const flameR = new THREE.Mesh(flameGeo, flameMat);
  flameR.position.set(0.48, 0.24, 2.64);
  flameR.visible = false;
  bodyGroup.add(flameR);

  // =========================================================================
  // 5. SIGNATURE 2016 ELANTRA MD FRONT END (Photo 1 & Photo 6!)
  // =========================================================================
  // Swept-back curved 3D Projector Headlights + LED DRL Eyebrow
  const hlTex = createElantraHeadlightTexture();
  const hlLensMat = new THREE.MeshBasicMaterial({ map: hlTex });

  // Front-facing outward order (right side: outer fender -> inner grille so normal faces forward/outward!)
  const hlCols = [
    { top: [0.925, 0.785, -1.52], bot: [0.932, 0.735, -1.56], u: 1.0 },
    { top: [0.912, 0.745, -1.76], bot: [0.922, 0.655, -1.78], u: 0.78 },
    { top: [0.855, 0.695, -1.98], bot: [0.875, 0.565, -1.99], u: 0.52 },
    { top: [0.685, 0.648, -2.14], bot: [0.715, 0.525, -2.15], u: 0.24 },
    { top: [0.435, 0.618, -2.238], bot: [0.465, 0.545, -2.244], u: 0.0 },
  ];
  bodyGroup.add(createCurvedRibbon(hlCols, hlLensMat, false));
  bodyGroup.add(createCurvedRibbon(hlCols, hlLensMat, true));

  // Upper Slender Smiling Hyundai Grille + Winged Chrome Bar + Center Emblem
  const upperGrilleCols = [
    { top: [ 0.42, 0.59, -2.245], bot: [ 0.40, 0.52, -2.250] },
    { top: [ 0.20, 0.585, -2.275], bot: [ 0.19, 0.51, -2.280] },
    { top: [ 0.00, 0.58, -2.286], bot: [ 0.00, 0.505, -2.290] },
    { top: [-0.20, 0.585, -2.275], bot: [-0.19, 0.51, -2.280] },
    { top: [-0.42, 0.59, -2.245], bot: [-0.40, 0.52, -2.250] },
  ];
  bodyGroup.add(createCurvedRibbon(upperGrilleCols, glossBlackMat, false));

  const chromeBarCols = [
    { top: [ 0.40, 0.58, -2.252], bot: [ 0.39, 0.558, -2.254] },
    { top: [ 0.00, 0.545, -2.294], bot: [ 0.00, 0.522, -2.296] },
    { top: [-0.40, 0.58, -2.252], bot: [-0.39, 0.558, -2.254] },
  ];
  bodyGroup.add(createCurvedRibbon(chromeBarCols, chromeMat, false));

  // Front Chrome Hyundai Oval Badge + Slanted 'H' Bars
  const frontEmblemGroup = new THREE.Group();
  frontEmblemGroup.position.set(0, 0.55, -2.296);
  const frontEmblemRing = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.013, 8, 20), chromeMat);
  frontEmblemRing.scale.set(1.38, 0.74, 1);
  const hLegGeo = new THREE.BoxGeometry(0.016, 0.082, 0.016);
  const hLegL = new THREE.Mesh(hLegGeo, chromeMat);
  hLegL.position.set(-0.032, 0, 0);
  hLegL.rotation.z = -0.32;
  const hLegR = new THREE.Mesh(hLegGeo, chromeMat);
  hLegR.position.set(0.032, 0, 0);
  hLegR.rotation.z = -0.32;
  const hCross = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.015, 0.016), chromeMat);
  hCross.rotation.z = 0.14;
  frontEmblemGroup.add(frontEmblemRing, hLegL, hLegR, hCross);
  bodyGroup.add(frontEmblemGroup);

  // Lower Wide Hexagonal Black Slatted Air Dam (Photo 1!)
  const lowerGrilleCols = [
    { top: [ 0.52, 0.42, -2.238], bot: [ 0.42, 0.24, -2.240] },
    { top: [ 0.26, 0.43, -2.278], bot: [ 0.22, 0.24, -2.275] },
    { top: [ 0.00, 0.435, -2.290], bot: [ 0.00, 0.24, -2.286] },
    { top: [-0.26, 0.43, -2.278], bot: [-0.22, 0.24, -2.275] },
    { top: [-0.52, 0.42, -2.238], bot: [-0.42, 0.24, -2.240] },
  ];
  bodyGroup.add(createCurvedRibbon(lowerGrilleCols, trimBlackMat, false));

  // Front Egyptian License Plate mounted over lower grille
  const frontPlate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.45, 0.21),
    new THREE.MeshBasicMaterial({ map: plateTex })
  );
  frontPlate.rotation.y = Math.PI;
  frontPlate.position.set(0, 0.34, -2.296);
  bodyGroup.add(frontPlate);

  // Lower Corner Triangular Fog Lights (Photo 1 & Photo 6!)
  const fogCols = [
    { top: [0.84, 0.44, -2.06], bot: [0.80, 0.29, -2.08] },
    { top: [0.68, 0.38, -2.17], bot: [0.64, 0.28, -2.175] },
  ];
  bodyGroup.add(createCurvedRibbon(fogCols, headlightMat, false));
  bodyGroup.add(createCurvedRibbon(fogCols, headlightMat, true));

  // Headlight Additive Sprites, Road Beam & SpotLight (compatible with LOW / HIGH / STROBE!)
  const hlSpriteMat = new THREE.SpriteMaterial({
    map: glowTexWarm,
    color: 0xeaf8ff,
    transparent: true,
    opacity: 0.76,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const hlSpriteL = new THREE.Sprite(hlSpriteMat);
  hlSpriteL.position.set(-0.68, 0.62, -2.24);
  hlSpriteL.scale.set(0.96, 0.56, 1);
  bodyGroup.add(hlSpriteL);
  const hlSpriteR = new THREE.Sprite(hlSpriteMat);
  hlSpriteR.position.set(0.68, 0.62, -2.24);
  hlSpriteR.scale.set(0.96, 0.56, 1);
  bodyGroup.add(hlSpriteR);

  const beamMat = new THREE.MeshBasicMaterial({
    map: glowTexWarm,
    color: 0xd8f4ff,
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const headlightBeam = new THREE.Mesh(new THREE.PlaneGeometry(4.9, 22), beamMat);
  headlightBeam.rotation.x = -Math.PI / 2;
  headlightBeam.position.set(0, 0.04, -12.6);
  root.add(headlightBeam);

  const headlightSpot = new THREE.SpotLight(0xe4f6ff, 46, 64, Math.PI * 0.26, 0.62, 1.32);
  headlightSpot.position.set(0, 0.78, -2.14);
  headlightSpot.target.position.set(0, 0.2, -28);
  root.add(headlightSpot);
  root.add(headlightSpot.target);

  // =========================================================================
  // 6. 4 SCULPTED 5-SPLIT-SPOKE SILVER ALLOY WHEELS + BRAKE ROTORS & CALIPERS
  // =========================================================================
  const wheelPositions = [
    { x: -0.82, y: WHEEL_Y, z: FRONT_AXLE_Z, front: true, right: false },
    { x:  0.82, y: WHEEL_Y, z: FRONT_AXLE_Z, front: true, right: true },
    { x: -0.83, y: WHEEL_Y, z: REAR_AXLE_Z,  front: false, right: false },
    { x:  0.83, y: WHEEL_Y, z: REAR_AXLE_Z,  front: false, right: true },
  ];

  const steerPivots = [];
  const spinMeshes = [];

  for (let i = 0; i < wheelPositions.length; i++) {
    const wp = wheelPositions[i];
    const rig = buildElantraWheelRig(wp.right, wheelMaterials);
    rig.pivot.position.set(wp.x, wp.y, wp.z);
    root.add(rig.pivot);
    spinMeshes.push(rig.spinGroup);
    if (wp.front) steerPivots.push(rig.pivot);
  }

  return {
    root,
    bodyGroup,
    steerPivots,
    spinMeshes,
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
