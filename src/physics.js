// Shared highway & player vehicle dimensions (single source of truth)
export const LANE_COUNT = 4;
export const LANE_WIDTH = 3.7;
export const LANE_CENTERS = Object.freeze([-5.55, -1.85, 1.85, 5.55]);
export const ROAD_HALF_WIDTH = 9.2;
export const GUARDRAIL_X = 8.95;

export const PLAYER_HALF_W = 0.96;
export const PLAYER_HALF_L = 2.22;
export const MAX_PLAYER_X = GUARDRAIL_X - PLAYER_HALF_W - 0.14; // 7.85m

// Authentic 992 Porsche 911 GT3 RS 7-speed close-ratio PDK gear speeds (m/s at 9,000 RPM)
// 1st: 68 km/h | 2nd: 112 km/h | 3rd: 155 km/h | 4th: 200 km/h | 5th: 244 km/h | 6th: 286 km/h | 7th: 326 km/h
export const MAX_GEAR = 7;
export const IDLE_RPM = 1000;
export const REDLINE_RPM = 9000;

const GEAR_TOP_SPEED = [0, 18.9, 31.1, 43.1, 55.6, 67.8, 79.4, 90.6];
// Naturally-aspirated 4.0L flat-six torque multiplication per gear (crisp scream through all 7 gears to 325+ km/h!)
const GEAR_ACCEL_MULT = [0, 1.48, 1.24, 1.08, 0.96, 0.86, 0.78, 0.72];

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function createPhysics() {
  const state = {
    x: LANE_CENTERS[1],
    vx: 0,
    speed: 34, // m/s (~122 km/h) initial menu cruise
    speedKmh: 122,
    distance: 0,
    gear: 3,
    pdkManual: false, // false = PDK AUTO (with paddle override), true = PDK MANUAL
    rpm: 0.65, // normalized 0..1 (maps 1000..9000 RPM)
    rpmValue: 6200, // exact RPM (1000..9000)
    steerAngle: 0, // smoothed wheel steer (-1..1)
    slipAngle: 0, // rear drift/yaw angle (rad)
    yawVisual: 0, // combined visual heading (rad)
    pitch: 0, // suspension pitch (rad; + squat, - nose dive)
    roll: 0, // suspension body roll (rad)
    throttle: 0,
    brake: 0,
    handbrake: 0,
    tcsEnabled: true,
    tcsActive: false,
    drifting: false,
    driftIntensity: 0, // 0..1
    scrapeIntensity: 0, // 0..1
    scrapeSide: 0, // -1 left, +1 right, 0 none
    justShifted: false, // true on PDK upshift (used by audio + exhaust flames)
    justDownshifted: false, // true on PDK rev-matched downshift blip
    justLiftedOff: false, // true when snapping off high-RPM full throttle (overrun crackle)
    onLimiter: false, // true when bouncing off 9,000 RPM spark-cut limiter
    limiterPhase: 0,
    shiftCutTimer: 0, // ~46ms dual-clutch ignition cut
    blipTimer: 0, // ~135ms rev-match downshift throttle blip
    manualOverrideTimer: 0, // briefly holds manually downshifted gear in PDK Auto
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

  function speedToRpmValue(speed, gear) {
    const top = GEAR_TOP_SPEED[gear] || GEAR_TOP_SPEED[1];
    const ratio = speed / top;
    return clamp(IDLE_RPM + ratio * (REDLINE_RPM - IDLE_RPM), IDLE_RPM, REDLINE_RPM + 120);
  }

  function resetForMenu() {
    state.x = LANE_CENTERS[1];
    state.vx = 0;
    state.speed = 36; // ~130 km/h
    state.speedKmh = 130;
    state.gear = 3;
    state.rpmValue = speedToRpmValue(state.speed, state.gear);
    state.rpm = clamp((state.rpmValue - IDLE_RPM) / (REDLINE_RPM - IDLE_RPM), 0, 1);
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

  function resetForDrive() {
    state.x = LANE_CENTERS[2];
    state.vx = 0;
    state.speed = 20.5; // Rolling 74 km/h highway launch in 2nd gear (~6,250 RPM ready to scream through 2->7!)
    state.speedKmh = 74;
    state.gear = 2;
    state.rpmValue = speedToRpmValue(state.speed, state.gear);
    state.rpm = clamp((state.rpmValue - IDLE_RPM) / (REDLINE_RPM - IDLE_RPM), 0, 1);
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
    state.topSpeedKmh = 74;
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
    if (state.crashed || state.gear >= MAX_GEAR) return false;
    // Prevent bogging below 2,400 RPM in next gear
    const nextRpm = speedToRpmValue(state.speed, state.gear + 1);
    if (nextRpm < 2400 && state.speed > 5) return false;
    state.gear += 1;
    state.rpmValue = nextRpm;
    state.rpm = clamp((state.rpmValue - IDLE_RPM) / (REDLINE_RPM - IDLE_RPM), 0, 1);
    state.pendingManualUpshift = true;
    state.shiftCutTimer = 0.048; // 48ms dual-clutch PDK spark cut!
    state.blipTimer = 0;
    state.manualOverrideTimer = 2.0;
    return true;
  }

  function requestShiftDown() {
    if (state.crashed || state.gear <= 1) return false;
    // Real Porsche PDK over-rev protection: deny downshift if lower gear would exceed 9,100 RPM
    const lowerTop = GEAR_TOP_SPEED[state.gear - 1];
    const unclampedLowerRpm = IDLE_RPM + (state.speed / lowerTop) * (REDLINE_RPM - IDLE_RPM);
    if (unclampedLowerRpm > REDLINE_RPM + 100) return false;
    state.gear -= 1;
    state.rpmValue = clamp(unclampedLowerRpm + 380, IDLE_RPM, REDLINE_RPM);
    state.rpm = clamp((state.rpmValue - IDLE_RPM) / (REDLINE_RPM - IDLE_RPM), 0, 1);
    state.pendingManualDownshift = true;
    state.blipTimer = 0.145; // Crisp GT3 RS rev-match throttle blip!
    state.shiftCutTimer = 0;
    state.manualOverrideTimer = 2.4;
    return true;
  }

  function triggerCrash(impactSide) {
    if (state.crashed) return;
    state.crashed = true;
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
      state.rpmValue = Math.max(IDLE_RPM, state.rpmValue - 7000 * dt);
      state.rpm = clamp((state.rpmValue - IDLE_RPM) / (REDLINE_RPM - IDLE_RPM), 0, 1);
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

    // Detect crisp lift-off from high-RPM throttle for GT3 RS exhaust overrun rasp
    if (!autopilot && state.prevThrottle > 0.65 && throttle < 0.12 && state.rpmValue > 5800) {
      state.justLiftedOff = true;
    }
    state.prevThrottle = throttle;

    state.throttle = throttle;
    state.brake = brake;
    state.handbrake = handbrake;

    // Smooth steering filter (razor-sharp GT3 RS front axle!)
    const steerRate = state.tcsEnabled ? 12.2 : 14.8;
    state.steerAngle += (rawSteer - state.steerAngle) * Math.min(1, steerRate * dt);

    // Tick PDK timers
    if (state.shiftCutTimer > 0) {
      state.shiftCutTimer = Math.max(0, state.shiftCutTimer - dt);
    }
    if (state.blipTimer > 0) {
      state.blipTimer = Math.max(0, state.blipTimer - dt);
    }
    if (state.manualOverrideTimer > 0) {
      state.manualOverrideTimer = Math.max(0, state.manualOverrideTimer - dt);
    }

    const gearIdx = state.gear;
    const gearTop = GEAR_TOP_SPEED[gearIdx];

    // Naturally-aspirated 4.0L flat-six power curve: crisp midrange, ferocious top-end surge from 6,000–9,000 RPM!
    const rpmNorm = state.rpm;
    const naTorqueCurve = 0.72 + 0.28 * Math.sin(clamp(rpmNorm, 0, 1) * Math.PI * 0.82) + (rpmNorm > 0.62 ? (rpmNorm - 0.62) * 0.44 : 0);
    const baseAccel = 14.8 * GEAR_ACCEL_MULT[gearIdx] * naTorqueCurve;

    // GT3 RS aero drag balanced so 7th gear pulls strongly past 300+ km/h to 326 km/h at 9,000 RPM!
    const aeroDrag = 0.00086 * state.speed * state.speed;
    const rollDrag = 0.75 + 0.011 * state.speed;
    const slipDrag = Math.abs(state.slipAngle) * state.speed * 0.28;

    // TCS traction demand check
    let tcsPowerCut = 1.0;
    const rawSlipDemand =
      Math.abs(state.steerAngle) * (0.55 + throttle * 0.65) * clamp(state.speed / 36, 0.25, 1.35) +
      handbrake * 1.45;

    let tcsIntervening = false;
    if (state.tcsEnabled && !autopilot) {
      if (rawSlipDemand > 0.72 || Math.abs(state.slipAngle) > 0.085) {
        tcsIntervening = true;
        tcsPowerCut = 0.86;
      }
    }
    state.tcsActive = tcsIntervening;

    // Hard 9,000 RPM rev-limiter check (active in 7th at Vmax, or in PDK Manual at any gear redline)
    const atGearRedline = state.speed >= gearTop * 0.996;
    const shouldBounceLimiter =
      atGearRedline &&
      throttle > 0.15 &&
      (gearIdx === MAX_GEAR || state.pdkManual);

    state.onLimiter = shouldBounceLimiter;
    let limiterPowerMult = 1.0;
    if (shouldBounceLimiter) {
      state.limiterPhase += dt * 17.5; // crisp ~17.5 Hz motorsport spark-cut bounce
      limiterPowerMult = Math.sin(state.limiterPhase * Math.PI * 2) > 0 ? 0.12 : 0.0;
    } else {
      state.limiterPhase = 0;
    }

    let longAccel = 0;
    if (throttle > 0.01 && state.shiftCutTimer <= 0) {
      longAccel += throttle * baseAccel * tcsPowerCut * limiterPowerMult;
    }
    if (brake > 0.01) {
      // Carbon-ceramic PCCB brakes — huge stopping authority!
      longAccel -= brake * 30.0;
    }
    if (handbrake > 0.01) {
      longAccel -= handbrake * 12.0;
    }
    // Engine braking is stronger in lower gears at high RPM
    const engineBrake = throttle < 0.05 ? (0.45 + rpmNorm * 1.35) : 0;
    longAccel -= aeroDrag + rollDrag + slipDrag + engineBrake;

    const prevSpeed = state.speed;
    const maxSpeedCap = state.pdkManual ? gearTop : GEAR_TOP_SPEED[MAX_GEAR];
    state.speed = clamp(state.speed + longAccel * dt, 0, maxSpeedCap);
    const actualLongAccel = dt > 0.0001 ? (state.speed - prevSpeed) / dt : 0;

    // ---- 7-Speed PDK Automatic Shift Logic (Instantaneous Dual-Clutch!) ----
    const coupledRpm = speedToRpmValue(state.speed, state.gear);

    if (!state.pdkManual) {
      // Upshift right at 8,920 RPM under full gas, or lower (~5,600–7,400) when cruising lightly
      const upshiftRpm = autopilot
        ? 6800
        : throttle > 0.72
          ? 8920
          : throttle > 0.3
            ? 7400
            : 6000;

      if (
        state.gear < MAX_GEAR &&
        coupledRpm >= upshiftRpm &&
        throttle > 0.15 &&
        (state.manualOverrideTimer <= 0 || coupledRpm >= 8940)
      ) {
        state.gear += 1;
        state.justShifted = true;
        state.shiftCutTimer = 0.046; // 46ms lightning PDK dual-clutch snap!
        state.blipTimer = 0;
        state.rpmValue = speedToRpmValue(state.speed, state.gear);
      } else if (state.gear > 1) {
        // Aggressive GT3 RS PDK sport downshift with rev-matched throttle blip!
        const lowerGearRpm = speedToRpmValue(state.speed, state.gear - 1);
        const downshiftThreshold = brake > 0.25 ? 5900 : throttle > 0.85 ? 5200 : 3700;
        const safeCeiling = brake > 0.25 ? 8550 : 8150;
        if (coupledRpm < downshiftThreshold && lowerGearRpm < safeCeiling) {
          state.gear -= 1;
          state.justDownshifted = true;
          state.blipTimer = 0.135; // Automatic GT3 RS PDK downshift rev-match bark!
          state.rpmValue = clamp(lowerGearRpm + 360, IDLE_RPM, REDLINE_RPM);
        }
      }
    }

    // Smooth mechanically-locked RPM tracking (near-instant clutch lockup, plus blip & limiter bounce!)
    let targetRpmVal = speedToRpmValue(state.speed, state.gear);

    // Slight free-rev throttle flare when nearly stationary in 1st
    if (state.speed < 4 && throttle > 0.1) {
      targetRpmVal = Math.max(targetRpmVal, IDLE_RPM + throttle * 3600);
    }
    // Slight wheelspin RPM surge when TCS is OFF and drifting hard
    if (!state.tcsEnabled && throttle > 0.5 && Math.abs(state.slipAngle) > 0.12) {
      targetRpmVal = Math.min(REDLINE_RPM, targetRpmVal + 420);
    }
    // Downshift rev-match throttle blip peak
    if (state.blipTimer > 0) {
      targetRpmVal = Math.min(REDLINE_RPM, targetRpmVal + (state.blipTimer / 0.14) * 520);
    }
    // 9,000 RPM limiter stutter
    if (state.onLimiter) {
      targetRpmVal = REDLINE_RPM - (limiterPowerMult > 0 ? 40 : 320);
    }

    // PDK dual-clutch snaps RPM almost instantaneously (very high follow rate!)
    const rpmFollowRate = state.justShifted || state.justDownshifted ? 60 : 28;
    state.rpmValue += (targetRpmVal - state.rpmValue) * Math.min(1, rpmFollowRate * dt);
    state.rpmValue = clamp(state.rpmValue, IDLE_RPM, REDLINE_RPM);
    state.rpm = clamp((state.rpmValue - IDLE_RPM) / (REDLINE_RPM - IDLE_RPM), 0, 1);

    // Lateral velocity & drift / slip physics (TCS ON vs TCS OFF)
    const speedFactor = clamp(state.speed / 12, 0, 1);
    const highSpeedAuthority = 1.0 - clamp((state.speed - 40) / 140, 0, 0.24);
    const maxLateralSpeed = (state.tcsEnabled ? 13.0 : 14.8) * speedFactor * highSpeedAuthority;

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

    const driftPush = state.tcsEnabled ? 0 : -state.slipAngle * 8.5 * speedFactor;
    const targetVx = state.steerAngle * maxLateralSpeed + driftPush;
    const lateralGrip = state.tcsEnabled
      ? (handbrake > 0.1 ? 8.5 : 14.0)
      : (handbrake > 0.1 ? 4.4 : 8.4);
    state.vx += (targetVx - state.vx) * Math.min(1, lateralGrip * dt);
    state.x += state.vx * dt;

    // Guardrail contact & scrape handling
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

    // Visual heading, suspension roll & pitch (stiff GT3 RS motorsport chassis!)
    const headingFromVx = state.speed > 3 ? Math.atan2(-state.vx, state.speed * 1.15) : 0;
    state.yawVisual = clamp(headingFromVx + state.slipAngle * 0.85, -0.52, 0.52);

    const targetRoll = clamp(state.vx * 0.0075 + state.steerAngle * 0.028, -0.1, 0.1);
    // Subtle crisp shift kick into suspension pitch on PDK upshift
    const shiftKick = state.shiftCutTimer > 0 ? -0.014 : 0;
    const targetPitch = clamp(actualLongAccel * 0.0022 + shiftKick, -0.052, 0.038);
    state.roll += (targetRoll - state.roll) * Math.min(1, 12 * dt);
    state.pitch += (targetPitch - state.pitch) * Math.min(1, 12 * dt);

    const absSlip = Math.abs(state.slipAngle);
    const rawDrift = clamp((absSlip - 0.08) / 0.26 + (handbrake > 0.1 && state.speed > 12 ? 0.45 : 0), 0, 1);
    state.driftIntensity = state.speed > 10 ? rawDrift : 0;
    state.drifting = !state.tcsEnabled && state.driftIntensity > 0.32 && state.speed > 20;

    state.distance += state.speed * dt;
    state.wheelSpin += state.speed * dt * 2.85;
    state.speedKmh = state.speed * 3.6;

    if (!autopilot && state.speedKmh > state.topSpeedKmh) {
      state.topSpeedKmh = state.speedKmh;
    }

    return state;
  }

  return {
    state,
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
