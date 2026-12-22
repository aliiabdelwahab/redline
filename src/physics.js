// Shared highway & player vehicle dimensions (single source of truth)
export const LANE_COUNT = 4;
export const LANE_WIDTH = 3.7;
export const LANE_CENTERS = Object.freeze([-5.55, -1.85, 1.85, 5.55]);
export const ROAD_HALF_WIDTH = 9.2;
export const GUARDRAIL_X = 8.95;

export const PLAYER_HALF_W = 0.96;
export const PLAYER_HALF_L = 2.22;
export const MAX_PLAYER_X = GUARDRAIL_X - PLAYER_HALF_W - 0.14; // 7.85m

export const MAX_GEAR = 7;
export const REVERSE_TOP_SPEED = 16.7; // ~60 km/h reverse gear top speed
const REVERSE_ACCEL = 11.5;

// Playable Vehicle Presets (authentic drivetrain, gearing, shift timing, and redline)
export const CAR_PRESETS = Object.freeze({
  gt3rs: Object.freeze({
    id: 'gt3rs',
    name: 'Porsche 911 GT3 RS',
    shortName: 'GT3 RS',
    badge: '911 GT3 RS // 4.0L FLAT-6 • 7-SPEED PDK',
    tachBadge: 'GT3 RS // 7-PDK',
    transLabel: 'PDK',
    maxGear: 7,
    idleRpm: 1000,
    redlineRpm: 9000,
    upshiftRpmFull: 8920,
    // 1st: 68 | 2nd: 112 | 3rd: 155 | 4th: 200 | 5th: 244 | 6th: 286 | 7th: 326 km/h
    gearTopSpeed: [0, 18.9, 31.1, 43.1, 55.6, 67.8, 79.4, 90.6],
    gearAccelMult: [0, 1.48, 1.24, 1.08, 0.96, 0.86, 0.78, 0.72],
    baseAccelScale: 14.8,
    aeroDragCoeff: 0.00086,
    rollDragBase: 0.75,
    rollDragSpeed: 0.011,
    brakeDecel: 30.5,
    shiftCutDuration: 0.046, // 46ms lightning dual-clutch PDK snap
    blipDuration: 0.14,
    shiftPitchKick: -0.014,
    steerRateOn: 12.2,
    steerRateOff: 14.8,
    lateralMaxOn: 13.1,
    lateralMaxOff: 14.9,
    lateralGripOn: 14.2,
    lateralGripOff: 8.5,
    launchSpeed: 20.5, // 74 km/h in 2nd
    launchGear: 2,
    overrunRpmMin: 5600,
  }),
  svj: Object.freeze({
    id: 'svj',
    name: 'Lamborghini Aventador SVJ',
    shortName: 'SVJ V12',
    badge: 'AVENTADOR SVJ // V12 GINTANI • 7-ISR',
    tachBadge: 'SVJ V12 // GINTANI',
    transLabel: 'ISR',
    maxGear: 7,
    idleRpm: 1000,
    redlineRpm: 8700,
    upshiftRpmFull: 8620,
    // 1st: 84 | 2nd: 134 | 3rd: 182 | 4th: 232 | 5th: 278 | 6th: 322 | 7th: 362 km/h
    gearTopSpeed: [0, 23.3, 37.2, 50.6, 64.4, 77.2, 89.4, 100.6],
    gearAccelMult: [0, 1.62, 1.38, 1.20, 1.06, 0.95, 0.86, 0.78],
    baseAccelScale: 15.6,
    aeroDragCoeff: 0.00076,
    rollDragBase: 0.76,
    rollDragSpeed: 0.0105,
    brakeDecel: 29.2,
    shiftCutDuration: 0.082, // 82ms violent Corsa single-clutch ISR slam
    blipDuration: 0.185,
    shiftPitchKick: -0.032,
    steerRateOn: 11.4,
    steerRateOff: 13.8,
    lateralMaxOn: 12.6,
    lateralMaxOff: 14.4,
    lateralGripOn: 13.8,
    lateralGripOff: 8.0,
    launchSpeed: 23.5, // 85 km/h in 2nd
    launchGear: 2,
    overrunRpmMin: 4800,
  }),
  m3gtr: Object.freeze({
    id: 'm3gtr',
    name: 'BMW M3 GTR (E46)',
    shortName: 'M3 GTR',
    badge: 'BMW M3 GTR // P60B40 V8 • 6-SPEED DOGBOX',
    tachBadge: 'M3 GTR // 6-SEQ',
    transLabel: 'SEQ',
    maxGear: 6,
    idleRpm: 1150, // lumpy motorsport race-cam V8 idle!
    redlineRpm: 8250, // P60B40 4.0L ALMS V8 redline!
    upshiftRpmFull: 8160,
    // Authentic 6-speed ALMS/DTM straight-cut motorsport dogbox ratios:
    // 1st: 82 | 2nd: 128 | 3rd: 175 | 4th: 224 | 5th: 274 | 6th: 328 km/h
    gearTopSpeed: [0, 22.8, 35.6, 48.6, 62.2, 76.1, 91.1],
    gearAccelMult: [0, 1.54, 1.30, 1.13, 0.99, 0.88, 0.78],
    baseAccelScale: 15.0,
    aeroDragCoeff: 0.00084,
    rollDragBase: 0.74,
    rollDragSpeed: 0.0108,
    brakeDecel: 31.0, // Lightweight 1,100 kg ALMS race-car braking!
    shiftCutDuration: 0.056, // 56ms mechanical straight-cut sequential dogbox clunk!
    blipDuration: 0.155,
    shiftPitchKick: -0.022,
    steerRateOn: 12.8, // Razor-sharp lightweight DTM front-engine RWD balance!
    steerRateOff: 15.4,
    lateralMaxOn: 13.4,
    lateralMaxOff: 15.2,
    lateralGripOn: 14.5,
    lateralGripOff: 8.6,
    launchSpeed: 21.5, // 77 km/h in 2nd
    launchGear: 2,
    overrunRpmMin: 5200,
  }),
  elantra: Object.freeze({
    id: 'elantra',
    name: 'Hyundai Elantra MD 2016',
    shortName: 'ELANTRA',
    badge: 'ELANTRA MD 2016 // 400 KM/H TURBO SLEEPER',
    tachBadge: 'ELANTRA MD // 6-DCT',
    transLabel: 'DCT',
    maxGear: 6,
    idleRpm: 950,
    redlineRpm: 8500,
    upshiftRpmFull: 8420,
    // 6-speed built turbo sleeper gearing:
    // 1st: 92 | 2nd: 152 | 3rd: 214 | 4th: 278 | 5th: 340 | 6th: 400 km/h
    gearTopSpeed: [0, 25.6, 42.2, 59.4, 77.2, 94.4, 111.6],
    gearAccelMult: [0, 1.74, 1.48, 1.28, 1.12, 0.98, 0.84],
    baseAccelScale: 17.4,
    aeroDragCoeff: 0.00066,
    rollDragBase: 0.68,
    rollDragSpeed: 0.0095,
    brakeDecel: 34.0,
    shiftCutDuration: 0.044, // 44ms crisp dual-clutch snap
    blipDuration: 0.145,
    shiftPitchKick: -0.024,
    steerRateOn: 12.6,
    steerRateOff: 15.0,
    lateralMaxOn: 13.6,
    lateralMaxOff: 15.6,
    lateralGripOn: 14.8,
    lateralGripOff: 8.8,
    launchSpeed: 24.5, // 88 km/h in 2nd
    launchGear: 2,
    overrunRpmMin: 4600,
    lockedByCode: true,
  }),
});

