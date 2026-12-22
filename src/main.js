import { createPhysics, CAR_IDS, CAR_PRESETS } from './physics.js';
import { createScene } from './scene.js';
import { createTraffic } from './traffic.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { createHUD } from './hud.js';
import { createMultiplayer } from './multiplayer.js';
import { createRemoteCars } from './remoteCars.js';

const BEST_SCORE_KEY = 'redline_best_score_v1';
const CAR_CHOICE_KEY = 'redline_selected_car_v1';
const VOLUME_KEY = 'redline_volume_v1';
const TOUCH_CONTROLS_KEY = 'redline_touch_controls_v1';
const NICKNAME_KEY = 'redline_mp_nickname_v1';
const DEFAULT_VOLUME = 0.5;
const ELANTRA_ACCESS_CODE = '9090';

function loadNickname() {
  try {
    const saved = window.localStorage.getItem(NICKNAME_KEY);
    if (saved && saved.trim().length > 0) return saved.trim().slice(0, 14);
  } catch {
    // Ignore storage restrictions
  }
  return 'RACER';
}

function saveNickname(name) {
  try {
    const clean = String(name || '').trim().slice(0, 14);
    if (clean) window.localStorage.setItem(NICKNAME_KEY, clean);
  } catch {
    // Ignore storage restrictions
  }
}

function detectDesktopEnvironment() {
  const isElectronDesktop = Boolean(window.desktopAPI?.isDesktop);
  const isFinePointerNoTouch =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(hover: hover) and (pointer: fine)').matches &&
    (navigator.maxTouchPoints || 0) === 0;
  return {
    isElectronDesktop,
    isDesktopEnv: isElectronDesktop || isFinePointerNoTouch,
  };
}

function loadShowTouchControls(isDesktopEnv) {
  try {
    const saved = window.localStorage.getItem(TOUCH_CONTROLS_KEY);
    if (saved === 'true') return true;
    if (saved === 'false') return false;
  } catch {
    // Ignore storage restrictions
  }
  return !isDesktopEnv;
}

