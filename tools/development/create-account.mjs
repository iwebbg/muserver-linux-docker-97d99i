import { spawnSync } from "node:child_process";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createDatabase } from "../../services/dataserver/src/database/client.ts";
import { migrateDatabase } from "../../services/dataserver/src/database/migrations.ts";
import { createDevelopmentAccount } from "../../services/dataserver/src/dev-account.ts";

// Operator provisioning of the persistent Compose database, not a temporary test DB.
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const docker = (args) => {
  const result = spawnSync("docker", args, { cwd: root, encoding: "utf8", timeout: 10000 });
  if (result.error || result.status !== 0) throw Error("Docker database lookup failed");
  return result.stdout.trim();
};
let db;
try {
  process.loadEnvFile(resolve(root, ".env"));
  const account = process.env.MU_DEV_ACCOUNT ?? "",
    password = process.env.MU_DEV_PASSWORD ?? "";
  if (!/^[A-Za-z0-9_]{1,10}$/.test(account) || !/^[\x21-\x7e]{1,10}$/.test(password))
    throw Error("Provide MU_DEV_ACCOUNT and MU_DEV_PASSWORD");
  if (!process.env.POSTGRES_PASSWORD) throw Error("Missing POSTGRES_PASSWORD");
  const id = docker([
    "compose",
    "--project-directory",
    root,
    "-f",
    resolve(root, "compose.yaml"),
    "ps",
    "--quiet",
    "postgres",
  ]);
  if (!/^[a-f0-9]{12,64}$/.test(id)) throw Error("Start the project's postgres service first");
  const networks = JSON.parse(docker(["inspect", "--format", "{{json .NetworkSettings.Networks}}", id]));
  const host = Object.values(networks)
    .map((network) => network.IPAddress)
    .find((ip) => /^\d+\.\d+\.\d+\.\d+$/.test(ip));
  if (!host) throw Error("No reachable Compose database address");
  db = createDatabase(
    {
      host,
      port: 5432,
      database: "MuOnline",
      user: "mu_owner",
      password: process.env.POSTGRES_PASSWORD,
      connectionTimeoutMillis: 5000,
      options: "-c statement_timeout=5000 -c lock_timeout=2000",
    },
    2,
  );
  const [, applied] = await migrateDatabase(db);
  const existing = await db("MEMB_INFO")
    .whereRaw('lower("memb___id" COLLATE "C") = ?', [account.toLowerCase()])
    .first();
  if (existing) {
    if (existing.memb__pwd !== password)
      throw Error("Account already exists with different credentials; not overwritten");
    await db("AccountCharacter").insert({ Id: existing.memb___id }).onConflict("Id").ignore();
  } else {
    await createDevelopmentAccount(db, account, password);
  }
  console.log(
    `Development account ${existing?.memb___id ?? account} is ready; ${applied.length} migrations applied. Existing characters/passwords preserved.`,
  );
} catch {
  console.error(
    "Account provisioning failed. Check MU_DEV_ACCOUNT/MU_DEV_PASSWORD, .env, running PostgreSQL and existing-account conflicts. No credentials printed.",
  );
  process.exitCode = 1;
} finally {
  await db?.destroy();
}
