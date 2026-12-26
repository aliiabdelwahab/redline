// ============================================================================
// Redline Egyptian Expressway — Deterministic Curved/Hilly Spline & 5-Zone Engine
// Shared single source of truth for scene.js, physics.js, traffic.js, remoteCars.js,
// audio.js, and hud.js so solo AND multiplayer clients stay 100% synced!
// ============================================================================

export const CIRCUIT_LENGTH = 6800; // 6.8 km iconic Egyptian grand circuit

export const TUNNEL_START = 2540;
export const TUNNEL_END = 3860;

export const HIGHWAY_ZONES = Object.freeze([
  Object.freeze({
    id: 'cairo',
    name: 'CAIRO RING RD',
    arabic: 'الطريق الدائري',
    subtitle: 'DOWNTOWN SKYLINE EXPRESSWAY',
    accent: '#38e8ff',
    start: 0,
    end: 1200,
    signTop: 'CAIRO RING RD  •  الطريق الدائري',
    signBottom: 'TAHYA MASR BRIDGE  •  ALL 5 LANES ↑',
    signBg: '#0b4b32',
  }),
  Object.freeze({
    id: 'bridge',
    name: 'TAHYA MASR BRIDGE',
    arabic: 'كوبري تحيا مصر',
    subtitle: 'NILE CABLE-STAYED CROSSING',
    accent: '#5ce1ff',
    start: 1200,
    end: 2500,
    signTop: 'TAHYA MASR BRIDGE  •  كوبري تحيا مصر',
    signBottom: 'NILE CROSSING  →  AL-AZHAR TUNNEL',
    signBg: '#0c436b',
  }),
  Object.freeze({
    id: 'tunnel',
    name: 'AL-AZHAR TUNNEL',
    arabic: 'نفق الأزهر',
    subtitle: 'SUBTERRANEAN CURVED EXPRESSWAY',
    accent: '#ffad38',
    start: 2500,
    end: 3900,
    signTop: 'AL-AZHAR TUNNEL  •  نفق الأزهر',
    signBottom: 'CURVES AHEAD  •  HEADLIGHTS ON ↓',
    signBg: '#123b5c',
  }),
  Object.freeze({
    id: 'desert',
    name: 'GIZA PLATEAU',
    arabic: 'هضبة الجيزة',
    subtitle: 'PYRAMIDS DESERT HIGHWAY',
    accent: '#f5b84c',
    start: 3900,
    end: 5400,
    signTop: 'GIZA PLATEAU  •  هضبة الجيزة',
    signBottom: 'GREAT PYRAMIDS  →  ALEX CORNICHE',
    signBg: '#0b4f34',
  }),
  Object.freeze({
    id: 'corniche',
    name: 'ALEX CORNICHE',
    arabic: 'كورنيش الإسكندرية',
    subtitle: 'MEDITERRANEAN COASTAL EXPRESSWAY',
    accent: '#30e6c8',
    start: 5400,
    end: 6800,
    signTop: 'ALEX CORNICHE  •  كورنيش الإسكندرية',
    signBottom: 'COASTAL EXPRESSWAY  →  CAIRO RING RD',
    signBg: '#0a4a6e',
  }),
]);

// Smooth C2 quintic bump window: 0 outside [a, b], 1 in [a + ramp, b - ramp]
function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / Math.max(1e-6, e1 - e0)));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function windowPulse(s, start, end, ramp) {
  const r = Math.min(ramp, (end - start) * 0.45);
  return smoothstep(start, start + r, s) * (1 - smoothstep(end - r, end, s));
}

export function wrapCircuitDistance(s) {
  const m = s % CIRCUIT_LENGTH;
  return m < 0 ? m + CIRCUIT_LENGTH : m;
}

// Keep Staging Area (PA-01, s = -12..165m) and immediate merge (up to 250m) 100% straight & flat!
function getStartStraightBlend(s) {
  if (s <= 230) return 0;
  if (s >= 340) return 1;
  return smoothstep(230, 340, s);
}

/**
 * Signed horizontal road curvature kappa(s) in radians/meter (+ = right bend, - = left bend).
 * Purely deterministic from world distance s (with subtle lap variation on lap 2+).
 */
