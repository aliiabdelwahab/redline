// Procedural 992 Porsche 911 GT3 RS 4.0L Flat-Six + 7-Speed PDK Web Audio Synth
// Uses phase-locked custom PeriodicWave flat-six wavetables, combustion pulse AM,
// VarioCam exhaust-valve harmonic crossfade, ITB intake roar, and 42ms PDK spark-cut shifts.
// Unlocked safely on the first user gesture; zero per-frame node allocations.

export function createAudio() {
  let ctx = null;
  let unlocked = false;
  let muted = false;

  // Persistent engine & cabin DSP nodes
  let masterGain = null;
  let cutGain = null; // 42ms PDK spark-cut & 9,000 RPM ignition-cut rev-limiter gate
  let engineBusGain = null;
  let engineLowpass = null;
  let formantBoxer = null;
  let formantMid = null;
  let formantTitanium = null;

  // Phase-locked Flat-Six PeriodicWave oscillators (fundamental = 1.5x crank = 25 Hz -> 225 Hz)
  // Harmonics inside the wavetable align strictly to 1.5x, 3x, 4.5x, 6x, 7.5x, 9x, 12x crank!
  let oscBankL = null; // Left 3-cyl bank (warm boxer body + primary 3rd/6th order)
  let oscBankR = null; // Right 3-cyl bank (micro-detuned opposing header phase beat)
  let oscVarioCam = null; // High-RPM GT3 RS VarioCam scream wavetable (heavy 6th/9th/12th orders!)
  let oscSubPulse = null; // Deep 3rd-order exhaust chest punch
  let oscTransaxle = null; // Subtle motorsport PDK straight-cut gear whine

  // Exhaust combustion pulse modulator (AM-modulates filtered noise at exact cylinder firing rate!)
  let oscPulseLfo = null;
  let pulseModDepth = null;
  let pulseFilter = null;
  let pulseGain = null;

  // Dynamic harmonic crossfade gains
  let gainBankL = null;
  let gainBankR = null;
  let gainVarioCam = null;
  let gainSubPulse = null;
  let gainTransaxle = null;

  // Noise buses (ITB intake roar + tire screech + aero wind)
  let noiseBuffer = null;
  let itbFilter = null;
  let itbGain = null;
  let screechFilter = null;
  let screechGain = null;
  let windFilter = null;
  let windGain = null;

  let lastScrapeTime = 0;
  let lastOverrunTime = 0;
  let pdkCutUntil = 0;

  // Custom phase-locked Fourier wavetable for 4.0L Naturally-Aspirated Flat-Six (base = 1.5x crank)
  // Index k corresponds to (k * 1.5) crank order:
  // k=1 -> 1.5x (boxer pulse), k=2 -> 3.0x (primary firing), k=3 -> 4.5x (Porsche rasp),
  // k=4 -> 6.0x (dominant flat-6 howl), k=6 -> 9.0x (scream), k=8 -> 12.0x (titanium ring)
  function createBoxerBodyWave(audioCtx) {
    const size = 16;
    const real = new Float32Array(size);
    const imag = new Float32Array(size);
    // Warm muscular flat-6 spectrum with authentic 3rd/4.5th/6th order character
    imag[1] = 0.24; // 1.5x boxer thrum
    imag[2] = 1.0;  // 3.0x primary firing fundamental
    imag[3] = 0.34; // 4.5x unmistakable Porsche flat-6 metallic rasp
    imag[4] = 0.78; // 6.0x signature flat-6 howl
    imag[5] = 0.16; // 7.5x mechanical grit
    imag[6] = 0.42; // 9.0x race exhaust upper harmonic
    imag[7] = 0.08;
    imag[8] = 0.24; // 12.0x titanium shimmer
    imag[10] = 0.12;
    imag[12] = 0.08;
    // Slight phase offset on odd harmonics for authentic acoustic bite
    real[3] = 0.14;
    real[4] = -0.18;
    real[6] = 0.16;
    return audioCtx.createPeriodicWave(real, imag, { disableNormalization: false });
  }

  // High-RPM 992 GT3 RS VarioCam / Open-Valve Titanium Scream wavetable (swells 5,500 -> 9,000 RPM!)
  function createGT3ScreamWave(audioCtx) {
    const size = 18;
    const real = new Float32Array(size);
    const imag = new Float32Array(size);
    imag[2] = 0.45; // 3.0x
    imag[3] = 0.38; // 4.5x Cup-car rasp
    imag[4] = 1.0;  // 6.0x howling banshee core!
    imag[5] = 0.22; // 7.5x
    imag[6] = 0.88; // 9.0x soaring 9,000 RPM scream!
    imag[8] = 0.56; // 12.0x center-exit titanium shriek!
    imag[9] = 0.14;
    imag[10] = 0.30;
    imag[12] = 0.20;
    imag[14] = 0.11;
    real[4] = 0.22;
    real[6] = -0.25;
    real[8] = 0.18;
    return audioCtx.createPeriodicWave(real, imag, { disableNormalization: false });
  }

  function makeAsymmetricExhaustCurve() {
    const samples = 512;
    const curve = new Float32Array(samples);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      // Smooth valve-open header saturation (rich harmonic density without harsh square clipping)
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
    masterGain.gain.value = muted ? 0 : 0.85;
    masterGain.connect(compressor);
    compressor.connect(ctx.destination);

    // ---- 992 GT3 RS Exhaust & Header Resonance Chain ----
    const exhaustShaper = ctx.createWaveShaper();
    exhaustShaper.curve = makeAsymmetricExhaustCurve();
    exhaustShaper.oversample = '2x';

    // 3-band sculpted acoustic exhaust formants (gives authentic GT3 RS metallic pipe resonance)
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

    // Dedicated ignition-cut gate for violent 42ms PDK upshifts & 9,000 RPM limiter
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

    // Build custom phase-locked Flat-Six PeriodicWaves (fallback safely to sawtooth if mocked)
    const hasPeriodicWave = typeof ctx.createPeriodicWave === 'function';
    const boxerWave = hasPeriodicWave ? createBoxerBodyWave(ctx) : null;
    const screamWave = hasPeriodicWave ? createGT3ScreamWave(ctx) : null;

    // 1. Left Bank Flat-6 Oscillator (base = 1.5x crank; internal 2nd harmonic = 3x firing!)
    oscBankL = ctx.createOscillator();
    if (boxerWave && typeof oscBankL.setPeriodicWave === 'function') {
      oscBankL.setPeriodicWave(boxerWave);
    } else {
      oscBankL.type = 'sawtooth';
    }
    oscBankL.frequency.value = 25;
    gainBankL = ctx.createGain();
    gainBankL.gain.value = 0.56;
    oscBankL.connect(gainBankL);
    gainBankL.connect(exhaustShaper);

    // 2. Right Bank Flat-6 Oscillator (micro-detuned opposing cylinder bank header resonance)
    oscBankR = ctx.createOscillator();
    if (boxerWave && typeof oscBankR.setPeriodicWave === 'function') {
      oscBankR.setPeriodicWave(boxerWave);
    } else {
      oscBankR.type = 'sawtooth';
    }
    oscBankR.frequency.value = 25.12;
    gainBankR = ctx.createGain();
    gainBankR.gain.value = 0.48;
    oscBankR.connect(gainBankR);
    gainBankR.connect(exhaustShaper);

    // 3. High-RPM VarioCam GT3 RS Scream Oscillator (crossfades aggressively 5,500 -> 9,000 RPM!)
    oscVarioCam = ctx.createOscillator();
    if (screamWave && typeof oscVarioCam.setPeriodicWave === 'function') {
      oscVarioCam.setPeriodicWave(screamWave);
    } else {
      oscVarioCam.type = 'sawtooth';
    }
    oscVarioCam.frequency.value = 25;
    gainVarioCam = ctx.createGain();
    gainVarioCam.gain.value = 0.05;
    oscVarioCam.connect(gainVarioCam);
    gainVarioCam.connect(exhaustShaper);

    // 4. Clean 3rd-order low-end firing chest punch (bypasses waveshaper for tight weight)
    oscSubPulse = ctx.createOscillator();
    oscSubPulse.type = 'triangle';
    oscSubPulse.frequency.value = 50;
    gainSubPulse = ctx.createGain();
    gainSubPulse.gain.value = 0.34;
    oscSubPulse.connect(gainSubPulse);
    gainSubPulse.connect(engineLowpass);

    // 5. Straight-cut motorsport PDK transaxle whine
    oscTransaxle = ctx.createOscillator();
    oscTransaxle.type = 'sine';
    oscTransaxle.frequency.value = 720;
    gainTransaxle = ctx.createGain();
    gainTransaxle.gain.value = 0.0;
    oscTransaxle.connect(gainTransaxle);
    gainTransaxle.connect(masterGain);

    oscBankL.start();
    oscBankR.start();
    oscVarioCam.start();
    oscSubPulse.start();
    oscTransaxle.start();

    // ---- Shared Pre-Allocated Noise Buffer ----
    noiseBuffer = createNoiseBuffer(ctx);

    // 6. Firing-Rate AM-Modulated Exhaust Gas Pulse Texture (organic physical exhaust rip!)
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
    oscPulseLfo.frequency.value = 50; // tracks exact 3rd-order cylinder firing rate!
    pulseModDepth = ctx.createGain();
    pulseModDepth.gain.value = 0.05;
    oscPulseLfo.connect(pulseModDepth);
    pulseModDepth.connect(pulseGain.gain);
    oscPulseLfo.start();

    pulseSrc.connect(pulseFilter);
    pulseFilter.connect(pulseGain);
    pulseGain.connect(cutGain);
    pulseSrc.start();

    // 7. Individual Throttle Bodies (ITB) intake induction snarl behind cabin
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

    // High-speed aero wind bus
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
  }

  function setMuted(isMuted) {
    muted = Boolean(isMuted);
    if (ctx && masterGain) {
      masterGain.gain.setTargetAtTime(muted ? 0 : 0.85, ctx.currentTime, 0.04);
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

    const now = ctx.currentTime;
    const rpmVal = physicsState.rpmValue || 1000 + physicsState.rpm * 8000;
    const rpmNorm = physicsState.rpm; // 0..1 across 1,000..9,000 RPM
    const blipBoost = physicsState.blipTimer > 0 ? Math.min(1, physicsState.blipTimer / 0.13) : 0;
    const load = Math.max(physicsState.throttle, blipBoost);
    const speed = physicsState.speed;

    const modeScale = isPlaying ? 1.0 : 0.25;

    // Exact 4.0L Flat-Six crankshaft frequencies (1,000 -> 9,000 RPM)
    const fCrank = rpmVal / 60; // 16.67 Hz .. 150.0 Hz
    const fBase = fCrank * 1.5; // 25.0 Hz .. 225.0 Hz (PeriodicWave fundamental; h2=3x=450Hz, h4=6x=900Hz, h6=9x=1350Hz!)
    const f3rd = fCrank * 3.0;  // 50.0 Hz .. 450.0 Hz (cylinder firing rate)

    // Ultra-snappy frequency tracking (14ms) so PDK instant gear drops & rev-match blips sound razor-sharp!
    oscBankL.frequency.setTargetAtTime(fBase, now, 0.014);
    oscBankR.frequency.setTargetAtTime(fBase * 1.0055, now, 0.014);
    oscVarioCam.frequency.setTargetAtTime(fBase * 0.9985, now, 0.014);
    oscSubPulse.frequency.setTargetAtTime(f3rd, now, 0.016);
    oscPulseLfo.frequency.setTargetAtTime(f3rd, now, 0.016);

    // Dramatic VarioCam & Exhaust Valve progression (snaps open above 4,500 & screams 6,000 -> 9,000 RPM!)
    const valveOpen = Math.max(0, Math.min(1, (rpmVal - 4200) / 2200));
    const screamZone = Math.max(0, Math.min(1, (rpmVal - 5600) / 3200));

    gainBankL.gain.setTargetAtTime(0.56 - screamZone * 0.14, now, 0.025);
    gainBankR.gain.setTargetAtTime(0.46 + valveOpen * 0.08 - screamZone * 0.1, now, 0.025);
    // VarioCam GT3 RS screaming wavetable erupts above 5,600 RPM!
    gainVarioCam.gain.setTargetAtTime(0.06 + valveOpen * 0.22 + screamZone * (0.48 + load * 0.28), now, 0.02);
    gainSubPulse.gain.setTargetAtTime(0.36 - screamZone * 0.18, now, 0.03);

    // Titanium exhaust formants & valve-open lowpass
    formantMid.frequency.setTargetAtTime(640 + rpmNorm * 480, now, 0.03);
    formantTitanium.frequency.setTargetAtTime(1480 + rpmNorm * 1150, now, 0.03);
    formantTitanium.gain.setTargetAtTime(4.0 + valveOpen * 4.5 + screamZone * 4.0, now, 0.03);

    const cutoff = 520 + rpmNorm * 2800 + load * 2200 + screamZone * 1800;
    engineLowpass.frequency.setTargetAtTime(cutoff, now, 0.02);

    // Physical exhaust combustion air-pulse rip (AM-modulated at cylinder firing rate!)
    pulseFilter.frequency.setTargetAtTime(460 + rpmNorm * 1450 + load * 520, now, 0.02);
    const pulseAmt = physicsState.crashed
      ? 0
      : (0.04 + load * 0.12 + screamZone * 0.09 + blipBoost * 0.14) * modeScale;
    pulseGain.gain.setTargetAtTime(pulseAmt, now, 0.02);
    pulseModDepth.gain.setTargetAtTime(pulseAmt * 0.85, now, 0.02);

    // Individual Throttle Bodies (ITB) intake snarl
    itbFilter.frequency.setTargetAtTime(680 + rpmNorm * 1650 + load * 520, now, 0.02);
    const itbLevel = physicsState.crashed
      ? 0
      : (load * (0.06 + rpmNorm * 0.14 + valveOpen * 0.08) + blipBoost * 0.18) * modeScale;
    itbGain.gain.setTargetAtTime(itbLevel, now, 0.018);

    // Motorsport PDK straight-cut transaxle whine
    oscTransaxle.frequency.setTargetAtTime(580 + speed * 29.0, now, 0.035);
    const whineLevel =
      isPlaying && !physicsState.crashed
        ? Math.min(0.028, (speed / 88) * (0.01 + load * 0.018))
        : 0;
    gainTransaxle.gain.setTargetAtTime(whineLevel, now, 0.04);

    // 9,000 RPM spark-cut rev-limiter stutter (yields to scheduled PDK upshift spark-cut window)
    if (now >= pdkCutUntil) {
      if (physicsState.onLimiter && isPlaying) {
        const sparkOn = Math.sin(physicsState.limiterPhase * Math.PI * 2) > 0;
        cutGain.gain.setTargetAtTime(sparkOn ? 1.0 : 0.12, now, 0.003);
      } else {
        cutGain.gain.setTargetAtTime(1.0, now, 0.012);
      }
    }

    // Confident cockpit presence so the 911 GT3 RS flat-six dominates the mix!
    const targetEngGain = physicsState.crashed
      ? 0.03
      : (0.14 + load * 0.18 + rpmNorm * 0.14 + screamZone * 0.08) * modeScale;
    engineBusGain.gain.setTargetAtTime(targetEngGain, now, 0.025);

    // Tire screech during drift or handbrake slip
    const screechAmt = isPlaying && !physicsState.crashed ? physicsState.driftIntensity * 0.14 : 0;
    screechFilter.frequency.setTargetAtTime(1180 + physicsState.driftIntensity * 520, now, 0.06);
    screechGain.gain.setTargetAtTime(screechAmt, now, 0.05);

    // High-speed aerodynamic wind rush above ~120 km/h (kept subtle below engine scream)
    const speedNorm = Math.max(0, (speed - 32) / 60);
    const windAmt = isPlaying ? speedNorm * speedNorm * 0.1 : 0.01;
    windFilter.frequency.setTargetAtTime(380 + speedNorm * 880, now, 0.08);
    windGain.gain.setTargetAtTime(windAmt, now, 0.08);
  }

  // Unmistakable violent 42ms 992 GT3 RS PDK dual-clutch upshift ignition-cut "BRAAP-CRACK!"
  function playPDKUpshift(rpmNorm = 0.92) {
    if (!unlocked || !ctx || ctx.state !== 'running' || muted || !noiseBuffer) return;
    const now = ctx.currentTime;

    // 1. Real 42ms ignition cut directly on the engine bus!
    pdkCutUntil = now + 0.064;
    cutGain.gain.cancelScheduledValues(now);
    cutGain.gain.setValueAtTime(cutGain.gain.value, now);
    cutGain.gain.linearRampToValueAtTime(0.08, now + 0.004);
    cutGain.gain.setValueAtTime(0.08, now + 0.04);
    cutGain.gain.linearRampToValueAtTime(1.0, now + 0.058);

    const intensity = 0.78 + rpmNorm * 0.45;

    // 2. Punchy exhaust ignition-cut "BRAP" low-mid thump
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

    // 3. Sharp metallic center-exit titanium crack transient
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

  // Aggressive GT3 RS PDK rev-matched downshift throttle-blip ("BWAAP!")
  function playPDKDownshift(rpmNorm = 0.78) {
    if (!unlocked || !ctx || ctx.state !== 'running' || muted || !noiseBuffer) return;
    const now = ctx.currentTime;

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

  // Metallic GT3 RS titanium exhaust overrun crackle on high-RPM throttle lift-off
  function playLiftOffOverrun() {
    if (!unlocked || !ctx || ctx.state !== 'running' || muted || !noiseBuffer) return;
    const now = ctx.currentTime;
    if (now - lastOverrunTime < 0.42) return;
    lastOverrunTime = now;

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
