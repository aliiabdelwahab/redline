import {
  defineServer,
  defineRoom,
  monitor,
  playground,
  createRouter,
  createEndpoint,
} from "colyseus";

import { HighwayRoom } from "./rooms/HighwayRoom.js";

const server = defineServer({
  rooms: {
    highway: defineRoom(HighwayRoom),
  },

  routes: createRouter({
    api_health: createEndpoint("/api/health", { method: "GET" }, async () => {
      return { ok: true, game: "redline", maxPlayers: 8 };
    }),
  }),

  express: (app) => {
    app.get("/hi", (_req, res) => {
      res.send("Redline Highway Multiplayer Server is running!");
    });

    if (process.env.NODE_ENV !== "production") {
      app.use("/monitor", monitor());
      app.use("/", playground());
    }
  },
});

export default server;
