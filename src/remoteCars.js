// Smoothly interpolated, ghosted remote player car renderer (60-144 FPS)
// Remote cars never collide with the local player while local AI traffic collisions stay active.

import * as THREE from 'three';
import { loadPlayerCarGLB, getFeatheredShadowTexture } from './carModels.js';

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
  c.width = 360;
  c.height = 80;
  const ctx = c.getContext('2d');

  const label = String(name || 'RACER').slice(0, 14).toUpperCase();
  ctx.font = '900 30px "Segoe UI", Roboto, Arial, sans-serif';
  const textW = Math.min(260, ctx.measureText(label).width);
  const pillW = Math.max(132, Math.min(344, textW + 72));
  const pillX = (c.width - pillW) * 0.5;
  const pillY = 12;
  const pillH = 56;

  // Dark translucent pill background centered cleanly around the name
  ctx.fillStyle = 'rgba(7, 10, 20, 0.88)';
  ctx.beginPath();
  ctx.roundRect(pillX, pillY, pillW, pillH, 20);
  ctx.fill();

  // Player-colored border accent
  ctx.strokeStyle = colorHex || '#38e8ff';
  ctx.lineWidth = 3.5;
  ctx.stroke();

  // Glowing color dot
  ctx.fillStyle = colorHex || '#38e8ff';
  ctx.beginPath();
  ctx.arc(pillX + 26, 40, 9, 0, Math.PI * 2);
  ctx.fill();

  // Crisp uppercase racer name
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(label, pillX + 46, 41);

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

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: colorHex || '#38e8ff',
    roughness: 0.2,
    metalness: 0.65,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    transparent: true,
    opacity: 0.86,
  });

  const lower = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.56, 4.55), paintMat);
  lower.position.y = 0.56;
  bodyGroup.add(lower);

  const cabinMat = new THREE.MeshPhysicalMaterial({
    color: 0x0a1020,
    roughness: 0.08,
    metalness: 0.2,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.86,
  });
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.46, 2.0), cabinMat);
  cabin.position.set(0, 1.04, 0.12);
  bodyGroup.add(cabin);

  const tailMat = new THREE.MeshStandardMaterial({
    color: 0xff1a36,
    emissive: 0xff1632,
    emissiveIntensity: 2.0,
    roughness: 0.2,
    transparent: true,
    opacity: 0.92,
  });
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.12, 0.08), tailMat);
  tailBar.position.set(0, 0.7, 2.28);
  bodyGroup.add(tailBar);

  const headMat = new THREE.MeshBasicMaterial({ color: 0xeaf6ff });
  const headL = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.11, 0.08), headMat);
  headL.position.set(-0.66, 0.62, -2.28);
  const headR = headL.clone();
  headR.position.x = 0.66;
  bodyGroup.add(headL, headR);

  return {
    root,
    bodyGroup,
    steerPivots: [],
    spinMeshes: [],
    brakeLightMats: [tailMat],
    taillightMats: [tailMat],
    ghostMaterials: [paintMat, cabinMat, tailMat],
  };
}

