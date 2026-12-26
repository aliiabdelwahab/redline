import {
  getRoadCurvature,
  getRoadSlope,
  getTunnelFactor,
  getZoneAt,
  updateHighwayLUT,
} from './highway.js';

// Shared highway & player vehicle dimensions (single source of truth)
// 5 full lanes (3.7m each = 18.5m total) walled tightly by barriers with NO passable shoulder lane!
export const LANE_COUNT = 5;
export const LANE_WIDTH = 3.7;
export const LANE_CENTERS = Object.freeze([-7.4, -3.7, 0.0, 3.7, 7.4]);
export const ROAD_HALF_WIDTH = 9.65;
export const GUARDRAIL_X = 9.45;

export const PLAYER_HALF_W = 0.96;
export const PLAYER_HALF_L = 2.22;
export const MAX_PLAYER_X = GUARDRAIL_X - PLAYER_HALF_W - 0.14; // 8.35m (0.95m from outer lane center -> cannot squeeze past wall!)

// Shared Staging Area / Highway On-Ramp Rest Stop (PA-01) geometry (must match scene.js)
export const STAGING_BACK_DIST = -12;
export const STAGING_OPEN_DIST = 48;
export const STAGING_MERGE_END_DIST = 165;
export const STAGING_OUTER_X = 25.0;
export const STAGING_INNER_X = ROAD_HALF_WIDTH + PLAYER_HALF_W + 0.16; // 10.77m
export const STAGING_MAX_X = STAGING_OUTER_X - PLAYER_HALF_W - 0.18; // 23.86m
export const STAGING_BAYS = Object.freeze([
  Object.freeze({ x: 13.8, distance: 38 }),
  Object.freeze({ x: 20.9, distance: 38 }),
  Object.freeze({ x: 13.8, distance: 28 }),
  Object.freeze({ x: 20.9, distance: 28 }),
  Object.freeze({ x: 13.8, distance: 18 }),
  Object.freeze({ x: 20.9, distance: 18 }),
  Object.freeze({ x: 13.8, distance: 8 }),
  Object.freeze({ x: 20.9, distance: 8 }),
]);

// Dynamic lateral wall bounds supporting the Staging Area parking bay & tapered merge ramp
export function getLateralBounds(dist, currentX) {
  if (dist < STAGING_OPEN_DIST) {
    if (currentX > GUARDRAIL_X) {
      return { minX: STAGING_INNER_X, maxX: STAGING_MAX_X, inStaging: true };
    }
    return { minX: -MAX_PLAYER_X, maxX: MAX_PLAYER_X, inStaging: false };
  }
  if (dist <= STAGING_MERGE_END_DIST) {
    const t = (dist - STAGING_OPEN_DIST) / (STAGING_MERGE_END_DIST - STAGING_OPEN_DIST);
    const maxX = STAGING_MAX_X + (MAX_PLAYER_X - STAGING_MAX_X) * t;
    return { minX: -MAX_PLAYER_X, maxX, inStaging: currentX > GUARDRAIL_X };
  }
  return { minX: -MAX_PLAYER_X, maxX: MAX_PLAYER_X, inStaging: false };
}

export const MAX_GEAR = 8;
export const REVERSE_TOP_SPEED = 16.7; // ~60 km/h reverse gear top speed
const REVERSE_ACCEL = 11.5;

export const CHEAT_CODE_M4CSL = 'ALI IS THE BEST';
export const CHEAT_CODE_ALL_CARS = 'ALL CARS YABA';

