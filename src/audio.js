// Dual-Engine Procedural Web Audio Synth:
// 1. 'gt3rs' — 992 Porsche 911 GT3 RS 4.0L NA Flat-Six (9,000 RPM) + 7-Speed PDK
// 2. 'svj'   — Lamborghini Aventador SVJ 6.5L NA V12 w/ Gintani F1 Exhaust (8,700 RPM) + 7-Speed ISR
// Unlocked safely on first user gesture; zero per-frame node allocations.

export function createAudio(initialCarId = 'gt3rs') {
  let ctx = null;
  let unlocked = false;
  let muted = false;
  let carId = initialCarId === 'svj' ? 'svj' : 'gt3rs';

  // Persistent engine & cabin DSP nodes
  let masterGain = null;
  let cutGain = null; // Ignition-cut gate (42ms PDK snap vs 82ms ISR single-clutch slam + rev-limiter)
  let engineBusGain = null;
  let engineLowpass = null;
  let formantBoxer = null;
  let formantMid = null;
  let formantTitanium = null;

  // Pre-built custom PeriodicWaves for both cars (swapped cleanly on setCar)
  let gt3BoxerWave = null;
  let gt3ScreamWave = null;
  let svjV12BodyWave = null;
  let svjGintaniF1Wave = null;

  // Phase-locked oscillators
  let oscBankL = null;
  let oscBankR = null;
  let oscHighOrder = null; // GT3 VarioCam scream OR SVJ Gintani F1 equal-length X-pipe scream!
  let oscSubPulse = null;
  let oscTransaxle = null;

  // Firing-rate AM-modulated exhaust gas pulse texture
  let oscPulseLfo = null;
  let pulseModDepth = null;
  let pulseFilter = null;
  let pulseGain = null;

  // Dynamic harmonic crossfade gains
  let gainBankL = null;
  let gainBankR = null;
  let gainHighOrder = null;
  let gainSubPulse = null;
  let gainTransaxle = null;

  // Noise buses (ITB/V12 intake + tire screech + aero wind)
  let noiseBuffer = null;
  let itbFilter = null;
  let itbGain = null;
  let screechFilter = null;
  let screechGain = null;
  let windFilter = null;
  let windGain = null;

  let lastScrapeTime = 0;
  let lastOverrunTime = 0;
  let shiftCutUntil = 0;

  // ---- Porsche 911 GT3 RS Flat-Six Wavetables (base = 1.5x crank: h2=3x, h3=4.5x, h4=6x, h6=9x) ----
  function createBoxerBodyWave(audioCtx) {
    const size = 16;
    const real = new Float32Array(size);
    const imag = new Float32Array(size);
    imag[1] = 0.24; // 1.5x boxer thrum
    imag[2] = 1.0;  // 3.0x primary firing fundamental
    imag[3] = 0.34; // 4.5x Porsche flat-6 metallic rasp
    imag[4] = 0.78; // 6.0x signature flat-6 howl
    imag[5] = 0.16;
    imag[6] = 0.42; // 9.0x race exhaust upper harmonic
    imag[7] = 0.08;
    imag[8] = 0.24; // 12.0x titanium shimmer
    imag[10] = 0.12;
    imag[12] = 0.08;
    real[3] = 0.14;
    real[4] = -0.18;
    real[6] = 0.16;
    return audioCtx.createPeriodicWave(real, imag, { disableNormalization: false });
  }

  function createGT3ScreamWave(audioCtx) {
    const size = 18;
    const real = new Float32Array(size);
    const imag = new Float32Array(size);
    imag[2] = 0.45;
    imag[3] = 0.38;
    imag[4] = 1.0;  // 6.0x howling banshee core
    imag[5] = 0.22;
    imag[6] = 0.88; // 9.0x soaring 9,000 RPM scream
    imag[8] = 0.56; // 12.0x center-exit titanium shriek
    imag[9] = 0.14;
    imag[10] = 0.3;
    imag[12] = 0.2;
    imag[14] = 0.11;
    real[4] = 0.22;
    real[6] = -0.25;
    real[8] = 0.18;
    return audioCtx.createPeriodicWave(real, imag, { disableNormalization: false });
  }

  // ---- Lamborghini Aventador SVJ 6.5L NA V12 + Gintani F1 Exhaust Wavetables ----
  // Base = 3.0x crank (50 Hz -> 435 Hz):
  // h1 = 3.0x (deep 6-cyl bank undertone), h2 = 6.0x (pure V12 primary firing: 100 -> 870 Hz!),
  // h3 = 9.0x (subtle header harmonic), h4 = 12.0x (Gintani equal-length X-pipe F1 scream: 200 -> 1,740 Hz!),
  // h6 = 18.0x (glass-shattering Inconel F1 shriek: 300 -> 2,610 Hz!)
  function createV12GintaniBodyWave(audioCtx) {
    const size = 16;
    const real = new Float32Array(size);
    const imag = new Float32Array(size);
    imag[1] = 0.32; // 3.0x deep 6.5L V12 bank thunder
    imag[2] = 1.0;  // 6.0x dominant pure V12 primary wail
    imag[3] = 0.14; // clean (minimal muddy odd rasp -> smooth operatic V12!)
    imag[4] = 0.88; // 12.0x iconic Gintani equal-length X-pipe F1 ring!
    imag[5] = 0.08;
    imag[6] = 0.54; // 18.0x F1 trumpet shriek
    imag[8] = 0.26; // 24.0x high Inconel sheen
    imag[10] = 0.1;
    real[2] = 0.16;
    real[4] = -0.24;
    real[6] = 0.2;
    return audioCtx.createPeriodicWave(real, imag, { disableNormalization: false });
  }

  function createV12GintaniF1Wave(audioCtx) {
    const size = 18;
    const real = new Float32Array(size);
    const imag = new Float32Array(size);
    imag[2] = 0.68; // 6.0x piercing F1 fundamental (up to 870 Hz!)
    imag[3] = 0.12;
    imag[4] = 1.0;  // 12.0x MASSIVE Gintani F1 scream (up to 1,740 Hz!)
    imag[6] = 0.92; // 18.0x ripping Formula 1 Inconel wail (up to 2,610 Hz!)
    imag[8] = 0.58; // 24.0x razor metallic air!
    imag[10] = 0.26;
    imag[12] = 0.14;
    real[2] = -0.15;
    real[4] = 0.28;
    real[6] = -0.26;
    real[8] = 0.18;
    return audioCtx.createPeriodicWave(real, imag, { disableNormalization: false });
  }

  function makeAsymmetricExhaustCurve() {
    const samples = 512;
    const curve = new Float32Array(samples);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      const shaped = Math.tanh(x * 2.8 + 0.26 * x * x) - Math.tanh(0.26 * x * x) * 0.18;
      curve[i] = shaped * 0.92;
    }
    return curve;
  }

  function createNoiseBuffer(audioCtx) {
    const length = audioCtx.sampleRate * 2;
    const buffer = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.48) * 0.9));
    }
    return buffer;
  }

  function applyCarWaves() {
    if (!unlocked || !oscBankL || !oscBankR || !oscHighOrder) return;
    if (typeof oscBankL.setPeriodicWave !== 'function') return;

    if (carId === 'svj' && svjV12BodyWave && svjGintaniF1Wave) {
      oscBankL.setPeriodicWave(svjV12BodyWave);
      oscBankR.setPeriodicWave(svjV12BodyWave);
      oscHighOrder.setPeriodicWave(svjGintaniF1Wave);
    } else if (gt3BoxerWave && gt3ScreamWave) {
      oscBankL.setPeriodicWave(gt3BoxerWave);
      oscBankR.setPeriodicWave(gt3BoxerWave);
      oscHighOrder.setPeriodicWave(gt3ScreamWave);
    }
  }

  function setCar(nextCarId) {
    carId = nextCarId === 'svj' ? 'svj' : 'gt3rs';
    applyCarWaves();
  }

  function unlock() {
    if (unlocked && ctx) {
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    try {
      ctx = new AudioCtx();
    } catch {
      return;
    }

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -11;
    compressor.knee.value = 14;
    compressor.ratio.value = 7;
    compressor.attack.value = 0.002;
    compressor.release.value = 0.11;

    masterGain = ctx.createGain();
    masterGain.gain.value = muted ? 0 : 0.86;
    masterGain.connect(compressor);
    compressor.connect(ctx.destination);

    // ---- Master Exhaust & Header Resonance Chain ----
    const exhaustShaper = ctx.createWaveShaper();
    exhaustShaper.curve = makeAsymmetricExhaustCurve();
    exhaustShaper.oversample = '2x';

    formantBoxer = ctx.createBiquadFilter();
    formantBoxer.type = 'peaking';
    formantBoxer.frequency.value = 260;
    formantBoxer.Q.value = 1.6;
    formantBoxer.gain.value = 4.5;

    formantMid = ctx.createBiquadFilter();
    formantMid.type = 'peaking';
    formantMid.frequency.value = 760;
    formantMid.Q.value = 2.5;
    formantMid.gain.value = 6.0;

    formantTitanium = ctx.createBiquadFilter();
    formantTitanium.type = 'peaking';
    formantTitanium.frequency.value = 1850;
    formantTitanium.Q.value = 3.0;
    formantTitanium.gain.value = 6.8;

    engineLowpass = ctx.createBiquadFilter();
    engineLowpass.type = 'lowpass';
    engineLowpass.frequency.value = 640;
    engineLowpass.Q.value = 1.4;

    cutGain = ctx.createGain();
    cutGain.gain.value = 1.0;

    engineBusGain = ctx.createGain();
    engineBusGain.gain.value = 0.001;

    exhaustShaper.connect(formantBoxer);
    formantBoxer.connect(formantMid);
    formantMid.connect(formantTitanium);
    formantTitanium.connect(engineLowpass);
    engineLowpass.connect(cutGain);
    cutGain.connect(engineBusGain);
    engineBusGain.connect(masterGain);

    // Build custom PeriodicWaves for BOTH Porsche GT3 RS & Lamborghini SVJ Gintani
    if (typeof ctx.createPeriodicWave === 'function') {
      gt3BoxerWave = createBoxerBodyWave(ctx);
      gt3ScreamWave = createGT3ScreamWave(ctx);
      svjV12BodyWave = createV12GintaniBodyWave(ctx);
      svjGintaniF1Wave = createV12GintaniF1Wave(ctx);
    }

    oscBankL = ctx.createOscillator();
    oscBankL.type = 'sawtooth';
    oscBankL.frequency.value = 25;
    gainBankL = ctx.createGain();
    gainBankL.gain.value = 0.56;
    oscBankL.connect(gainBankL);
    gainBankL.connect(exhaustShaper);

    oscBankR = ctx.createOscillator();
    oscBankR.type = 'sawtooth';
    oscBankR.frequency.value = 25.12;
    gainBankR = ctx.createGain();
    gainBankR.gain.value = 0.48;
    oscBankR.connect(gainBankR);
    gainBankR.connect(exhaustShaper);

    oscHighOrder = ctx.createOscillator();
    oscHighOrder.type = 'sawtooth';
    oscHighOrder.frequency.value = 25;
    gainHighOrder = ctx.createGain();
    gainHighOrder.gain.value = 0.06;
    oscHighOrder.connect(gainHighOrder);
    gainHighOrder.connect(exhaustShaper);

    oscSubPulse = ctx.createOscillator();
    oscSubPulse.type = 'triangle';
    oscSubPulse.frequency.value = 50;
    gainSubPulse = ctx.createGain();
    gainSubPulse.gain.value = 0.34;
    oscSubPulse.connect(gainSubPulse);
    gainSubPulse.connect(engineLowpass);

    oscTransaxle = ctx.createOscillator();
    oscTransaxle.type = 'sine';
    oscTransaxle.frequency.value = 720;
    gainTransaxle = ctx.createGain();
    gainTransaxle.gain.value = 0.0;
    oscTransaxle.connect(gainTransaxle);
    gainTransaxle.connect(masterGain);

    oscBankL.start();
    oscBankR.start();
    oscHighOrder.start();
    oscSubPulse.start();
    oscTransaxle.start();

    noiseBuffer = createNoiseBuffer(ctx);

    // Firing-rate AM-modulated exhaust gas pulse texture
    const pulseSrc = ctx.createBufferSource();
    pulseSrc.buffer = noiseBuffer;
    pulseSrc.loop = true;

    pulseFilter = ctx.createBiquadFilter();
    pulseFilter.type = 'bandpass';
    pulseFilter.frequency.value = 720;
    pulseFilter.Q.value = 1.9;

    pulseGain = ctx.createGain();
    pulseGain.gain.value = 0.0;

    oscPulseLfo = ctx.createOscillator();
    oscPulseLfo.type = 'sine';
    oscPulseLfo.frequency.value = 50;
    pulseModDepth = ctx.createGain();
    pulseModDepth.gain.value = 0.05;
    oscPulseLfo.connect(pulseModDepth);
    pulseModDepth.connect(pulseGain.gain);
    oscPulseLfo.start();

    pulseSrc.connect(pulseFilter);
    pulseFilter.connect(pulseGain);
    pulseGain.connect(cutGain);
    pulseSrc.start();

    // Intake air roar (ITB on GT3 RS / massive dual V12 plenums on SVJ)
    const itbSrc = ctx.createBufferSource();
    itbSrc.buffer = noiseBuffer;
    itbSrc.loop = true;

    itbFilter = ctx.createBiquadFilter();
    itbFilter.type = 'bandpass';
    itbFilter.frequency.value = 960;
    itbFilter.Q.value = 2.4;

    itbGain = ctx.createGain();
    itbGain.gain.value = 0;

    itbSrc.connect(itbFilter);
    itbFilter.connect(itbGain);
    itbGain.connect(cutGain);
    itbSrc.start();

    // Tire screech bus
    const screechSrc = ctx.createBufferSource();
    screechSrc.buffer = noiseBuffer;
    screechSrc.loop = true;

    screechFilter = ctx.createBiquadFilter();
    screechFilter.type = 'bandpass';
    screechFilter.frequency.value = 1350;
    screechFilter.Q.value = 6.2;

    screechGain = ctx.createGain();
    screechGain.gain.value = 0;

    screechSrc.connect(screechFilter);
    screechFilter.connect(screechGain);
    screechGain.connect(masterGain);
    screechSrc.start();

    // Aero wind bus
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuffer;
    windSrc.loop = true;

    windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 520;
    windFilter.Q.value = 0.9;

    windGain = ctx.createGain();
    windGain.gain.value = 0;

    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(masterGain);
    windSrc.start();

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    unlocked = true;
    applyCarWaves();
  }

  function setMuted(isMuted) {
    muted = Boolean(isMuted);
    if (ctx && masterGain) {
      masterGain.gain.setTargetAtTime(muted ? 0 : 0.86, ctx.currentTime, 0.04);
    }
  }

  function toggleMute() {
    setMuted(!muted);
    return muted;
  }

  function setBackgroundPaused(isHidden) {
    if (!ctx) return;
    if (isHidden) {
      ctx.suspend().catch(() => {});
    } else if (unlocked) {
      ctx.resume().catch(() => {});
    }
  }

  function update(physicsState, isPlaying) {
    if (!unlocked || !ctx || ctx.state !== 'running') return;

    // Auto-sync if physics switched car
    if (physicsState.carId && physicsState.carId !== carId) {
      setCar(physicsState.carId);
    }

    const now = ctx.currentTime;
    const isSVJ = carId === 'svj';
    const rpmVal = physicsState.rpmValue || 1000 + physicsState.rpm * (isSVJ ? 7700 : 8000);
    const rpmNorm = physicsState.rpm;
    const blipMax = isSVJ ? 0.18 : 0.13;
    const blipBoost = physicsState.blipTimer > 0 ? Math.min(1, physicsState.blipTimer / blipMax) : 0;
    const load = Math.max(physicsState.throttle, blipBoost);
    const speed = physicsState.speed;
    const modeScale = isPlaying ? 1.0 : 0.25;

    const fCrank = rpmVal / 60;

    if (isSVJ) {
      // ---- LAMBORGHINI AVENTADOR SVJ 6.5L V12 + GINTANI F1 EXHAUST ----
      // Base = 3.0x crank (50 -> 435 Hz): h2 = 6x V12 primary (100 -> 870 Hz), h4 = 12x Gintani F1 (200 -> 1,740 Hz)!
      const fBase = fCrank * 3.0;
      const f6th = fCrank * 6.0; // Exact 12-cylinder firing frequency (100 -> 870 Hz)

      oscBankL.frequency.setTargetAtTime(fBase, now, 0.013);
      oscBankR.frequency.setTargetAtTime(fBase * 1.0036, now, 0.013); // tight smooth V12 dual-bank resonance
      oscHighOrder.frequency.setTargetAtTime(fBase * 0.999, now, 0.012);
      oscSubPulse.frequency.setTargetAtTime(fBase, now, 0.016); // deep 3rd-order 6.5L V12 chest thunder
      oscPulseLfo.frequency.setTargetAtTime(Math.min(480, f6th * 0.5), now, 0.015);

      // Gintani F1 equal-length X-pipe scream opens early (~3,800 RPM) and goes FULL F1 above 5,200 RPM!
      const f1Stage1 = Math.max(0, Math.min(1, (rpmVal - 3600) / 2000));
      const f1Scream = Math.max(0, Math.min(1, (rpmVal - 5000) / 3400));

      gainBankL.gain.setTargetAtTime(0.54 - f1Scream * 0.16, now, 0.022);
      gainBankR.gain.setTargetAtTime(0.46 + f1Stage1 * 0.06 - f1Scream * 0.12, now, 0.022);
      gainHighOrder.gain.setTargetAtTime(0.14 + f1Stage1 * 0.28 + f1Scream * (0.58 + load * 0.32), now, 0.018);
      gainSubPulse.gain.setTargetAtTime(0.42 - f1Scream * 0.24, now, 0.028);

      // Piercing Gintani Inconel F1 resonant formants (higher & brighter than Porsche!)
      formantBoxer.frequency.setTargetAtTime(220 + rpmNorm * 160, now, 0.03);
      formantBoxer.gain.setTargetAtTime(5.5 - f1Scream * 3.0, now, 0.03);
      formantMid.frequency.setTargetAtTime(920 + rpmNorm * 780, now, 0.025);
      formantMid.gain.setTargetAtTime(6.8 + f1Stage1 * 2.5, now, 0.025);
      formantTitanium.frequency.setTargetAtTime(2050 + rpmNorm * 1450, now, 0.025);
      formantTitanium.gain.setTargetAtTime(5.5 + f1Stage1 * 4.0 + f1Scream * 4.5, now, 0.025);

      const cutoff = 720 + rpmNorm * 3800 + load * 2600 + f1Scream * 2400;
      engineLowpass.frequency.setTargetAtTime(cutoff, now, 0.018);

      // Gintani open-pipe exhaust turbulence rip
      pulseFilter.frequency.setTargetAtTime(680 + rpmNorm * 2100 + load * 680, now, 0.02);
      const pulseAmt = physicsState.crashed
        ? 0
        : (0.055 + load * 0.14 + f1Scream * 0.11 + blipBoost * 0.18) * modeScale;
      pulseGain.gain.setTargetAtTime(pulseAmt, now, 0.02);
      pulseModDepth.gain.setTargetAtTime(pulseAmt * 0.85, now, 0.02);

      // Dual V12 airbox snarl
      itbFilter.frequency.setTargetAtTime(840 + rpmNorm * 2000 + load * 620, now, 0.02);
      const itbLevel = physicsState.crashed
        ? 0
        : (load * (0.06 + rpmNorm * 0.15 + f1Stage1 * 0.08) + blipBoost * 0.22) * modeScale;
      itbGain.gain.setTargetAtTime(itbLevel, now, 0.016);

      // Less straight-cut whine on SVJ than GT3 RS (V12 exhaust dominates!)
      oscTransaxle.frequency.setTargetAtTime(520 + speed * 24.0, now, 0.04);
      gainTransaxle.gain.setTargetAtTime(
        isPlaying && !physicsState.crashed ? Math.min(0.014, (speed / 95) * 0.014) : 0,
        now,
        0.04
      );

      const targetEngGain = physicsState.crashed
        ? 0.03
        : (0.16 + load * 0.2 + rpmNorm * 0.16 + f1Scream * 0.09) * modeScale;
      engineBusGain.gain.setTargetAtTime(targetEngGain, now, 0.022);
    } else {
      // ---- PORSCHE 911 GT3 RS 4.0L FLAT-SIX (9,000 RPM) ----
      const fBase = fCrank * 1.5; // 25 -> 225 Hz (h2=3x=450Hz, h4=6x=900Hz, h6=9x=1350Hz)
      const f3rd = fCrank * 3.0;  // 50 -> 450 Hz

      oscBankL.frequency.setTargetAtTime(fBase, now, 0.014);
      oscBankR.frequency.setTargetAtTime(fBase * 1.0055, now, 0.014);
      oscHighOrder.frequency.setTargetAtTime(fBase * 0.9985, now, 0.014);
      oscSubPulse.frequency.setTargetAtTime(f3rd, now, 0.016);
      oscPulseLfo.frequency.setTargetAtTime(f3rd, now, 0.016);

      const valveOpen = Math.max(0, Math.min(1, (rpmVal - 4200) / 2200));
      const screamZone = Math.max(0, Math.min(1, (rpmVal - 5600) / 3200));

      gainBankL.gain.setTargetAtTime(0.56 - screamZone * 0.14, now, 0.025);
      gainBankR.gain.setTargetAtTime(0.46 + valveOpen * 0.08 - screamZone * 0.1, now, 0.025);
      gainHighOrder.gain.setTargetAtTime(0.06 + valveOpen * 0.22 + screamZone * (0.48 + load * 0.28), now, 0.02);
      gainSubPulse.gain.setTargetAtTime(0.36 - screamZone * 0.18, now, 0.03);

      formantBoxer.frequency.setTargetAtTime(260, now, 0.03);
      formantBoxer.gain.setTargetAtTime(4.5, now, 0.03);
      formantMid.frequency.setTargetAtTime(640 + rpmNorm * 480, now, 0.03);
      formantMid.gain.setTargetAtTime(6.0, now, 0.03);
      formantTitanium.frequency.setTargetAtTime(1480 + rpmNorm * 1150, now, 0.03);
      formantTitanium.gain.setTargetAtTime(4.0 + valveOpen * 4.5 + screamZone * 4.0, now, 0.03);

      const cutoff = 520 + rpmNorm * 2800 + load * 2200 + screamZone * 1800;
      engineLowpass.frequency.setTargetAtTime(cutoff, now, 0.02);

      pulseFilter.frequency.setTargetAtTime(460 + rpmNorm * 1450 + load * 520, now, 0.02);
      const pulseAmt = physicsState.crashed
        ? 0
        : (0.04 + load * 0.12 + screamZone * 0.09 + blipBoost * 0.14) * modeScale;
      pulseGain.gain.setTargetAtTime(pulseAmt, now, 0.02);
      pulseModDepth.gain.setTargetAtTime(pulseAmt * 0.85, now, 0.02);

      itbFilter.frequency.setTargetAtTime(680 + rpmNorm * 1650 + load * 520, now, 0.02);
      const itbLevel = physicsState.crashed
        ? 0
        : (load * (0.06 + rpmNorm * 0.14 + valveOpen * 0.08) + blipBoost * 0.18) * modeScale;
      itbGain.gain.setTargetAtTime(itbLevel, now, 0.018);

      oscTransaxle.frequency.setTargetAtTime(580 + speed * 29.0, now, 0.035);
      const whineLevel =
        isPlaying && !physicsState.crashed
          ? Math.min(0.028, (speed / 88) * (0.01 + load * 0.018))
          : 0;
      gainTransaxle.gain.setTargetAtTime(whineLevel, now, 0.04);

      const targetEngGain = physicsState.crashed
        ? 0.03
        : (0.14 + load * 0.18 + rpmNorm * 0.14 + screamZone * 0.08) * modeScale;
      engineBusGain.gain.setTargetAtTime(targetEngGain, now, 0.025);
    }

    // Shared redline spark-cut limiter gate (yields to scheduled upshift ignition cut)
    if (now >= shiftCutUntil) {
      if (physicsState.onLimiter && isPlaying) {
        const sparkOn = Math.sin(physicsState.limiterPhase * Math.PI * 2) > 0;
        cutGain.gain.setTargetAtTime(sparkOn ? 1.0 : 0.12, now, 0.003);
      } else {
        cutGain.gain.setTargetAtTime(1.0, now, 0.012);
      }
    }

    // Tire screech & aero wind
    const screechAmt = isPlaying && !physicsState.crashed ? physicsState.driftIntensity * 0.14 : 0;
    screechFilter.frequency.setTargetAtTime(1180 + physicsState.driftIntensity * 520, now, 0.06);
    screechGain.gain.setTargetAtTime(screechAmt, now, 0.05);

    const speedNorm = Math.max(0, (speed - 32) / 62);
    const windAmt = isPlaying ? speedNorm * speedNorm * 0.1 : 0.01;
    windFilter.frequency.setTargetAtTime(380 + speedNorm * 880, now, 0.08);
    windGain.gain.setTargetAtTime(windAmt, now, 0.08);
  }

  // Helper: signature Gintani exhaust gunshot / cannon backfire crack
  function triggerGintaniGunshot(startTime, volume) {
    if (!ctx || !noiseBuffer) return;

    // 1. Sub-bass concussive cannon boom
    const boom = ctx.createOscillator();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(185, startTime);
    boom.frequency.exponentialRampToValueAtTime(46, startTime + 0.095);

    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.46 * volume, startTime);
    bg.gain.exponentialRampToValueAtTime(0.001, startTime + 0.11);

    boom.connect(bg);
    bg.connect(masterGain);
    boom.start(startTime);
    boom.stop(startTime + 0.12);

    // 2. Explosive Inconel midrange gunshot bark
    const midSrc = ctx.createBufferSource();
    midSrc.buffer = noiseBuffer;
    const midFilt = ctx.createBiquadFilter();
    midFilt.type = 'bandpass';
    midFilt.frequency.setValueAtTime(920, startTime);
    midFilt.frequency.exponentialRampToValueAtTime(210, startTime + 0.105);
    midFilt.Q.value = 1.9;

    const mg = ctx.createGain();
    mg.gain.setValueAtTime(0.56 * volume, startTime);
    mg.gain.exponentialRampToValueAtTime(0.001, startTime + 0.115);

    midSrc.connect(midFilt);
    midFilt.connect(mg);
    mg.connect(masterGain);
    midSrc.start(startTime, Math.random() * 1.1, 0.125);

    // 3. Piercing high-frequency supersonic whip crack
    const whipSrc = ctx.createBufferSource();
    whipSrc.buffer = noiseBuffer;
    const whipFilt = ctx.createBiquadFilter();
    whipFilt.type = 'bandpass';
    whipFilt.frequency.setValueAtTime(3100, startTime + 0.003);
    whipFilt.frequency.exponentialRampToValueAtTime(880, startTime + 0.055);
    whipFilt.Q.value = 2.8;

    const wg = ctx.createGain();
    wg.gain.setValueAtTime(0.42 * volume, startTime + 0.003);
    wg.gain.exponentialRampToValueAtTime(0.001, startTime + 0.062);

    whipSrc.connect(whipFilt);
    whipFilt.connect(wg);
    wg.connect(masterGain);
    whipSrc.start(startTime + 0.003, Math.random() * 1.1, 0.068);
  }

  // Upshift audio: 42ms Porsche PDK spark-cut snap OR 82ms Lamborghini ISR Corsa gunshot slam!
  function playPDKUpshift(rpmNorm = 0.92) {
    if (!unlocked || !ctx || ctx.state !== 'running' || muted || !noiseBuffer) return;
    const now = ctx.currentTime;

    if (carId === 'svj') {
      // Violent 82ms single-clutch ISR Corsa ignition-cut + Gintani cannon backfire!
      shiftCutUntil = now + 0.095;
      cutGain.gain.cancelScheduledValues(now);
      cutGain.gain.setValueAtTime(cutGain.gain.value, now);
      cutGain.gain.linearRampToValueAtTime(0.04, now + 0.005);
      cutGain.gain.setValueAtTime(0.04, now + 0.072);
      cutGain.gain.linearRampToValueAtTime(1.0, now + 0.09);

      // Fire the unmistakable Gintani gunshot crack right inside the ISR shift cut!
      triggerGintaniGunshot(now + 0.012, 0.85 + rpmNorm * 0.35);
      return;
    }

    // 42ms Porsche 911 GT3 RS PDK dual-clutch spark-cut "BRAP-CRACK!"
    shiftCutUntil = now + 0.064;
    cutGain.gain.cancelScheduledValues(now);
    cutGain.gain.setValueAtTime(cutGain.gain.value, now);
    cutGain.gain.linearRampToValueAtTime(0.08, now + 0.004);
    cutGain.gain.setValueAtTime(0.08, now + 0.04);
    cutGain.gain.linearRampToValueAtTime(1.0, now + 0.058);

    const intensity = 0.78 + rpmNorm * 0.45;

    const barkSrc = ctx.createBufferSource();
    barkSrc.buffer = noiseBuffer;
    const barkFilt = ctx.createBiquadFilter();
    barkFilt.type = 'bandpass';
    barkFilt.frequency.setValueAtTime(540 + rpmNorm * 260, now);
    barkFilt.frequency.exponentialRampToValueAtTime(140, now + 0.08);
    barkFilt.Q.value = 2.4;

    const barkGain = ctx.createGain();
    barkGain.gain.setValueAtTime(0.01, now);
    barkGain.gain.linearRampToValueAtTime(0.44 * intensity, now + 0.006);
    barkGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    barkSrc.connect(barkFilt);
    barkFilt.connect(barkGain);
    barkGain.connect(masterGain);
    barkSrc.start(now, Math.random() * 1.2, 0.1);

    const crackSrc = ctx.createBufferSource();
    crackSrc.buffer = noiseBuffer;
    const crackFilt = ctx.createBiquadFilter();
    crackFilt.type = 'bandpass';
    crackFilt.frequency.setValueAtTime(2400, now + 0.004);
    crackFilt.frequency.exponentialRampToValueAtTime(720, now + 0.05);
    crackFilt.Q.value = 3.0;

    const crackGain = ctx.createGain();
    crackGain.gain.setValueAtTime(0.34 * intensity, now + 0.004);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);

    crackSrc.connect(crackFilt);
    crackFilt.connect(crackGain);
    crackGain.connect(masterGain);
    crackSrc.start(now + 0.004, Math.random() * 1.2, 0.065);
  }

  // Downshift rev-match blip: crisp GT3 RS bark OR piercing SVJ F1 bark + Gintani exhaust pop!
  function playPDKDownshift(rpmNorm = 0.78) {
    if (!unlocked || !ctx || ctx.state !== 'running' || muted || !noiseBuffer) return;
    const now = ctx.currentTime;

    if (carId === 'svj') {
      // Piercing F1 rev-match bark + sharp Gintani tailpipe pop!
      const blipSrc = ctx.createBufferSource();
      blipSrc.buffer = noiseBuffer;

      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(860 + rpmNorm * 440, now);
      filt.frequency.exponentialRampToValueAtTime(2250 + rpmNorm * 580, now + 0.06);
      filt.frequency.exponentialRampToValueAtTime(620, now + 0.185);
      filt.Q.value = 2.8;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.01, now);
      g.gain.linearRampToValueAtTime(0.38, now + 0.025);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.195);

      blipSrc.connect(filt);
      filt.connect(g);
      g.connect(masterGain);
      blipSrc.start(now, Math.random() * 1.1, 0.21);

      // Iconic Gintani downshift gunshot right after the blip peak!
      triggerGintaniGunshot(now + 0.085, 0.72);
      return;
    }

    const blipSrc = ctx.createBufferSource();
    blipSrc.buffer = noiseBuffer;

    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(560 + rpmNorm * 360, now);
    filt.frequency.exponentialRampToValueAtTime(1380 + rpmNorm * 520, now + 0.055);
    filt.frequency.exponentialRampToValueAtTime(420, now + 0.15);
    filt.Q.value = 2.6;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.32, now + 0.028);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    blipSrc.connect(filt);
    filt.connect(g);
    g.connect(masterGain);
    blipSrc.start(now, Math.random() * 1.1, 0.17);
  }

  // Lift-off overrun: subtle GT3 RS crackle OR violent Gintani SVJ machine-gun gunshot salvo!
  function playLiftOffOverrun() {
    if (!unlocked || !ctx || ctx.state !== 'running' || muted || !noiseBuffer) return;
    const now = ctx.currentTime;
    if (now - lastOverrunTime < 0.42) return;
    lastOverrunTime = now;

    if (carId === 'svj') {
      // Signature Gintani 4-pop rapid exhaust gunfire salvo on throttle lift-off!
      const offsets = [0.03, 0.095, 0.175, 0.27];
      const vols = [0.68, 0.55, 0.74, 0.46];
      for (let i = 0; i < offsets.length; i++) {
        triggerGintaniGunshot(now + offsets[i] + Math.random() * 0.015, vols[i]);
      }
      return;
    }

    const pops = 2 + (Math.random() < 0.5 ? 1 : 0);
    for (let i = 0; i < pops; i++) {
      const t = now + 0.025 + i * (0.045 + Math.random() * 0.03);
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;

      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(920 + Math.random() * 680, t);
      filt.Q.value = 3.4;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.16 - i * 0.035, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.048);

      src.connect(filt);
      filt.connect(g);
      g.connect(masterGain);
      src.start(t, Math.random() * 1.2, 0.055);
    }
  }

  function playShiftPop() {
    playPDKUpshift(0.92);
  }

  function playNearMiss(combo, tier) {
    if (!unlocked || !ctx || ctx.state !== 'running' || muted || !noiseBuffer) return;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;

    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(1150 + tier * 200, now);
    filt.frequency.exponentialRampToValueAtTime(190, now + 0.24);
    filt.Q.value = 1.6;

    const wg = ctx.createGain();
    wg.gain.setValueAtTime(0.01, now);
    wg.gain.linearRampToValueAtTime(0.24 + tier * 0.04, now + 0.045);
    wg.gain.exponentialRampToValueAtTime(0.001, now + 0.26);

    src.connect(filt);
    filt.connect(wg);
    wg.connect(masterGain);
    src.start(now, Math.random() * 1.0, 0.28);

    const ping = ctx.createOscillator();
    ping.type = 'triangle';
    const pitchBase = 520 + Math.min(combo, 12) * 52 + (tier - 1) * 80;
    ping.frequency.setValueAtTime(pitchBase, now);
    ping.frequency.exponentialRampToValueAtTime(pitchBase * 1.26, now + 0.13);

    const pg = ctx.createGain();
    pg.gain.setValueAtTime(0.11, now);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 0.17);

    ping.connect(pg);
    pg.connect(masterGain);
    ping.start(now);
    ping.stop(now + 0.18);
  }

  function playScrape(intensity) {
    if (!unlocked || !ctx || ctx.state !== 'running' || muted || !noiseBuffer) return;
    const now = ctx.currentTime;
    if (now - lastScrapeTime < 0.14) return;
    lastScrapeTime = now;

    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;

    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(2200, now);
    filt.frequency.exponentialRampToValueAtTime(900, now + 0.14);
    filt.Q.value = 3.2;

    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.min(0.26, 0.1 + intensity * 0.16), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

    src.connect(filt);
    filt.connect(g);
    g.connect(masterGain);
    src.start(now, Math.random() * 1.0, 0.16);
  }

  function playCrash() {
    if (!unlocked || !ctx || ctx.state !== 'running' || muted || !noiseBuffer) return;
    const now = ctx.currentTime;

    const thud = ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(135, now);
    thud.frequency.exponentialRampToValueAtTime(28, now + 0.38);

    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.65, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.42);

    thud.connect(tg);
    tg.connect(masterGain);
    thud.start(now);
    thud.stop(now + 0.44);

    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;

    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(2600, now);
    filt.frequency.exponentialRampToValueAtTime(220, now + 0.48);

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.55, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.5);

    src.connect(filt);
    filt.connect(ng);
    ng.connect(masterGain);
    src.start(now, 0, 0.52);
  }

  return {
    unlock,
    setCar,
    setMuted,
    toggleMute,
    setBackgroundPaused,
    isMuted: () => muted,
    update,
    playPDKUpshift,
    playPDKDownshift,
    playLiftOffOverrun,
    playShiftPop,
    playNearMiss,
    playScrape,
    playCrash,
  };
}
