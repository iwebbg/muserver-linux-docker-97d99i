import { requireBudget } from "./budget.mjs";
await requireBudget();
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
const out = spawnSync(
  "docker",
  ["compose", "--project-name", "mu97d-config-check", "--profile", "game", "config", "--format", "json"],
  {
    encoding: "utf8",
    env: {
      ...process.env,
      POSTGRES_PASSWORD: "schema-check-only",
      DOZZLE_PORT: "18089",
      MU_STARTING_LEVEL_UP_POINTS: "123",
      MU_STARTING_ZEN: "5432",
      MU_WIZARD_POINTS_PER_LEVEL: "9",
      MU_MAX_LEVEL: "350",
      MU_EXPERIENCE_RATE: "800",
      MU_ITEM_DROP_PERCENT: "45",
      MU_TRADE_DISABLED_MAPS: "6,10",
      MU_PARTY_EXP_2_PLAYERS: "111",
      MU_ONLINE_COMMAND_PRICE: "777",
      MU_POST_COMMAND_DELAY: "9",
      MU_SELL_COMMAND_COLOR: "3",
      MU_SELL_COMMAND_COLOR: "3",
      MU_BANPOST_COMMAND_ENABLED: "0",
      MU_POST_COMMAND_DELAY: "9",
      MU_BANPOST_COMMAND_ENABLED: "0",
      MU_CLEAR_INVENTORY_COMMAND_MIN_RESETS: "4",
      MU_CLEAR_INVENTORY_COMMAND_MIN_RESETS: "4",
      MU_ONLINE_COMMAND_ENABLED: "1",
      MU_ONLINE_COMMAND_PRICE: "777",
      MU_PARTY_SET_EXP_5_PLAYERS: "333",
      MU_IS_IGNORE_PACKET_HACK_DETECT: "1",
      MU_HACK_CHECK_COUNT: "7",
      MU_SPEED_HACK_PENALTY: "8",
      MU_IS_KICK_DETEC_HACK_COUNT_LIMIT: "1",
      MU_DETECTED_HACK_KICK_COUNT: "9",
      MU_CLIENT_VERSION: "0.97.05",
      MU_CLIENT_SERIAL: "0123456789ABCDEF",
    },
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
const data = config.services["data-server"],
  game = config.services["game-server"];
assert.equal(data.environment.MU_STARTING_LEVEL_UP_POINTS, "123");
assert.equal(data.environment.MU_STARTING_ZEN, "5432");
assert.equal(data.environment.MU_WIZARD_POINTS_PER_LEVEL, "9");
assert.equal(data.environment.MU_SHOPS_DIR, "/config/shops");
for (const [key, value] of Object.entries({
  MU_MAX_LEVEL: "350",
  MU_EXPERIENCE_RATE: "800",
  MU_ITEM_DROP_PERCENT: "45",
  MU_TRADE_DISABLED_MAPS: "6,10",
  MU_PARTY_EXP_2_PLAYERS: "111",
  MU_PARTY_SET_EXP_5_PLAYERS: "333",
  MU_PARTY_EXP_3_PLAYERS: "150",
  MU_CLIENT_VERSION: "0.97.05",
  MU_CLIENT_SERIAL: "0123456789ABCDEF",
}))
  assert.equal(game.environment[key], value);
for (const [key, value] of Object.entries({
  MU_IS_IGNORE_PACKET_HACK_DETECT: "1",
  MU_HACK_CHECK_COUNT: "7",
  MU_SPEED_HACK_PENALTY: "8",
  MU_IS_KICK_DETEC_HACK_COUNT_LIMIT: "1",
  MU_DETECTED_HACK_KICK_COUNT: "9",
})) {
  assert.equal(game.environment[key], value);
  assert.equal(data.environment[key], undefined);
}
for (const [service, targets] of [
  [data, ["/config/shops"]],
  [game, ["/config/maps", "/config/eventitembags"]],
])
  for (const target of targets) assert.ok(service.volumes.some((v) => v.target === target && v.read_only));
for (const service of Object.values(config.services)) {
  assert.equal(service.logging.driver, "json-file");
  assert.equal(service.logging.options["max-size"], "10m");
  assert.equal(service.logging.options["max-file"], "3");
}
console.log(
  "Compose valid: localhost Dozzle, project filter, read-only socket mount and bounded log rotation; no containers launched.",
);
