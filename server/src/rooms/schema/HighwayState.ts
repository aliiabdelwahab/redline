import { schema, t, type SchemaType } from "@colyseus/schema";

export const PlayerState = schema({
  name: t.string().default("RACER"),
  color: t.string().default("#ff1e3c"),
  carId: t.string().default("gt3rs"),
  x: t.float32().default(1.85),
  z: t.float64().default(0),
  yaw: t.float32().default(0),
  speed: t.float32().default(0),
  steer: t.float32().default(0),
  brake: t.float32().default(0),
});
export type PlayerState = SchemaType<typeof PlayerState>;

export const HighwayState = schema({
  trafficSeed: t.uint32().default(1),
  roomStartTime: t.float64().default(0),
  players: t.map(PlayerState),
});
export type HighwayState = SchemaType<typeof HighwayState>;
