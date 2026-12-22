// Colyseus 0.18 Multiplayer Client for Redline Private Rooms (2-8 players)
// Works identically in Electron PC and Web/Mobile browsers; Solo mode remains 100% offline.

import { Client, Callbacks } from '@colyseus/sdk';
import { SERVER_URL } from './config.js';

const SEND_INTERVAL_MS = 50; // 20 Hz transform updates (within 15-20 Hz target)
const LANE_CENTERS = [-5.55, -1.85, 1.85, 5.55];

function friendlyConnectError(err, code) {
  const msg = String(err?.message || err || '');
  const lower = msg.toLowerCase();
  if (lower.includes('locked') || lower.includes('full') || lower.includes('maxclients')) {
    return `Room ${code || ''} is full (8/8 players).`;
  }
  if (lower.includes('not found') || lower.includes('invalid roomid') || err?.code === 4212) {
    return `Room ${code || ''} not found. Check the 4-letter code.`;
  }
  if (
    lower.includes('fetch') ||
    lower.includes('network') ||
    lower.includes('failed') ||
    lower.includes('econnrefused') ||
    lower.includes('websocket')
  ) {
    return `Cannot reach server (${SERVER_URL}). Solo mode still works offline.`;
  }
  return msg || 'Failed to connect to multiplayer room.';
}

