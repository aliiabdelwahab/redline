import { createPhysics, CAR_IDS, CAR_PRESETS } from './physics.js';
import { createScene } from './scene.js';
import { createTraffic } from './traffic.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { createHUD } from './hud.js';

const BEST_SCORE_KEY = 'redline_best_score_v1';
const CAR_CHOICE_KEY = 'redline_selected_car_v1';
const VOLUME_KEY = 'redline_volume_v1';
const DEFAULT_VOLUME = 0.5;
const ELANTRA_ACCESS_CODE = '9090';

function loadVolume() {
  try {
    const raw = window.localStorage.getItem(VOLUME_KEY);
    if (raw === null) return DEFAULT_VOLUME;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 && parsed <= 1 ? parsed : DEFAULT_VOLUME;
  } catch {
    return DEFAULT_VOLUME;
  }
}

function saveVolume(value) {
  try {
    window.localStorage.setItem(VOLUME_KEY, String(Math.round(value * 100) / 100));
  } catch {
    // Ignore storage restrictions
  }
}

function loadSelectedCar() {
  try {
    const saved = window.localStorage.getItem(CAR_CHOICE_KEY);
    if (saved && CAR_PRESETS[saved] && !CAR_PRESETS[saved].lockedByCode) {
      return saved;
    }
    return 'gt3rs';
  } catch {
    return 'gt3rs';
  }
}

function saveSelectedCar(carId) {
  try {
    if (CAR_PRESETS[carId] && CAR_PRESETS[carId].lockedByCode) return;
    window.localStorage.setItem(CAR_CHOICE_KEY, carId);
  } catch {
    // Ignore storage restrictions
  }
}

function loadBestScore() {
  try {
    const raw = window.localStorage.getItem(BEST_SCORE_KEY);
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function saveBestScore(value) {
  try {
    window.localStorage.setItem(BEST_SCORE_KEY, String(Math.floor(value)));
  } catch {
    // Ignore private-mode storage restrictions
  }
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    let reloadedForUpdate = false;
    const hadController = Boolean(navigator.serviceWorker.controller);

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !reloadedForUpdate) {
        reloadedForUpdate = true;
        window.location.reload();
      }
    });

    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('./sw.js', { scope: './', updateViaCache: 'none' })
        .then((reg) => {
          reg.update().catch(() => {});
        })
        .catch(() => {
          // Non-fatal if SW is blocked in local preview or private browsing
        });
    });
  }
}