// Playable Vehicle Presets (Starter Ateca -> 500k R34 -> 750k M8 -> 1M M4 GT3 -> 1.5M Supra -> 1.75M R8 -> 2M AMG GT -> Secret 500 km/h M4 CSL)
export const CAR_PRESETS = Object.freeze({
  ateca: Object.freeze({
    id: 'ateca',
    name: 'SEAT Ateca (2021)',
    shortName: 'ATECA',
    badge: 'SEAT ATECA // 2.0L TSI TURBO • 7-SPEED DSG',
    tachBadge: 'ATECA // 7-DSG',
    transLabel: 'DSG',
    unlockScore: 0,
    maxGear: 7,
    idleRpm: 850,
    redlineRpm: 6800,
    upshiftRpmFull: 6700,
    // 1st: 52 | 2nd: 88 | 3rd: 124 | 4th: 160 | 5th: 194 | 6th: 227 | 7th: 256 km/h
    gearTopSpeed: [0, 14.5, 24.5, 34.5, 44.5, 54.0, 63.0, 71.0],
    gearAccelMult: [0, 1.44, 1.22, 1.06, 0.94, 0.84, 0.76, 0.68],
    baseAccelScale: 11.6,
    aeroDragCoeff: 0.00105,
    rollDragBase: 0.78,
    rollDragSpeed: 0.012,
    brakeDecel: 27.2,
    shiftCutDuration: 0.048,
    blipDuration: 0.14,
    shiftPitchKick: -0.014,
    steerRateOn: 11.6,
    steerRateOff: 14.0,
    lateralMaxOn: 12.2,
    lateralMaxOff: 13.8,
    lateralGripOn: 13.4,
    lateralGripOff: 8.2,
    launchSpeed: 18.0,
    launchGear: 2,
    overrunRpmMin: 4600,
  }),
  r34: Object.freeze({
    id: 'r34',
    name: 'Nissan Skyline GT-R R34',
    shortName: 'GT-R R34',
    badge: 'SKYLINE GT-R R34 V-SPEC // RB26DETT TWIN-TURBO • 6-MT',
    tachBadge: 'GT-R R34 // RB26',
    transLabel: '6-MT',
    unlockScore: 500000,
    maxGear: 6,
    idleRpm: 1000,
    redlineRpm: 8500,
    upshiftRpmFull: 8420,
    // 1st: 77 | 2nd: 126 | 3rd: 175 | 4th: 223 | 5th: 274 | 6th: 326 km/h
    gearTopSpeed: [0, 21.5, 35.0, 48.5, 62.0, 76.0, 90.6],
    gearAccelMult: [0, 1.56, 1.32, 1.15, 1.02, 0.90, 0.80],
    baseAccelScale: 14.8,
    aeroDragCoeff: 0.00084,
    rollDragBase: 0.74,
    rollDragSpeed: 0.0108,
    brakeDecel: 30.8,
    shiftCutDuration: 0.062,
    blipDuration: 0.155,
    shiftPitchKick: -0.022,
    steerRateOn: 12.6,
    steerRateOff: 15.2,
    lateralMaxOn: 13.3,
    lateralMaxOff: 15.1,
    lateralGripOn: 14.6,
    lateralGripOff: 8.8,
    launchSpeed: 21.0,
    launchGear: 2,
    overrunRpmMin: 4800,
  }),
  m8: Object.freeze({
    id: 'm8',
    name: 'BMW M8 Competition',
    shortName: 'BMW M8',
    badge: 'BMW M8 COMPETITION WIDEBODY // 4.4L TT V8 • 8-M STEPTRONIC',
    tachBadge: 'M8 COMP // 8-AT',
    transLabel: 'M-AT',
    unlockScore: 750000,
    maxGear: 8,
    idleRpm: 900,
    redlineRpm: 7500,
    upshiftRpmFull: 7420,
    // 1st: 72 | 2nd: 115 | 3rd: 160 | 4th: 205 | 5th: 250 | 6th: 293 | 7th: 329 | 8th: 360 km/h
    gearTopSpeed: [0, 20.0, 32.0, 44.5, 57.0, 69.5, 81.5, 91.5, 100.0],
    gearAccelMult: [0, 1.64, 1.40, 1.22, 1.08, 0.96, 0.86, 0.78, 0.72],
    baseAccelScale: 16.0,
    aeroDragCoeff: 0.00074,
    rollDragBase: 0.72,
    rollDragSpeed: 0.0102,
    brakeDecel: 32.5,
    shiftCutDuration: 0.044,
    blipDuration: 0.145,
    shiftPitchKick: -0.024,
    steerRateOn: 12.2,
    steerRateOff: 14.6,
    lateralMaxOn: 13.2,
    lateralMaxOff: 15.0,
    lateralGripOn: 14.4,
    lateralGripOff: 8.4,
    launchSpeed: 23.0,
    launchGear: 2,
    overrunRpmMin: 4500,
  }),
  m4gt3: Object.freeze({
    id: 'm4gt3',
    name: 'BMW M4 GT3 EVO',
    shortName: 'M4 GT3',
    badge: 'BMW M4 GT3 EVO // P58 3.0L TT RACE I6 • 6-SEQ XTRAC',
    tachBadge: 'M4 GT3 // 6-SEQ',
    transLabel: 'SEQ',
    unlockScore: 1000000,
    maxGear: 6,
    idleRpm: 1200,
    redlineRpm: 8800,
    upshiftRpmFull: 8720,
    // 1st: 90 | 2nd: 148 | 3rd: 209 | 4th: 272 | 5th: 335 | 6th: 396 km/h
    gearTopSpeed: [0, 25.0, 41.0, 58.0, 75.5, 93.0, 110.0],
    gearAccelMult: [0, 1.76, 1.50, 1.30, 1.14, 0.99, 0.86],
    baseAccelScale: 17.6,
    aeroDragCoeff: 0.00066,
    rollDragBase: 0.68,
    rollDragSpeed: 0.0095,
    brakeDecel: 35.5,
    shiftCutDuration: 0.042,
    blipDuration: 0.14,
    shiftPitchKick: -0.028,
    steerRateOn: 13.4,
    steerRateOff: 16.0,
    lateralMaxOn: 14.0,
    lateralMaxOff: 16.0,
    lateralGripOn: 15.6,
    lateralGripOff: 9.2,
    launchSpeed: 24.5,
    launchGear: 2,
    overrunRpmMin: 5000,
  }),
  supra: Object.freeze({
    id: 'supra',
    name: 'Toyota Supra MK4',
    shortName: 'SUPRA MK4',
    badge: 'TOYOTA SUPRA MK4 // 2JZ-GTE BIG SINGLE TURBO • 6-MT • 425 KM/H',
    tachBadge: 'SUPRA // 2JZ-GTE',
    transLabel: '6-MT',
    unlockScore: 1500000,
    maxGear: 6,
    idleRpm: 1050,
    redlineRpm: 8800,
    upshiftRpmFull: 8700,
    // 1st: 95 | 2nd: 158 | 3rd: 223 | 4th: 292 | 5th: 360 | 6th: 425 km/h
    gearTopSpeed: [0, 26.5, 44.0, 62.0, 81.0, 100.0, 118.6],
    gearAccelMult: [0, 1.78, 1.54, 1.34, 1.18, 1.02, 0.88],
    baseAccelScale: 19.2,
    aeroDragCoeff: 0.00058,
    rollDragBase: 0.65,
    rollDragSpeed: 0.009,
    brakeDecel: 35.8,
    shiftCutDuration: 0.052,
    blipDuration: 0.15,
    shiftPitchKick: -0.026,
    steerRateOn: 13.0,
    steerRateOff: 15.6,
    lateralMaxOn: 13.8,
    lateralMaxOff: 15.8,
    lateralGripOn: 15.0,
    lateralGripOff: 8.6,
    launchSpeed: 25.5,
    launchGear: 2,
    overrunRpmMin: 4600,
  }),
  r8: Object.freeze({
    id: 'r8',
    name: 'Audi R8 V10 Performance',
    shortName: 'AUDI R8',
    badge: 'AUDI R8 V10 PERFORMANCE QUATTRO // 5.2L FSI V10 • 7-STRONIC • 460 KM/H',
    tachBadge: 'R8 V10 // 7-DCT',
    transLabel: 'DCT',
    unlockScore: 1750000,
    maxGear: 7,
    idleRpm: 1100,
    redlineRpm: 8700,
    upshiftRpmFull: 8620,
    // 1st: 90 | 2nd: 149 | 3rd: 211 | 4th: 274 | 5th: 337 | 6th: 400 | 7th: 460 km/h
    gearTopSpeed: [0, 25.0, 41.5, 58.5, 76.0, 93.5, 111.0, 128.4],
    gearAccelMult: [0, 1.84, 1.60, 1.40, 1.24, 1.10, 0.96, 0.84],
    baseAccelScale: 21.0,
    aeroDragCoeff: 0.00052,
    rollDragBase: 0.62,
    rollDragSpeed: 0.0085,
    brakeDecel: 37.5,
    shiftCutDuration: 0.038,
    blipDuration: 0.135,
    shiftPitchKick: -0.024,
    steerRateOn: 13.6,
    steerRateOff: 16.2,
    lateralMaxOn: 14.4,
    lateralMaxOff: 16.4,
    lateralGripOn: 16.2,
    lateralGripOff: 9.4,
    launchSpeed: 26.5,
    launchGear: 2,
    overrunRpmMin: 5000,
  }),
  amggt: Object.freeze({
    id: 'amggt',
    name: 'AMG GT Black Series',
    shortName: 'AMG GT BS',
    badge: 'MERCEDES-AMG GT BLACK SERIES // 4.0L FLAT-PLANE TT V8 • 475 KM/H',
    tachBadge: 'AMG GT // 7-DCT',
    transLabel: 'DCT',
    unlockScore: 2000000,
    maxGear: 7,
    idleRpm: 1000,
    redlineRpm: 8000,
    upshiftRpmFull: 7920,
    // 1st: 94 | 2nd: 155 | 3rd: 218 | 4th: 283 | 5th: 347 | 6th: 412 | 7th: 475 km/h
    gearTopSpeed: [0, 26.0, 43.0, 60.5, 78.5, 96.5, 114.5, 132.5],
    gearAccelMult: [0, 1.88, 1.64, 1.44, 1.26, 1.12, 0.98, 0.86],
    baseAccelScale: 22.2,
    aeroDragCoeff: 0.00049,
    rollDragBase: 0.60,
    rollDragSpeed: 0.008,
    brakeDecel: 39.0,
    shiftCutDuration: 0.036,
    blipDuration: 0.135,
    shiftPitchKick: -0.026,
    steerRateOn: 13.8,
    steerRateOff: 16.5,
    lateralMaxOn: 14.6,
    lateralMaxOff: 16.6,
    lateralGripOn: 16.6,
    lateralGripOff: 9.6,
    launchSpeed: 27.5,
    launchGear: 2,
    overrunRpmMin: 4600,
  }),
  m4csl: Object.freeze({
    id: 'm4csl',
    name: 'BMW M4 CSL (2023)',
    shortName: 'M4 CSL',
    badge: 'BMW M4 CSL // SECRET HYPER-SPEC S58 TT I6 • 8-AT • 500 KM/H',
    tachBadge: 'M4 CSL // 500 SPEC',
    transLabel: 'M-AT',
    unlockScore: 0,
    secretCheat: true,
    maxGear: 8,
    idleRpm: 1050,
    redlineRpm: 8600,
    upshiftRpmFull: 8520,
    // 1st: 95 | 2nd: 155 | 3rd: 216 | 4th: 279 | 5th: 342 | 6th: 401 | 7th: 452 | 8th: 500 km/h
    gearTopSpeed: [0, 26.5, 43.0, 60.0, 77.5, 95.0, 111.5, 125.5, 139.5],
    gearAccelMult: [0, 1.96, 1.72, 1.52, 1.34, 1.18, 1.04, 0.92, 0.82],
    baseAccelScale: 24.6,
    aeroDragCoeff: 0.00045,
    rollDragBase: 0.56,
    rollDragSpeed: 0.0075,
    brakeDecel: 42.0,
    shiftCutDuration: 0.032,
    blipDuration: 0.125,
    shiftPitchKick: -0.028,
    steerRateOn: 14.4,
    steerRateOff: 17.0,
    lateralMaxOn: 15.2,
    lateralMaxOff: 17.2,
    lateralGripOn: 17.4,
    lateralGripOff: 10.2,
    launchSpeed: 29.0,
    launchGear: 2,
    overrunRpmMin: 4800,
  }),
});

