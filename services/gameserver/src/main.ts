import { readGameProfile } from "./protocol.ts";
import { createGameServer } from "./server.ts";
const profile = await readGameProfile(process.env.MU_SERVER_DATA ?? "/data/mu");
const port = Number(process.env.GAME_PORT ?? 55901);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error("Invalid GAME_PORT");
const app = createGameServer(
  profile,
  process.env.AUTH_URL ?? "http://auth-server:55970",
  process.env.AUTH_SHARED_SECRET ?? "",
);
app.server.on("error", () => {
  console.error("GameServer listener failure");
  process.exitCode = 1;
});
app.server.listen(port, process.env.GAME_BIND ?? "0.0.0.0", () =>
  console.log(JSON.stringify({ service: "game-server", port, stage: "login-only" })),
);
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.once(signal, () => {
    void app.close();
  });