function saveShowTouchControls(visible) {
  try {
    window.localStorage.setItem(TOUCH_CONTROLS_KEY, visible ? 'true' : 'false');
  } catch {
    // Ignore storage restrictions
  }
}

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
  if (window.desktopAPI?.isDesktop) return;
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

  const { isElectronDesktop, isDesktopEnv } = detectDesktopEnvironment();
  let showTouchControls = loadShowTouchControls(isDesktopEnv);

  if (isElectronDesktop) {
    document.body.classList.add('is-desktop');
  }
  if (isDesktopEnv) {
    document.body.classList.add('pc-env');
  }
  document.body.classList.toggle('touch-controls-hidden', !showTouchControls);

  const initialCarId = loadSelectedCar();
  const initialVolume = loadVolume();
  const sceneMgr = createScene(canvas);
  const physics = createPhysics(initialCarId);
  const traffic = createTraffic(sceneMgr.scene);
  const remoteCars = createRemoteCars(sceneMgr.scene);
  const audio = createAudio(initialCarId);
  audio.setVolume(initialVolume);
  sceneMgr.setCar(initialCarId);
  sceneMgr.preloadAllPlayerCars(initialCarId);

  let mode = 'menu'; // 'menu' | 'playing' | 'paused' | 'crashed'
  let mpNickname = loadNickname();
  let mpBusy = false;
  let lastTime = performance.now();
  let elantraUnlocked = false;
  let pendingUpdateState = null;
  let updatePromptPending = false;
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
    if (!document.hidden) audio.setBackgroundPaused(false);
    input.clearAllInputs();

    if (multiplayer.isConnected()) {
      const spawn = multiplayer.getAnchorSpawn();
      physics.resetForDrive(spawn);
      traffic.setSharedTraffic(
        multiplayer.getTrafficSeed(),
        multiplayer.getRoomStartTime(),
        multiplayer.getServerNow
      );
      traffic.reset(false);
      hud.setMultiplayerModalState(false);
    } else {
      traffic.clearSharedTraffic();
      remoteCars.clear();
      physics.resetForDrive();
      traffic.reset(true);
    }

    score = 0;
    isNewBest = false;
    crashSummaryTimer = 0;
    crashOverlayShown = false;
    mode = 'playing';
    lastTime = performance.now();
    hud.showPlaying(bestScore);
  }

  function startSoloRun() {
    if (multiplayer.isConnected()) {
      multiplayer.leaveRoom();
    }
    traffic.clearSharedTraffic();
    remoteCars.clear();
    startNewRun();
  }

  function pauseGame() {
    if (mode !== 'playing') return;
    mode = 'paused';
    input.clearAllInputs();
    audio.setBackgroundPaused(true);
    hud.setPauseModalOpen(true);
    if (updatePromptPending && pendingUpdateState && pendingUpdateState.status === 'available') {
      updatePromptPending = false;
      hud.setUpdateModalOpen(true);
    }
  }

  function resumeGame() {
    if (mode !== 'paused') return;
    mode = 'playing';
    input.clearAllInputs();
    hud.setPauseModalOpen(false);
    lastTime = performance.now();
    if (!document.hidden) {
      audio.setBackgroundPaused(false);
    }
  }

  function handleTogglePause() {
    if (hud.isPinModalOpen() || hud.isWheelModalOpen()) return;
    if (mode === 'playing') {
      pauseGame();
    } else if (mode === 'paused') {
      resumeGame();
    }
  }

  function handleReturnToMenu() {
    input.cancelBindingCapture();
    input.clearAllInputs();
    hud.setWheelModalOpen(false);
    hud.setPauseModalOpen(false);
    mode = 'menu';
    if (multiplayer.isConnected()) {
      multiplayer.leaveRoom();
    }
    traffic.clearSharedTraffic();
    remoteCars.clear();
    physics.resetForMenu();
    traffic.reset(true);
    lastTime = performance.now();
    if (!document.hidden) {
      audio.setBackgroundPaused(false);
    }
    hud.showMenu(bestScore);
  }

  function handleQuitDesktop() {
    if (window.desktopAPI && typeof window.desktopAPI.quit === 'function') {
      window.desktopAPI.quit();
    }
  }

  function handleToggleFullscreen() {
    if (window.desktopAPI && typeof window.desktopAPI.toggleFullscreen === 'function') {
      window.desktopAPI.toggleFullscreen().catch(() => {});
    }
  }

  function applyTouchControlsVisibility(visible) {
    showTouchControls = Boolean(visible);
    saveShowTouchControls(showTouchControls);
    document.body.classList.toggle('touch-controls-hidden', !showTouchControls);
    if (!showTouchControls && input.isGyroEnabled()) {
      input.disableGyro();
    }
    hud.setTouchControlsDisplay(showTouchControls, isDesktopEnv);
  }

  function handleToggleTouchControls() {
    applyTouchControlsVisibility(!showTouchControls);
  }

  function handleOpenCreateRoom() {
    audio.unlock();
    if (multiplayer.isConnected()) {
      hud.setMultiplayerModalState(true, 'room', { feedback: '' });
      return;
    }
    hud.setMultiplayerModalState(true, 'create', {
      nickname: mpNickname,
      feedback: '',
      busy: false,
    });
  }

  function handleOpenJoinRoom() {
    audio.unlock();
    if (multiplayer.isConnected()) {
      hud.setMultiplayerModalState(true, 'room', { feedback: '' });
      return;
    }
    hud.setMultiplayerModalState(true, 'join', {
      nickname: mpNickname,
      clearCode: true,
      feedback: '',
      busy: false,
    });
  }

  async function handleSubmitMultiplayer({ mode: dialogMode, name, roomCode }) {
    if (mpBusy) return;
    audio.unlock();
    const cleanedName = String(name || '').trim().slice(0, 14) || 'RACER';
    mpNickname = cleanedName;
    saveNickname(cleanedName);

    mpBusy = true;
    hud.setMultiplayerModalState(true, dialogMode, {
      busy: true,
      feedback: dialogMode === 'join' ? `Joining room ${String(roomCode || '').toUpperCase()}...` : 'Creating private room...',
      isError: false,
    });

    try {
      const carId = physics.state.carId;
      if (dialogMode === 'join') {
        await multiplayer.joinPrivateRoom({ roomCode, name: cleanedName, carId });
      } else {
        await multiplayer.createPrivateRoom({ name: cleanedName, carId });
      }

      // Sync shared deterministic traffic immediately
      traffic.setSharedTraffic(
        multiplayer.getTrafficSeed(),
        multiplayer.getRoomStartTime(),
        multiplayer.getServerNow
      );
      hud.setMultiplayerModalState(true, 'room', { feedback: '' });
    } catch (err) {
      hud.setMultiplayerModalState(true, dialogMode, {
        busy: false,
        feedback: err?.message || 'Could not connect to server.',
        isError: true,
      });
    } finally {
      mpBusy = false;
    }
  }

  function handleCancelMultiplayer() {
    if (mpBusy) return;
    hud.setMultiplayerModalState(false);
  }

  function handleStartMultiplayerDrive() {
    if (!multiplayer.isConnected()) return;
    startNewRun();
  }

  async function handleLeaveMultiplayer() {
    await multiplayer.leaveRoom();
    traffic.clearSharedTraffic();
    remoteCars.clear();
    hud.setMultiplayerModalState(false);
    if (mode === 'playing' || mode === 'paused' || mode === 'crashed') {
      handleReturnToMenu();
    }
  }

  async function handleCopyRoomCode() {
    const code = multiplayer.getRoomCode();
    if (!code) return;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(code);
        hud.setMultiplayerFeedback(`Room code ${code} copied!`, false);
        return;
      }
    } catch {
      // Fallback below
    }
    hud.setMultiplayerFeedback(`Share room code: ${code}`, false);
  }

  const multiplayer = createMultiplayer({
    onRosterChange: (info) => {
      hud.setMultiplayerRoster(info);
    },
    onDisconnected: (reason) => {
      traffic.clearSharedTraffic();
      remoteCars.clear();
      hud.setMultiplayerFeedback(
        typeof reason === 'string' && reason ? reason : 'Disconnected from multiplayer room.',
        true
      );
      if (hud.isMultiplayerModalOpen()) {
        hud.setMultiplayerModalState(false);
      }
    },
  });
  function handleCheckUpdates() {
    if (pendingUpdateState && pendingUpdateState.status === 'available') {
      hud.setUpdateModalOpen(true);
      return;
    }
    if (window.desktopAPI && typeof window.desktopAPI.checkForUpdates === 'function') {
      window.desktopAPI.checkForUpdates().catch(() => {});
    }
  }

  function handleStartUpdate() {
    updatePromptPending = false;
    hud.setUpdateModalOpen(true);
    if (window.desktopAPI && typeof window.desktopAPI.startUpdate === 'function') {
      window.desktopAPI.startUpdate().catch(() => {});
    }
  }

  function handleOpenUpdateModal() {
    if (mode === 'playing') {
      pauseGame();
    }
    updatePromptPending = false;
    hud.setUpdateModalOpen(true);
  }

  function handleDismissUpdateModal() {
    hud.setUpdateModalOpen(false);
  }

  function handleUpdateStatus(state) {
    if (!state) return;
    const prevStatus = pendingUpdateState ? pendingUpdateState.status : 'idle';
    pendingUpdateState = state;
    hud.setUpdateDisplay(state);

    if (state.status === 'available' && prevStatus !== 'available') {
      // Prompt immediately if on menu, paused, or crashed; avoid interrupting an active race mid-weave!
      if (mode === 'playing') {
        updatePromptPending = true;
      } else {
        updatePromptPending = false;
        hud.setUpdateModalOpen(true);
      }
    } else if (state.status === 'installing') {
      updatePromptPending = false;
      hud.setUpdateModalOpen(true);
    } else if (state.status === 'error' && state.version) {
      hud.setUpdateModalOpen(true);
    }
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
    if (multiplayer.isConnected()) {
      multiplayer.sendProfile({ carId: preset.id });
    }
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
    if (hud.isPinModalOpen() || hud.isUpdateModalOpen()) return;
    const unlockedIds = CAR_IDS.filter((id) => isCarUnlocked(id));
    if (unlockedIds.length <= 1) return;
    const currIdx = unlockedIds.indexOf(physics.state.carId);
    const nextId = unlockedIds[(currIdx + 1) % unlockedIds.length];
    handleSelectCar(nextId);
    if (mode === 'paused') {
      sceneMgr.update(0, physics.state, false);
    }
  }

  function handleToggleTCS() {
    if (hud.isPinModalOpen() || hud.isUpdateModalOpen()) return;
    audio.unlock();
    const next = !physics.state.tcsEnabled;
    physics.setTCS(next);
    hud.setTCSDisplay(next);
  }

  function handleTogglePDK() {
    if (hud.isPinModalOpen() || hud.isUpdateModalOpen()) return;
    audio.unlock();
    const isManual = physics.togglePDKMode();
    hud.setPDKDisplay(isManual);
  }

  function handleShiftUp() {
    if (mode !== 'playing' || hud.isWheelModalOpen() || hud.isPinModalOpen() || hud.isUpdateModalOpen()) return;
    audio.unlock();
    physics.requestShiftUp();
  }

  function handleShiftDown() {
    if (mode !== 'playing' || hud.isWheelModalOpen() || hud.isPinModalOpen() || hud.isUpdateModalOpen()) return;
    audio.unlock();
    physics.requestShiftDown();
  }

  function handleCycleCamera() {
    if (hud.isPinModalOpen() || hud.isUpdateModalOpen()) return;
    audio.unlock();
    const label = sceneMgr.cycleCameraMode();
    hud.setCameraDisplay(label);
    if (mode === 'paused') {
      sceneMgr.update(0, physics.state, false);
    }
  }

  function handleCycleBeams() {
    if (hud.isPinModalOpen() || hud.isUpdateModalOpen()) return;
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
    if (
      hud.isWheelModalOpen() ||
      hud.isPinModalOpen() ||
      hud.isUpdateModalOpen() ||
      hud.isMultiplayerModalOpen() ||
      mode === 'paused'
    ) {
      return;
    }
    if (mode === 'menu') {
      startSoloRun();
    } else if (mode === 'crashed' && crashOverlayShown) {
      startNewRun();
    }
  }

  const input = createInput({
    onFirstGesture: handleFirstGesture,
    onCycleCamera: () => { if (mode !== 'paused' && !hud.isMultiplayerModalOpen()) handleCycleCamera(); },
    onCycleCar: () => { if (mode !== 'paused' && !hud.isMultiplayerModalOpen()) handleCycleCar(); },
    onCycleBeams: () => { if (mode !== 'paused' && !hud.isMultiplayerModalOpen()) handleCycleBeams(); },
    onToggleTCS: () => { if (mode !== 'paused' && !hud.isMultiplayerModalOpen()) handleToggleTCS(); },
    onTogglePDK: () => { if (mode !== 'paused' && !hud.isMultiplayerModalOpen()) handleTogglePDK(); },
    onShiftUp: handleShiftUp,
    onShiftDown: handleShiftDown,
    onToggleMute: handleToggleMute,
    onRestartOrStart: handleRestartOrStartKey,
    onGyroStateChange: (enabled, msg) => hud.setGyroDisplay(enabled, msg),
    onGamepadStateChange: (info) => hud.setGamepadDisplay(info),
  });

  const hud = createHUD({
    onStartDrive: startSoloRun,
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
    onTogglePause: handleTogglePause,
    onResumeDrive: resumeGame,
    onReturnToMenu: handleReturnToMenu,
    onQuitDesktop: handleQuitDesktop,
    onToggleTouchControls: handleToggleTouchControls,
    onToggleFullscreen: handleToggleFullscreen,
    onCheckUpdates: handleCheckUpdates,
    onStartUpdate: handleStartUpdate,
    onOpenUpdateModal: handleOpenUpdateModal,
    onDismissUpdateModal: handleDismissUpdateModal,
    onOpenCreateRoom: handleOpenCreateRoom,
    onOpenJoinRoom: handleOpenJoinRoom,
    onSubmitMultiplayer: handleSubmitMultiplayer,
    onCancelMultiplayer: handleCancelMultiplayer,
    onStartMultiplayerDrive: handleStartMultiplayerDrive,
    onLeaveMultiplayer: handleLeaveMultiplayer,
    onCopyRoomCode: handleCopyRoomCode,
  });

  // Wire borderless Electron desktop window controls & fullscreen state sync
  if (isElectronDesktop && window.desktopAPI) {
    const btnWinMin = document.getElementById('desktop-btn-min');
    const btnWinFs = document.getElementById('desktop-btn-fs');
    const btnWinClose = document.getElementById('desktop-btn-close');

    if (btnWinMin) {
      btnWinMin.addEventListener('click', () => {
        btnWinMin.blur();
        if (window.desktopAPI.minimize) window.desktopAPI.minimize();
      });
    }
    if (btnWinFs) {
      btnWinFs.addEventListener('click', () => {
        btnWinFs.blur();
        handleToggleFullscreen();
      });
    }
    if (btnWinClose) {
      btnWinClose.addEventListener('click', () => handleQuitDesktop());
    }

    const syncFullscreenUI = (isFs) => {
      document.body.classList.toggle('is-fullscreen', Boolean(isFs));
      hud.setFullscreenDisplay(Boolean(isFs));
      sceneMgr.resize();
      setTimeout(() => sceneMgr.resize(), 80);
    };

    if (typeof window.desktopAPI.isFullscreen === 'function') {
      window.desktopAPI.isFullscreen().then(syncFullscreenUI).catch(() => {});
    }
    if (typeof window.desktopAPI.onFullscreenChange === 'function') {
      window.desktopAPI.onFullscreenChange(syncFullscreenUI);
    }
    if (typeof window.desktopAPI.onUpdateStatus === 'function') {
      window.desktopAPI.onUpdateStatus(handleUpdateStatus);
    }
  }

  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Escape' || e.repeat) return;
    e.preventDefault();
    if (hud.isUpdateModalOpen()) {
      handleDismissUpdateModal();
    } else if (hud.isMultiplayerModalOpen()) {
      handleCancelMultiplayer();
    } else if (hud.isPinModalOpen()) {
      handleClosePinModal();
    } else if (hud.isWheelModalOpen()) {
      handleCloseWheelModal();
    } else if (mode === 'playing') {
      pauseGame();
    } else if (mode === 'paused') {
      resumeGame();
    }
  });

  // Pause audio cleanly if the app goes into background (or stays paused)
  document.addEventListener('visibilitychange', () => {
    audio.setBackgroundPaused(document.hidden || mode === 'paused');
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
  hud.setTouchControlsDisplay(showTouchControls, isDesktopEnv);
  hud.showMenu(bestScore);

  lastTime = performance.now();

  function frame(now) {
    requestAnimationFrame(frame);

    // 60 FPS safeguard: strictly clamp frame dt to <= 0.05s
    const rawDt = (now - lastTime) * 0.001;
    lastTime = now;
    const dt = rawDt > 0 ? Math.min(rawDt, 0.05) : 1 / 60;

    const wheelModalOpen = hud.isWheelModalOpen();
    const isPlaying = mode === 'playing';
    const isPaused = mode === 'paused';
    const isMenu = mode === 'menu';

    if (isPaused) {
      if (wheelModalOpen) {
        const controls = input.update(dt);
        hud.updateWheelMonitor(controls);
      }
      if (multiplayer.isConnected()) {
        remoteCars.update(dt, physics.state, multiplayer.getRemotePlayersMap(), multiplayer.getSessionId());
      }
      sceneMgr.renderCurrent();
      return;
    }

    // 1. Poll controls (keeps Gamepad API & wheel calibration monitor live even when paused)
    const controls = input.update(dt);
    if (wheelModalOpen) {
      hud.updateWheelMonitor(controls);
      if (isPlaying) {
        // Pause simulation while calibrating wheel/pedals mid-run so you don't crash!
        sceneMgr.renderCurrent();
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
      if (!pState.inReverse && pState.speedKmh > 115) {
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
        if (updatePromptPending && pendingUpdateState && pendingUpdateState.status === 'available') {
          updatePromptPending = false;
          hud.setUpdateModalOpen(true);
        }
      }
    }

    // 3b. Sync multiplayer state at 20 Hz & smoothly interpolate ghosted remote cars at 60-144 FPS
    if (multiplayer.isConnected()) {
      if (isPlaying || mode === 'crashed') {
        multiplayer.sendState(pState, now);
      }
      remoteCars.update(dt, pState, multiplayer.getRemotePlayersMap(), multiplayer.getSessionId());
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
