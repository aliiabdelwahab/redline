// Shared highway & player vehicle dimensions (single source of truth)
export const LANE_COUNT = 4;
export const LANE_WIDTH = 3.7;
export const LANE_CENTERS = Object.freeze([-5.55, -1.85, 1.85, 5.55]);
export const ROAD_HALF_WIDTH = 9.2;
export const GUARDRAIL_X = 8.95;

export const PLAYER_HALF_W = 0.96;
export const PLAYER_HALF_L = 2.22;
export const MAX_PLAYER_X = GUARDRAIL_X - PLAYER_HALF_W - 0.14; // 7.85m

// 6-speed sporty coupe gear speed bands (m/s)
// Max speed ~90 m/s (~324 km/h)
const GEAR_MAX_SPEED = [0, 17.5, 29.0, 42.5, 57.5, 73.5, 91.5];
const GEAR_ACCEL_MULT = [0, 1.38, 1.18, 1.0, 0.84, 0.68, 0.54];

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
    rpm: 0.52, // normalized 0..1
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
    justShifted: false,
    shiftCutTimer: 0,
    wheelSpin: 0,
    crashed: false,
    crashSpinVel: 0,
    topSpeedKmh: 0,
    autopilotTargetX: LANE_CENTERS[1],
    autopilotTimer: 2.0,
  };

  function resetForMenu() {
    state.x = LANE_CENTERS[1];
    state.vx = 0;
    state.speed = 35;
    state.speedKmh = 126;
    state.gear = 3;
    state.rpm = 0.55;
    state.steerAngle = 0;
    state.slipAngle = 0;
    state.yawVisual = 0;
    state.pitch = 0;
    state.roll = 0;
    state.throttle = 0.45;
    state.brake = 0;
    state.handbrake = 0;
    state.tcsActive = false;
    state.drifting = false;
    state.driftIntensity = 0;
    state.scrapeIntensity = 0;
    state.scrapeSide = 0;
    state.justShifted = false;
    state.shiftCutTimer = 0;
    state.crashed = false;
    state.crashSpinVel = 0;
    state.topSpeedKmh = 0;
  }

  function resetForDrive() {
    state.x = LANE_CENTERS[2];
    state.vx = 0;
    state.speed = 26; // Rolling 94 km/h highway launch
    state.speedKmh = 94;
    state.gear = 2;
    state.rpm = 0.62;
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
    state.shiftCutTimer = 0;
    state.crashed = false;
    state.crashSpinVel = 0;
    state.topSpeedKmh = 94;
  }

  function setTCS(enabled) {
    state.tcsEnabled = Boolean(enabled);
    if (!state.tcsEnabled) {
      state.tcsActive = false;
    }
  }

  function triggerCrash(impactSide) {
    if (state.crashed) return;
    state.crashed = true;
    const dir = impactSide >= 0 ? 1 : -1;
    state.vx = -dir * Math.max(7.5, Math.min(14, state.speed * 0.2));
    state.crashSpinVel = dir * (2.6 + Math.min(2.2, state.speed * 0.03));
    state.tcsActive = false;
  }

  function update(dt, controls, autopilot) {
    state.justShifted = false;
    state.scrapeIntensity = 0;
    state.scrapeSide = 0;

    if (state.crashed) {
      // Dramatic spin-out & deceleration to rest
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
      state.rpm = Math.max(0.08, state.rpm - 1.5 * dt);
      state.throttle = 0;
      state.brake = 1;
      state.handbrake = 0;
      state.driftIntensity = state.speed > 4 ? 0.8 : 0;
      state.drifting = false;
      return state;
    }

    // Read inputs (or smooth scenic autopilot on start screen)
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

    state.throttle = throttle;
    state.brake = brake;
    state.handbrake = handbrake;

    // Smooth steering filter (responsive yet composed at 300 km/h)
    const steerRate = state.tcsEnabled ? 11.5 : 14.0;
    state.steerAngle += (rawSteer - state.steerAngle) * Math.min(1, steerRate * dt);

    // Longitudinal acceleration & drag
    if (state.shiftCutTimer > 0) {
      state.shiftCutTimer = Math.max(0, state.shiftCutTimer - dt);
    }

    const gearIdx = state.gear;
    const baseAccel = 14.2 * GEAR_ACCEL_MULT[gearIdx];
    const aeroDrag = 0.00118 * state.speed * state.speed;
    const rollDrag = 0.85 + 0.015 * state.speed;
    const slipDrag = Math.abs(state.slipAngle) * state.speed * 0.28;

    // TCS gently trims excess wheelspin power when rear slip spikes under throttle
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

    let longAccel = 0;
    if (throttle > 0.01 && state.shiftCutTimer <= 0) {
      longAccel += throttle * baseAccel * tcsPowerCut;
    }
    if (brake > 0.01) {
      longAccel -= brake * 27.5;
    }
    if (handbrake > 0.01) {
      longAccel -= handbrake * 11.5;
    }
    // Engine braking + aero + rolling + drift drag
    longAccel -= aeroDrag + rollDrag + slipDrag;

    // Gentle minimum rolling speed while actively driving unless braking hard
    const prevSpeed = state.speed;
    state.speed = clamp(state.speed + longAccel * dt, 0, 90.5);
    const actualLongAccel = dt > 0.0001 ? (state.speed - prevSpeed) / dt : 0;

    // Automatic 6-speed gearbox + RPM calculation
    const minGearSpd = GEAR_MAX_SPEED[gearIdx - 1] * 0.72;
    const maxGearSpd = GEAR_MAX_SPEED[gearIdx];
    let rpmTarget = clamp((state.speed - minGearSpd) / Math.max(1, maxGearSpd - minGearSpd), 0.14, 1.0);
    // Slight RPM flare under throttle/wheelspin when TCS is OFF
    if (!state.tcsEnabled && throttle > 0.5 && Math.abs(state.slipAngle) > 0.12) {
      rpmTarget = Math.min(1.0, rpmTarget + 0.08);
    }
    state.rpm += (rpmTarget - state.rpm) * Math.min(1, 14 * dt);

    if (state.gear < 6 && state.speed > GEAR_MAX_SPEED[state.gear] * 0.96 && throttle > 0.2) {
      state.gear += 1;
      state.rpm = 0.64;
      state.justShifted = true;
      state.shiftCutTimer = 0.065;
    } else if (state.gear > 1 && state.speed < GEAR_MAX_SPEED[state.gear - 1] * 0.74) {
      state.gear -= 1;
      state.rpm = 0.76;
    }

    // Lateral velocity & drift / slip physics (TCS ON vs TCS OFF)
    const speedFactor = clamp(state.speed / 12, 0, 1);
    const highSpeedAuthority = 1.0 - clamp((state.speed - 40) / 140, 0, 0.26);
    const maxLateralSpeed = (state.tcsEnabled ? 12.6 : 14.4) * speedFactor * highSpeedAuthority;

    // Handbrake + steering kicks rear slip out; TCS OFF also kicks rear out on aggressive high-speed weaves
    let targetSlip = 0;
    if (state.speed > 9) {
      if (state.tcsEnabled) {
        // Planted, controlled chassis: minimal slip even during handbrake tap
        targetSlip = -state.steerAngle * (0.045 + handbrake * 0.09);
      } else {
        // Raw RWD coupe oversteer: big controllable drift angles!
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

    // Lateral target speed blends steering input with rear drift momentum
    const driftPush = state.tcsEnabled ? 0 : -state.slipAngle * 8.5 * speedFactor;
    const targetVx = state.steerAngle * maxLateralSpeed + driftPush;
    const lateralGrip = state.tcsEnabled
      ? (handbrake > 0.1 ? 8.5 : 13.5)
      : (handbrake > 0.1 ? 4.4 : 8.2);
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

    // Visual heading, suspension roll & pitch
    const headingFromVx = state.speed > 3 ? Math.atan2(-state.vx, state.speed * 1.15) : 0;
    state.yawVisual = clamp(headingFromVx + state.slipAngle * 0.85, -0.52, 0.52);

    const targetRoll = clamp(state.vx * 0.0085 + state.steerAngle * 0.032, -0.11, 0.11);
    const targetPitch = clamp(actualLongAccel * 0.0024, -0.055, 0.042);
    state.roll += (targetRoll - state.roll) * Math.min(1, 11 * dt);
    state.pitch += (targetPitch - state.pitch) * Math.min(1, 10 * dt);

    // Drift intensity for audio tire screech & HUD
    const absSlip = Math.abs(state.slipAngle);
    const rawDrift = clamp((absSlip - 0.08) / 0.26 + (handbrake > 0.1 && state.speed > 12 ? 0.45 : 0), 0, 1);
    state.driftIntensity = state.speed > 10 ? rawDrift : 0;
    state.drifting = !state.tcsEnabled && state.driftIntensity > 0.32 && state.speed > 20;

    // Advance highway distance & wheel rotation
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
    triggerCrash,
    update,
  };
}
