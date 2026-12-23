// Multi-touch pointerId controller + iOS Gyroscope permission + Desktop keyboard + Steering Wheel / Pedals / Gamepad API

const WHEEL_STORAGE_KEY = 'redline_wheel_config_v1';

const WHEEL_KEYWORDS = [
  'wheel',
  'g29',
  'g920',
  'g923',
  'g27',
  'g25',
  'driving force',
  'thrustmaster',
  't150',
  't248',
  't300',
  't500',
  'tmx',
  'tx racing',
  'fanatec',
  'moza',
  'simagic',
  'pxn',
  'hori',
  '046d', // Logitech VID
  '044f', // Thrustmaster VID
  '0eb7', // Fanatec VID
  '346e', // Moza VID
];

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function isLikelyWheel(gp) {
  if (!gp || !gp.id) return false;
  const lower = gp.id.toLowerCase();
  for (let i = 0; i < WHEEL_KEYWORDS.length; i++) {
    if (lower.includes(WHEEL_KEYWORDS[i])) return true;
  }
  return gp.mapping !== 'standard';
}

function createDefaultWheelConfig() {
  return {
    customBound: false,
    steerSensitivity: 1.6,
    deadzone: 0.03,
    invertSteer: false,
    // Each binding: { kind: 'axis'|'button', padIndex: -1 (any/primary) or >=0, index: number, rest: number, active: number }
    steer: { kind: 'axis', padIndex: -1, index: 0, rest: 0, active: 1 },
    gas: { kind: 'auto', padIndex: -1, index: 7, rest: 0, active: 1 },
    brake: { kind: 'auto', padIndex: -1, index: 6, rest: 0, active: 1 },
    handbrake: { kind: 'auto', padIndex: -1, index: 0, rest: 0, active: 1 },
    shiftUp: { kind: 'auto', padIndex: -1, index: 5, rest: 0, active: 1 },
    shiftDown: { kind: 'auto', padIndex: -1, index: 4, rest: 0, active: 1 },
    beams: { kind: 'auto', padIndex: -1, index: 8, rest: 0, active: 1 },
    camera: { kind: 'auto', padIndex: -1, index: 3, rest: 0, active: 1 },
    tcs: { kind: 'auto', padIndex: -1, index: 1, rest: 0, active: 1 },
  };
}

function loadWheelConfig() {
  const def = createDefaultWheelConfig();
  try {
    const raw = window.localStorage.getItem(WHEEL_STORAGE_KEY);
    if (!raw) return def;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return def;
    return {
      customBound: Boolean(parsed.customBound),
      steerSensitivity: clamp(Number(parsed.steerSensitivity) || 1.6, 0.8, 3.5),
      deadzone: clamp(Number(parsed.deadzone) ?? 0.03, 0, 0.15),
      invertSteer: Boolean(parsed.invertSteer),
      steer: parsed.steer || def.steer,
      gas: parsed.gas || def.gas,
      brake: parsed.brake || def.brake,
      handbrake: parsed.handbrake || def.handbrake,
      shiftUp: parsed.shiftUp || def.shiftUp,
      shiftDown: parsed.shiftDown || def.shiftDown,
      beams: parsed.beams || def.beams,
      camera: parsed.camera || def.camera,
      tcs: parsed.tcs || def.tcs,
    };
  } catch {
    return def;
  }
}

