// Redline Online Private Rooms powered by Supabase Realtime (Phoenix WebSocket v2.0.0 over TLS WSS 443)
// Zero-dependency native WebSocket implementation with Presence-backed 4-letter rooms,
// adaptive broadcast throttling, clock-synced deterministic traffic, and mobile app-switch auto-reconnect.
// Works identically on Mobile 4G/5G (CGNAT), Wi-Fi, Web/PWA, and Electron PC; Solo mode stays 100% offline.

import {
  SUPABASE_PUBLISHABLE_KEY,
  SUPABASE_REALTIME_WS_URL,
  MP_ROOM_PREFIX,
  MP_MAX_PLAYERS,
} from './config.js';
import { STAGING_BAYS } from './physics.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const VALID_CAR_IDS = new Set(['ateca', 'r34', 'm8', 'm4gt3', 'supra', 'r8', 'amggt', 'm4csl']);
const VALID_ENVS = new Set(['night', 'day', 'rain']);
const PLAYER_PALETTE = [
  '#ff1e3c', // Redline Crimson
  '#38e8ff', // Cyber Cyan
  '#ffb020', // Apex Amber
  '#2ee58d', // Emerald Nitro
  '#b86bff', // Ultraviolet
  '#ff6b9d', // Hot Magenta
  '#ffd94a', // Racing Gold
  '#6ab4ff', // Motorsport Blue
];

const HEARTBEAT_INTERVAL_MS = 20000; // Must stay below Supabase's 25s heartbeat timeout
const HEARTBEAT_TIMEOUT_MS = 10000;
const PING_INTERVAL_MS = 12000;
const IDLE_STATE_INTERVAL_MS = 1200;
const MAX_WS_BUFFER_BYTES = 16384;
const RECONNECT_DELAYS_MS = [600, 1200, 2500, 5000, 8000];
const HOST_MIGRATION_GRACE_MS = 15000;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function generateRoomCode() {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return code;
}

function generateSessionId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `p_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  return `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function sanitizeName(raw, fallbackIdx = 1) {
  if (typeof raw !== 'string') return `RACER ${fallbackIdx}`;
  const cleaned = raw.trim().replace(/[^\w\s-]/g, '').slice(0, 14).trim();
  return cleaned.length > 0 ? cleaned.toUpperCase() : `RACER ${fallbackIdx}`;
}

function sanitizeCarId(raw) {
  return typeof raw === 'string' && VALID_CAR_IDS.has(raw) ? raw : 'ateca';
}

function sanitizeEnv(raw) {
  return typeof raw === 'string' && VALID_ENVS.has(raw) ? raw : 'night';
}

function sanitizeColor(raw, fallbackIdx = 0) {
  if (typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw)) return raw;
  return PLAYER_PALETTE[fallbackIdx % PLAYER_PALETTE.length];
}

function buildRealtimeWsUrl() {
  return `${SUPABASE_REALTIME_WS_URL}?apikey=${encodeURIComponent(SUPABASE_PUBLISHABLE_KEY)}&vsn=2.0.0`;
}

// Keep total delivered broadcast events comfortably <= 60/sec across all room sizes (well under Free Tier's 100/sec cap)
function getAdaptiveSendIntervalMs(playerCount) {
  const n = Math.max(2, playerCount);
  if (n === 2) return 65; // ~15 Hz -> 30 delivered events/sec
  if (n === 3) return 115; // ~8.7 Hz -> 52 delivered events/sec
  if (n === 4) return 200; // 5 Hz -> 60 delivered events/sec
  return Math.max(200, Math.ceil((1000 * n * (n - 1)) / 60));
}

function friendlyRealtimeError(err, code) {
  const msg = String(err?.message || err || '');
  const lower = msg.toLowerCase();
  if (
    lower.includes('not found') ||
    lower.includes('is full') ||
    lower.includes('4-letter room code') ||
    lower.includes('unique room code')
  ) {
    return msg;
  }
  if (
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('websocket') ||
    lower.includes('network') ||
    lower.includes('closed')
  ) {
    return 'Cannot connect to online server. Check your internet connection (Solo mode still works offline).';
  }
  return msg || (code ? `Could not connect to room ${code}.` : 'Could not connect to multiplayer room.');
}

