// Procedural 992 Porsche 911 GT3 RS 4.0L Flat-Six + 7-Speed PDK Web Audio Synth
// Unlocked safely on the first user gesture; zero per-frame node allocations.

export function createAudio() {
  let ctx = null;
  let unlocked = false;
  let muted = false;

  // Persistent engine & cabin DSP nodes
  let masterGain = null;
  let cutGain = null; // Dedicated spark-cut & rev-limiter gate (45ms PDK upshift cut!)
  let engineBusGain = null;
  let engineLowpass = null;
  let formantMid = null;
  let formantHigh = null;

  // Flat-six harmonic oscillators (3rd order bank A/B, 6th order wail, 1.5x boxer thrum, 4.5x rasp, 9th order scream)
  let oscBankA = null;
  let oscBankB = null;
  let osc6th = null;
  let oscBoxerLow = null;
  let oscRasp = null;
  let oscScream = null;
  let oscTransaxle = null;

  // Dynamic harmonic mix gains (VarioCam / exhaust valve progression up to 9,000 RPM)
  let gainBankA = null;
  let gainBankB = null;
  let gain6th = null;
  let gainBoxerLow = null;
  let gainRasp = null;
  let gainScream = null;
  let gainTransaxle = null;

  // Individual Throttle Bodies (ITB) intake air snarl + tire screech + high-speed wind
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

  function makeAsymmetricExhaustCurve() {
    const samples = 512;
    const curve = new Float32Array(samples);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      // Warm asymmetric titanium exhaust saturation (rich even + odd harmonics without harsh buzz)
      const shaped = Math.tanh(x * 2.55 + 0.22 * x * x) - Math.tanh(0.22 * x * x) * 0.2;
      curve[i] = shaped * 0.92;
    }
    return curve;
  }

  function createNoiseBuffer(audioCtx) {
    const length = audioCtx.sampleRate * 2;
    const buffer = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    // Lightly pink-tilted noise for richer mechanical induction & exhaust bark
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
    compressor.threshold.value = -13;
    compressor.knee.value = 16;
    compressor.ratio.value = 6.5;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.12;

    masterGain = ctx.createGain();
    masterGain.gain.value = muted ? 0 : 0.78;
    masterGain.connect(compressor);
    compressor.connect(ctx.destination);

    // ---- 992 GT3 RS Flat-Six Master Engine Chain ----
    const exhaustShaper = ctx.createWaveShaper();
    exhaustShaper.curve = makeAsymmetricExhaustCurve();
    exhaustShaper.oversample = '2x';

    // Titanium center-exit acoustic formants
    formantMid = ctx.createBiquadFilter();
    formantMid.type = 'peaking';
    formantMid.frequency.value = 650;
    formantMid.Q.value = 2.4;
    formantMid.gain.value = 5.2;

    formantHigh = ctx.createBiquadFilter();
    formantHigh.type = 'peaking';
    formantHigh.frequency.value = 1580;
    formantHigh.Q.value = 2.8;
    formantHigh.gain.value = 5.5;

    engineLowpass = ctx.createBiquadFilter();
    engineLowpass.type = 'lowpass';
    engineLowpass.frequency.value = 520;
    engineLowpass.Q.value = 1.6;

    // Dedicated ignition-cut gate for 45ms PDK upshifts & 9,000 RPM rev-limiter
    cutGain = ctx.createGain();
    cutGain.gain.value = 1.0;

    engineBusGain = ctx.createGain();
    engineBusGain.gain.value = 0.001;

    exhaustShaper.connect(formantMid);
    formantMid.connect(formantHigh);
    formantHigh.connect(engineLowpass);
    engineLowpass.connect(cutGain);
    cutGain.connect(engineBusGain);
    engineBusGain.connect(masterGain);

    // 1. Primary Firing Order (3rd order: 3 fires/rev) — Twin horizontally-opposed cylinder banks!
    oscBankA = ctx.createOscillator();
    oscBankA.type = 'sawtooth';
    oscBankA.frequency.value = 50;
    gainBankA = ctx.createGain();
    gainBankA.gain.value = 0.38;
    oscBankA.connect(gainBankA);
    gainBankA.connect(exhaustShaper);

    oscBankB = ctx.createOscillator();
    oscBankB.type = 'sawtooth';
    oscBankB.frequency.value = 50.35;
    gainBankB = ctx.createGain();
    gainBankB.gain.value = 0.34;
    oscBankB.connect(gainBankB);
    gainBankB.connect(exhaustShaper);

    // 2. Signature Flat-6 Upper Harmonic Wail (6th order: 100 Hz -> 900 Hz)
    osc6th = ctx.createOscillator();
    osc6th.type = 'sawtooth';
    osc6th.frequency.value = 100;
    gain6th = ctx.createGain();
    gain6th.gain.value = 0.2;
    osc6th.connect(gain6th);
    gain6th.connect(exhaustShaper);

    // 3. Boxer Half-Order Mechanical Thrum (1.5x crank: deep flat-6 idle & midrange punch)
    oscBoxerLow = ctx.createOscillator();
    oscBoxerLow.type = 'triangle';
    oscBoxerLow.frequency.value = 25;
    gainBoxerLow = ctx.createGain();
    gainBoxerLow.gain.value = 0.36;
    oscBoxerLow.connect(gainBoxerLow);
    gainBoxerLow.connect(engineLowpass); // bypass shaper slightly for clean low-end punch

    // 4. Cup-Car Flat-6 Metallic Rasp (4.5x crank: distinctive Porsche off-harmonic bite!)
    oscRasp = ctx.createOscillator();
    oscRasp.type = 'triangle';
    oscRasp.frequency.value = 75;
    gainRasp = ctx.createGain();
    gainRasp.gain.value = 0.14;
    oscRasp.connect(gainRasp);
    gainRasp.connect(exhaustShaper);

    // 5. VarioCam 9th-Order High-RPM Titanium Banshee Scream (swells 6,000 -> 9,000 RPM!)
    oscScream = ctx.createOscillator();
    oscScream.type = 'triangle';
    oscScream.frequency.value = 150;
    gainScream = ctx.createGain();
    gainScream.gain.value = 0.04;
    oscScream.connect(gainScream);
    gainScream.connect(exhaustShaper);

    // 6. Subtle Motorsport PDK Transaxle / Gear Whine
    oscTransaxle = ctx.createOscillator();
    oscTransaxle.type = 'sine';
    oscTransaxle.frequency.value = 720;
    gainTransaxle = ctx.createGain();
    gainTransaxle.gain.value = 0.0;
    oscTransaxle.connect(gainTransaxle);
    gainTransaxle.connect(masterGain);

    oscBankA.start();
    oscBankB.start();
    osc6th.start();
    oscBoxerLow.start();
    oscRasp.start();
    oscScream.start();
    oscTransaxle.start();

    // ---- Shared Pre-Allocated Noise Buffer (ITB Intake + Tire Screech + Wind) ----
    noiseBuffer = createNoiseBuffer(ctx);

    // Individual Throttle Bodies (ITB) intake induction roar
    const itbSrc = ctx.createBufferSource();
    itbSrc.buffer = noiseBuffer;
    itbSrc.loop = true;

    itbFilter = ctx.createBiquadFilter();
    itbFilter.type = 'bandpass';
    itbFilter.frequency.value = 820;
    itbFilter.Q.value = 2.1;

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
      masterGain.gain.setTargetAtTime(muted ? 0 : 0.78, ctx.currentTime, 0.04);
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
    const blipBoost = physicsState.blipTimer > 0 ? Math.min(1, physicsState.blipTimer / 0.12) : 0;
    const load = Math.max(physicsState.throttle, blipBoost * 0.92);
    const speed = physicsState.speed;

    // Quiet menu cruise vs visceral full cockpit sound during live drive
    const modeScale = isPlaying ? 1.0 : 0.26;

    // Exact 4.0L Flat-Six crankshaft & harmonic frequencies (1,000 -> 9,000 RPM)
    const fCrank = rpmVal / 60; // 16.67 Hz .. 150 Hz
    const f3rd = fCrank * 3.0; // 50 Hz .. 450 Hz (primary firing fundamental)

    // Tiny opposing cylinder-bank beat detune (~0.6%) creates authentic live boxer shimmer!
    oscBankA.frequency.setTargetAtTime(f3rd, now, 0.018);
    oscBankB.frequency.setTargetAtTime(f3rd * 1.0065, now, 0.018);
    osc6th.frequency.setTargetAtTime(fCrank * 6.0, now, 0.018);
    oscBoxerLow.frequency.setTargetAtTime(fCrank * 1.5, now, 0.022);
    oscRasp.frequency.setTargetAtTime(fCrank * 4.5, now, 0.018);
    oscScream.frequency.setTargetAtTime(fCrank * 9.0, now, 0.016);

    // VarioCam & Active Exhaust Valve progression (opens violently above 4,800 & 6,500 RPM!)
    const valveOpen = Math.max(0, Math.min(1, (rpmVal - 4000) / 2600));
    const screamZone = Math.max(0, Math.min(1, (rpmVal - 5800) / 3000));

    gainBankA.gain.setTargetAtTime(0.36 - screamZone * 0.05, now, 0.03);
    gainBankB.gain.setTargetAtTime(0.32 + valveOpen * 0.06, now, 0.03);
    // 6th order & 9th order surge for that iconic 9,000 RPM GT3 RS wail!
    gain6th.gain.setTargetAtTime(0.14 + valveOpen * 0.18 + screamZone * 0.16, now, 0.025);
    gainBoxerLow.gain.setTargetAtTime(0.38 - screamZone * 0.18, now, 0.035);
    gainRasp.gain.setTargetAtTime(0.11 + load * 0.09 + valveOpen * 0.07, now, 0.025);
    gainScream.gain.setTargetAtTime(0.02 + screamZone * screamZone * (0.22 + load * 0.14), now, 0.02);

    // Titanium acoustic formant sweep & throttle lowpass opening
    formantMid.frequency.setTargetAtTime(580 + rpmNorm * 340, now, 0.04);
    formantHigh.frequency.setTargetAtTime(1320 + rpmNorm * 880, now, 0.04);
    formantHigh.gain.setTargetAtTime(3.5 + valveOpen * 4.2 + screamZone * 2.5, now, 0.04);

    const cutoff = 420 + rpmNorm * 2200 + load * 1650 + screamZone * 1100;
    engineLowpass.frequency.setTargetAtTime(cutoff, now, 0.025);

    // Individual Throttle Bodies (ITB) intake air roar behind the cabin
    itbFilter.frequency.setTargetAtTime(540 + rpmNorm * 1380 + load * 420, now, 0.025);
    const itbLevel = physicsState.crashed
      ? 0
      : (load * (0.045 + rpmNorm * 0.11 + valveOpen * 0.06) + blipBoost * 0.14) * modeScale;
    itbGain.gain.setTargetAtTime(itbLevel, now, 0.02);

    // Subtle straight-cut PDK transaxle whine scaling with road speed
    oscTransaxle.frequency.setTargetAtTime(540 + speed * 27.5, now, 0.04);
    const whineLevel =
      isPlaying && !physicsState.crashed
        ? Math.min(0.022, (speed / 88) * (0.008 + load * 0.014))
        : 0;
    gainTransaxle.gain.setTargetAtTime(whineLevel, now, 0.05);

    // 9,000 RPM spark-cut rev-limiter stutter (yields to scheduled PDK upshift spark-cut window)
    if (now >= pdkCutUntil) {
      if (physicsState.onLimiter && isPlaying) {
        const sparkOn = Math.sin(physicsState.limiterPhase * Math.PI * 2) > 0;
        cutGain.gain.setTargetAtTime(sparkOn ? 1.0 : 0.16, now, 0.004);
      } else {
        cutGain.gain.setTargetAtTime(1.0, now, 0.015);
      }
    }

    const targetEngGain = physicsState.crashed
      ? 0.03
      : (0.095 + load * 0.125 + rpmNorm * 0.095 + screamZone * 0.045) * modeScale;
    engineBusGain.gain.setTargetAtTime(targetEngGain, now, 0.03);

    // Tire screech during drift or handbrake slip
    const screechAmt = isPlaying && !physicsState.crashed ? physicsState.driftIntensity * 0.15 : 0;
    screechFilter.frequency.setTargetAtTime(1180 + physicsState.driftIntensity * 520, now, 0.06);
    screechGain.gain.setTargetAtTime(screechAmt, now, 0.05);

    // High-speed aerodynamic wind rush above ~110 km/h
    const speedNorm = Math.max(0, (speed - 28) / 62);
    const windAmt = isPlaying ? speedNorm * speedNorm * 0.13 : 0.012;
    windFilter.frequency.setTargetAtTime(360 + speedNorm * 920, now, 0.08);
    windGain.gain.setTargetAtTime(windAmt, now, 0.08);
  }

  // Razor-sharp 45ms Porsche 7-speed PDK dual-clutch upshift ignition-cut "CRACK / BRAP"
  function playPDKUpshift(rpmNorm = 0.9) {
    if (!unlocked || !ctx || ctx.state !== 'running' || muted || !noiseBuffer) return;
    const now = ctx.currentTime;

    // 1. Real 42ms ignition cut directly on the engine bus!
    pdkCutUntil = now + 0.062;
    cutGain.gain.cancelScheduledValues(now);
    cutGain.gain.setValueAtTime(cutGain.gain.value, now);
    cutGain.gain.linearRampToValueAtTime(0.14, now + 0.005);
    cutGain.gain.setValueAtTime(0.14, now + 0.038);
    cutGain.gain.linearRampToValueAtTime(1.0, now + 0.056);

    const intensity = 0.65 + rpmNorm * 0.55;

    // 2. Exhaust ignition-cut bark (punchy resonant mid-low thump)
    const barkSrc = ctx.createBufferSource();
    barkSrc.buffer = noiseBuffer;

    const barkFilt = ctx.createBiquadFilter();
    barkFilt.type = 'bandpass';
    barkFilt.frequency.setValueAtTime(480 + rpmNorm * 240, now);
    barkFilt.frequency.exponentialRampToValueAtTime(145, now + 0.075);
    barkFilt.Q.value = 2.6;

    const barkGain = ctx.createGain();
    barkGain.gain.setValueAtTime(0.01, now);
    barkGain.gain.linearRampToValueAtTime(0.32 * intensity, now + 0.007);
    barkGain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);

    barkSrc.connect(barkFilt);
    barkFilt.connect(barkGain);
    barkGain.connect(masterGain);
    barkSrc.start(now, Math.random() * 1.2, 0.095);

    // 3. Sharp titanium center-exit crack transient
    const crackSrc = ctx.createBufferSource();
    crackSrc.buffer = noiseBuffer;

    const crackFilt = ctx.createBiquadFilter();
    crackFilt.type = 'bandpass';
    crackFilt.frequency.setValueAtTime(2150, now + 0.004);
    crackFilt.frequency.exponentialRampToValueAtTime(680, now + 0.048);
    crackFilt.Q.value = 3.2;

    const crackGain = ctx.createGain();
    crackGain.gain.setValueAtTime(0.24 * intensity, now + 0.004);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

    crackSrc.connect(crackFilt);
    crackFilt.connect(crackGain);
    crackGain.connect(masterGain);
    crackSrc.start(now + 0.004, Math.random() * 1.2, 0.06);
  }

  // Aggressive GT3 RS PDK rev-matched downshift throttle-blip ("BWAAP!")
  function playPDKDownshift(rpmNorm = 0.75) {
    if (!unlocked || !ctx || ctx.state !== 'running' || muted || !noiseBuffer) return;
    const now = ctx.currentTime;

    // Resonant intake + exhaust bark pulse matching the automatic throttle blip
    const blipSrc = ctx.createBufferSource();
    blipSrc.buffer = noiseBuffer;

    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(520 + rpmNorm * 320, now);
    filt.frequency.exponentialRampToValueAtTime(1180 + rpmNorm * 480, now + 0.055);
    filt.frequency.exponentialRampToValueAtTime(420, now + 0.145);
    filt.Q.value = 2.8;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.24, now + 0.032);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.155);

    blipSrc.connect(filt);
    filt.connect(g);
    g.connect(masterGain);
    blipSrc.start(now, Math.random() * 1.1, 0.165);
  }

  // Subtle metallic GT3 RS titanium exhaust overrun crackle on high-RPM throttle lift-off
  function playLiftOffOverrun() {
    if (!unlocked || !ctx || ctx.state !== 'running' || muted || !noiseBuffer) return;
    const now = ctx.currentTime;
    if (now - lastOverrunTime < 0.45) return;
    lastOverrunTime = now;

    const pops = 2 + (Math.random() < 0.45 ? 1 : 0);
    for (let i = 0; i < pops; i++) {
      const t = now + 0.03 + i * (0.048 + Math.random() * 0.032);
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;

      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(860 + Math.random() * 640, t);
      filt.Q.value = 3.6;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.11 - i * 0.025, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);

      src.connect(filt);
      filt.connect(g);
      g.connect(masterGain);
      src.start(t, Math.random() * 1.2, 0.05);
    }
  }

  // Backward-compatible alias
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