function saveWheelConfig(cfg) {
  try {
    window.localStorage.setItem(WHEEL_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore storage quota / private mode
  }
}

export function createInput(callbacks) {
  const {
    onFirstGesture,
    onCycleCamera,
    onCycleBeams,
    onToggleTCS,
    onTogglePDK,
    onShiftUp,
    onShiftDown,
    onToggleMute,
    onRestartOrStart,
    onGyroStateChange,
    onGamepadStateChange,
  } = callbacks;

  // Persistent control output object (mutated in place, zero per-frame allocations)
  const controls = {
    throttle: 0,
    brake: 0,
    handbrake: 0,
    steer: 0,
    flashHeld: false,
    rearViewHeld: false,
    steerTouchActive: false,
    gyroEnabled: false,
    gamepadConnected: false,
    gamepadIsWheel: false,
    gamepadGas: 0,
    gamepadBrake: 0,
    gamepadHandbrake: 0,
    gamepadSteer: 0,
  };

  // Independent multi-touch pointer sets keyed by pointerId
  const gasPointers = new Set();
  const brakePointers = new Set();
  const handbrakePointers = new Set();
  let steerPointerId = null;
  let touchSteerValue = 0;

  // Keyboard state
  const keys = {
    gas: false,
    brake: false,
    handbrake: false,
    left: false,
    right: false,
    flash: false,
    rearView: false,
    lastSteerDir: 0, // -1 left, 1 right — makes rapid A/D counter-steering feel instant
  };

  // Gyroscope state
  const hasGyroAPI = typeof window !== 'undefined' && 'DeviceOrientationEvent' in window;
  const needsIOSPermission =
    hasGyroAPI && typeof window.DeviceOrientationEvent.requestPermission === 'function';

  let gyroEnabled = false;
  let gyroListening = false;
  let gyroReceivedSample = false;
  let gyroZeroOffset = null;
  let gyroRawSteer = 0;
  let gyroFilteredSteer = 0;

  // Gamepad / Steering Wheel state (pre-allocated buffers, zero per-frame allocations)
  const hasGamepadAPI =
    typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function';
  let wheelConfig = loadWheelConfig();
  let primaryPadIndex = -1;
  let connectedCount = 0;
  let primaryPadName = '';
  let primaryPadIsWheel = false;

  // Track resting axis values on non-standard wheels so inverted (+1 -> -1) pedals work automatically
  const MAX_PADS = 4;
  const MAX_AXES = 12;
  const MAX_BTNS = 32;
  const axisRestCache = new Float32Array(MAX_PADS * MAX_AXES);
  const axisSeenCache = new Uint8Array(MAX_PADS * MAX_AXES);
  const prevBtnState = new Uint8Array(MAX_PADS * MAX_BTNS);
  let prevCamPressed = false;
  let prevTcsPressed = false;
  let prevBeamsPressed = false;
  let prevShiftUpPressed = false;
  let prevShiftDownPressed = false;
  let prevStartPressed = false;

  // Interactive binding capture state
  let bindTarget = null; // null | 'steer' | 'gas' | 'brake' | 'handbrake' | 'camera' | 'tcs'
  let bindCallback = null;
  const bindBaselineAxes = new Float32Array(MAX_PADS * MAX_AXES);
  const bindBaselineBtns = new Uint8Array(MAX_PADS * MAX_BTNS);

  // DOM elements
  const gasEl = document.getElementById('pedal-gas');
  const brakeEl = document.getElementById('pedal-brake');
  const handbrakeEl = document.getElementById('btn-handbrake');
  const steerPadEl = document.getElementById('steer-pad');
  const steerLeftZone = document.getElementById('steer-left-zone');
  const steerRightZone = document.getElementById('steer-right-zone');

  function notifyGesture() {
    if (onFirstGesture) onFirstGesture();
  }

  // Generic independent multi-touch button binder using pointerId
  function bindPointerSet(el, pointerSet, onChange) {
    if (!el) return;

    const release = (e) => {
      if (!pointerSet.has(e.pointerId)) return;
      pointerSet.delete(e.pointerId);
      if (pointerSet.size === 0) {
        el.classList.remove('pressed');
      }
      onChange();
    };

    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      notifyGesture();
      pointerSet.add(e.pointerId);
      el.classList.add('pressed');
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable
      }
      onChange();
    });

    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('lostpointercapture', release);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  function syncPedals() {
    const manualGas = gasPointers.size > 0 || keys.gas ? 1 : 0;
    const manualBrake = brakePointers.size > 0 || keys.brake ? 1 : 0;
    const manualHandbrake = handbrakePointers.size > 0 || keys.handbrake ? 1 : 0;

    controls.throttle = manualGas > controls.gamepadGas ? manualGas : controls.gamepadGas;
    controls.brake = manualBrake > controls.gamepadBrake ? manualBrake : controls.gamepadBrake;
    controls.handbrake =
      manualHandbrake > controls.gamepadHandbrake ? manualHandbrake : controls.gamepadHandbrake;

    // Reflect physical wheel/controller pedal presses subtly on the on-screen pedals
    if (gasEl) {
      gasEl.classList.toggle('pressed', controls.throttle > 0.08);
    }
    if (brakeEl) {
      brakeEl.classList.toggle('pressed', controls.brake > 0.08);
    }
    if (handbrakeEl) {
      handbrakeEl.classList.toggle('pressed', controls.handbrake > 0.25);
    }
  }

  bindPointerSet(gasEl, gasPointers, syncPedals);
  bindPointerSet(brakeEl, brakePointers, syncPedals);
  bindPointerSet(handbrakeEl, handbrakePointers, syncPedals);

  // Touch steering pad (tracks its own pointerId independently of pedals & handbrake)
  function updateTouchSteerFromEvent(e) {
    if (!steerPadEl) return;
    const rect = steerPadEl.getBoundingClientRect();
    if (rect.width <= 0) return;
    const norm = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    if (Math.abs(norm) < 0.08) {
      touchSteerValue = 0;
    } else {
      touchSteerValue = clamp(norm * 1.25, -1, 1);
    }
    syncTouchSteerVisuals();
  }

  function syncTouchSteerVisuals() {
    if (steerLeftZone) {
      steerLeftZone.classList.toggle('active', steerPointerId !== null && touchSteerValue < -0.1);
    }
    if (steerRightZone) {
      steerRightZone.classList.toggle('active', steerPointerId !== null && touchSteerValue > 0.1);
    }
  }

  if (steerPadEl) {
    steerPadEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      notifyGesture();
      if (steerPointerId === null) {
        steerPointerId = e.pointerId;
        try {
          steerPadEl.setPointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
        updateTouchSteerFromEvent(e);
      }
    });

    steerPadEl.addEventListener('pointermove', (e) => {
      if (e.pointerId !== steerPointerId) return;
      e.preventDefault();
      updateTouchSteerFromEvent(e);
    });

    const releaseSteer = (e) => {
      if (e.pointerId !== steerPointerId) return;
      steerPointerId = null;
      touchSteerValue = 0;
      syncTouchSteerVisuals();
    };

    steerPadEl.addEventListener('pointerup', releaseSteer);
    steerPadEl.addEventListener('pointercancel', releaseSteer);
    steerPadEl.addEventListener('lostpointercapture', releaseSteer);
    steerPadEl.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // ---- Gyroscope Steering (Landscape-aware + explicit iOS requestPermission) ----
  function getOrientationAngle() {
    if (window.screen && window.screen.orientation && typeof window.screen.orientation.angle === 'number') {
      return window.screen.orientation.angle;
    }
    if (typeof window.orientation === 'number') {
      return window.orientation;
    }
    return 0;
  }

  function handleDeviceOrientation(event) {
    if (!gyroEnabled) return;
    if (typeof event.beta !== 'number' && typeof event.gamma !== 'number') return;

    const angle = getOrientationAngle();
    let tiltDeg = 0;

    if (angle === 90) {
      tiltDeg = event.beta ?? 0;
    } else if (angle === -90 || angle === 270) {
      tiltDeg = -(event.beta ?? 0);
    } else if (angle === 180) {
      tiltDeg = -(event.gamma ?? 0);
    } else {
      tiltDeg = event.gamma ?? 0;
    }

    if (!gyroReceivedSample) {
      gyroReceivedSample = true;
      gyroZeroOffset = clamp(tiltDeg, -12, 12);
    }

    const centered = tiltDeg - (gyroZeroOffset ?? 0);
    const deadzone = 2.2;
    const maxAngle = 24.0;

    if (Math.abs(centered) <= deadzone) {
      gyroRawSteer = 0;
    } else {
      const sign = centered > 0 ? 1 : -1;
      const mag = clamp((Math.abs(centered) - deadzone) / (maxAngle - deadzone), 0, 1);
      gyroRawSteer = sign * Math.pow(mag, 1.22);
    }
  }

  function attachGyroListener() {
    if (gyroListening) return;
    window.addEventListener('deviceorientation', handleDeviceOrientation, { passive: true });
    gyroListening = true;
  }

  function detachGyroListener() {
    if (!gyroListening) return;
    window.removeEventListener('deviceorientation', handleDeviceOrientation);
    gyroListening = false;
  }

  async function enableGyro() {
    notifyGesture();

    if (!hasGyroAPI) {
      gyroEnabled = false;
      controls.gyroEnabled = false;
      if (onGyroStateChange) onGyroStateChange(false, 'Gyro unavailable — using Touch & Keys');
      return { ok: false, message: 'Gyroscope unavailable on this device. Touch & Keyboard active.' };
    }

    if (needsIOSPermission) {
      try {
        const permission = await window.DeviceOrientationEvent.requestPermission();
        if (permission !== 'granted') {
          gyroEnabled = false;
          controls.gyroEnabled = false;
          if (onGyroStateChange) onGyroStateChange(false, 'Gyro permission denied — using Touch');
          return { ok: false, message: 'Motion access denied. Touch steering remains active.' };
        }
      } catch {
        gyroEnabled = false;
        controls.gyroEnabled = false;
        if (onGyroStateChange) onGyroStateChange(false, 'Gyro requires HTTPS & tap gesture');
        return { ok: false, message: 'Could not enable motion sensors. Using Touch steering.' };
      }
    }

    gyroEnabled = true;
    gyroReceivedSample = false;
    gyroZeroOffset = null;
    gyroRawSteer = 0;
    gyroFilteredSteer = 0;
    controls.gyroEnabled = true;
    attachGyroListener();

    if (onGyroStateChange) onGyroStateChange(true, 'Gyro steering active (tilt to steer)');
    return { ok: true, message: 'Gyroscope active! Tilt device to steer (touch fallback always ready).' };
  }

  function disableGyro() {
    gyroEnabled = false;
    gyroRawSteer = 0;
    gyroFilteredSteer = 0;
    controls.gyroEnabled = false;
    detachGyroListener();
    if (onGyroStateChange) onGyroStateChange(false, 'Touch & Keyboard steering');
  }

  async function toggleGyro() {
    if (gyroEnabled) {
      disableGyro();
      return { ok: true, enabled: false, message: 'Switched to Touch steering' };
    }
    const res = await enableGyro();
    return { ok: res.ok, enabled: gyroEnabled, message: res.message };
  }

  window.addEventListener('orientationchange', () => {
    if (gyroEnabled) {
      gyroReceivedSample = false;
      gyroZeroOffset = null;
    }
  });

  // ---- Steering Wheel, Pedals & Gamepad API Support ----
  function refreshGamepadDevices(pads) {
    let foundCount = 0;
    let bestIdx = -1;
    let bestIsWheel = false;
    let bestName = '';

    if (pads) {
      const len = Math.min(pads.length, MAX_PADS);
      for (let i = 0; i < len; i++) {
        const gp = pads[i];
        if (!gp || !gp.connected) continue;
        foundCount++;
        const wheel = isLikelyWheel(gp);
        if (bestIdx === -1 || (wheel && !bestIsWheel)) {
          bestIdx = i;
          bestIsWheel = wheel;
          bestName = gp.id || 'USB Controller';
        }
      }
    }

    const changed =
      foundCount !== connectedCount ||
      bestIdx !== primaryPadIndex ||
      bestName !== primaryPadName;

    connectedCount = foundCount;
    primaryPadIndex = bestIdx;
    primaryPadIsWheel = bestIsWheel;
    primaryPadName = bestName;

    controls.gamepadConnected = foundCount > 0;
    controls.gamepadIsWheel = bestIsWheel;

    if (changed && onGamepadStateChange) {
      onGamepadStateChange({
        connected: foundCount > 0,
        count: foundCount,
        isWheel: bestIsWheel,
        name: bestName,
      });
    }
  }

  if (hasGamepadAPI) {
    window.addEventListener('gamepadconnected', () => {
      refreshGamepadDevices(navigator.getGamepads());
    });
    window.addEventListener('gamepaddisconnected', () => {
      refreshGamepadDevices(navigator.getGamepads());
      if (connectedCount === 0) {
        controls.gamepadGas = 0;
        controls.gamepadBrake = 0;
        controls.gamepadHandbrake = 0;
        controls.gamepadSteer = 0;
      }
    });
  }

  function readBindingAnalog(binding, pads, fallbackPadIdx) {
    if (!binding || binding.kind === 'auto') return 0;
    const pIdx = binding.padIndex >= 0 ? binding.padIndex : fallbackPadIdx;
    if (pIdx < 0 || !pads || pIdx >= pads.length) return 0;
    const gp = pads[pIdx];
    if (!gp || !gp.connected) return 0;

    if (binding.kind === 'button') {
      const btn = gp.buttons && gp.buttons[binding.index];
      if (!btn) return 0;
      return typeof btn.value === 'number' ? clamp(btn.value, 0, 1) : btn.pressed ? 1 : 0;
    }

    if (binding.kind === 'axis') {
      if (!gp.axes || binding.index >= gp.axes.length) return 0;
      const val = gp.axes[binding.index];
      const span = binding.active - binding.rest;
      if (Math.abs(span) < 0.08) return 0;
      const norm = (val - binding.rest) / span;
      return clamp(norm, 0, 1);
    }

    return 0;
  }

  function readSteeringAxis(pads) {
    if (primaryPadIndex < 0 || !pads) return 0;
    const b = wheelConfig.steer;
    const pIdx = b && b.padIndex >= 0 ? b.padIndex : primaryPadIndex;
    const gp = pads[pIdx];
    if (!gp || !gp.connected || !gp.axes) return 0;
    const axisIdx = b && typeof b.index === 'number' ? b.index : 0;
    if (axisIdx >= gp.axes.length) return 0;

    let raw = gp.axes[axisIdx] - (b && b.rest ? b.rest : 0);
    if (wheelConfig.invertSteer) raw = -raw;
    const dz = wheelConfig.deadzone;
    if (Math.abs(raw) <= dz) return 0;

    const sign = raw > 0 ? 1 : -1;
    const mag = clamp((Math.abs(raw) - dz) / Math.max(0.05, 1 - dz), 0, 1);
    // Apply wheel sensitivity scaling (essential for 900-degree wheels)
    const sens = primaryPadIsWheel ? wheelConfig.steerSensitivity : Math.min(1.5, wheelConfig.steerSensitivity);
    return clamp(sign * Math.pow(mag, 1.08) * sens, -1, 1);
  }

  // Smart auto-detection for uncalibrated wheels & standard controllers
  function readAutoPedal(pads, role) {
    if (primaryPadIndex < 0 || !pads) return 0;
    const gp = pads[primaryPadIndex];
    if (!gp || !gp.connected) return 0;

    // Standard Xbox / PlayStation / modern gamepad mapping
    if (!primaryPadIsWheel && gp.mapping === 'standard') {
      if (role === 'gas') {
        const rt = gp.buttons[7];
        return rt ? clamp(rt.value ?? (rt.pressed ? 1 : 0), 0, 1) : 0;
      }
      if (role === 'brake') {
        const lt = gp.buttons[6];
        return lt ? clamp(lt.value ?? (lt.pressed ? 1 : 0), 0, 1) : 0;
      }
      if (role === 'handbrake') {
        const a = gp.buttons[0];
        const x = gp.buttons[2];
        return (a && a.pressed) || (x && x.pressed) ? 1 : 0;
      }
      return 0;
    }

    // Non-standard USB Wheel auto-heuristics (Logitech G29/G920/G923, Thrustmaster, etc.)
    const axes = gp.axes;
    const btns = gp.buttons;
    const baseOffset = primaryPadIndex * MAX_AXES;

    if (axes) {
      const aLen = Math.min(axes.length, MAX_AXES);
      for (let a = 1; a < aLen; a++) {
        const v = axes[a];
        const slot = baseOffset + a;
        if (!axisSeenCache[slot] && Math.abs(v) > 0.02) {
          axisSeenCache[slot] = 1;
          axisRestCache[slot] = v;
        }
      }
    }

    // Helper: read an axis assuming either inverted (+1 rest -> -1 active) or standard (-1 rest -> +1 active)
    const readWheelAxisGuess = (axisIdx, fallbackRest) => {
      if (!axes || axisIdx >= axes.length) return 0;
      const v = axes[axisIdx];
      const slot = baseOffset + axisIdx;
      const rest = axisSeenCache[slot] ? axisRestCache[slot] : fallbackRest;
      // Ignore completely untouched 0.0 axis before driver wakes up if fallbackRest is +1
      if (!axisSeenCache[slot] && Math.abs(v) < 0.01) return 0;
      if (rest > 0.5) {
        // Inverted pedal (+1 rest -> -1 full press)
        return clamp((rest - v) / 1.85, 0, 1);
      }
      if (rest < -0.5) {
        // Full-range normal pedal (-1 rest -> +1 full press)
        return clamp((v - rest) / 1.85, 0, 1);
      }
      return 0;
    };

    if (role === 'gas') {
      // Check triggers first (some wheels map pedals to buttons 7/6 in XInput mode)
      if (btns && btns[7] && (btns[7].value > 0.05 || btns[7].pressed)) {
        return clamp(btns[7].value || 1, 0, 1);
      }
      // Logitech G29/G920/G923 Chrome/Windows: typically axis 2 (or axis 1 combined)
      const g2 = readWheelAxisGuess(2, 1);
      if (g2 > 0.04) return g2;
      // Combined pedal fallback on axis 1 (negative = gas)
      if (axes && axes.length > 1 && Math.abs(axisRestCache[baseOffset + 1]) < 0.25 && axes[1] < -0.06) {
        return clamp(-axes[1], 0, 1);
      }
      return 0;
    }

    if (role === 'brake') {
      if (btns && btns[6] && (btns[6].value > 0.05 || btns[6].pressed)) {
        return clamp(btns[6].value || 1, 0, 1);
      }
      // Logitech/Thrustmaster separate brake is commonly axis 5 or axis 3 or axis 1
      const b5 = readWheelAxisGuess(5, 1);
      if (b5 > 0.04) return b5;
      const b3 = readWheelAxisGuess(3, 1);
      if (b3 > 0.04) return b3;
      // Combined pedal fallback on axis 1 (positive = brake)
      if (axes && axes.length > 1 && Math.abs(axisRestCache[baseOffset + 1]) < 0.25 && axes[1] > 0.06) {
        return clamp(axes[1], 0, 1);
      }
      return 0;
    }

    if (role === 'handbrake') {
      if (btns) {
        if ((btns[0] && btns[0].pressed) || (btns[2] && btns[2].pressed)) {
          return 1;
        }
      }
      return 0;
    }

    return 0;
  }

  function readActionButton(binding, pads, fallbackBtnIdx) {
    if (primaryPadIndex < 0 || !pads) return false;
    if (binding && binding.kind !== 'auto') {
      return readBindingAnalog(binding, pads, primaryPadIndex) > 0.5;
    }
    const gp = pads[primaryPadIndex];
    if (!gp || !gp.connected || !gp.buttons) return false;
    const b = gp.buttons[fallbackBtnIdx];
    return Boolean(b && b.pressed);
  }

  // ---- Interactive 1-Click Calibration / Binding Capture ----
  function startBindingCapture(target, onCaptured) {
    bindTarget = target;
    bindCallback = onCaptured;

    // Snapshot resting axes & buttons across ALL connected USB devices (supports separate wheelbase + USB pedals!)
    const pads = hasGamepadAPI ? navigator.getGamepads() : null;
    bindBaselineAxes.fill(0);
    bindBaselineBtns.fill(0);

    if (pads) {
      const pLen = Math.min(pads.length, MAX_PADS);
      for (let p = 0; p < pLen; p++) {
        const gp = pads[p];
        if (!gp || !gp.connected) continue;
        if (gp.axes) {
          const aLen = Math.min(gp.axes.length, MAX_AXES);
          for (let a = 0; a < aLen; a++) {
            bindBaselineAxes[p * MAX_AXES + a] = gp.axes[a];
          }
        }
        if (gp.buttons) {
          const bLen = Math.min(gp.buttons.length, MAX_BTNS);
          for (let b = 0; b < bLen; b++) {
            bindBaselineBtns[p * MAX_BTNS + b] = gp.buttons[b] && gp.buttons[b].pressed ? 1 : 0;
          }
        }
      }
    }
  }

  function cancelBindingCapture() {
    bindTarget = null;
    bindCallback = null;
  }

  function pollBindingCapture(pads) {
    if (!bindTarget || !pads) return;
    const pLen = Math.min(pads.length, MAX_PADS);
    const axisOnly = bindTarget === 'steer';
    const allowAxis =
      bindTarget === 'steer' ||
      bindTarget === 'gas' ||
      bindTarget === 'brake' ||
      bindTarget === 'handbrake';

    for (let p = 0; p < pLen; p++) {
      const gp = pads[p];
      if (!gp || !gp.connected) continue;

      // Check axes first for pedals & steering
      if (allowAxis && gp.axes) {
        const aLen = Math.min(gp.axes.length, MAX_AXES);
        for (let a = 0; a < aLen; a++) {
          const base = bindBaselineAxes[p * MAX_AXES + a];
          const curr = gp.axes[a];
          const delta = curr - base;
          const threshold = bindTarget === 'steer' ? 0.28 : 0.45;
          if (Math.abs(delta) > threshold) {
            // Capture axis! For steering, keep rest = base; for pedals, snap active cleanly toward extreme
            const snappedActive =
              bindTarget === 'steer'
                ? 1
                : delta > 0
                  ? Math.max(curr, base > -0.2 ? 0.95 : 0.9)
                  : Math.min(curr, base < 0.2 ? -0.95 : -0.9);
            wheelConfig[bindTarget] = {
              kind: 'axis',
              padIndex: p,
              index: a,
              rest: bindTarget === 'steer' ? base : base,
              active: snappedActive,
            };
            wheelConfig.customBound = true;
            saveWheelConfig(wheelConfig);
            const doneTarget = bindTarget;
            const cb = bindCallback;
            bindTarget = null;
            bindCallback = null;
            if (cb) cb(doneTarget, wheelConfig[doneTarget], gp.id);
            return;
          }
        }
      }

      // Check buttons (and analog triggers like LT/RT)
      if (!axisOnly && gp.buttons) {
        const bLen = Math.min(gp.buttons.length, MAX_BTNS);
        for (let b = 0; b < bLen; b++) {
          const btn = gp.buttons[b];
          const isDown = Boolean(btn && (btn.pressed || btn.value > 0.5));
          const wasDown = bindBaselineBtns[p * MAX_BTNS + b] === 1;
          if (isDown && !wasDown) {
            wheelConfig[bindTarget] = {
              kind: 'button',
              padIndex: p,
              index: b,
              rest: 0,
              active: 1,
            };
            wheelConfig.customBound = true;
            saveWheelConfig(wheelConfig);
            const doneTarget = bindTarget;
            const cb = bindCallback;
            bindTarget = null;
            bindCallback = null;
            if (cb) cb(doneTarget, wheelConfig[doneTarget], gp.id);
            return;
          }
        }
      }
    }
  }

  function pollGamepads() {
    if (!hasGamepadAPI) return;
    const pads = navigator.getGamepads();
    refreshGamepadDevices(pads);

    if (connectedCount === 0) {
      controls.gamepadGas = 0;
      controls.gamepadBrake = 0;
      controls.gamepadHandbrake = 0;
      controls.gamepadSteer = 0;
      return;
    }

    // If user is currently calibrating a wheel/pedal binding, capture input instead of driving
    if (bindTarget) {
      pollBindingCapture(pads);
      controls.gamepadGas = 0;
      controls.gamepadBrake = 0;
      controls.gamepadHandbrake = 0;
      controls.gamepadSteer = 0;
      return;
    }

    // Analog steering
    controls.gamepadSteer = readSteeringAxis(pads);

    // Analog gas / brake / handbrake (custom bound or smart auto)
    controls.gamepadGas =
      wheelConfig.gas.kind !== 'auto'
        ? readBindingAnalog(wheelConfig.gas, pads, primaryPadIndex)
        : readAutoPedal(pads, 'gas');

    controls.gamepadBrake =
      wheelConfig.brake.kind !== 'auto'
        ? readBindingAnalog(wheelConfig.brake, pads, primaryPadIndex)
        : readAutoPedal(pads, 'brake');

    controls.gamepadHandbrake =
      wheelConfig.handbrake.kind !== 'auto'
        ? readBindingAnalog(wheelConfig.handbrake, pads, primaryPadIndex)
        : readAutoPedal(pads, 'handbrake');

    // Unlock audio smoothly on first wheel/pedal press
    if (
      controls.gamepadGas > 0.25 ||
      controls.gamepadBrake > 0.25 ||
      controls.gamepadHandbrake > 0.5
    ) {
      notifyGesture();
    }

    // Edge-triggered PDK shift paddles & action buttons (Shift Up/Down, Camera, TCS, Start)
    const shiftUpNow = readActionButton(wheelConfig.shiftUp, pads, 5);
    if (shiftUpNow && !prevShiftUpPressed && onShiftUp) {
      notifyGesture();
      onShiftUp();
    }
    prevShiftUpPressed = shiftUpNow;

    const shiftDownNow = readActionButton(wheelConfig.shiftDown, pads, 4);
    if (shiftDownNow && !prevShiftDownPressed && onShiftDown) {
      notifyGesture();
      onShiftDown();
    }
    prevShiftDownPressed = shiftDownNow;

    const beamsNow = readActionButton(wheelConfig.beams, pads, 8);
    if (beamsNow && !prevBeamsPressed && onCycleBeams) {
      notifyGesture();
      onCycleBeams();
    }
    prevBeamsPressed = beamsNow;

    const camNow = readActionButton(wheelConfig.camera, pads, 3);
    if (camNow && !prevCamPressed && onCycleCamera) {
      notifyGesture();
      onCycleCamera();
    }
    prevCamPressed = camNow;

    const tcsNow = readActionButton(wheelConfig.tcs, pads, 1);
    if (tcsNow && !prevTcsPressed && onToggleTCS) {
      notifyGesture();
      onToggleTCS();
    }
    prevTcsPressed = tcsNow;

    const gp = pads[primaryPadIndex];
    const startNow = Boolean(gp && gp.buttons && gp.buttons[9] && gp.buttons[9].pressed);
    if (startNow && !prevStartPressed && onRestartOrStart) {
      notifyGesture();
      onRestartOrStart();
    }
    prevStartPressed = startNow;
  }

  function updateWheelSettings(partial) {
    if (partial.steerSensitivity !== undefined) {
      wheelConfig.steerSensitivity = clamp(Number(partial.steerSensitivity), 0.8, 3.5);
    }
    if (partial.deadzone !== undefined) {
      wheelConfig.deadzone = clamp(Number(partial.deadzone), 0, 0.15);
    }
    if (partial.invertSteer !== undefined) {
      wheelConfig.invertSteer = Boolean(partial.invertSteer);
    }
    saveWheelConfig(wheelConfig);
    return wheelConfig;
  }

  function resetWheelConfig() {
    wheelConfig = createDefaultWheelConfig();
    axisSeenCache.fill(0);
    axisRestCache.fill(0);
    saveWheelConfig(wheelConfig);
    return wheelConfig;
  }

  function getGamepadStatus() {
    return {
      connected: connectedCount > 0,
      count: connectedCount,
      isWheel: primaryPadIsWheel,
      name: primaryPadName,
      config: wheelConfig,
      bindingTarget: bindTarget,
    };
  }

  // ---- Desktop Keyboard Controls ----
  function isTypingInTextField(e) {
    const el = e.target;
    if (!el || !el.tagName) return false;
    const tag = el.tagName.toUpperCase();
    if (tag === 'TEXTAREA') return true;
    if (tag === 'INPUT') {
      const type = (el.type || 'text').toLowerCase();
      return type !== 'range' && type !== 'button' && type !== 'checkbox';
    }
    return Boolean(el.isContentEditable);
  }

  window.addEventListener('keydown', (e) => {
    if (isTypingInTextField(e)) return;
    const code = e.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }

    notifyGesture();

    if (code === 'KeyW' || code === 'ArrowUp') {
      keys.gas = true;
    } else if (code === 'KeyS' || code === 'ArrowDown') {
      keys.brake = true;
    } else if (code === 'KeyA' || code === 'ArrowLeft') {
      keys.left = true;
      keys.lastSteerDir = -1;
    } else if (code === 'KeyD' || code === 'ArrowRight') {
      keys.right = true;
      keys.lastSteerDir = 1;
    } else if (code === 'Space') {
      keys.handbrake = true;
    } else if (code === 'KeyF') {
      keys.flash = true;
    } else if (code === 'KeyV') {
      keys.rearView = true;
    } else if (!e.repeat) {
      if (code === 'KeyC' && onCycleCamera) {
        onCycleCamera();
      } else if (code === 'KeyL' && onCycleBeams) {
        onCycleBeams();
      } else if (code === 'KeyT' && onToggleTCS) {
        onToggleTCS();
      } else if (code === 'KeyP' && onTogglePDK) {
        onTogglePDK();
      } else if (code === 'KeyE' && onShiftUp) {
        onShiftUp();
      } else if (code === 'KeyQ' && onShiftDown) {
        onShiftDown();
      } else if (code === 'KeyM' && onToggleMute) {
        onToggleMute();
      } else if ((code === 'KeyR' || code === 'Enter') && onRestartOrStart) {
        onRestartOrStart();
      }
    }

    syncPedals();
  });

  window.addEventListener('keyup', (e) => {
    if (isTypingInTextField(e)) return;
    const code = e.code;
    if (code === 'KeyW' || code === 'ArrowUp') {
      keys.gas = false;
    } else if (code === 'KeyS' || code === 'ArrowDown') {
      keys.brake = false;
    } else if (code === 'KeyA' || code === 'ArrowLeft') {
      keys.left = false;
      if (keys.right) keys.lastSteerDir = 1;
      else keys.lastSteerDir = 0;
    } else if (code === 'KeyD' || code === 'ArrowRight') {
      keys.right = false;
      if (keys.left) keys.lastSteerDir = -1;
      else keys.lastSteerDir = 0;
    } else if (code === 'Space') {
      keys.handbrake = false;
    } else if (code === 'KeyF') {
      keys.flash = false;
    } else if (code === 'KeyV') {
      keys.rearView = false;
    }

    syncPedals();
  });

  function clearAllInputs() {
    gasPointers.clear();
    brakePointers.clear();
    handbrakePointers.clear();
    steerPointerId = null;
    touchSteerValue = 0;
    keys.gas = false;
    keys.brake = false;
    keys.handbrake = false;
    keys.left = false;
    keys.right = false;
    keys.flash = false;
    keys.rearView = false;
    keys.lastSteerDir = 0;
    controls.flashHeld = false;
    controls.rearViewHeld = false;
    prevBtnState.fill(0);
    if (gasEl) gasEl.classList.remove('pressed');
    if (brakeEl) brakeEl.classList.remove('pressed');
    if (handbrakeEl) handbrakeEl.classList.remove('pressed');
    syncTouchSteerVisuals();
    syncPedals();
  }

  window.addEventListener('blur', clearAllInputs);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearAllInputs();
  });

  function update(dt) {
    pollGamepads();
    syncPedals();
    controls.flashHeld = keys.flash;
    controls.rearViewHeld = keys.rearView;

    if (gyroEnabled) {
      gyroFilteredSteer += (gyroRawSteer - gyroFilteredSteer) * Math.min(1, 14 * dt);
    }

    // Priority: active keyboard > active touch pad > active steering wheel/gamepad > gyroscope
    let keySteer = 0;
    if (keys.left && keys.right) {
      keySteer = keys.lastSteerDir;
    } else if (keys.right) {
      keySteer = 1;
    } else if (keys.left) {
      keySteer = -1;
    }
    if (keySteer !== 0) {
      controls.steer = keySteer;
      controls.steerTouchActive = false;
    } else if (steerPointerId !== null) {
      controls.steer = touchSteerValue;
      controls.steerTouchActive = true;
    } else if (controls.gamepadConnected && Math.abs(controls.gamepadSteer) > 0.001) {
      controls.steer = controls.gamepadSteer;
      controls.steerTouchActive = false;
    } else if (gyroEnabled && gyroReceivedSample) {
      controls.steer = gyroFilteredSteer;
      controls.steerTouchActive = false;
    } else {
      controls.steer = 0;
      controls.steerTouchActive = false;
    }

    return controls;
  }

  return {
    controls,
    update,
    enableGyro,
    disableGyro,
    toggleGyro,
    clearAllInputs,
    isGyroEnabled: () => gyroEnabled,
    needsIOSPermission,
    // Wheel / Pedals / Gamepad calibration API
    startBindingCapture,
    cancelBindingCapture,
    updateWheelSettings,
    resetWheelConfig,
    getGamepadStatus,
  };
}
