// Built-in Serverless Peer-to-Peer (WebRTC) Multiplayer for Redline (2-8 players)
// Host player's PC acts as the room host; no cloud server deployment required.
// Works identically in Electron PC and Web/Mobile; Solo mode remains 100% offline.

import { Peer } from 'peerjs';
import { P2P_ROOM_PREFIX, P2P_MAX_PLAYERS, P2P_PEER_OPTIONS } from './config.js';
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

const SEND_INTERVAL_MS = 50; // 20 Hz updates
const HOST_BROADCAST_MS = 50; // 20 Hz host state relay
const MAX_STATE_BUFFER_BYTES = 16384; // Drop redundant 20 Hz snapshots if WebRTC send buffer backs up

function isChannelCongested(conn) {
  const dc = conn && conn.dataChannel;
  return Boolean(dc && typeof dc.bufferedAmount === 'number' && dc.bufferedAmount > MAX_STATE_BUFFER_BYTES);
}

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

function friendlyPeerError(err, code) {
  const type = err?.type || '';
  const msg = String(err?.message || err || '');
  const lower = msg.toLowerCase();

  if (type === 'peer-unavailable' || lower.includes('could not connect to peer')) {
    return `Room ${code || ''} not found. Check the 4-letter code and make sure the host is online.`;
  }
  if (type === 'unavailable-id') {
    return 'Room code is already in use. Please try again.';
  }
  if (
    type === 'network' ||
    type === 'server-error' ||
    type === 'socket-error' ||
    type === 'socket-closed' ||
    lower.includes('lost connection') ||
    lower.includes('failed to fetch')
  ) {
    return 'Cannot connect to P2P matchmaking. Check your internet (Solo mode still works offline).';
  }
  if (type === 'browser-incompatible') {
    return 'WebRTC is not supported in this browser.';
  }
  return msg || 'Could not connect to multiplayer room.';
}

