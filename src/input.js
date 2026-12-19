// Multi-touch pointerId controller + iOS Gyroscope permission + Desktop keyboard

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function createInput(callbacks) {
  const {
    onFirstGesture,
    onCycleCamera,
    onToggleTCS,
    onToggleMute,
    onRestartOrStart,
    onGyroStateChange,
  } = callbacks;

  // Persistent control output object (mutated in place, zero per-frame allocations)
  const controls = {
    throttle: 0,
    brake: 0,
    handbrake: 0,
    steer: 0,
    steerTouchActive: false,
    gyroEnabled: false,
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
    controls.throttle = gasPointers.size > 0 || keys.gas ? 1 : 0;
    controls.brake = brakePointers.size > 0 || keys.brake ? 1 : 0;
    controls.handbrake = handbrakePointers.size > 0 || keys.handbrake ? 1 : 0;
  }

  bindPointerSet(gasEl, gasPointers, syncPedals);
  bindPointerSet(brakeEl, brakePointers, syncPedals);
  bindPointerSet(handbrakeEl, handbrakePointers, syncPedals);

  // Touch steering pad (tracks its own pointerId independently of pedals & handbrake)
  function updateTouchSteerFromEvent(e) {
    if (!steerPadEl) return;
    const rect = steerPadEl.getBoundingClientRect();
    if (rect.width <= 0) return;
    const norm = ((e.clientX - rect.left) / rect.width) * 2 - 1; // -1..+1
    // Crisp steering response: slight deadzone in very center, reaches full lock near outer thirds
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
      // Landscape-primary (home bar / charging port on right)
      tiltDeg = event.beta ?? 0;
    } else if (angle === -90 || angle === 270) {
      // Landscape-secondary
      tiltDeg = -(event.beta ?? 0);
    } else if (angle === 180) {
      tiltDeg = -(event.gamma ?? 0);
    } else {
      // Portrait fallback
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
      // Slight non-linear curve for fine center control + snappy full lock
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

    // Explicit iOS 13+ user-gesture permission flow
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

  // Re-calibrate neutral gyro center if screen rotates
  window.addEventListener('orientationchange', () => {
    if (gyroEnabled) {
      gyroReceivedSample = false;
      gyroZeroOffset = null;
    }
  });

  // ---- Desktop Keyboard Controls ----
  window.addEventListener('keydown', (e) => {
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
      if (gasEl) gasEl.classList.add('pressed');
    } else if (code === 'KeyS' || code === 'ArrowDown') {
      keys.brake = true;
      if (brakeEl) brakeEl.classList.add('pressed');
    } else if (code === 'KeyA' || code === 'ArrowLeft') {
      keys.left = true;
    } else if (code === 'KeyD' || code === 'ArrowRight') {
      keys.right = true;
    } else if (code === 'Space') {
      keys.handbrake = true;
      if (handbrakeEl) handbrakeEl.classList.add('pressed');
    } else if (!e.repeat) {
      if (code === 'KeyC' && onCycleCamera) {
        onCycleCamera();
      } else if (code === 'KeyT' && onToggleTCS) {
        onToggleTCS();
      } else if (code === 'KeyM' && onToggleMute) {
        onToggleMute();
      } else if ((code === 'KeyR' || code === 'Enter') && onRestartOrStart) {
        onRestartOrStart();
      }
    }

    syncPedals();
  });

  window.addEventListener('keyup', (e) => {
    const code = e.code;
    if (code === 'KeyW' || code === 'ArrowUp') {
      keys.gas = false;
      if (gasEl && gasPointers.size === 0) gasEl.classList.remove('pressed');
    } else if (code === 'KeyS' || code === 'ArrowDown') {
      keys.brake = false;
      if (brakeEl && brakePointers.size === 0) brakeEl.classList.remove('pressed');
    } else if (code === 'KeyA' || code === 'ArrowLeft') {
      keys.left = false;
    } else if (code === 'KeyD' || code === 'ArrowRight') {
      keys.right = false;
    } else if (code === 'Space') {
      keys.handbrake = false;
      if (handbrakeEl && handbrakePointers.size === 0) handbrakeEl.classList.remove('pressed');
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
    syncPedals();

    // Smooth gyroscope reading
    if (gyroEnabled) {
      gyroFilteredSteer += (gyroRawSteer - gyroFilteredSteer) * Math.min(1, 14 * dt);
    }

    // Priority: active keyboard > active touch steer pad > gyroscope
    const keySteer = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    if (keySteer !== 0) {
      controls.steer = keySteer;
      controls.steerTouchActive = false;
    } else if (steerPointerId !== null) {
      controls.steer = touchSteerValue;
      controls.steerTouchActive = true;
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
  };
}
