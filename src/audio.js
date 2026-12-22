// 4-Car Procedural Motorsport Web Audio Engine:
// 1. 'gt3rs'   — 992 Porsche 911 GT3 RS 4.0L Flat-Six (9,000 RPM) + 7-Speed PDK
// 2. 'svj'     — Lamborghini Aventador SVJ 6.5L V12 w/ Gintani F1 Exhaust (8,700 RPM) + 7-Speed ISR
// 3. 'm3gtr'   — BMW M3 GTR (E46) P60B40 4.0L V8 (8,250 RPM) + 6-Speed Straight-Cut Sequential Dogbox
// 4. 'elantra' — Hyundai Elantra MD 2016 Built 400 KM/H Turbo Sleeper (8,500 RPM) + Turbo Spool & Flutter
// Features FM combustion roughness, concrete highway slapback reflections, and zero per-frame allocations.

export function createAudio(initialCarId = 'gt3rs') {
  let ctx = null;
  let unlocked = false;
  let muted = false;
  let volume = 0.5; // Default 50% volume
  let lastNonZeroVolume = 0.5;
  let carId =
    initialCarId === 'svj' || initialCarId === 'm3gtr' || initialCarId === 'elantra'
      ? initialCarId
      : 'gt3rs';

  // Persistent master & acoustic reflection nodes
  let mixBus = null;
  let masterGain = null;

  function computeMasterGain() {
    if (muted || volume <= 0.001) return 0;
    return Math.pow(volume, 1.35) * 0.96;
  }
  let sfxBus = null; // Shared exhaust + shift gunshot bus feeding dry + highway slapback reflection
  let cutGain = null;
  let engineBusGain = null;
  let engineLowpass = null;
  let airRolloff = null;
  let formantLow = null;
  let formantMid = null;
  let formantHigh = null;

  // Custom PeriodicWaves for all 4 engines
  let gt3BoxerWave = null;
  let gt3ScreamWave = null;
  let svjV12BodyWave = null;
  let svjGintaniWave = null;
  let m3V8BodyWave = null;
  let m3V8ScreamWave = null;
  let elantraBodyWave = null;
  let elantraTurboWave = null;

  // Phase-locked oscillators + FM combustion roughness modulator
  let oscBankL = null;
  let oscBankR = null;
  let oscHighOrder = null;
  let oscSubPulse = null;
  let fmRoughnessGain = null; // Bandpass noise -> frequency modulation for raw cylinder combustion grit!
  let fmFilter = null;

  // Dual-harmonic Straight-Cut Racing Dogbox Whine (prominent on BMW M3 GTR, subtle on GT3 RS)
  let oscTransaxle = null;
  let oscGearHarm = null;
  let transaxleFilter = null;
  let gainTransaxle = null;
  let gainGearHarm = null;

  // Exhaust gas pulse AM + intake + tire + wind
  let noiseBuffer = null;
  let oscPulseLfo = null;
  let pulseModDepth = null;
  let pulseFilter = null;
  let pulseGain = null;
  let itbFilter = null;
  let itbGain = null;
  let screechFilter = null;
  let screechGain = null;
  let windFilter = null;
  let windGain = null;

  // Dynamic harmonic crossfade gains
  let gainBankL = null;
  let gainBankR = null;
  let gainHighOrder = null;
  let gainSubPulse = null;

  let lastScrapeTime = 0;
  let lastOverrunTime = 0;
  let shiftCutUntil = 0;

  // ---- 1. Porsche 911 GT3 RS 4.0L Flat-Six Wavetables (base = 1.5x crank) ----
  function createBoxerBodyWave(audioCtx) {
    const real = new Float32Array(16);
    const imag = new Float32Array(16);
    imag[1] = 0.24; // 1.5x boxer pulse
    imag[2] = 1.0;  // 3.0x primary firing
    imag[3] = 0.34; // 4.5x Porsche rasp
    imag[4] = 0.78; // 6.0x flat-6 wail
    imag[5] = 0.16;
    imag[6] = 0.42; // 9.0x race exhaust
    imag[8] = 0.22;
    real[3] = 0.14;
    real[4] = -0.18;
    real[6] = 0.16;
    return audioCtx.createPeriodicWave(real, imag, { disableNormalization: false });
  }

  function createGT3ScreamWave(audioCtx) {
    const real = new Float32Array(18);
    const imag = new Float32Array(18);
    imag[2] = 0.45;
    imag[3] = 0.36;
    imag[4] = 1.0;  // 6.0x banshee howl
    imag[6] = 0.85; // 9.0x 9,000 RPM scream
    imag[8] = 0.48; // 12.0x titanium ring
    imag[10] = 0.22;
    real[4] = 0.22;
    real[6] = -0.24;
    return audioCtx.createPeriodicWave(real, imag, { disableNormalization: false });
  }

  // ---- 2. Lamborghini Aventador SVJ 6.5L V12 + Gintani F1 Exhaust Wavetables ----
  // Base = 1.5x crank (25 Hz -> 217.5 Hz):
  // h2 = 3.0x (50 -> 435 Hz hollow 6-cyl bank roar)
  // h4 = 6.0x (100 -> 870 Hz DOMINANT V12 F1 trumpet howl!)
  // h6 = 9.0x (150 -> 1,305 Hz brassy Gintani equal-length X-pipe bite!)
  // h8 = 12.0x (200 -> 1,740 Hz controlled F1 metallic air — NO shrill 2,600 Hz whistle!)
  function createSVJBodyWave(audioCtx) {
    const real = new Float32Array(16);
    const imag = new Float32Array(16);
    imag[1] = 0.14; // subtle 1.5x 6.5L displacement depth
    imag[2] = 0.82; // 3.0x throaty low-mid V12 growl
    imag[3] = 0.12; // clean odd-order suppression
    imag[4] = 1.0;  // 6.0x pure 12-cylinder F1 singing core
    imag[5] = 0.08;
    imag[6] = 0.56; // 9.0x brassy horn overtone
    imag[8] = 0.34; // 12.0x Gintani X-pipe metallic shimmer
    imag[10] = 0.14;
    real[2] = 0.2;
    real[4] = -0.26;
    real[6] = 0.18;
    return audioCtx.createPeriodicWave(real, imag, { disableNormalization: false });
  }

  function createSVJGintaniWave(audioCtx) {
    const real = new Float32Array(16);
    const imag = new Float32Array(16);
    imag[2] = 0.42; // 3.0x keeps hollow chest weight even at 8,700 RPM!
    imag[4] = 1.0;  // 6.0x ripping 500 -> 870 Hz F1 trumpet wail!
    imag[6] = 0.72; // 9.0x raw hollow Gintani F1 tear!
    imag[8] = 0.54; // 12.0x F1 header shriek (kept warm by air roll-off!)
    imag[10] = 0.24;
    imag[12] = 0.12;
    real[4] = 0.24;
    real[6] = -0.3;
    real[8] = 0.2;
    return audioCtx.createPeriodicWave(real, imag, { disableNormalization: false });
  }

  // ---- 3. BMW M3 GTR (E46) P60B40 4.0L Motorsport V8 Wavetables (base = 1.0x crank) ----
  // h1 = 1x (raw race cam), h2 = 2x (muscular V8 growl 38 -> 275 Hz),
  // h4 = 4x (primary 8-cyl motorsport bark 76 -> 550 Hz), h6 = 6x, h8 = 8x (1,100 Hz race snarl)
  function createM3V8BodyWave(audioCtx) {
    const real = new Float32Array(16);
    const imag = new Float32Array(16);
    imag[1] = 0.22; // lumpy ALMS race cam idle
    imag[2] = 0.92; // 2.0x deep V8 rumble
    imag[3] = 0.34; // raw uneven touring-car grit
    imag[4] = 1.0;  // 4.0x primary V8 firing roar
    imag[5] = 0.24;
    imag[6] = 0.62; // 6.0x side-exit race header rasp
    imag[8] = 0.48; // 8.0x upper V8 snarl
    imag[10] = 0.22;
    real[2] = -0.18;
    real[3] = 0.22;
    real[4] = 0.16;
    return audioCtx.createPeriodicWave(real, imag, { disableNormalization: false });
  }

  function createM3V8ScreamWave(audioCtx) {
    const real = new Float32Array(16);
    const imag = new Float32Array(16);
    imag[2] = 0.56;
    imag[3] = 0.3;
    imag[4] = 1.0;  // 4.0x screaming 550 Hz motorsport V8 core
    imag[6] = 0.78; // 6.0x harsh metallic race bark
    imag[8] = 0.74; // 8.0x 1,100 Hz flat-plane race V8 tear
    imag[10] = 0.36;
    imag[12] = 0.2;
    real[4] = -0.22;
    real[6] = 0.26;
    real[8] = -0.2;
    return audioCtx.createPeriodicWave(real, imag, { disableNormalization: false });
  }

  // ---- 4. Hyundai Elantra MD 2016 Built 400 KM/H Turbo-4 Sleeper Wavetables (base = 1.0x crank) ----
  function createElantraBodyWave(audioCtx) {
    const real = new Float32Array(16);
    const imag = new Float32Array(16);
    imag[1] = 0.26; // built cam chop
    imag[2] = 1.0;  // 2.0x primary 4-cyl firing punch
    imag[3] = 0.28; // sporty turbo downpipe rasp
    imag[4] = 0.84; // 4.0x muscular exhaust note
    imag[6] = 0.52; // 6.0x titanium straight-pipe bite
    imag[8] = 0.34;
    real[2] = 0.2;
    real[4] = -0.18;
    return audioCtx.createPeriodicWave(real, imag, { disableNormalization: false });
  }

  function createElantraTurboWave(audioCtx) {
    const real = new Float32Array(16);
    const imag = new Float32Array(16);
    imag[2] = 0.72;
    imag[4] = 1.0;  // screaming high-boost 4-cyl core
    imag[6] = 0.74; // aggressive 35+ PSI straight-pipe howl
    imag[8] = 0.56;
    imag[10] = 0.28;
    real[4] = 0.22;
    real[6] = -0.24;
    return audioCtx.createPeriodicWave(real, imag, { disableNormalization: false });
  }

  function makeAsymmetricExhaustCurve() {
    const samples = 512;
    const curve = new Float32Array(samples);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      const shaped = Math.tanh(x * 3.1 + 0.28 * x * x) - Math.tanh(0.28 * x * x) * 0.2;
      curve[i] = shaped * 0.9;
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

    if (carId === 'svj' && svjV12BodyWave && svjGintaniWave) {
      oscBankL.setPeriodicWave(svjV12BodyWave);
      oscBankR.setPeriodicWave(svjV12BodyWave);
      oscHighOrder.setPeriodicWave(svjGintaniWave);
    } else if (carId === 'm3gtr' && m3V8BodyWave && m3V8ScreamWave) {
      oscBankL.setPeriodicWave(m3V8BodyWave);
      oscBankR.setPeriodicWave(m3V8BodyWave);
      oscHighOrder.setPeriodicWave(m3V8ScreamWave);
    } else if (carId === 'elantra' && elantraBodyWave && elantraTurboWave) {
      oscBankL.setPeriodicWave(elantraBodyWave);
      oscBankR.setPeriodicWave(elantraBodyWave);
      oscHighOrder.setPeriodicWave(elantraTurboWave);
    } else if (gt3BoxerWave && gt3ScreamWave) {
      oscBankL.setPeriodicWave(gt3BoxerWave);
      oscBankR.setPeriodicWave(gt3BoxerWave);
      oscHighOrder.setPeriodicWave(gt3ScreamWave);
    }
  }

  function setCar(nextCarId) {
    if (
      nextCarId === 'svj' ||
      nextCarId === 'm3gtr' ||
      nextCarId === 'elantra' ||
      nextCarId === 'gt3rs'
    ) {
      carId = nextCarId;
      applyCarWaves();
    }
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

    mixBus = ctx.createGain();
    mixBus.gain.value = 1.0;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -10;
    compressor.knee.value = 14;
    compressor.ratio.value = 5.5;
    compressor.attack.value = 0.002;
    compressor.release.value = 0.11;

    masterGain = ctx.createGain();
    masterGain.gain.value = computeMasterGain();
    mixBus.connect(compressor);
    compressor.connect(masterGain);
    masterGain.connect(ctx.destination);

    // ---- Concrete Highway Early-Reflection Slapback Bus ----
    sfxBus = ctx.createGain();
    sfxBus.gain.value = 1.0;
    sfxBus.connect(mixBus);

    if (typeof ctx.createDelay === 'function') {
      const slapDelay = ctx.createDelay(0.15);
      slapDelay.delayTime.value = 0.034; // 34ms highway barrier/concrete reflection

      const slapFilter = ctx.createBiquadFilter();
      slapFilter.type = 'lowpass';
      slapFilter.frequency.value = 1850;

      const slapWet = ctx.createGain();
      slapWet.gain.value = 0.21;

      const slapFeedback = ctx.createGain();
      slapFeedback.gain.value = 0.2;

      sfxBus.connect(slapDelay);
      slapDelay.connect(slapFilter);
      slapFilter.connect(slapWet);
      slapWet.connect(mixBus);
      slapFilter.connect(slapFeedback);
      slapFeedback.connect(slapDelay);
    }

    // ---- Master Exhaust & Manifold Formant Chain ----
    const exhaustShaper = ctx.createWaveShaper();
    exhaustShaper.curve = makeAsymmetricExhaustCurve();
    exhaustShaper.oversample = '2x';

    formantLow = ctx.createBiquadFilter();
    formantLow.type = 'peaking';
    formantLow.frequency.value = 260;
    formantLow.Q.value = 1.6;
    formantLow.gain.value = 4.5;

    formantMid = ctx.createBiquadFilter();
    formantMid.type = 'peaking';
    formantMid.frequency.value = 740;
    formantMid.Q.value = 2.6;
    formantMid.gain.value = 6.0;

    formantHigh = ctx.createBiquadFilter();
    formantHigh.type = 'peaking';
    formantHigh.frequency.value = 1550;
    formantHigh.Q.value = 2.8;
    formantHigh.gain.value = 5.5;

    engineLowpass = ctx.createBiquadFilter();
    engineLowpass.type = 'lowpass';
    engineLowpass.frequency.value = 720;
    engineLowpass.Q.value = 1.3;

    // 2nd-stage warm air roll-off eliminates sterile digital synth hiss above ~3.2 kHz!
    airRolloff = ctx.createBiquadFilter();
    airRolloff.type = 'lowpass';
    airRolloff.frequency.value = 3200;
    airRolloff.Q.value = 0.7;

    cutGain = ctx.createGain();
    cutGain.gain.value = 1.0;

    engineBusGain = ctx.createGain();
    engineBusGain.gain.value = 0.001;

    exhaustShaper.connect(formantLow);
    formantLow.connect(formantMid);
    formantMid.connect(formantHigh);
    formantHigh.connect(engineLowpass);
    engineLowpass.connect(airRolloff);
    airRolloff.connect(cutGain);
    cutGain.connect(engineBusGain);
    engineBusGain.connect(sfxBus);

    // Build custom PeriodicWaves for ALL 4 engines
    if (typeof ctx.createPeriodicWave === 'function') {
      gt3BoxerWave = createBoxerBodyWave(ctx);
      gt3ScreamWave = createGT3ScreamWave(ctx);
      svjV12BodyWave = createSVJBodyWave(ctx);
      svjGintaniWave = createSVJGintaniWave(ctx);
      m3V8BodyWave = createM3V8BodyWave(ctx);
      m3V8ScreamWave = createM3V8ScreamWave(ctx);
      elantraBodyWave = createElantraBodyWave(ctx);
      elantraTurboWave = createElantraTurboWave(ctx);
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
    gainHighOrder.gain.value = 0.08;
    oscHighOrder.connect(gainHighOrder);
    gainHighOrder.connect(exhaustShaper);

    oscSubPulse = ctx.createOscillator();
    oscSubPulse.type = 'triangle';
    oscSubPulse.frequency.value = 50;
    gainSubPulse = ctx.createGain();
    gainSubPulse.gain.value = 0.34;
    oscSubPulse.connect(gainSubPulse);
    gainSubPulse.connect(engineLowpass);

    oscBankL.start();
    oscBankR.start();
    oscHighOrder.start();
    oscSubPulse.start();

    // ---- Shared Noise Buffer ----
    noiseBuffer = createNoiseBuffer(ctx);

    // ---- FM Combustion Roughness Modulator (breaks sterile synth tone -> raw exploding cylinders!) ----
    const fmNoiseSrc = ctx.createBufferSource();
    fmNoiseSrc.buffer = noiseBuffer;
    fmNoiseSrc.loop = true;

    fmFilter = ctx.createBiquadFilter();
    fmFilter.type = 'bandpass';
    fmFilter.frequency.value = 95;
    fmFilter.Q.value = 1.2;

    fmRoughnessGain = ctx.createGain();
    fmRoughnessGain.gain.value = 2.5; // Hz of organic combustion frequency jitter!

    fmNoiseSrc.connect(fmFilter);
    fmFilter.connect(fmRoughnessGain);
    fmRoughnessGain.connect(oscBankL.frequency);
    fmRoughnessGain.connect(oscBankR.frequency);
    fmRoughnessGain.connect(oscHighOrder.frequency);
    fmNoiseSrc.start();

    // ---- Dual-Harmonic Straight-Cut Motorsport Gearbox Whine (STAR of BMW M3 GTR!) ----
    transaxleFilter = ctx.createBiquadFilter();
    transaxleFilter.type = 'bandpass';
    transaxleFilter.frequency.value = 1100;
    transaxleFilter.Q.value = 1.8;

    oscTransaxle = ctx.createOscillator();
    oscTransaxle.type = 'triangle'; // Rich odd spur-gear tooth harmonics
    oscTransaxle.frequency.value = 600;
    gainTransaxle = ctx.createGain();
    gainTransaxle.gain.value = 0.0;
    oscTransaxle.connect(gainTransaxle);
    gainTransaxle.connect(transaxleFilter);

    oscGearHarm = ctx.createOscillator();
    oscGearHarm.type = 'sine'; // 2nd tooth-mesh harmonic -> iconic M3 GTR turbine shriek!
    oscGearHarm.frequency.value = 1200;
    gainGearHarm = ctx.createGain();
    gainGearHarm.gain.value = 0.0;
    oscGearHarm.connect(gainGearHarm);
    gainGearHarm.connect(transaxleFilter);

    transaxleFilter.connect(mixBus);
    oscTransaxle.start();
    oscGearHarm.start();

    // ---- Firing-Rate AM-Modulated Exhaust Gas Pulse ----
    const pulseSrc = ctx.createBufferSource();
    pulseSrc.buffer = noiseBuffer;
    pulseSrc.loop = true;

    pulseFilter = ctx.createBiquadFilter();
    pulseFilter.type = 'bandpass';
    pulseFilter.frequency.value = 680;
    pulseFilter.Q.value = 1.8;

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

    // ---- Intake Induction Roar ----
    const itbSrc = ctx.createBufferSource();
    itbSrc.buffer = noiseBuffer;
    itbSrc.loop = true;

    itbFilter = ctx.createBiquadFilter();
    itbFilter.type = 'bandpass';
    itbFilter.frequency.value = 920;
    itbFilter.Q.value = 2.2;

    itbGain = ctx.createGain();
    itbGain.gain.value = 0;

    itbSrc.connect(itbFilter);
    itbFilter.connect(itbGain);
    itbGain.connect(cutGain);
    itbSrc.start();

    // ---- Tire Screech & Wind ----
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
    screechGain.connect(mixBus);
    screechSrc.start();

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
    windGain.connect(mixBus);
    windSrc.start();

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    unlocked = true;
    applyCarWaves();
  }

  function setVolume(nextVolume) {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(nextVolume) ? nextVolume : 0.5));
    volume = clamped;
    if (clamped > 0.001) {
      lastNonZeroVolume = clamped;
      muted = false;
    } else {
      muted = true;
    }
    if (ctx && masterGain) {
      masterGain.gain.setTargetAtTime(computeMasterGain(), ctx.currentTime, 0.025);
    }
    return volume;
  }

  function getVolume() {
    return muted ? 0 : volume;
  }

  function setMuted(isMuted) {
    muted = Boolean(isMuted);
    if (!muted && volume <= 0.001) {
      volume = lastNonZeroVolume > 0.001 ? lastNonZeroVolume : 0.5;
    }
    if (ctx && masterGain) {
      masterGain.gain.setTargetAtTime(computeMasterGain(), ctx.currentTime, 0.035);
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

    if (physicsState.carId && physicsState.carId !== carId) {
      setCar(physicsState.carId);
    }

    const now = ctx.currentTime;
    const rpmVal = physicsState.rpmValue || 1000 + physicsState.rpm * 7500;
    const rpmNorm = physicsState.rpm;
    const blipMax = carId === 'svj' ? 0.18 : 0.14;
    const blipBoost = physicsState.blipTimer > 0 ? Math.min(1, physicsState.blipTimer / blipMax) : 0;
    const revLoad = physicsState.inReverse ? physicsState.brake * 0.65 : 0;
    const load = Math.max(physicsState.throttle, blipBoost, revLoad);
    const speed = Math.abs(physicsState.speed);
    const gear = physicsState.gear > 0 ? physicsState.gear : 1;
    const modeScale = isPlaying ? 1.0 : 0.25;
    const fCrank = rpmVal / 60;

    if (carId === 'svj') {
      // ==== REBUILT LAMBORGHINI AVENTADOR SVJ 6.5L V12 + GINTANI F1 EXHAUST ====
      // Base = 1.5x crank (25 -> 217.5 Hz):
      // h2 = 3.0x (50 -> 435 Hz hollow V12 throat), h4 = 6.0x (100 -> 870 Hz TRUE V12 F1 pitch!),
      // h6 = 9.0x (150 -> 1,305 Hz brassy Gintani trumpet roar), h8 = 12.0x (200 -> 1,740 Hz F1 shimmer)
      const fBase = fCrank * 1.5;
      const f3rd = fCrank * 3.0;

      oscBankL.frequency.setTargetAtTime(fBase, now, 0.013);
      oscBankR.frequency.setTargetAtTime(fBase * 1.0042, now, 0.013);
      oscHighOrder.frequency.setTargetAtTime(fBase * 0.9992, now, 0.012);
      oscSubPulse.frequency.setTargetAtTime(f3rd, now, 0.016); // deep 6.5L V12 chest weight
      oscPulseLfo.frequency.setTargetAtTime(Math.min(340, f3rd), now, 0.016);

      // Organic V12 combustion FM roughness (gives raw mechanical ripping tear instead of clean synth!)
      fmFilter.frequency.setTargetAtTime(65 + rpmNorm * 140, now, 0.03);
      fmRoughnessGain.gain.setTargetAtTime(fBase * (0.042 + load * 0.035), now, 0.025);

      // Gintani equal-length X-pipe trumpet progression: deep hollow growl -> soaring F1 scream above 4,800 RPM!
      const f1Open = Math.max(0, Math.min(1, (rpmVal - 3600) / 2200));
      const f1Howl = Math.max(0, Math.min(1, (rpmVal - 5000) / 3500));

      gainBankL.gain.setTargetAtTime(0.56 - f1Howl * 0.14, now, 0.022);
      gainBankR.gain.setTargetAtTime(0.48 + f1Open * 0.06 - f1Howl * 0.1, now, 0.022);
      gainHighOrder.gain.setTargetAtTime(0.12 + f1Open * 0.28 + f1Howl * (0.56 + load * 0.28), now, 0.018);
      gainSubPulse.gain.setTargetAtTime(0.44 - f1Howl * 0.2, now, 0.028);

      // Hollow metallic Gintani trumpet tube formants (throaty 460 Hz + soaring 980 Hz + 1,720 Hz metallic bite)
      formantLow.frequency.setTargetAtTime(340 + rpmNorm * 180, now, 0.03);
      formantLow.gain.setTargetAtTime(5.2 - f1Howl * 1.6, now, 0.03);
      formantMid.frequency.setTargetAtTime(740 + rpmNorm * 440, now, 0.025);
      formantMid.gain.setTargetAtTime(6.8 + f1Open * 2.8, now, 0.025);
      formantHigh.frequency.setTargetAtTime(1420 + rpmNorm * 680, now, 0.025);
      formantHigh.gain.setTargetAtTime(4.2 + f1Open * 3.0 + f1Howl * 3.2, now, 0.025);

      // Warm realistic exhaust bandwidth (eliminates synthetic buzz above 3.4 kHz!)
      engineLowpass.frequency.setTargetAtTime(580 + rpmNorm * 1950 + load * 1350 + f1Howl * 950, now, 0.02);
      airRolloff.frequency.setTargetAtTime(2400 + rpmNorm * 1100 + load * 450, now, 0.03);

      // Raw V12 exhaust gas turbulence
      pulseFilter.frequency.setTargetAtTime(480 + rpmNorm * 1150 + load * 420, now, 0.02);
      const pulseAmt = physicsState.crashed ? 0 : (0.06 + load * 0.14 + f1Howl * 0.09 + blipBoost * 0.16) * modeScale;
      pulseGain.gain.setTargetAtTime(pulseAmt, now, 0.02);
      pulseModDepth.gain.setTargetAtTime(pulseAmt * 0.8, now, 0.02);

      // Dual V12 intake roar
      itbFilter.frequency.setTargetAtTime(620 + rpmNorm * 1250 + load * 420, now, 0.02);
      const itbLevel = physicsState.crashed ? 0 : (load * (0.065 + rpmNorm * 0.13 + f1Open * 0.07) + blipBoost * 0.2) * modeScale;
      itbGain.gain.setTargetAtTime(itbLevel, now, 0.018);

      // Very subtle mechanical transaxle note on SVJ
      oscTransaxle.frequency.setTargetAtTime(480 + speed * 21.0, now, 0.04);
      oscGearHarm.frequency.setTargetAtTime(960 + speed * 42.0, now, 0.04);
      transaxleFilter.frequency.setTargetAtTime(1000 + speed * 14, now, 0.04);
      gainTransaxle.gain.setTargetAtTime(isPlaying && !physicsState.crashed ? Math.min(0.01, (speed / 100) * 0.01) : 0, now, 0.05);
      gainGearHarm.gain.setTargetAtTime(0, now, 0.05);

      const targetEngGain = physicsState.crashed ? 0.03 : (0.17 + load * 0.2 + rpmNorm * 0.15 + f1Howl * 0.08) * modeScale;
      engineBusGain.gain.setTargetAtTime(targetEngGain, now, 0.022);
    } else if (carId === 'm3gtr') {
      // ==== BMW M3 GTR (E46) P60B40 4.0L V8 + ICONIC STRAIGHT-CUT SPUR-GEAR DOGBOX WHINE ====
      // Base = 1.0x crank (19 -> 137.5 Hz): h2=2x V8 growl (275 Hz), h4=4x V8 roar (550 Hz), h8=8x race shriek (1,100 Hz)
      const fBase = fCrank * 1.0;
      const f4th = fCrank * 4.0;

      oscBankL.frequency.setTargetAtTime(fBase, now, 0.014);
      oscBankR.frequency.setTargetAtTime(fBase * 1.0075, now, 0.014); // raw asymmetrical motorsport V8 beat
      oscHighOrder.frequency.setTargetAtTime(fBase * 0.998, now, 0.014);
      oscSubPulse.frequency.setTargetAtTime(fCrank * 2.0, now, 0.016); // deep burly 4.0L V8 punch
      oscPulseLfo.frequency.setTargetAtTime(Math.min(360, f4th * 0.65), now, 0.016);

      // Gritty ALMS touring-car combustion roughness
      fmFilter.frequency.setTargetAtTime(55 + rpmNorm * 130, now, 0.03);
      fmRoughnessGain.gain.setTargetAtTime(fBase * (0.055 + load * 0.042), now, 0.025);

      const v8Snarl = Math.max(0, Math.min(1, (rpmVal - 4200) / 3800));
      gainBankL.gain.setTargetAtTime(0.58 - v8Snarl * 0.1, now, 0.025);
      gainBankR.gain.setTargetAtTime(0.5, now, 0.025);
      gainHighOrder.gain.setTargetAtTime(0.14 + v8Snarl * (0.52 + load * 0.28), now, 0.02);
      gainSubPulse.gain.setTargetAtTime(0.46 - v8Snarl * 0.14, now, 0.03);

      // Raw metallic DTM/ALMS side-exit V8 exhaust formants
      formantLow.frequency.setTargetAtTime(210 + rpmNorm * 120, now, 0.03);
      formantLow.gain.setTargetAtTime(6.0, now, 0.03);
      formantMid.frequency.setTargetAtTime(580 + rpmNorm * 380, now, 0.03);
      formantMid.gain.setTargetAtTime(6.5, now, 0.03);
      formantHigh.frequency.setTargetAtTime(1280 + rpmNorm * 620, now, 0.03);
      formantHigh.gain.setTargetAtTime(4.8 + v8Snarl * 3.5, now, 0.03);

      engineLowpass.frequency.setTargetAtTime(480 + rpmNorm * 1900 + load * 1500 + v8Snarl * 900, now, 0.02);
      airRolloff.frequency.setTargetAtTime(2600 + rpmNorm * 950, now, 0.03);

      pulseFilter.frequency.setTargetAtTime(420 + rpmNorm * 1050 + load * 420, now, 0.02);
      const pulseAmt = physicsState.crashed ? 0 : (0.055 + load * 0.13 + v8Snarl * 0.08 + blipBoost * 0.15) * modeScale;
      pulseGain.gain.setTargetAtTime(pulseAmt, now, 0.02);
      pulseModDepth.gain.setTargetAtTime(pulseAmt * 0.85, now, 0.02);

      itbFilter.frequency.setTargetAtTime(560 + rpmNorm * 1200 + load * 400, now, 0.02);
      const itbLevel = physicsState.crashed ? 0 : (load * (0.06 + rpmNorm * 0.12) + blipBoost * 0.16) * modeScale;
      itbGain.gain.setTargetAtTime(itbLevel, now, 0.018);

      // === SIGNATURE E46 M3 GTR STRAIGHT-CUT SPUR-GEAR DOGBOX WHINE ===
      // Pitch tracks BOTH road speed AND per-gear spur tooth ratio — rises like a jet turbine under power
      // AND wails down on deceleration/engine braking (authentic straight-cut drive + coast face whine!)
      const gearMeshMult = [1, 1.32, 1.18, 1.07, 1.0, 0.94, 0.9][Math.min(6, gear)] || 1.0;
      const whineBaseFreq = 340 + (speed * 18.8 + rpmNorm * 320) * gearMeshMult;
      oscTransaxle.frequency.setTargetAtTime(whineBaseFreq, now, 0.018);
      oscGearHarm.frequency.setTargetAtTime(whineBaseFreq * 1.996, now, 0.018);
      transaxleFilter.frequency.setTargetAtTime(Math.min(3400, whineBaseFreq * 1.35), now, 0.025);

      const speedActive = Math.min(1, speed / 14);
      // Whines prominently under throttle AND stays hauntingly loud on lift-off/decel!
      const driveOrCoast = 0.62 + load * 0.45 + (physicsState.brake > 0.1 ? 0.2 : 0);
      const m3WhineGain =
        !physicsState.crashed
          ? speedActive * (0.085 + rpmNorm * 0.075) * driveOrCoast * modeScale
          : 0;
      gainTransaxle.gain.setTargetAtTime(m3WhineGain, now, 0.025);
      gainGearHarm.gain.setTargetAtTime(m3WhineGain * 0.44, now, 0.025);

      const targetEngGain = physicsState.crashed ? 0.03 : (0.15 + load * 0.18 + rpmNorm * 0.13 + v8Snarl * 0.07) * modeScale;
      engineBusGain.gain.setTargetAtTime(targetEngGain, now, 0.025);
    } else if (carId === 'elantra') {
      // ==== HYUNDAI ELANTRA MD 2016 — 400 KM/H BUILT TURBO SLEEPER ====
      const fBase = fCrank * 1.0;
      const f2nd = fCrank * 2.0;

      oscBankL.frequency.setTargetAtTime(fBase, now, 0.014);
      oscBankR.frequency.setTargetAtTime(fBase * 1.005, now, 0.014);
      oscHighOrder.frequency.setTargetAtTime(fBase * 0.999, now, 0.014);
      oscSubPulse.frequency.setTargetAtTime(f2nd, now, 0.016);
      oscPulseLfo.frequency.setTargetAtTime(Math.min(340, f2nd * 1.1), now, 0.016);

      fmFilter.frequency.setTargetAtTime(65 + rpmNorm * 150, now, 0.03);
      fmRoughnessGain.gain.setTargetAtTime(fBase * (0.045 + load * 0.04), now, 0.025);

      const boostZone = Math.max(0, Math.min(1, (rpmVal - 3000) / 3400));
      gainBankL.gain.setTargetAtTime(0.56 - boostZone * 0.12, now, 0.025);
      gainBankR.gain.setTargetAtTime(0.48, now, 0.025);
      gainHighOrder.gain.setTargetAtTime(0.14 + boostZone * (0.56 + load * 0.28), now, 0.02);
      gainSubPulse.gain.setTargetAtTime(0.48 - boostZone * 0.16, now, 0.03);

      formantLow.frequency.setTargetAtTime(220 + rpmNorm * 130, now, 0.03);
      formantLow.gain.setTargetAtTime(5.6, now, 0.03);
      formantMid.frequency.setTargetAtTime(600 + rpmNorm * 420, now, 0.03);
      formantMid.gain.setTargetAtTime(6.2 + boostZone * 2.0, now, 0.03);
      formantHigh.frequency.setTargetAtTime(1350 + rpmNorm * 720, now, 0.03);
      formantHigh.gain.setTargetAtTime(4.2 + boostZone * 3.8, now, 0.03);

      engineLowpass.frequency.setTargetAtTime(520 + rpmNorm * 2100 + load * 1500 + boostZone * 1100, now, 0.02);
      airRolloff.frequency.setTargetAtTime(2700 + rpmNorm * 950, now, 0.03);

      pulseFilter.frequency.setTargetAtTime(460 + rpmNorm * 1100 + load * 480, now, 0.02);
      const pulseAmt = physicsState.crashed ? 0 : (0.05 + load * 0.13 + boostZone * 0.09 + blipBoost * 0.15) * modeScale;
      pulseGain.gain.setTargetAtTime(pulseAmt, now, 0.02);
      pulseModDepth.gain.setTargetAtTime(pulseAmt * 0.85, now, 0.02);

      // High-flow open-cone turbo intake suction
      itbFilter.frequency.setTargetAtTime(820 + rpmNorm * 1850 + load * 620, now, 0.02);
      const itbLevel = physicsState.crashed ? 0 : (load * (0.075 + rpmNorm * 0.15 + boostZone * 0.08) + blipBoost * 0.18) * modeScale;
      itbGain.gain.setTargetAtTime(itbLevel, now, 0.018);

      // === BIG-TURBO SPOOL WHISTLE (Garrett GTX 35+ PSI Spool!) ===
      const boostAmount = Math.max(0, Math.min(1, load * (0.28 + rpmNorm * 0.92)));
      const turboFreq = 1280 + rpmNorm * 1650 + boostAmount * 980;
      oscTransaxle.frequency.setTargetAtTime(turboFreq, now, 0.03);
      oscGearHarm.frequency.setTargetAtTime(turboFreq * 1.498, now, 0.03);
      transaxleFilter.frequency.setTargetAtTime(Math.min(4400, turboFreq * 1.15), now, 0.03);

      const turboGain = !physicsState.crashed ? boostAmount * (0.048 + boostZone * 0.045) * modeScale : 0;
      gainTransaxle.gain.setTargetAtTime(turboGain, now, 0.035);
      gainGearHarm.gain.setTargetAtTime(turboGain * 0.36, now, 0.035);

      const targetEngGain = physicsState.crashed ? 0.03 : (0.16 + load * 0.19 + rpmNorm * 0.14 + boostZone * 0.08) * modeScale;
      engineBusGain.gain.setTargetAtTime(targetEngGain, now, 0.024);
    } else {
      // ==== PORSCHE 911 GT3 RS 4.0L FLAT-SIX (9,000 RPM) ====
      const fBase = fCrank * 1.5;
      const f3rd = fCrank * 3.0;

      oscBankL.frequency.setTargetAtTime(fBase, now, 0.014);
      oscBankR.frequency.setTargetAtTime(fBase * 1.0055, now, 0.014);
      oscHighOrder.frequency.setTargetAtTime(fBase * 0.9985, now, 0.014);
      oscSubPulse.frequency.setTargetAtTime(f3rd, now, 0.016);
      oscPulseLfo.frequency.setTargetAtTime(f3rd, now, 0.016);

      fmFilter.frequency.setTargetAtTime(75 + rpmNorm * 135, now, 0.03);
      fmRoughnessGain.gain.setTargetAtTime(fBase * (0.034 + load * 0.028), now, 0.025);

      const valveOpen = Math.max(0, Math.min(1, (rpmVal - 4200) / 2200));
      const screamZone = Math.max(0, Math.min(1, (rpmVal - 5600) / 3200));

      gainBankL.gain.setTargetAtTime(0.56 - screamZone * 0.14, now, 0.025);
      gainBankR.gain.setTargetAtTime(0.46 + valveOpen * 0.08 - screamZone * 0.1, now, 0.025);
      gainHighOrder.gain.setTargetAtTime(0.06 + valveOpen * 0.22 + screamZone * (0.48 + load * 0.28), now, 0.02);
      gainSubPulse.gain.setTargetAtTime(0.36 - screamZone * 0.18, now, 0.03);

      formantLow.frequency.setTargetAtTime(260, now, 0.03);
      formantLow.gain.setTargetAtTime(4.5, now, 0.03);
      formantMid.frequency.setTargetAtTime(640 + rpmNorm * 480, now, 0.03);
      formantMid.gain.setTargetAtTime(6.0, now, 0.03);
      formantHigh.frequency.setTargetAtTime(1480 + rpmNorm * 1150, now, 0.03);
      formantHigh.gain.setTargetAtTime(4.0 + valveOpen * 4.5 + screamZone * 4.0, now, 0.03);

      engineLowpass.frequency.setTargetAtTime(520 + rpmNorm * 2600 + load * 2000 + screamZone * 1600, now, 0.02);
      airRolloff.frequency.setTargetAtTime(2900 + rpmNorm * 950, now, 0.03);

      pulseFilter.frequency.setTargetAtTime(460 + rpmNorm * 1450 + load * 520, now, 0.02);
      const pulseAmt = physicsState.crashed ? 0 : (0.04 + load * 0.12 + screamZone * 0.09 + blipBoost * 0.14) * modeScale;
      pulseGain.gain.setTargetAtTime(pulseAmt, now, 0.02);
      pulseModDepth.gain.setTargetAtTime(pulseAmt * 0.85, now, 0.02);

      itbFilter.frequency.setTargetAtTime(680 + rpmNorm * 1650 + load * 520, now, 0.02);
      const itbLevel = physicsState.crashed ? 0 : (load * (0.06 + rpmNorm * 0.14 + valveOpen * 0.08) + blipBoost * 0.18) * modeScale;
      itbGain.gain.setTargetAtTime(itbLevel, now, 0.018);

      oscTransaxle.frequency.setTargetAtTime(580 + speed * 27.0, now, 0.035);
      oscGearHarm.frequency.setTargetAtTime(1160 + speed * 54.0, now, 0.035);
      transaxleFilter.frequency.setTargetAtTime(1150 + speed * 18, now, 0.04);
      const gt3Whine = isPlaying && !physicsState.crashed ? Math.min(0.022, (speed / 88) * (0.008 + load * 0.014)) : 0;
      gainTransaxle.gain.setTargetAtTime(gt3Whine, now, 0.04);
      gainGearHarm.gain.setTargetAtTime(gt3Whine * 0.2, now, 0.04);

      const targetEngGain = physicsState.crashed ? 0.03 : (0.14 + load * 0.18 + rpmNorm * 0.14 + screamZone * 0.08) * modeScale;
      engineBusGain.gain.setTargetAtTime(targetEngGain, now, 0.025);
    }

    // Shared redline spark-cut limiter gate
    if (now >= shiftCutUntil) {
      if (physicsState.onLimiter && isPlaying) {
        const sparkOn = Math.sin(physicsState.limiterPhase * Math.PI * 2) > 0;
        cutGain.gain.setTargetAtTime(sparkOn ? 1.0 : 0.12, now, 0.003);
      } else {
        cutGain.gain.setTargetAtTime(1.0, now, 0.012);
      }
    }

    // Tire screech & aero wind
    const screechAmt = isPlaying && !physicsState.crashed ? physicsState.driftIntensity * 0.105 : 0;
    screechFilter.frequency.setTargetAtTime(1180 + physicsState.driftIntensity * 520, now, 0.06);
    screechGain.gain.setTargetAtTime(screechAmt, now, 0.05);

    const speedNorm = Math.max(0, (speed - 32) / 62);
    const windAmt = isPlaying ? speedNorm * speedNorm * 0.095 : 0.01;
    windFilter.frequency.setTargetAtTime(380 + speedNorm * 880, now, 0.08);
    windGain.gain.setTargetAtTime(windAmt, now, 0.08);
  }

  // Realistic resonant exhaust-pipe detonation (hollow pipe thump + tight metallic snap -> highway slapback!)
  function triggerGintaniBang(startTime, volume) {
    if (!ctx || !noiseBuffer) return;

    // 1. Hollow 3-inch titanium pipe pressure wave
    const pipe = ctx.createOscillator();
    pipe.type = 'triangle';
    pipe.frequency.setValueAtTime(155, startTime);
    pipe.frequency.exponentialRampToValueAtTime(42, startTime + 0.085);

    const pg = ctx.createGain();
    pg.gain.setValueAtTime(0.42 * volume, startTime);
    pg.gain.exponentialRampToValueAtTime(0.001, startTime + 0.095);

    pipe.connect(pg);
    pg.connect(sfxBus);
    pipe.start(startTime);
    pipe.stop(startTime + 0.1);

    // 2. Tight resonant exhaust backfire bark (no harsh static hiss!)
    const barkSrc = ctx.createBufferSource();
    barkSrc.buffer = noiseBuffer;
    const barkFilt = ctx.createBiquadFilter();
    barkFilt.type = 'bandpass';
    barkFilt.frequency.setValueAtTime(760, startTime);
    barkFilt.frequency.exponentialRampToValueAtTime(220, startTime + 0.08);
    barkFilt.Q.value = 3.2;

    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.44 * volume, startTime);
    bg.gain.exponentialRampToValueAtTime(0.001, startTime + 0.09);

    barkSrc.connect(barkFilt);
    barkFilt.connect(bg);
    bg.connect(sfxBus);
    barkSrc.start(startTime, Math.random() * 1.1, 0.1);

    // 3. Crisp metallic pipe crack
    const snapSrc = ctx.createBufferSource();
    snapSrc.buffer = noiseBuffer;
    const snapFilt = ctx.createBiquadFilter();
    snapFilt.type = 'bandpass';
    snapFilt.frequency.setValueAtTime(1950, startTime + 0.002);
    snapFilt.frequency.exponentialRampToValueAtTime(780, startTime + 0.036);
    snapFilt.Q.value = 3.6;

    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.25 * volume, startTime + 0.002);
    sg.gain.exponentialRampToValueAtTime(0.001, startTime + 0.042);

    snapSrc.connect(snapFilt);
    snapFilt.connect(sg);
    sg.connect(sfxBus);
    snapSrc.start(startTime + 0.002, Math.random() * 1.1, 0.048);
  }

  // Upshift acoustics tailored to each transmission (7-PDK vs 7-ISR vs 6-SEQ Dogbox)
  function playPDKUpshift(rpmNorm = 0.92) {
    if (!unlocked || !ctx || ctx.state !== 'running' || muted || !noiseBuffer) return;
    const now = ctx.currentTime;

    if (carId === 'svj') {
      // 78ms brutal single-clutch ISR Corsa fuel-cut + hollow resonant Gintani cannon crack!
      shiftCutUntil = now + 0.092;
      cutGain.gain.cancelScheduledValues(now);
      cutGain.gain.setValueAtTime(cutGain.gain.value, now);
      cutGain.gain.linearRampToValueAtTime(0.05, now + 0.005);
      cutGain.gain.setValueAtTime(0.05, now + 0.072);
      cutGain.gain.linearRampToValueAtTime(1.0, now + 0.088);

      triggerGintaniBang(now + 0.01, 0.85 + rpmNorm * 0.3);
      return;
    }

    if (carId === 'm3gtr') {
      // 56ms ALMS sequential dogbox cut + sharp mechanical dog-ring CLACK & V8 exhaust pop!
      shiftCutUntil = now + 0.068;
      cutGain.gain.cancelScheduledValues(now);
      cutGain.gain.setValueAtTime(cutGain.gain.value, now);
      cutGain.gain.linearRampToValueAtTime(0.08, now + 0.004);
      cutGain.gain.setValueAtTime(0.08, now + 0.048);
      cutGain.gain.linearRampToValueAtTime(1.0, now + 0.064);

      // Mechanical sequential dog-ring metallic CLACK!
      const clack = ctx.createOscillator();
      clack.type = 'triangle';
      clack.frequency.setValueAtTime(920, now + 0.012);
      clack.frequency.exponentialRampToValueAtTime(240, now + 0.042);
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.22, now + 0.012);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.048);
      clack.connect(cg);
      cg.connect(mixBus);
      clack.start(now + 0.012);
      clack.stop(now + 0.052);

      // Side-exit V8 exhaust bark
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(420, now);
      filt.frequency.exponentialRampToValueAtTime(135, now + 0.075);
      filt.Q.value = 2.6;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.38, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
      src.connect(filt);
      filt.connect(g);
      g.connect(sfxBus);
      src.start(now, Math.random() * 1.1, 0.092);
      return;
    }

    if (carId === 'elantra') {
      // 44ms built 6-DCT turbo upshift: sharp fuel-cut pop + crisp blow-off valve chirp!
      shiftCutUntil = now + 0.056;
      cutGain.gain.cancelScheduledValues(now);
      cutGain.gain.setValueAtTime(cutGain.gain.value, now);
      cutGain.gain.linearRampToValueAtTime(0.06, now + 0.004);
      cutGain.gain.setValueAtTime(0.06, now + 0.038);
      cutGain.gain.linearRampToValueAtTime(1.0, now + 0.052);

      // Turbo downpipe exhaust bark
      const popSrc = ctx.createBufferSource();
      popSrc.buffer = noiseBuffer;
      const popFilt = ctx.createBiquadFilter();
      popFilt.type = 'bandpass';
      popFilt.frequency.setValueAtTime(480 + rpmNorm * 220, now);
      popFilt.frequency.exponentialRampToValueAtTime(150, now + 0.075);
      popFilt.Q.value = 2.6;
      const pg = ctx.createGain();
      pg.gain.setValueAtTime(0.36, now);
      pg.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
      popSrc.connect(popFilt);
      popFilt.connect(pg);
      pg.connect(sfxBus);
      popSrc.start(now, Math.random() * 1.1, 0.095);

      // Crisp blow-off valve "TSSSH!" release
      const bovSrc = ctx.createBufferSource();
      bovSrc.buffer = noiseBuffer;
      const bovFilt = ctx.createBiquadFilter();
      bovFilt.type = 'bandpass';
      bovFilt.frequency.setValueAtTime(3400, now + 0.006);
      bovFilt.frequency.exponentialRampToValueAtTime(1450, now + 0.095);
      bovFilt.Q.value = 4.2;
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.01, now + 0.006);
      bg.gain.linearRampToValueAtTime(0.24, now + 0.018);
      bg.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      bovSrc.connect(bovFilt);
      bovFilt.connect(bg);
      bg.connect(mixBus);
      bovSrc.start(now + 0.006, Math.random() * 1.1, 0.12);
      return;
    }

    // 42ms Porsche 911 GT3 RS PDK dual-clutch spark-cut "BRAP-CRACK!"
    shiftCutUntil = now + 0.064;
    cutGain.gain.cancelScheduledValues(now);
    cutGain.gain.setValueAtTime(cutGain.gain.value, now);
    cutGain.gain.linearRampToValueAtTime(0.08, now + 0.004);
    cutGain.gain.setValueAtTime(0.08, now + 0.04);
    cutGain.gain.linearRampToValueAtTime(1.0, now + 0.058);

    const intensity = 0.78 + rpmNorm * 0.42;

    const barkSrc = ctx.createBufferSource();
    barkSrc.buffer = noiseBuffer;
    const barkFilt = ctx.createBiquadFilter();
    barkFilt.type = 'bandpass';
    barkFilt.frequency.setValueAtTime(540 + rpmNorm * 240, now);
    barkFilt.frequency.exponentialRampToValueAtTime(140, now + 0.08);
    barkFilt.Q.value = 2.4;

    const barkGain = ctx.createGain();
    barkGain.gain.setValueAtTime(0.01, now);
    barkGain.gain.linearRampToValueAtTime(0.42 * intensity, now + 0.006);
    barkGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    barkSrc.connect(barkFilt);
    barkFilt.connect(barkGain);
    barkGain.connect(sfxBus);
    barkSrc.start(now, Math.random() * 1.2, 0.1);

    const crackSrc = ctx.createBufferSource();
    crackSrc.buffer = noiseBuffer;
    const crackFilt = ctx.createBiquadFilter();
    crackFilt.type = 'bandpass';
    crackFilt.frequency.setValueAtTime(2100, now + 0.004);
    crackFilt.frequency.exponentialRampToValueAtTime(720, now + 0.048);
    crackFilt.Q.value = 3.0;

    const crackGain = ctx.createGain();
    crackGain.gain.setValueAtTime(0.3 * intensity, now + 0.004);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.056);

    crackSrc.connect(crackFilt);
    crackFilt.connect(crackGain);
    crackGain.connect(sfxBus);
    crackSrc.start(now + 0.004, Math.random() * 1.2, 0.062);
  }

  // Downshift rev-match blip
  function playPDKDownshift(rpmNorm = 0.78) {
    if (!unlocked || !ctx || ctx.state !== 'running' || muted || !noiseBuffer) return;
    const now = ctx.currentTime;

    if (carId === 'svj') {
      const blipSrc = ctx.createBufferSource();
      blipSrc.buffer = noiseBuffer;
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(640 + rpmNorm * 320, now);
      filt.frequency.exponentialRampToValueAtTime(1480 + rpmNorm * 420, now + 0.06);
      filt.frequency.exponentialRampToValueAtTime(480, now + 0.18);
      filt.Q.value = 2.8;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.01, now);
      g.gain.linearRampToValueAtTime(0.34, now + 0.025);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
      blipSrc.connect(filt);
      filt.connect(g);
      g.connect(sfxBus);
      blipSrc.start(now, Math.random() * 1.1, 0.2);

      // Hollow Gintani pop after the blip!
      triggerGintaniBang(now + 0.09, 0.65);
      return;
    }

    const blipSrc = ctx.createBufferSource();
    blipSrc.buffer = noiseBuffer;
    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(carId === 'm3gtr' ? 460 + rpmNorm * 280 : 560 + rpmNorm * 360, now);
    filt.frequency.exponentialRampToValueAtTime(carId === 'm3gtr' ? 1120 + rpmNorm * 380 : 1380 + rpmNorm * 520, now + 0.055);
    filt.frequency.exponentialRampToValueAtTime(380, now + 0.15);
    filt.Q.value = 2.6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.32, now + 0.028);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    blipSrc.connect(filt);
    filt.connect(g);
    g.connect(sfxBus);
    blipSrc.start(now, Math.random() * 1.1, 0.17);
  }

  // Lift-off exhaust overrun pops
  function playLiftOffOverrun() {
    if (!unlocked || !ctx || ctx.state !== 'running' || muted || !noiseBuffer) return;
    const now = ctx.currentTime;
    if (now - lastOverrunTime < 0.42) return;
    lastOverrunTime = now;

    if (carId === 'svj') {
      // Signature Gintani hollow pipe pop-pop-bang overrun salvo!
      const offsets = [0.035, 0.11, 0.205, 0.31];
      const vols = [0.58, 0.48, 0.66, 0.42];
      for (let i = 0; i < offsets.length; i++) {
        triggerGintaniBang(now + offsets[i] + Math.random() * 0.018, vols[i]);
      }
      return;
    }

    if (carId === 'elantra') {
      // Iconic big-turbo compressor surge flutter ("STU-TU-TU-TU!") + exhaust crackle!
      const flutterOffsets = [0.015, 0.075, 0.145, 0.225];
      const flutterFreqs = [2950, 2400, 1880, 1420];
      const flutterVols = [0.26, 0.22, 0.17, 0.12];
      for (let i = 0; i < flutterOffsets.length; i++) {
        const t = now + flutterOffsets[i];
        const src = ctx.createBufferSource();
        src.buffer = noiseBuffer;
        const filt = ctx.createBiquadFilter();
        filt.type = 'bandpass';
        filt.frequency.setValueAtTime(flutterFreqs[i], t);
        filt.frequency.exponentialRampToValueAtTime(flutterFreqs[i] * 0.62, t + 0.055);
        filt.Q.value = 5.4;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.008, t);
        g.gain.linearRampToValueAtTime(flutterVols[i], t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.062);
        src.connect(filt);
        filt.connect(g);
        g.connect(mixBus);
        src.start(t, Math.random() * 1.1, 0.068);
      }
      // Two subtle downpipe overrun pops underneath
      for (let j = 0; j < 2; j++) {
        const tp = now + 0.05 + j * 0.095;
        const pSrc = ctx.createBufferSource();
        pSrc.buffer = noiseBuffer;
        const pFilt = ctx.createBiquadFilter();
        pFilt.type = 'bandpass';
        pFilt.frequency.setValueAtTime(720 + Math.random() * 340, tp);
        pFilt.Q.value = 3.0;
        const pg = ctx.createGain();
        pg.gain.setValueAtTime(0.2 - j * 0.05, tp);
        pg.gain.exponentialRampToValueAtTime(0.001, tp + 0.055);
        pSrc.connect(pFilt);
        pFilt.connect(pg);
        pg.connect(sfxBus);
        pSrc.start(tp, Math.random() * 1.1, 0.06);
      }
      return;
    }

    const pops = carId === 'm3gtr' ? 3 : 2 + (Math.random() < 0.5 ? 1 : 0);
    for (let i = 0; i < pops; i++) {
      const t = now + 0.025 + i * (0.048 + Math.random() * 0.03);
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime((carId === 'm3gtr' ? 620 : 880) + Math.random() * 520, t);
      filt.Q.value = 3.2;
      const g = ctx.createGain();
      g.gain.setValueAtTime((carId === 'm3gtr' ? 0.22 : 0.16) - i * 0.035, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.052);
      src.connect(filt);
      filt.connect(g);
      g.connect(sfxBus);
      src.start(t, Math.random() * 1.2, 0.058);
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
    wg.gain.linearRampToValueAtTime(0.18 + tier * 0.03, now + 0.045);
    wg.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    src.connect(filt);
    filt.connect(wg);
    wg.connect(mixBus);
    src.start(now, Math.random() * 1.0, 0.28);

    const ping = ctx.createOscillator();
    ping.type = 'triangle';
    const pitchBase = 520 + Math.min(combo, 12) * 52 + (tier - 1) * 80;
    ping.frequency.setValueAtTime(pitchBase, now);
    ping.frequency.exponentialRampToValueAtTime(pitchBase * 1.26, now + 0.13);
    const pg = ctx.createGain();
    pg.gain.setValueAtTime(0.085, now);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
    ping.connect(pg);
    pg.connect(mixBus);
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
    g.gain.setValueAtTime(Math.min(0.2, 0.075 + intensity * 0.12), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    src.connect(filt);
    filt.connect(g);
    g.connect(mixBus);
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
    tg.gain.setValueAtTime(0.48, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    thud.connect(tg);
    tg.connect(mixBus);
    thud.start(now);
    thud.stop(now + 0.44);

    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(2600, now);
    filt.frequency.exponentialRampToValueAtTime(220, now + 0.48);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.4, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    src.connect(filt);
    filt.connect(ng);
    ng.connect(mixBus);
    src.start(now, 0, 0.52);
  }

  return {
    unlock,
    setCar,
    setVolume,
    getVolume,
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
