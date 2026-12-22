import { Room, Client, CloseCode, matchMaker } from "colyseus";
import { HighwayState, PlayerState } from "./schema/HighwayState.js";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const LANE_SPAWN_X = [-5.55, -1.85, 1.85, 5.55];
const VALID_CAR_IDS = new Set(["gt3rs", "svj", "m3gtr", "elantra"]);
const PLAYER_PALETTE = [
  "#ff1e3c", // Redline Crimson
  "#38e8ff", // Cyber Cyan
  "#ffb020", // Apex Amber
  "#2ee58d", // Emerald Nitro
  "#b86bff", // Ultraviolet
  "#ff6b9d", // Hot Magenta
  "#ffd94a", // Racing Gold
  "#6ab4ff", // Motorsport Blue
];

function generateRoomCode(): string {
  let code = "";
  for (let i = 0; i < 4; i++) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return code;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function sanitizeName(raw: unknown, fallbackIndex: number): string {
  if (typeof raw !== "string") return `RACER ${fallbackIndex}`;
  const cleaned = raw.trim().replace(/[^\w\s\-]/g, "").slice(0, 14).trim();
  return cleaned.length > 0 ? cleaned.toUpperCase() : `RACER ${fallbackIndex}`;
}

function sanitizeCarId(raw: unknown): string {
  return typeof raw === "string" && VALID_CAR_IDS.has(raw) ? raw : "gt3rs";
}

function sanitizeColor(raw: unknown, fallback: string): string {
  if (typeof raw === "string" && /^#[0-9a-fA-F]{6}$/.test(raw)) {
    return raw;
  }
  return fallback;
}

export class HighwayRoom extends Room<{ state: HighwayState }> {
  maxClients = 8;
  patchRate = 50; // 20 Hz synchronized state patches
  state = new HighwayState();

  private colorCursor = 0;

  messages = {
    state: (client: Client, payload: any) => {
      const player = this.state.players.get(client.sessionId);
      if (!player || !payload || typeof payload !== "object") return;

      if (typeof payload.x === "number" && Number.isFinite(payload.x)) {
        player.x = clamp(payload.x, -9.5, 9.5);
      }
      if (typeof payload.z === "number" && Number.isFinite(payload.z)) {
        player.z = clamp(payload.z, -1e9, 1e9);
      }
      if (typeof payload.yaw === "number" && Number.isFinite(payload.yaw)) {
        player.yaw = clamp(payload.yaw, -Math.PI, Math.PI);
      }
      if (typeof payload.speed === "number" && Number.isFinite(payload.speed)) {
        player.speed = clamp(payload.speed, -30, 140);
      }
      if (typeof payload.steer === "number" && Number.isFinite(payload.steer)) {
        player.steer = clamp(payload.steer, -1, 1);
      }
      if (typeof payload.brake === "number" && Number.isFinite(payload.brake)) {
        player.brake = clamp(payload.brake, 0, 1);
      }
      if (typeof payload.carId === "string" && VALID_CAR_IDS.has(payload.carId)) {
        player.carId = payload.carId;
      }
    },

    profile: (client: Client, payload: any) => {
      const player = this.state.players.get(client.sessionId);
      if (!player || !payload || typeof payload !== "object") return;
      if (payload.name !== undefined) {
        player.name = sanitizeName(payload.name, 1);
      }
      if (payload.carId !== undefined) {
        player.carId = sanitizeCarId(payload.carId);
      }
    },

    ping: (client: Client, payload: any) => {
      client.send("pong", {
        clientTime: typeof payload?.clientTime === "number" ? payload.clientTime : 0,
        serverTime: Date.now(),
      });
    },
  };

  async onCreate(_options: any) {
    // Assign a unique 4-letter uppercase shareable room code
    let code = generateRoomCode();
    for (let attempt = 0; attempt < 25; attempt++) {
      const existing = await matchMaker.getRoomById(code);
      if (!existing) break;
      code = generateRoomCode();
    }
    this.roomId = code;

    // Private room: hidden from public matchmaking listings; friends join directly via 4-letter code
    await this.setPrivate(true);

    // Deterministic shared highway traffic seed + room epoch so all clients spawn identical traffic
    this.state.trafficSeed = ((Math.floor(Math.random() * 0x7fffffff) ^ Date.now()) >>> 0) || 1337;
    this.state.roomStartTime = Date.now();

    console.log(
      `[HighwayRoom] Created private room ${this.roomId} (seed=${this.state.trafficSeed}, maxClients=${this.maxClients})`
    );
  }

  onJoin(client: Client, options: any) {
    const slot = this.colorCursor++;
    const assignedColor = sanitizeColor(
      options?.color,
      PLAYER_PALETTE[slot % PLAYER_PALETTE.length]
    );

    // Spawn near active players if joining in-progress so racers immediately see each other
    let anchorZ = 0;
    let activeCount = 0;
    this.state.players.forEach((p) => {
      if (p.z > anchorZ) anchorZ = p.z;
      activeCount++;
    });

    const player = new PlayerState();
    player.name = sanitizeName(options?.name, slot + 1);
    player.color = assignedColor;
    player.carId = sanitizeCarId(options?.carId);
    player.x = LANE_SPAWN_X[slot % LANE_SPAWN_X.length];
    player.z = activeCount > 0 ? Math.max(0, anchorZ - 14 - (slot % 3) * 6) : 0;
    player.yaw = 0;
    player.speed = 0;
    player.steer = 0;
    player.brake = 0;

    this.state.players.set(client.sessionId, player);

    console.log(
      `[HighwayRoom ${this.roomId}] ${player.name} (${client.sessionId}) joined (${this.clients.length}/${this.maxClients})`
    );
  }

  onLeave(client: Client, code: CloseCode) {
    const existing = this.state.players.get(client.sessionId);
    this.state.players.delete(client.sessionId);
    console.log(
      `[HighwayRoom ${this.roomId}] ${existing?.name || client.sessionId} left (code=${code}, remaining=${this.clients.length})`
    );
  }

  onDispose() {
    console.log(`[HighwayRoom ${this.roomId}] Disposed`);
  }
}
