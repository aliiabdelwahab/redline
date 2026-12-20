// Responsive landscape automotive HUD + Wheel & Pedals modal with cached DOM updates

function formatBindingLabel(binding) {
  if (!binding || binding.kind === 'auto') return 'AUTO';
  const devPrefix = binding.padIndex >= 0 ? `D${binding.padIndex + 1} ` : '';
  if (binding.kind === 'axis') {
    const dir = binding.active < binding.rest ? '-' : '+';
    return `${devPrefix}AX${binding.index}${dir}`;
  }
  return `${devPrefix}BTN ${binding.index}`;
}

export function createHUD(callbacks) {
  const {
    onStartDrive,
    onRestartDrive,
    onSelectCar,
    onCycleCar,
    onCycleBeams,
    onRequestGyro,
    onToggleGyro,
    onToggleTCS,
    onTogglePDK,
    onCycleCamera,
    onToggleMute,
    onVolumeChange,
    onOpenWheelModal,
    onCloseWheelModal,
    onBindWheelControl,
    onUpdateWheelSettings,
    onResetWheelConfig,
    onSubmitPinCode,
    onClosePinModal,
  } = callbacks;

  const hudEl = document.getElementById('hud');
  const overlayStart = document.getElementById('overlay-start');
  const overlayCrash = document.getElementById('overlay-crash');
  const overlayWheel = document.getElementById('overlay-wheel');
  const overlayPin = document.getElementById('overlay-pin');
  const fxFlash = document.getElementById('fx-flash');
  const fxVignette = document.getElementById('fx-vignette');

  const scoreEl = document.getElementById('hud-score');
  const bestEl = document.getElementById('hud-best');
  const comboWrap = document.getElementById('hud-combo-wrap');
  const comboEl = document.getElementById('hud-combo');
  const comboBar = document.getElementById('hud-combo-bar');
  const nearMissEl = document.getElementById('hud-nearmiss');

  const speedEl = document.getElementById('hud-speed');
  const gearEl = document.getElementById('hud-gear');
  const gearLabelEl = document.getElementById('hud-gear-label');
  const tachBadgeEl = document.getElementById('hud-tach-badge');
  const rpmBar = document.getElementById('hud-rpm-bar');
  const rpmValEl = document.getElementById('hud-rpm-val');
  const statusBadge = document.getElementById('hud-drift-badge');
  const steerIndicator = document.getElementById('steer-indicator');
  const steerPad = document.getElementById('steer-pad');

  const btnCar = document.getElementById('btn-car');
  const carState = document.getElementById('car-state');

  const btnTcs = document.getElementById('btn-tcs');
  const tcsDot = document.getElementById('tcs-dot');
  const tcsState = document.getElementById('tcs-state');

  const btnPdk = document.getElementById('btn-pdk');
  const pdkLabel = document.getElementById('pdk-label');
  const pdkState = document.getElementById('pdk-state');

  const btnBeams = document.getElementById('btn-beams');
  const beamsState = document.getElementById('beams-state');

  const btnCam = document.getElementById('btn-cam');
  const camState = document.getElementById('cam-state');

  const btnGyro = document.getElementById('btn-gyro');
  const gyroState = document.getElementById('gyro-state');

  const btnWheel = document.getElementById('btn-wheel');
  const wheelState = document.getElementById('wheel-state');

  const btnMute = document.getElementById('btn-mute');
  const muteState = document.getElementById('mute-state');
  const hudVolumeWrap = document.getElementById('hud-volume-wrap');
  const hudVolumeSlider = document.getElementById('hud-volume');
  const hudVolumeVal = document.getElementById('hud-volume-val');
  const startVolumeSlider = document.getElementById('start-volume');
  const startVolumeVal = document.getElementById('start-volume-val');

  const startBrandBadge = document.getElementById('start-brand-badge');
  const carCards = overlayStart ? overlayStart.querySelectorAll('[data-car]') : [];
  const elantraCard = document.getElementById('car-opt-elantra');
  const elantraLockTag = document.getElementById('elantra-lock-tag');
  const elantraCardSpec = document.getElementById('elantra-card-spec');
  const pinSlotsWrap = document.getElementById('pin-slots');
  const pinSlots = overlayPin ? overlayPin.querySelectorAll('[data-pin-slot]') : [];
  const pinFeedbackEl = document.getElementById('pin-feedback');
  const pinKeyButtons = overlayPin ? overlayPin.querySelectorAll('[data-pin-key]') : [];
  const pinActionButtons = overlayPin ? overlayPin.querySelectorAll('[data-pin-action]') : [];
  const btnPinCancel = document.getElementById('btn-pin-cancel');
  const startBestEl = document.getElementById('start-best');
  const startSteerModeEl = document.getElementById('start-steer-mode');
  const btnStartDrive = document.getElementById('btn-start-drive');
  const btnStartGyro = document.getElementById('btn-start-gyro');
  const btnStartWheel = document.getElementById('btn-start-wheel');
  const gyroFeedbackEl = document.getElementById('gyro-feedback');

  const crashRecordBadge = document.getElementById('crash-record-badge');
  const crashScoreEl = document.getElementById('crash-score');
  const crashTopSpeedEl = document.getElementById('crash-topspeed');
  const crashNearMissesEl = document.getElementById('crash-nearmisses');
  const crashMaxComboEl = document.getElementById('crash-maxcombo');
  const btnRestart = document.getElementById('btn-restart');

  // Wheel & Pedals modal elements
  const btnWheelClose = document.getElementById('btn-wheel-close');
  const wheelDeviceBar = document.getElementById('wheel-device-bar');
  const wheelDeviceName = document.getElementById('wheel-device-name');
  const wheelBindHint = document.getElementById('wheel-bind-hint');
  const monSteerDot = document.getElementById('mon-steer-dot');
  const monSteerVal = document.getElementById('mon-steer-val');
  const monGasBar = document.getElementById('mon-gas-bar');
  const monGasVal = document.getElementById('mon-gas-val');
  const monBrakeBar = document.getElementById('mon-brake-bar');
  const monBrakeVal = document.getElementById('mon-brake-val');
  const monHbBar = document.getElementById('mon-hb-bar');
  const monHbVal = document.getElementById('mon-hb-val');
  const tuneSens = document.getElementById('tune-sens');
  const tuneSensVal = document.getElementById('tune-sens-val');
  const tuneDz = document.getElementById('tune-dz');
  const tuneDzVal = document.getElementById('tune-dz-val');
  const btnWheelInvert = document.getElementById('btn-wheel-invert');
  const btnWheelReset = document.getElementById('btn-wheel-reset');

  const bindButtons = overlayWheel ? overlayWheel.querySelectorAll('[data-bind]') : [];
  const bindBadges = {
    steer: document.getElementById('bind-val-steer'),
    gas: document.getElementById('bind-val-gas'),
    brake: document.getElementById('bind-val-brake'),
    handbrake: document.getElementById('bind-val-handbrake'),
    shiftUp: document.getElementById('bind-val-shiftUp'),
    shiftDown: document.getElementById('bind-val-shiftDown'),
    beams: document.getElementById('bind-val-beams'),
    camera: document.getElementById('bind-val-camera'),
    tcs: document.getElementById('bind-val-tcs'),
  };

  // Cached values to prevent redundant DOM writes
  let lastSpeed = -1;
  let lastGear = -1;
  let lastScore = -1;
  let lastBest = -1;
  let lastCombo = -1;
  let lastRedline = false;
  let lastTcsIntervening = false;
  let lastBadgeMode = '';
  let lastRpmPct = -1;
  let lastRpmDisplay = -1;
  let lastSteerPct = -999;
  let lastComboBarPct = -1;

  let toastTimer = 0;
  let flashTimer = 0;
  let wheelModalOpen = false;
  let pinModalOpen = false;
  let pinDigits = '';
  let pinBusy = false;
  let pinTimer = null;
  let cachedGyroEnabled = false;
  let cachedGamepadConnected = false;
  let cachedGamepadIsWheel = false;

  // Bind UI buttons
  if (btnStartDrive) btnStartDrive.addEventListener('click', () => onStartDrive && onStartDrive());
  if (btnRestart) btnRestart.addEventListener('click', () => onRestartDrive && onRestartDrive());
  if (btnStartGyro) btnStartGyro.addEventListener('click', () => onRequestGyro && onRequestGyro());
  if (btnStartWheel) btnStartWheel.addEventListener('click', () => onOpenWheelModal && onOpenWheelModal());
  if (btnCar) btnCar.addEventListener('click', () => onCycleCar && onCycleCar());
  if (btnTcs) btnTcs.addEventListener('click', () => onToggleTCS && onToggleTCS());
  if (btnPdk) btnPdk.addEventListener('click', () => onTogglePDK && onTogglePDK());
  if (btnBeams) btnBeams.addEventListener('click', () => onCycleBeams && onCycleBeams());
  if (btnCam) btnCam.addEventListener('click', () => onCycleCamera && onCycleCamera());

  for (let i = 0; i < carCards.length; i++) {
    const card = carCards[i];
    card.addEventListener('click', () => {
      const id = card.getAttribute('data-car');
      if (id && onSelectCar) onSelectCar(id);
    });
  }
  if (btnGyro) btnGyro.addEventListener('click', () => onToggleGyro && onToggleGyro());
  if (btnWheel) btnWheel.addEventListener('click', () => onOpenWheelModal && onOpenWheelModal());
  if (btnMute) btnMute.addEventListener('click', () => onToggleMute && onToggleMute());

  function bindVolumeSlider(slider) {
    if (!slider) return;
    slider.addEventListener('input', () => {
      const val = Number(slider.value) / 100;
      if (onVolumeChange) onVolumeChange(val);
    });
    // Blur after dragging so arrow keys / Space never stay trapped on the range input while driving
    slider.addEventListener('change', () => slider.blur());
    slider.addEventListener('pointerup', () => slider.blur());
  }
  bindVolumeSlider(hudVolumeSlider);
  bindVolumeSlider(startVolumeSlider);
  if (btnWheelClose) btnWheelClose.addEventListener('click', () => onCloseWheelModal && onCloseWheelModal());

  for (let i = 0; i < bindButtons.length; i++) {
    const btn = bindButtons[i];
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-bind');
      if (target && onBindWheelControl) onBindWheelControl(target);
    });
  }

  if (tuneSens) {
    tuneSens.addEventListener('input', () => {
      const val = Number(tuneSens.value);
      if (tuneSensVal) tuneSensVal.textContent = `${val.toFixed(1)}x`;
      if (onUpdateWheelSettings) onUpdateWheelSettings({ steerSensitivity: val });
    });
  }

  if (tuneDz) {
    tuneDz.addEventListener('input', () => {
      const pct = Number(tuneDz.value);
      if (tuneDzVal) tuneDzVal.textContent = `${pct}%`;
      if (onUpdateWheelSettings) onUpdateWheelSettings({ deadzone: pct / 100 });
    });
  }

  if (btnWheelInvert) {
    btnWheelInvert.addEventListener('click', () => {
      const isCurrentlyOn = btnWheelInvert.classList.contains('enabled');
      if (onUpdateWheelSettings) onUpdateWheelSettings({ invertSteer: !isCurrentlyOn });
    });
  }

  if (btnWheelReset) {
    btnWheelReset.addEventListener('click', () => {
      if (onResetWheelConfig) onResetWheelConfig();
    });
  }

  // ---- 4-Digit PIN Modal Logic ----
  function renderPinSlots(stateClass = '') {
    for (let i = 0; i < pinSlots.length; i++) {
      const slot = pinSlots[i];
      const ch = pinDigits[i] || '';
      slot.textContent = ch;
      slot.classList.toggle('filled', Boolean(ch) && !stateClass);
      slot.classList.toggle('error', stateClass === 'error');
      slot.classList.toggle('success', stateClass === 'success');
    }
  }

  function clearPinFeedback() {
    if (pinFeedbackEl) {
      pinFeedbackEl.textContent = '';
      pinFeedbackEl.classList.remove('error', 'success');
    }
    if (pinSlotsWrap) pinSlotsWrap.classList.remove('shake');
  }

  function handlePinDigit(digit) {
    if (!pinModalOpen || pinBusy || pinDigits.length >= 4) return;
    clearPinFeedback();
    pinDigits += digit;
    renderPinSlots();

    if (pinDigits.length === 4) {
      pinBusy = true;
      const attempt = pinDigits;
      if (pinTimer) clearTimeout(pinTimer);
      pinTimer = setTimeout(() => {
        const ok = onSubmitPinCode ? Boolean(onSubmitPinCode(attempt)) : false;
        if (ok) {
          renderPinSlots('success');
          if (pinFeedbackEl) {
            pinFeedbackEl.textContent = 'ACCESS GRANTED — ELANTRA MD UNLOCKED!';
            pinFeedbackEl.classList.remove('error');
            pinFeedbackEl.classList.add('success');
          }
          pinTimer = setTimeout(() => {
            pinBusy = false;
            setPinModalOpen(false);
          }, 420);
        } else {
          renderPinSlots('error');
          if (pinSlotsWrap) {
            pinSlotsWrap.classList.remove('shake');
            void pinSlotsWrap.offsetWidth;
            pinSlotsWrap.classList.add('shake');
          }
          if (pinFeedbackEl) {
            pinFeedbackEl.textContent = 'INVALID CODE — TRY AGAIN';
            pinFeedbackEl.classList.remove('success');
            pinFeedbackEl.classList.add('error');
          }
          pinTimer = setTimeout(() => {
            pinDigits = '';
            pinBusy = false;
            renderPinSlots();
          }, 520);
        }
      }, 90);
    }
  }

  function handlePinBackspace() {
    if (!pinModalOpen || pinBusy || pinDigits.length === 0) return;
    clearPinFeedback();
    pinDigits = pinDigits.slice(0, -1);
    renderPinSlots();
  }

  function handlePinClear() {
    if (!pinModalOpen || pinBusy) return;
    clearPinFeedback();
    pinDigits = '';
    renderPinSlots();
  }

  for (let i = 0; i < pinKeyButtons.length; i++) {
    const btn = pinKeyButtons[i];
    btn.addEventListener('click', () => {
      const digit = btn.getAttribute('data-pin-key');
      if (digit) handlePinDigit(digit);
    });
  }

  for (let i = 0; i < pinActionButtons.length; i++) {
    const btn = pinActionButtons[i];
    btn.addEventListener('click', () => {
      const act = btn.getAttribute('data-pin-action');
      if (act === 'clear') handlePinClear();
      else if (act === 'back') handlePinBackspace();
    });
  }

  if (btnPinCancel) {
    btnPinCancel.addEventListener('click', () => {
      if (onClosePinModal) onClosePinModal();
      else setPinModalOpen(false);
    });
  }

  if (overlayPin) {
    overlayPin.addEventListener('click', (e) => {
      if (e.target === overlayPin) {
        if (onClosePinModal) onClosePinModal();
        else setPinModalOpen(false);
      }
    });
  }

  window.addEventListener('keydown', (e) => {
    if (!pinModalOpen) return;
    if (e.key >= '0' && e.key <= '9') {
      e.preventDefault();
      handlePinDigit(e.key);
    } else if (e.code === 'Backspace') {
      e.preventDefault();
      handlePinBackspace();
    } else if (e.code === 'Delete') {
      e.preventDefault();
      handlePinClear();
    } else if (e.code === 'Escape') {
      e.preventDefault();
      if (onClosePinModal) onClosePinModal();
      else setPinModalOpen(false);
    }
  });

  function syncSteerModeChip() {
    if (!startSteerModeEl) return;
    if (cachedGamepadConnected) {
      startSteerModeEl.textContent = cachedGamepadIsWheel ? 'WHEEL + PEDALS' : 'GAMEPAD READY';
    } else if (cachedGyroEnabled) {
      startSteerModeEl.textContent = 'GYRO + TOUCH';
    } else {
      startSteerModeEl.textContent = 'TOUCH + KEYS';
    }
  }

  function showMenu(bestScore) {
    if (hudEl) {
      hudEl.classList.add('hidden');
      hudEl.setAttribute('aria-hidden', 'true');
    }
    if (overlayCrash) overlayCrash.classList.remove('visible');
    if (overlayStart) overlayStart.classList.add('visible');
    setBestScore(bestScore);
  }

  function showPlaying(bestScore) {
    if (overlayStart) overlayStart.classList.remove('visible');
    if (overlayCrash) overlayCrash.classList.remove('visible');
    if (hudEl) {
      hudEl.classList.remove('hidden');
      hudEl.setAttribute('aria-hidden', 'false');
    }
    setBestScore(bestScore);
  }

  function showCrashSummary(summary) {
    if (crashScoreEl) crashScoreEl.textContent = Math.floor(summary.score).toLocaleString();
    if (crashTopSpeedEl) crashTopSpeedEl.textContent = `${Math.round(summary.topSpeedKmh)} KM/H`;
    if (crashNearMissesEl) crashNearMissesEl.textContent = String(summary.nearMisses);
    if (crashMaxComboEl) crashMaxComboEl.textContent = `x${summary.maxCombo}`;
    if (crashRecordBadge) crashRecordBadge.classList.toggle('hidden', !summary.isNewBest);
    if (overlayCrash) overlayCrash.classList.add('visible');
  }

  function setWheelModalOpen(open, status) {
    wheelModalOpen = Boolean(open);
    if (overlayWheel) {
      overlayWheel.classList.toggle('visible', wheelModalOpen);
    }
    if (wheelModalOpen && status) {
      setGamepadDisplay(status);
      syncWheelConfigUI(status.config, null);
    }
  }

  function isWheelModalOpen() {
    return wheelModalOpen;
  }

  function setPinModalOpen(open) {
    pinModalOpen = Boolean(open);
    if (pinTimer) {
      clearTimeout(pinTimer);
      pinTimer = null;
    }
    pinDigits = '';
    pinBusy = false;
    clearPinFeedback();
    renderPinSlots();
    if (overlayPin) {
      overlayPin.classList.toggle('visible', pinModalOpen);
      overlayPin.setAttribute('aria-hidden', String(!pinModalOpen));
    }
  }

  function isPinModalOpen() {
    return pinModalOpen;
  }

  function setElantraUnlocked(unlocked) {
    if (elantraCard) {
      elantraCard.classList.toggle('locked', !unlocked);
    }
    if (elantraLockTag) {
      elantraLockTag.classList.toggle('hidden', Boolean(unlocked));
    }
    if (elantraCardSpec) {
      elantraCardSpec.textContent = unlocked
        ? 'BUILT TURBO • 6-DCT • 400 KM/H'
        : '4-DIGIT CODE REQUIRED • 400 KM/H';
    }
  }

  function setGamepadDisplay(info) {
    cachedGamepadConnected = Boolean(info && info.connected);
    cachedGamepadIsWheel = Boolean(info && info.isWheel);
    syncSteerModeChip();

    if (btnWheel) {
      btnWheel.classList.toggle('wheel-connected', cachedGamepadConnected);
    }
    if (wheelState) {
      wheelState.textContent = cachedGamepadConnected
        ? cachedGamepadIsWheel
          ? 'READY'
          : 'PAD'
        : 'SETUP';
    }
    if (btnStartWheel) {
      btnStartWheel.classList.toggle('enabled', cachedGamepadConnected);
      const sp = btnStartWheel.querySelector('span');
      if (sp) {
        sp.textContent = cachedGamepadConnected
          ? cachedGamepadIsWheel
            ? 'WHEEL CONNECTED'
            : 'GAMEPAD CONNECTED'
          : 'WHEEL / PEDALS';
      }
    }
    if (wheelDeviceBar) {
      wheelDeviceBar.classList.toggle('connected', cachedGamepadConnected);
    }
    if (wheelDeviceName) {
      if (cachedGamepadConnected) {
        const extra = info.count > 1 ? ` (+${info.count - 1} USB device)` : '';
        wheelDeviceName.textContent = `${info.name}${extra}`;
      } else {
        wheelDeviceName.textContent =
          'No wheel or controller detected — press any pedal or button to wake';
      }
    }
  }

  function syncWheelConfigUI(cfg, listeningTarget) {
    if (!cfg) return;
    const keys = ['steer', 'gas', 'brake', 'handbrake', 'shiftUp', 'shiftDown', 'beams', 'camera', 'tcs'];
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (bindBadges[k]) {
        bindBadges[k].textContent = formatBindingLabel(cfg[k]);
      }
    }
    for (let i = 0; i < bindButtons.length; i++) {
      const btn = bindButtons[i];
      const target = btn.getAttribute('data-bind');
      const isListening = target === listeningTarget;
      btn.classList.toggle('listening', isListening);
      btn.textContent = isListening ? 'MOVE...' : 'BIND';
    }
    if (wheelBindHint) {
      wheelBindHint.classList.toggle('active-listen', Boolean(listeningTarget));
      if (listeningTarget === 'steer') {
        wheelBindHint.textContent = 'Turn your steering wheel left or right now...';
      } else if (listeningTarget === 'gas') {
        wheelBindHint.textContent = 'Press your GAS pedal all the way down now...';
      } else if (listeningTarget === 'brake') {
        wheelBindHint.textContent = 'Press your BRAKE pedal all the way down now...';
      } else if (listeningTarget) {
        wheelBindHint.textContent = `Press the ${listeningTarget.toUpperCase()} button, paddle, or lever now...`;
      } else {
        wheelBindHint.innerHTML =
          'Leave pedals untouched, click <b>BIND</b>, then press the pedal or turn the wheel. Supports inverted &amp; separate USB pedals.';
      }
    }
    if (tuneSens) tuneSens.value = String(cfg.steerSensitivity);
    if (tuneSensVal) tuneSensVal.textContent = `${Number(cfg.steerSensitivity).toFixed(1)}x`;
    const dzPct = Math.round((cfg.deadzone || 0) * 100);
    if (tuneDz) tuneDz.value = String(dzPct);
    if (tuneDzVal) tuneDzVal.textContent = `${dzPct}%`;
    if (btnWheelInvert) {
      btnWheelInvert.classList.toggle('enabled', Boolean(cfg.invertSteer));
      btnWheelInvert.textContent = cfg.invertSteer ? 'INVERT STEER: ON' : 'INVERT STEER: OFF';
    }
  }

  function updateWheelMonitor(controls) {
    if (!wheelModalOpen) return;
    const s = controls.gamepadSteer;
    const g = controls.gamepadGas;
    const b = controls.gamepadBrake;
    const h = controls.gamepadHandbrake;

    if (monSteerDot) {
      monSteerDot.style.left = `${(50 + s * 48).toFixed(1)}%`;
    }
    if (monSteerVal) monSteerVal.textContent = `${Math.round(s * 100)}%`;
    if (monGasBar) monGasBar.style.transform = `scaleX(${g.toFixed(3)})`;
    if (monGasVal) monGasVal.textContent = `${Math.round(g * 100)}%`;
    if (monBrakeBar) monBrakeBar.style.transform = `scaleX(${b.toFixed(3)})`;
    if (monBrakeVal) monBrakeVal.textContent = `${Math.round(b * 100)}%`;
    if (monHbBar) monHbBar.style.transform = `scaleX(${h.toFixed(3)})`;
    if (monHbVal) monHbVal.textContent = `${Math.round(h * 100)}%`;
  }

  function setBestScore(bestScore) {
    const val = Math.floor(bestScore);
    if (val === lastBest) return;
    lastBest = val;
    const text = val.toLocaleString();
    if (bestEl) bestEl.textContent = text;
    if (startBestEl) startBestEl.textContent = text;
  }

  function setCarDisplay(preset) {
    if (!preset) return;
    const isSVJ = preset.id === 'svj';
    const isM3 = preset.id === 'm3gtr';
    const isElantra = preset.id === 'elantra';
    if (carState) carState.textContent = preset.shortName;
    if (btnCar) {
      btnCar.classList.toggle('car-svj-pill', isSVJ);
      btnCar.classList.toggle('car-m3-pill', isM3);
      btnCar.classList.toggle('car-elantra-pill', isElantra);
    }
    if (startBrandBadge) startBrandBadge.textContent = preset.badge;
    if (tachBadgeEl) {
      tachBadgeEl.textContent = preset.tachBadge;
      tachBadgeEl.classList.toggle('svj-accent', isSVJ);
      tachBadgeEl.classList.toggle('m3-accent', isM3);
      tachBadgeEl.classList.toggle('elantra-accent', isElantra);
    }
    if (gearLabelEl) gearLabelEl.textContent = preset.transLabel;
    if (pdkLabel) pdkLabel.textContent = preset.transLabel;

    for (let i = 0; i < carCards.length; i++) {
      const card = carCards[i];
      const active = card.getAttribute('data-car') === preset.id;
      card.classList.toggle('selected', active);
      card.setAttribute('aria-pressed', String(active));
    }
  }

  function setBeamDisplay(beamMode) {
    if (beamsState) beamsState.textContent = beamMode;
    if (btnBeams) {
      btnBeams.classList.toggle('beams-high', beamMode === 'HIGH');
      btnBeams.classList.toggle('beams-strobe', beamMode === 'STROBE');
    }
  }

  function setTCSDisplay(enabled) {
    if (btnTcs) {
      btnTcs.classList.toggle('active', enabled);
      btnTcs.classList.toggle('tcs-off', !enabled);
      btnTcs.setAttribute('aria-pressed', String(enabled));
    }
    if (tcsState) {
      tcsState.textContent = enabled ? 'ON' : 'OFF';
    }
  }

  function setPDKDisplay(isManual) {
    if (btnPdk) {
      btnPdk.classList.toggle('pdk-man', isManual);
      btnPdk.setAttribute('aria-pressed', String(isManual));
    }
    if (pdkState) {
      pdkState.textContent = isManual ? 'MAN' : 'AUTO';
    }
  }

  function setCameraDisplay(modeLabel) {
    if (camState) {
      camState.textContent = modeLabel;
    }
  }

  function setGyroDisplay(enabled, feedbackMessage) {
    cachedGyroEnabled = Boolean(enabled);
    syncSteerModeChip();

    if (btnGyro) {
      btnGyro.classList.toggle('gyro-on', enabled);
      btnGyro.setAttribute('aria-pressed', String(enabled));
    }
    if (gyroState) {
      gyroState.textContent = enabled ? 'GYRO' : 'TOUCH';
    }
    if (steerPad) {
      steerPad.classList.toggle('gyro-dim', enabled);
    }
    if (btnStartGyro) {
      btnStartGyro.classList.toggle('enabled', enabled);
      const span = btnStartGyro.querySelector('span');
      if (span) span.textContent = enabled ? 'GYRO ENABLED' : 'ENABLE GYRO STEER';
    }
    if (gyroFeedbackEl && feedbackMessage !== undefined) {
      gyroFeedbackEl.textContent = feedbackMessage;
    }
  }

  function setVolumeDisplay(volumeNorm, muted) {
    const pct = muted ? 0 : Math.round(Math.max(0, Math.min(1, volumeNorm)) * 100);
    const pctStr = `${pct}%`;

    if (hudVolumeSlider) {
      hudVolumeSlider.value = String(pct);
      hudVolumeSlider.style.setProperty('--vol-pct', pctStr);
    }
    if (hudVolumeVal) hudVolumeVal.textContent = pctStr;

    if (startVolumeSlider) {
      startVolumeSlider.value = String(pct);
      startVolumeSlider.style.setProperty('--vol-pct', pctStr);
    }
    if (startVolumeVal) startVolumeVal.textContent = pctStr;

    setMuteDisplay(Boolean(muted || pct === 0));
  }

  function setMuteDisplay(muted) {
    if (btnMute) {
      btnMute.classList.toggle('muted', muted);
      btnMute.setAttribute('aria-pressed', String(muted));
    }
    if (hudVolumeWrap) {
      hudVolumeWrap.classList.toggle('muted', muted);
    }
    if (muteState) {
      muteState.textContent = muted ? 'MUTE' : 'SFX';
    }
  }

  function triggerNearMissToast(tier, points, combo, tcsOffBonus) {
    if (!nearMissEl) return;
    const label = tier === 3 ? 'REDLINE!' : tier === 2 ? 'RAZOR CLOSE' : 'NEAR MISS';
    const bonusStr = tcsOffBonus ? ' [RAW]' : '';
    nearMissEl.textContent = `${label}${bonusStr} +${Math.round(points)} (x${combo})`;
    nearMissEl.classList.remove('tier-max', 'tier-high', 'show');
    if (tier === 3) nearMissEl.classList.add('tier-max');
    else if (tier === 2) nearMissEl.classList.add('tier-high');
    nearMissEl.classList.add('show');
    toastTimer = 1.45;

    triggerFlash('nearmiss', 0.14);
  }

  function triggerFlash(type, duration) {
    if (!fxFlash) return;
    fxFlash.classList.remove('crash', 'nearmiss');
    fxFlash.classList.add(type);
    flashTimer = duration;
  }

  function update(dt, physicsState, score, bestScore, combo, comboRatio) {
    const spd = Math.round(physicsState.speedKmh);
    if (spd !== lastSpeed) {
      lastSpeed = spd;
      if (speedEl) speedEl.textContent = String(spd);
      if (fxVignette) {
        const vig = 0.55 + Math.min(0.4, Math.max(0, (spd - 130) / 360));
        fxVignette.style.opacity = vig.toFixed(2);
      }
    }

    if (physicsState.gear !== lastGear) {
      lastGear = physicsState.gear;
      if (gearEl) gearEl.textContent = String(lastGear);
    }

    const rpmPct = Math.round(Math.max(4, Math.min(100, physicsState.rpm * 100)));
    if (rpmPct !== lastRpmPct) {
      lastRpmPct = rpmPct;
      if (rpmBar) rpmBar.style.transform = `scaleX(${(rpmPct / 100).toFixed(3)})`;
    }

    const rpmRounded = Math.round((physicsState.rpmValue || 1000) / 50) * 50;
    if (rpmRounded !== lastRpmDisplay) {
      lastRpmDisplay = rpmRounded;
      if (rpmValEl) rpmValEl.textContent = `${rpmRounded.toLocaleString()} RPM`;
    }

    const isRedline = physicsState.rpm > 0.89;
    if (isRedline !== lastRedline) {
      lastRedline = isRedline;
      if (rpmBar) rpmBar.classList.toggle('redline', isRedline);
      if (rpmValEl) rpmValEl.classList.toggle('redline', isRedline);
    }

    if (physicsState.tcsActive !== lastTcsIntervening) {
      lastTcsIntervening = physicsState.tcsActive;
      if (tcsDot) tcsDot.classList.toggle('intervening', lastTcsIntervening);
    }

    let badgeMode = '';
    if (physicsState.drifting) badgeMode = 'DRIFT';
    else if (physicsState.tcsActive) badgeMode = 'TCS';

    if (badgeMode !== lastBadgeMode) {
      lastBadgeMode = badgeMode;
      if (statusBadge) {
        if (!badgeMode) {
          statusBadge.classList.remove('visible', 'drift');
        } else {
          statusBadge.textContent = badgeMode;
          statusBadge.classList.add('visible');
          statusBadge.classList.toggle('drift', badgeMode === 'DRIFT');
        }
      }
    }

    const steerPct = Math.round(physicsState.steerAngle * 62);
    if (steerPct !== lastSteerPct) {
      lastSteerPct = steerPct;
      if (steerIndicator) {
        steerIndicator.style.transform = `translateX(calc(-50% + ${steerPct}px))`;
      }
    }

    const intScore = Math.floor(score);
    if (intScore !== lastScore) {
      lastScore = intScore;
      if (scoreEl) scoreEl.textContent = intScore.toLocaleString();
    }
    setBestScore(bestScore);

    if (combo !== lastCombo) {
      lastCombo = combo;
      if (comboWrap) comboWrap.classList.toggle('hidden', combo <= 1);
      if (comboEl) comboEl.textContent = `x${combo}`;
    }
    if (combo > 1 && comboBar) {
      const cPct = Math.round(Math.max(0, Math.min(100, comboRatio * 100)));
      if (cPct !== lastComboBarPct) {
        lastComboBarPct = cPct;
        comboBar.style.transform = `scaleX(${(cPct / 100).toFixed(3)})`;
      }
    }

    if (toastTimer > 0) {
      toastTimer -= dt;
      if (toastTimer <= 0 && nearMissEl) {
        nearMissEl.classList.remove('show');
      }
    }
    if (flashTimer > 0) {
      flashTimer -= dt;
      if (flashTimer <= 0 && fxFlash) {
        fxFlash.classList.remove('crash', 'nearmiss');
      }
    }
  }

  return {
    showMenu,
    showPlaying,
    showCrashSummary,
    setWheelModalOpen,
    isWheelModalOpen,
    setPinModalOpen,
    isPinModalOpen,
    setElantraUnlocked,
    setGamepadDisplay,
    syncWheelConfigUI,
    updateWheelMonitor,
    setBestScore,
    setCarDisplay,
    setBeamDisplay,
    setTCSDisplay,
    setPDKDisplay,
    setCameraDisplay,
    setGyroDisplay,
    setMuteDisplay,
    setVolumeDisplay,
    triggerNearMissToast,
    triggerFlash,
    update,
  };
}
