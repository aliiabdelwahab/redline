import * as THREE from 'three';
import {
  LANE_COUNT,
  LANE_CENTERS,
  PLAYER_HALF_W,
  PLAYER_HALF_L,
} from './physics.js';

const POOL_SIZE = 18;
const SPAWN_Z_MIN = -265;
const SPAWN_Z_MAX = -315;
const DESPAWN_Z_BEHIND = 34;
const DESPAWN_Z_AHEAD = -345;

// Realistic multi-lane highway cruising speeds (m/s): left lanes faster, right lanes slower
const LANE_SPEED_MIN = [36, 31, 26, 21];
const LANE_SPEED_MAX = [46, 40, 34, 28];

const VEHICLE_SPECS = [
  { type: 'sedan', w: 1.86, h: 1.38, l: 4.5, cabL: 2.05, cabY: 1.05, cabZ: 0.1 },
  { type: 'coupe', w: 1.9, h: 1.28, l: 4.35, cabL: 1.85, cabY: 0.98, cabZ: 0.18 },
  { type: 'suv', w: 2.02, h: 1.72, l: 4.78, cabL: 2.75, cabY: 1.24, cabZ: 0.25 },
  { type: 'van', w: 2.12, h: 2.18, l: 5.55, cabL: 4.1, cabY: 1.44, cabZ: 0.35 },
];

const TRAFFIC_COLORS = [
  0xd8e0ec, // pearl white-silver
  0x2c3852, // midnight navy
  0x566175, // metallic gunmetal
  0x1d3b32, // dark british racing green
  0x6e2430, // burgundy
  0x8a95a8, // silver
  0xd4a428, // urban cab gold
  0x1d222e, // stealth black
];

function buildTrafficMesh(spec, paintHex, shared) {
  const root = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: paintHex,
    roughness: 0.34,
    metalness: 0.56,
  });

  // Ground contact shadow
  const shadow = new THREE.Mesh(shared.shadowGeo, shared.shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(spec.w * 1.15, spec.l * 1.08, 1);
  shadow.position.y = 0.025;
  root.add(shadow);

  // Lower body
  const lowerH = spec.type === 'van' ? 0.72 : 0.58;
  const lower = new THREE.Mesh(new THREE.BoxGeometry(spec.w, lowerH, spec.l), bodyMat);
  lower.position.y = 0.28 + lowerH * 0.5;
  root.add(lower);

  // Upper cabin / cargo box
  const cabW = spec.type === 'van' ? spec.w * 0.96 : spec.w * 0.84;
  const cabH = spec.h - lowerH - 0.16;
  const cab = new THREE.Mesh(
    new THREE.BoxGeometry(cabW, Math.max(0.36, cabH), spec.cabL),
    spec.type === 'van' ? bodyMat : shared.glassMat
  );
  cab.position.set(0, spec.cabY, spec.cabZ);
  root.add(cab);

  if (spec.type !== 'van') {
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(cabW * 0.94, 0.08, spec.cabL * 0.86),
      bodyMat
    );
    roof.position.set(0, spec.cabY + cabH * 0.5 + 0.02, spec.cabZ);
    root.add(roof);
  } else {
    // Van front windshield
    const vanGlass = new THREE.Mesh(
      new THREE.BoxGeometry(cabW * 0.88, 0.54, 0.08),
      shared.glassMat
    );
    vanGlass.position.set(0, 1.48, -spec.l * 0.5 + 0.34);
    root.add(vanGlass);
  }

  // Headlights (front = -Z)
  const hlL = new THREE.Mesh(shared.lightBarGeo, shared.headlightMat);
  hlL.position.set(-spec.w * 0.34, 0.62, -spec.l * 0.5 - 0.01);
  const hlR = new THREE.Mesh(shared.lightBarGeo, shared.headlightMat);
  hlR.position.set(spec.w * 0.34, 0.62, -spec.l * 0.5 - 0.01);
  root.add(hlL, hlR);

  // Bright Crimson Tail Lights (rear = +Z, clearly visible from afar in night fog!)
  const tlL = new THREE.Mesh(shared.tailBarGeo, shared.taillightMat);
  tlL.position.set(-spec.w * 0.35, 0.66, spec.l * 0.5 + 0.01);
  const tlR = new THREE.Mesh(shared.tailBarGeo, shared.taillightMat);
  tlR.position.set(spec.w * 0.35, 0.66, spec.l * 0.5 + 0.01);
  root.add(tlL, tlR);

  // Amber turn signal indicators (blink before lane change)
  const blinkL = new THREE.Mesh(shared.blinkGeo, shared.blinkMat);
  blinkL.position.set(-spec.w * 0.45, 0.66, spec.l * 0.5 + 0.02);
  blinkL.visible = false;
  const blinkR = new THREE.Mesh(shared.blinkGeo, shared.blinkMat);
  blinkR.position.set(spec.w * 0.45, 0.66, spec.l * 0.5 + 0.02);
  blinkR.visible = false;
  root.add(blinkL, blinkR);

  // 4 Simple dark wheels
  const wheelZ = spec.l * 0.31;
  const wheelX = spec.w * 0.47;
  const wheelOffsets = [
    [-wheelX, 0.32, -wheelZ],
    [wheelX, 0.32, -wheelZ],
    [-wheelX, 0.32, wheelZ],
    [wheelX, 0.32, wheelZ],
  ];
  for (let i = 0; i < 4; i++) {
    const w = new THREE.Mesh(shared.wheelGeo, shared.tireMat);
    w.position.set(wheelOffsets[i][0], wheelOffsets[i][1], wheelOffsets[i][2]);
    root.add(w);
  }

  return { root, blinkL, blinkR };
}

