// Responsive landscape automotive HUD with cached DOM updates (zero per-frame thrashing)

export function createHUD(callbacks) {
  const {
    onStartDrive,
    onRestartDrive,
    onRequestGyro,
    onToggleGyro,
    onToggleTCS,
    onCycleCamera,
    onToggleMute,
  } = callbacks;

  const hudEl = document.getElementById('hud');
  const overlayStart = document.getElementById('overlay-start');
  const overlayCrash = document.getElementById('overlay-crash');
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
  const rpmBar = document.getElementById('hud-rpm-bar');
  const statusBadge = document.getElementById('hud-drift-badge');
  const steerIndicator = document.getElementById('steer-indicator');
  const steerPad = document.getElementById('steer-pad');

  const btnTcs = document.getElementById('btn-tcs');
  const tcsDot = document.getElementById('tcs-dot');
  const tcsState = document.getElementById('tcs-state');

  const btnCam = document.getElementById('btn-cam');
  const camState = document.getElementById('cam-state');

  const btnGyro = document.getElementById('btn-gyro');
  const gyroState = document.getElementById('gyro-state');

  const btnMute = document.getElementById('btn-mute');
  const muteState = document.getElementById('mute-state');

  const startBestEl = document.getElementById('start-best');
  const startSteerModeEl = document.getElementById('start-steer-mode');
  const btnStartDrive = document.getElementById('btn-start-drive');
  const btnStartGyro = document.getElementById('btn-start-gyro');
  const gyroFeedbackEl = document.getElementById('gyro-feedback');

  const crashRecordBadge = document.getElementById('crash-record-badge');
  const crashScoreEl = document.getElementById('crash-score');
  const crashTopSpeedEl = document.getElementById('crash-topspeed');
  const crashNearMissesEl = document.getElementById('crash-nearmisses');
  const crashMaxComboEl = document.getElementById('crash-maxcombo');
  const btnRestart = document.getElementById('btn-restart');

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
  let lastSteerPct = -999;
  let lastComboBarPct = -1;

  let toastTimer = 0;
  let flashTimer = 0;

  // Bind UI buttons
  if (btnStartDrive) {
    btnStartDrive.addEventListener('click', () => onStartDrive && onStartDrive());
  }
  if (btnRestart) {
    btnRestart.addEventListener('click', () => onRestartDrive && onRestartDrive());
  }
  if (btnStartGyro) {
    btnStartGyro.addEventListener('click', () => onRequestGyro && onRequestGyro());
  }
  if (btnTcs) {
    btnTcs.addEventListener('click', () => onToggleTCS && onToggleTCS());
  }
  if (btnCam) {
    btnCam.addEventListener('click', () => onCycleCamera && onCycleCamera());
  }
  if (btnGyro) {
    btnGyro.addEventListener('click', () => onToggleGyro && onToggleGyro());
  }
  if (btnMute) {
    btnMute.addEventListener('click', () => onToggleMute && onToggleMute());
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

  function setBestScore(bestScore) {
    const val = Math.floor(bestScore);
    if (val === lastBest) return;
    lastBest = val;
    const text = val.toLocaleString();
    if (bestEl) bestEl.textContent = text;
    if (startBestEl) startBestEl.textContent = text;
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

  function setCameraDisplay(modeLabel) {
    if (camState) {
      camState.textContent = modeLabel;
    }
  }

  function setGyroDisplay(enabled, feedbackMessage) {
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
    if (startSteerModeEl) {
      startSteerModeEl.textContent = enabled ? 'GYRO + TOUCH' : 'TOUCH + KEYS';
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

  function setMuteDisplay(muted) {
    if (btnMute) {
      btnMute.classList.toggle('muted', muted);
      btnMute.setAttribute('aria-pressed', String(muted));
    }
    if (muteState) {
      muteState.textContent = muted ? 'MUTE' : 'SFX';
    }
  }

  function triggerNearMissToast(tier, points, combo, tcsOffBonus) {
    if (!nearMissEl) return;
    const label = tier === 3 ? 'NO HESI!' : tier === 2 ? 'RAZOR CLOSE' : 'NEAR MISS';
    const bonusStr = tcsOffBonus ? ' [RAW]' : '';
    nearMissEl.textContent = `${label}${bonusStr} +${Math.round(points)} (x${combo})`;
    nearMissEl.classList.remove('tier-max', 'tier-high', 'show');
    if (tier === 3) nearMissEl.classList.add('tier-max');
    else if (tier === 2) nearMissEl.classList.add('tier-high');
    // Force crisp show state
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
    // Speedometer
    const spd = Math.round(physicsState.speedKmh);
    if (spd !== lastSpeed) {
      lastSpeed = spd;
      if (speedEl) speedEl.textContent = String(spd);
      if (fxVignette) {
        const vig = 0.55 + Math.min(0.4, Math.max(0, (spd - 130) / 360));
        fxVignette.style.opacity = vig.toFixed(2);
      }
    }

    // Gear
    if (physicsState.gear !== lastGear) {
      lastGear = physicsState.gear;
      if (gearEl) gearEl.textContent = String(lastGear);
    }

    // RPM Bar
    const rpmPct = Math.round(Math.max(4, Math.min(100, physicsState.rpm * 100)));
    if (rpmPct !== lastRpmPct) {
      lastRpmPct = rpmPct;
      if (rpmBar) rpmBar.style.transform = `scaleX(${(rpmPct / 100).toFixed(3)})`;
    }

    const isRedline = physicsState.rpm > 0.85;
    if (isRedline !== lastRedline) {
      lastRedline = isRedline;
      if (rpmBar) rpmBar.classList.toggle('redline', isRedline);
    }

    // TCS intervention indicator + Drift / TCS status badge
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

    // Live steering thumb indicator
    const steerPct = Math.round(physicsState.steerAngle * 62);
    if (steerPct !== lastSteerPct) {
      lastSteerPct = steerPct;
      if (steerIndicator) {
        steerIndicator.style.transform = `translateX(calc(-50% + ${steerPct}px))`;
      }
    }

    // Score & Best
    const intScore = Math.floor(score);
    if (intScore !== lastScore) {
      lastScore = intScore;
      if (scoreEl) scoreEl.textContent = intScore.toLocaleString();
    }
    setBestScore(bestScore);

    // Combo pill & timer bar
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

    // Toast & screen flash decay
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
    setBestScore,
    setTCSDisplay,
    setCameraDisplay,
    setGyroDisplay,
    setMuteDisplay,
    triggerNearMissToast,
    triggerFlash,
    update,
  };
}