function init() {
  registerServiceWorker();

  const canvas = document.getElementById('game-canvas');
  if (!canvas) return;

  const initialCarId = loadSelectedCar();
  const initialVolume = loadVolume();
  const sceneMgr = createScene(canvas);
  const physics = createPhysics(initialCarId);
  const traffic = createTraffic(sceneMgr.scene);
  const audio = createAudio(initialCarId);
  audio.setVolume(initialVolume);
  sceneMgr.setCar(initialCarId);
  sceneMgr.preloadAllPlayerCars(initialCarId);

  let mode = 'menu'; // 'menu' | 'playing' | 'crashed'
  let elantraUnlocked = false;
  let score = 0;
  let bestScore = loadBestScore();
  let isNewBest = false;
  let crashSummaryTimer = 0;
  let crashOverlayShown = false;

  // Reusable crash summary object (zero per-frame allocations)
  const crashSummary = {
    score: 0,
    topSpeedKmh: 0,
    nearMisses: 0,
    maxCombo: 1,
    isNewBest: false,
  };

  function handleFirstGesture() {
    audio.unlock();
  }

  function startNewRun() {
    audio.unlock();
    input.clearAllInputs();
    physics.resetForDrive();
    traffic.reset(true);
    score = 0;
    isNewBest = false;
    crashSummaryTimer = 0;
    crashOverlayShown = false;
    mode = 'playing';
    hud.showPlaying(bestScore);
  }

  function isCarUnlocked(carId) {
    const preset = CAR_PRESETS[carId];
    if (!preset) return false;
    return !preset.lockedByCode || elantraUnlocked;
  }

  function handleSelectCar(carId) {
    audio.unlock();
    if (!isCarUnlocked(carId)) {
      hud.setPinModalOpen(true);
      return;
    }
    const preset = physics.setCar(carId);
    sceneMgr.setCar(preset.id);
    audio.setCar(preset.id);
    hud.setCarDisplay(preset);
    saveSelectedCar(preset.id);
  }

  function handleSubmitPinCode(code) {
    audio.unlock();
    if (code === ELANTRA_ACCESS_CODE) {
      elantraUnlocked = true;
      hud.setElantraUnlocked(true);
      handleSelectCar('elantra');
      return true;
    }
    return false;
  }

  function handleClosePinModal() {
    hud.setPinModalOpen(false);
  }

  function handleCycleCar() {
    if (hud.isPinModalOpen()) return;
    const unlockedIds = CAR_IDS.filter((id) => isCarUnlocked(id));
    if (unlockedIds.length <= 1) return;
    const currIdx = unlockedIds.indexOf(physics.state.carId);
    const nextId = unlockedIds[(currIdx + 1) % unlockedIds.length];
    handleSelectCar(nextId);
  }

  function handleToggleTCS() {
    if (hud.isPinModalOpen()) return;
    audio.unlock();
    const next = !physics.state.tcsEnabled;
    physics.setTCS(next);
    hud.setTCSDisplay(next);
  }

  function handleTogglePDK() {
    if (hud.isPinModalOpen()) return;
    audio.unlock();
    const isManual = physics.togglePDKMode();
    hud.setPDKDisplay(isManual);
  }

  function handleShiftUp() {
    if (mode !== 'playing' || hud.isWheelModalOpen() || hud.isPinModalOpen()) return;
    audio.unlock();
    physics.requestShiftUp();
  }

  function handleShiftDown() {
    if (mode !== 'playing' || hud.isWheelModalOpen() || hud.isPinModalOpen()) return;
    audio.unlock();
    physics.requestShiftDown();
  }

  function handleCycleCamera() {
    if (hud.isPinModalOpen()) return;
    audio.unlock();
    const label = sceneMgr.cycleCameraMode();
    hud.setCameraDisplay(label);
  }

  function handleCycleBeams() {
    if (hud.isPinModalOpen()) return;
    audio.unlock();
    const beamMode = sceneMgr.cycleBeamMode();
    hud.setBeamDisplay(beamMode);
  }

  function handleToggleMute() {
    if (hud.isPinModalOpen()) return;
    audio.unlock();
    audio.toggleMute();
    hud.setVolumeDisplay(audio.getVolume(), audio.isMuted());
  }

  function handleVolumeChange(vol) {
    audio.unlock();
    audio.setVolume(vol);
    saveVolume(vol);
    hud.setVolumeDisplay(audio.getVolume(), audio.isMuted());
  }

  async function handleRequestGyro() {
    audio.unlock();
    const res = await input.enableGyro();
    hud.setGyroDisplay(input.isGyroEnabled(), res.message);
  }

  async function handleToggleGyro() {
    audio.unlock();
    const res = await input.toggleGyro();
    hud.setGyroDisplay(res.enabled, res.message);
  }

  function handleOpenWheelModal() {
    audio.unlock();
    input.cancelBindingCapture();
    hud.setWheelModalOpen(true, input.getGamepadStatus());
  }

  function handleCloseWheelModal() {
    input.cancelBindingCapture();
    hud.setWheelModalOpen(false);
  }

  function handleBindWheelControl(target) {
    audio.unlock();
    const status = input.getGamepadStatus();
    if (status.bindingTarget === target) {
      input.cancelBindingCapture();
      hud.syncWheelConfigUI(status.config, null);
      return;
    }
    hud.syncWheelConfigUI(status.config, target);
    input.startBindingCapture(target, () => {
      hud.syncWheelConfigUI(input.getGamepadStatus().config, null);
    });
  }

  function handleUpdateWheelSettings(partial) {
    const cfg = input.updateWheelSettings(partial);
    hud.syncWheelConfigUI(cfg, input.getGamepadStatus().bindingTarget);
  }

  function handleResetWheelConfig() {
    input.cancelBindingCapture();
    const cfg = input.resetWheelConfig();
    hud.syncWheelConfigUI(cfg, null);
  }

  function handleRestartOrStartKey() {
    if (hud.isWheelModalOpen() || hud.isPinModalOpen()) return;
    if (mode === 'menu' || (mode === 'crashed' && crashOverlayShown)) {
      startNewRun();
    }
  }

  const input = createInput({
    onFirstGesture: handleFirstGesture,
    onCycleCamera: handleCycleCamera,
    onCycleCar: handleCycleCar,
    onCycleBeams: handleCycleBeams,
    onToggleTCS: handleToggleTCS,
    onTogglePDK: handleTogglePDK,
    onShiftUp: handleShiftUp,
    onShiftDown: handleShiftDown,
    onToggleMute: handleToggleMute,
    onRestartOrStart: handleRestartOrStartKey,
    onGyroStateChange: (enabled, msg) => hud.setGyroDisplay(enabled, msg),
    onGamepadStateChange: (info) => hud.setGamepadDisplay(info),
  });

  const hud = createHUD({
    onStartDrive: startNewRun,
    onRestartDrive: startNewRun,
    onSelectCar: handleSelectCar,
    onCycleCar: handleCycleCar,
    onCycleBeams: handleCycleBeams,
    onRequestGyro: handleRequestGyro,
    onToggleGyro: handleToggleGyro,
    onToggleTCS: handleToggleTCS,
    onTogglePDK: handleTogglePDK,
    onCycleCamera: handleCycleCamera,
    onToggleMute: handleToggleMute,
    onVolumeChange: handleVolumeChange,
    onOpenWheelModal: handleOpenWheelModal,
    onCloseWheelModal: handleCloseWheelModal,
    onBindWheelControl: handleBindWheelControl,
    onUpdateWheelSettings: handleUpdateWheelSettings,
    onResetWheelConfig: handleResetWheelConfig,
    onSubmitPinCode: handleSubmitPinCode,
    onClosePinModal: handleClosePinModal,
  });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && hud.isWheelModalOpen()) {
      handleCloseWheelModal();
    }
  });

  // Pause audio cleanly if the app goes into background on mobile
  document.addEventListener('visibilitychange', () => {
    audio.setBackgroundPaused(document.hidden);
  });

  // Initial UI & scenic night highway showcase
  physics.resetForMenu();
  traffic.reset(true);
  hud.setCarDisplay(physics.getCarPreset());
  hud.setElantraUnlocked(elantraUnlocked);
  hud.setBeamDisplay(sceneMgr.getBeamMode());
  hud.setTCSDisplay(physics.state.tcsEnabled);
  hud.setPDKDisplay(physics.state.pdkManual);
  hud.setCameraDisplay(sceneMgr.getCameraMode());
  hud.setGyroDisplay(false, '');
  hud.setGamepadDisplay(input.getGamepadStatus());
  hud.setVolumeDisplay(audio.getVolume(), audio.isMuted());
  hud.showMenu(bestScore);

  let lastTime = performance.now();

  function frame(now) {
    requestAnimationFrame(frame);

    // 60 FPS safeguard: strictly clamp frame dt to <= 0.05s
    const rawDt = (now - lastTime) * 0.001;
    lastTime = now;
    const dt = rawDt > 0 ? Math.min(rawDt, 0.05) : 1 / 60;

    const wheelModalOpen = hud.isWheelModalOpen();
    const isPlaying = mode === 'playing';
    const isMenu = mode === 'menu';

    // 1. Poll controls (keeps Gamepad API & wheel calibration monitor live even when paused)
    const controls = input.update(dt);
    if (wheelModalOpen) {
      hud.updateWheelMonitor(controls);
      if (isPlaying) {
        // Pause simulation while calibrating wheel/pedals mid-run so you don't crash!
        return;
      }
    }

    // 2. Step vehicle physics
    const pState = physics.update(dt, controls, isMenu);

    // 3. Step multi-lane traffic & near-miss scoring (yield when high beams / strobe active)
    const beamsActive = controls.flashHeld || sceneMgr.getBeamMode() !== 'LOW';
    const tRes = traffic.update(dt, pState, isPlaying, beamsActive);

    if (isPlaying) {
      // Continuous high-speed flow score above 115 km/h (+25% bonus with TCS OFF)
      if (pState.speedKmh > 115) {
        const flowRate = (pState.speedKmh - 105) * 0.48 * tRes.combo * (pState.tcsEnabled ? 1 : 1.25);
        score += flowRate * dt;
      }

      if (tRes.nearMissTriggered) {
        score += tRes.nearMissPoints;
        audio.playNearMiss(tRes.combo, tRes.nearMissTier);
        sceneMgr.addCameraShake(0.14 + tRes.nearMissTier * 0.06);
        hud.triggerNearMissToast(
          tRes.nearMissTier,
          tRes.nearMissPoints,
          tRes.combo,
          tRes.tcsOffBonus
        );
      }

      if (score > bestScore) {
        bestScore = score;
        isNewBest = true;
      }

      if (pState.justShifted) {
        audio.playPDKUpshift(pState.rpm);
        // Visceral shift jolt: brutal ISR slam on SVJ, crisp punch on Elantra MD & M3 GTR
        if (pState.carId === 'svj') {
          sceneMgr.addCameraShake(0.11);
        } else if (pState.carId === 'elantra') {
          sceneMgr.addCameraShake(0.085);
        } else if (pState.carId === 'm3gtr') {
          sceneMgr.addCameraShake(0.06);
        }
      }

      if (pState.justDownshifted) {
        audio.playPDKDownshift(pState.rpm);
      }

      if (pState.justLiftedOff) {
        audio.playLiftOffOverrun();
      }

      if (pState.scrapeIntensity > 0.15) {
        audio.playScrape(pState.scrapeIntensity);
      }

      if (tRes.collided) {
        mode = 'crashed';
        physics.triggerCrash(tRes.impactSide);
        sceneMgr.emitSparks(pState.x + tRes.impactSide * 0.9, 0.75, -1.2, tRes.impactSide, 18);
        sceneMgr.addCameraShake(1.0);
        hud.triggerFlash('crash', 0.35);
        audio.playCrash();
        if (isNewBest) {
          saveBestScore(bestScore);
        }
        crashSummary.score = score;
        crashSummary.topSpeedKmh = pState.topSpeedKmh;
        crashSummary.nearMisses = tRes.nearMissCount;
        crashSummary.maxCombo = tRes.maxCombo;
        crashSummary.isNewBest = isNewBest;
        crashSummaryTimer = 0.55;
        crashOverlayShown = false;
      }
    } else if (mode === 'crashed' && !crashOverlayShown) {
      crashSummaryTimer -= dt;
      if (crashSummaryTimer <= 0) {
        crashOverlayShown = true;
        hud.showCrashSummary(crashSummary);
      }
    }

    // 4. Update procedural audio
    audio.update(pState, isPlaying);

    // 5. Render 3D night highway scene (including LOW / HIGH / STROBE & F flash-to-pass)
    sceneMgr.update(dt, pState, controls.flashHeld);

    // 6. Update cached HUD telemetry
    if (!isMenu) {
      hud.update(dt, pState, score, bestScore, tRes.combo, tRes.comboRatio);
    }
  }

  requestAnimationFrame(frame);
}

init();
