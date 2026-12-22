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
  buildElantraMD,
  createNightHighwayEnvMap,
} from './elantraModel.js';
import {
  loadPlayerCarGLB,
  getFeatheredShadowTexture,
  getDualHeadlightBeamTexture,
} from './carModels.js';

export const CAMERA_MODES = Object.freeze(['CHASE', 'HOOD', 'BUMPER']);
export const BEAM_MODES = Object.freeze(['LOW', 'HIGH', 'STROBE']);

// Pre-allocated camera working vectors (zero per-frame allocations)
const _camPos = new THREE.Vector3();
const _camLook = new THREE.Vector3();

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

function createSkylineTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#070a16';
  ctx.fillRect(0, 0, 256, 512);

  // Glowing lit tower windows in nocturnal cyan, warm amber, and faint rose
  const palette = ['#4be8ff', '#ffd580', '#ff4d6d', '#9ec5ff'];
  for (let row = 6; row < 500; row += 14) {
    for (let col = 8; col < 248; col += 16) {
      const hash = ((row * 37 + col * 17) ^ (row * col)) & 255;
      if (hash > 175) {
        ctx.fillStyle = palette[hash % palette.length];
        ctx.globalAlpha = 0.25 + ((hash % 40) / 80);
        ctx.fillRect(col, row, 9, 6);
      }
    }
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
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

function buildPlayerCoupe(glowTexWarm, glowTexRed) {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // Materials
  const paintMat = new THREE.MeshStandardMaterial({
    color: 0xe21d3e, // Satin metallic crimson red
    emissive: 0x1a0308,
    roughness: 0.24,
    metalness: 0.62,
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x10131b,
    roughness: 0.42,
    metalness: 0.55,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x090f1d,
    roughness: 0.12,
    metalness: 0.88,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x111318,
    roughness: 0.82,
    metalness: 0.08,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xb6c2d6,
    roughness: 0.28,
    metalness: 0.88,
  });
  const caliperMat = new THREE.MeshBasicMaterial({ color: 0xff2244 });

  const headlightMat = new THREE.MeshBasicMaterial({ color: 0xeaf8ff });
  const tailLightMat = new THREE.MeshBasicMaterial({ color: 0xff1938 });
  const brakeLightMat = new THREE.MeshBasicMaterial({ color: 0x550814 });

  // Ground contact shadow (feathered AO texture instead of hard black rectangle)
  const shadowGeo = new THREE.PlaneGeometry(2.42, 5.15);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: getFeatheredShadowTexture(),
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.02;
  root.add(shadowMesh);

  // Lower aerodynamic chassis tub
  const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.46, 4.42), paintMat);
  lowerBody.position.set(0, 0.52, 0);
  bodyGroup.add(lowerBody);

  // Sculpted front hood wedge (slightly sloped forward)
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.2, 1.52), paintMat);
  hood.position.set(0, 0.77, -1.32);
  hood.rotation.x = 0.095;
  bodyGroup.add(hood);

  // Carbon hood vent louver
  const hoodVent = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.04, 0.52), carbonMat);
  hoodVent.position.set(0, 0.875, -1.24);
  hoodVent.rotation.x = 0.095;
  bodyGroup.add(hoodVent);

  // Wide rear haunches / quarter fenders
  const rearDeck = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.22, 1.15), paintMat);
  rearDeck.position.set(0, 0.79, 1.52);
  rearDeck.rotation.x = -0.05;
  bodyGroup.add(rearDeck);

  // Sleek fastback cabin greenhouse
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.44, 1.88), glassMat);
  cabin.position.set(0, 0.99, 0.14);
  bodyGroup.add(cabin);

  // Gloss-black carbon roof cap
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.06, 1.38), carbonMat);
  roof.position.set(0, 1.22, 0.12);
  bodyGroup.add(roof);

  // Sloped windshield & fastback rear glass panels
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.06, 0.88), glassMat);
  windshield.position.set(0, 1.02, -0.78);
  windshield.rotation.x = 0.52;
  bodyGroup.add(windshield);

  const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.06, 0.96), glassMat);
  rearGlass.position.set(0, 1.01, 1.12);
  rearGlass.rotation.x = -0.44;
  bodyGroup.add(rearGlass);

  // Aggressive carbon front splitter, side skirts & rear diffuser
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.07, 0.42), carbonMat);
  splitter.position.set(0, 0.27, -2.14);
  bodyGroup.add(splitter);

  const skirtL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.09, 2.35), carbonMat);
  skirtL.position.set(-0.97, 0.28, 0.02);
  bodyGroup.add(skirtL);

  const skirtR = skirtL.clone();
  skirtR.position.x = 0.97;
  bodyGroup.add(skirtR);

  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.18, 0.24), carbonMat);
  diffuser.position.set(0, 0.34, 2.18);
  bodyGroup.add(diffuser);

  // Front grille air intake
  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.2, 0.08), carbonMat);
  grille.position.set(0, 0.44, -2.21);
  bodyGroup.add(grille);

  // Side mirrors
  const mirrorGeo = new THREE.BoxGeometry(0.24, 0.1, 0.16);
  const mirrorL = new THREE.Mesh(mirrorGeo, carbonMat);
  mirrorL.position.set(-0.96, 0.92, -0.52);
  bodyGroup.add(mirrorL);
  const mirrorR = new THREE.Mesh(mirrorGeo, carbonMat);
  mirrorR.position.set(0.96, 0.92, -0.52);
  bodyGroup.add(mirrorR);

  // Low-slung GT rear wing + uprights
  const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.055, 0.28), carbonMat);
  wingBlade.position.set(0, 1.07, 2.04);
  wingBlade.rotation.x = 0.09;
  bodyGroup.add(wingBlade);

  const wingEndGeo = new THREE.BoxGeometry(0.04, 0.16, 0.32);
  const wingEndL = new THREE.Mesh(wingEndGeo, paintMat);
  wingEndL.position.set(-0.94, 1.06, 2.04);
  bodyGroup.add(wingEndL);
  const wingEndR = new THREE.Mesh(wingEndGeo, paintMat);
  wingEndR.position.set(0.94, 1.06, 2.04);
  bodyGroup.add(wingEndR);

  const strutGeo = new THREE.BoxGeometry(0.05, 0.22, 0.14);
  const strutL = new THREE.Mesh(strutGeo, carbonMat);
  strutL.position.set(-0.52, 0.96, 1.98);
  bodyGroup.add(strutL);
  const strutR = new THREE.Mesh(strutGeo, carbonMat);
  strutR.position.set(0.52, 0.96, 1.98);
  bodyGroup.add(strutR);

  // Iconic 911 GT3 RS twin center-exit titanium exhausts + shift/blip flames
  const exhaustGeo = new THREE.CylinderGeometry(0.068, 0.068, 0.18, 12);
  exhaustGeo.rotateX(Math.PI / 2);
  const exhaustMat = new THREE.MeshStandardMaterial({ color: 0xbac6da, metalness: 0.92, roughness: 0.18 });
  const exhaustOffsets = [-0.11, 0.11];
  for (let i = 0; i < exhaustOffsets.length; i++) {
    const tip = new THREE.Mesh(exhaustGeo, exhaustMat);
    tip.position.set(exhaustOffsets[i], 0.31, 2.28);
    bodyGroup.add(tip);
  }

  const flameMat = new THREE.MeshBasicMaterial({
    color: 0xff8c38,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const flameGeo = new THREE.ConeGeometry(0.11, 0.58, 8);
  flameGeo.rotateX(Math.PI / 2);
  const flameL = new THREE.Mesh(flameGeo, flameMat);
  flameL.position.set(-0.11, 0.31, 2.58);
  flameL.visible = false;
  bodyGroup.add(flameL);
  const flameR = new THREE.Mesh(flameGeo, flameMat);
  flameR.position.set(0.11, 0.31, 2.58);
  flameR.visible = false;
  bodyGroup.add(flameR);

  // ---- Headlights (angular LED clusters + sprites + road projection beams) ----
  const hlGeo = new THREE.BoxGeometry(0.46, 0.11, 0.08);
  const hlL = new THREE.Mesh(hlGeo, headlightMat);
  hlL.position.set(-0.66, 0.62, -2.2);
  hlL.rotation.y = 0.14;
  bodyGroup.add(hlL);

  const hlR = new THREE.Mesh(hlGeo, headlightMat);
  hlR.position.set(0.66, 0.62, -2.2);
  hlR.rotation.y = -0.14;
  bodyGroup.add(hlR);

  const hlSpriteMat = new THREE.SpriteMaterial({
    map: glowTexWarm,
    color: 0xdaf2ff,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const hlSpriteL = new THREE.Sprite(hlSpriteMat);
  hlSpriteL.position.set(-0.66, 0.62, -2.26);
  hlSpriteL.scale.set(0.9, 0.55, 1);
  bodyGroup.add(hlSpriteL);
  const hlSpriteR = new THREE.Sprite(hlSpriteMat);
  hlSpriteR.position.set(0.66, 0.62, -2.26);
  hlSpriteR.scale.set(0.9, 0.55, 1);
  bodyGroup.add(hlSpriteR);

  // Soft ground-projected headlight beam cones on asphalt
  const beamGeo = new THREE.PlaneGeometry(4.8, 22);
  const beamMat = new THREE.MeshBasicMaterial({
    map: glowTexWarm,
    color: 0xcbeeff,
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const headlightBeam = new THREE.Mesh(beamGeo, beamMat);
  headlightBeam.rotation.x = -Math.PI / 2;
  headlightBeam.position.set(0, 0.04, -12.6);
  root.add(headlightBeam);

  // Real forward headlight illumination onto road & nearby traffic
  const headlightSpot = new THREE.SpotLight(0xdff4ff, 44, 62, Math.PI * 0.26, 0.62, 1.35);
  headlightSpot.position.set(0, 0.78, -2.1);
  headlightSpot.target.position.set(0, 0.2, -28);
  root.add(headlightSpot);
  root.add(headlightSpot.target);

  // ---- Tail Lights (always-on crimson lightbar) & Brake Lights (flare intensely) ----
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.065, 0.07), tailLightMat);
  tailBar.position.set(0, 0.69, 2.215);
  bodyGroup.add(tailBar);

  const brakeGeo = new THREE.BoxGeometry(0.46, 0.13, 0.08);
  const brakeL = new THREE.Mesh(brakeGeo, brakeLightMat);
  brakeL.position.set(-0.64, 0.69, 2.22);
  bodyGroup.add(brakeL);

  const brakeR = new THREE.Mesh(brakeGeo, brakeLightMat);
  brakeR.position.set(0.64, 0.69, 2.22);
  bodyGroup.add(brakeR);

  // 3rd high-mount center brake light strip
  const brakeCenter = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.045, 0.05), brakeLightMat);
  brakeCenter.position.set(0, 1.2, 0.82);
  bodyGroup.add(brakeCenter);

  // Tail / brake additive glow sprites
  const tailGlowMat = new THREE.SpriteMaterial({
    map: glowTexRed,
    color: 0xff1e3c,
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const tailSpriteL = new THREE.Sprite(tailGlowMat);
  tailSpriteL.position.set(-0.64, 0.69, 2.29);
  tailSpriteL.scale.set(1.15, 0.65, 1);
  bodyGroup.add(tailSpriteL);

  const tailSpriteR = new THREE.Sprite(tailGlowMat);
  tailSpriteR.position.set(0.64, 0.69, 2.29);
  tailSpriteR.scale.set(1.15, 0.65, 1);
  bodyGroup.add(tailSpriteR);

  // Red asphalt glow behind car (flares when braking)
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

  // ---- 4 Wheels (front pair steer, all 4 spin) ----
  const wheelTireGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.28, 16);
  wheelTireGeo.rotateZ(Math.PI / 2);
  const wheelRimGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.295, 10);
  wheelRimGeo.rotateZ(Math.PI / 2);
  const caliperGeo = new THREE.BoxGeometry(0.14, 0.18, 0.14);

  const wheelPositions = [
    { x: -0.92, y: 0.35, z: -1.36, front: true },
    { x: 0.92, y: 0.35, z: -1.36, front: true },
    { x: -0.94, y: 0.35, z: 1.38, front: false },
    { x: 0.94, y: 0.35, z: 1.38, front: false },
  ];

  const steerPivots = [];
  const spinMeshes = [];

  for (let i = 0; i < wheelPositions.length; i++) {
    const wp = wheelPositions[i];
    const pivot = new THREE.Group();
    pivot.position.set(wp.x, wp.y, wp.z);

    const spinGroup = new THREE.Group();
    const tire = new THREE.Mesh(wheelTireGeo, tireMat);
    const rim = new THREE.Mesh(wheelRimGeo, rimMat);
    spinGroup.add(tire);
    spinGroup.add(rim);
    pivot.add(spinGroup);

    const caliper = new THREE.Mesh(caliperGeo, caliperMat);
    caliper.position.set(wp.x > 0 ? -0.05 : 0.05, 0.02, 0.12);
    pivot.add(caliper);

    root.add(pivot);
    spinMeshes.push(spinGroup);
    if (wp.front) steerPivots.push(pivot);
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

function buildAventadorSVJ(glowTexWarm, glowTexRed) {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // Iconic Lamborghini Giallo Orion Gold-Yellow + Exposed Forged Carbon
  const paintMat = new THREE.MeshStandardMaterial({
    color: 0xf2b416,
    emissive: 0x1f1400,
    roughness: 0.22,
    metalness: 0.64,
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x0f121a,
    roughness: 0.38,
    metalness: 0.6,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x080d1a,
    roughness: 0.1,
    metalness: 0.9,
  });
  const v12ManifoldMat = new THREE.MeshStandardMaterial({
    color: 0xb88628,
    emissive: 0x260804,
    roughness: 0.32,
    metalness: 0.85,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x111318,
    roughness: 0.82,
    metalness: 0.08,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0x232936, // forged bronze-black center-lock SVJ wheels
    roughness: 0.26,
    metalness: 0.88,
  });
  const caliperMat = new THREE.MeshBasicMaterial({ color: 0xffd028 });

  const headlightMat = new THREE.MeshBasicMaterial({ color: 0xf0fbff });
  const tailLightMat = new THREE.MeshBasicMaterial({ color: 0xff1938 });
  const brakeLightMat = new THREE.MeshBasicMaterial({ color: 0x550814 });

  // Ground contact shadow (feathered AO texture, wider stance!)
  const shadowMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2.58, 5.4),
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

  // Ultra-low, extra-wide wedge chassis tub
  const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(2.06, 0.38, 4.56), paintMat);
  lowerBody.position.set(0, 0.45, 0);
  bodyGroup.add(lowerBody);

  // Razor-sharp sloped Lamborghini wedge nose
  const noseWedge = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.18, 1.56), paintMat);
  noseWedge.position.set(0, 0.65, -1.52);
  noseWedge.rotation.x = 0.16;
  bodyGroup.add(noseWedge);

  // Front ALA 2.0 carbon aero nostrils & aggressive front splitter
  const frontSplitter = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.06, 0.56), carbonMat);
  frontSplitter.position.set(0, 0.23, -2.18);
  bodyGroup.add(frontSplitter);

  const nostrilL = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.09, 0.28), carbonMat);
  nostrilL.position.set(-0.46, 0.62, -2.04);
  nostrilL.rotation.x = 0.16;
  bodyGroup.add(nostrilL);
  const nostrilR = nostrilL.clone();
  nostrilR.position.x = 0.46;
  bodyGroup.add(nostrilR);

  // Sculpted wide side intake pods & forged carbon skirts
  const sidePodGeo = new THREE.BoxGeometry(0.18, 0.34, 1.55);
  const sidePodL = new THREE.Mesh(sidePodGeo, carbonMat);
  sidePodL.position.set(-1.05, 0.52, 0.46);
  bodyGroup.add(sidePodL);
  const sidePodR = sidePodL.clone();
  sidePodR.position.x = 1.05;
  bodyGroup.add(sidePodR);

  // Sleek low stealth-fighter cabin & raked windshield
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.34, 1.54), glassMat);
  cabin.position.set(0, 0.87, -0.18);
  bodyGroup.add(cabin);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.05, 1.18), carbonMat);
  roof.position.set(0, 1.06, -0.14);
  bodyGroup.add(roof);

  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.055, 1.08), glassMat);
  windshield.position.set(0, 0.86, -1.04);
  windshield.rotation.x = 0.39;
  bodyGroup.add(windshield);

  // Rear haunches & transparent louvered 6.5L V12 engine bay cover
  const haunchGeo = new THREE.BoxGeometry(0.46, 0.26, 1.85);
  const haunchL = new THREE.Mesh(haunchGeo, paintMat);
  haunchL.position.set(-0.8, 0.76, 1.24);
  haunchL.rotation.x = -0.05;
  bodyGroup.add(haunchL);
  const haunchR = haunchL.clone();
  haunchR.position.x = 0.8;
  bodyGroup.add(haunchR);

  const v12Deck = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.12, 1.65), carbonMat);
  v12Deck.position.set(0, 0.84, 1.14);
  v12Deck.rotation.x = -0.08;
  bodyGroup.add(v12Deck);

  // Twin V12 gold intake plenums glowing subtly under the rear louvers
  const v12BankGeo = new THREE.BoxGeometry(0.28, 0.14, 1.15);
  const v12L = new THREE.Mesh(v12BankGeo, v12ManifoldMat);
  v12L.position.set(-0.24, 0.89, 1.08);
  v12L.rotation.x = -0.08;
  bodyGroup.add(v12L);
  const v12R = v12L.clone();
  v12R.position.x = 0.24;
  bodyGroup.add(v12R);

  // Rear vented carbon mesh fascia & aggressive lower diffuser
  const rearFascia = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.44, 0.12), carbonMat);
  rearFascia.position.set(0, 0.56, 2.26);
  bodyGroup.add(rearFascia);

  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.2, 0.34), carbonMat);
  diffuser.position.set(0, 0.26, 2.22);
  bodyGroup.add(diffuser);

  // Tall sculpted SVJ ALA 2.0 carbon rear wing + center shark-fin upright!
  const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.05, 0.34), carbonMat);
  wingBlade.position.set(0, 1.15, 2.08);
  wingBlade.rotation.x = 0.11;
  bodyGroup.add(wingBlade);

  const wingEndGeo = new THREE.BoxGeometry(0.04, 0.19, 0.38);
  const wingEndL = new THREE.Mesh(wingEndGeo, paintMat);
  wingEndL.position.set(-1.02, 1.13, 2.08);
  bodyGroup.add(wingEndL);
  const wingEndR = new THREE.Mesh(wingEndGeo, paintMat);
  wingEndR.position.set(1.02, 1.13, 2.08);
  bodyGroup.add(wingEndR);

  const strutGeo = new THREE.BoxGeometry(0.05, 0.32, 0.18);
  const strutL = new THREE.Mesh(strutGeo, carbonMat);
  strutL.position.set(-0.62, 0.99, 2.02);
  bodyGroup.add(strutL);
  const strutR = new THREE.Mesh(strutGeo, carbonMat);
  strutR.position.set(0.62, 0.99, 2.02);
  bodyGroup.add(strutR);
  // Signature SVJ center vertical ALA stabilizer fin
  const centerFin = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.32, 0.48), carbonMat);
  centerFin.position.set(0, 0.99, 1.92);
  bodyGroup.add(centerFin);

  // Side mirrors
  const mirrorGeo = new THREE.BoxGeometry(0.26, 0.09, 0.16);
  const mirrorL = new THREE.Mesh(mirrorGeo, carbonMat);
  mirrorL.position.set(-1.04, 0.84, -0.68);
  bodyGroup.add(mirrorL);
  const mirrorR = mirrorL.clone();
  mirrorR.position.x = 1.04;
  bodyGroup.add(mirrorR);

  // ---- Signature High-Mounted Twin Center-Exit Gintani Titanium Exhausts ----
  const exhaustGeo = new THREE.CylinderGeometry(0.088, 0.088, 0.22, 12);
  exhaustGeo.rotateX(Math.PI / 2);
  const exhaustMat = new THREE.MeshStandardMaterial({
    color: 0x9bb8e8, // heat-blued Gintani titanium tips!
    metalness: 0.95,
    roughness: 0.15,
  });
  const tipL = new THREE.Mesh(exhaustGeo, exhaustMat);
  tipL.position.set(-0.18, 0.56, 2.34);
  bodyGroup.add(tipL);
  const tipR = new THREE.Mesh(exhaustGeo, exhaustMat);
  tipR.position.set(0.18, 0.56, 2.34);
  bodyGroup.add(tipR);

  // MASSIVE dual-layer Electric-Blue + Violet-Orange Gintani F1 exhaust flames!
  const flameOuterMat = new THREE.MeshBasicMaterial({
    color: 0x42b8ff,
    transparent: true,
    opacity: 0.94,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const flameCoreMat = new THREE.MeshBasicMaterial({
    color: 0xdcf8ff,
    transparent: true,
    opacity: 0.96,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const outerConeGeo = new THREE.ConeGeometry(0.16, 1.05, 9);
  outerConeGeo.rotateX(Math.PI / 2);
  const innerConeGeo = new THREE.ConeGeometry(0.09, 0.72, 8);
  innerConeGeo.rotateX(Math.PI / 2);

  const flameL = new THREE.Group();
  flameL.position.set(-0.18, 0.56, 2.86);
  flameL.add(new THREE.Mesh(outerConeGeo, flameOuterMat));
  flameL.add(new THREE.Mesh(innerConeGeo, flameCoreMat));
  flameL.visible = false;
  bodyGroup.add(flameL);

  const flameR = new THREE.Group();
  flameR.position.set(0.18, 0.56, 2.86);
  flameR.add(new THREE.Mesh(outerConeGeo, flameOuterMat));
  flameR.add(new THREE.Mesh(innerConeGeo, flameCoreMat));
  flameR.visible = false;
  bodyGroup.add(flameR);

  // ---- Sharp Angular Y-DRL Headlights + Road Beam ----
  const hlGeo = new THREE.BoxGeometry(0.52, 0.08, 0.08);
  const hlL = new THREE.Mesh(hlGeo, headlightMat);
  hlL.position.set(-0.72, 0.53, -2.26);
  hlL.rotation.y = 0.22;
  bodyGroup.add(hlL);
  const hlR = new THREE.Mesh(hlGeo, headlightMat);
  hlR.position.set(0.72, 0.53, -2.26);
  hlR.rotation.y = -0.22;
  bodyGroup.add(hlR);

  const hlSpriteMat = new THREE.SpriteMaterial({
    map: glowTexWarm,
    color: 0xe6f8ff,
    transparent: true,
    opacity: 0.76,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const hlSpriteL = new THREE.Sprite(hlSpriteMat);
  hlSpriteL.position.set(-0.72, 0.53, -2.32);
  hlSpriteL.scale.set(0.95, 0.52, 1);
  bodyGroup.add(hlSpriteL);
  const hlSpriteR = new THREE.Sprite(hlSpriteMat);
  hlSpriteR.position.set(0.72, 0.53, -2.32);
  hlSpriteR.scale.set(0.95, 0.52, 1);
  bodyGroup.add(hlSpriteR);

  const beamMat = new THREE.MeshBasicMaterial({
    map: glowTexWarm,
    color: 0xd6f3ff,
    transparent: true,
    opacity: 0.25,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const headlightBeam = new THREE.Mesh(
    new THREE.PlaneGeometry(5.1, 24),
    beamMat
  );
  headlightBeam.rotation.x = -Math.PI / 2;
  headlightBeam.position.set(0, 0.04, -13.4);
  root.add(headlightBeam);

  const headlightSpot = new THREE.SpotLight(0xe4f6ff, 46, 66, Math.PI * 0.26, 0.62, 1.32);
  headlightSpot.position.set(0, 0.72, -2.18);
  headlightSpot.target.position.set(0, 0.2, -30);
  root.add(headlightSpot);
  root.add(headlightSpot.target);

  // ---- Signature Lamborghini Sharp Y-Pattern LED Taillights & Brake Lights ----
  const yTailGeo = new THREE.BoxGeometry(0.56, 0.06, 0.07);
  const tailL = new THREE.Mesh(yTailGeo, tailLightMat);
  tailL.position.set(-0.7, 0.68, 2.31);
  tailL.rotation.z = 0.08;
  bodyGroup.add(tailL);
  const tailR = new THREE.Mesh(yTailGeo, tailLightMat);
  tailR.position.set(0.7, 0.68, 2.31);
  tailR.rotation.z = -0.08;
  bodyGroup.add(tailR);

  const yBranchGeo = new THREE.BoxGeometry(0.24, 0.055, 0.07);
  const yBranchL1 = new THREE.Mesh(yBranchGeo, tailLightMat);
  yBranchL1.position.set(-0.88, 0.74, 2.31);
  yBranchL1.rotation.z = -0.45;
  bodyGroup.add(yBranchL1);
  const yBranchR1 = new THREE.Mesh(yBranchGeo, tailLightMat);
  yBranchR1.position.set(0.88, 0.74, 2.31);
  yBranchR1.rotation.z = 0.45;
  bodyGroup.add(yBranchR1);

  const brakeGeo = new THREE.BoxGeometry(0.46, 0.11, 0.08);
  const brakeL = new THREE.Mesh(brakeGeo, brakeLightMat);
  brakeL.position.set(-0.72, 0.66, 2.32);
  bodyGroup.add(brakeL);
  const brakeR = new THREE.Mesh(brakeGeo, brakeLightMat);
  brakeR.position.set(0.72, 0.66, 2.32);
  bodyGroup.add(brakeR);

  const brakeCenter = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.04, 0.05), brakeLightMat);
  brakeCenter.position.set(0, 1.05, 0.46);
  bodyGroup.add(brakeCenter);

  const tailGlowMat = new THREE.SpriteMaterial({
    map: glowTexRed,
    color: 0xff1e3c,
    transparent: true,
    opacity: 0.7,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const tailSpriteL = new THREE.Sprite(tailGlowMat);
  tailSpriteL.position.set(-0.74, 0.68, 2.38);
  tailSpriteL.scale.set(1.25, 0.62, 1);
  bodyGroup.add(tailSpriteL);
  const tailSpriteR = new THREE.Sprite(tailGlowMat);
  tailSpriteR.position.set(0.74, 0.68, 2.38);
  tailSpriteR.scale.set(1.25, 0.62, 1);
  bodyGroup.add(tailSpriteR);

  const rearGroundMat = new THREE.MeshBasicMaterial({
    map: glowTexRed,
    color: 0xff1e3c,
    transparent: true,
    opacity: 0.2,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const rearGroundGlow = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 3.8), rearGroundMat);
  rearGroundGlow.rotation.x = -Math.PI / 2;
  rearGroundGlow.position.set(0, 0.035, 3.4);
  root.add(rearGroundGlow);

  // ---- 4 Wide Hypercar Wheels ----
  const wheelTireGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.32, 16);
  wheelTireGeo.rotateZ(Math.PI / 2);
  const wheelRimGeo = new THREE.CylinderGeometry(0.25, 0.25, 0.335, 10);
  wheelRimGeo.rotateZ(Math.PI / 2);
  const caliperGeo = new THREE.BoxGeometry(0.14, 0.18, 0.14);

  const wheelPositions = [
    { x: -0.98, y: 0.35, z: -1.42, front: true },
    { x: 0.98, y: 0.35, z: -1.42, front: true },
    { x: -1.01, y: 0.35, z: 1.44, front: false },
    { x: 1.01, y: 0.35, z: 1.44, front: false },
  ];

  const steerPivots = [];
  const spinMeshes = [];

  for (let i = 0; i < wheelPositions.length; i++) {
    const wp = wheelPositions[i];
    const pivot = new THREE.Group();
    pivot.position.set(wp.x, wp.y, wp.z);

    const spinGroup = new THREE.Group();
    spinGroup.add(new THREE.Mesh(wheelTireGeo, tireMat));
    spinGroup.add(new THREE.Mesh(wheelRimGeo, rimMat));
    pivot.add(spinGroup);

    const caliper = new THREE.Mesh(caliperGeo, caliperMat);
    caliper.position.set(wp.x > 0 ? -0.05 : 0.05, 0.02, 0.12);
    pivot.add(caliper);

    root.add(pivot);
    spinMeshes.push(spinGroup);
    if (wp.front) steerPivots.push(pivot);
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

function buildM3GTR(glowTexWarm, glowTexRed) {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // Iconic NFS Most Wanted E46 M3 GTR: Titanium Silver Metallic + Electric Cobalt Blue Livery
  const silverMat = new THREE.MeshStandardMaterial({
    color: 0xd2dbe8,
    emissive: 0x0b0f18,
    roughness: 0.24,
    metalness: 0.72,
  });
  const blueLiveryMat = new THREE.MeshStandardMaterial({
    color: 0x1258e8,
    emissive: 0x041236,
    roughness: 0.26,
    metalness: 0.62,
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x10131c,
    roughness: 0.42,
    metalness: 0.56,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x080e1c,
    roughness: 0.12,
    metalness: 0.88,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x111318,
    roughness: 0.82,
    metalness: 0.08,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xcfd9e8,
    roughness: 0.24,
    metalness: 0.9,
  });
  const caliperMat = new THREE.MeshBasicMaterial({ color: 0xff2240 });

  const headlightMat = new THREE.MeshBasicMaterial({ color: 0xeef9ff });
  const tailLightMat = new THREE.MeshBasicMaterial({ color: 0xff1e38 });
  const amberMat = new THREE.MeshBasicMaterial({ color: 0xff9b20 });
  const brakeLightMat = new THREE.MeshBasicMaterial({ color: 0x550814 });

  // Ground contact shadow (feathered AO texture)
  const shadowMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2.44, 5.15),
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

  // Muscular E46 DTM widebody lower chassis
  const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.48, 4.44), silverMat);
  lowerBody.position.set(0, 0.54, 0);
  bodyGroup.add(lowerBody);

  // Iconic Cobalt-Blue Racing Side Stripes & Flank Panels
  const flankBlueGeo = new THREE.BoxGeometry(0.05, 0.28, 3.25);
  const flankL = new THREE.Mesh(flankBlueGeo, blueLiveryMat);
  flankL.position.set(-0.985, 0.47, 0.08);
  bodyGroup.add(flankL);
  const flankR = flankL.clone();
  flankR.position.x = 0.985;
  bodyGroup.add(flankR);

  // Sculpted E46 vented race hood + twin blue livery racing stripes
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.18, 1.56), silverMat);
  hood.position.set(0, 0.81, -1.32);
  hood.rotation.x = 0.06;
  bodyGroup.add(hood);

  const hoodBlueGeo = new THREE.BoxGeometry(0.32, 0.04, 1.54);
  const hoodBlueL = new THREE.Mesh(hoodBlueGeo, blueLiveryMat);
  hoodBlueL.position.set(-0.62, 0.895, -1.32);
  hoodBlueL.rotation.x = 0.06;
  bodyGroup.add(hoodBlueL);
  const hoodBlueR = hoodBlueL.clone();
  hoodBlueR.position.x = 0.62;
  bodyGroup.add(hoodBlueR);

  // GTR V8 hood heat-extraction vents
  const ventGeo = new THREE.BoxGeometry(0.36, 0.04, 0.48);
  const ventL = new THREE.Mesh(ventGeo, carbonMat);
  ventL.position.set(-0.34, 0.905, -1.16);
  ventL.rotation.x = 0.06;
  bodyGroup.add(ventL);
  const ventR = ventL.clone();
  ventR.position.x = 0.34;
  bodyGroup.add(ventR);

  // Classic boxy E46 coupe greenhouse & roof
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.48, 1.82), glassMat);
  cabin.position.set(0, 1.03, 0.08);
  bodyGroup.add(cabin);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.065, 1.44), silverMat);
  roof.position.set(0, 1.28, 0.08);
  bodyGroup.add(roof);

  const roofStripeGeo = new THREE.BoxGeometry(0.18, 0.07, 1.42);
  const roofBlueL = new THREE.Mesh(roofStripeGeo, blueLiveryMat);
  roofBlueL.position.set(-0.62, 1.28, 0.08);
  bodyGroup.add(roofBlueL);
  const roofBlueR = roofBlueL.clone();
  roofBlueR.position.x = 0.62;
  bodyGroup.add(roofBlueR);

  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.06, 0.84), glassMat);
  windshield.position.set(0, 1.06, -0.82);
  windshield.rotation.x = 0.54;
  bodyGroup.add(windshield);

  const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.06, 0.86), glassMat);
  rearGlass.position.set(0, 1.06, 0.98);
  rearGlass.rotation.x = -0.5;
  bodyGroup.add(rearGlass);

  // Classic flat E46 GTR trunk deck + blue side accent bands
  const trunk = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.22, 0.98), silverMat);
  trunk.position.set(0, 0.84, 1.66);
  bodyGroup.add(trunk);

  const trunkBlueGeo = new THREE.BoxGeometry(0.32, 0.23, 0.96);
  const trunkBlueL = new THREE.Mesh(trunkBlueGeo, blueLiveryMat);
  trunkBlueL.position.set(-0.74, 0.84, 1.66);
  bodyGroup.add(trunkBlueL);
  const trunkBlueR = trunkBlueL.clone();
  trunkBlueR.position.x = 0.74;
  bodyGroup.add(trunkBlueR);

  // DTM Front Splitter, BMW Twin Kidney Grille & Rear Diffuser
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.07, 0.44), carbonMat);
  splitter.position.set(0, 0.27, -2.14);
  bodyGroup.add(splitter);

  const kidneyGeo = new THREE.BoxGeometry(0.28, 0.16, 0.08);
  const kidneyL = new THREE.Mesh(kidneyGeo, carbonMat);
  kidneyL.position.set(-0.2, 0.62, -2.21);
  bodyGroup.add(kidneyL);
  const kidneyR = kidneyL.clone();
  kidneyR.position.x = 0.2;
  bodyGroup.add(kidneyR);

  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.19, 0.26), carbonMat);
  diffuser.position.set(0, 0.34, 2.18);
  bodyGroup.add(diffuser);

  // Tall ALMS / DTM Carbon Rear Wing
  const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.055, 0.34), carbonMat);
  wingBlade.position.set(0, 1.24, 2.04);
  wingBlade.rotation.x = 0.1;
  bodyGroup.add(wingBlade);

  const wingEndGeo = new THREE.BoxGeometry(0.04, 0.22, 0.38);
  const wingEndL = new THREE.Mesh(wingEndGeo, blueLiveryMat);
  wingEndL.position.set(-0.99, 1.22, 2.04);
  bodyGroup.add(wingEndL);
  const wingEndR = wingEndL.clone();
  wingEndR.position.x = 0.99;
  bodyGroup.add(wingEndR);

  const strutGeo = new THREE.BoxGeometry(0.05, 0.34, 0.16);
  const strutL = new THREE.Mesh(strutGeo, carbonMat);
  strutL.position.set(-0.56, 1.07, 1.98);
  bodyGroup.add(strutL);
  const strutR = strutL.clone();
  strutR.position.x = 0.56;
  bodyGroup.add(strutR);

  // Side mirrors
  const mirrorGeo = new THREE.BoxGeometry(0.24, 0.1, 0.16);
  const mirrorL = new THREE.Mesh(mirrorGeo, blueLiveryMat);
  mirrorL.position.set(-0.98, 0.96, -0.54);
  bodyGroup.add(mirrorL);
  const mirrorR = mirrorL.clone();
  mirrorR.position.x = 0.98;
  bodyGroup.add(mirrorR);

  // Motorsport dual exhausts + sequential shift flames
  const exhaustGeo = new THREE.CylinderGeometry(0.065, 0.065, 0.18, 12);
  exhaustGeo.rotateX(Math.PI / 2);
  const exhaustMat = new THREE.MeshStandardMaterial({ color: 0xbcc6d6, metalness: 0.9, roughness: 0.2 });
  const tipL = new THREE.Mesh(exhaustGeo, exhaustMat);
  tipL.position.set(-0.34, 0.31, 2.28);
  bodyGroup.add(tipL);
  const tipR = new THREE.Mesh(exhaustGeo, exhaustMat);
  tipR.position.set(0.34, 0.31, 2.28);
  bodyGroup.add(tipR);

  const flameMat = new THREE.MeshBasicMaterial({
    color: 0xff7b24,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const flameGeo = new THREE.ConeGeometry(0.12, 0.64, 8);
  flameGeo.rotateX(Math.PI / 2);
  const flameL = new THREE.Mesh(flameGeo, flameMat);
  flameL.position.set(-0.34, 0.31, 2.62);
  flameL.visible = false;
  bodyGroup.add(flameL);
  const flameR = new THREE.Mesh(flameGeo, flameMat);
  flameR.position.set(0.34, 0.31, 2.62);
  flameR.visible = false;
  bodyGroup.add(flameR);

  // Angel-Eye Headlights + Road Beam
  const hlGeo = new THREE.BoxGeometry(0.46, 0.13, 0.08);
  const hlL = new THREE.Mesh(hlGeo, headlightMat);
  hlL.position.set(-0.66, 0.62, -2.21);
  bodyGroup.add(hlL);
  const hlR = new THREE.Mesh(hlGeo, headlightMat);
  hlR.position.set(0.66, 0.62, -2.21);
  bodyGroup.add(hlR);

  const hlSpriteMat = new THREE.SpriteMaterial({
    map: glowTexWarm,
    color: 0xdff5ff,
    transparent: true,
    opacity: 0.74,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const hlSpriteL = new THREE.Sprite(hlSpriteMat);
  hlSpriteL.position.set(-0.66, 0.62, -2.27);
  hlSpriteL.scale.set(0.92, 0.56, 1);
  bodyGroup.add(hlSpriteL);
  const hlSpriteR = new THREE.Sprite(hlSpriteMat);
  hlSpriteR.position.set(0.66, 0.62, -2.27);
  hlSpriteR.scale.set(0.92, 0.56, 1);
  bodyGroup.add(hlSpriteR);

  const beamMat = new THREE.MeshBasicMaterial({
    map: glowTexWarm,
    color: 0xd4f1ff,
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const headlightBeam = new THREE.Mesh(new THREE.PlaneGeometry(4.9, 22), beamMat);
  headlightBeam.rotation.x = -Math.PI / 2;
  headlightBeam.position.set(0, 0.04, -12.6);
  root.add(headlightBeam);

  const headlightSpot = new THREE.SpotLight(0xe4f5ff, 46, 64, Math.PI * 0.26, 0.62, 1.32);
  headlightSpot.position.set(0, 0.78, -2.12);
  headlightSpot.target.position.set(0, 0.2, -28);
  root.add(headlightSpot);
  root.add(headlightSpot.target);

  // Classic E46 Red + Amber Rear Taillights & Brake Lights
  const tlGeo = new THREE.BoxGeometry(0.54, 0.14, 0.07);
  const tlL = new THREE.Mesh(tlGeo, tailLightMat);
  tlL.position.set(-0.64, 0.72, 2.22);
  bodyGroup.add(tlL);
  const tlR = new THREE.Mesh(tlGeo, tailLightMat);
  tlR.position.set(0.64, 0.72, 2.22);
  bodyGroup.add(tlR);

  const ambGeo = new THREE.BoxGeometry(0.32, 0.06, 0.075);
  const ambL = new THREE.Mesh(ambGeo, amberMat);
  ambL.position.set(-0.74, 0.81, 2.22);
  bodyGroup.add(ambL);
  const ambR = new THREE.Mesh(ambGeo, amberMat);
  ambR.position.set(0.74, 0.81, 2.22);
  bodyGroup.add(ambR);

  const brakeGeo = new THREE.BoxGeometry(0.46, 0.14, 0.08);
  const brakeL = new THREE.Mesh(brakeGeo, brakeLightMat);
  brakeL.position.set(-0.64, 0.72, 2.23);
  bodyGroup.add(brakeL);
  const brakeR = new THREE.Mesh(brakeGeo, brakeLightMat);
  brakeR.position.set(0.64, 0.72, 2.23);
  bodyGroup.add(brakeR);

  const brakeCenter = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.045, 0.05), brakeLightMat);
  brakeCenter.position.set(0, 1.24, 0.78);
  bodyGroup.add(brakeCenter);

  const tailGlowMat = new THREE.SpriteMaterial({
    map: glowTexRed,
    color: 0xff1e3c,
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const tailSpriteL = new THREE.Sprite(tailGlowMat);
  tailSpriteL.position.set(-0.64, 0.72, 2.3);
  tailSpriteL.scale.set(1.15, 0.65, 1);
  bodyGroup.add(tailSpriteL);
  const tailSpriteR = new THREE.Sprite(tailGlowMat);
  tailSpriteR.position.set(0.64, 0.72, 2.3);
  tailSpriteR.scale.set(1.15, 0.65, 1);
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

  // 4 Wide Motorsport Wheels
  const wheelTireGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.29, 16);
  wheelTireGeo.rotateZ(Math.PI / 2);
  const wheelRimGeo = new THREE.CylinderGeometry(0.25, 0.25, 0.305, 10);
  wheelRimGeo.rotateZ(Math.PI / 2);
  const caliperGeo = new THREE.BoxGeometry(0.14, 0.18, 0.14);

  const wheelPositions = [
    { x: -0.95, y: 0.35, z: -1.36, front: true },
    { x: 0.95, y: 0.35, z: -1.36, front: true },
    { x: -0.97, y: 0.35, z: 1.38, front: false },
    { x: 0.97, y: 0.35, z: 1.38, front: false },
  ];

  const steerPivots = [];
  const spinMeshes = [];

  for (let i = 0; i < wheelPositions.length; i++) {
    const wp = wheelPositions[i];
    const pivot = new THREE.Group();
    pivot.position.set(wp.x, wp.y, wp.z);

    const spinGroup = new THREE.Group();
    spinGroup.add(new THREE.Mesh(wheelTireGeo, tireMat));
    spinGroup.add(new THREE.Mesh(wheelRimGeo, rimMat));
    pivot.add(spinGroup);

    const caliper = new THREE.Mesh(caliperGeo, caliperMat);
    caliper.position.set(wp.x > 0 ? -0.05 : 0.05, 0.02, 0.12);
    pivot.add(caliper);

    root.add(pivot);
    spinMeshes.push(spinGroup);
    if (wp.front) steerPivots.push(pivot);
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

export function createScene(canvas, options = {}) {
  const { onModelLoadState = null } = options;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    alpha: false,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.24;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050814);
  scene.fog = new THREE.FogExp2(0x060a19, 0.0048);

  // Global High-Res Night Highway Studio EnvMap -> glossy clearcoat reflections on ALL player & traffic cars + wet road!
  const nightEnvMap = createNightHighwayEnvMap(renderer);
  if (nightEnvMap) {
    scene.environment = nightEnvMap;
    scene.environmentIntensity = 1.25;
  }

  const camera = new THREE.PerspectiveCamera(
    64,
    window.innerWidth / Math.max(1, window.innerHeight),
    0.15,
    420
  );

  // Selective HDR Bloom Post-Processing Pipeline (taillights, headlights, streetlamps & exhaust flames glow cinematically!)
  let composer = null;
  let bloomPass = null;
  try {
    const dpr = renderer.getPixelRatio();
    const rtW = Math.max(2, Math.floor(window.innerWidth * dpr));
    const rtH = Math.max(2, Math.floor(window.innerHeight * dpr));
    const renderTarget = new THREE.WebGLRenderTarget(rtW, rtH, {
      type: THREE.HalfFloatType,
      samples: renderer.capabilities.isWebGL2 ? 4 : 0,
    });
    composer = new EffectComposer(renderer, renderTarget);
    composer.setPixelRatio(dpr);
    composer.setSize(window.innerWidth, window.innerHeight);
    composer.addPass(new RenderPass(scene, camera));
    bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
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

  // Ambient & Moonlight hemisphere for nocturnal silhouette definition
  const hemiLight = new THREE.HemisphereLight(0x6386cc, 0x12182b, 1.05);
  scene.add(hemiLight);

  // Key directional moon / highway skylight casting crisp soft shadow under player car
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

  // Pooled overhead moving streetlights (3 real PointLights for liquid specular hood/roof reflections at 60 FPS!)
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
  const asphaltBundle = createAsphaltTexture(renderer.capabilities.getMaxAnisotropy());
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
  const skylineTex = createSkylineTexture();
  const signTex = createHighwaySignTexture();

  // ---- Endless Wet Reflective Night Asphalt Highway ----
  const ROAD_LENGTH = 340;
  const roadMat = new THREE.MeshStandardMaterial({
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

  // Dark outer terrain ground outside highway
  const groundMat = new THREE.MeshBasicMaterial({ color: 0x050711 });
  const groundMesh = new THREE.Mesh(new THREE.PlaneGeometry(360, ROAD_LENGTH), groundMat);
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.position.set(0, -0.08, -130);
  scene.add(groundMesh);

  // ---- Continuous Guardrails & Jersey Barriers ----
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

  const barrierGeo = new THREE.BoxGeometry(0.45, 0.65, ROAD_LENGTH);
  const railBeamGeo = new THREE.BoxGeometry(0.14, 0.24, ROAD_LENGTH);

  for (const side of [-1, 1]) {
    const barrier = new THREE.Mesh(barrierGeo, barrierMat);
    barrier.position.set(side * (GUARDRAIL_X + 0.25), 0.32, -130);
    scene.add(barrier);

    const rail = new THREE.Mesh(railBeamGeo, railMetalMat);
    rail.position.set(side * (GUARDRAIL_X - 0.02), 0.74, -130);
    scene.add(rail);
  }

  // ---- Pooled Guardrail Reflector Posts (zero runtime allocations) ----
  const POST_COUNT = 26;
  const POST_SPACING = 13.5;
  const POST_LOOP = POST_COUNT * POST_SPACING;
  const postGroup = new THREE.Group();
  scene.add(postGroup);

  const postGeo = new THREE.BoxGeometry(0.12, 0.92, 0.14);
  const refGeo = new THREE.BoxGeometry(0.05, 0.16, 0.16);
  const refRedMat = new THREE.MeshBasicMaterial({ color: 0xff264a, toneMapped: false });
  const refAmberMat = new THREE.MeshBasicMaterial({ color: 0xffc038, toneMapped: false });
  const postPairs = [];

  for (let i = 0; i < POST_COUNT; i++) {
    const pair = new THREE.Group();
    const pL = new THREE.Mesh(postGeo, railMetalMat);
    pL.position.set(-(GUARDRAIL_X + 0.06), 0.46, 0);
    const rL = new THREE.Mesh(refGeo, refRedMat);
    rL.position.set(-(GUARDRAIL_X - 0.08), 0.78, 0);

    const pR = new THREE.Mesh(postGeo, railMetalMat);
    pR.position.set(GUARDRAIL_X + 0.06, 0.46, 0);
    const rR = new THREE.Mesh(refGeo, refAmberMat);
    rR.position.set(GUARDRAIL_X - 0.08, 0.78, 0);

    pair.add(pL, rL, pR, rR);
    postGroup.add(pair);
    postPairs.push(pair);
  }

  // ---- Pooled Streetlights (11 pairs every 32m) ----
  const LIGHT_COUNT = 11;
  const LIGHT_SPACING = 32;
  const LIGHT_LOOP = LIGHT_COUNT * LIGHT_SPACING;
  const poleMat = new THREE.MeshStandardMaterial({
    color: 0x202736,
    roughness: 0.45,
    metalness: 0.72,
  });
  const lampHeadMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 1.55, 1.15), toneMapped: false });
  const lampSpriteMat = new THREE.SpriteMaterial({
    map: glowTexWarm,
    color: 0xffcc88,
    transparent: true,
    opacity: 0.46,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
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

  const streetLightPairs = [];
  for (let i = 0; i < LIGHT_COUNT; i++) {
    const pair = new THREE.Group();
    for (const side of [-1, 1]) {
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.set(side * (GUARDRAIL_X + 0.85), 4.6, 0);
      pair.add(pole);

      const arm = new THREE.Mesh(armGeo, poleMat);
      arm.position.set(side * (GUARDRAIL_X - 0.6), 9.1, 0);
      pair.add(arm);

      const head = new THREE.Mesh(headGeo, lampHeadMat);
      head.position.set(side * (GUARDRAIL_X - 2.0), 8.98, 0);
      pair.add(head);

      const glow = new THREE.Sprite(lampSpriteMat);
      glow.position.set(side * (GUARDRAIL_X - 2.0), 8.88, 0);
      glow.scale.set(2.05, 2.05, 1);
      pair.add(glow);

      const pool = new THREE.Mesh(lightPoolGeo, poolMat);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(side * 5.2, 0.02, 0);
      pair.add(pool);
    }
    scene.add(pair);
    streetLightPairs.push(pair);
  }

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

  // ---- Distant Stylized Night City Skyline ----
  const skylineGroup = new THREE.Group();
  const towerMat = new THREE.MeshBasicMaterial({
    map: skylineTex,
    color: 0x8ea8e6,
    fog: true,
  });
  const towerGeo = new THREE.BoxGeometry(1, 1, 1);
  // Flanking skyline silhouettes far off the highway + distant horizon cluster
  for (let i = 0; i < 34; i++) {
    const isHorizon = i >= 22;
    const m = new THREE.Mesh(towerGeo, towerMat);
    if (isHorizon) {
      const idx = i - 22;
      const x = -110 + idx * 20 + ((idx * 7) % 9);
      const h = 34 + ((idx * 23) % 58);
      const w = 11 + ((idx * 5) % 9);
      m.scale.set(w, h, 14);
      m.position.set(x, h * 0.5 - 1, -285 - ((idx * 13) % 40));
    } else {
      const side = i % 2 === 0 ? -1 : 1;
      const depth = -25 - Math.floor(i / 2) * 26;
      const w = 12 + ((i * 7) % 14);
      const h = 22 + ((i * 19) % 48);
      m.scale.set(w, h, 14);
      m.position.set(side * (28 + ((i * 11) % 24)), h * 0.5 - 1, depth);
    }
    skylineGroup.add(m);
  }

  // Subtle crimson/indigo horizon glow ribbon
  const horizonGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(340, 48),
    new THREE.MeshBasicMaterial({
      color: 0x26123a,
      transparent: true,
      opacity: 0.55,
      fog: false,
    })
  );
  horizonGlow.position.set(0, 18, -335);
  skylineGroup.add(horizonGlow);
  scene.add(skylineGroup);

  // ---- Pre-Built Procedural Fallback Cars + Async High-Detail Real .glb Model Hot-Swap ----
  const cars = {
    gt3rs: buildPlayerCoupe(glowTexWarm, glowTexRed),
    svj: buildAventadorSVJ(glowTexWarm, glowTexRed),
    m3gtr: buildM3GTR(glowTexWarm, glowTexRed),
    elantra: buildElantraMD(glowTexWarm, glowTexRed, nightEnvMap),
  };
  scene.add(cars.gt3rs.root);
  scene.add(cars.svj.root);
  scene.add(cars.m3gtr.root);
  scene.add(cars.elantra.root);
  cars.svj.root.visible = false;
  cars.m3gtr.root.visible = false;
  cars.elantra.root.visible = false;

  let activeCarId = 'gt3rs';
  let playerCar = cars.gt3rs;
  let beamModeIdx = 0; // 0 = LOW, 1 = HIGH, 2 = STROBE
  let strobeClock = 0;
  const glbLoadState = {
    gt3rs: 'idle',
    svj: 'idle',
    m3gtr: 'idle',
    elantra: 'idle',
  };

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
        }
        glbLoadState[carId] = 'ready';
        if (onModelLoadState) onModelLoadState(carId, 'ready');
      })
      .catch(() => {
        glbLoadState[carId] = 'fallback';
        if (onModelLoadState) onModelLoadState(carId, 'fallback');
      });
  }

  function preloadAllPlayerCars(priorityId) {
    const order = [priorityId, 'gt3rs', 'svj', 'm3gtr', 'elantra'].filter(
      (id, idx, arr) => cars[id] && arr.indexOf(id) === idx
    );
    // Load the active car immediately; stagger the remaining cars gently so startup stays silky smooth
    ensurePlayerGLBLoaded(order[0]);
    for (let i = 1; i < order.length; i++) {
      const id = order[i];
      setTimeout(() => ensurePlayerGLBLoaded(id), 900 * i);
    }
  }

  function setCar(carId) {
    const nextId = cars[carId] ? carId : 'gt3rs';
    activeCarId = nextId;
    cars.gt3rs.root.visible = nextId === 'gt3rs';
    cars.svj.root.visible = nextId === 'svj';
    cars.m3gtr.root.visible = nextId === 'm3gtr';
    cars.elantra.root.visible = nextId === 'elantra';
    playerCar = cars[nextId];
    exhaustFlashTimer = 0;
    cars.gt3rs.flameL.visible = false;
    cars.gt3rs.flameR.visible = false;
    cars.svj.flameL.visible = false;
    cars.svj.flameR.visible = false;
    cars.m3gtr.flameL.visible = false;
    cars.m3gtr.flameR.visible = false;
    cars.elantra.flameL.visible = false;
    cars.elantra.flameR.visible = false;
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
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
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
      bloomPass.setSize(w, h);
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

    // 2. Scroll pooled guardrail posts
    const postOffset = posMod(dist, POST_SPACING);
    for (let i = 0; i < POST_COUNT; i++) {
      const z = 34 - i * POST_SPACING + postOffset;
      postPairs[i].position.z = z > 36 ? z - POST_LOOP : z;
    }

    // 3. Scroll pooled streetlights + leapfrog dynamic overhead PointLights across car clearcoat!
    const lightOffset = posMod(dist, LIGHT_SPACING);
    for (let i = 0; i < LIGHT_COUNT; i++) {
      let z = 32 - i * LIGHT_SPACING + lightOffset;
      if (z > 36) z -= LIGHT_LOOP;
      streetLightPairs[i].position.z = z;
    }
    const nearLightZ = -18 + lightOffset;
    dynamicLightA.position.set(physicsState.x * 0.45, 8.6, nearLightZ);
    dynamicLightB.position.set(physicsState.x * 0.45, 8.6, nearLightZ - LIGHT_SPACING);
    dynamicLightC.position.set(physicsState.x * 0.45, 8.6, nearLightZ + LIGHT_SPACING);

    // Keep tight real-time shadow frustum centered cleanly on the player car
    moonDir.position.set(physicsState.x - 10, 22, 12);
    moonDir.target.position.set(physicsState.x, 0, 0);
    moonDir.target.updateMatrixWorld();

    // 4. Scroll overhead highway gantries
    const gantryOffset = posMod(dist, GANTRY_LOOP);
    for (let i = 0; i < GANTRY_COUNT; i++) {
      let z = -60 - i * GANTRY_SPACING + gantryOffset;
      if (z > 32) z -= GANTRY_LOOP;
      gantries[i].position.z = z;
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
      // Crisp night low-beams
      playerCar.headlightSpot.intensity = 56;
      playerCar.headlightSpot.distance = 72;
      playerCar.headlightSpot.angle = Math.PI * 0.28;
      playerCar.headlightSpot.color.setHex(0xe2f5ff);

      playerCar.beamMat.opacity = 0.34;
      playerCar.beamMat.color.setHex(0xd4f1ff);
      playerCar.headlightBeam.scale.set(1.0, 1.0, 1);

      playerCar.hlSpriteL.scale.set(0.92, 0.52, 1);
      playerCar.hlSpriteR.scale.set(0.92, 0.52, 1);
      playerCar.hlSpriteMat.opacity = 0.72;
      playerCar.headlightMat.color.setHex(0xeaf8ff);
      if (hlMats) {
        for (let i = 0; i < hlMats.length; i++) {
          hlMats[i].emissiveIntensity = 2.2;
          hlMats[i].emissive.setHex(0xdcf3ff);
        }
      }
    }

    // Brake light flare (on brake or handbrake — drives both fallback & GLB HDR emissive taillights!)
    const braking = physicsState.brake > 0.05 || physicsState.handbrake > 0.05;
    const blMats = playerCar.brakeLightMats;
    const isGlbCar = Boolean(playerCar.isGLB);
    if (braking) {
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
      playerCar.brakeLightMat.color.setHex(activeCarId === 'elantra' ? 0x1e0205 : 0x520814);
      playerCar.tailGlowMat.opacity = isGlbCar ? 0.26 : 0.62;
      playerCar.tailSpriteL.scale.set(isGlbCar ? 0.64 : 1.1, isGlbCar ? 0.30 : 0.62, 1);
      playerCar.tailSpriteR.scale.set(isGlbCar ? 0.64 : 1.1, isGlbCar ? 0.30 : 0.62, 1);
      playerCar.rearGroundMat.opacity = isGlbCar ? 0.13 : 0.18;
      if (blMats) {
        for (let i = 0; i < blMats.length; i++) {
          blMats[i].emissiveIntensity = activeCarId === 'm3gtr' ? 1.55 : 2.1;
        }
      }
    }

    // Exhaust flames: warm titanium flashes on GT3 RS; HUGE blue Gintani flames on SVJ; cyan turbo flames on Elantra MD!
    const isSVJ = activeCarId === 'svj';
    const isElantra = activeCarId === 'elantra';
    if (physicsState.justShifted) {
      exhaustFlashTimer = isSVJ ? 0.165 : isElantra ? 0.135 : 0.095;
    } else if (physicsState.justDownshifted && (isSVJ || isElantra || physicsState.rpm > 0.68)) {
      exhaustFlashTimer = isSVJ ? 0.14 : isElantra ? 0.11 : 0.075;
    } else if ((isSVJ || isElantra) && physicsState.justLiftedOff) {
      exhaustFlashTimer = isSVJ ? 0.24 : 0.18;
    }

    if (exhaustFlashTimer > 0) {
      exhaustFlashTimer -= dt;
      const flicker = (isSVJ || isElantra) && exhaustFlashTimer > 0.04 ? Math.random() > 0.22 : true;
      const showFlame = exhaustFlashTimer > 0 && flicker;
      playerCar.flameL.visible = showFlame;
      playerCar.flameR.visible = showFlame;
      const sc = isSVJ ? 0.85 + Math.random() * 0.85 : isElantra ? 0.82 + Math.random() * 0.72 : 0.8 + Math.random() * 0.55;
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
    } else if (mode === 'HOOD') {
      playerCar.root.visible = true;
      camCurrentX = physicsState.x;
      _camPos.set(physicsState.x + shakeX * 0.45, 1.34 + shakeY * 0.45, -0.32);
      _camLook.set(physicsState.x - physicsState.yawVisual * 14, 0.88, -32);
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

    // Subtle banking roll into aggressive weaves
    const targetBank = -physicsState.vx * 0.0045;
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
    preloadAllPlayerCars,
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