export function createMultiplayer(callbacks = {}) {
  const { onRosterChange, onDisconnected, onEnvironmentChange, onPlayerCrash } = callbacks;

  let peer = null;
  let isHost = false;
  let connected = false;
  let roomCode = '';
  let sessionId = '';
  let trafficSeed = 1;
  let roomStartTime = 0;
  let environment = 'night';
  let serverTimeOffset = 0;
  let lastSendMs = 0;
  let colorCursor = 0;
  let hostBroadcastTimer = null;
  let pingTimer = null;
  let hostConn = null; // Guest -> Host DataConnection
  let leavingManually = false;

  // Host -> Map<guestId, DataConnection>
  const guestConns = new Map();

  // Map<sessionId, { sessionId, name, color, carId, x, z, yaw, speed, steer, brake, receivedAt }>
  const players = new Map();

  function getServerNow() {
    return Date.now() + serverTimeOffset;
  }

  function getRosterList() {
    const list = [];
    players.forEach((p) => {
      list.push({
        sessionId: p.sessionId,
        name: p.name,
        color: p.color,
        carId: p.carId,
        isSelf: p.sessionId === sessionId,
        speedKmh: Math.round(Math.abs(p.speed || 0) * 3.6),
      });
    });
    return list;
  }

  function serializeRoster() {
    const arr = [];
    players.forEach((p) => {
      arr.push({
        id: p.sessionId,
        name: p.name,
        color: p.color,
        carId: p.carId,
        slot: p.slot || 0,
        x: p.x,
        z: p.z,
        yaw: p.yaw,
        speed: p.speed,
        steer: p.steer,
        brake: p.brake,
      });
    });
    return arr;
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

  function applyRosterFromHost(rosterArr) {
    if (!Array.isArray(rosterArr)) return;
    const now = performance.now();
    const seen = new Set();

    for (let i = 0; i < rosterArr.length; i++) {
      const item = rosterArr[i];
      if (!item || !item.id) continue;
      seen.add(item.id);
      const existing = players.get(item.id);
      if (!existing) {
        players.set(item.id, {
          sessionId: item.id,
          name: item.name || 'RACER',
          color: item.color || '#38e8ff',
          carId: sanitizeCarId(item.carId),
          slot: typeof item.slot === 'number' ? item.slot : i,
          x: Number(item.x) || STAGING_BAYS[i % STAGING_BAYS.length].x,
          z: Number(item.z) || STAGING_BAYS[i % STAGING_BAYS.length].distance,
          yaw: Number(item.yaw) || 0,
          speed: Number(item.speed) || 0,
          steer: Number(item.steer) || 0,
          brake: Number(item.brake) || 0,
          receivedAt: now,
        });
      } else {
        existing.name = item.name || existing.name;
        existing.color = item.color || existing.color;
        existing.carId = sanitizeCarId(item.carId);
        if (typeof item.slot === 'number') existing.slot = item.slot;
      }
    }

    for (const sid of Array.from(players.keys())) {
      if (!seen.has(sid)) {
        players.delete(sid);
      }
    }
    notifyRoster();
  }

  function applySnapshotFromHost(entries) {
    if (!Array.isArray(entries)) return;
    const now = performance.now();
    for (let i = 0; i < entries.length; i++) {
      const s = entries[i];
      if (!s || !s.id || s.id === sessionId) continue;
      const p = players.get(s.id);
      if (!p) continue;
      p.x = Number(s.x) || 0;
      p.z = Number(s.z) || 0;
      p.yaw = Number(s.y) || 0;
      p.speed = Number(s.v) || 0;
      p.steer = Number(s.s) || 0;
      p.brake = Number(s.b) || 0;
      if (s.c && VALID_CAR_IDS.has(s.c)) {
        p.carId = s.c;
      }
      p.receivedAt = now;
    }
  }

  function broadcastToGuests(packet, excludeId = null, dropIfCongested = false) {
    guestConns.forEach((conn, gid) => {
      if (gid === excludeId || !conn || !conn.open) return;
      if (dropIfCongested && isChannelCongested(conn)) return;
      try {
        conn.send(packet);
      } catch {
        // Ignore transient write errors on closing channels
      }
    });
  }

  function hostBroadcastStates() {
    if (!isHost || !connected || guestConns.size === 0) return;
    const list = [];
    players.forEach((p) => {
      list.push({
        id: p.sessionId,
        x: Math.round(p.x * 1000) / 1000,
        z: Math.round(p.z * 100) / 100,
        y: Math.round(p.yaw * 1000) / 1000,
        v: Math.round(p.speed * 100) / 100,
        s: Math.round(p.steer * 1000) / 1000,
        b: Math.round(p.brake * 100) / 100,
        c: p.carId,
      });
    });
    broadcastToGuests({ t: 'snap', p: list }, null, true);
  }

  function setupHostIncomingConnection(conn) {
    let guestId = conn.peer;
    let admitted = false;

    const removeGuest = () => {
      if (!admitted) return;
      admitted = false;
      guestConns.delete(guestId);
      if (players.delete(guestId)) {
        broadcastToGuests({ t: 'roster', roster: serializeRoster() });
        notifyRoster();
      }
    };

    conn.on('data', (msg) => {
      if (!msg || typeof msg !== 'object') return;

      if (msg.t === 'hello') {
        if (admitted) return;
        if (players.size >= P2P_MAX_PLAYERS) {
          try {
            conn.send({ t: 'reject', reason: `Room ${roomCode} is full (${P2P_MAX_PLAYERS}/${P2P_MAX_PLAYERS} players).` });
          } catch {
            // Ignore
          }
          setTimeout(() => {
            try {
              conn.close();
            } catch {
              // Ignore
            }
          }, 120);
          return;
        }

        admitted = true;
        guestId = conn.peer;
        // Allocate first unused Staging Area bay slot (0..7) so players never overlap on spawn
        const usedSlots = new Set();
        players.forEach((p) => usedSlots.add(p.slot));
        let baySlot = 0;
        while (usedSlots.has(baySlot) && baySlot < P2P_MAX_PLAYERS) baySlot++;
        const colorIdx = colorCursor++;
        const assignedColor = PLAYER_PALETTE[colorIdx % PLAYER_PALETTE.length];
        const bay = STAGING_BAYS[baySlot % STAGING_BAYS.length];

        players.set(guestId, {
          sessionId: guestId,
          name: sanitizeName(msg.name, colorIdx + 1),
          color: assignedColor,
          carId: sanitizeCarId(msg.carId),
          slot: baySlot,
          x: bay.x,
          z: bay.distance,
          yaw: 0,
          speed: 0,
          steer: 0,
          brake: 0,
          receivedAt: performance.now(),
        });
        guestConns.set(guestId, conn);

        const roster = serializeRoster();
        try {
          conn.send({
            t: 'welcome',
            roomCode,
            trafficSeed,
            roomStartTime,
            environment,
            serverTime: Date.now(),
            selfId: guestId,
            roster,
          });
        } catch {
          removeGuest();
          return;
        }

        broadcastToGuests({ t: 'roster', roster }, guestId);
        notifyRoster();
        return;
      }

      if (!admitted) return;

      if (msg.t === 'state') {
        const p = players.get(guestId);
        if (!p) return;
        if (typeof msg.x === 'number' && Number.isFinite(msg.x)) p.x = clamp(msg.x, -10.5, 25.5);
        if (typeof msg.z === 'number' && Number.isFinite(msg.z)) p.z = clamp(msg.z, -1e9, 1e9);
        if (typeof msg.y === 'number' && Number.isFinite(msg.y)) p.yaw = clamp(msg.y, -Math.PI, Math.PI);
        if (typeof msg.v === 'number' && Number.isFinite(msg.v)) p.speed = clamp(msg.v, -30, 165);
        if (typeof msg.s === 'number' && Number.isFinite(msg.s)) p.steer = clamp(msg.s, -1, 1);
        if (typeof msg.b === 'number' && Number.isFinite(msg.b)) p.brake = clamp(msg.b, 0, 1);
        if (typeof msg.c === 'string' && VALID_CAR_IDS.has(msg.c)) p.carId = msg.c;
        p.receivedAt = performance.now();
        return;
      }

      if (msg.t === 'profile') {
        const p = players.get(guestId);
        if (!p) return;
        if (msg.name !== undefined) p.name = sanitizeName(msg.name, 1);
        if (msg.carId !== undefined) p.carId = sanitizeCarId(msg.carId);
        broadcastToGuests({ t: 'roster', roster: serializeRoster() });
        notifyRoster();
        return;
      }

      if (msg.t === 'crash') {
        const p = players.get(guestId);
        if (!p) return;
        const payload = { t: 'crash', id: guestId, name: p.name, color: p.color };
        broadcastToGuests(payload, guestId);
        if (onPlayerCrash) {
          onPlayerCrash({ id: guestId, name: p.name, color: p.color, isSelf: false });
        }
        return;
      }

      if (msg.t === 'ping') {
        try {
          conn.send({ t: 'pong', ct: typeof msg.ct === 'number' ? msg.ct : 0, st: Date.now() });
        } catch {
          // Ignore
        }
      }
    });

    conn.on('close', removeGuest);
    conn.on('error', removeGuest);
  }

  function cleanupLocalState() {
    if (hostBroadcastTimer) {
      clearInterval(hostBroadcastTimer);
      hostBroadcastTimer = null;
    }
    if (pingTimer) {
      clearInterval(pingTimer);
      pingTimer = null;
    }
    guestConns.forEach((conn) => {
      try {
        conn.close();
      } catch {
        // Ignore
      }
    });
    guestConns.clear();

    if (hostConn) {
      try {
        hostConn.close();
      } catch {
        // Ignore
      }
      hostConn = null;
    }

    if (peer) {
      try {
        peer.destroy();
      } catch {
        // Ignore
      }
      peer = null;
    }

    isHost = false;
    connected = false;
    roomCode = '';
    sessionId = '';
    serverTimeOffset = 0;
    lastSendMs = 0;
    colorCursor = 0;
    players.clear();
    notifyRoster();
  }

  async function leaveRoom() {
    if (!peer && !connected) {
      cleanupLocalState();
      return;
    }
    leavingManually = true;
    if (isHost) {
      broadcastToGuests({ t: 'closed', reason: 'Host closed the room.' });
    }
    cleanupLocalState();
  }

  function openPeerInstance(desiredId, timeoutMs = 10000) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const p = desiredId ? new Peer(desiredId, P2P_PEER_OPTIONS) : new Peer(P2P_PEER_OPTIONS);

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          p.destroy();
        } catch {
          // Ignore
        }
        reject(new Error('Connection timed out. Check your internet (Solo mode still works offline).'));
      }, timeoutMs);

      p.once('open', (id) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ peer: p, id });
      });

      p.once('error', (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          p.destroy();
        } catch {
          // Ignore
        }
        reject(err);
      });
    });
  }

  async function createPrivateRoom({ name, carId, environment: env } = {}) {
    await leaveRoom();
    leavingManually = false;

    let createdPeer = null;
    let chosenCode = '';
    let chosenId = '';

    for (let attempt = 0; attempt < 8; attempt++) {
      const candidate = generateRoomCode();
      const peerId = `${P2P_ROOM_PREFIX}${candidate}`;
      try {
        const opened = await openPeerInstance(peerId, 10000);
        createdPeer = opened.peer;
        chosenCode = candidate;
        chosenId = opened.id;
        break;
      } catch (err) {
        if (err && err.type === 'unavailable-id' && attempt < 7) {
          continue;
        }
        throw new Error(friendlyPeerError(err, candidate));
      }
    }

    if (!createdPeer) {
      throw new Error('Could not allocate a unique room code. Please try again.');
    }

    peer = createdPeer;
    isHost = true;
    connected = true;
    roomCode = chosenCode;
    sessionId = chosenId;
    trafficSeed = ((Math.floor(Math.random() * 0x7fffffff) ^ Date.now()) >>> 0) || 1337;
    roomStartTime = Date.now();
    environment = sanitizeEnv(env);
    serverTimeOffset = 0;
    colorCursor = 1;

    const hostBay = STAGING_BAYS[0];
    players.set(sessionId, {
      sessionId,
      name: sanitizeName(name, 1),
      color: PLAYER_PALETTE[0],
      carId: sanitizeCarId(carId),
      slot: 0,
      x: hostBay.x,
      z: hostBay.distance,
      yaw: 0,
      speed: 0,
      steer: 0,
      brake: 0,
      receivedAt: performance.now(),
    });

    peer.on('connection', (conn) => {
      if (!connected || !isHost) return;
      setupHostIncomingConnection(conn);
    });

    peer.on('error', () => {
      // Non-fatal signaling glitches shouldn't drop already-established WebRTC peers
    });

    hostBroadcastTimer = setInterval(hostBroadcastStates, HOST_BROADCAST_MS);
    notifyRoster();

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
    leavingManually = false;

    let guestPeer = null;
    let myId = '';
    try {
      const opened = await openPeerInstance(undefined, 10000);
      guestPeer = opened.peer;
      myId = opened.id;
    } catch (err) {
      throw new Error(friendlyPeerError(err, code));
    }

    peer = guestPeer;
    const hostPeerId = `${P2P_ROOM_PREFIX}${code}`;

    return await new Promise((resolve, reject) => {
      let settled = false;
      const fail = (errOrMsg) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        cleanupLocalState();
        reject(errOrMsg instanceof Error ? errOrMsg : new Error(String(errOrMsg)));
      };

      const timeout = setTimeout(() => {
        fail(`Could not reach room ${code}. Make sure the host created it and both devices are online.`);
      }, 12000);

      const onPeerError = (err) => {
        if (!settled) {
          fail(new Error(friendlyPeerError(err, code)));
        }
      };
      guestPeer.on('error', onPeerError);

      const conn = guestPeer.connect(hostPeerId, {
        reliable: true,
        serialization: 'json',
      });
      hostConn = conn;

      conn.on('open', () => {
        try {
          conn.send({
            t: 'hello',
            name: sanitizeName(name, 2),
            carId: sanitizeCarId(carId),
          });
        } catch (e) {
          fail(e);
        }
      });

      conn.on('data', (msg) => {
        if (!msg || typeof msg !== 'object') return;

        if (msg.t === 'reject') {
          fail(msg.reason || `Could not join room ${code}.`);
          return;
        }

        if (msg.t === 'welcome' && !settled) {
          settled = true;
          clearTimeout(timeout);

          isHost = false;
          connected = true;
          roomCode = String(msg.roomCode || code).toUpperCase();
          sessionId = msg.selfId || myId;
          trafficSeed = Number(msg.trafficSeed) || 1337;
          roomStartTime = Number(msg.roomStartTime) || Date.now();
          environment = sanitizeEnv(msg.environment);
          if (typeof msg.serverTime === 'number') {
            serverTimeOffset = msg.serverTime - Date.now();
          }
          applyRosterFromHost(msg.roster);
          if (onEnvironmentChange) {
            onEnvironmentChange(environment);
          }

          // Keep host clock offset tight for identical shared highway traffic
          const sendPing = () => {
            if (!hostConn || !hostConn.open) return;
            try {
              hostConn.send({ t: 'ping', ct: Date.now() });
            } catch {
              // Ignore
            }
          };
          sendPing();
          pingTimer = setInterval(sendPing, 5000);

          resolve({
            roomCode,
            sessionId,
            trafficSeed,
            roomStartTime,
            spawn: getAnchorSpawn(),
            players: getRosterList(),
          });
          return;
        }

        if (!connected) return;

        if (msg.t === 'roster') {
          applyRosterFromHost(msg.roster);
        } else if (msg.t === 'snap') {
          applySnapshotFromHost(msg.p);
        } else if (msg.t === 'env') {
          environment = sanitizeEnv(msg.env);
          if (onEnvironmentChange) {
            onEnvironmentChange(environment);
          }
          notifyRoster();
        } else if (msg.t === 'crash') {
          if (onPlayerCrash && msg.name) {
            onPlayerCrash({
              id: msg.id || '',
              name: String(msg.name),
              color: msg.color || '#ff3b5c',
              isSelf: msg.id === sessionId,
            });
          }
        } else if (msg.t === 'pong') {
          if (typeof msg.st === 'number' && typeof msg.ct === 'number') {
            const now = Date.now();
            const rtt = Math.max(0, now - msg.ct);
            const sample = msg.st - (msg.ct + rtt * 0.5);
            serverTimeOffset = serverTimeOffset === 0 ? sample : serverTimeOffset * 0.7 + sample * 0.3;
          }
        } else if (msg.t === 'closed') {
          const reason = msg.reason || 'Host closed the room.';
          cleanupLocalState();
          if (onDisconnected && !leavingManually) {
            onDisconnected(reason);
          }
        }
      });

      conn.on('close', () => {
        if (!settled) {
          fail(`Room ${code} closed before joining.`);
          return;
        }
        if (!connected) return;
        const wasManual = leavingManually;
        cleanupLocalState();
        if (onDisconnected && !wasManual) {
          onDisconnected('Disconnected — host closed the room.');
        }
      });

      conn.on('error', (err) => {
        if (!settled) {
          fail(new Error(friendlyPeerError(err, code)));
        }
      });
    });
  }

  // Shared Staging Area spawn point (used at race start AND on every crash respawn)
  function getAnchorSpawn() {
    const self = players.get(sessionId);
    const slot = self && typeof self.slot === 'number' ? self.slot : 0;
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
    broadcastToGuests({ t: 'env', env: clean });
    notifyRoster();
    return true;
  }

  function sendState(physicsState, nowMs, force = false) {
    if (!connected || !physicsState) return;
    if (!force && nowMs - lastSendMs < SEND_INTERVAL_MS) return;
    lastSendMs = nowMs;

    const brakeVal = Math.max(physicsState.brake || 0, physicsState.handbrake || 0);
    if (isHost) {
      const self = players.get(sessionId);
      if (!self) return;
      self.x = physicsState.x;
      self.z = physicsState.distance;
      self.yaw = physicsState.yawVisual;
      self.speed = physicsState.speed;
      self.steer = physicsState.steerAngle;
      self.brake = brakeVal;
      self.carId = physicsState.carId || 'ateca';
      self.receivedAt = nowMs;
      if (force) {
        hostBroadcastStates();
      }
    } else if (hostConn && hostConn.open) {
      if (!force && isChannelCongested(hostConn)) return;
      try {
        hostConn.send({
          t: 'state',
          x: Math.round(physicsState.x * 1000) / 1000,
          z: Math.round(physicsState.distance * 100) / 100,
          y: Math.round(physicsState.yawVisual * 1000) / 1000,
          v: Math.round(physicsState.speed * 100) / 100,
          s: Math.round(physicsState.steerAngle * 1000) / 1000,
          b: Math.round(brakeVal * 100) / 100,
          c: physicsState.carId || 'ateca',
        });
      } catch {
        // Ignore transient write error
      }
    }
  }

  function sendCrash() {
    if (!connected) return;
    const self = players.get(sessionId);
    const selfName = self ? self.name : 'RACER';
    const selfColor = self ? self.color : '#ff3b5c';
    if (onPlayerCrash) {
      onPlayerCrash({ id: sessionId, name: selfName, color: selfColor, isSelf: true });
    }
    if (isHost) {
      broadcastToGuests({ t: 'crash', id: sessionId, name: selfName, color: selfColor });
    } else if (hostConn && hostConn.open) {
      try {
        hostConn.send({ t: 'crash' });
      } catch {
        // Ignore transient write error
      }
    }
  }

  function sendProfile({ name, carId } = {}) {
    if (!connected) return;
    if (isHost) {
      const self = players.get(sessionId);
      if (!self) return;
      if (name !== undefined) self.name = sanitizeName(name, 1);
      if (carId !== undefined) self.carId = sanitizeCarId(carId);
      broadcastToGuests({ t: 'roster', roster: serializeRoster() });
      notifyRoster();
    } else if (hostConn && hostConn.open) {
      try {
        hostConn.send({ t: 'profile', name, carId });
      } catch {
        // Ignore
      }
    }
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