export function getRoadCurvature(s) {
  const startBlend = getStartStraightBlend(s);
  if (startBlend <= 0) return 0;

  const lap = Math.floor(Math.max(0, s) / CIRCUIT_LENGTH);
  const cs = wrapCircuitDistance(s);
  const lapSign = lap % 2 === 1 ? -1 : 1; // Alternate curve rhythm on even/odd laps!

  let k = 0;

  // Zone 1: Cairo Downtown Ring Road (sweeping city S-curves)
  k += 0.0021 * windowPulse(cs, 340, 760, 140) * lapSign;
  k -= 0.0023 * windowPulse(cs, 760, 1180, 140) * lapSign;

  // Zone 2: Tahya Masr Nile Bridge (grand panoramic right sweep over the Nile!)
  k += 0.0022 * windowPulse(cs, 1340, 2320, 220);

  // Zone 3: Al-Azhar Curved Tunnel (SIGNATURE thrilling subterranean S-curves!)
  k -= 0.0031 * windowPulse(cs, 2580, 3160, 160);
  k += 0.0033 * windowPulse(cs, 3160, 3820, 170);

  // Zone 4: Giza Desert & Pyramids (high-speed sweeping desert bends framing the Pyramids!)
  k -= 0.0020 * windowPulse(cs, 3980, 4620, 180);
  k += 0.0024 * windowPulse(cs, 4640, 5340, 180);

  // Zone 5: Alexandria Coastal Corniche (sweeping cliff/sea curves back to Cairo)
  k += 0.0026 * windowPulse(cs, 5460, 6080, 170) * lapSign;
  k -= 0.0022 * windowPulse(cs, 6100, 6720, 160) * lapSign;

  return k * startBlend;
}

/**
 * Vertical road grade slope g(s) = dy/ds (+ = climbing uphill, - = diving downhill).
 * Creates authentic bridge climbs, subterranean tunnel dives, desert crests & coastal rollers.
 */
export function getRoadSlope(s) {
  const startBlend = getStartStraightBlend(s);
  if (startBlend <= 0) return 0;

  const cs = wrapCircuitDistance(s);
  let g = 0;

  // Zone 1: Gentle urban overpass swell
  g += 0.022 * windowPulse(cs, 520, 820, 110);
  g -= 0.022 * windowPulse(cs, 840, 1140, 110);

  // Zone 2: Dramatic climb onto Tahya Masr Nile Bridge deck & descent toward Tunnel (net = 0)
  g += 0.044 * windowPulse(cs, 1180, 1540, 120);
  g -= 0.044 * windowPulse(cs, 2120, 2480, 120);

  // Zone 3: Dive underground into Al-Azhar Tunnel, subtle dip inside, climb out to Giza Desert! (net = 0)
  g -= 0.040 * windowPulse(cs, 2460, 2720, 90);
  g += 0.015 * windowPulse(cs, 3040, 3340, 100);
  g -= 0.015 * windowPulse(cs, 3340, 3640, 100);
  g += 0.040 * windowPulse(cs, 3680, 3940, 90);

  // Zone 4: Rolling Giza Desert highway crests & valleys (Pyramids reveal over the crest!) (net = 0)
  g += 0.035 * windowPulse(cs, 4080, 4420, 120);
  g -= 0.035 * windowPulse(cs, 4440, 4780, 120);
  g += 0.028 * windowPulse(cs, 4860, 5140, 100);
  g -= 0.028 * windowPulse(cs, 5140, 5420, 100);

  // Zone 5: Coastal Corniche gentle seaside drop & return rise into Cairo (net = 0)
  g -= 0.028 * windowPulse(cs, 5460, 5800, 120);
  g += 0.028 * windowPulse(cs, 6320, 6660, 120);

  return g * startBlend;
}

/**
 * Returns 1.0 when strictly inside Al-Azhar Tunnel, 0.0 outside, with smooth portal ramp.
 */
export function getTunnelFactor(s) {
  if (s < 2000) return 0;
  const cs = wrapCircuitDistance(s);
  return windowPulse(cs, TUNNEL_START - 20, TUNNEL_END + 20, 55);
}

export function isInsideTunnelSpan(s) {
  if (s < 2000) return false;
  const cs = wrapCircuitDistance(s);
  return cs >= TUNNEL_START && cs <= TUNNEL_END;
}

/**
 * Get active zone descriptor at distance s.
 */
export function getZoneAt(s) {
  const cs = wrapCircuitDistance(Math.max(0, s));
  for (let i = 0; i < HIGHWAY_ZONES.length; i++) {
    const z = HIGHWAY_ZONES[i];
    if (cs >= z.start && cs < z.end) return z;
  }
  return HIGHWAY_ZONES[0];
}

/**
 * Smooth 0..1 visibility/blend weights for all 5 zones at distance s (for seamless atmosphere/ground blending).
 * Writes into a caller-provided object to avoid per-frame allocations!
 */
