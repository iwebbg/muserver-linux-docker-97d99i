import { log } from "./logger.ts";
import { createDatabase, connectionFromEnvironment } from "./database/client.ts";
import { Characters } from "./characters.ts";
import { createDataServer } from "./server.ts";
const port = Number(process.env.DATA_PORT ?? 55960),
  secret = process.env.AUTH_SHARED_SECRET ?? "";
if (!Number.isInteger(port) || port < 1 || port > 65535 || secret.length < 32)
  throw Error("Invalid DataServer configuration");
const database = createDatabase({
  ...connectionFromEnvironment(),
  options: "-c statement_timeout=5000 -c lock_timeout=2000",
});
await database.raw("SELECT character_epoch FROM mu_runtime.session_leases LIMIT 0");
const app = createDataServer(new Characters(database), secret, () => database.raw("SELECT 1"));
app.server.on("error", () => {
  log("error", "listener_failed");
  void database.destroy();
  process.exitCode = 1;
});
app.server.listen(port, process.env.DATA_BIND ?? "0.0.0.0", () => log("info", "listening", { port }));
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.once(signal, () => {
    log("info", "shutdown_requested", { signal });
    void app.close().finally(() => database.destroy());
  });
