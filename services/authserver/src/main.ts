import { log } from "./logger.ts";
import knex from "knex";
import { Sessions } from "./sessions.ts";
import { createAuthServer } from "./server.ts";
const secret = process.env.AUTH_SHARED_SECRET ?? "",
  port = Number(process.env.AUTH_PORT ?? 55970),
  pgport = Number(process.env.PGPORT ?? 5432);
if (
  secret.length < 32 ||
  !process.env.PGPASSWORD ||
  !Number.isInteger(port) ||
  port < 1 ||
  port > 65535 ||
  !Number.isInteger(pgport) ||
  pgport < 1 ||
  pgport > 65535
)
  throw Error("Invalid AuthServer configuration");
const database = knex({
  client: "pg",
  connection: {
    host: process.env.PGHOST ?? "postgres",
    port: pgport,
    database: process.env.PGDATABASE ?? "MuOnline",
    user: process.env.PGUSER ?? "mu_owner",
    password: process.env.PGPASSWORD,
    connectionTimeoutMillis: 5000,
    options: "-c timezone=UTC -c statement_timeout=5000 -c lock_timeout=2000",
  },
  pool: { min: 0, max: 4 },
  acquireConnectionTimeout: 5000,
  compileSqlOnError: false,
});
await database.raw("SELECT 1 FROM mu_runtime.session_leases LIMIT 0");
const app = createAuthServer(new Sessions(database, secret), secret, () => database.raw("SELECT 1"));
app.server.on("error", () => {
  log("error", "listener_failed");
  void database.destroy();
  process.exitCode = 1;
});
app.server.listen(port, process.env.AUTH_BIND ?? "0.0.0.0", () => log("info", "listening", { port }));
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.once(signal, () => {
    log("info", "shutdown_requested", { signal });
    void app.close().finally(() => database.destroy());
  });
