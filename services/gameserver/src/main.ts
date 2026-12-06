import { readExcellentOptionRange } from "./monster-drop.ts";
import { readAttackSpeedSettings } from "./config/attack-speed.ts";
import { readMonsterDropSettings } from "./config/monster-drops.ts";
import { readManaRegenerationSettings } from "./config/mana-regeneration.ts";
import { readMonsterCombatSettings } from "./config/monster-combat.ts";
import { readCalCharacter } from "./config/cal-character.ts";
import { readCombatSettings } from "./config/combat.ts";
import { readSimulationSettings } from "./config/simulation.ts";
import { readMonsterSettings } from "./config/monsters.ts";
import { readCommandSyntax } from "./config/commands.ts";
import { readMoveSystem } from "./config/move-system.ts";
import { readVipDuration } from "./vip-command.ts";
import { readGmSystem } from "./config/gm-system.ts";
import { readCharInfoSettings } from "./charinfo-command.ts";
import { readExitSettings } from "./exit-command.ts";
import { readPotionSettings } from "./config/potions.ts";
import { readEntryNotices } from "./entry-notices.ts";
import { readKillerRules, readMaxOnline, readVaultMaxZen } from "./entry-notices.ts";
import { readItemDrops, validateItemDrops } from "./config/item-drops.ts";
import { EventManager } from "./event-manager.ts";
import { readEventSchedule, readEventSettings } from "./config/events.ts";
import { readNews } from "./config/news.ts";
import { readAfkSafeZones, readAntiAfkSettings } from "./config/anti-afk.ts";
import { readMarrySettings } from "./marry-command.ts";
import { readEnableFlag, readFixedCommand } from "./fixed-command.ts";
import { readBroadcastCommand } from "./post-command.ts";
import { readTimeCommandSettings } from "./time-command.ts";
import { readNpcBuffers } from "./config/npc-buffers.ts";
import { bufferMerchants } from "./merchants.ts";
import { readManaShieldSettings } from "./mana-shield.ts";
import { readZenDrops } from "./config/zen-drops.ts";
import { readExperienceRules } from "./config/experience.ts";
import { readGameplaySettings } from "./config/gameplay.ts";
import { log } from "./logger.ts";
import { readGameProfile } from "./protocol.ts";
import { World } from "./world.ts";
import { createGameServer } from "./server.ts";
const gameplay = readGameplaySettings(process.env),
  commandSyntax = readCommandSyntax(process.env),
  monsterSettings = readMonsterSettings(process.env);
const profile = await readGameProfile(process.env.MU_SERVER_DATA ?? "/data/mu", process.env);
const port = Number(process.env.GAME_PORT ?? 55901);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error("Invalid GAME_PORT");
const world = await World.load(
  process.env.MU_SERVER_DATA ?? "/data/mu",
  process.env.MU_MAPS_DIR,
  gameplay,
  monsterSettings,
  process.env.MU_MONSTERS_DIR,
  readSimulationSettings(process.env),
  process.env.MU_ITEMS_DIR ?? "/config/items",
  readCombatSettings(process.env, await readCalCharacter(process.env.MU_COMMANDS_DIR ?? "/config/commands")),
  readMonsterCombatSettings(process.env),
  readManaRegenerationSettings(process.env),
  readMonsterDropSettings(process.env),
  process.env.MU_SKILLS_DIR ?? "/config/skills",
  readAttackSpeedSettings(process.env),
  process.env.MU_GATES_DIR ?? "/config/gates",
);
world.manaShield = readManaShieldSettings(process.env);
world.allowKillersToUseShops = readKillerRules(process.env).shops;
world.decreaseElfArrows = readEnableFlag(process.env, "MU_DECREASE_ELF_ARROWS");
world.excellentOptions = readExcellentOptionRange(process.env);
world.events = new EventManager(
  readEventSettings(process.env, await readEventSchedule(process.env.MU_EVENTS_DIR ?? "/config/events")),
);
world.itemDrops = validateItemDrops(
  await readItemDrops(process.env.MU_MONSTERS_DIR ?? "/config/monsters"),
  world.dropDefinitions(),
);
for (const npc of bufferMerchants(await readNpcBuffers(process.env.MU_COMMANDS_DIR ?? "/config/commands"), [
  ...world.merchants.values(),
]))
  world.merchants.set(npc.id, npc);
