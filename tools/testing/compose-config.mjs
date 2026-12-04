import { requireBudget } from "./budget.mjs";
await requireBudget();
import { spawnSync } from "node:child_process";
const out = spawnSync("docker", ["compose", "config", "--quiet"], {
  stdio: "inherit",
  env: { ...process.env, POSTGRES_PASSWORD: "schema-check-only" },
  timeout: 10000,
});
if (out.error) throw out.error;
process.exitCode = out.status ?? 1;
