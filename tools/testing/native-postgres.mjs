import { requireBudget } from "./budget.mjs";
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { once } from "node:events";
export async function nativePostgres() {
  await requireBudget();
  const prefix = resolve(".local/postgres"),
    bin = resolve(prefix, "usr/lib/postgresql/18/bin"),
    temp = await mkdtemp("/tmp/mu-auth-pg-");
  const env = { ...process.env, LD_LIBRARY_PATH: resolve(prefix, "usr/lib/x86_64-linux-gnu") };
  const init = spawnSync(
    resolve(bin, "initdb"),
    [
      "-D",
      resolve(temp, "data"),
      "-L",
      resolve(prefix, "usr/share/postgresql/18"),
      "--auth-local=trust",
      "--auth-host=reject",
      "--encoding=UTF8",
      "--locale=C",
      "-U",
      "mu_test",
    ],
    { env, encoding: "utf8", timeout: 10000 },
  );
  if (init.status !== 0) {
    await rm(temp, { recursive: true, force: true });
    throw Error("Local PostgreSQL init failed; use setup-db");
  }
  const server = spawn(
    resolve(bin, "postgres"),
    ["-D", resolve(temp, "data"), "-k", temp, "-h", "", "-p", "55432", "-c", "timezone=UTC"],
    { env, stdio: ["ignore", "pipe", "pipe"] },
  );
  let failure;
  server.on("error", (e) => {
    failure = e;
  });
  server.stdout.resume();
  server.stderr.resume();
  const close = async () => {
    if (server.pid && server.exitCode === null) {
      const exited = once(server, "exit");
      server.kill("SIGINT");
      const timer = setTimeout(() => server.kill("SIGKILL"), 3000);
      try {
        await exited;
      } finally {
        clearTimeout(timer);
      }
    }
    await rm(temp, { recursive: true, force: true });
  };
  try {
    const deadline = Date.now() + 10000;
    while (true) {
      if (failure || server.exitCode !== null) throw Error("PostgreSQL process failed");
      const probe = spawnSync(resolve(bin, "pg_isready"), ["-h", temp, "-p", "55432", "-U", "mu_test"], {
        env,
        stdio: "ignore",
        timeout: 1000,
      });
      if (probe.status === 0) break;
      if (Date.now() > deadline) {
        throw Error("PostgreSQL readiness timeout");
      }
      await new Promise((yes) => setTimeout(yes, 25));
    }
  } catch (error) {
    await close();
    throw error;
  }
  return {
    connection: { host: temp, port: 55432, user: "mu_test", database: "postgres" },
    close,
  };
}
