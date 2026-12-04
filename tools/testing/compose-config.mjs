import { requireBudget } from "./budget.mjs";
await requireBudget();
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
const out = spawnSync(
  "docker",
  ["compose", "--project-name", "mu97d-config-check", "--profile", "game", "config", "--format", "json"],
  {
    encoding: "utf8",
    env: { ...process.env, POSTGRES_PASSWORD: "schema-check-only", DOZZLE_PORT: "18089" },
    timeout: 10000,
  },
);
if (out.error) throw out.error;
if (out.status !== 0) throw Error("Compose configuration rejected (no containers launched)");
const config = JSON.parse(out.stdout),
  dozzle = config.services.dozzle;
assert.equal(dozzle.environment.DOZZLE_FILTER, "label=com.docker.compose.project=mu97d-config-check");
assert.equal(dozzle.environment.DOZZLE_BASE, "/dozzle");
assert.equal(dozzle.ports[0].host_ip, "127.0.0.1");
assert.equal(dozzle.ports[0].published, "18089");
assert.equal(dozzle.volumes[0].read_only, true);
for (const service of Object.values(config.services)) {
  assert.equal(service.logging.driver, "json-file");
  assert.equal(service.logging.options["max-size"], "10m");
  assert.equal(service.logging.options["max-file"], "3");
}
console.log(
  "Compose valid: localhost Dozzle, project filter, read-only socket mount and bounded log rotation; no containers launched.",
);
