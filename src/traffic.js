import * as THREE from 'three';
import {
  LANE_COUNT,
  LANE_CENTERS,
  ROAD_HALF_WIDTH,
  PLAYER_HALF_W,
  PLAYER_HALF_L,
} from './physics.js';
import {
  TRAFFIC_MODEL_CONFIGS,
  loadTrafficPrototype,
  instantiateTrafficCar,
  getFeatheredShadowTexture,
} from './carModels.js';
import { attachCarLicensePlates } from './licensePlate.js';
import { projectHighwayPoint } from './highway.js';
import { PERF } from './perf.js';

const _trafficProj = { x: 0, y: 0, z: 0, heading: 0, pitch: 0 };

const POOL_SIZE = 28;
const SPAWN_Z_MIN = -265;
const SPAWN_Z_MAX = -315;
const DESPAWN_Z_BEHIND = 160;
const DESPAWN_Z_AHEAD = -345;

// Realistic 5-lane highway cruising speeds (m/s): left lanes faster, right lanes slower
const LANE_SPEED_MIN = [38, 34, 30, 25, 20];
const LANE_SPEED_MAX = [48, 43, 38, 33, 27];

// Deterministic shared multiplayer lane speeds & slot spacing (identical traffic across all clients)
const SHARED_LANE_SPEEDS = [42, 37, 32, 27, 22];
const SHARED_SLOT_SPACING = 96;