export function createRemoteCars(threeScene) {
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

  // Map<sessionId, RemoteEntity>
  const entities = new Map();

  function applyGhostSetup(rigRoot) {
    const ghostMaterials = [];
    rigRoot.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      obj.castShadow = false;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const cloned = mats.map((m) => {
        if (!m || typeof m.clone !== 'function') return m;
        const copy = m.clone();
        copy.transparent = true;
        copy.opacity = Math.min(copy.opacity ?? 1, 0.88);
        ghostMaterials.push({ mat: copy, baseOpacity: copy.opacity });
        return copy;
      });
      obj.material = Array.isArray(obj.material) ? cloned : cloned[0];
    });
    return ghostMaterials;
  }

  function createEntity(snap) {
    const root = new THREE.Group();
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
    const underglow = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 5.6), underMat);
    underglow.rotation.x = -Math.PI / 2;
    underglow.position.y = 0.035;
    root.add(underglow);

    // Floating racer nameplate above roof
    const labelTex = createNameplateTexture(snap.name, snap.color);
    const labelMat = new THREE.SpriteMaterial({
      map: labelTex,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    const nameplate = new THREE.Sprite(labelMat);
    nameplate.position.set(0, 2.05, 0);
    nameplate.scale.set(2.35, 0.53, 1);
    nameplate.renderOrder = 10;
    root.add(nameplate);

    const fallback = buildFallbackRemoteCar(snap.color, shadowGeo, shadowMat);
    root.add(fallback.root);

    const entity = {
      sessionId: snap.sessionId,
      name: snap.name,
      color: snap.color,
      carId: snap.carId || 'gt3rs',
      root,
      carWrapper: fallback.root,
      steerPivots: fallback.steerPivots,
      spinMeshes: fallback.spinMeshes,
      brakeLightMats: fallback.brakeLightMats,
      ghostMaterials: fallback.ghostMaterials.map((m) => ({ mat: m, baseOpacity: m.opacity })),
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
    loadPlayerCarGLB(carId, warmGlow, redGlow)
      .then((rig) => {
        if (!rig || entity.disposed || entity.modelToken !== token) return;
        // Disable expensive SpotLight / exhaust flames on remote ghost cars to keep 120+ FPS silky
        if (rig.headlightSpot) rig.headlightSpot.visible = false;
        if (rig.headlightBeam) rig.headlightBeam.visible = false;
        if (rig.exhaustFlames) {
          for (let i = 0; i < rig.exhaustFlames.length; i++) {
            rig.exhaustFlames[i].visible = false;
          }
        }
        const ghostMaterials = applyGhostSetup(rig.root);

        entity.root.remove(entity.carWrapper);
        entity.root.add(rig.root);
        entity.carWrapper = rig.root;
        entity.steerPivots = rig.steerPivots || [];
        entity.spinMeshes = rig.spinMeshes || [];
        entity.brakeLightMats = rig.brakeLightMats || rig.taillightMats || [];
        entity.ghostMaterials = ghostMaterials;
      })
      .catch(() => {
        // Fallback clearcoat mesh stays cleanly visible
      });
  }

  function removeEntity(sid) {
    const entity = entities.get(sid);
    if (!entity) return;
    entity.disposed = true;
    container.remove(entity.root);
    if (entity.labelTex) entity.labelTex.dispose();
    entities.delete(sid);
  }

  function clear() {
    for (const sid of Array.from(entities.keys())) {
      removeEntity(sid);
    }
  }

  function update(dt, localPhysicsState, remotePlayersMap, selfSessionId) {
    if (!remotePlayersMap || !selfSessionId) {
      if (entities.size > 0) clear();
      return;
    }

    const now = performance.now();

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
      } else {
        entity.displayX += (targetX - entity.displayX) * dampXY;
        entity.displayZ += (targetZ - entity.displayZ) * dampZ;
        entity.displayYaw += (snap.yaw - entity.displayYaw) * dampXY;
      }

      entity.displaySpeed += (snap.speed - entity.displaySpeed) * dampXY;
      entity.displaySteer += (snap.steer - entity.displaySteer) * dampXY;
      entity.displayBrake += (snap.brake - entity.displayBrake) * dampXY;

      // Relative Z in local highway space (ahead = -Z, behind = +Z)
      const relZ = localDist - entity.displayZ;
      const inView = relZ > -360 && relZ < 90;
      entity.root.visible = inView;
      if (!inView) return;

      entity.root.position.set(entity.displayX, 0, relZ);
      entity.root.rotation.y = entity.displayYaw;

      // Spin wheels & steer front wheels smoothly
      entity.wheelSpin += entity.displaySpeed * dt * 2.85;
      const steerRad = -entity.displaySteer * 0.34;
      for (let i = 0; i < entity.steerPivots.length; i++) {
        entity.steerPivots[i].rotation.y = steerRad;
      }
      for (let i = 0; i < entity.spinMeshes.length; i++) {
        entity.spinMeshes[i].rotation.x = -entity.wheelSpin;
      }

      // Brake lights glow brighter when braking
      const brakeGlow = entity.displayBrake > 0.12 ? 3.2 : 1.1;
      for (let i = 0; i < entity.brakeLightMats.length; i++) {
        const bm = entity.brakeLightMats[i];
        if (bm && bm.emissiveIntensity !== undefined) {
          bm.emissiveIntensity = brakeGlow;
        }
      }

      // Ghosted transparency: extra-transparent when closely overlapping local car so view stays clear
      const dx = entity.displayX - localX;
      const distSq = dx * dx + relZ * relZ;
      const overlapFactor = distSq < 22 ? 0.52 : 1.0;
      for (let i = 0; i < entity.ghostMaterials.length; i++) {
        const entry = entity.ghostMaterials[i];
        entry.mat.opacity = entry.baseOpacity * overlapFactor;
      }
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
