import * as THREE from 'three';

// ============================================================================
// Redline Egyptian License Plate Generator & 3D Mount Assembly
// Authentic Egyptian private-vehicle layout (#0377B4 header, EGYPT / مصر,
// corner bolts, black frame, white split bottom with #999999 vertical divider).
// Lower digit & letter panels default to blank and accept custom text later.
// ============================================================================

const PLATE_TEX_W = 1024;
const PLATE_TEX_H = 560;
export const PLATE_ASPECT = PLATE_TEX_W / PLATE_TEX_H; // ~1.829 (matches Egyptian plate proportions)

const plateTextureCache = new Map();
let sharedHolderMat = null;

function getSharedHolderMaterial() {
  if (sharedHolderMat) return sharedHolderMat;
  sharedHolderMat = new THREE.MeshStandardMaterial({
    name: 'EgyptianPlateHolder',
    color: 0x0e1015,
    roughness: 0.52,
    metalness: 0.18,
    envMapIntensity: 0.75,
  });
  return sharedHolderMat;
}

function traceRoundedRect(ctx, x, y, w, h, r) {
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

function drawMountingBolt(ctx, cx, cy, r) {
  ctx.save();
  // Subtle recess shadow underneath bolt head
  ctx.fillStyle = 'rgba(0, 18, 36, 0.34)';
  ctx.beginPath();
  ctx.arc(cx + 2, cy + 3, r + 1.5, 0, Math.PI * 2);
  ctx.fill();

  // Metallic domed washer / bolt head
  const grad = ctx.createRadialGradient(cx - r * 0.28, cy - r * 0.28, r * 0.12, cx, cy, r);
  grad.addColorStop(0.0, '#ffffff');
  grad.addColorStop(0.42, '#e2e5e8');
  grad.addColorStop(0.78, '#b5babf');
  grad.addColorStop(1.0, '#7c8288');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  // Crisp subtle metallic rim
  ctx.strokeStyle = 'rgba(40, 48, 56, 0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Dark center fastener dimple
  const holeGrad = ctx.createRadialGradient(cx - 1, cy - 1, 1, cx, cy, r * 0.32);
  holeGrad.addColorStop(0.0, '#101216');
  holeGrad.addColorStop(0.7, '#282c32');
  holeGrad.addColorStop(1.0, '#6a7076');
  ctx.fillStyle = holeGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.30, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Create (or fetch cached) high-resolution Egyptian license plate CanvasTexture.
 * Passing empty strings leaves the bottom halves cleanly blank (default).
 */
export function createEgyptianPlateTexture(options = {}) {
  const {
    digits = '',
    letters = '',
    headerColor = '#0377B4',
  } = options;

  const cacheKey = `${headerColor}|${digits}|${letters}`;
  if (plateTextureCache.has(cacheKey)) {
    return plateTextureCache.get(cacheKey);
  }

  const canvas = document.createElement('canvas');
  canvas.width = PLATE_TEX_W;
  canvas.height = PLATE_TEX_H;
  const ctx = canvas.getContext('2d');

  // Fill outside corner area with dark frame tone so rounded corners blend cleanly into holder
  ctx.fillStyle = '#0a0c10';
  ctx.fillRect(0, 0, PLATE_TEX_W, PLATE_TEX_H);

  const pad = 10;
  const pw = PLATE_TEX_W - pad * 2; // 1004
  const ph = PLATE_TEX_H - pad * 2; // 540
  const cornerR = 42;
  const headerBottomY = pad + Math.round(ph * 0.368); // Matches exact 37% Egyptian blue top strip

  // Clip everything inside the rounded plate perimeter
  ctx.save();
  traceRoundedRect(ctx, pad, pad, pw, ph, cornerR);
  ctx.clip();

  // 1. Lower reflective white aluminum panel (slightly toned so night bloom never blows out)
  const whiteGrad = ctx.createLinearGradient(0, headerBottomY, 0, pad + ph);
  whiteGrad.addColorStop(0.0, '#f5f7fa');
  whiteGrad.addColorStop(0.55, '#eef1f5');
  whiteGrad.addColorStop(1.0, '#e4e8ee');
  ctx.fillStyle = whiteGrad;
  ctx.fillRect(pad, headerBottomY, pw, pad + ph - headerBottomY);

  // 2. Center vertical grey divider bar (#999999) splitting bottom into digits | Arabic letters
  const divW = 28;
  const divX = Math.round(PLATE_TEX_W * 0.495 - divW * 0.5);
  ctx.fillStyle = '#999999';
  ctx.fillRect(divX, headerBottomY, divW, pad + ph - headerBottomY);

  // 3. Top Egyptian private-car blue band (#0377B4 with subtle reflective metallic sheen)
  const blueGrad = ctx.createLinearGradient(0, pad, 0, headerBottomY);
  if (headerColor === '#0377B4') {
    blueGrad.addColorStop(0.0, '#0582C4');
    blueGrad.addColorStop(0.5, '#0377B4');
    blueGrad.addColorStop(1.0, '#02689E');
  } else {
    blueGrad.addColorStop(0.0, headerColor);
    blueGrad.addColorStop(1.0, headerColor);
  }
  ctx.fillStyle = blueGrad;
  ctx.fillRect(pad, pad, pw, headerBottomY - pad);

  // 4. Solid black horizontal separator bar between blue header and white body
  ctx.fillStyle = '#060709';
  ctx.fillRect(pad, headerBottomY - 7, pw, 14);

  // 5. Top-left & top-right realistic metallic mounting bolts
  drawMountingBolt(ctx, pad + 56, pad + 48, 25);
  drawMountingBolt(ctx, PLATE_TEX_W - pad - 56, pad + 48, 25);

  // 6. Header text: "EGYPT" (left) & "مصر" (right) in crisp black matching reference proportions
  ctx.fillStyle = '#050608';
  ctx.textBaseline = 'middle';

  // Left: tall clean condensed "EGYPT"
  ctx.save();
  ctx.translate(262, pad + (headerBottomY - pad) * 0.57);
  ctx.scale(0.86, 1.0);
  ctx.textAlign = 'center';
  ctx.font = '600 142px "Bahnschrift", "DIN Alternate", "Arial Narrow", "Roboto", "Segoe UI", Arial, sans-serif';
  ctx.fillText('EGYPT', 0, 0);
  ctx.restore();

  // Right: bold authentic Arabic "مصر"
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.font = '700 138px "Tahoma", "Geeza Pro", "Noto Sans Arabic", "Segoe UI", Arial, sans-serif';
  ctx.fillText('مصر', 744, pad + (headerBottomY - pad) * 0.54);
  ctx.restore();

  // 7. Optional custom plate characters (left blank for now when empty)
  const cleanDigits = String(digits || '').trim();
  const cleanLetters = String(letters || '').trim();
  const bodyCenterY = headerBottomY + (pad + ph - headerBottomY) * 0.54;

  if (cleanDigits) {
    ctx.save();
    ctx.fillStyle = '#050608';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 176px "Tahoma", "Segoe UI", Arial, sans-serif';
    ctx.fillText(cleanDigits, (pad + divX) * 0.5, bodyCenterY, divX - pad - 44);
    ctx.restore();
  }

  if (cleanLetters) {
    ctx.save();
    ctx.direction = 'rtl';
    ctx.fillStyle = '#050608';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 164px "Tahoma", "Geeza Pro", "Noto Sans Arabic", "Segoe UI", Arial, sans-serif';
    ctx.fillText(cleanLetters, (divX + divW + pad + pw) * 0.5, bodyCenterY, pad + pw - (divX + divW) - 44);
    ctx.restore();
  }

  ctx.restore(); // End inner clip

  // 8. Bold rounded black outer frame border
  ctx.save();
  traceRoundedRect(ctx, pad, pad, pw, ph, cornerR);
  ctx.strokeStyle = '#060709';
  ctx.lineWidth = 18;
  ctx.stroke();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;

  plateTextureCache.set(cacheKey, tex);
  return tex;
}

/**
 * Build a 3D license plate assembly: dark ABS backing holder + stamped aluminum face.
 * Local origin sits on the bumper mount plane; backing tucks slightly inward (-Z) so edges
 * never float on curved bumpers, while the printed plate face points along local +Z.
 */
export function createLicensePlateAssembly(spec, options = {}) {
  const {
    isFront = false,
    digits = '',
    letters = '',
    headerColor = '#0377B4',
    castShadow = false,
    receiveShadow = true,
    ownedMaterials = null,
    ownedGeometries = null,
    ghostMaterials = null,
  } = options;

  const w = spec.size ? spec.size[0] : 0.29;
  const h = spec.size ? spec.size[1] : w / PLATE_ASPECT;
  const holderMargin = 0.012;
  const holderDepth = 0.014; // -6mm recessed into bumper to +8mm outward

  const group = new THREE.Group();
  group.name = isFront ? 'redline_plate_front' : 'redline_plate_rear';
  group.rotation.order = 'YXZ';
  group.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
  group.rotation.y = isFront ? Math.PI : 0;
  group.rotation.x = spec.tiltX || 0;

  // Dark satin ABS plate holder housing
  const holderGeo = new THREE.BoxGeometry(w + holderMargin, h + holderMargin, holderDepth);
  const holderMat = ownedMaterials
    ? getSharedHolderMaterial().clone()
    : getSharedHolderMaterial();
  const holderMesh = new THREE.Mesh(holderGeo, holderMat);
  holderMesh.position.z = 0.001; // Spans local z = [-0.006, +0.008]
  holderMesh.castShadow = castShadow;
  holderMesh.receiveShadow = receiveShadow;
  group.add(holderMesh);

  // Stamped reflective Egyptian aluminum license plate face
  const plateTex = createEgyptianPlateTexture({ digits, letters, headerColor });
  const faceGeo = new THREE.PlaneGeometry(w, h);
  const faceMat = new THREE.MeshStandardMaterial({
    name: isFront ? 'EgyptianPlateFaceFront' : 'EgyptianPlateFaceRear',
    map: plateTex,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: plateTex,
    // Subtle rear LED plate lamp illumination keeps the plate readable at night without blooming
    emissiveIntensity: isFront ? 0.14 : 0.28,
    roughness: 0.34,
    metalness: 0.16,
    envMapIntensity: 0.9,
  });
  const faceMesh = new THREE.Mesh(faceGeo, faceMat);
  faceMesh.name = isFront ? 'plate_face_front' : 'plate_face_rear';
  faceMesh.position.z = 0.0086;
  faceMesh.castShadow = false;
  faceMesh.receiveShadow = receiveShadow;
  group.add(faceMesh);

  if (ownedGeometries) {
    ownedGeometries.push(holderGeo, faceGeo);
  }
  if (ownedMaterials) {
    ownedMaterials.push(holderMat, faceMat);
  }
  if (ghostMaterials) {
    ghostMaterials.push(
      { mat: holderMat, baseTransparent: false, baseOpacity: 1, baseDepthWrite: true },
      { mat: faceMat, baseTransparent: false, baseOpacity: 1, baseDepthWrite: true }
    );
  }

  return { group, faceMesh, faceMat, holderMesh };
}

/**
 * Helper to update text on an existing plate assembly (for future custom plates).
 */
export function setLicensePlateText(plateAssembly, options = {}) {
  if (!plateAssembly || !plateAssembly.faceMat) return;
  const tex = createEgyptianPlateTexture(options);
  plateAssembly.faceMat.map = tex;
  plateAssembly.faceMat.emissiveMap = tex;
  plateAssembly.faceMat.needsUpdate = true;
}

/**
 * Attach front and/or rear Egyptian license plates to a parent car group using config.plates.
 */
export function attachCarLicensePlates(parentGroup, platesConfig, options = {}) {
  if (!parentGroup || !platesConfig) return { rear: null, front: null };
  let rear = null;
  let front = null;

  if (platesConfig.rear) {
    rear = createLicensePlateAssembly(platesConfig.rear, { ...options, isFront: false });
    parentGroup.add(rear.group);
  }
  if (platesConfig.front) {
    front = createLicensePlateAssembly(platesConfig.front, { ...options, isFront: true });
    parentGroup.add(front.group);
  }
  return { rear, front };
}