function hashSlot32(seed, lane, slotIndex) {
  let h = (seed ^ Math.imul(lane + 1, 0x9e3779b1) ^ Math.imul(slotIndex | 0, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

const VEHICLE_SPECS = [
  { type: 'sedan', w: 1.86, h: 1.38, l: 4.5, cabL: 2.05, cabY: 1.05, cabZ: 0.1 },
  { type: 'coupe', w: 1.9, h: 1.28, l: 4.35, cabL: 1.85, cabY: 0.98, cabZ: 0.18 },
  { type: 'suv', w: 2.02, h: 1.72, l: 4.78, cabL: 2.75, cabY: 1.24, cabZ: 0.25 },
  { type: 'van', w: 2.12, h: 2.18, l: 5.55, cabL: 4.1, cabY: 1.44, cabZ: 0.35 },
];

const TRAFFIC_COLORS = [
  0xdbe3ef, // pearl white-silver
  0x243452, // midnight navy metallic
  0x4f5a6e, // metallic gunmetal
  0x1a3a30, // dark british racing green
  0x6b1e2c, // deep burgundy metallic
  0x9aa5b8, // liquid silver
  0xc89a38, // champagne gold
  0x181c26, // obsidian black
  0x1d4685, // cobalt blue metallic
  0x646b78, // graphite grey
];

function createTrafficGlowTex(inner, mid, outer) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 31);
  g.addColorStop(0, inner);
  g.addColorStop(0.4, mid);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildTrafficMesh(spec, paintHex, shared) {
  const root = new THREE.Group();

  const bodyMat = PERF.useTrafficClearcoat
    ? new THREE.MeshPhysicalMaterial({
        color: paintHex,
        roughness: 0.24,
        metalness: 0.62,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
        envMapIntensity: 1.65,
      })
    : new THREE.MeshStandardMaterial({
        color: paintHex,
        roughness: 0.24,
        metalness: 0.62,
        envMapIntensity: 1.65,
      });

  // Soft feathered ground contact AO shadow
  const shadow = new THREE.Mesh(shared.shadowGeo, shared.shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(spec.w * 1.24, spec.l * 1.16, 1);
  shadow.position.y = 0.018;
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

  // Blank Egyptian license plates on procedural fallback traffic meshes
  attachCarLicensePlates(root, {
    rear: { pos: [0, 0.52, spec.l * 0.5 + 0.005], size: [0.30, 0.164], tiltX: 0 },
    front: { pos: [0, 0.48, -spec.l * 0.5 - 0.005], size: [0.28, 0.153], tiltX: 0 },
  }, { castShadow: false, receiveShadow: true });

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
  const redGlowTex = createTrafficGlowTex(
    'rgba(255, 110, 128, 1)',
    'rgba(255, 20, 48, 0.45)',
    'rgba(255, 10, 36, 0)'
  );
  const amberGlowTex = createTrafficGlowTex(
    'rgba(255, 225, 130, 1)',
    'rgba(255, 155, 20, 0.5)',
    'rgba(255, 120, 0, 0)'
  );

  const shared = {
    shadowGeo: new THREE.PlaneGeometry(1, 1),
    shadowMat: new THREE.MeshBasicMaterial({
      map: getFeatheredShadowTexture(),
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    }),
    glassMat: PERF.useTrafficClearcoat
      ? new THREE.MeshPhysicalMaterial({
          color: 0x0a1020,
          roughness: 0.06,
          metalness: 0.14,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          envMapIntensity: 2.0,
        })
      : new THREE.MeshStandardMaterial({
          color: 0x0a1020,
          roughness: 0.06,
          metalness: 0.14,
          envMapIntensity: 2.0,
        }),
    headlightMat: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.9, 2.0), toneMapped: false }),
    taillightMat: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.18, 0.28), toneMapped: false }),
    blinkMat: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.35, 0.12), toneMapped: false }),
    lightBarGeo: new THREE.BoxGeometry(0.38, 0.12, 0.06),
    tailBarGeo: new THREE.BoxGeometry(0.42, 0.14, 0.06),
    blinkGeo: new THREE.BoxGeometry(0.14, 0.14, 0.07),
    wheelGeo: (() => {
      const g = new THREE.CylinderGeometry(0.32, 0.32, 0.24, 12);
      g.rotateZ(Math.PI / 2);
      return g;
    })(),
    tireMat: new THREE.MeshStandardMaterial({ color: 0x101217, roughness: 0.85 }),
    tailSpriteMat: new THREE.SpriteMaterial({
      map: redGlowTex,
      color: 0xff1a36,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    blinkSpriteMat: new THREE.SpriteMaterial({
      map: amberGlowTex,
      color: 0xffa818,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    rearPoolGeo: new THREE.PlaneGeometry(2.1, 2.2),
    rearPoolMat: new THREE.MeshBasicMaterial({
      map: redGlowTex,
      color: 0xff1632,
      transparent: true,
      opacity: 0.11,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  };

  // Pre-allocate full vehicle pool (zero runtime allocations!)
  // Starts with clearcoat procedural fallbacks, then hot-swaps to real .glb cars as they finish loading!
  const pool = [];
  for (let i = 0; i < POOL_SIZE; i++) {
    const spec = VEHICLE_SPECS[i % VEHICLE_SPECS.length];
    const archetypeIdx = i % TRAFFIC_MODEL_CONFIGS.length;
    const color = TRAFFIC_COLORS[i % TRAFFIC_COLORS.length];
    const built = buildTrafficMesh(spec, color, shared);
    built.root.visible = false;
    threeScene.add(built.root);

    pool.push({
      archetypeIdx,
      paintHex: color,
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
      laneYaw: 0,
      blinkTimer: 0,
      sharedSlotKey: '',
    });
  }

  // Shared deterministic multiplayer traffic state
  let sharedTrafficActive = false;
  let sharedSeed = 1;
  let sharedRoomStartTime = 0;
  let sharedNowFn = () => Date.now();
  const activeSharedMap = new Map(); // slotKey -> pool car
  const desiredSharedSlots = []; // reused per-frame scratch list

  function setSharedTraffic(seed, roomStartTime, getNowFn) {
    const nextSeed = (Number(seed) >>> 0) || 1337;
    const nextStart = Number(roomStartTime) || Date.now();
    const alreadySameSession =
      sharedTrafficActive && sharedSeed === nextSeed && sharedRoomStartTime === nextStart;

    sharedTrafficActive = true;
    sharedSeed = nextSeed;
    sharedRoomStartTime = nextStart;
    sharedNowFn = typeof getNowFn === 'function' ? getNowFn : () => Date.now();

    if (alreadySameSession) return;

    activeSharedMap.clear();
    for (let i = 0; i < POOL_SIZE; i++) {
      pool[i].sharedSlotKey = '';
      pool[i].active = false;
      pool[i].mesh.visible = false;
    }
  }

  function clearSharedTraffic() {
    sharedTrafficActive = false;
    activeSharedMap.clear();
    for (let i = 0; i < POOL_SIZE; i++) {
      pool[i].sharedSlotKey = '';
    }
  }

  // Load all 5 real traffic GLB prototypes asynchronously and seamlessly upgrade pool slots!
  for (let a = 0; a < TRAFFIC_MODEL_CONFIGS.length; a++) {
    loadTrafficPrototype(a).then((proto) => {
      if (!proto) return;
      for (let i = 0; i < POOL_SIZE; i++) {
        const slot = pool[i];
        if (slot.archetypeIdx !== a) continue;
        const realCar = instantiateTrafficCar(proto, slot.paintHex, shared);
        realCar.root.position.copy(slot.mesh.position);
        realCar.root.rotation.copy(slot.mesh.rotation);
        realCar.root.visible = slot.active;
        realCar.blinkL.visible = slot.blinkL.visible;
        realCar.blinkR.visible = slot.blinkR.visible;

        threeScene.remove(slot.mesh);
        threeScene.add(realCar.root);

        slot.mesh = realCar.root;
        slot.blinkL = realCar.blinkL;
        slot.blinkR = realCar.blinkR;
        slot.halfW = realCar.halfW;
        slot.halfL = realCar.halfL;
      }
    });
  }

  // Persistent scoring/combo state & single reusable result struct (tighter skill-based progression!)
  let combo = 1;
  let comboTimer = 0;
  let maxCombo = 1;
  let nearMissCount = 0;
  const MAX_COMBO = 5;
  const COMBO_DURATION = 2.6;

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
      car.laneYaw = 0;
      car.blinkTimer = 0;
      car.blinkL.visible = false;
      car.blinkR.visible = false;
      projectHighwayPoint(car.x, 0, -car.zRel, _trafficProj);
      car.mesh.position.set(_trafficProj.x, _trafficProj.y, _trafficProj.z);
      car.mesh.rotation.order = 'YXZ';
      car.mesh.rotation.y = -_trafficProj.heading;
      car.mesh.rotation.x = _trafficProj.pitch;
      car.mesh.visible = true;
      return true;
    }

    return false;
  }

  function reset(seedTraffic) {
    if (sharedTrafficActive) {
      for (let i = 0; i < POOL_SIZE; i++) {
        const c = pool[i];
        c.nearMissed = false;
        c.passedTrack = false;
        c.minLatClearance = 99;
      }
    } else {
      activeSharedMap.clear();
      for (let i = 0; i < POOL_SIZE; i++) {
        const c = pool[i];
        c.active = false;
        c.mesh.visible = false;
        c.blinkL.visible = false;
        c.blinkR.visible = false;
        c.sharedSlotKey = '';
      }
    }
    combo = 1;
    comboTimer = 0;
    maxCombo = 1;
    nearMissCount = 0;
    elapsedDriving = 0;
    spawnCooldown = 0.4;

    if (seedTraffic && !sharedTrafficActive) {
      // Seed well-spaced ahead traffic so highway immediately feels alive!
      const seedZ = [-78, -112, -145, -178, -210, -242, -276];
      for (let i = 0; i < seedZ.length; i++) {
        spawnOne(seedZ[i]);
      }
    }
  }

  function update(dt, physicsState, isPlaying, beamsHighOrStrobe = false, rearViewActive = false) {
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

    if (sharedTrafficActive) {
      return updateSharedTraffic(dt, physicsState, isPlaying, rearViewActive);
    }

    // Dynamic spawn pacing: scales up smoothly as speed & run duration grow (mobile-tuned active cap for smooth FPS)
    const difficulty = Math.min(1, elapsedDriving / 90);
    const activeCount = countActiveAhead();
    const minActive = PERF.trafficMinActive;
    const maxActive = PERF.trafficMaxActive;
    const targetActive = isPlaying
      ? Math.round(minActive + difficulty * (maxActive - minActive))
      : Math.max(5, minActive - 2);

    spawnCooldown -= dt;
    if (spawnCooldown <= 0 && activeCount < targetActive) {
      spawnOne(undefined);
      const speedBias = Math.max(0.32, 1.05 - Math.max(0, physicsState.speed) / 120 - difficulty * 0.25);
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

      // Autobahn courtesy: flashing HIGH beams or STROBE makes slower traffic ahead try to yield!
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
        car.laneYaw = -Math.sign(dxLane) * 0.07;
        const flashOn = Math.floor(elapsedDriving * 8) % 2 === 0;
        car.blinkL.visible = dxLane < 0 && flashOn;
        car.blinkR.visible = dxLane > 0 && flashOn;
      } else {
        car.x = targetX;
        car.lane = car.targetLane;
        car.laneYaw *= Math.exp(-10 * dt);
        if (car.blinkTimer <= 0) {
          car.laneChangeDir = 0;
          car.blinkL.visible = false;
          car.blinkR.visible = false;
        }
      }

      // Advance relative Z (positive = moving toward/past player) & project onto curved/hilly highway
      const prevZ = car.zRel;
      car.zRel += (pSpd - car.speed) * dt;

      // Despawn when safely behind or way out of range ahead
      if (car.zRel > DESPAWN_Z_BEHIND || car.zRel < DESPAWN_Z_AHEAD) {
        car.active = false;
        car.mesh.visible = false;
        continue;
      }

      // Cull cars strictly behind the active camera frustum (saves ~35-40% of traffic CPU/GPU work!)
      const inCamView = rearViewActive ? car.zRel >= -14 : car.zRel <= 14;
      car.mesh.visible = inCamView;
      if (inCamView) {
        projectHighwayPoint(car.x, 0, -car.zRel, _trafficProj);
        car.mesh.position.set(_trafficProj.x, _trafficProj.y, _trafficProj.z);
        car.mesh.rotation.order = 'YXZ';
        car.mesh.rotation.y = -_trafficProj.heading + car.laneYaw;
        car.mesh.rotation.x = _trafficProj.pitch;
      }

      // Collision & Near-Miss checks (only during live driving on main highway; Staging Area is safe)
      if (!isPlaying || physicsState.crashed || pX > ROAD_HALF_WIDTH + 0.35) continue;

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
      const overlapZ = PLAYER_HALF_L + car.halfL + 1.0;
      if (absDZ < overlapZ) {
        car.passedTrack = true;
        const latClearance = absDX - (PLAYER_HALF_W + car.halfW);
        if (latClearance < car.minLatClearance) {
          car.minLatClearance = latClearance;
        }
      }

      // Trigger Near-Miss only on genuinely close, high-speed overtakes (>= 125 km/h, < 1.05m gap!)
      if (
        !car.nearMissed &&
        car.passedTrack &&
        prevZ < 1.2 &&
        car.zRel >= 1.2 &&
        pSpd >= 34.7 && // >= 125 km/h
        car.minLatClearance < 1.05
      ) {
        car.nearMissed = true;
        const clearance = Math.max(0, car.minLatClearance);
        let tier = 1;
        let basePts = 75;
        if (clearance < 0.32) {
          tier = 3; // REDLINE!
          basePts = 240;
        } else if (clearance < 0.65) {
          tier = 2; // RAZOR CLOSE
          basePts = 140;
        }

        combo = Math.min(MAX_COMBO, combo + 1);
        if (combo > maxCombo) maxCombo = combo;
        comboTimer = COMBO_DURATION;
        nearMissCount += 1;

        const speedMult = 1 + pSpd / 85;
        const tcsOffMult = physicsState.tcsEnabled ? 1.0 : 1.15;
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

  function countActiveAhead() {
    let n = 0;
    for (let i = 0; i < POOL_SIZE; i++) {
      if (pool[i].active && pool[i].zRel < 26) n++;
    }
    return n;
  }

  function updateSharedTraffic(dt, physicsState, isPlaying, rearViewActive = false) {
    const pX = physicsState.x;
    const pSpd = physicsState.speed;
    const pDist = physicsState.distance;
    const elapsedSec = Math.max(0, (sharedNowFn() - sharedRoomStartTime) * 0.001);

    desiredSharedSlots.length = 0;

    for (let lane = 0; lane < LANE_COUNT; lane++) {
      const laneSpeed = SHARED_LANE_SPEEDS[lane];
      const laneShift = laneSpeed * elapsedSec;
      const kMin = Math.floor((pDist - DESPAWN_Z_BEHIND - laneShift) / SHARED_SLOT_SPACING) - 1;
      const kMax = Math.ceil((pDist + 315 - laneShift) / SHARED_SLOT_SPACING) + 1;

      for (let k = kMin; k <= kMax; k++) {
        const h = hashSlot32(sharedSeed, lane, k);
        // ~54% occupancy per lane -> ~12-14 cars in view with clean weaving gaps
        if ((h & 0xff) > 138) continue;

        const jitter = (((h >>> 8) & 0x3ff) / 1024) * 42;
        const worldDist = k * SHARED_SLOT_SPACING + jitter + laneShift;
        const zRel = pDist - worldDist;
        if (zRel > DESPAWN_Z_BEHIND || zRel < -325) continue;

        // Keep immediate spawn window clear during menu showcase or first 1.2s of a run
        if ((!isPlaying || elapsedDriving < 1.2) && zRel > -30 && zRel < 12 && Math.abs(LANE_CENTERS[lane] - pX) < 2.6) {
          continue;
        }

        desiredSharedSlots.push({
          key: `${lane}:${k}`,
          lane,
          x: LANE_CENTERS[lane],
          zRel,
          speed: laneSpeed,
          archPref: (h >>> 18) % TRAFFIC_MODEL_CONFIGS.length,
        });
      }
    }

    // Keep closest POOL_SIZE vehicles
    if (desiredSharedSlots.length > POOL_SIZE) {
      desiredSharedSlots.sort((a, b) => Math.abs(a.zRel) - Math.abs(b.zRel));
      desiredSharedSlots.length = POOL_SIZE;
    }

    const wantedKeys = new Set();
    for (let i = 0; i < desiredSharedSlots.length; i++) {
      wantedKeys.add(desiredSharedSlots[i].key);
    }

    // Release pool slots no longer in view
    for (const [key, car] of activeSharedMap.entries()) {
      if (!wantedKeys.has(key)) {
        car.active = false;
        car.mesh.visible = false;
        car.sharedSlotKey = '';
        activeSharedMap.delete(key);
      }
    }

    // Assign & update visible deterministic vehicles
    for (let i = 0; i < desiredSharedSlots.length; i++) {
      const slot = desiredSharedSlots[i];
      let car = activeSharedMap.get(slot.key);

      if (!car) {
        // Pick an inactive pool car matching desired archetype if possible
        for (let p = 0; p < POOL_SIZE; p++) {
          if (!pool[p].active && pool[p].archetypeIdx === slot.archPref) {
            car = pool[p];
            break;
          }
        }
        if (!car) {
          for (let p = 0; p < POOL_SIZE; p++) {
            if (!pool[p].active) {
              car = pool[p];
              break;
            }
          }
        }
        if (!car) continue;

        car.active = true;
        car.sharedSlotKey = slot.key;
        car.lane = slot.lane;
        car.targetLane = slot.lane;
        car.x = slot.x;
        car.zRel = slot.zRel;
        car.speed = slot.speed;
        car.desiredSpeed = slot.speed;
        car.nearMissed = false;
        car.passedTrack = false;
        car.minLatClearance = 99;
        car.blinkL.visible = false;
        car.blinkR.visible = false;
        car.mesh.rotation.y = 0;
        car.mesh.visible = true;
        activeSharedMap.set(slot.key, car);
      }

      const prevZ = car.zRel;
      car.x = slot.x;
      car.zRel = slot.zRel;
      car.speed = slot.speed;
      const inCamView = rearViewActive ? car.zRel >= -14 : car.zRel <= 14;
      car.mesh.visible = inCamView;
      if (inCamView) {
        projectHighwayPoint(car.x, 0, -car.zRel, _trafficProj);
        car.mesh.position.set(_trafficProj.x, _trafficProj.y, _trafficProj.z);
        car.mesh.rotation.order = 'YXZ';
        car.mesh.rotation.y = -_trafficProj.heading;
        car.mesh.rotation.x = _trafficProj.pitch;
      }

      if (!isPlaying || physicsState.crashed || pX > ROAD_HALF_WIDTH + 0.35) continue;

      const absDX = Math.abs(pX - car.x);
      const absDZ = Math.abs(car.zRel);
      const hitHalfW = (PLAYER_HALF_W + car.halfW) * 0.87;
      const hitHalfL = (PLAYER_HALF_L + car.halfL) * 0.88;

      if (absDX < hitHalfW && absDZ < hitHalfL) {
        stepResult.collided = true;
        stepResult.impactSide = car.x >= pX ? 1 : -1;
        continue;
      }

      const overlapZ = PLAYER_HALF_L + car.halfL + 1.0;
      if (absDZ < overlapZ) {
        car.passedTrack = true;
        const latClearance = absDX - (PLAYER_HALF_W + car.halfW);
        if (latClearance < car.minLatClearance) {
          car.minLatClearance = latClearance;
        }
      }

      if (
        !car.nearMissed &&
        car.passedTrack &&
        prevZ < 1.2 &&
        car.zRel >= 1.2 &&
        pSpd >= 34.7 &&
        car.minLatClearance < 1.05
      ) {
        car.nearMissed = true;
        const clearance = Math.max(0, car.minLatClearance);
        let tier = 1;
        let basePts = 75;
        if (clearance < 0.32) {
          tier = 3;
          basePts = 240;
        } else if (clearance < 0.65) {
          tier = 2;
          basePts = 140;
        }

        combo = Math.min(MAX_COMBO, combo + 1);
        if (combo > maxCombo) maxCombo = combo;
        comboTimer = COMBO_DURATION;
        nearMissCount += 1;

        const speedMult = 1 + pSpd / 85;
        const tcsOffMult = physicsState.tcsEnabled ? 1.0 : 1.15;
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

  return {
    reset,
    update,
    setSharedTraffic,
    clearSharedTraffic,
  };
}
