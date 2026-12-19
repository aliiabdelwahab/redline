// Procedural Web Audio engine — unlocked safely on the first user gesture

export function createAudio() {
  let ctx = null;
  let unlocked = false;
  let muted = false;

  // Persistent audio graph nodes (zero per-frame allocations)
  let masterGain = null;
  let oscMain = null;
  let oscHarm = null;
  let oscSub = null;
  let engineFilter = null;
  let engineGain = null;

  let noiseBuffer = null;
  let screechFilter = null;
  let screechGain = null;
  let windFilter = null;
  let windGain = null;

  let lastScrapeTime = 0;

  function makeDistortionCurve(amount) {
    const samples = 256;
    const curve = new Float32Array(samples);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = ((3 + amount) * x * 20 * (Math.PI / 180)) / (Math.PI + amount * Math.abs(x));
    }
    return curve;
  }

  function createNoiseBuffer(audioCtx) {
    const length = audioCtx.sampleRate * 2;
    const buffer = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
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
    compressor.threshold.value = -14;
    compressor.knee.value = 18;
    compressor.ratio.value = 6;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.14;

    masterGain = ctx.createGain();
    masterGain.gain.value = muted ? 0 : 0.72;
    masterGain.connect(compressor);
    compressor.connect(ctx.destination);

    // ---- Engine Synth Bus ----
    const shaper = ctx.createWaveShaper();
    shaper.curve = makeDistortionCurve(26);
    shaper.oversample = '2x';

    engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 320;
    engineFilter.Q.value = 2.4;

    engineGain = ctx.createGain();
    engineGain.gain.value = 0.001;

    oscMain = ctx.createOscillator();
    oscMain.type = 'sawtooth';
    oscMain.frequency.value = 55;

    const mainMix = ctx.createGain();
    mainMix.gain.value = 0.48;

    oscHarm = ctx.createOscillator();
    oscHarm.type = 'triangle';
    oscHarm.frequency.value = 110;

    const harmMix = ctx.createGain();
    harmMix.gain.value = 0.34;

    oscSub = ctx.createOscillator();
    oscSub.type = 'sine';
    oscSub.frequency.value = 28;

    const subMix = ctx.createGain();
    subMix.gain.value = 0.42;

    oscMain.connect(mainMix);
    oscHarm.connect(harmMix);
    oscSub.connect(subMix);

    mainMix.connect(shaper);
    harmMix.connect(shaper);
    subMix.connect(engineFilter);

    shaper.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineGain.connect(masterGain);

    oscMain.start();
    oscHarm.start();
    oscSub.start();

    // ---- Tire Screech & Wind Noise Buses ----
    noiseBuffer = createNoiseBuffer(ctx);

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
      masterGain.gain.setTargetAtTime(muted ? 0 : 0.72, ctx.currentTime, 0.04);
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
    const rpm = physicsState.rpm;
    const throttle = physicsState.throttle;
    const speed = physicsState.speed;

    // Subtle quieter idle cruise in menu, full punch during active drive
    const modeScale = isPlaying ? 1.0 : 0.28;

    // Sporty inline-6 / twin-turbo frequency mapping
    const baseFreq = 46 + rpm * 182 + physicsState.gear * 5.5;
    oscMain.frequency.setTargetAtTime(baseFreq, now, 0.035);
    oscHarm.frequency.setTargetAtTime(baseFreq * 1.995, now, 0.035);
    oscSub.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.04);

    // Filter opens aggressively under throttle & high RPM
    const cutoff = 260 + rpm * 1350 + throttle * 980;
    engineFilter.frequency.setTargetAtTime(cutoff, now, 0.045);

    const targetEngGain = physicsState.crashed
      ? 0.03
      : (0.09 + throttle * 0.14 + rpm * 0.07) * modeScale;
    engineGain.gain.setTargetAtTime(targetEngGain, now, 0.05);

    // Tire screech during drift or handbrake slip
    const screechAmt = isPlaying && !physicsState.crashed ? physicsState.driftIntensity * 0.16 : 0;
    screechFilter.frequency.setTargetAtTime(1180 + physicsState.driftIntensity * 520, now, 0.06);
    screechGain.gain.setTargetAtTime(screechAmt, now, 0.05);

    // High-speed aerodynamic wind rush above ~110 km/h
    const speedNorm = Math.max(0, (speed - 28) / 62);
    const windAmt = isPlaying ? speedNorm * speedNorm * 0.14 : 0.015;
    windFilter.frequency.setTargetAtTime(360 + speedNorm * 920, now, 0.08);
    windGain.gain.setTargetAtTime(windAmt, now, 0.08);
  }

  function playShiftPop() {
    if (!unlocked || !ctx || ctx.state !== 'running' || muted || !noiseBuffer) return;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(620, now);
    filt.frequency.exponentialRampToValueAtTime(160, now + 0.09);
    filt.Q.value = 2.0;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

    src.connect(filt);
    filt.connect(g);
    g.connect(masterGain);

    src.start(now, Math.random() * 1.2, 0.11);
  }

  function playNearMiss(combo, tier) {
    if (!unlocked || !ctx || ctx.state !== 'running' || muted || !noiseBuffer) return;
    const now = ctx.currentTime;

    // 1. Doppler air whoosh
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

    // 2. Crisp ascending motorsport combo ping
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

    // Low impact thud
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

    // Metallic crunch burst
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
    playShiftPop,
    playNearMiss,
    playScrape,
    playCrash,
  };
}
