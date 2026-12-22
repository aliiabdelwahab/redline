import assert from "assert";
import { ColyseusTestServer, boot } from "@colyseus/testing";
import { matchMaker } from "colyseus";

import appConfig from "../src/app.config.js";

describe("HighwayRoom multiplayer tests", () => {
  let colyseus: ColyseusTestServer<typeof appConfig>;

  before(async () => {
    colyseus = await boot(appConfig);
  });

  after(async () => {
    await colyseus.shutdown();
  });

  beforeEach(async () => {
    await colyseus.cleanup();
  });

  it("creates a private room with a 4-letter uppercase code and shared trafficSeed/roomStartTime", async () => {
    const client1 = await colyseus.sdk.create("highway", { name: "ALII", carId: "gt3rs" });
    await new Promise<void>((resolve) => client1.onStateChange.once(() => resolve()));

    assert.match(client1.roomId, /^[A-Z]{4}$/, `Expected 4-letter uppercase roomId, got ${client1.roomId}`);
    assert.ok(client1.state.trafficSeed > 0, "trafficSeed should be non-zero");
    assert.ok(client1.state.roomStartTime > 0, "roomStartTime should be set");

    // Room must be private (not listed by public matchmaking query)
    const publicRooms = await matchMaker.query({ name: "highway", private: false });
    assert.strictEqual(publicRooms.length, 0, "Private room should not appear in public queries");

    // Second player joins by 4-letter room code and receives identical seed + roomStartTime
    const client2 = await colyseus.sdk.joinById(client1.roomId, { name: "FRIEND", carId: "svj" });
    await new Promise<void>((resolve) => client2.onStateChange.once(() => resolve()));
    assert.strictEqual(client2.roomId, client1.roomId);
    assert.strictEqual(client2.state.trafficSeed, client1.state.trafficSeed);
    assert.strictEqual(client2.state.roomStartTime, client1.state.roomStartTime);

    // Transform update from client1 syncs to client2
    client1.send("state", { x: -1.85, z: 420.5, yaw: 0.12, speed: 78.4, steer: -0.4, brake: 0 });
    await new Promise<void>((resolve) => {
      const handler = () => {
        const p = client2.state.players.get(client1.sessionId);
        if (p && Math.abs(p.z - 420.5) < 0.01) {
          client2.onStateChange.remove(handler);
          resolve();
        }
      };
      client2.onStateChange(handler);
    });

    const remoteP1 = client2.state.players.get(client1.sessionId);
    assert.ok(remoteP1, "client2 should see client1 in players MapSchema");
    assert.strictEqual(remoteP1.name, "ALII");
    assert.ok(Math.abs(remoteP1.x - -1.85) < 0.01);
    assert.ok(Math.abs(remoteP1.z - 420.5) < 0.01);
    assert.ok(Math.abs(remoteP1.speed - 78.4) < 0.05);

    await client1.leave();
    await client2.leave();
  });

  it("auto-locks at maxClients = 8 and rejects a 9th player", async () => {
    const clients = [];
    const host = await colyseus.sdk.create("highway", { name: "P1" });
    clients.push(host);

    for (let i = 2; i <= 8; i++) {
      clients.push(await colyseus.sdk.joinById(host.roomId, { name: `P${i}` }));
    }

    let rejected = false;
    try {
      await colyseus.sdk.joinById(host.roomId, { name: "P9" });
    } catch {
      rejected = true;
    }
    assert.strictEqual(rejected, true, "9th player should be rejected because room is full (maxClients=8)");

    for (const c of clients) {
      await c.leave();
    }
  });
});