export function createTraffic(threeScene) {
  const shared = {
    shadowGeo: new THREE.PlaneGeometry(1, 1),
    shadowMat: new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    }),
    glassMat: new THREE.MeshStandardMaterial({
      color: 0x0a1020,
      roughness: 0.16,
      metalness: 0.82,
    }),
    headlightMat: new THREE.MeshBasicMaterial({ color: 0xf0f6ff }),
    taillightMat: new THREE.MeshBasicMaterial({ color: 0xff1e3c }),
    blinkMat: new THREE.MeshBasicMaterial({ color: 0xffaa18 }),
    lightBarGeo: new THREE.BoxGeometry(0.38, 0.12, 0.06),
    tailBarGeo: new THREE.BoxGeometry(0.42, 0.14, 0.06),
    blinkGeo: new THREE.BoxGeometry(0.14, 0.14, 0.07),
    wheelGeo: (() => {
      const g = new THREE.CylinderGeometry(0.32, 0.32, 0.24, 10);
      g.rotateZ(Math.PI / 2);
      return g;
    })(),
    tireMat: new THREE.MeshStandardMaterial({ color: 0x101217, roughness: 0.85 }),
  };

  // Pre-allocate full vehicle pool (zero runtime allocations!)
  const pool = [];
  for (let i = 0; i < POOL_SIZE; i++) {
    const spec = VEHICLE_SPECS[i % VEHICLE_SPECS.length];
    const color = TRAFFIC_COLORS[i % TRAFFIC_COLORS.length];
    const built = buildTrafficMesh(spec, color, shared);
    built.root.visible = false;
    threeScene.add(built.root);

    pool.push({
      mesh: built.root,
      blinkL: built.blinkL,
      blinkR: built.blinkR,
      active: false,
      halfW: spec.w * 0.5,
      halfL: spec.l * 0.5,
      lane: 0,
      targetLane: 0,
      x: 0,
      zRel: -280,
      speed: 30,
      desiredSpeed: 30,
      nearMissed: false,
      minLatClearance: 99,
      passedTrack: false,
      laneChangeDelay: 0,
      laneChangeDir: 0,
      blinkTimer: 0,
    });
  }

  // Persistent scoring/combo state & single reusable result struct
  let combo = 1;
  let comboTimer = 0;
  let maxCombo = 1;
  let nearMissCount = 0;
  const COMBO_DURATION = 4.2;

  let spawnCooldown = 0.4;
  let elapsedDriving = 0;

  const stepResult = {
    collided: false,
    impactSide: 0,
    nearMissTriggered: false,
    nearMissTier: 0,
    nearMissPoints: 0,
    combo: 1,
    comboRatio: 0,
    nearMissCount: 0,
    maxCombo: 1,
    tcsOffBonus: false,
  };

  function isLaneClearAtZ(lane, zPos, minGap, ignoreCar) {
    for (let i = 0; i < POOL_SIZE; i++) {
      const other = pool[i];
      if (!other.active || other === ignoreCar) continue;
      if (other.lane === lane || other.targetLane === lane) {
        if (Math.abs(other.zRel - zPos) < minGap) return false;
      }
    }
    return true;
  }

  // Fairness rule: never block all 4 lanes within ±26m longitudinally
  function wouldBlockAllLanes(candidateLane, zPos) {
    let blockedMask = 1 << candidateLane;
    for (let i = 0; i < POOL_SIZE; i++) {
      const c = pool[i];
      if (!c.active) continue;
      if (Math.abs(c.zRel - zPos) < 26) {
        blockedMask |= 1 << c.lane;
        blockedMask |= 1 << c.targetLane;
      }
    }
    return blockedMask === (1 << LANE_COUNT) - 1;
  }

  function spawnOne(zOverride) {
    // Pick an inactive car from pool
    let car = null;
    const startIdx = Math.floor(Math.random() * POOL_SIZE);
    for (let k = 0; k < POOL_SIZE; k++) {
      const candidate = pool[(startIdx + k) % POOL_SIZE];
      if (!candidate.active) {
        car = candidate;
        break;
      }
    }
    if (!car) return false;

    const zPos = zOverride !== undefined
      ? zOverride
      : SPAWN_Z_MIN - Math.random() * (SPAWN_Z_MIN - SPAWN_Z_MAX);

    // Shuffle starting lane check
    const startLane = Math.floor(Math.random() * LANE_COUNT);
    for (let l = 0; l < LANE_COUNT; l++) {
      const lane = (startLane + l) % LANE_COUNT;
      if (!isLaneClearAtZ(lane, zPos, 32, null)) continue;
      if (wouldBlockAllLanes(lane, zPos)) continue;

      car.active = true;
      car.lane = lane;
      car.targetLane = lane;
      car.x = LANE_CENTERS[lane];
      car.zRel = zPos;
      const minSpd = LANE_SPEED_MIN[lane];
      const maxSpd = LANE_SPEED_MAX[lane];
      car.desiredSpeed = minSpd + Math.random() * (maxSpd - minSpd);
      car.speed = car.desiredSpeed;
      car.nearMissed = false;
      car.minLatClearance = 99;
      car.passedTrack = false;
      car.laneChangeDelay = 2.8 + Math.random() * 5.0;
      car.laneChangeDir = 0;
      car.blinkTimer = 0;
      car.blinkL.visible = false;
      car.blinkR.visible = false;
      car.mesh.position.set(car.x, 0, car.zRel);
      car.mesh.rotation.y = 0;
      car.mesh.visible = true;
      return true;
    }

    return false;
  }

  function reset(seedTraffic) {
    for (let i = 0; i < POOL_SIZE; i++) {
      const c = pool[i];
      c.active = false;
      c.mesh.visible = false;
      c.blinkL.visible = false;
      c.blinkR.visible = false;
    }
    combo = 1;
    comboTimer = 0;
    maxCombo = 1;
    nearMissCount = 0;
    elapsedDriving = 0;
    spawnCooldown = 0.25;

    if (seedTraffic) {
      // Seed well-spaced ahead traffic so highway immediately feels alive!
      const seedZ = [-78, -112, -145, -178, -210, -242, -276];
      for (let i = 0; i < seedZ.length; i++) {
        spawnOne(seedZ[i]);
      }
    }
  }

  function update(dt, physicsState, isPlaying, beamsHighOrStrobe = false) {
    stepResult.collided = false;
    stepResult.impactSide = 0;
    stepResult.nearMissTriggered = false;
    stepResult.nearMissTier = 0;
    stepResult.nearMissPoints = 0;
    stepResult.tcsOffBonus = false;

    if (isPlaying && !physicsState.crashed) {
      elapsedDriving += dt;
    }

    // Decay near-miss combo timer
    if (comboTimer > 0) {
      comboTimer -= dt;
      if (comboTimer <= 0) {
        comboTimer = 0;
        combo = 1;
      }
    }

    // Dynamic spawn pacing: scales up smoothly as speed & run duration grow
    const difficulty = Math.min(1, elapsedDriving / 90);
    const activeCount = countActive();
    const targetActive = isPlaying ? Math.round(9 + difficulty * 6) : 7;

    spawnCooldown -= dt;
    if (spawnCooldown <= 0 && activeCount < targetActive) {
      spawnOne(undefined);
      const speedBias = Math.max(0.32, 1.05 - physicsState.speed / 120 - difficulty * 0.25);
      spawnCooldown = speedBias * (0.55 + Math.random() * 0.55);
    }

    const pX = physicsState.x;
    const pSpd = physicsState.speed;

    for (let i = 0; i < POOL_SIZE; i++) {
      const car = pool[i];
      if (!car.active) continue;

      // Keep safe spacing behind any slower car ahead in the same lane
      let leadSpeed = car.desiredSpeed;
      for (let j = 0; j < POOL_SIZE; j++) {
        if (i === j) continue;
        const other = pool[j];
        if (!other.active) continue;
        if (other.lane === car.lane || other.targetLane === car.lane) {
          const distAhead = car.zRel - other.zRel; // positive when 'other' is ahead (more negative zRel)
          if (distAhead > 0 && distAhead < 22) {
            if (other.speed < leadSpeed) leadSpeed = other.speed * 0.96;
          }
        }
      }
      car.speed += (leadSpeed - car.speed) * Math.min(1, 4 * dt);

      // "No Hesi" Autobahn courtesy: flashing HIGH beams or STROBE makes slower traffic ahead try to yield!
      if (
        isPlaying &&
        beamsHighOrStrobe &&
        !physicsState.crashed &&
        car.laneChangeDir === 0 &&
        car.zRel < -18 &&
        car.zRel > -74 &&
        Math.abs(car.x - pX) < 1.9 &&
        pSpd > car.speed + 6
      ) {
        // Prefer yielding right first, else left
        const prefDir = car.lane < LANE_COUNT - 1 ? 1 : -1;
        const altDir = -prefDir;
        const firstLane = car.lane + prefDir;
        const secondLane = car.lane + altDir;
        if (
          firstLane >= 0 &&
          firstLane < LANE_COUNT &&
          isLaneClearAtZ(firstLane, car.zRel, 26, car) &&
          !wouldBlockAllLanes(firstLane, car.zRel)
        ) {
          car.laneChangeDir = prefDir;
          car.blinkTimer = 0.28;
        } else if (
          secondLane >= 0 &&
          secondLane < LANE_COUNT &&
          isLaneClearAtZ(secondLane, car.zRel, 26, car) &&
          !wouldBlockAllLanes(secondLane, car.zRel)
        ) {
          car.laneChangeDir = altDir;
          car.blinkTimer = 0.28;
        }
      }

      // Occasional signaled lane change when far enough ahead of the player
      if (isPlaying && !physicsState.crashed && car.zRel < -48 && car.zRel > -210) {
        if (car.laneChangeDir === 0) {
          car.laneChangeDelay -= dt;
          if (car.laneChangeDelay <= 0) {
            car.laneChangeDelay = 5.5 + Math.random() * 6.0;
            const dir = Math.random() < 0.5 ? -1 : 1;
            const nextLane = car.lane + dir;
            if (
              nextLane >= 0 &&
              nextLane < LANE_COUNT &&
              isLaneClearAtZ(nextLane, car.zRel, 34, car) &&
              !wouldBlockAllLanes(nextLane, car.zRel)
            ) {
              car.laneChangeDir = dir;
              car.blinkTimer = 0.75; // blink amber signal before moving over
            }
          }
        } else if (car.blinkTimer > 0) {
          car.blinkTimer -= dt;
          const flashOn = Math.floor(car.blinkTimer * 10) % 2 === 0;
          car.blinkL.visible = car.laneChangeDir < 0 && flashOn;
          car.blinkR.visible = car.laneChangeDir > 0 && flashOn;
          if (car.blinkTimer <= 0) {
            const nextLane = car.lane + car.laneChangeDir;
            if (isLaneClearAtZ(nextLane, car.zRel, 28, car) && !wouldBlockAllLanes(nextLane, car.zRel)) {
              car.targetLane = nextLane;
            } else {
              car.laneChangeDir = 0;
              car.blinkL.visible = false;
              car.blinkR.visible = false;
            }
          }
        }
      }

      // During menu showcase, gracefully shift traffic out of the hero car's lane
      if (!isPlaying && car.zRel > -52 && car.zRel < 8 && Math.abs(car.x - pX) < 2.5) {
        const altLane = car.lane === 0 ? 1 : car.lane === LANE_COUNT - 1 ? LANE_COUNT - 2 : car.lane + (car.x >= pX ? 1 : -1);
        if (altLane >= 0 && altLane < LANE_COUNT) {
          car.targetLane = altLane;
        }
      }

      // Smooth lateral movement during lane change
      const targetX = LANE_CENTERS[car.targetLane];
      const dxLane = targetX - car.x;
      if (Math.abs(dxLane) > 0.04) {
        const move = Math.sign(dxLane) * Math.min(Math.abs(dxLane), 2.9 * dt);
        car.x += move;
        car.mesh.rotation.y = -Math.sign(dxLane) * 0.07;
        const flashOn = Math.floor(elapsedDriving * 8) % 2 === 0;
        car.blinkL.visible = dxLane < 0 && flashOn;
        car.blinkR.visible = dxLane > 0 && flashOn;
      } else {
        car.x = targetX;
        car.lane = car.targetLane;
        car.mesh.rotation.y *= Math.exp(-10 * dt);
        if (car.blinkTimer <= 0) {
          car.laneChangeDir = 0;
          car.blinkL.visible = false;
          car.blinkR.visible = false;
        }
      }

      // Advance relative Z (positive = moving toward/past player)
      const prevZ = car.zRel;
      car.zRel += (pSpd - car.speed) * dt;
      car.mesh.position.set(car.x, 0, car.zRel);

      // Despawn when safely behind or way out of range ahead
      if (car.zRel > DESPAWN_Z_BEHIND || car.zRel < DESPAWN_Z_AHEAD) {
        car.active = false;
        car.mesh.visible = false;
        continue;
      }

      // Collision & Near-Miss checks (only during live driving)
      if (!isPlaying || physicsState.crashed) continue;

      const absDX = Math.abs(pX - car.x);
      const absDZ = Math.abs(car.zRel);

      // Fair, responsive collision bounds
      const hitHalfW = (PLAYER_HALF_W + car.halfW) * 0.87;
      const hitHalfL = (PLAYER_HALF_L + car.halfL) * 0.88;

      if (absDX < hitHalfW && absDZ < hitHalfL) {
        stepResult.collided = true;
        stepResult.impactSide = car.x >= pX ? 1 : -1;
        // Nudge hit traffic car slightly on collision for tactile impact
        car.speed = Math.max(12, car.speed - 6);
        continue;
      }

      // Track closest lateral clearance while passing alongside traffic car
      const overlapZ = PLAYER_HALF_L + car.halfL + 1.2;
      if (absDZ < overlapZ) {
        car.passedTrack = true;
        const latClearance = absDX - (PLAYER_HALF_W + car.halfW);
        if (latClearance < car.minLatClearance) {
          car.minLatClearance = latClearance;
        }
      }

      // Trigger Near-Miss right as the traffic car passes the player's nose/tail at speed!
      if (
        !car.nearMissed &&
        car.passedTrack &&
        prevZ < 1.2 &&
        car.zRel >= 1.2 &&
        pSpd >= 24 && // >= 86 km/h
        car.minLatClearance < 1.55
      ) {
        car.nearMissed = true;
        const clearance = Math.max(0, car.minLatClearance);
        let tier = 1;
        let basePts = 160;
        if (clearance < 0.45) {
          tier = 3; // NO HESI!
          basePts = 520;
        } else if (clearance < 0.9) {
          tier = 2; // RAZOR CLOSE
          basePts = 310;
        }

        combo = Math.min(12, combo + 1);
        if (combo > maxCombo) maxCombo = combo;
        comboTimer = COMBO_DURATION;
        nearMissCount += 1;

        const speedMult = 1 + pSpd / 52;
        const tcsOffMult = physicsState.tcsEnabled ? 1.0 : 1.25;
        const pts = basePts * speedMult * combo * tcsOffMult;

        stepResult.nearMissTriggered = true;
        stepResult.nearMissTier = tier;
        stepResult.nearMissPoints = pts;
        stepResult.tcsOffBonus = !physicsState.tcsEnabled;
      }
    }

    stepResult.combo = combo;
    stepResult.comboRatio = combo > 1 ? comboTimer / COMBO_DURATION : 0;
    stepResult.nearMissCount = nearMissCount;
    stepResult.maxCombo = maxCombo;
    return stepResult;
  }

  function countActive() {
    let n = 0;
    for (let i = 0; i < POOL_SIZE; i++) {
      if (pool[i].active) n++;
    }
    return n;
  }

  return {
    reset,
    update,
  };
}
