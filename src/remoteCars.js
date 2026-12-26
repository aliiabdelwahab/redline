// Smoothly interpolated remote player car renderer (60-144 FPS)
// Remote cars never collide with the local player while local AI traffic collisions stay active.
// Reuses cached, merged car prototypes & deduplicated lightweight materials so even 8-car lobbies stay silky smooth.

import * as THREE from 'three';
import { loadRemoteCarRig, getFeatheredShadowTexture } from './carModels.js';
import { attachCarLicensePlates } from './licensePlate.js';
import { projectHighwayPoint } from './highway.js';

const _remoteProj = { x: 0, y: 0, z: 0, heading: 0, pitch: 0 };

function createGlowTexture(inner, mid, outer) {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 31);
  g.addColorStop(0, inner);
  g.addColorStop(0.45, mid);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createNameplateTexture(name, colorHex) {
  const c = document.createElement('canvas');
  c.width = 400;
  c.height = 88;
  const ctx = c.getContext('2d');

  const label = String(name || 'RACER').slice(0, 14).toUpperCase();
  ctx.font = '900 34px "Segoe UI", Roboto, Arial, sans-serif';
  const textW = Math.min(296, ctx.measureText(label).width);
  const pillW = Math.max(146, Math.min(384, textW + 78));
  const pillX = (c.width - pillW) * 0.5;
  const pillY = 10;
  const pillH = 68;

  // High-contrast dark pill background centered cleanly around the name
  ctx.fillStyle = 'rgba(5, 8, 18, 0.92)';
  ctx.beginPath();
  ctx.roundRect(pillX, pillY, pillW, pillH, 22);
  ctx.fill();

  // Vivid player-colored border accent
  ctx.strokeStyle = colorHex || '#38e8ff';
  ctx.lineWidth = 4;
  ctx.stroke();

  // Glowing color dot
  ctx.fillStyle = colorHex || '#38e8ff';
  ctx.beginPath();
  ctx.arc(pillX + 28, 44, 10, 0, Math.PI * 2);
  ctx.fill();

  // Crisp uppercase racer name with subtle drop shadow for Day & Night readability
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
  ctx.shadowBlur = 4;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(label, pillX + 50, 45);
  ctx.shadowBlur = 0;

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildFallbackRemoteCar(colorHex, shadowGeo, shadowMat) {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(2.4, 5.1, 1);
  shadow.position.y = 0.02;
  root.add(shadow);

  const paintMat = new THREE.MeshStandardMaterial({
    color: colorHex || '#38e8ff',
    roughness: 0.24,
    metalness: 0.65,
  });

  const lowerGeo = new THREE.BoxGeometry(1.94, 0.56, 4.55);
  const lower = new THREE.Mesh(lowerGeo, paintMat);
  lower.position.y = 0.56;
  bodyGroup.add(lower);

  const cabinMat = new THREE.MeshStandardMaterial({
    color: 0x0a1020,
    roughness: 0.12,
    metalness: 0.25,
  });
  const cabinGeo = new THREE.BoxGeometry(1.56, 0.46, 2.0);
  const cabin = new THREE.Mesh(cabinGeo, cabinMat);
  cabin.position.set(0, 1.04, 0.12);
  bodyGroup.add(cabin);

  const tailMat = new THREE.MeshStandardMaterial({
    color: 0xff1a36,
    emissive: 0xff1632,
    emissiveIntensity: 2.0,
    roughness: 0.2,
    toneMapped: false,
  });
  const tailGeo = new THREE.BoxGeometry(1.62, 0.12, 0.08);
  const tailBar = new THREE.Mesh(tailGeo, tailMat);
  tailBar.position.set(0, 0.7, 2.28);
  bodyGroup.add(tailBar);

  const headMat = new THREE.MeshBasicMaterial({ color: 0xeaf6ff });
  const headGeo = new THREE.BoxGeometry(0.42, 0.11, 0.08);
  const headL = new THREE.Mesh(headGeo, headMat);
  headL.position.set(-0.66, 0.62, -2.28);
  const headR = new THREE.Mesh(headGeo, headMat);
  headR.position.set(0.66, 0.62, -2.28);
  bodyGroup.add(headL, headR);

  const ghostMaterials = [paintMat, cabinMat, tailMat, headMat].map((mat) => ({
    mat,
    baseTransparent: Boolean(mat.transparent),
    baseOpacity: mat.opacity !== undefined ? mat.opacity : 1,
    baseDepthWrite: mat.depthWrite !== undefined ? mat.depthWrite : true,
  }));

  const ownedPlateMats = [];
  const ownedPlateGeos = [];
  attachCarLicensePlates(bodyGroup, {
    rear: { pos: [0, 0.48, 2.28], size: [0.30, 0.164], tiltX: 0 },
    front: { pos: [0, 0.46, -2.28], size: [0.28, 0.153], tiltX: 0 },
  }, {
    castShadow: false,
    receiveShadow: false,
    ownedMaterials: ownedPlateMats,
    ownedGeometries: ownedPlateGeos,
    ghostMaterials,
  });

  const dispose = () => {
    lowerGeo.dispose();
    cabinGeo.dispose();
    tailGeo.dispose();
    headGeo.dispose();
    paintMat.dispose();
    cabinMat.dispose();
    tailMat.dispose();
    headMat.dispose();
    for (let i = 0; i < ownedPlateGeos.length; i++) ownedPlateGeos[i].dispose();
    for (let i = 0; i < ownedPlateMats.length; i++) ownedPlateMats[i].dispose();
  };

  return {
    root,
    bodyGroup,
    steerPivots: [],
    spinMeshes: [],
    brakeLightMats: [tailMat],
    tailGlowMat: null,
    ghostMaterials,
    dispose,
  };
}

export function createRemoteCars(threeScene, options = {}) {
  const { onWarmUp = null } = options;

  const container = new THREE.Group();
  threeScene.add(container);

  const warmGlow = createGlowTexture(
    'rgba(240, 248, 255, 0.9)',
    'rgba(180, 220, 255, 0.35)',
    'rgba(120, 180, 255, 0)'
  );
  const redGlow = createGlowTexture(
    'rgba(255, 80, 95, 0.95)',
    'rgba(255, 22, 48, 0.42)',
    'rgba(255, 10, 30, 0)'
  );
  const underglowTex = createGlowTexture(
    'rgba(255, 255, 255, 0.9)',
    'rgba(255, 255, 255, 0.35)',
    'rgba(255, 255, 255, 0)'
  );
  const shadowGeo = new THREE.PlaneGeometry(1, 1);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: getFeatheredShadowTexture(),
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  const underglowGeo = new THREE.PlaneGeometry(2.8, 5.6);

  // Map<sessionId, RemoteEntity>
  const entities = new Map();
  let flashClock = 0;

  function applyOverlapGhost(entity, isOverlapping) {
    if (entity.isOverlapping === isOverlapping) return;
    entity.isOverlapping = isOverlapping;
    const list = entity.ghostMaterials;
    for (let i = 0; i < list.length; i++) {
      const entry = list[i];
      if (isOverlapping) {
        entry.mat.transparent = true;
        entry.mat.opacity = Math.min(entry.baseOpacity, 0.45);
      } else {
        entry.mat.transparent = entry.baseTransparent;
        entry.mat.opacity = entry.baseOpacity;
        entry.mat.depthWrite = entry.baseDepthWrite;
      }
    }
  }

  function createEntity(snap) {
    const root = new THREE.Group();
    root.visible = false;
    container.add(root);

    // Subtle player-colored underglow strip so multiplayer racers stand out clearly from AI traffic!
    const underMat = new THREE.MeshBasicMaterial({
      map: underglowTex,
      color: new THREE.Color(snap.color || '#38e8ff'),
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const underglow = new THREE.Mesh(underglowGeo, underMat);
    underglow.rotation.x = -Math.PI / 2;
    underglow.position.y = 0.035;
    root.add(underglow);

    // Always-visible floating racer nameplate above roof (never obscured by fog or geometry!)
    const labelTex = createNameplateTexture(snap.name, snap.color);
    const labelMat = new THREE.SpriteMaterial({
      map: labelTex,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      fog: false,
    });
    const nameplate = new THREE.Sprite(labelMat);
    nameplate.position.set(0, 2.05, 0);
    nameplate.scale.set(2.45, 0.56, 1);
    nameplate.renderOrder = 20;
    nameplate.frustumCulled = false;
    root.add(nameplate);

    const fallback = buildFallbackRemoteCar(snap.color, shadowGeo, shadowMat);
    root.add(fallback.root);

    const entity = {
      sessionId: snap.sessionId,
      name: snap.name,
      color: snap.color,
      carId: snap.carId || 'ateca',
      root,
      carWrapper: fallback.root,
      disposeWrapper: fallback.dispose,
      steerPivots: fallback.steerPivots,
      spinMeshes: fallback.spinMeshes,
      brakeLightMats: fallback.brakeLightMats,
      tailGlowMat: fallback.tailGlowMat,
      tailSpriteL: null,
      tailSpriteR: null,
      ghostMaterials: fallback.ghostMaterials,
      isOverlapping: false,
      emergencyBrakeActive: false,
      underglow,
      nameplate,
      labelTex,
      // Smooth interpolated display state
      displayX: snap.x,
      displayZ: snap.z,
      displayYaw: snap.yaw,
      displaySpeed: snap.speed,
      displaySteer: snap.steer,
      displayBrake: snap.brake,
      wheelSpin: 0,
      modelToken: 0,
      disposed: false,
    };

    upgradeEntityModel(entity, entity.carId);
    return entity;
  }

  function upgradeEntityModel(entity, carId) {
    const token = ++entity.modelToken;
    loadRemoteCarRig(carId, warmGlow, redGlow)
      .then((rig) => {
        if (!rig || entity.disposed || entity.modelToken !== token) {
          if (rig && typeof rig.dispose === 'function') rig.dispose();
          return;
        }

        entity.root.remove(entity.carWrapper);
        if (entity.disposeWrapper) {
          entity.disposeWrapper();
        }

        entity.root.add(rig.root);
        entity.carWrapper = rig.root;
        entity.disposeWrapper = rig.dispose;
        entity.steerPivots = rig.steerPivots || [];
        entity.spinMeshes = rig.spinMeshes || [];
        entity.brakeLightMats = rig.brakeLightMats || rig.taillightMats || [];
        entity.tailGlowMat = rig.tailGlowMat || null;
        entity.tailSpriteL = rig.tailSpriteL || null;
        entity.tailSpriteR = rig.tailSpriteR || null;
        entity.ghostMaterials = rig.ghostMaterials || [];

        const prevOverlap = entity.isOverlapping;
        entity.isOverlapping = false;
        if (prevOverlap) {
          applyOverlapGhost(entity, true);
        }

        // Pre-compile remote car shaders asynchronously so first appearance / respawn never stalls!
        if (onWarmUp) {
          onWarmUp(entity.root);
        }
      })
      .catch(() => {
        // Fallback mesh stays cleanly visible
      });
  }

  function removeEntity(sid) {
    const entity = entities.get(sid);
    if (!entity) return;
    entity.disposed = true;
    container.remove(entity.root);
    if (entity.disposeWrapper) {
      entity.disposeWrapper();
      entity.disposeWrapper = null;
    }
    if (entity.underglow && entity.underglow.material) {
      entity.underglow.material.dispose();
    }
    if (entity.nameplate && entity.nameplate.material) {
      entity.nameplate.material.dispose();
    }
    if (entity.labelTex) {
      entity.labelTex.dispose();
      entity.labelTex = null;
    }
    entities.delete(sid);
  }

  function clear() {
    for (const sid of Array.from(entities.keys())) {
      removeEntity(sid);
    }
  }

  function update(dt, localPhysicsState, remotePlayersMap, selfSessionId, rearViewActive = false) {
    if (!remotePlayersMap || !selfSessionId) {
      if (entities.size > 0) clear();
      return;
    }

    const now = performance.now();
    flashClock += dt;

    // Remove disconnected players
    for (const sid of Array.from(entities.keys())) {
      if (sid === selfSessionId || !remotePlayersMap.has(sid)) {
        removeEntity(sid);
      }
    }

    // Add / interpolate connected remote players
    const localDist = localPhysicsState.distance;
    const localX = localPhysicsState.x;
    const dampXY = 1 - Math.exp(-14 * dt);
    const dampZ = 1 - Math.exp(-12 * dt);

    remotePlayersMap.forEach((snap, sid) => {
      if (sid === selfSessionId) return;

      let entity = entities.get(sid);
      if (!entity) {
        entity = createEntity(snap);
        entities.set(sid, entity);
      }

      // Update nameplate or car model if player changed car/name
      if (snap.name !== entity.name || snap.color !== entity.color) {
        entity.name = snap.name;
        entity.color = snap.color;
        if (entity.labelTex) entity.labelTex.dispose();
        entity.labelTex = createNameplateTexture(snap.name, snap.color);
        entity.nameplate.material.map = entity.labelTex;
        entity.nameplate.material.needsUpdate = true;
        entity.underglow.material.color.set(snap.color || '#38e8ff');
      }
      if (snap.carId && snap.carId !== entity.carId) {
        entity.carId = snap.carId;
        upgradeEntityModel(entity, snap.carId);
      }

      // Velocity dead-reckoning between 20 Hz server snapshots (clamped to <= 150ms)
      const ageSec = Math.min(0.15, Math.max(0, (now - snap.receivedAt) * 0.001));
      const targetZ = snap.z + snap.speed * ageSec;
      const targetX = snap.x;

      // Snap cleanly on big respawns (> 45m jump), otherwise smoothly damp at 60-144 FPS
      if (Math.abs(targetZ - entity.displayZ) > 45) {
        entity.displayX = targetX;
        entity.displayZ = targetZ;
        entity.displayYaw = snap.yaw;
        entity.emergencyBrakeActive = false;
      } else {
        entity.displayX += (targetX - entity.displayX) * dampXY;
        entity.displayZ += (targetZ - entity.displayZ) * dampZ;
        entity.displayYaw += (snap.yaw - entity.displayYaw) * dampXY;
      }

      entity.displaySpeed += (snap.speed - entity.displaySpeed) * dampXY;
      entity.displaySteer += (snap.steer - entity.displaySteer) * dampXY;
      entity.displayBrake += (snap.brake - entity.displayBrake) * dampXY;

      // Relative Z in local highway space (ahead = -Z, behind = +Z)
      // Forward view: show friends ahead (even beyond fog / 380m horizon!) and cull behind camera (+16m).
      // Rear POV (V): show friends behind (even beyond fog / 380m horizon!) and cull ahead of rear camera (-16m).
      const relZ = localDist - entity.displayZ;
      if (rearViewActive) {
        if (relZ <= -16) {
          entity.root.visible = false;
          return;
        }
      } else if (relZ >= 16) {
        entity.root.visible = false;
        return;
      }

      entity.root.visible = true;
      const carInMeshRange = rearViewActive ? relZ < 340 : relZ > -340;
      const clampedZ = carInMeshRange ? relZ : rearViewActive ? 335 : -335;
      projectHighwayPoint(entity.displayX, 0, -clampedZ, _remoteProj);
      entity.root.position.set(_remoteProj.x, _remoteProj.y, _remoteProj.z);
      entity.root.rotation.order = 'YXZ';
      entity.root.rotation.y = -_remoteProj.heading + entity.displayYaw;
      entity.root.rotation.x = _remoteProj.pitch;

      // Distance-scaled nameplate stays crisp & legible whether ahead or chasing behind in Rear POV!
      const dx = entity.displayX - localX;
      const distToCam = Math.hypot(dx, rearViewActive ? clampedZ + 6 : clampedZ - 6);
      const npScale = Math.max(1.0, Math.min(8.5, 0.72 + distToCam * 0.032));
      entity.nameplate.visible = true;
      entity.nameplate.position.set(0, 2.05 + Math.min(4.8, distToCam * 0.015), 0);
      entity.nameplate.scale.set(2.45 * npScale, 0.56 * npScale, 1);

      entity.carWrapper.visible = carInMeshRange;
      entity.underglow.visible = carInMeshRange;
      if (!carInMeshRange) return;

      // Spin wheels & steer front wheels smoothly
      entity.wheelSpin += entity.displaySpeed * dt * 2.85;
      const steerRad = -entity.displaySteer * 0.34;
      for (let i = 0; i < entity.steerPivots.length; i++) {
        entity.steerPivots[i].rotation.y = steerRad;
      }
      for (let i = 0; i < entity.spinMeshes.length; i++) {
        entity.spinMeshes[i].rotation.x = -entity.wheelSpin;
      }

      // Brake lights glow brighter when braking — and flash rapidly (ESS) when braking from >= 200 km/h!
      const isBraking = entity.displayBrake > 0.12;
      const peakSpeedKmh = Math.max(entity.displaySpeed, snap.speed) * 3.6;
      const curSpeedKmh = entity.displaySpeed * 3.6;
      if (!isBraking || curSpeedKmh < 55) {
        entity.emergencyBrakeActive = false;
      } else if (peakSpeedKmh >= 200) {
        entity.emergencyBrakeActive = true;
      }

      let brakeGlow = 2.0;
      let tailOpacity = 0.34;
      let tailSx = 0.66;
      let tailSy = 0.32;
      if (isBraking && entity.emergencyBrakeActive) {
        const flashOn = Math.floor(flashClock * 14) % 2 === 0;
        brakeGlow = flashOn ? 6.5 : 0.35;
        tailOpacity = flashOn ? 0.92 : 0.04;
        tailSx = flashOn ? 1.24 : 0.42;
        tailSy = flashOn ? 0.62 : 0.2;
      } else if (isBraking) {
        brakeGlow = 4.8;
        tailOpacity = 0.72;
        tailSx = 1.02;
        tailSy = 0.5;
      }

      for (let i = 0; i < entity.brakeLightMats.length; i++) {
        const bm = entity.brakeLightMats[i];
        if (bm && bm.emissiveIntensity !== undefined) {
          bm.emissiveIntensity = brakeGlow;
        }
      }
      if (entity.tailGlowMat) {
        entity.tailGlowMat.opacity = tailOpacity;
      }
      if (entity.tailSpriteL) {
        entity.tailSpriteL.scale.set(tailSx, tailSy, 1);
      }
      if (entity.tailSpriteR) {
        entity.tailSpriteR.scale.set(tailSx, tailSy, 1);
      }

      // Opaque by default for crisp visuals & hardware Early-Z; ghost-fade ONLY when closely overlapping local car
      const distSq = dx * dx + relZ * relZ;
      applyOverlapGhost(entity, distSq < 24);
    });
  }

  return {
    update,
    clear,
    getVisibleCount: () => {
      let n = 0;
      entities.forEach((e) => {
        if (e.root.visible) n++;
      });
      return n;
    },
    getEntityCount: () => entities.size,
  };
}