export const CAR_IDS = Object.freeze(['ateca', 'r34', 'm8', 'm4gt3', 'supra', 'r8', 'amggt', 'm4csl']);

export const IDLE_RPM = CAR_PRESETS.ateca.idleRpm;
export const REDLINE_RPM = CAR_PRESETS.ateca.redlineRpm;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function createPhysics(initialCarId = 'ateca') {
  let activeCar = CAR_PRESETS[initialCarId] || CAR_PRESETS.ateca;

  const state = {
    carId: activeCar.id,
    x: LANE_CENTERS[2],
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
    autopilotTargetX: LANE_CENTERS[2],
    autopilotTimer: 2.0,
    roadCurvature: 0,
    roadSlope: 0,
    inTunnel: 0,
    zoneId: 'cairo',
  };

  function syncHighwayTelemetry() {
    state.roadCurvature = getRoadCurvature(state.distance);
    state.roadSlope = getRoadSlope(state.distance);
    state.inTunnel = getTunnelFactor(state.distance);
    state.zoneId = getZoneAt(state.distance).id;
    updateHighwayLUT(state.distance);
  }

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
    state.x = LANE_CENTERS[2];
    state.distance = Math.max(state.distance, 260);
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
    syncHighwayTelemetry();
  }

  function resetForDrive(spawnOptions = null) {
    const dist =
      spawnOptions && typeof spawnOptions.distance === 'number' && Number.isFinite(spawnOptions.distance)
        ? spawnOptions.distance
        : STAGING_BAYS[0].distance;
    const rawX =
      spawnOptions && typeof spawnOptions.x === 'number' && Number.isFinite(spawnOptions.x)
        ? spawnOptions.x
        : STAGING_BAYS[0].x;
    const standingStart =
      spawnOptions && spawnOptions.standingStart !== undefined ? Boolean(spawnOptions.standingStart) : true;
    const bounds = getLateralBounds(dist, rawX);

    state.distance = dist;
    state.x = clamp(rawX, bounds.minX, bounds.maxX);
    state.vx = 0;
    if (standingStart) {
      state.speed = 0;
      state.speedKmh = 0;
      state.gear = 1;
    } else {
      state.speed = activeCar.launchSpeed;
      state.speedKmh = state.speed * 3.6;
      state.gear = activeCar.launchGear;
    }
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
    syncHighwayTelemetry();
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
      const crashBounds = getLateralBounds(state.distance, state.x);
      if (state.x > crashBounds.maxX) {
        state.x = crashBounds.maxX;
        state.vx = -Math.abs(state.vx) * 0.4;
      } else if (state.x < crashBounds.minX) {
        state.x = crashBounds.minX;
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
      syncHighwayTelemetry();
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
        activeCar.id === 'm4gt3' || activeCar.id === 'r8' || activeCar.id === 'm4csl'
          ? 19.5
          : activeCar.id === 'r34' || activeCar.id === 'supra'
            ? 18.2
            : activeCar.id === 'm8' || activeCar.id === 'amggt'
              ? 16.5
              : 15.5;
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
      const gradePull = getRoadSlope(state.distance) * 6.5;
      longAccel -= aeroDrag + rollDrag + slipDrag + engineBrake + gradePull;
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

    // Lateral velocity & drift / slip physics (nimble low-speed authority when pulling out of staging bays)
    const absSpdNow = Math.abs(state.speed);
    const speedFactor = clamp(absSpdNow / 6.5, 0, 1);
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
    const curRoadKappa = getRoadCurvature(state.distance);
    const inStagingNow = state.distance < STAGING_OPEN_DIST && state.x > GUARDRAIL_X;
    const spdCurve = Math.min(absSpdNow, 110);
    const curveCentrifugal =
      !autopilot && !state.inReverse && !inStagingNow && state.speed > 12
        ? clamp(-curRoadKappa * spdCurve * spdCurve * (state.tcsEnabled ? 0.16 : 0.24), -5.8, 5.8)
        : 0;
    const targetVx = state.steerAngle * steerDirSign * maxLateralSpeed + driftPush + curveCentrifugal;
    const lateralGrip = state.tcsEnabled
      ? (handbrake > 0.1 ? 8.5 : activeCar.lateralGripOn)
      : (handbrake > 0.1 ? 4.4 : activeCar.lateralGripOff);
    state.vx += (targetVx - state.vx) * Math.min(1, lateralGrip * dt);
    const prevX = state.x;
    state.x += state.vx * dt;

    const bounds = getLateralBounds(state.distance, prevX);
    if (state.x > bounds.maxX) {
      state.x = bounds.maxX;
      if (state.vx > 0.4 && absSpdNow > 6) {
        state.scrapeIntensity = clamp(state.vx / 8 + 0.35, 0.35, 1);
        state.scrapeSide = 1;
        state.speed *= 0.94;
      }
      state.vx = -Math.abs(state.vx) * 0.28;
      state.slipAngle *= 0.45;
    } else if (state.x < bounds.minX) {
      state.x = bounds.minX;
      if (state.vx < -0.4 && absSpdNow > 6) {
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
    // Prevent reversing past the back concrete wall of the Staging Area
    const minStagingDist = STAGING_BACK_DIST + PLAYER_HALF_L + 0.6;
    if (bounds.inStaging && state.distance < minStagingDist) {
      state.distance = minStagingDist;
      if (state.speed < 0) state.speed = 0;
    }
    state.wheelSpin += state.speed * dt * 2.85;
    state.speedKmh = Math.abs(state.speed) * 3.6;

    if (!autopilot && state.speed > 0 && state.speedKmh > state.topSpeedKmh) {
      state.topSpeedKmh = state.speedKmh;
    }

    syncHighwayTelemetry();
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