export function computeZoneWeights(s, out) {
  const cs = wrapCircuitDistance(Math.max(0, s));
  const fade = 150;

  // Cairo wraps around 0/6800
  const cairoStart = 1 - smoothstep(1200 - fade, 1200 + fade, cs);
  const cairoWrap = smoothstep(CIRCUIT_LENGTH - fade, CIRCUIT_LENGTH, cs);
  const wCairo = Math.max(cairoStart, cairoWrap);
  const wBridge = windowPulse(cs, 1200 - fade, 2500 + fade, fade * 1.4);
  const wTunnel = windowPulse(cs, 2500 - fade * 0.7, 3900 + fade * 0.7, fade);
  const wDesert = windowPulse(cs, 3900 - fade, 5400 + fade, fade * 1.4);
  const wCorniche = windowPulse(cs, 5400 - fade, 6800 + fade, fade * 1.4);

  const sum = wCairo + wBridge + wTunnel + wDesert + wCorniche || 1;
  out.cairo = wCairo / sum;
  out.bridge = wBridge / sum;
  out.tunnel = wTunnel / sum;
  out.desert = wDesert / sum;
  out.corniche = wCorniche / sum;
  return out;
}

// Continuous world compass heading integral (for gently panning the sky/moon/sun as you curve!)
// Evaluated fast via coarse Simpson integration over circuit + remainder
let cachedCircuitHeadingDelta = null;
function integrateHeadingRange(a, b, steps) {
  const ds = (b - a) / steps;
  let sum = 0;
  for (let i = 0; i < steps; i++) {
    sum += getRoadCurvature(a + (i + 0.5) * ds) * ds;
  }
  return sum;
}

const HEADING_TABLE_N = 340; // 20m resolution over 6800m
const headingEvenTable = new Float32Array(HEADING_TABLE_N + 1);
const headingOddTable = new Float32Array(HEADING_TABLE_N + 1);
(function initHeadingTables() {
  const step = CIRCUIT_LENGTH / HEADING_TABLE_N;
  let accEven = 0;
  let accOdd = 0;
  for (let i = 0; i < HEADING_TABLE_N; i++) {
    headingEvenTable[i] = accEven;
    headingOddTable[i] = accOdd;
    const mid = (i + 0.5) * step;
    accEven += getRoadCurvature(mid + CIRCUIT_LENGTH * 2) * step; // even lap past start blend
    accOdd += getRoadCurvature(mid + CIRCUIT_LENGTH * 1) * step;  // odd lap
  }
  headingEvenTable[HEADING_TABLE_N] = accEven;
  headingOddTable[HEADING_TABLE_N] = accOdd;
  cachedCircuitHeadingDelta = accEven + accOdd;
})();

export function getWorldHeading(s) {
  if (s <= 230) return 0;
  const lap = Math.floor(s / CIRCUIT_LENGTH);
  const cs = wrapCircuitDistance(s);
  const fIdx = (cs / CIRCUIT_LENGTH) * HEADING_TABLE_N;
  const i0 = Math.min(HEADING_TABLE_N - 1, Math.floor(fIdx));
  const frac = fIdx - i0;
  const tbl = lap % 2 === 1 ? headingOddTable : headingEvenTable;
  const withinLap = tbl[i0] + (tbl[i0 + 1] - tbl[i0]) * frac;
  const fullPairs = Math.floor(lap / 2);
  const oddBase = lap % 2 === 1 ? headingEvenTable[HEADING_TABLE_N] : 0;
  return fullPairs * cachedCircuitHeadingDelta + oddBase + withinLap;
}

// ============================================================================
// High-Speed Per-Frame Curvilinear Lookup Table (Zero Runtime Allocations!)
// Covers Δs ∈ [-340m, +360m] at 2.5m step resolution (281 samples -> < 0.02 ms/frame)
// ============================================================================

export const LUT_MIN_DS = -340;
export const LUT_MAX_DS = 360;
export const LUT_STEP = 2.5;
const LUT_COUNT = Math.round((LUT_MAX_DS - LUT_MIN_DS) / LUT_STEP) + 1; // 281
const LUT_ZERO_IDX = Math.round(-LUT_MIN_DS / LUT_STEP); // 136

const lutX = new Float32Array(LUT_COUNT);
const lutY = new Float32Array(LUT_COUNT);
const lutZ = new Float32Array(LUT_COUNT);
const lutHeading = new Float32Array(LUT_COUNT);
const lutPitch = new Float32Array(LUT_COUNT);