export const CAR_IDS = Object.freeze(['gt3rs', 'svj', 'm3gtr', 'elantra']);

export const IDLE_RPM = CAR_PRESETS.gt3rs.idleRpm;
export const REDLINE_RPM = CAR_PRESETS.gt3rs.redlineRpm;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function createPhysics(initialCarId = 'gt3rs') {
  let activeCar = CAR_PRESETS[initialCarId] || CAR_PRESETS.gt3rs;

  const state = {
    carId: activeCar.id,
    x: LANE_CENTERS[1],
    vx: 0,
    speed: 36,
    speedKmh: 130,
    distance: 0,
    gear: 3,
    inReverse: false,
    maxGear: activeCar.maxGear,
    pdkManual: false, // false = AUTO (with paddle override), true = MANUAL
    rpm: 0.65,
    rpmValue: 6200,
    idleRpm: activeCar.idleRpm,
    redlineRpm: activeCar.redlineRpm,
    steerAngle: 0,
    slipAngle: 0,
    yawVisual: 0,
    pitch: 0,
    roll: 0,
    throttle: 0,
    brake: 0,
    handbrake: 0,
    tcsEnabled: true,
    tcsActive: false,
    drifting: false,
    driftIntensity: 0,
    scrapeIntensity: 0,
    scrapeSide: 0,
    justShifted: false,
    justDownshifted: false,
    justLiftedOff: false,
    onLimiter: false,
    limiterPhase: 0,
    shiftCutTimer: 0,
    blipTimer: 0,
    manualOverrideTimer: 0,
    pendingManualUpshift: false,
    pendingManualDownshift: false,
    prevThrottle: 0,
    wheelSpin: 0,
    crashed: false,
    crashSpinVel: 0,
    topSpeedKmh: 0,
    autopilotTargetX: LANE_CENTERS[1],
    autopilotTimer: 2.0,
  };

  function speedToRpmUnclamped(speed, gear) {
    if (gear === 0) {
      return activeCar.idleRpm + (Math.abs(speed) / REVERSE_TOP_SPEED) * (activeCar.redlineRpm - activeCar.idleRpm) * 0.62;
    }
    const g = clamp(gear, 1, activeCar.maxGear);
    const top = activeCar.gearTopSpeed[g] || activeCar.gearTopSpeed[1];
    return activeCar.idleRpm + (Math.max(0, speed) / top) * (activeCar.redlineRpm - activeCar.idleRpm);
  }

  function speedToRpmValue(speed, gear) {
    return clamp(speedToRpmUnclamped(speed, gear), activeCar.idleRpm, activeCar.redlineRpm + 120);
  }

  function setCar(carId) {
    const preset = CAR_PRESETS[carId];
    if (!preset) return activeCar;
    activeCar = preset;
    state.carId = preset.id;
    state.maxGear = preset.maxGear;
    state.idleRpm = preset.idleRpm;
    state.redlineRpm = preset.redlineRpm;
    const maxTop = activeCar.gearTopSpeed[activeCar.maxGear];
    if (state.speed > maxTop) state.speed = maxTop;
    if (state.speed < 0) {
      state.inReverse = true;
      state.gear = 0;
    } else {
      state.inReverse = false;
      let bestGear = 1;
      for (let g = 1; g <= activeCar.maxGear; g++) {
        bestGear = g;
        if (state.speed <= activeCar.gearTopSpeed[g] * 0.9) break;
      }
      state.gear = bestGear;
    }
    state.rpmValue = clamp(speedToRpmValue(state.speed, state.gear), activeCar.idleRpm, activeCar.redlineRpm);
    state.rpm = clamp((state.rpmValue - activeCar.idleRpm) / (activeCar.redlineRpm - activeCar.idleRpm), 0, 1);
    state.shiftCutTimer = 0;
    state.blipTimer = 0;
    state.onLimiter = false;
    return activeCar;
  }

  function getCarPreset() {
    return activeCar;
  }

  function resetForMenu() {
    state.x = LANE_CENTERS[1];
    state.vx = 0;
    state.speed = 36;
    state.speedKmh = 130;
    state.gear = Math.min(3, activeCar.maxGear);
    state.inReverse = false;
    state.rpmValue = clamp(speedToRpmValue(state.speed, state.gear), activeCar.idleRpm, activeCar.redlineRpm);
    state.rpm = clamp((state.rpmValue - activeCar.idleRpm) / (activeCar.redlineRpm - activeCar.idleRpm), 0, 1);
    state.steerAngle = 0;
    state.slipAngle = 0;
    state.yawVisual = 0;
    state.pitch = 0;
    state.roll = 0;
    state.throttle = 0.5;
    state.brake = 0;
    state.handbrake = 0;
    state.tcsActive = false;
    state.drifting = false;
    state.driftIntensity = 0;
    state.scrapeIntensity = 0;
    state.scrapeSide = 0;
    state.justShifted = false;
    state.justDownshifted = false;
    state.justLiftedOff = false;
    state.onLimiter = false;
    state.shiftCutTimer = 0;
    state.blipTimer = 0;
    state.manualOverrideTimer = 0;
    state.pendingManualUpshift = false;
    state.pendingManualDownshift = false;
    state.prevThrottle = 0.5;
    state.crashed = false;
    state.crashSpinVel = 0;
    state.topSpeedKmh = 0;
  }

  function resetForDrive(spawnOptions = null) {
    state.x =
      spawnOptions && typeof spawnOptions.x === 'number' && Number.isFinite(spawnOptions.x)
        ? clamp(spawnOptions.x, -MAX_PLAYER_X, MAX_PLAYER_X)
        : LANE_CENTERS[2];
    if (spawnOptions && typeof spawnOptions.distance === 'number' && Number.isFinite(spawnOptions.distance)) {
      state.distance = spawnOptions.distance;
    }
    state.vx = 0;
    state.speed = activeCar.launchSpeed;
    state.speedKmh = state.speed * 3.6;
    state.gear = activeCar.launchGear;
    state.inReverse = false;
    state.rpmValue = clamp(speedToRpmValue(state.speed, state.gear), activeCar.idleRpm, activeCar.redlineRpm);
    state.rpm = clamp((state.rpmValue - activeCar.idleRpm) / (activeCar.redlineRpm - activeCar.idleRpm), 0, 1);
    state.steerAngle = 0;
    state.slipAngle = 0;
    state.yawVisual = 0;
    state.pitch = 0;
    state.roll = 0;
    state.throttle = 0;
    state.brake = 0;
    state.handbrake = 0;
    state.tcsActive = false;
    state.drifting = false;
    state.driftIntensity = 0;
    state.scrapeIntensity = 0;
    state.scrapeSide = 0;
    state.justShifted = false;
    state.justDownshifted = false;
    state.justLiftedOff = false;
    state.onLimiter = false;
    state.shiftCutTimer = 0;
    state.blipTimer = 0;
    state.manualOverrideTimer = 0;
    state.pendingManualUpshift = false;
    state.pendingManualDownshift = false;
    state.prevThrottle = 0;
    state.crashed = false;
    state.crashSpinVel = 0;
    state.topSpeedKmh = state.speedKmh;
  }

  function setTCS(enabled) {
    state.tcsEnabled = Boolean(enabled);
    if (!state.tcsEnabled) {
      state.tcsActive = false;
    }
  }

  function setPDKManual(manual) {
    state.pdkManual = Boolean(manual);
  }

  function togglePDKMode() {
    state.pdkManual = !state.pdkManual;
    return state.pdkManual;
  }

  function requestShiftUp() {
    if (state.crashed) return false;
    if (state.inReverse) {
      if (state.speed < -1.5) return false;
      state.inReverse = false;
      state.gear = 1;
      state.speed = Math.max(0, state.speed);
      return true;
    }
    if (state.gear >= activeCar.maxGear) return false;
    const nextRpm = speedToRpmValue(state.speed, state.gear + 1);
    if (nextRpm < 2200 && state.speed > 5) return false;
    state.gear += 1;
    state.rpmValue = clamp(nextRpm, activeCar.idleRpm, activeCar.redlineRpm);
    state.rpm = clamp((state.rpmValue - activeCar.idleRpm) / (activeCar.redlineRpm - activeCar.idleRpm), 0, 1);
    state.pendingManualUpshift = true;
    state.shiftCutTimer = activeCar.shiftCutDuration;
    state.blipTimer = 0;
    state.manualOverrideTimer = 2.0;
    return true;
  }

  function requestShiftDown() {
    if (state.crashed || state.inReverse || state.gear <= 1) return false;
    const unclampedLowerRpm = speedToRpmUnclamped(state.speed, state.gear - 1);
    if (unclampedLowerRpm > activeCar.redlineRpm + 100) return false;
    state.gear -= 1;
    state.rpmValue = clamp(unclampedLowerRpm + 420, activeCar.idleRpm, activeCar.redlineRpm);
    state.rpm = clamp((state.rpmValue - activeCar.idleRpm) / (activeCar.redlineRpm - activeCar.idleRpm), 0, 1);
    state.pendingManualDownshift = true;
    state.blipTimer = activeCar.blipDuration;
    state.shiftCutTimer = 0;
    state.manualOverrideTimer = 2.4;
    return true;
  }

  function triggerCrash(impactSide) {
    if (state.crashed) return;
    state.crashed = true;
    state.inReverse = false;
    state.speed = Math.abs(state.speed);
    const dir = impactSide >= 0 ? 1 : -1;
    state.vx = -dir * Math.max(7.5, Math.min(14, state.speed * 0.2));
    state.crashSpinVel = dir * (2.6 + Math.min(2.2, state.speed * 0.03));
    state.tcsActive = false;
    state.onLimiter = false;
  }

  function update(dt, controls, autopilot) {
    state.justShifted = state.pendingManualUpshift;
    state.justDownshifted = state.pendingManualDownshift;
    state.pendingManualUpshift = false;
    state.pendingManualDownshift = false;
    state.justLiftedOff = false;
    state.scrapeIntensity = 0;
    state.scrapeSide = 0;

    const rpmSpan = activeCar.redlineRpm - activeCar.idleRpm;
    const topGear = activeCar.maxGear;

    if (state.crashed) {
      const decel = 26;
      state.speed = Math.max(0, state.speed - decel * dt);
      state.vx *= Math.exp(-3.2 * dt);
      state.x += state.vx * dt;
      if (state.x > MAX_PLAYER_X) {
        state.x = MAX_PLAYER_X;
        state.vx = -Math.abs(state.vx) * 0.4;
      } else if (state.x < -MAX_PLAYER_X) {
        state.x = -MAX_PLAYER_X;
        state.vx = Math.abs(state.vx) * 0.4;
      }
      state.slipAngle += state.crashSpinVel * dt;
      state.crashSpinVel *= Math.exp(-3.4 * dt);
      state.yawVisual = state.slipAngle;
      state.pitch += (0 - state.pitch) * Math.min(1, 8 * dt);
      state.roll += (0 - state.roll) * Math.min(1, 8 * dt);
      state.distance += state.speed * dt;
      state.wheelSpin += state.speed * dt * 2.8;
      state.speedKmh = state.speed * 3.6;
      state.rpmValue = Math.max(activeCar.idleRpm, state.rpmValue - 7000 * dt);
      state.rpm = clamp((state.rpmValue - activeCar.idleRpm) / rpmSpan, 0, 1);
      state.throttle = 0;
      state.brake = 1;
      state.handbrake = 0;
      state.driftIntensity = state.speed > 4 ? 0.8 : 0;
      state.drifting = false;
      state.onLimiter = false;
      return state;
    }

    let throttle = 0;
    let brake = 0;
    let handbrake = 0;
    let rawSteer = 0;

    if (autopilot) {
      state.autopilotTimer -= dt;
      if (state.autopilotTimer <= 0) {
        state.autopilotTimer = 2.6 + Math.random() * 2.4;
        const laneIdx = Math.floor(Math.random() * LANE_COUNT);
        state.autopilotTargetX = LANE_CENTERS[laneIdx];
      }
      const errX = state.autopilotTargetX - state.x;
      rawSteer = clamp(errX * 0.32, -0.55, 0.55);
      throttle = state.speed < 40 ? 0.58 : 0.25;
      brake = 0;
      handbrake = 0;
    } else {
      throttle = controls.throttle;
      brake = controls.brake;
      handbrake = controls.handbrake;
      rawSteer = controls.steer;
    }

    if (!autopilot && state.prevThrottle > 0.62 && throttle < 0.14 && state.rpmValue > activeCar.overrunRpmMin) {
      state.justLiftedOff = true;
    }
    state.prevThrottle = throttle;

    state.throttle = throttle;
    state.brake = brake;
    state.handbrake = handbrake;

    const steerRate = state.tcsEnabled ? activeCar.steerRateOn : activeCar.steerRateOff;
    state.steerAngle += (rawSteer - state.steerAngle) * Math.min(1, steerRate * dt);

    if (state.shiftCutTimer > 0) {
      state.shiftCutTimer = Math.max(0, state.shiftCutTimer - dt);
    }
    if (state.blipTimer > 0) {
      state.blipTimer = Math.max(0, state.blipTimer - dt);
    }
    if (state.manualOverrideTimer > 0) {
      state.manualOverrideTimer = Math.max(0, state.manualOverrideTimer - dt);
    }

    // Engage or exit Reverse cleanly when stopped and holding Brake/Reverse (S / ArrowDown)
    if (!autopilot) {
      if (!state.inReverse && state.speed <= 0.35 && brake > 0.05 && throttle < 0.05 && handbrake < 0.1) {
        state.inReverse = true;
        state.gear = 0;
        state.onLimiter = false;
      } else if (state.inReverse) {
        if (throttle > 0.05 && state.speed >= -0.35) {
          state.inReverse = false;
          state.gear = 1;
          state.speed = Math.max(0, state.speed);
        } else if (brake < 0.05 && Math.abs(state.speed) < 0.08) {
          state.inReverse = false;
          state.gear = 1;
          state.speed = 0;
        }
      }
    } else if (state.inReverse) {
      state.inReverse = false;
      state.gear = 1;
      state.speed = Math.max(0, state.speed);
    }

    const gearIdx = state.inReverse ? 1 : clamp(state.gear, 1, topGear);
    if (!state.inReverse) state.gear = gearIdx;
    const gearTop = activeCar.gearTopSpeed[gearIdx];
    const absSpeed = Math.abs(state.speed);

    const rpmNorm = state.rpm;
    const naTorqueCurve =
      0.72 +
      0.28 * Math.sin(clamp(rpmNorm, 0, 1) * Math.PI * 0.82) +
      (rpmNorm > 0.58 ? (rpmNorm - 0.58) * 0.45 : 0);
    const baseAccel = activeCar.baseAccelScale * activeCar.gearAccelMult[gearIdx] * naTorqueCurve;

    const aeroDrag = activeCar.aeroDragCoeff * absSpeed * absSpeed;
    const rollDrag = activeCar.rollDragBase + activeCar.rollDragSpeed * absSpeed;
    const slipDrag = Math.abs(state.slipAngle) * absSpeed * 0.28;

    let tcsPowerCut = 1.0;
    const rawSlipDemand =
      Math.abs(state.steerAngle) * (0.55 + throttle * 0.65) * clamp(absSpeed / 36, 0.25, 1.35) +
      handbrake * 1.45;

    let tcsIntervening = false;
    if (state.tcsEnabled && !autopilot && !state.inReverse) {
      if (rawSlipDemand > 0.72 || Math.abs(state.slipAngle) > 0.085) {
        tcsIntervening = true;
        tcsPowerCut = 0.86;
      }
    }
    state.tcsActive = tcsIntervening;

    const atGearRedline = !state.inReverse && state.speed >= gearTop * 0.996;
    const shouldBounceLimiter =
      atGearRedline &&
      throttle > 0.15 &&
      (gearIdx === topGear || state.pdkManual);

    state.onLimiter = shouldBounceLimiter;
    let limiterPowerMult = 1.0;
    if (shouldBounceLimiter) {
      const limHz =
        activeCar.id === 'svj'
          ? 19.5
          : activeCar.id === 'elantra'
            ? 18.5
            : activeCar.id === 'm3gtr'
              ? 16.0
              : 17.5;
      state.limiterPhase += dt * limHz;
      limiterPowerMult = Math.sin(state.limiterPhase * Math.PI * 2) > 0 ? 0.12 : 0.0;
    } else {
      state.limiterPhase = 0;
    }

    const prevSpeed = state.speed;
    const maxSpeedCap = state.pdkManual ? gearTop : activeCar.gearTopSpeed[topGear];

    if (state.inReverse) {
      let revAccel = 0;
      if (brake > 0.01 && throttle < 0.05) {
        revAccel -= brake * REVERSE_ACCEL;
      }
      if (throttle > 0.01) {
        revAccel += throttle * activeCar.brakeDecel;
      }
      if (handbrake > 0.01) {
        revAccel += handbrake * 16.0;
      }
      const dragSign = state.speed < 0 ? 1 : 0;
      revAccel += dragSign * (aeroDrag + rollDrag + 1.2);
      state.speed = clamp(state.speed + revAccel * dt, -REVERSE_TOP_SPEED, 0);
      if (throttle > 0.05 && state.speed >= -0.05) {
        state.inReverse = false;
        state.gear = 1;
        state.speed = 0;
      }
    } else {
      let longAccel = 0;
      if (throttle > 0.01 && state.shiftCutTimer <= 0) {
        longAccel += throttle * baseAccel * tcsPowerCut * limiterPowerMult;
      }
      if (brake > 0.01) {
        longAccel -= brake * activeCar.brakeDecel;
      }
      if (handbrake > 0.01) {
        longAccel -= handbrake * 12.0;
      }
      const engineBrake = throttle < 0.05 ? (0.45 + rpmNorm * 1.35) : 0;
      longAccel -= aeroDrag + rollDrag + slipDrag + engineBrake;
      state.speed = clamp(state.speed + longAccel * dt, 0, maxSpeedCap);
    }

    const actualLongAccel = dt > 0.0001 ? (state.speed - prevSpeed) / dt : 0;

    // ---- Automatic Shift Logic (7-PDK, 7-ISR, or 6-Speed Sequential Dogbox) ----
    const coupledRpm = speedToRpmValue(state.speed, state.gear);

    if (!state.pdkManual && !state.inReverse) {
      const upshiftRpm = autopilot
        ? activeCar.redlineRpm * 0.74
        : throttle > 0.72
          ? activeCar.upshiftRpmFull
          : throttle > 0.3
            ? activeCar.redlineRpm * 0.81
            : activeCar.redlineRpm * 0.66;

      if (
        state.gear < topGear &&
        coupledRpm >= upshiftRpm &&
        throttle > 0.15 &&
        (state.manualOverrideTimer <= 0 || coupledRpm >= activeCar.upshiftRpmFull)
      ) {
        state.gear += 1;
        state.justShifted = true;
        state.shiftCutTimer = activeCar.shiftCutDuration;
        state.blipTimer = 0;
        state.rpmValue = clamp(speedToRpmValue(state.speed, state.gear), activeCar.idleRpm, activeCar.redlineRpm);
      } else if (state.gear > 1) {
        const lowerGearRpm = speedToRpmUnclamped(state.speed, state.gear - 1);
        const downshiftThreshold = brake > 0.25 ? activeCar.redlineRpm * 0.66 : throttle > 0.85 ? activeCar.redlineRpm * 0.58 : activeCar.redlineRpm * 0.42;
        const safeCeiling = brake > 0.25 ? activeCar.redlineRpm * 0.95 : activeCar.redlineRpm * 0.91;
        if (coupledRpm < downshiftThreshold && lowerGearRpm < safeCeiling) {
          state.gear -= 1;
          state.justDownshifted = true;
          state.blipTimer = activeCar.blipDuration;
          state.rpmValue = clamp(lowerGearRpm + 420, activeCar.idleRpm, activeCar.redlineRpm);
        }
      }
    }

    let targetRpmVal = speedToRpmValue(state.speed, state.gear);
    if (!state.inReverse && state.speed < 4 && throttle > 0.1) {
      targetRpmVal = Math.max(targetRpmVal, activeCar.idleRpm + throttle * 3800);
    }
    if (state.inReverse && brake > 0.1) {
      targetRpmVal = Math.max(targetRpmVal, activeCar.idleRpm + brake * 1800);
    }
    if (!state.tcsEnabled && throttle > 0.5 && Math.abs(state.slipAngle) > 0.12) {
      targetRpmVal = Math.min(activeCar.redlineRpm, targetRpmVal + 420);
    }
    if (state.blipTimer > 0) {
      targetRpmVal = Math.min(activeCar.redlineRpm, targetRpmVal + (state.blipTimer / activeCar.blipDuration) * 580);
    }
    if (state.onLimiter) {
      targetRpmVal = activeCar.redlineRpm - (limiterPowerMult > 0 ? 40 : 340);
    }

    const rpmFollowRate = state.justShifted || state.justDownshifted ? 60 : 28;
    state.rpmValue += (targetRpmVal - state.rpmValue) * Math.min(1, rpmFollowRate * dt);
    state.rpmValue = clamp(state.rpmValue, activeCar.idleRpm, activeCar.redlineRpm);
    state.rpm = clamp((state.rpmValue - activeCar.idleRpm) / rpmSpan, 0, 1);

    // Lateral velocity & drift / slip physics
    const absSpdNow = Math.abs(state.speed);
    const speedFactor = clamp(absSpdNow / 12, 0, 1);
    const highSpeedAuthority = 1.0 - clamp((absSpdNow - 40) / 145, 0, 0.24);
    const maxLateralSpeed =
      (state.tcsEnabled ? activeCar.lateralMaxOn : activeCar.lateralMaxOff) *
      speedFactor *
      highSpeedAuthority *
      (state.inReverse ? 0.55 : 1.0);

    let targetSlip = 0;
    if (state.speed > 9) {
      if (state.tcsEnabled) {
        targetSlip = -state.steerAngle * (0.045 + handbrake * 0.09);
      } else {
        const throttleOversteer = throttle * 0.16 * clamp(state.speed / 45, 0.3, 1.2);
        const handbrakeOversteer = handbrake * 0.34;
        targetSlip = -state.steerAngle * (0.09 + throttleOversteer + handbrakeOversteer);
      }
    }

    const slipGrowRate = state.tcsEnabled ? 10.5 : (handbrake > 0.1 ? 7.8 : 5.4);
    const slipRecoverRate = state.tcsEnabled ? 12.0 : 4.2;
    const slipRate = Math.abs(targetSlip) > Math.abs(state.slipAngle) ? slipGrowRate : slipRecoverRate;
    state.slipAngle += (targetSlip - state.slipAngle) * Math.min(1, slipRate * dt);
    state.slipAngle = clamp(state.slipAngle, -0.44, 0.44);

    const steerDirSign = state.speed < -0.1 ? -1 : 1;
    const driftPush = state.tcsEnabled || state.inReverse ? 0 : -state.slipAngle * 8.5 * speedFactor;
    const targetVx = state.steerAngle * steerDirSign * maxLateralSpeed + driftPush;
    const lateralGrip = state.tcsEnabled
      ? (handbrake > 0.1 ? 8.5 : activeCar.lateralGripOn)
      : (handbrake > 0.1 ? 4.4 : activeCar.lateralGripOff);
    state.vx += (targetVx - state.vx) * Math.min(1, lateralGrip * dt);
    state.x += state.vx * dt;

    if (state.x > MAX_PLAYER_X) {
      state.x = MAX_PLAYER_X;
      if (state.vx > 0.4) {
        state.scrapeIntensity = clamp(state.vx / 8 + 0.35, 0.35, 1);
        state.scrapeSide = 1;
        state.speed *= 0.94;
      }
      state.vx = -Math.abs(state.vx) * 0.28;
      state.slipAngle *= 0.45;
    } else if (state.x < -MAX_PLAYER_X) {
      state.x = -MAX_PLAYER_X;
      if (state.vx < -0.4) {
        state.scrapeIntensity = clamp(-state.vx / 8 + 0.35, 0.35, 1);
        state.scrapeSide = -1;
        state.speed *= 0.94;
      }
      state.vx = Math.abs(state.vx) * 0.28;
      state.slipAngle *= 0.45;
    }

    const headingFromVx =
      state.speed > 3
        ? Math.atan2(-state.vx, state.speed * 1.15)
        : state.speed < -2
          ? Math.atan2(state.vx, -state.speed * 1.35)
          : 0;
    state.yawVisual = clamp(headingFromVx + state.slipAngle * 0.85, -0.52, 0.52);

    const targetRoll = clamp(state.vx * 0.0075 + state.steerAngle * 0.028, -0.1, 0.1);
    const shiftKick = state.shiftCutTimer > 0 ? activeCar.shiftPitchKick : 0;
    const targetPitch = clamp(actualLongAccel * 0.0022 + shiftKick, -0.055, 0.042);
    state.roll += (targetRoll - state.roll) * Math.min(1, 12 * dt);
    state.pitch += (targetPitch - state.pitch) * Math.min(1, 12 * dt);

    const absSlip = Math.abs(state.slipAngle);
    const rawDrift = clamp((absSlip - 0.08) / 0.26 + (handbrake > 0.1 && state.speed > 12 ? 0.45 : 0), 0, 1);
    state.driftIntensity = state.speed > 10 ? rawDrift : 0;
    state.drifting = !state.tcsEnabled && state.driftIntensity > 0.32 && state.speed > 20;

    state.distance += state.speed * dt;
    state.wheelSpin += state.speed * dt * 2.85;
    state.speedKmh = Math.abs(state.speed) * 3.6;

    if (!autopilot && state.speed > 0 && state.speedKmh > state.topSpeedKmh) {
      state.topSpeedKmh = state.speedKmh;
    }

    return state;
  }

  return {
    state,
    setCar,
    getCarPreset,
    resetForMenu,
    resetForDrive,
    setTCS,
    setPDKManual,
    togglePDKMode,
    requestShiftUp,
    requestShiftDown,
    triggerCrash,
    update,
  };
}
