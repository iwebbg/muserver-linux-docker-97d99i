import { readSkillDefinitions } from "./skills/definitions.ts";
import { readGroundSettings } from "./config/ground.ts";
import { readPkClearSettings } from "./config/pk-clear.ts";
import { readGrandResetCommandSettings, readResetCommandSettings } from "./config/reset-command.ts";
import { readResetRuleTables } from "./config/reset-rules.ts";
import { readAddCommandSettings } from "./config/add-command.ts";
import { readPotionSettings } from "./config/potions.ts";
import { readStatLimits } from "./config/stat-limits.ts";
import { readVaultCommandSettings } from "./config/vault-command.ts";
import { readVipSettings } from "./config/vip.ts";
import { readCharacterSettings } from "./config/characters.ts";
import { readItemCatalog } from "./items/catalog.ts";
import { log } from "./logger.ts";
import { createDatabase, connectionFromEnvironment } from "./database/client.ts";
import { Characters } from "./characters.ts";
import { createDataServer } from "./server.ts";
const port = Number(process.env.DATA_PORT ?? 55960),
  secret = process.env.AUTH_SHARED_SECRET ?? "";
if (!Number.isInteger(port) || port < 1 || port > 65535 || secret.length < 32)
  throw Error("Invalid DataServer configuration");
const characterSettings = readCharacterSettings(process.env),
  vaultCommand = readVaultCommandSettings(process.env),
  addCommand = {
    ...readAddCommandSettings(process.env),
    classLimits: await readStatLimits(process.env.MU_COMMANDS_DIR),
  },
  resetCommand = readResetCommandSettings(process.env),
  grandResetCommand = readGrandResetCommandSettings(process.env),
  pkClearCommand = readPkClearSettings(process.env),
  groundSettings = readGroundSettings(process.env);
const resetRules = await readResetRuleTables(process.env.MU_COMMANDS_DIR);
log("info", "reset_rules_loaded", { count: resetRules.reset.length + resetRules.grandReset.length });
const database = createDatabase({
  ...connectionFromEnvironment(),
  options: "-c statement_timeout=5000 -c lock_timeout=2000",
});
await database.raw("SELECT inventory_revision FROM mu_runtime.session_leases LIMIT 0");
await database.raw("SELECT serial FROM mu_runtime.item_serials LIMIT 0");
await database.raw("SELECT serial FROM mu_runtime.item_locations LIMIT 0");
await database.raw("SELECT ground_id,money FROM mu_runtime.ground_items LIMIT 0");
await database.raw("SELECT source_id FROM mu_runtime.ground_rewards LIMIT 0");
await database.raw("SELECT epoch FROM mu_runtime.warehouse_bank_epochs LIMIT 0");
await database.raw("SELECT bank_number FROM mu_runtime.warehouse_item_banks(NULL::public.warehouse) LIMIT 0");
const catalog = await readItemCatalog(
  process.env.MU_SERVER_DATA ?? "/data/mu",
  process.env.MU_SHOPS_DIR,
  process.env.MU_ITEMS_DIR ?? "/config/items",
);
log("info", "item_catalog_loaded", { count: catalog.definitions.size });
const app = createDataServer(
  new Characters(
    database,
    catalog,
    characterSettings,
    vaultCommand,
    addCommand,
    resetRules,
    resetCommand,
    grandResetCommand,
    pkClearCommand,
    groundSettings,
    await readSkillDefinitions(process.env.MU_SKILLS_DIR ?? "/config/skills"),
    readVipSettings(process.env),
    readPotionSettings(process.env),
  ),
  secret,
  () => database.raw("SELECT 1"),
);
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
