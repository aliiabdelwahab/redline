// Responsive landscape automotive HUD + Wheel & Pedals modal with cached DOM updates
import { getZoneAt } from './highway.js';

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
    onSubmitCheatCode,
    onSelectEnvironment,
    onCycleCar,
    onCycleBeams,
    onRequestGyro,
    onToggleGyro,
    onToggleTCS,
    onToggleSeatPanel,
    onUpdateSeatOffset,
    onResetSeatOffset,
    onTogglePDK,
    onCycleCamera,
    onToggleMute,
    onVolumeChange,
    onOpenWheelModal,
    onCloseWheelModal,
    onBindWheelControl,
    onUpdateWheelSettings,
    onResetWheelConfig,
    onTogglePause,
    onResumeDrive,
    onReturnToMenu,
    onQuitDesktop,
    onToggleTouchControls,
    onToggleFullscreen,
    onCheckUpdates,
    onStartUpdate,
    onOpenUpdateModal,
    onDismissUpdateModal,
    onOpenCreateRoom,
    onOpenJoinRoom,
    onSubmitMultiplayer,
    onCancelMultiplayer,
    onStartMultiplayerDrive,
    onLeaveMultiplayer,
    onCopyRoomCode,
  } = callbacks;

  const hudEl = document.getElementById('hud');
  const overlayStart = document.getElementById('overlay-start');
  const overlayCrash = document.getElementById('overlay-crash');
  const overlayPause = document.getElementById('overlay-pause');
  const overlayWheel = document.getElementById('overlay-wheel');
  const overlayMp = document.getElementById('overlay-mp');
  const overlayUpdate = document.getElementById('overlay-update');
  const fxFlash = document.getElementById('fx-flash');
  const fxVignette = document.getElementById('fx-vignette');

  const scoreEl = document.getElementById('hud-score');
  const bestEl = document.getElementById('hud-best');
  const comboWrap = document.getElementById('hud-combo-wrap');
  const comboEl = document.getElementById('hud-combo');
  const comboBar = document.getElementById('hud-combo-bar');
  const nearMissEl = document.getElementById('hud-nearmiss');
  const crashFeedEl = document.getElementById('hud-crash-feed');
  const friendDistEl = document.getElementById('hud-friend-dist');
  const rearBadgeEl = document.getElementById('hud-rear-badge');
  const zoneDotEl = document.getElementById('hud-zone-dot');
  const zoneNameEl = document.getElementById('hud-zone-name');
  const zoneArEl = document.getElementById('hud-zone-ar');
  const zoneBannerEl = document.getElementById('hud-zone-banner');
  const zoneBannerTitleEl = document.getElementById('hud-zone-banner-title');
  const zoneBannerSubEl = document.getElementById('hud-zone-banner-sub');

  const speedEl = document.getElementById('hud-speed');
  const gearEl = document.getElementById('hud-gear');
  const gearBoxEl = gearEl ? gearEl.closest('.gear-box') : null;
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

  const btnSeat = document.getElementById('btn-seat');
  const seatPanel = document.getElementById('hud-seat-panel');
  const seatCarTag = document.getElementById('seat-car-tag');
  const seatSliderY = document.getElementById('seat-y');
  const seatSliderZ = document.getElementById('seat-z');
  const seatSliderX = document.getElementById('seat-x');
  const seatSliderPitch = document.getElementById('seat-pitch');
  const seatSliderFov = document.getElementById('seat-fov');
  const seatValY = document.getElementById('seat-y-val');
  const seatValZ = document.getElementById('seat-z-val');
  const seatValX = document.getElementById('seat-x-val');
  const seatValPitch = document.getElementById('seat-pitch-val');
  const seatValFov = document.getElementById('seat-fov-val');
  const btnSeatReset = document.getElementById('btn-seat-reset');
  const btnSeatDone = document.getElementById('btn-seat-done');
  const seatStepButtons = seatPanel ? seatPanel.querySelectorAll('[data-seat-axis]') : [];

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
  const pauseVolumeSlider = document.getElementById('pause-volume');
  const pauseVolumeVal = document.getElementById('pause-volume-val');
  const btnPause = document.getElementById('btn-pause');
  const pauseState = document.getElementById('pause-state');
  const btnHudUpdate = document.getElementById('btn-hud-update');
  const hudUpdateVer = document.getElementById('hud-update-ver');

  const startBrandBadge = document.getElementById('start-brand-badge');
  const carCards = overlayStart ? overlayStart.querySelectorAll('[data-car]') : [];
  const startStepTabs = overlayStart ? overlayStart.querySelectorAll('[data-start-step]') : [];
  const startStepPanels = overlayStart ? overlayStart.querySelectorAll('[data-step-panel]') : [];
  const btnStepToSettings = document.getElementById('btn-step-to-settings');
  const btnStepBackCar = document.getElementById('btn-step-back-car');
  const btnStepToDrive = document.getElementById('btn-step-to-drive');
  const btnStepBackSettings = document.getElementById('btn-step-back-settings');
  const btnStepChangeCar = document.getElementById('btn-step-change-car');
  const summaryCarNameEl = document.getElementById('summary-car-name');
  const summaryEnvNameEl = document.getElementById('summary-env-name');
  const garageFeedbackEl = document.getElementById('garage-feedback');
  const cheatCodeInput = document.getElementById('cheat-code-input');
  const btnCheatApply = document.getElementById('btn-cheat-apply');
  const startBestEl = document.getElementById('start-best');
  const startSteerModeEl = document.getElementById('start-steer-mode');
  const btnStartDrive = document.getElementById('btn-start-drive');
  const btnMpCreateOpen = document.getElementById('btn-mp-create-open');
  const btnMpJoinOpen = document.getElementById('btn-mp-join-open');
  const btnStartGyro = document.getElementById('btn-start-gyro');
  const btnStartWheel = document.getElementById('btn-start-wheel');
  const btnStartTouchToggle = document.getElementById('btn-start-touch-toggle');
  const btnStartQuit = document.getElementById('btn-start-quit');
  const btnStartUpdate = document.getElementById('btn-start-update');
  const startUpdateText = document.getElementById('start-update-text');
  const gyroFeedbackEl = document.getElementById('gyro-feedback');

  const crashRecordBadge = document.getElementById('crash-record-badge');
  const crashScoreEl = document.getElementById('crash-score');
  const crashTopSpeedEl = document.getElementById('crash-topspeed');
  const crashNearMissesEl = document.getElementById('crash-nearmisses');
  const crashMaxComboEl = document.getElementById('crash-maxcombo');
  const btnRestart = document.getElementById('btn-restart');
  const btnCrashMenu = document.getElementById('btn-crash-menu');
  const btnCrashQuit = document.getElementById('btn-crash-quit');

  // Pause menu elements
  const btnPauseResume = document.getElementById('btn-pause-resume');
  const btnPauseRestart = document.getElementById('btn-pause-restart');
  const btnPauseFullscreen = document.getElementById('btn-pause-fullscreen');
  const btnPauseUpdate = document.getElementById('btn-pause-update');
  const pauseUpdateStatus = document.getElementById('pause-update-status');
  const btnPauseMenu = document.getElementById('btn-pause-menu');
  const btnPauseQuit = document.getElementById('btn-pause-quit');
  const btnPauseTouchToggle = document.getElementById('btn-pause-touch-toggle');
  const pauseMpBar = document.getElementById('pause-mp-bar');
  const pauseMpCode = document.getElementById('pause-mp-code');
  const pauseMpCount = document.getElementById('pause-mp-count');
  const btnPauseLeaveMp = document.getElementById('btn-pause-leave-mp');

  // HUD & Lobby Multiplayer elements
  const hudMpPill = document.getElementById('hud-mp-pill');
  const hudMpCode = document.getElementById('hud-mp-code');
  const hudMpCount = document.getElementById('hud-mp-count');
  const mpModalTitle = document.getElementById('mp-modal-title');
  const mpViewConnect = document.getElementById('mp-view-connect');
  const mpViewRoom = document.getElementById('mp-view-room');
  const mpNicknameInput = document.getElementById('mp-nickname');
  const mpCodeInputWrap = document.getElementById('mp-code-input-wrap');
  const mpRoomCodeInput = document.getElementById('mp-room-code-input');
  const mpFeedback = document.getElementById('mp-feedback');
  const mpRoomFeedback = document.getElementById('mp-room-feedback');
  const btnMpSubmit = document.getElementById('btn-mp-submit');
  const btnMpCancel = document.getElementById('btn-mp-cancel');
  const mpCodeDisplay = document.getElementById('mp-code-display');
  const btnMpCopyCode = document.getElementById('btn-mp-copy-code');
  const mpRosterCount = document.getElementById('mp-roster-count');
  const mpRosterList = document.getElementById('mp-roster-list');
  const mpEnvRole = document.getElementById('mp-env-role');
  const pauseEnvSub = document.getElementById('pause-env-sub');
  const envButtons = document.querySelectorAll('[data-env]');
  const btnMpDrive = document.getElementById('btn-mp-drive');
  const btnMpLeave = document.getElementById('btn-mp-leave');

  // In-game update modal elements
  const updateBadge = document.getElementById('update-badge');
  const updateTitle = document.getElementById('update-title');
  const updateDesc = document.getElementById('update-desc');
  const updateProgressWrap = document.getElementById('update-progress-wrap');
  const updateProgressMeta = document.getElementById('update-progress-meta');
  const updateProgressPct = document.getElementById('update-progress-pct');
  const updateProgressFill = document.getElementById('update-progress-fill');
  const btnUpdateInstall = document.getElementById('btn-update-install');
  const btnUpdateLater = document.getElementById('btn-update-later');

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
  let lastVigStep = -1;
  let lastGear = -1;
  let lastScore = -1;
  let lastBest = -1;
  let lastCombo = -1;
  let lastZoneId = '';
  let zoneBannerTimer = 0;
  let lastRedline = false;
  let lastTcsIntervening = false;
  let lastBadgeMode = '';
  let lastRpmPct = -1;
  let lastRpmDisplay = -1;
  let lastSteerPct = -999;
  let lastComboBarPct = -1;
  let lastRearViewActive = false;
  let lastFriendUpdateMs = 0;
  let lastFriendCount = -1;

  // Pre-allocated pooled friend-distance chips (max 7 friends in an 8-player room, zero per-frame DOM allocations)
  const MAX_FRIEND_CHIPS = 7;
  const friendChips = [];
  const friendScratch = [];
  if (friendDistEl) {
    for (let i = 0; i < MAX_FRIEND_CHIPS; i++) {
      const chip = document.createElement('div');
      chip.className = 'friend-dist-chip hidden';
      const dot = document.createElement('span');
      dot.className = 'friend-dist-dot';
      const nameEl = document.createElement('span');
      nameEl.className = 'friend-dist-name';
      const valEl = document.createElement('span');
      valEl.className = 'friend-dist-val tabular';
      chip.appendChild(dot);
      chip.appendChild(nameEl);
      chip.appendChild(valEl);
      friendDistEl.appendChild(chip);
      friendChips.push({
        el: chip,
        dot,
        nameEl,
        valEl,
        visible: false,
        lastColor: '',
        lastName: '',
        lastVal: '',
        lastDir: '',
      });
    }
  }

  let toastTimer = 0;
  let flashTimer = 0;
  let pauseModalOpen = false;
  let seatPanelOpen = false;
  let cachedSeatOffset = { x: 0, y: 0, z: 0, pitchDeg: 0, fovOffset: 0 };
  let mpModalOpen = false;
  let mpDialogMode = 'create'; // 'create' | 'join' | 'room'
  let updateModalOpen = false;
  let updateInstalling = false;
  let wheelModalOpen = false;
  let cachedGyroEnabled = false;
  let cachedGamepadConnected = false;
  let cachedGamepadIsWheel = false;
  let cachedTouchControlsVisible = true;

  function blurAfterClick(el, fn) {
    if (!el) return;
    el.addEventListener('click', () => {
      el.blur();
      if (fn) fn();
    });
  }

  // Bind UI buttons (blur pills on click so Space/Enter never re-triggers them while driving)
  blurAfterClick(btnStartDrive, onStartDrive);
  blurAfterClick(btnMpCreateOpen, onOpenCreateRoom);
  blurAfterClick(btnMpJoinOpen, onOpenJoinRoom);
  blurAfterClick(btnMpCancel, onCancelMultiplayer);
  blurAfterClick(btnMpDrive, onStartMultiplayerDrive);
  blurAfterClick(btnMpLeave, onLeaveMultiplayer);
  blurAfterClick(btnPauseLeaveMp, onLeaveMultiplayer);
  blurAfterClick(btnMpCopyCode, onCopyRoomCode);
  if (btnMpSubmit) {
    btnMpSubmit.addEventListener('click', () => {
      btnMpSubmit.blur();
      if (onSubmitMultiplayer) {
        onSubmitMultiplayer({
          mode: mpDialogMode,
          name: mpNicknameInput ? mpNicknameInput.value : '',
          roomCode: mpRoomCodeInput ? mpRoomCodeInput.value : '',
        });
      }
    });
  }
  if (mpRoomCodeInput) {
    mpRoomCodeInput.addEventListener('input', () => {
      mpRoomCodeInput.value = mpRoomCodeInput.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
    });
    mpRoomCodeInput.addEventListener('keydown', (e) => {
      if (e.code === 'Enter') {
        e.preventDefault();
        if (btnMpSubmit) btnMpSubmit.click();
      }
    });
  }
  if (mpNicknameInput) {
    mpNicknameInput.addEventListener('keydown', (e) => {
      if (e.code === 'Enter') {
        e.preventDefault();
        if (mpDialogMode === 'join' && mpRoomCodeInput && mpRoomCodeInput.value.length < 4) {
          mpRoomCodeInput.focus();
        } else if (btnMpSubmit) {
          btnMpSubmit.click();
        }
      }
    });
  }
  blurAfterClick(btnRestart, onRestartDrive);
  blurAfterClick(btnStartGyro, onRequestGyro);
  blurAfterClick(btnStartWheel, onOpenWheelModal);
  blurAfterClick(btnStartTouchToggle, onToggleTouchControls);
  blurAfterClick(btnStartQuit, onQuitDesktop);
  blurAfterClick(btnCrashMenu, onReturnToMenu);
  blurAfterClick(btnCrashQuit, onQuitDesktop);
  blurAfterClick(btnPause, onTogglePause);
  blurAfterClick(btnPauseResume, onResumeDrive);
  blurAfterClick(btnPauseRestart, onRestartDrive);
  blurAfterClick(btnPauseFullscreen, onToggleFullscreen);
  blurAfterClick(btnPauseUpdate, onCheckUpdates);
  blurAfterClick(btnPauseMenu, onReturnToMenu);
  blurAfterClick(btnPauseQuit, onQuitDesktop);
  blurAfterClick(btnPauseTouchToggle, onToggleTouchControls);
  blurAfterClick(btnStartUpdate, onOpenUpdateModal);
  blurAfterClick(btnHudUpdate, onOpenUpdateModal);
  blurAfterClick(btnUpdateInstall, onStartUpdate);
  blurAfterClick(btnUpdateLater, onDismissUpdateModal);
  blurAfterClick(btnCar, onCycleCar);
  blurAfterClick(btnTcs, onToggleTCS);
  blurAfterClick(btnSeat, onToggleSeatPanel);
  blurAfterClick(btnSeatReset, onResetSeatOffset);
  blurAfterClick(btnSeatDone, () => setSeatPanelOpen(false));
  blurAfterClick(btnPdk, onTogglePDK);

  // Stop touch/pointer events inside Seat Adjuster from leaking into touch steering/pedals
  if (seatPanel) {
    const stopSeatEvt = (e) => e.stopPropagation();
    seatPanel.addEventListener('pointerdown', stopSeatEvt);
    seatPanel.addEventListener('touchstart', stopSeatEvt, { passive: true });
  }

  function emitSeatChange(partial) {
    const next = { ...cachedSeatOffset, ...partial };
    if (onUpdateSeatOffset) onUpdateSeatOffset(next);
  }

  if (seatSliderY) {
    seatSliderY.addEventListener('input', () => emitSeatChange({ y: Number(seatSliderY.value) / 100 }));
  }
  if (seatSliderZ) {
    seatSliderZ.addEventListener('input', () => emitSeatChange({ z: Number(seatSliderZ.value) / 100 }));
  }
  if (seatSliderX) {
    seatSliderX.addEventListener('input', () => emitSeatChange({ x: Number(seatSliderX.value) / 100 }));
  }
  if (seatSliderPitch) {
    seatSliderPitch.addEventListener('input', () => emitSeatChange({ pitchDeg: Number(seatSliderPitch.value) }));
  }
  if (seatSliderFov) {
    seatSliderFov.addEventListener('input', () => emitSeatChange({ fovOffset: Number(seatSliderFov.value) }));
  }
  for (let i = 0; i < seatStepButtons.length; i++) {
    const sb = seatStepButtons[i];
    sb.addEventListener('click', () => {
      sb.blur();
      const axis = sb.getAttribute('data-seat-axis');
      const delta = Number(sb.getAttribute('data-seat-step')) || 0;
      if (!axis) return;
      const cur = Number(cachedSeatOffset[axis]) || 0;
      const nextVal = Math.round((cur + delta) * 1000) / 1000;
      emitSeatChange({ [axis]: nextVal });
    });
  }
  blurAfterClick(btnBeams, onCycleBeams);
  blurAfterClick(btnCam, onCycleCamera);

  for (let i = 0; i < carCards.length; i++) {
    const card = carCards[i];
    card.addEventListener('click', () => {
      card.blur();
      const id = card.getAttribute('data-car');
      if (id && onSelectCar) onSelectCar(id);
    });
  }
  const submitCheatInput = () => {
    if (!cheatCodeInput || !onSubmitCheatCode) return;
    const raw = cheatCodeInput.value || '';
    const ok = onSubmitCheatCode(raw);
    if (ok) {
      cheatCodeInput.value = '';
      cheatCodeInput.blur();
    }
  };
  if (btnCheatApply) {
    btnCheatApply.addEventListener('click', () => {
      btnCheatApply.blur();
      submitCheatInput();
    });
  }
  if (cheatCodeInput) {
    cheatCodeInput.addEventListener('keydown', (e) => {
      if (e.code === 'Enter') {
        e.preventDefault();
        submitCheatInput();
      }
    });
  }
  for (let i = 0; i < envButtons.length; i++) {
    const btn = envButtons[i];
    btn.addEventListener('click', () => {
      btn.blur();
      if (btn.disabled) return;
      const env = btn.getAttribute('data-env');
      const scope = btn.getAttribute('data-env-scope') || 'session';
      if (env && onSelectEnvironment) onSelectEnvironment(env, scope);
    });
  }
  blurAfterClick(btnGyro, onToggleGyro);
  blurAfterClick(btnWheel, onOpenWheelModal);
  blurAfterClick(btnMute, onToggleMute);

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
  bindVolumeSlider(pauseVolumeSlider);
  blurAfterClick(btnWheelClose, onCloseWheelModal);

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

  function syncSteerModeChip() {
    if (!startSteerModeEl) return;
    if (cachedGamepadConnected) {
      startSteerModeEl.textContent = cachedGamepadIsWheel ? 'WHEEL + PEDALS' : 'GAMEPAD READY';
    } else if (cachedGyroEnabled) {
      startSteerModeEl.textContent = 'GYRO + TOUCH';
    } else if (!cachedTouchControlsVisible) {
      startSteerModeEl.textContent = 'KEYBOARD';
    } else {
      startSteerModeEl.textContent = 'TOUCH + KEYS';
    }
  }

  function setTouchControlsDisplay(visible, isDesktopEnv) {
    cachedTouchControlsVisible = Boolean(visible);
    syncSteerModeChip();

    if (pauseState) {
      pauseState.textContent = isDesktopEnv ? 'ESC' : 'PAUSE';
    }
    if (btnPauseTouchToggle) {
      btnPauseTouchToggle.classList.toggle('enabled', cachedTouchControlsVisible);
      btnPauseTouchToggle.setAttribute('aria-pressed', String(cachedTouchControlsVisible));
      btnPauseTouchToggle.textContent = cachedTouchControlsVisible ? 'ON' : 'OFF';
    }
    if (btnStartTouchToggle) {
      btnStartTouchToggle.classList.toggle('enabled', cachedTouchControlsVisible);
      btnStartTouchToggle.setAttribute('aria-pressed', String(cachedTouchControlsVisible));
      const sp = btnStartTouchToggle.querySelector('span');
      if (sp) sp.textContent = cachedTouchControlsVisible ? 'TOUCH UI: ON' : 'TOUCH UI: OFF';
    }
  }

  function setFullscreenDisplay(isFullscreen) {
    if (btnPauseFullscreen) {
      btnPauseFullscreen.classList.toggle('enabled', Boolean(isFullscreen));
      btnPauseFullscreen.textContent = isFullscreen ? 'WINDOWED (F11)' : 'FULLSCREEN (F11)';
    }
  }

  const START_STEP_ORDER = ['car', 'settings', 'drive'];
  let activeStartStep = 'car';

  function setStartStep(stepName) {
    const idx = START_STEP_ORDER.indexOf(stepName);
    const nextStep = idx >= 0 ? stepName : 'car';
    const nextIdx = idx >= 0 ? idx : 0;
    activeStartStep = nextStep;

    for (let i = 0; i < startStepPanels.length; i++) {
      const p = startStepPanels[i];
      const active = p.getAttribute('data-step-panel') === nextStep;
      p.classList.toggle('active', active);
    }
    for (let i = 0; i < startStepTabs.length; i++) {
      const t = startStepTabs[i];
      const s = t.getAttribute('data-start-step');
      const sIdx = START_STEP_ORDER.indexOf(s);
      const isCur = s === nextStep;
      t.classList.toggle('active', isCur);
      t.classList.toggle('done', sIdx >= 0 && sIdx < nextIdx);
      if (isCur) t.setAttribute('aria-current', 'step');
      else t.removeAttribute('aria-current');
    }
  }

  for (let i = 0; i < startStepTabs.length; i++) {
    const tab = startStepTabs[i];
    tab.addEventListener('click', () => {
      setStartStep(tab.getAttribute('data-start-step'));
    });
  }
  if (btnStepToSettings) btnStepToSettings.addEventListener('click', () => setStartStep('settings'));
  if (btnStepBackCar) btnStepBackCar.addEventListener('click', () => setStartStep('car'));
  if (btnStepToDrive) btnStepToDrive.addEventListener('click', () => setStartStep('drive'));
  if (btnStepBackSettings) btnStepBackSettings.addEventListener('click', () => setStartStep('settings'));
  if (btnStepChangeCar) btnStepChangeCar.addEventListener('click', () => setStartStep('car'));

  function setSeatPanelOpen(open) {
    seatPanelOpen = Boolean(open);
    if (seatPanel) {
      seatPanel.classList.toggle('hidden', !seatPanelOpen);
      seatPanel.setAttribute('aria-hidden', String(!seatPanelOpen));
    }
    if (btnSeat) {
      btnSeat.classList.toggle('seat-open', seatPanelOpen);
      btnSeat.setAttribute('aria-expanded', String(seatPanelOpen));
    }
  }

  function isSeatPanelOpen() {
    return seatPanelOpen;
  }

  function setSeatDisplay(offset, carLabel) {
    const o = offset || { x: 0, y: 0, z: 0, pitchDeg: 0, fovOffset: 0 };
    cachedSeatOffset = {
      x: Number(o.x) || 0,
      y: Number(o.y) || 0,
      z: Number(o.z) || 0,
      pitchDeg: Number(o.pitchDeg) || 0,
      fovOffset: Number(o.fovOffset) || 0,
    };
    const cmY = Math.round(cachedSeatOffset.y * 1000) / 10;
    const cmZ = Math.round(cachedSeatOffset.z * 1000) / 10;
    const cmX = Math.round(cachedSeatOffset.x * 1000) / 10;
    const degP = Math.round(cachedSeatOffset.pitchDeg * 10) / 10;
    const degF = Math.round(cachedSeatOffset.fovOffset);
    const fmtCm = (v) => (v > 0 ? `+${v.toFixed(1)}` : v.toFixed(1));
    const fmtDeg = (v) => (v > 0 ? `+${v}°` : `${v}°`);

    if (seatSliderY) seatSliderY.value = String(cmY);
    if (seatSliderZ) seatSliderZ.value = String(cmZ);
    if (seatSliderX) seatSliderX.value = String(cmX);
    if (seatSliderPitch) seatSliderPitch.value = String(degP);
    if (seatSliderFov) seatSliderFov.value = String(degF);
    if (seatValY) seatValY.textContent = fmtCm(cmY);
    if (seatValZ) seatValZ.textContent = fmtCm(cmZ);
    if (seatValX) seatValX.textContent = fmtCm(cmX);
    if (seatValPitch) seatValPitch.textContent = fmtDeg(degP);
    if (seatValFov) seatValFov.textContent = fmtDeg(degF);
    if (seatCarTag && carLabel) seatCarTag.textContent = carLabel;

    const isCustom =
      Math.abs(cmY) > 0.05 ||
      Math.abs(cmZ) > 0.05 ||
      Math.abs(cmX) > 0.05 ||
      Math.abs(degP) > 0.05 ||
      Math.abs(degF) > 0.05;
    if (btnSeat) btnSeat.classList.toggle('seat-custom', isCustom);
  }

  function showMenu(bestScore) {
    setPauseModalOpen(false);
    setSeatPanelOpen(false);
    if (hudEl) {
      hudEl.classList.add('hidden');
      hudEl.setAttribute('aria-hidden', 'true');
    }
    if (overlayCrash) overlayCrash.classList.remove('visible');
    if (overlayStart) overlayStart.classList.add('visible');
    setStartStep('car');
    setBestScore(bestScore);
  }

  function showPlaying(bestScore) {
    setPauseModalOpen(false);
    if (overlayStart) overlayStart.classList.remove('visible');
    if (overlayCrash) overlayCrash.classList.remove('visible');
    if (hudEl) {
      hudEl.classList.remove('hidden');
      hudEl.setAttribute('aria-hidden', 'false');
    }
    lastZoneId = '';
    zoneBannerTimer = 0;
    if (zoneBannerEl) zoneBannerEl.classList.remove('visible');
    setBestScore(bestScore);
  }

  function setPauseModalOpen(open) {
    pauseModalOpen = Boolean(open);
    if (pauseModalOpen) setSeatPanelOpen(false);
    if (overlayPause) {
      overlayPause.classList.toggle('visible', pauseModalOpen);
      overlayPause.setAttribute('aria-hidden', String(!pauseModalOpen));
    }
  }

  function isPauseModalOpen() {
    return pauseModalOpen;
  }

  function setMultiplayerModalState(open, mode = 'create', opts = {}) {
    mpModalOpen = Boolean(open);
    if (mode) mpDialogMode = mode;

    if (overlayMp) {
      overlayMp.classList.toggle('visible', mpModalOpen);
      overlayMp.setAttribute('aria-hidden', String(!mpModalOpen));
    }
    if (!mpModalOpen) return;

    const isRoomView = mpDialogMode === 'room';
    if (mpViewConnect) mpViewConnect.classList.toggle('hidden', isRoomView);
    if (mpViewRoom) mpViewRoom.classList.toggle('hidden', !isRoomView);

    if (mpModalTitle) {
      mpModalTitle.textContent = isRoomView
        ? 'PRIVATE LOBBY'
        : mpDialogMode === 'join'
          ? 'JOIN PRIVATE ROOM'
          : 'CREATE PRIVATE ROOM';
    }
    if (mpCodeInputWrap) {
      mpCodeInputWrap.classList.toggle('hidden', mpDialogMode !== 'join');
    }
    if (btnMpSubmit) {
      btnMpSubmit.disabled = Boolean(opts.busy);
      const sp = btnMpSubmit.querySelector('span');
      if (sp) {
        sp.textContent = opts.busy
          ? 'CONNECTING...'
          : mpDialogMode === 'join'
            ? 'JOIN ROOM'
            : 'CREATE ROOM';
      }
    }
    if (opts.nickname !== undefined && mpNicknameInput) {
      mpNicknameInput.value = opts.nickname;
    }
    if (opts.clearCode && mpRoomCodeInput) {
      mpRoomCodeInput.value = '';
    }
    if (opts.feedback !== undefined) {
      setMultiplayerFeedback(opts.feedback, Boolean(opts.isError));
    }

    if (!isRoomView && !opts.busy) {
      setTimeout(() => {
        if (mpDialogMode === 'join' && mpRoomCodeInput) mpRoomCodeInput.focus();
        else if (mpNicknameInput) mpNicknameInput.focus();
      }, 30);
    }
  }

  function setMultiplayerFeedback(message, isError = false) {
    if (mpFeedback) {
      mpFeedback.textContent = message || '';
      mpFeedback.classList.toggle('error', Boolean(isError));
    }
    if (mpRoomFeedback) {
      mpRoomFeedback.textContent = message || '';
      mpRoomFeedback.classList.toggle('error', Boolean(isError));
    }
  }

  function setMultiplayerRoster(info) {
    const connected = Boolean(info && info.connected);
    const code = connected ? info.roomCode || '----' : '----';
    const players = connected && Array.isArray(info.players) ? info.players : [];
    const countStr = `${players.length}/8`;

    if (hudMpPill) hudMpPill.classList.toggle('hidden', !connected);
    if (hudMpCode) hudMpCode.textContent = code;
    if (hudMpCount) hudMpCount.textContent = countStr;

    if (pauseMpBar) pauseMpBar.classList.toggle('hidden', !connected);
    if (pauseMpCode) pauseMpCode.textContent = code;
    if (pauseMpCount) pauseMpCount.textContent = countStr;

    if (mpCodeDisplay) mpCodeDisplay.textContent = code;
    if (mpRosterCount) mpRosterCount.textContent = `${players.length} / 8`;

    if (mpRosterList) {
      mpRosterList.innerHTML = '';
      for (let i = 0; i < players.length; i++) {
        const p = players[i];
        const row = document.createElement('div');
        row.className = 'mp-roster-item';

        const dot = document.createElement('span');
        dot.className = 'mp-roster-dot';
        dot.style.background = p.color || '#38e8ff';
        dot.style.boxShadow = `0 0 8px ${p.color || '#38e8ff'}`;
        row.appendChild(dot);

        const nameEl = document.createElement('span');
        nameEl.textContent = p.name || 'RACER';
        row.appendChild(nameEl);

        if (p.isSelf) {
          const you = document.createElement('span');
          you.className = 'mp-you-tag';
          you.textContent = 'YOU';
          row.appendChild(you);
        }

        const carEl = document.createElement('span');
        carEl.className = 'mp-roster-car';
        const carLabels = {
          ateca: 'ATECA',
          r34: 'GT-R R34',
          m8: 'BMW M8',
          m4gt3: 'M4 GT3',
          supra: 'SUPRA MK4',
          r8: 'AUDI R8',
          amggt: 'AMG GT BS',
          m4csl: 'M4 CSL',
        };
        carEl.textContent = carLabels[p.carId] || String(p.carId || 'ateca').toUpperCase();
        row.appendChild(carEl);

        mpRosterList.appendChild(row);
      }
    }
  }

  function isMultiplayerModalOpen() {
    return mpModalOpen;
  }

  function formatMB(bytes) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function setUpdateModalOpen(open) {
    if (!open && updateInstalling) return;
    updateModalOpen = Boolean(open);
    if (overlayUpdate) {
      overlayUpdate.classList.toggle('visible', updateModalOpen);
      overlayUpdate.setAttribute('aria-hidden', String(!updateModalOpen));
    }
  }

  function isUpdateModalOpen() {
    return updateModalOpen;
  }

  function isUpdateInstalling() {
    return updateInstalling;
  }

  function setUpdateDisplay(state) {
    if (!state) return;
    const status = state.status || 'idle';
    const ver = state.version ? `v${state.version}` : 'NEW';
    const curVer = state.currentVersion ? `v${state.currentVersion}` : '';
    const hasUpdate =
      status === 'available' ||
      status === 'downloading' ||
      status === 'installing' ||
      (status === 'error' && Boolean(state.version));

    updateInstalling = status === 'installing';

    if (btnStartUpdate) {
      btnStartUpdate.classList.toggle('hidden', !hasUpdate);
    }
    if (startUpdateText && hasUpdate) {
      startUpdateText.textContent =
        status === 'downloading'
          ? `DOWNLOADING UPDATE ${ver} (${state.percent || 0}%)`
          : `UPDATE ${ver} AVAILABLE — CLICK TO INSTALL`;
    }
    if (btnHudUpdate) {
      btnHudUpdate.classList.toggle('hidden', !hasUpdate);
    }
    if (hudUpdateVer && hasUpdate) {
      hudUpdateVer.textContent = ver;
    }

    if (btnPauseUpdate) {
      btnPauseUpdate.classList.toggle('enabled', hasUpdate);
      if (status === 'checking') {
        btnPauseUpdate.textContent = 'CHECKING...';
      } else if (hasUpdate) {
        btnPauseUpdate.textContent = `UPDATE ${ver}`;
      } else {
        btnPauseUpdate.textContent = 'CHECK UPDATES';
      }
    }

    if (pauseUpdateStatus) {
      pauseUpdateStatus.classList.toggle('error', status === 'error');
      if (status === 'checking' || status === 'up-to-date' || status === 'error') {
        pauseUpdateStatus.textContent = state.message || '';
      } else if (status === 'available') {
        pauseUpdateStatus.textContent = `Redline ${ver} is ready to install.`;
      } else if (status === 'downloading') {
        pauseUpdateStatus.textContent = `Downloading ${ver}... ${state.percent || 0}%`;
      } else if (status === 'installing') {
        pauseUpdateStatus.textContent = state.message || 'Installing update...';
      } else {
        pauseUpdateStatus.textContent = '';
      }
    }

    // Sync update prompt modal contents
    const installSpan = btnUpdateInstall ? btnUpdateInstall.querySelector('span') : null;
    if (status === 'available') {
      if (updateBadge) updateBadge.textContent = 'SYSTEM UPDATE // NEW RELEASE';
      if (updateTitle) updateTitle.textContent = `UPDATE ${ver} READY`;
      if (updateDesc) {
        updateDesc.textContent = curVer
          ? `Redline ${ver} is available (you currently have ${curVer}). Press below to download, install, and relaunch automatically — your high scores and settings will be kept.`
          : `Redline ${ver} is available. Press below to download, install, and relaunch automatically.`;
      }
      if (updateProgressWrap) updateProgressWrap.classList.add('hidden');
      if (btnUpdateInstall) btnUpdateInstall.disabled = false;
      if (installSpan) installSpan.textContent = 'UPDATE & INSTALL NOW';
      if (btnUpdateLater) btnUpdateLater.classList.remove('hidden');
    } else if (status === 'downloading') {
      const pct = Math.max(0, Math.min(100, Math.round(state.percent || 0)));
      if (updateBadge) updateBadge.textContent = 'SYSTEM UPDATE // DOWNLOADING';
      if (updateTitle) updateTitle.textContent = `UPDATING TO ${ver}`;
      if (updateDesc) {
        updateDesc.textContent = 'Downloading update package... Redline will install and restart automatically once complete.';
      }
      if (updateProgressWrap) updateProgressWrap.classList.remove('hidden');
      if (updateProgressPct) updateProgressPct.textContent = `${pct}%`;
      if (updateProgressFill) updateProgressFill.style.transform = `scaleX(${(pct / 100).toFixed(3)})`;
      if (updateProgressMeta) {
        if (state.total > 0) {
          const speedStr = state.bytesPerSecond > 0 ? ` • ${formatMB(state.bytesPerSecond)}/s` : '';
          updateProgressMeta.textContent = `${formatMB(state.transferred || 0)} / ${formatMB(state.total)}${speedStr}`;
        } else {
          updateProgressMeta.textContent = 'Connecting to GitHub Releases...';
        }
      }
      if (btnUpdateInstall) btnUpdateInstall.disabled = true;
      if (installSpan) installSpan.textContent = 'DOWNLOADING...';
      if (btnUpdateLater) btnUpdateLater.classList.remove('hidden');
    } else if (status === 'installing') {
      if (updateBadge) updateBadge.textContent = 'SYSTEM UPDATE // INSTALLING';
      if (updateTitle) updateTitle.textContent = 'INSTALLING UPDATE';
      if (updateDesc) {
        updateDesc.textContent = state.message || `Installing Redline ${ver} and restarting automatically...`;
      }
      if (updateProgressWrap) updateProgressWrap.classList.remove('hidden');
      if (updateProgressPct) updateProgressPct.textContent = '100%';
      if (updateProgressFill) updateProgressFill.style.transform = 'scaleX(1)';
      if (updateProgressMeta) updateProgressMeta.textContent = 'Applying update...';
      if (btnUpdateInstall) btnUpdateInstall.disabled = true;
      if (installSpan) installSpan.textContent = 'RESTARTING...';
      if (btnUpdateLater) btnUpdateLater.classList.add('hidden');
    } else if (status === 'error' && state.version) {
      if (updateBadge) updateBadge.textContent = 'SYSTEM UPDATE // ERROR';
      if (updateTitle) updateTitle.textContent = 'UPDATE INTERRUPTED';
      if (updateDesc) {
        updateDesc.textContent = state.message || 'Download failed. Check your internet connection and try again.';
      }
      if (updateProgressWrap) updateProgressWrap.classList.add('hidden');
      if (btnUpdateInstall) btnUpdateInstall.disabled = false;
      if (installSpan) installSpan.textContent = 'RETRY UPDATE';
      if (btnUpdateLater) btnUpdateLater.classList.remove('hidden');
    }
  }

  function showCrashSummary(summary) {
    setSeatPanelOpen(false);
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

  const UNLOCKED_CAR_SPECS = {
    ateca: '2.0L TSI TURBO • 7-DSG • 256 KM/H',
    r34: 'RB26DETT TWIN-TURBO • 6-MT • 326 KM/H',
    m8: '4.4L TWIN-TURBO V8 • 8-AT • 360 KM/H',
    m4gt3: 'P58 RACE I6 • 6-SEQ XTRAC • 396 KM/H',
    supra: '2JZ-GTE SINGLE TURBO • 6-MT • 425 KM/H',
    r8: '5.2L FSI V10 • 7-DCT • 460 KM/H',
    amggt: '4.0L FLAT-PLANE TT V8 • 7-DCT • 475 KM/H',
    m4csl: 'SECRET HYPER-SPEC S58 • 8-AT • 500 KM/H',
  };

  function setCarUnlocks(bestScore, presets, cheats = {}) {
    const scoreVal = Math.floor(bestScore || 0);
    for (let i = 0; i < carCards.length; i++) {
      const card = carCards[i];
      const id = card.getAttribute('data-car');
      const preset = presets && presets[id];
      const isSecret = Boolean(preset && preset.secretCheat);
      const req = preset ? preset.unlockScore || 0 : 0;
      const unlocked = Boolean(cheats.allCars) || (isSecret ? Boolean(cheats[id]) : scoreVal >= req);
      card.classList.toggle('locked', !unlocked);

      const lockTag = card.querySelector(`[data-lock-tag="${id}"]`);
      if (lockTag) {
        lockTag.classList.toggle('hidden', unlocked);
      }
      const specEl = card.querySelector(`[data-car-spec="${id}"]`);
      if (specEl) {
        if (unlocked) {
          specEl.textContent = UNLOCKED_CAR_SPECS[id] || '';
        } else if (isSecret) {
          specEl.textContent = 'CHEAT CODE REQUIRED • 500 KM/H';
        } else {
          specEl.textContent = `UNLOCK AT ${req.toLocaleString()} SCORE`;
        }
      }
    }
  }

  function setGarageFeedback(message, isSuccess = false) {
    if (garageFeedbackEl) {
      garageFeedbackEl.textContent = message || '';
      garageFeedbackEl.classList.toggle('success', Boolean(isSuccess));
    }
  }

  function pushCrashFeed(info) {
    if (!crashFeedEl || !info || !info.name) return;
    const item = document.createElement('div');
    item.className = 'mp-crash-item';
    if (info.color) {
      item.style.borderLeftColor = info.color;
    }

    const nameSpan = document.createElement('span');
    nameSpan.className = 'mp-crash-name';
    nameSpan.textContent = String(info.name).toUpperCase();
    if (info.color) nameSpan.style.color = info.color;

    const verbSpan = document.createElement('span');
    verbSpan.className = 'mp-crash-verb';
    verbSpan.textContent = 'CRASHED!';

    item.appendChild(nameSpan);
    item.appendChild(verbSpan);
    crashFeedEl.appendChild(item);

    // Keep at most 4 stacked crash alerts in the top-left feed
    while (crashFeedEl.children.length > 4) {
      crashFeedEl.removeChild(crashFeedEl.firstChild);
    }

    setTimeout(() => {
      item.classList.add('fading');
      setTimeout(() => {
        if (item.parentNode === crashFeedEl) {
          crashFeedEl.removeChild(item);
        }
      }, 360);
    }, 4800);
  }

  function clearCrashFeed() {
    if (crashFeedEl) crashFeedEl.innerHTML = '';
  }

  function clearFriendDistances() {
    if (lastFriendCount === 0) return;
    lastFriendCount = 0;
    lastFriendUpdateMs = 0;
    if (friendDistEl) friendDistEl.classList.add('hidden');
    for (let i = 0; i < friendChips.length; i++) {
      const c = friendChips[i];
      if (c.visible) {
        c.visible = false;
        c.el.classList.add('hidden');
      }
    }
  }

  function updateFriendDistances(localDist, remotePlayersMap, selfSessionId, nowMs) {
    if (!friendDistEl || friendChips.length === 0) return;
    if (!remotePlayersMap || !selfSessionId || remotePlayersMap.size <= 1) {
      if (lastFriendCount !== 0) clearFriendDistances();
      return;
    }

    const remoteCount = remotePlayersMap.size - 1;
    if (remoteCount === lastFriendCount && nowMs - lastFriendUpdateMs < 65) {
      return;
    }
    lastFriendUpdateMs = nowMs;
    lastFriendCount = remoteCount;

    friendScratch.length = 0;
    remotePlayersMap.forEach((p, sid) => {
      if (sid === selfSessionId) return;
      const ageSec = Math.min(0.25, Math.max(0, (nowMs - (p.receivedAt || nowMs)) * 0.001));
      const estZ = (Number(p.z) || 0) + (Number(p.speed) || 0) * ageSec;
      const delta = estZ - localDist; // positive = friend is ahead, negative = friend is behind
      friendScratch.push({
        name: p.name || 'RACER',
        color: p.color || '#38e8ff',
        delta,
        absDelta: Math.abs(delta),
      });
    });

    if (friendScratch.length === 0) {
      clearFriendDistances();
      return;
    }

    // Closest friend first for instant spatial awareness
    friendScratch.sort((a, b) => a.absDelta - b.absDelta);
    friendDistEl.classList.remove('hidden');

    const count = Math.min(friendScratch.length, friendChips.length);
    for (let i = 0; i < friendChips.length; i++) {
      const chip = friendChips[i];
      if (i >= count) {
        if (chip.visible) {
          chip.visible = false;
          chip.el.classList.add('hidden');
        }
        continue;
      }

      const f = friendScratch[i];
      if (!chip.visible) {
        chip.visible = true;
        chip.el.classList.remove('hidden');
      }
      if (chip.lastColor !== f.color) {
        chip.lastColor = f.color;
        chip.dot.style.background = f.color;
        chip.dot.style.boxShadow = `0 0 8px ${f.color}`;
      }
      if (chip.lastName !== f.name) {
        chip.lastName = f.name;
        chip.nameEl.textContent = f.name;
      }

      const absM = f.absDelta;
      const distStr =
        absM >= 10000
          ? `${(absM / 1000).toFixed(1)} KM`
          : absM >= 1000
            ? `${(absM / 1000).toFixed(2)} KM`
            : `${Math.round(absM)}M`;
      let valText;
      let dirClass;
      if (absM < 4) {
        valText = absM < 1 ? '\u25C6 EVEN' : `\u25C6 ${Math.round(absM)}M`;
        dirClass = 'is-even';
      } else if (f.delta > 0) {
        valText = `\u25B2 ${distStr}`;
        dirClass = 'is-ahead';
      } else {
        valText = `\u25BC ${distStr}`;
        dirClass = 'is-behind';
      }

      if (chip.lastVal !== valText) {
        chip.lastVal = valText;
        chip.valEl.textContent = valText;
      }
      if (chip.lastDir !== dirClass) {
        if (chip.lastDir) chip.valEl.classList.remove(chip.lastDir);
        chip.valEl.classList.add(dirClass);
        chip.lastDir = dirClass;
      }
    }
  }

  function setRearViewDisplay(active) {
    const isOn = Boolean(active);
    if (isOn === lastRearViewActive) return;
    lastRearViewActive = isOn;
    if (rearBadgeEl) {
      rearBadgeEl.classList.toggle('hidden', !isOn);
      rearBadgeEl.setAttribute('aria-hidden', String(!isOn));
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

  function setEnvironmentDisplay(envMode, opts = {}) {
    const active = envMode === 'day' || envMode === 'rain' ? envMode : 'night';
    const lockedByHost = Boolean(opts.lockedByHost);
    const isOnlineHost = Boolean(opts.isOnlineHost);

    for (let i = 0; i < envButtons.length; i++) {
      const btn = envButtons[i];
      const scope = btn.getAttribute('data-env-scope') || 'session';
      const isSelected = btn.getAttribute('data-env') === active;
      btn.classList.toggle('active', isSelected);
      btn.setAttribute('aria-pressed', String(isSelected));
      btn.disabled = scope === 'session' && lockedByHost;
    }

    if (summaryEnvNameEl) {
      summaryEnvNameEl.textContent = active.toUpperCase();
    }
    if (mpEnvRole) {
      mpEnvRole.textContent = lockedByHost ? 'SET BY HOST' : 'HOST CONTROLS';
      mpEnvRole.classList.toggle('locked', lockedByHost);
    }
    if (pauseEnvSub) {
      if (lockedByHost) {
        pauseEnvSub.textContent = `Controlled by room host (${active.toUpperCase()})`;
      } else if (isOnlineHost) {
        pauseEnvSub.textContent = 'Host controls room weather for all players';
      } else {
        pauseEnvSub.textContent = 'Choose Night, Day, or Rain highway';
      }
    }
  }

  function setCarDisplay(preset) {
    if (!preset) return;
    const carClasses = ['ateca', 'r34', 'm8', 'm4gt3', 'supra', 'r8', 'amggt', 'm4csl'];
    if (carState) carState.textContent = preset.shortName;
    if (btnCar) {
      for (let i = 0; i < carClasses.length; i++) {
        const c = carClasses[i];
        btnCar.classList.toggle(`car-${c}-pill`, preset.id === c);
      }
    }
    if (startBrandBadge) startBrandBadge.textContent = preset.badge;
    if (summaryCarNameEl) summaryCarNameEl.textContent = preset.name.toUpperCase();
    if (tachBadgeEl) {
      tachBadgeEl.textContent = preset.tachBadge;
      for (let i = 0; i < carClasses.length; i++) {
        const c = carClasses[i];
        tachBadgeEl.classList.toggle(`${c}-accent`, preset.id === c);
      }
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

    if (pauseVolumeSlider) {
      pauseVolumeSlider.value = String(pct);
      pauseVolumeSlider.style.setProperty('--vol-pct', pctStr);
    }
    if (pauseVolumeVal) pauseVolumeVal.textContent = pctStr;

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
    nearMissEl.classList.remove('tier-max', 'tier-high', 'tier-unlock', 'show');
    if (tier === 3) nearMissEl.classList.add('tier-max');
    else if (tier === 2) nearMissEl.classList.add('tier-high');
    nearMissEl.classList.add('show');
    toastTimer = 1.45;

    triggerFlash('nearmiss', 0.14);
  }

  function triggerUnlockToast(carName) {
    if (!nearMissEl) return;
    nearMissEl.textContent = `CAR UNLOCKED: ${String(carName || '').toUpperCase()}!`;
    nearMissEl.classList.remove('tier-max', 'tier-high', 'tier-unlock', 'show');
    nearMissEl.classList.add('tier-unlock', 'show');
    toastTimer = 3.2;
    triggerFlash('nearmiss', 0.24);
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
        const vigStep = Math.round((0.55 + Math.min(0.4, Math.max(0, (spd - 130) / 360))) * 20);
        if (vigStep !== lastVigStep) {
          lastVigStep = vigStep;
          fxVignette.style.opacity = (vigStep * 0.05).toFixed(2);
        }
      }
    }

    if (physicsState.gear !== lastGear) {
      lastGear = physicsState.gear;
      const isRev = lastGear === 0;
      if (gearEl) gearEl.textContent = isRev ? 'R' : String(lastGear);
      if (gearBoxEl) gearBoxEl.classList.toggle('reverse', isRev);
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

    // Update Egyptian Expressway Zone Pill & District Transition Banner
    const curZoneId = physicsState.zoneId || 'cairo';
    if (curZoneId !== lastZoneId) {
      const prevZone = lastZoneId;
      lastZoneId = curZoneId;
      const z = getZoneAt(physicsState.distance || 0);
      if (zoneNameEl) zoneNameEl.textContent = z.name;
      if (zoneArEl) zoneArEl.textContent = z.arabic;
      if (zoneDotEl) {
        zoneDotEl.style.background = z.accent;
        zoneDotEl.style.boxShadow = `0 0 8px ${z.accent}`;
      }
      if (prevZone && zoneBannerEl) {
        if (zoneBannerTitleEl) zoneBannerTitleEl.textContent = `${z.name}  •  ${z.arabic}`;
        if (zoneBannerSubEl) zoneBannerSubEl.textContent = z.subtitle;
        zoneBannerEl.style.borderColor = z.accent;
        zoneBannerEl.classList.add('visible');
        zoneBannerTimer = 2.8;
      }
    }
    if (zoneBannerTimer > 0) {
      zoneBannerTimer -= dt;
      if (zoneBannerTimer <= 0 && zoneBannerEl) {
        zoneBannerEl.classList.remove('visible');
      }
    }
  }

  return {
    showMenu,
    showPlaying,
    showCrashSummary,
    setPauseModalOpen,
    isPauseModalOpen,
    setSeatPanelOpen,
    isSeatPanelOpen,
    setSeatDisplay,
    setMultiplayerModalState,
    setMultiplayerFeedback,
    setMultiplayerRoster,
    isMultiplayerModalOpen,
    setUpdateModalOpen,
    isUpdateModalOpen,
    isUpdateInstalling,
    setUpdateDisplay,
    setTouchControlsDisplay,
    setFullscreenDisplay,
    setWheelModalOpen,
    isWheelModalOpen,
    setCarUnlocks,
    setGarageFeedback,
    pushCrashFeed,
    clearCrashFeed,
    updateFriendDistances,
    clearFriendDistances,
    setRearViewDisplay,
    setGamepadDisplay,
    syncWheelConfigUI,
    updateWheelMonitor,
    setBestScore,
    setCarDisplay,
    setEnvironmentDisplay,
    setBeamDisplay,
    setTCSDisplay,
    setPDKDisplay,
    setCameraDisplay,
    setGyroDisplay,
    setMuteDisplay,
    setVolumeDisplay,
    triggerNearMissToast,
    triggerUnlockToast,
    triggerFlash,
    update,
  };
}