export function createMultiplayer(callbacks = {}) {
  const { onRosterChange, onDisconnected } = callbacks;

  let client = null;
  let room = null;
  let roomCode = '';
  let sessionId = '';
  let trafficSeed = 1;
  let roomStartTime = 0;
  let serverTimeOffset = 0;
  let lastSendMs = 0;
  let pingTimer = null;
  let leavingManually = false;

  // Map<sessionId, { sessionId, name, color, carId, x, z, yaw, speed, steer, brake, receivedAt }>
  const players = new Map();

  // Pre-allocated outbound state packet (zero per-frame allocations)
  const statePacket = {
    x: 0,
    z: 0,
    yaw: 0,
    speed: 0,
    steer: 0,
    brake: 0,
    carId: 'gt3rs',
  };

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

  function notifyRoster() {
    if (onRosterChange) {
      onRosterChange({
        connected: Boolean(room),
        roomCode,
        sessionId,
        players: getRosterList(),
      });
    }
  }

  function upsertPlayerSnapshot(sid, src) {
    const now = performance.now();
    let snap = players.get(sid);
    const isNew = !snap;
    const prevName = snap ? snap.name : '';
    const prevCar = snap ? snap.carId : '';
    const prevColor = snap ? snap.color : '';

    if (!snap) {
      snap = {
        sessionId: sid,
        name: src.name || 'RACER',
        color: src.color || '#38e8ff',
        carId: src.carId || 'gt3rs',
        x: Number(src.x) || 0,
        z: Number(src.z) || 0,
        yaw: Number(src.yaw) || 0,
        speed: Number(src.speed) || 0,
        steer: Number(src.steer) || 0,
        brake: Number(src.brake) || 0,
        receivedAt: now,
      };
      players.set(sid, snap);
    } else {
      snap.name = src.name || snap.name;
      snap.color = src.color || snap.color;
      snap.carId = src.carId || snap.carId;
      snap.x = Number(src.x) || 0;
      snap.z = Number(src.z) || 0;
      snap.yaw = Number(src.yaw) || 0;
      snap.speed = Number(src.speed) || 0;
      snap.steer = Number(src.steer) || 0;
      snap.brake = Number(src.brake) || 0;
      snap.receivedAt = now;
    }

    if (isNew || prevName !== snap.name || prevCar !== snap.carId || prevColor !== snap.color) {
      notifyRoster();
    }
  }

  function syncPlayersFromState(state) {
    if (!state || !state.players) return;
    if (typeof state.trafficSeed === 'number' && state.trafficSeed > 0) {
      trafficSeed = state.trafficSeed;
    }
    if (typeof state.roomStartTime === 'number' && state.roomStartTime > 0) {
      roomStartTime = state.roomStartTime;
    }

    const seen = new Set();
    state.players.forEach((p, sid) => {
      seen.add(sid);
      upsertPlayerSnapshot(sid, p);
    });

    let removedAny = false;
    for (const sid of players.keys()) {
      if (!seen.has(sid)) {
        players.delete(sid);
        removedAny = true;
      }
    }
    if (removedAny) {
      notifyRoster();
    }
  }

  function startClockSync(activeRoom) {
    if (pingTimer) clearInterval(pingTimer);
    activeRoom.onMessage('pong', (msg) => {
      if (!msg || typeof msg.serverTime !== 'number' || typeof msg.clientTime !== 'number') return;
      const now = Date.now();
      const rtt = Math.max(0, now - msg.clientTime);
      const sampleOffset = msg.serverTime - (msg.clientTime + rtt * 0.5);
      // Smooth clock offset once initialized
      serverTimeOffset = serverTimeOffset === 0 ? sampleOffset : serverTimeOffset * 0.7 + sampleOffset * 0.3;
    });

    const sendPing = () => {
      if (!room || room !== activeRoom) return;
      try {
        activeRoom.send('ping', { clientTime: Date.now() });
      } catch {
        // Ignore transient send errors during disconnect
      }
    };
    sendPing();
    pingTimer = setInterval(sendPing, 5000);
  }

  function waitForInitialState(activeRoom, timeoutMs = 5000) {
    return new Promise((resolve) => {
      if (activeRoom.state && activeRoom.state.trafficSeed > 0 && activeRoom.state.roomStartTime > 0) {
        resolve(activeRoom.state);
        return;
      }
      let settled = false;
      const done = (st) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(st || activeRoom.state);
      };
      const timer = setTimeout(() => done(activeRoom.state), timeoutMs);
      activeRoom.onStateChange.once((st) => done(st));
    });
  }

  async function attachRoom(joinedRoom) {
    room = joinedRoom;
    roomCode = String(joinedRoom.roomId || '').toUpperCase();
    sessionId = joinedRoom.sessionId;
    serverTimeOffset = 0;
    lastSendMs = 0;
    leavingManually = false;
    players.clear();

    // Wait for initial synchronized HighwayState (trafficSeed, roomStartTime, players)
    const initialState = await waitForInitialState(joinedRoom);
    syncPlayersFromState(initialState);

    // Subscribe to Colyseus Schema 5 callbacks + state patch updates
    try {
      const $ = Callbacks.get(joinedRoom);
      $.onAdd('players', (player, sid) => {
        upsertPlayerSnapshot(sid, player);
        $.onChange(player, () => {
          upsertPlayerSnapshot(sid, player);
        });
      });
      $.onRemove('players', (_player, sid) => {
        players.delete(sid);
        notifyRoster();
      });
    } catch {
      // Fallback handled by onStateChange below
    }

    joinedRoom.onStateChange((state) => {
      syncPlayersFromState(state);
    });

    joinedRoom.onLeave((code) => {
      if (room !== joinedRoom) return;
      const wasManual = leavingManually;
      cleanupLocalState();
      if (onDisconnected && !wasManual) {
        onDisconnected(code);
      }
    });

    startClockSync(joinedRoom);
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

  function cleanupLocalState() {
    if (pingTimer) {
      clearInterval(pingTimer);
      pingTimer = null;
    }
    room = null;
    roomCode = '';
    sessionId = '';
    players.clear();
    notifyRoster();
  }

  async function leaveRoom() {
    if (!room) {
      cleanupLocalState();
      return;
    }
    const prev = room;
    leavingManually = true;
    cleanupLocalState();
    try {
      await prev.leave();
    } catch {
      // Already closed
    }
  }

  async function createPrivateRoom({ name, carId } = {}) {
    await leaveRoom();
    try {
      client = new Client(SERVER_URL);
      const created = await client.create('highway', {
        name: name || 'RACER',
        carId: carId || 'gt3rs',
      });
      return await attachRoom(created);
    } catch (err) {
      cleanupLocalState();
      throw new Error(friendlyConnectError(err));
    }
  }

  async function joinPrivateRoom({ roomCode: rawCode, name, carId } = {}) {
    const code = String(rawCode || '').trim().toUpperCase().replace(/[^A-Z]/g, '');
    if (code.length !== 4) {
      throw new Error('Enter a valid 4-letter room code.');
    }
    await leaveRoom();
    try {
      client = new Client(SERVER_URL);
      const joined = await client.joinById(code, {
        name: name || 'RACER',
        carId: carId || 'gt3rs',
      });
      return await attachRoom(joined);
    } catch (err) {
      cleanupLocalState();
      throw new Error(friendlyConnectError(err, code));
    }
  }

  function getAnchorSpawn() {
    const self = players.get(sessionId);
    let leaderZ = 0;
    let remoteCount = 0;
    let idx = 0;

    players.forEach((p, sid) => {
      if (sid !== sessionId) {
        remoteCount++;
        if (p.z > leaderZ) leaderZ = p.z;
      }
      idx++;
    });

    const laneX =
      self && Number.isFinite(self.x) && Math.abs(self.x) <= 6.5
        ? self.x
        : LANE_CENTERS[idx % LANE_CENTERS.length];

    if (remoteCount > 0 && leaderZ > 12) {
      // Spawn just behind the leading remote player so you immediately see them ahead!
      return { x: laneX, distance: Math.max(0, leaderZ - 14) };
    }
    return { x: laneX, distance: self && self.z > 0 ? self.z : 0 };
  }

  function sendState(physicsState, nowMs) {
    if (!room || !physicsState) return;
    if (nowMs - lastSendMs < SEND_INTERVAL_MS) return;
    lastSendMs = nowMs;

    statePacket.x = physicsState.x;
    statePacket.z = physicsState.distance;
    statePacket.yaw = physicsState.yawVisual;
    statePacket.speed = physicsState.speed;
    statePacket.steer = physicsState.steerAngle;
    statePacket.brake = physicsState.brake;
    statePacket.carId = physicsState.carId || 'gt3rs';

    try {
      room.send('state', statePacket);
    } catch {
      // Ignore send failure while reconnecting/closing
    }
  }

  function sendProfile({ name, carId } = {}) {
    if (!room) return;
    try {
      room.send('profile', { name, carId });
    } catch {
      // Ignore
    }
  }

  return {
    createPrivateRoom,
    joinPrivateRoom,
    leaveRoom,
    sendState,
    sendProfile,
    getServerNow,
    getAnchorSpawn,
    getRosterList,
    getRemotePlayersMap: () => players,
    getSessionId: () => sessionId,
    getRoomCode: () => roomCode,
    getTrafficSeed: () => trafficSeed,
    getRoomStartTime: () => roomStartTime,
    isConnected: () => Boolean(room),
    serverUrl: SERVER_URL,
  };
}