export function createMultiplayer(callbacks = {}) {
  const { onRosterChange, onDisconnected, onEnvironmentChange, onPlayerCrash } = callbacks;

  let ws = null;
  let topic = '';
  let joinRef = '';
  let refCounter = 0;

  let isHost = false;
  let connected = false;
  let joined = false;
  let leavingManually = false;

  let roomCode = '';
  let sessionId = '';
  let myName = 'RACER';
  let myCarId = 'ateca';
  let myColor = PLAYER_PALETTE[0];
  let mySlot = 0;
  let myMetaSeq = 0;

  let trafficSeed = 1;
  let roomStartTime = 0;
  let environment = 'night';
  let serverTimeOffset = 0;

  let lastSendMs = 0;
  let lastSentX = NaN;
  let lastSentZ = NaN;
  let lastSentSpeed = NaN;
  let lastSentBrake = NaN;
  let lastSentCarId = '';
  let lastLocalPhysics = null;

  let heartbeatTimer = null;
  let heartbeatTimeoutTimer = null;
  let pendingHeartbeatRef = '';
  let pingTimer = null;
  let reconnectTimer = null;
  let reconnectAttempt = 0;
  let hostMigrationTimer = null;
  let presenceListenersBound = false;

  // Map<ref, { resolve, reject, timer }> for awaited phx_reply acks
  const pendingReplies = new Map();

  // Exact Phoenix Presence store: Map<presenceKey, Map<phx_ref, meta>>
  const presenceMetas = new Map();

  // Live players map consumed by remoteCars.js & hud.js:
  // Map<sessionId, { sessionId, name, color, carId, slot, x, z, yaw, speed, steer, brake, receivedAt }>
  const players = new Map();

  function nextRef() {
    refCounter += 1;
    return String(refCounter);
  }

  function getServerNow() {
    return Date.now() + serverTimeOffset;
  }

  function getLatestMetaForKey(key) {
    const refMap = presenceMetas.get(key);
    if (!refMap || refMap.size === 0) return null;
    let latest = null;
    let bestQ = -1;
    refMap.forEach((m) => {
      const q = typeof m.q === 'number' ? m.q : 0;
      if (!latest || q >= bestQ) {
        latest = m;
        bestQ = q;
      }
    });
    return latest;
  }

  function buildSelfPresencePayload() {
    // Strictly 9 compact keys (well under Supabase's 10-key Presence object limit)
    return {
      n: myName,
      c: myCarId,
      k: myColor,
      sl: mySlot,
      h: isHost ? 1 : 0,
      sd: trafficSeed,
      st: roomStartTime,
      ev: environment,
      q: myMetaSeq,
    };
  }

  function upsertPeerBroadcastMeta(pid, meta) {
    if (!pid || pid === sessionId || !meta || typeof meta !== 'object') return false;
    const isNew = !presenceMetas.has(pid);
    let map = presenceMetas.get(pid);
    if (!map) {
      map = new Map();
      presenceMetas.set(pid, map);
    }
    const prev = map.get(`bc_${pid}`);
    const prevQ = prev && typeof prev.q === 'number' ? prev.q : -1;
    const nextQ = typeof meta.q === 'number' ? meta.q : 0;
    if (!prev || nextQ >= prevQ) {
      map.set(`bc_${pid}`, meta);
    }
    return isNew;
  }

  function getRosterList() {
    const list = [];
    players.forEach((p) => {
      list.push({
        sessionId: p.sessionId,
        name: p.name,
        color: p.color,
        carId: p.carId,
        slot: p.slot || 0,
        isSelf: p.sessionId === sessionId,
        speedKmh: Math.round(Math.abs(p.speed || 0) * 3.6),
      });
    });
    list.sort((a, b) => a.slot - b.slot);
    return list;
  }

  function notifyRoster() {
    if (onRosterChange) {
      onRosterChange({
        connected,
        roomCode,
        sessionId,
        isHost,
        environment,
        players: getRosterList(),
      });
    }
  }

  function clearPendingReplies(reason) {
    pendingReplies.forEach((entry) => {
      clearTimeout(entry.timer);
      entry.reject(new Error(reason || 'Connection closed.'));
    });
    pendingReplies.clear();
  }

  function stopTimers() {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (heartbeatTimeoutTimer) {
      clearTimeout(heartbeatTimeoutTimer);
      heartbeatTimeoutTimer = null;
    }
    pendingHeartbeatRef = '';
    if (pingTimer) {
      clearInterval(pingTimer);
      pingTimer = null;
    }
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (hostMigrationTimer) {
      clearTimeout(hostMigrationTimer);
      hostMigrationTimer = null;
    }
  }

  function sendFrame(socket, frame) {
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;
    try {
      socket.send(JSON.stringify(frame));
      return true;
    } catch {
      return false;
    }
  }

  function sendAndAwaitReply(socket, frame, timeoutMs = 8000) {
    return new Promise((resolve, reject) => {
      if (!socket || socket.readyState !== WebSocket.OPEN) {
        reject(new Error('WebSocket is not open.'));
        return;
      }
      const ref = frame[1];
      const timer = setTimeout(() => {
        pendingReplies.delete(ref);
        reject(new Error('Server request timed out.'));
      }, timeoutMs);
      pendingReplies.set(ref, { resolve, reject, timer });
      if (!sendFrame(socket, frame)) {
        clearTimeout(timer);
        pendingReplies.delete(ref);
        reject(new Error('Failed to send WebSocket message.'));
      }
    });
  }

  function pushPresenceTrack(socket = ws, targetJoinRef = joinRef, targetTopic = topic) {
    if (!socket || socket.readyState !== WebSocket.OPEN || !targetJoinRef || !targetTopic) {
      return Promise.resolve(false);
    }
    myMetaSeq += 1;
    const ref = nextRef();
    const frame = [
      targetJoinRef,
      ref,
      targetTopic,
      'presence',
      {
        type: 'presence',
        event: 'track',
        payload: buildSelfPresencePayload(),
      },
    ];
    return sendAndAwaitReply(socket, frame, 6000)
      .then((reply) => reply && reply.status === 'ok')
      .catch(() => false);
  }

  function sendBroadcast(event, payload, checkCongestion = false) {
    if (!ws || ws.readyState !== WebSocket.OPEN || !joined || !joinRef || !topic) return false;
    if (checkCongestion && typeof ws.bufferedAmount === 'number' && ws.bufferedAmount > MAX_WS_BUFFER_BYTES) {
      return false;
    }
    const ref = nextRef();
    return sendFrame(ws, [
      joinRef,
      ref,
      topic,
      'broadcast',
      {
        type: 'broadcast',
        event,
        payload,
      },
    ]);
  }

  function applyPresenceState(rawState) {
    presenceMetas.clear();
    if (!rawState || typeof rawState !== 'object') return;
    const keys = Object.keys(rawState);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const entry = rawState[k];
      if (!entry || !Array.isArray(entry.metas) || entry.metas.length === 0) continue;
      const map = new Map();
      for (let j = 0; j < entry.metas.length; j++) {
        const m = entry.metas[j];
        if (!m || typeof m !== 'object') continue;
        const pRef = m.phx_ref || `init_${j}`;
        map.set(pRef, m);
      }
      if (map.size > 0) {
        presenceMetas.set(k, map);
      }
    }
  }

  function applyPresenceDiff(diff) {
    if (!diff || typeof diff !== 'object') return false;
    let newlyJoinedOther = false;

    if (diff.joins && typeof diff.joins === 'object') {
      const jKeys = Object.keys(diff.joins);
      for (let i = 0; i < jKeys.length; i++) {
        const k = jKeys[i];
        const entry = diff.joins[k];
        if (!entry || !Array.isArray(entry.metas)) continue;
        const hadKey = presenceMetas.has(k);
        let map = presenceMetas.get(k);
        if (!map) {
          map = new Map();
          presenceMetas.set(k, map);
        }
        for (let j = 0; j < entry.metas.length; j++) {
          const m = entry.metas[j];
          if (!m || typeof m !== 'object') continue;
          const pRef = m.phx_ref || `j_${Date.now()}_${j}`;
          if (m.phx_ref) {
            const bc = map.get(`bc_${k}`);
            const bcQ = bc && typeof bc.q === 'number' ? bc.q : -1;
            const mQ = typeof m.q === 'number' ? m.q : 0;
            if (bc && mQ >= bcQ) map.delete(`bc_${k}`);
          }
          map.set(pRef, m);
        }
        if (!hadKey && k !== sessionId) {
          newlyJoinedOther = true;
        }
      }
    }

    if (diff.leaves && typeof diff.leaves === 'object') {
      const lKeys = Object.keys(diff.leaves);
      for (let i = 0; i < lKeys.length; i++) {
        const k = lKeys[i];
        const entry = diff.leaves[k];
        const map = presenceMetas.get(k);
        if (!map || !entry || !Array.isArray(entry.metas)) continue;
        for (let j = 0; j < entry.metas.length; j++) {
          const m = entry.metas[j];
          if (m && m.phx_ref) {
            map.delete(m.phx_ref);
          }
        }
        // If no real phx_ref metas remain (peer disconnected abruptly without sending 'bye'), also clear synthetic broadcast meta
        let hasRealRef = false;
        map.forEach((_val, rk) => {
          if (!rk.startsWith('bc_')) hasRealRef = true;
        });
        if (!hasRealRef && !(diff.joins && diff.joins[k])) {
          map.clear();
        }
        if (map.size === 0) {
          presenceMetas.delete(k);
        }
      }
    }

    return newlyJoinedOther;
  }

  function pickNextAvailableSlotAndColor(excludeId = null) {
    const usedSlots = new Set();
    const usedColors = new Set();
    presenceMetas.forEach((_refMap, key) => {
      if (key === excludeId) return;
      const m = getLatestMetaForKey(key);
      if (!m) return;
      if (typeof m.sl === 'number') usedSlots.add(m.sl);
      if (typeof m.k === 'string') usedColors.add(m.k.toLowerCase());
    });

    let slot = 0;
    while (usedSlots.has(slot) && slot < MP_MAX_PLAYERS) slot++;
    if (slot >= MP_MAX_PLAYERS) slot = presenceMetas.size % MP_MAX_PLAYERS;

    let color = PLAYER_PALETTE[slot % PLAYER_PALETTE.length];
    if (usedColors.has(color.toLowerCase())) {
      for (let i = 0; i < PLAYER_PALETTE.length; i++) {
        if (!usedColors.has(PLAYER_PALETTE[i].toLowerCase())) {
          color = PLAYER_PALETTE[i];
          break;
        }
      }
    }
    return { slot, color };
  }

  function reconcilePlayersFromPresence(announcePosition = false) {
    if (!connected) return;
    const now = performance.now();
    const seen = new Set();
    let activeHostId = '';
    let hostMeta = null;

    // Ensure self is always represented even mid-reconnect
    seen.add(sessionId);
    const selfExisting = players.get(sessionId);
    const selfBay = STAGING_BAYS[mySlot % STAGING_BAYS.length];
    if (!selfExisting) {
      players.set(sessionId, {
        sessionId,
        name: myName,
        color: myColor,
        carId: myCarId,
        slot: mySlot,
        x: selfBay.x,
        z: selfBay.distance,
        yaw: 0,
        speed: 0,
        steer: 0,
        brake: 0,
        receivedAt: now,
      });
    } else {
      selfExisting.name = myName;
      selfExisting.color = myColor;
      selfExisting.carId = myCarId;
      selfExisting.slot = mySlot;
    }

    let slotConflictNeedsReassign = false;

    presenceMetas.forEach((_refMap, key) => {
      const m = getLatestMetaForKey(key);
      if (!m) return;
      if (m.h === 1) {
        activeHostId = key;
        hostMeta = m;
      }
      if (key === sessionId) return;

      seen.add(key);
      const slot = typeof m.sl === 'number' ? clamp(Math.floor(m.sl), 0, MP_MAX_PLAYERS - 1) : 0;
      const color = sanitizeColor(m.k, slot);
      const name = sanitizeName(m.n, slot + 1);
      const carId = sanitizeCarId(m.c);
      const bay = STAGING_BAYS[slot % STAGING_BAYS.length];

      // Deterministic tie-break if two guests joined simultaneously and picked the same bay slot
      if (!isHost && slot === mySlot && sessionId > key) {
        slotConflictNeedsReassign = true;
      }

      const existing = players.get(key);
      if (!existing) {
        players.set(key, {
          sessionId: key,
          name,
          color,
          carId,
          slot,
          x: bay.x,
          z: bay.distance,
          yaw: 0,
          speed: 0,
          steer: 0,
          brake: 0,
          receivedAt: now,
        });
      } else {
        existing.name = name;
        existing.color = color;
        existing.carId = carId;
        existing.slot = slot;
      }
    });

    // Remove peers no longer present in the channel
    for (const sid of Array.from(players.keys())) {
      if (!seen.has(sid)) {
        players.delete(sid);
      }
    }

    // Sync room environment if Host updated it in Presence (e.g., while we were reconnecting)
    if (!isHost && hostMeta && hostMeta.ev) {
      const hostEnv = sanitizeEnv(hostMeta.ev);
      if (hostEnv !== environment) {
        environment = hostEnv;
        if (onEnvironmentChange) onEnvironmentChange(environment);
      }
    }

    // If Host unexpectedly vanished (browser crash) without clicking Leave, wait grace period then elect lowest-slot player
    if (!isHost) {
      if (activeHostId) {
        if (hostMigrationTimer) {
          clearTimeout(hostMigrationTimer);
          hostMigrationTimer = null;
        }
      } else if (joined && !hostMigrationTimer && presenceMetas.size > 0) {
        hostMigrationTimer = setTimeout(() => {
          hostMigrationTimer = null;
          if (!connected || isHost || !joined) return;
          // Check if a host reappeared during the grace period
          let hasHost = false;
          let lowestKey = sessionId;
          let lowestSlot = mySlot;
          presenceMetas.forEach((_rm, k) => {
            const m = getLatestMetaForKey(k);
            if (!m) return;
            if (m.h === 1) hasHost = true;
            const s = typeof m.sl === 'number' ? m.sl : 99;
            if (s < lowestSlot || (s === lowestSlot && k < lowestKey)) {
              lowestSlot = s;
              lowestKey = k;
            }
          });
          if (!hasHost && lowestKey === sessionId) {
            isHost = true;
            if (pingTimer) {
              clearInterval(pingTimer);
              pingTimer = null;
            }
            pushPresenceTrack();
            notifyRoster();
          }
        }, HOST_MIGRATION_GRACE_MS);
      }
    }

    if (slotConflictNeedsReassign) {
      const next = pickNextAvailableSlotAndColor(sessionId);
      mySlot = next.slot;
      myColor = next.color;
      const self = players.get(sessionId);
      if (self) {
        self.slot = mySlot;
        self.color = myColor;
      }
      pushPresenceTrack();
    }

    notifyRoster();

    // Immediately share our exact current highway coordinates with any newly arrived player
    if (announcePosition && lastLocalPhysics && players.size > 1) {
      sendState(lastLocalPhysics, performance.now(), true);
    }
  }

  function handleBroadcastEvent(eventName, payload) {
    if (!connected || !payload || typeof payload !== 'object') return;

    if (eventName === 'st') {
      const sid = payload.id;
      if (!sid || sid === sessionId) return;
      const p = players.get(sid);
      if (!p) return;
      if (typeof payload.x === 'number' && Number.isFinite(payload.x)) p.x = clamp(payload.x, -10.5, 25.5);
      if (typeof payload.z === 'number' && Number.isFinite(payload.z)) p.z = clamp(payload.z, -1e9, 1e9);
      if (typeof payload.y === 'number' && Number.isFinite(payload.y)) p.yaw = clamp(payload.y, -Math.PI, Math.PI);
      if (typeof payload.v === 'number' && Number.isFinite(payload.v)) p.speed = clamp(payload.v, -30, 165);
      if (typeof payload.s === 'number' && Number.isFinite(payload.s)) p.steer = clamp(payload.s, -1, 1);
      if (typeof payload.b === 'number' && Number.isFinite(payload.b)) p.brake = clamp(payload.b, 0, 1);
      if (typeof payload.c === 'string' && VALID_CAR_IDS.has(payload.c)) p.carId = payload.c;
      p.receivedAt = performance.now();
      return;
    }

    if (eventName === 'env') {
      if (isHost) return;
      const nextEnv = sanitizeEnv(payload.env);
      environment = nextEnv;
      if (onEnvironmentChange) onEnvironmentChange(environment);
      pushPresenceTrack();
      notifyRoster();
      return;
    }

    if (eventName === 'crash') {
      if (payload.id === sessionId) return;
      if (onPlayerCrash && payload.name) {
        onPlayerCrash({
          id: payload.id || '',
          name: String(payload.name),
          color: payload.color || '#ff3b5c',
          isSelf: false,
        });
      }
      return;
    }

    if (eventName === 'ping') {
      if (isHost && payload.from && payload.from !== sessionId) {
        sendBroadcast('pong', {
          to: payload.from,
          ct: typeof payload.ct === 'number' ? payload.ct : 0,
          st: Date.now(),
        });
      }
      return;
    }

    if (eventName === 'pong') {
      if (!isHost && payload.to === sessionId && typeof payload.st === 'number' && typeof payload.ct === 'number') {
        const now = Date.now();
        const rtt = Math.max(0, now - payload.ct);
        const sample = payload.st - (payload.ct + rtt * 0.5);
        serverTimeOffset = serverTimeOffset === 0 ? sample : serverTimeOffset * 0.7 + sample * 0.3;
      }
      return;
    }

    if (eventName === 'probe') {
      if (payload.from && payload.from !== sessionId) {
        sendBroadcast('probe_ack', {
          to: payload.from,
          id: sessionId,
          meta: buildSelfPresencePayload(),
        });
      }
      return;
    }

    if (eventName === 'meta') {
      if (payload.id && payload.id !== sessionId && payload.meta && typeof payload.meta === 'object') {
        const isNew = upsertPeerBroadcastMeta(payload.id, payload.meta);
        reconcilePlayersFromPresence(isNew);
      }
      return;
    }

    if (eventName === 'bye') {
      if (payload.id && payload.id !== sessionId) {
        presenceMetas.delete(payload.id);
        reconcilePlayersFromPresence(false);
      }
      return;
    }

    if (eventName === 'closed') {
      if (isHost) return;
      const reason = typeof payload.reason === 'string' && payload.reason ? payload.reason : 'Host closed the room.';
      cleanupLocalState();
      if (onDisconnected && !leavingManually) {
        onDisconnected(reason);
      }
    }
  }

  function startHeartbeatAndPing(activeWs) {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    if (heartbeatTimeoutTimer) {
      clearTimeout(heartbeatTimeoutTimer);
      heartbeatTimeoutTimer = null;
    }
    pendingHeartbeatRef = '';

    const sendHeartbeatNow = () => {
      if (!activeWs || activeWs !== ws || activeWs.readyState !== WebSocket.OPEN) return;
      if (pendingHeartbeatRef) return;
      const ref = nextRef();
      pendingHeartbeatRef = ref;
      sendFrame(activeWs, [null, ref, 'phoenix', 'heartbeat', {}]);
      heartbeatTimeoutTimer = setTimeout(() => {
        if (pendingHeartbeatRef === ref && activeWs === ws) {
          // Stale silent socket (e.g. mobile OS suspended network) -> recycle and auto-reconnect!
          pendingHeartbeatRef = '';
          try {
            activeWs.close();
          } catch {
            // Ignore
          }
        }
      }, HEARTBEAT_TIMEOUT_MS);
    };

    heartbeatTimer = setInterval(sendHeartbeatNow, HEARTBEAT_INTERVAL_MS);

    if (pingTimer) {
      clearInterval(pingTimer);
      pingTimer = null;
    }
    if (!isHost) {
      const sendClockPing = () => {
        if (!connected || isHost || !joined) return;
        sendBroadcast('ping', { from: sessionId, ct: Date.now() });
      };
      sendClockPing();
      pingTimer = setInterval(sendClockPing, PING_INTERVAL_MS);
    }
  }

  function attachLiveSocketHandlers(activeWs) {
    activeWs.onmessage = (ev) => {
      if (activeWs !== ws) return;
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (!Array.isArray(msg) || msg.length < 5) return;

      const [, ref, msgTopic, event, payload] = msg;

      if (event === 'phx_reply') {
        if (ref && ref === pendingHeartbeatRef) {
          pendingHeartbeatRef = '';
          if (heartbeatTimeoutTimer) {
            clearTimeout(heartbeatTimeoutTimer);
            heartbeatTimeoutTimer = null;
          }
          return;
        }
        if (ref && pendingReplies.has(ref)) {
          const entry = pendingReplies.get(ref);
          pendingReplies.delete(ref);
          clearTimeout(entry.timer);
          entry.resolve(payload);
        }
        return;
      }

      if (msgTopic !== topic) return;

      if (event === 'presence_state') {
        applyPresenceState(payload);
        reconcilePlayersFromPresence(false);
        return;
      }

      if (event === 'presence_diff') {
        const newlyJoinedOther = applyPresenceDiff(payload);
        reconcilePlayersFromPresence(newlyJoinedOther);
        return;
      }

      if (event === 'broadcast' && payload && typeof payload === 'object') {
        handleBroadcastEvent(payload.event, payload.payload);
        return;
      }

      if (event === 'phx_error' || event === 'phx_close') {
        if (connected && !leavingManually) {
          joined = false;
          scheduleReconnect();
        }
      }
    };

    activeWs.onclose = () => {
      if (activeWs !== ws) return;
      ws = null;
      joined = false;
      clearPendingReplies('WebSocket closed.');
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
      if (heartbeatTimeoutTimer) {
        clearTimeout(heartbeatTimeoutTimer);
        heartbeatTimeoutTimer = null;
      }
      pendingHeartbeatRef = '';
      if (connected && !leavingManually) {
        scheduleReconnect();
      }
    };

    activeWs.onerror = () => {
      // onclose will handle auto-reconnect cleanly
    };
  }

  function scheduleReconnect(immediate = false) {
    if (!connected || leavingManually || !roomCode || !topic) return;
    if (reconnectTimer) {
      if (!immediate) return;
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }

    const delay = immediate
      ? 120
      : RECONNECT_DELAYS_MS[Math.min(reconnectAttempt, RECONNECT_DELAYS_MS.length - 1)];
    reconnectAttempt += 1;

    reconnectTimer = setTimeout(async () => {
      reconnectTimer = null;
      if (!connected || leavingManually || !roomCode || !topic) return;
      try {
        const opened = await openAndJoinChannel(topic, sessionId, 9000);
        if (!connected || leavingManually) {
          try {
            opened.ws.close();
          } catch {
            // Ignore
          }
          return;
        }
        ws = opened.ws;
        joinRef = opened.joinRef;
        joined = true;
        reconnectAttempt = 0;
        applyPresenceState(opened.initialPresence);
        attachLiveSocketHandlers(ws);
        startHeartbeatAndPing(ws);
        await pushPresenceTrack(ws, joinRef, topic);
        sendBroadcast('meta', { id: sessionId, meta: buildSelfPresencePayload() });
        reconcilePlayersFromPresence(true);
      } catch {
        if (connected && !leavingManually) {
          scheduleReconnect(false);
        }
      }
    }, delay);
  }

  function handleResumeOrOnline() {
    if (!connected || leavingManually) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
      reconnectAttempt = 0;
      scheduleReconnect(true);
    } else if (ws.readyState === WebSocket.OPEN && !pendingHeartbeatRef) {
      // Immediately probe liveness after waking from mobile background (e.g. returning from WhatsApp)
      const activeWs = ws;
      const ref = nextRef();
      pendingHeartbeatRef = ref;
      sendFrame(activeWs, [null, ref, 'phoenix', 'heartbeat', {}]);
      if (heartbeatTimeoutTimer) clearTimeout(heartbeatTimeoutTimer);
      heartbeatTimeoutTimer = setTimeout(() => {
        if (pendingHeartbeatRef === ref && activeWs === ws) {
          pendingHeartbeatRef = '';
          try {
            activeWs.close();
          } catch {
            // Ignore
          }
        }
      }, 4000);
    }
  }

  function bindLifecycleListeners() {
    if (presenceListenersBound) return;
    presenceListenersBound = true;
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', handleResumeOrOnline);
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('online', handleResumeOrOnline);
    }
  }

  function openAndJoinChannel(targetTopic, presenceKey, timeoutMs = 9000) {
    return new Promise((resolve, reject) => {
      let settled = false;
      let socket;
      try {
        socket = new WebSocket(buildRealtimeWsUrl());
      } catch (err) {
        reject(err);
        return;
      }

      const myJoinRef = nextRef();
      let joinReplyOk = false;
      let presenceArrived = false;
      let initialPresence = {};
      const earlyDiffs = [];
      let presenceFallbackTimer = null;

      const finish = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (presenceFallbackTimer) clearTimeout(presenceFallbackTimer);
        if (err) {
          socket.onopen = null;
          socket.onmessage = null;
          socket.onerror = null;
          socket.onclose = null;
          try {
            socket.close();
          } catch {
            // Ignore
          }
          reject(err);
        } else {
          resolve({ ws: socket, joinRef: myJoinRef, initialPresence, earlyDiffs });
        }
      };

      const timer = setTimeout(() => {
        finish(new Error('Connection timed out. Check your internet (Solo mode still works offline).'));
      }, timeoutMs);

      socket.onopen = () => {
        const sent = sendFrame(socket, [
          myJoinRef,
          myJoinRef,
          targetTopic,
          'phx_join',
          {
            config: {
              broadcast: { ack: false, self: false },
              presence: { key: presenceKey, enabled: true },
              postgres_changes: [],
              private: false,
            },
          },
        ]);
        if (!sent) finish(new Error('Failed to send channel join request.'));
      };

      socket.onmessage = (ev) => {
        let msg;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (!Array.isArray(msg) || msg.length < 5) return;
        const [, ref, msgTopic, event, payload] = msg;

        if (event === 'phx_reply' && ref === myJoinRef) {
          if (payload && payload.status === 'ok') {
            joinReplyOk = true;
            if (presenceArrived) {
              finish(null);
            } else {
              // Presence state normally arrives within 5ms; 400ms fallback guarantees we never hang
              presenceFallbackTimer = setTimeout(() => finish(null), 400);
            }
          } else {
            const reason = payload?.response?.reason || 'Channel join rejected.';
            finish(new Error(reason));
          }
          return;
        }

        if (msgTopic === targetTopic && event === 'presence_state') {
          initialPresence = payload && typeof payload === 'object' ? payload : {};
          presenceArrived = true;
          if (joinReplyOk) {
            finish(null);
          }
          return;
        }

        if (msgTopic === targetTopic && event === 'presence_diff' && payload && typeof payload === 'object') {
          earlyDiffs.push(payload);
        }
      };

      socket.onerror = () => {
        finish(new Error('Cannot connect to online server. Check your internet connection.'));
      };

      socket.onclose = () => {
        if (!settled) {
          finish(new Error('Connection closed while joining room.'));
        }
      };
    });
  }

  function cleanupLocalState() {
    stopTimers();
    clearPendingReplies('Left multiplayer room.');

    if (ws) {
      const closingWs = ws;
      ws = null;
      closingWs.onopen = null;
      closingWs.onmessage = null;
      closingWs.onerror = null;
      closingWs.onclose = null;
      try {
        if (closingWs.readyState === WebSocket.OPEN && joinRef && topic) {
          sendFrame(closingWs, [joinRef, nextRef(), topic, 'phx_leave', {}]);
        }
        closingWs.close();
      } catch {
        // Ignore
      }
    }

    topic = '';
    joinRef = '';
    isHost = false;
    connected = false;
    joined = false;
    roomCode = '';
    sessionId = '';
    serverTimeOffset = 0;
    lastSendMs = 0;
    lastSentX = NaN;
    lastSentZ = NaN;
    lastSentSpeed = NaN;
    lastSentBrake = NaN;
    lastSentCarId = '';
    lastLocalPhysics = null;
    reconnectAttempt = 0;
    myMetaSeq = 0;

    presenceMetas.clear();
    players.clear();
    notifyRoster();
  }

  async function leaveRoom() {
    if (!ws && !connected) {
      cleanupLocalState();
      return;
    }
    leavingManually = true;
    if (ws && ws.readyState === WebSocket.OPEN && joined) {
      if (isHost) {
        sendBroadcast('closed', { reason: 'Host closed the room.' });
      } else if (sessionId) {
        sendBroadcast('bye', { id: sessionId });
      }
      await new Promise((r) => setTimeout(r, 80));
    }
    cleanupLocalState();
  }

  async function createPrivateRoom({ name, carId, environment: env } = {}) {
    await leaveRoom();
    bindLifecycleListeners();
    leavingManually = false;

    const myId = generateSessionId();
    const cleanName = sanitizeName(name, 1);
    const cleanCar = sanitizeCarId(carId);
    const cleanEnv = sanitizeEnv(env);

    let chosenCode = '';
    let chosenTopic = '';
    let opened = null;

    for (let attempt = 0; attempt < 6; attempt++) {
      const candidate = generateRoomCode();
      const candidateTopic = `realtime:${MP_ROOM_PREFIX}${candidate}`;
      try {
        const res = await openAndJoinChannel(candidateTopic, myId, 9000);
        const existingKeys = Object.keys(res.initialPresence || {});
        if (existingKeys.length > 0) {
          // Room code already occupied by an active room — try another
          try {
            sendFrame(res.ws, [res.joinRef, nextRef(), candidateTopic, 'phx_leave', {}]);
            res.ws.close();
          } catch {
            // Ignore
          }
          continue;
        }
        chosenCode = candidate;
        chosenTopic = candidateTopic;
        opened = res;
        break;
      } catch (err) {
        throw new Error(friendlyRealtimeError(err, candidate));
      }
    }

    if (!opened) {
      throw new Error('Could not allocate a unique room code. Please try again.');
    }

    ws = opened.ws;
    topic = chosenTopic;
    joinRef = opened.joinRef;
    isHost = true;
    connected = true;
    joined = true;
    roomCode = chosenCode;
    sessionId = myId;
    myName = cleanName;
    myCarId = cleanCar;
    mySlot = 0;
    myColor = PLAYER_PALETTE[0];
    trafficSeed = ((Math.floor(Math.random() * 0x7fffffff) ^ Date.now()) >>> 0) || 1337;
    roomStartTime = Date.now();
    environment = cleanEnv;
    serverTimeOffset = 0;
    reconnectAttempt = 0;

    applyPresenceState(opened.initialPresence);
    attachLiveSocketHandlers(ws);
    startHeartbeatAndPing(ws);

    // Wait for Presence track ack BEFORE showing the 4-letter code so friends can join immediately
    const tracked = await pushPresenceTrack(ws, joinRef, topic);
    if (!tracked) {
      cleanupLocalState();
      throw new Error('Could not register private room. Check your internet and try again.');
    }

    reconcilePlayersFromPresence(false);

    return {
      roomCode,
      sessionId,
      trafficSeed,
      roomStartTime,
      spawn: getAnchorSpawn(),
      players: getRosterList(),
    };
  }

  async function joinPrivateRoom({ roomCode: rawCode, name, carId } = {}) {
    const code = String(rawCode || '').trim().toUpperCase().replace(/[^A-Z]/g, '');
    if (code.length !== 4) {
      throw new Error('Enter a valid 4-letter room code.');
    }

    await leaveRoom();
    bindLifecycleListeners();
    leavingManually = false;

    const myId = generateSessionId();
    const cleanName = sanitizeName(name, 2);
    const cleanCar = sanitizeCarId(carId);
    const targetTopic = `realtime:${MP_ROOM_PREFIX}${code}`;

    let opened;
    try {
      opened = await openAndJoinChannel(targetTopic, myId, 9000);
    } catch (err) {
      throw new Error(friendlyRealtimeError(err, code));
    }

    applyPresenceState(opened.initialPresence);
    if (Array.isArray(opened.earlyDiffs)) {
      for (let i = 0; i < opened.earlyDiffs.length; i++) {
        applyPresenceDiff(opened.earlyDiffs[i]);
      }
    }

    // Dual cross-node discovery: if Presence CRDT hasn't synced across Supabase cluster nodes yet
    // (or Host is mid-reconnect from WhatsApp), immediately send a PubSub broadcast 'probe' (~50ms RTT)!
    if (presenceMetas.size === 0) {
      await new Promise((resolve) => {
        let done = false;
        let settleSoonTimer = null;
        const finishWait = () => {
          if (done) return;
          done = true;
          clearTimeout(waitTimer);
          clearTimeout(retryProbeTimer);
          if (settleSoonTimer) clearTimeout(settleSoonTimer);
          resolve();
        };
        const sendProbe = () => {
          sendFrame(opened.ws, [
            opened.joinRef,
            nextRef(),
            targetTopic,
            'broadcast',
            { type: 'broadcast', event: 'probe', payload: { from: myId } },
          ]);
        };
        const waitTimer = setTimeout(finishWait, 2200);
        const retryProbeTimer = setTimeout(() => {
          if (!done && presenceMetas.size === 0) sendProbe();
        }, 700);

        opened.ws.onmessage = (ev) => {
          let msg;
          try {
            msg = JSON.parse(ev.data);
          } catch {
            return;
          }
          if (!Array.isArray(msg) || msg.length < 5) return;
          const [, , msgTopic, event, payload] = msg;
          if (msgTopic !== targetTopic) return;

          if (event === 'presence_diff') {
            applyPresenceDiff(payload);
            if (presenceMetas.size > 0) finishWait();
            return;
          }

          if (
            event === 'broadcast' &&
            payload &&
            payload.event === 'probe_ack' &&
            payload.payload &&
            payload.payload.to === myId &&
            payload.payload.id &&
            payload.payload.meta
          ) {
            const pid = payload.payload.id;
            upsertPeerBroadcastMeta(pid, payload.payload.meta);
            // Wait a tiny 120ms window to collect probe_acks from any other peers in the room
            if (!settleSoonTimer) {
              settleSoonTimer = setTimeout(finishWait, 120);
            }
          }
        };

        sendProbe();
      });
    }

    if (presenceMetas.size === 0) {
      try {
        sendFrame(opened.ws, [opened.joinRef, nextRef(), targetTopic, 'phx_leave', {}]);
        opened.ws.close();
      } catch {
        // Ignore
      }
      presenceMetas.clear();
      throw new Error(`Room ${code} not found. Check the 4-letter code and make sure the host is online.`);
    }

    if (presenceMetas.size >= MP_MAX_PLAYERS) {
      try {
        sendFrame(opened.ws, [opened.joinRef, nextRef(), targetTopic, 'phx_leave', {}]);
        opened.ws.close();
      } catch {
        // Ignore
      }
      presenceMetas.clear();
      throw new Error(`Room ${code} is full (${MP_MAX_PLAYERS}/${MP_MAX_PLAYERS} players).`);
    }

    // Extract authoritative room config from Host presence (fallback to first peer if host is mid-reconnect)
    let roomHostMeta = null;
    let firstMeta = null;
    presenceMetas.forEach((_rm, key) => {
      const m = getLatestMetaForKey(key);
      if (!m) return;
      if (!firstMeta) firstMeta = m;
      if (m.h === 1) roomHostMeta = m;
    });
    const refMeta = roomHostMeta || firstMeta;

    const assigned = pickNextAvailableSlotAndColor(myId);

    ws = opened.ws;
    topic = targetTopic;
    joinRef = opened.joinRef;
    isHost = false;
    connected = true;
    joined = true;
    roomCode = code;
    sessionId = myId;
    myName = cleanName;
    myCarId = cleanCar;
    mySlot = assigned.slot;
    myColor = assigned.color;
    trafficSeed = (refMeta && Number(refMeta.sd)) || 1337;
    roomStartTime = (refMeta && Number(refMeta.st)) || Date.now();
    environment = sanitizeEnv(refMeta && refMeta.ev);
    serverTimeOffset = 0;
    reconnectAttempt = 0;

    attachLiveSocketHandlers(ws);
    startHeartbeatAndPing(ws);

    const tracked = await pushPresenceTrack(ws, joinRef, topic);
    if (!tracked) {
      cleanupLocalState();
      throw new Error(`Could not complete join for room ${code}. Please try again.`);
    }
    // Announce presence immediately via PubSub Broadcast so cross-node peers see us in <60ms
    sendBroadcast('meta', { id: sessionId, meta: buildSelfPresencePayload() });

    reconcilePlayersFromPresence(false);
    if (onEnvironmentChange) {
      onEnvironmentChange(environment);
    }

    return {
      roomCode,
      sessionId,
      trafficSeed,
      roomStartTime,
      spawn: getAnchorSpawn(),
      players: getRosterList(),
    };
  }

  // Shared Staging Area spawn point (used at race start AND on every crash respawn)
  function getAnchorSpawn() {
    const self = players.get(sessionId);
    const slot = self && typeof self.slot === 'number' ? self.slot : mySlot;
    const bay = STAGING_BAYS[slot % STAGING_BAYS.length];
    return {
      x: bay.x,
      distance: bay.distance,
      standingStart: true,
    };
  }

  function sendEnvironment(nextEnv) {
    if (!connected || !isHost) return false;
    const clean = sanitizeEnv(nextEnv);
    environment = clean;
    sendBroadcast('env', { env: clean });
    pushPresenceTrack();
    notifyRoster();
    return true;
  }

  function sendState(physicsState, nowMs, force = false) {
    if (!connected || !physicsState) return;
    lastLocalPhysics = physicsState;

    const brakeVal = Math.max(physicsState.brake || 0, physicsState.handbrake || 0);
    const carId = sanitizeCarId(physicsState.carId);

    const self = players.get(sessionId);
    if (self) {
      self.x = physicsState.x;
      self.z = physicsState.distance;
      self.yaw = physicsState.yawVisual;
      self.speed = physicsState.speed;
      self.steer = physicsState.steerAngle;
      self.brake = brakeVal;
      self.carId = carId;
      self.receivedAt = nowMs;
    }

    // No other players in room -> skip network traffic completely
    if (players.size <= 1 || !joined) return;

    const isStationary =
      Math.abs(physicsState.speed) < 0.05 &&
      Math.abs(physicsState.x - lastSentX) < 0.01 &&
      Math.abs(physicsState.distance - lastSentZ) < 0.02 &&
      Math.abs(brakeVal - lastSentBrake) < 0.05 &&
      carId === lastSentCarId;

    const minInterval = isStationary ? IDLE_STATE_INTERVAL_MS : getAdaptiveSendIntervalMs(players.size);
    if (!force && nowMs - lastSendMs < minInterval) return;

    lastSendMs = nowMs;
    lastSentX = physicsState.x;
    lastSentZ = physicsState.distance;
    lastSentSpeed = physicsState.speed;
    lastSentBrake = brakeVal;
    lastSentCarId = carId;

    sendBroadcast(
      'st',
      {
        id: sessionId,
        x: Math.round(physicsState.x * 1000) / 1000,
        z: Math.round(physicsState.distance * 100) / 100,
        y: Math.round(physicsState.yawVisual * 1000) / 1000,
        v: Math.round(physicsState.speed * 100) / 100,
        s: Math.round(physicsState.steerAngle * 1000) / 1000,
        b: Math.round(brakeVal * 100) / 100,
        c: carId,
      },
      !force
    );
  }

  function sendCrash() {
    if (!connected) return;
    const self = players.get(sessionId);
    const selfName = self ? self.name : myName;
    const selfColor = self ? self.color : myColor;
    if (onPlayerCrash) {
      onPlayerCrash({ id: sessionId, name: selfName, color: selfColor, isSelf: true });
    }
    sendBroadcast('crash', { id: sessionId, name: selfName, color: selfColor });
  }

  function sendProfile({ name, carId } = {}) {
    if (!connected) return;
    if (name !== undefined) myName = sanitizeName(name, mySlot + 1);
    if (carId !== undefined) myCarId = sanitizeCarId(carId);
    const self = players.get(sessionId);
    if (self) {
      self.name = myName;
      self.carId = myCarId;
    }
    pushPresenceTrack();
    sendBroadcast('meta', { id: sessionId, meta: buildSelfPresencePayload() });
    notifyRoster();
  }

  return {
    createPrivateRoom,
    joinPrivateRoom,
    leaveRoom,
    sendState,
    sendProfile,
    sendCrash,
    sendEnvironment,
    getServerNow,
    getAnchorSpawn,
    getEnvironment: () => environment,
    getRosterList,
    getRemotePlayersMap: () => players,
    getSessionId: () => sessionId,
    getRoomCode: () => roomCode,
    getTrafficSeed: () => trafficSeed,
    getRoomStartTime: () => roomStartTime,
    isConnected: () => connected,
    isHost: () => isHost,
  };
}