world.zenDrops = await readZenDrops(process.env.MU_MONSTERS_DIR ?? "/config/monsters");
world.experienceRules = await readExperienceRules(process.env.MU_EXPERIENCE_DIR ?? "/config/experience");
world.reloadTables = async () => {
  // Everything is read and validated before any table is replaced.
  const itemDrops = validateItemDrops(
      await readItemDrops(process.env.MU_MONSTERS_DIR ?? "/config/monsters"),
      world.dropDefinitions(),
    ),
    zenDrops = await readZenDrops(process.env.MU_MONSTERS_DIR ?? "/config/monsters"),
    experienceRules = await readExperienceRules(process.env.MU_EXPERIENCE_DIR ?? "/config/experience");
  world.itemDrops = itemDrops;
  world.zenDrops = zenDrops;
  world.experienceRules = experienceRules;
};
log("info", "monster_population_loaded", { count: world.monsters.size });
if (world.unplacedMonsterSpawns.length)
  log("warn", "monster_spawns_unplaced", { count: world.unplacedMonsterSpawns.length });
const app = createGameServer(
  profile,
  process.env.AUTH_URL ?? "http://auth-server:55970",
  process.env.AUTH_SHARED_SECRET ?? "",
  "MU97d",
  {
    commandSyntax,
    timeCommand: readTimeCommandSettings(process.env),
    moveSystem: await readMoveSystem(process.env.MU_COMMANDS_DIR ?? "/config/commands"),
    vipSettings: { durationDays: readVipDuration(process.env) },
    gameMasters: await readGmSystem(process.env.MU_COMMANDS_DIR ?? "/config/commands"),
    clearInventoryCommand: readFixedCommand(process.env, "MU_CLEAR_INVENTORY_COMMAND", { minLevel: 1, price: 100000 }),
    evoCommand: readFixedCommand(process.env, "MU_EVO_COMMAND", { minLevel: 150, price: 100000 }),
    resetSkillsCommand: readFixedCommand(process.env, "MU_RESETSKILLS_COMMAND", { minLevel: 1, price: 10000000 }),
    postCommand: readBroadcastCommand(process.env, "MU_POST_COMMAND", { minLevel: 50, price: 100000, color: 0 }, true),
    buyCommand: readBroadcastCommand(process.env, "MU_BUY_COMMAND", { minLevel: 50, price: 100000, color: 2 }, false),
    sellCommand: readBroadcastCommand(process.env, "MU_SELL_COMMAND", { minLevel: 50, price: 100000, color: 1 }, false),
    charInfo: readCharInfoSettings(process.env),
    exitCommand: readExitSettings(process.env),
    entryNotices: readEntryNotices(process.env),
    maxOnline: readMaxOnline(process.env),
    antiAfk: readAntiAfkSettings(
      process.env,
      await readAfkSafeZones(process.env.MU_COMMANDS_DIR ?? "/config/commands"),
    ),
    news: await readNews(process.env.MU_MESSAGES_DIR ?? "/config/messages"),
    vaultMaxZen: readVaultMaxZen(process.env),
    allowKillers: readKillerRules(process.env),
    potions: readPotionSettings(process.env),
    marryCommand: readMarrySettings(process.env),
    moveAllEnabled: readEnableFlag(process.env, "MU_MOVEALL_COMMAND_ENABLED"),
    gmoveEnabled: readEnableFlag(process.env, "MU_GMOVE_COMMAND_ENABLED"),
    banPostEnabled: readEnableFlag(process.env, "MU_BANPOST_COMMAND_ENABLED"),
    dropEnabled: readEnableFlag(process.env, "MU_DROP_COMMAND_ENABLED"),
    reloadEnabled: readEnableFlag(process.env, "MU_RELOAD_COMMAND_ENABLED"),
    setLevelEnabled: readEnableFlag(process.env, "MU_SETLEVEL_COMMAND_ENABLED"),
    setZenEnabled: readEnableFlag(process.env, "MU_SETZEN_COMMAND_ENABLED"),
    banCharEnabled: readEnableFlag(process.env, "MU_BANCHAR_COMMAND_ENABLED"),
    unbanCharEnabled: readEnableFlag(process.env, "MU_UNBANCHAR_COMMAND_ENABLED"),
    unbanPostEnabled: readEnableFlag(process.env, "MU_UNBANPOST_COMMAND_ENABLED"),
    onlineCommand: {
      ...readFixedCommand(process.env, "MU_ONLINE_COMMAND", { minLevel: 1, price: 100000 }),
      minResets: 0,
      requiredCredits: 0,
    },
    url: process.env.DATA_URL ?? "http://data-server:55960",
    world,
  },
);
app.server.on("error", () => {
  log("error", "listener_failed");
  process.exitCode = 1;
});
await app.ready;
app.server.listen(port, process.env.GAME_BIND ?? "0.0.0.0", () =>
  log("info", "listening", { port, stage: "character-entry" }),
);
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.once(signal, () => {
    log("info", "shutdown_requested", { signal });
    void app.close();
  });