let lutAnchorS = Number.NaN;

/**
 * Rebuild camera-relative road spline LUT centered at player's world distance `playerS`.
 * Call once per frame right after physics.update() and before traffic/remoteCars/scene updates!
 */
export function updateHighwayLUT(playerS) {
  if (playerS === lutAnchorS) return;
  lutAnchorS = playerS;

  const slope0 = getRoadSlope(playerS);
  lutX[LUT_ZERO_IDX] = 0;
  lutY[LUT_ZERO_IDX] = 0;
  lutZ[LUT_ZERO_IDX] = 0;
  lutHeading[LUT_ZERO_IDX] = 0;
  lutPitch[LUT_ZERO_IDX] = Math.atan(slope0);

  // Forward integration: Δs = 0 -> +360m (ahead into -Z)
  let cx = 0;
  let cy = 0;
  let cz = 0;
  let hd = 0;
  for (let i = LUT_ZERO_IDX + 1; i < LUT_COUNT; i++) {
    const sMid = playerS + (i - LUT_ZERO_IDX - 0.5) * LUT_STEP;
    const k = getRoadCurvature(sMid);
    const g = getRoadSlope(sMid);
    const hdMid = hd + 0.5 * k * LUT_STEP;
    cx += Math.sin(hdMid) * LUT_STEP;
    cz -= Math.cos(hdMid) * LUT_STEP;
    cy += g * LUT_STEP;
    hd += k * LUT_STEP;

    lutX[i] = cx;
    lutY[i] = cy;
    lutZ[i] = cz;
    lutHeading[i] = hd;
    lutPitch[i] = Math.atan(getRoadSlope(playerS + (i - LUT_ZERO_IDX) * LUT_STEP));
  }

  // Backward integration: Δs = 0 -> -340m (behind into +Z for Chase/Rear POV!)
  cx = 0;
  cy = 0;
  cz = 0;
  hd = 0;
  for (let i = LUT_ZERO_IDX - 1; i >= 0; i--) {
    const sMid = playerS + (i - LUT_ZERO_IDX + 0.5) * LUT_STEP;
    const k = getRoadCurvature(sMid);
    const g = getRoadSlope(sMid);
    const hdMid = hd - 0.5 * k * LUT_STEP;
    cx -= Math.sin(hdMid) * LUT_STEP;
    cz += Math.cos(hdMid) * LUT_STEP;
    cy -= g * LUT_STEP;
    hd -= k * LUT_STEP;

    lutX[i] = cx;
    lutY[i] = cy;
    lutZ[i] = cz;
    lutHeading[i] = hd;
    lutPitch[i] = Math.atan(getRoadSlope(playerS + (i - LUT_ZERO_IDX) * LUT_STEP));
  }
}

// Initialize LUT cleanly at s = 0 on module load
updateHighwayLUT(0);

/**
 * Project road-space coordinates (u = lateral offset, h = height above road, deltaS = worldS - playerS)
 * into camera-relative 3D world space. Zero allocations!
 * Returns { x, y, z, heading, pitch } written into `out`.
 */
export function projectHighwayPoint(u, h, deltaS, out) {
  const clamped = deltaS < LUT_MIN_DS ? LUT_MIN_DS : deltaS > LUT_MAX_DS ? LUT_MAX_DS : deltaS;
  const f = (clamped - LUT_MIN_DS) / LUT_STEP;
  const i0 = f >= LUT_COUNT - 1 ? LUT_COUNT - 2 : f | 0;
  const t = f - i0;
  const i1 = i0 + 1;

  const cx = lutX[i0] + (lutX[i1] - lutX[i0]) * t;
  const cy = lutY[i0] + (lutY[i1] - lutY[i0]) * t;
  const cz = lutZ[i0] + (lutZ[i1] - lutZ[i0]) * t;
  const heading = lutHeading[i0] + (lutHeading[i1] - lutHeading[i0]) * t;
  const pitch = lutPitch[i0] + (lutPitch[i1] - lutPitch[i0]) * t;

  const cosH = Math.cos(heading);
  const sinH = Math.sin(heading);

  out.x = cx + u * cosH;
  out.y = cy + h;
  out.z = cz + u * sinH;
  out.heading = heading;
  out.pitch = pitch;
  return out;
}

// Quick helper to fetch anchor distance
export function getHighwayAnchorDistance() {
  return Number.isNaN(lutAnchorS) ? 0 : lutAnchorS;
}
