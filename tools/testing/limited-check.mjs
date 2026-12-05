import { spawn } from "node:child_process";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { acquireProfileLease, resourceProfile } from "./resource-profiles.mjs";
import { requireBudget } from "./budget.mjs";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const tasks = {
  "mana-potion": [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/dataserver/tests/potion.test.ts",
      "services/gameserver/tests/potion.test.ts",
    ],
  ],
  "mana-potion-format": [
    [
      process.execPath,
      "node_modules/prettier/bin/prettier.cjs",
      "--write",
      "services/dataserver/src/items/potion.ts",
      "services/dataserver/src/characters.ts",
      "services/dataserver/src/server.ts",
      "services/dataserver/tests/potion.test.ts",
      "services/gameserver/src/potion.ts",
      "services/gameserver/src/server.ts",
      "services/gameserver/tests/potion.test.ts",
      "services/gameserver/tests/world-fixture.ts",
      "tools/testing/limited-check.mjs",
      "docs/COMBAT.md",
      "docs/CONFIGURATION.md",
      "docs/STATUS.md",
      "ROADMAP.md",
    ],
  ],
  "mana-regeneration-adjacent": [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/dataserver/tests/received-damage.test.ts",
      "services/dataserver/tests/progression.test.ts",
      "services/gameserver/tests/combat-profile.test.ts",
    ],
  ],
  "mana-regeneration": [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/dataserver/tests/mana-regeneration.test.ts",
      "services/gameserver/tests/mana-regeneration.test.ts",
      "services/gameserver/tests/player-respawn.test.ts",
      "services/gameserver/tests/stat-allocation.test.ts",
    ],
  ],
  "mana-regeneration-format": [
    [
      process.execPath,
      "node_modules/prettier/bin/prettier.cjs",
      "--write",
      "services/dataserver/src/mana-regeneration.ts",
      "services/dataserver/src/database/client.ts",
      "services/dataserver/src/characters.ts",
      "services/dataserver/src/server.ts",
      "services/dataserver/tests/mana-regeneration.test.ts",
      "services/gameserver/src/mana-regeneration.ts",
      "services/gameserver/src/config/mana-regeneration.ts",
      "services/gameserver/src/world.ts",
      "services/gameserver/src/server.ts",
      "services/gameserver/src/main.ts",
      "services/gameserver/src/combat-replies.ts",
      "services/gameserver/tests/mana-regeneration.test.ts",
      "services/gameserver/tests/mana-regeneration-reference.ts",
      "services/gameserver/tests/player-respawn.test.ts",
      "services/gameserver/tests/world-fixture.ts",
      "tools/testing/limited-check.mjs",
      "compose.yaml",
      "docs/COMBAT.md",
      "docs/STATUS.md",
      "docs/CONFIGURATION.md",
      "ROADMAP.md",
    ],
  ],
  "stat-allocation": [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/dataserver/tests/stat-allocation.test.ts",
      "services/gameserver/tests/stat-allocation.test.ts",
      "services/dataserver/tests/add-stats.test.ts",
      "services/gameserver/tests/add-stats.test.ts",
    ],
  ],
  "stat-allocation-format": [
    [
      process.execPath,
      "node_modules/prettier/bin/prettier.cjs",
      "--write",
      "services/dataserver/src/stat-allocation.ts",
      "services/dataserver/src/characters.ts",
      "services/dataserver/src/server.ts",
      "services/dataserver/tests/stat-allocation.test.ts",
      "services/gameserver/src/stat-allocation.ts",
      "services/gameserver/src/server.ts",
      "services/gameserver/tests/stat-allocation.test.ts",
      "services/gameserver/tests/stat-allocation-reference.ts",
      "services/gameserver/tests/world-fixture.ts",
      "tools/testing/limited-check.mjs",
      "docs/COMBAT.md",
      "docs/STATUS.md",
      "docs/CONFIGURATION.md",
      "ROADMAP.md",
    ],
  ],
  "monster-stagger": [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/gameserver/tests/monster-stagger.test.ts",
      "services/gameserver/tests/monster-ai.test.ts",
      "services/gameserver/tests/pve-combat.test.ts",
      "services/gameserver/tests/monster-combat.test.ts",
    ],
  ],
  "monster-stagger-format": [
    [
      process.execPath,
      "node_modules/prettier/bin/prettier.cjs",
      "--write",
      "services/gameserver/src/monster-stagger.ts",
      "services/gameserver/src/monster-motion.ts",
      "services/gameserver/src/world.ts",
      "services/gameserver/src/pve-combat.ts",
      "services/gameserver/tests/monster-stagger.test.ts",
      "services/gameserver/tests/monster-stagger-reference.ts",
      "tools/testing/limited-check.mjs",
      "docs/COMBAT.md",
      "docs/STATUS.md",
      "docs/MONSTERS.md",
      "ROADMAP.md",
    ],
  ],
  "player-respawn": [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/dataserver/tests/respawn.test.ts",
      "services/gameserver/tests/player-respawn.test.ts",
      "services/gameserver/tests/monster-combat.test.ts",
    ],
  ],
  "player-respawn-format": [
    [
      process.execPath,
      "node_modules/prettier/bin/prettier.cjs",
      "--write",
      "services/dataserver/src/respawn.ts",
      "services/dataserver/src/characters.ts",
      "services/dataserver/src/server.ts",
      "services/dataserver/tests/respawn.test.ts",
      "services/gameserver/src/player-respawn.ts",
      "services/gameserver/src/world.ts",
      "services/gameserver/src/server.ts",
      "services/gameserver/src/combat-replies.ts",
      "services/gameserver/tests/player-respawn.test.ts",
      "services/gameserver/tests/player-respawn-reference.ts",
      "services/gameserver/tests/world-fixture.ts",
      "tools/testing/limited-check.mjs",
      "docs/COMBAT.md",
      "docs/STATUS.md",
      "docs/CONFIGURATION.md",
      "docs/MONSTERS.md",
      "ROADMAP.md",
    ],
  ],
  "monster-combat-adjacent": [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/gameserver/tests/pve-combat.test.ts",
      "services/gameserver/tests/monster-ai.test.ts",
      "services/gameserver/tests/characters.test.ts",
    ],
  ],
  "monster-combat": [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/gameserver/tests/monster-combat.test.ts",
      "services/gameserver/tests/normal-combat.test.ts",
      "services/gameserver/tests/armor-wear.test.ts",
      "services/dataserver/tests/received-damage.test.ts",
    ],
  ],
  "monster-combat-format": [
    [
      process.execPath,
      "node_modules/prettier/bin/prettier.cjs",
      "--write",
      "services/gameserver/src/monster-combat.ts",
      "services/gameserver/src/config/monster-combat.ts",
      "services/gameserver/src/combat-wear.ts",
      "services/gameserver/src/combat-replies.ts",
      "services/gameserver/src/monster-motion.ts",
      "services/gameserver/src/monster-ai.ts",
      "services/gameserver/src/world.ts",
      "services/gameserver/src/main.ts",
      "services/gameserver/src/pve-combat.ts",
      "services/gameserver/src/server.ts",
      "services/gameserver/tests/world-fixture.ts",
      "services/gameserver/tests/normal-hit-reference.ts",
      "services/gameserver/tests/monster-combat.test.ts",
      "services/gameserver/tests/armor-wear.test.ts",
      "services/dataserver/src/characters.ts",
      "tools/testing/limited-check.mjs",
      "compose.yaml",
      "docs/COMBAT.md",
      "docs/STATUS.md",
      "docs/CONFIGURATION.md",
      "docs/MONSTERS.md",
      "ROADMAP.md",
    ],
  ],
  "received-damage": [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/dataserver/tests/received-damage.test.ts",
      "services/gameserver/tests/armor-wear.test.ts",
      "services/gameserver/tests/combat-wear.test.ts",
    ],
  ],
  "injury-format": [
    [
      process.execPath,
      "node_modules/prettier/bin/prettier.cjs",
      "--write",
      "services/dataserver/src/items/received-damage.ts",
      "services/dataserver/src/characters.ts",
      "services/dataserver/src/server.ts",
      "services/dataserver/tests/received-damage.test.ts",
      "services/gameserver/src/combat-wear.ts",
      "services/gameserver/tests/armor-wear.test.ts",
      "services/gameserver/tests/combat-reference.ts",
      "services/gameserver/tests/world-fixture.ts",
      "tools/testing/limited-check.mjs",
      "docs/COMBAT.md",
      "docs/STATUS.md",
      "docs/CONFIGURATION.md",
      "ROADMAP.md",
    ],
  ],
  "monster-ai": [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/gameserver/tests/pve-combat.test.ts",
      "services/gameserver/tests/monster-ai.test.ts",
      "services/gameserver/tests/monster-motion.test.ts",
      "services/gameserver/tests/monster-respawn.test.ts",
    ],
  ],
  "ai-format": [
    [
      process.execPath,
      "node_modules/prettier/bin/prettier.cjs",
      "--write",
      "services/gameserver/src/monster-ai.ts",
      "services/gameserver/src/monster-motion.ts",
      "services/gameserver/src/world.ts",
      "services/gameserver/tests/monster-ai.test.ts",
      "services/gameserver/tests/monster-ai-reference.ts",
      "services/gameserver/tests/monster-motion.test.ts",
      "tools/testing/limited-check.mjs",
      "docs/STATUS.md",
      "docs/MONSTERS.md",
      "docs/CONFIGURATION.md",
      "ROADMAP.md",
    ],
  ],
  "monster-respawn": [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/gameserver/tests/monster-respawn.test.ts",
      "services/gameserver/tests/monsters.test.ts",
      "services/gameserver/tests/monster-motion.test.ts",
      "services/gameserver/tests/pve-combat.test.ts",
    ],
  ],
  "respawn-format": [
    [
      process.execPath,
      "node_modules/prettier/bin/prettier.cjs",
      "--write",
      "services/gameserver/src/monster-respawn.ts",
      "services/gameserver/src/monster-motion.ts",
      "services/gameserver/src/monsters.ts",
      "services/gameserver/src/world.ts",
      "services/gameserver/tests/monster-respawn.test.ts",
      "services/gameserver/tests/respawn-reference.ts",
      "services/gameserver/tests/pve-combat.test.ts",
      "tools/testing/limited-check.mjs",
      "docs/COMBAT.md",
      "docs/MONSTERS.md",
      "docs/CONFIGURATION.md",
      "docs/STATUS.md",
      "ROADMAP.md",
    ],
  ],
  "pve-combat": [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/gameserver/tests/pve-combat.test.ts",
      "services/gameserver/tests/monster-experience.test.ts",
    ],
  ],
  "pve-format": [
    [
      process.execPath,
      "node_modules/prettier/bin/prettier.cjs",
      "--write",
      "tools/development/validate-config.d.mts",
      "services/gameserver/src/pve-combat.ts",
      "services/gameserver/src/combat-replies.ts",
      "services/gameserver/src/monster-experience.ts",
      "services/gameserver/src/world.ts",
      "services/gameserver/src/server.ts",
      "services/gameserver/tests/world-fixture.ts",
      "services/gameserver/tests/pve-combat.test.ts",
      "services/gameserver/tests/monster-experience.test.ts",
      "services/gameserver/tests/monster-experience-reference.ts",
      "tools/testing/limited-check.mjs",
      "docs/COMBAT.md",
      "docs/STATUS.md",
      "docs/CONFIGURATION.md",
      "ROADMAP.md",
    ],
  ],
  progression: [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/dataserver/tests/progression.test.ts",
      "services/dataserver/tests/reset.test.ts",
      "services/dataserver/tests/grand-reset.test.ts",
      "services/gameserver/tests/game-config.test.ts",
    ],
  ],
  "progression-format": [
    [
      process.execPath,
      "node_modules/prettier/bin/prettier.cjs",
      "--write",
      "ROADMAP.md",
      "services/dataserver/src/experience.ts",
      "services/dataserver/src/progression.ts",
      "services/dataserver/src/characters.ts",
      "services/dataserver/src/server.ts",
      "services/dataserver/src/reset.ts",
      "services/dataserver/src/config/characters.ts",
      "services/gameserver/src/character-packets.ts",
      "services/dataserver/tests/progression.test.ts",
      "services/dataserver/tests/progression-reference.ts",
      "services/gameserver/tests/game-config.test.ts",
      "tools/testing/limited-check.mjs",
      "compose.yaml",
      "docs/COMBAT.md",
      "docs/STATUS.md",
      "docs/CONFIGURATION.md",
    ],
  ],
  "combat-cost": [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/dataserver/tests/combat-cost.test.ts",
      "services/gameserver/tests/combat-wear.test.ts",
    ],
  ],
  "combat-cost-format": [
    [
      process.execPath,
      "node_modules/prettier/bin/prettier.cjs",
      "--write",
      "services/dataserver/src/items/combat-cost.ts",
      "services/dataserver/src/characters.ts",
      "services/dataserver/src/server.ts",
      "services/gameserver/src/combat-wear.ts",
      "services/dataserver/tests/combat-cost.test.ts",
      "services/gameserver/tests/combat-wear.test.ts",
      "services/gameserver/tests/combat-reference.ts",
      "tools/testing/limited-check.mjs",
      "docs/COMBAT.md",
      "docs/STATUS.md",
    ],
  ],
  "normal-combat": [
    [process.execPath, "--test", "--test-concurrency=1", "services/gameserver/tests/normal-combat.test.ts"],
  ],
  "normal-combat-format": [
    [
      process.execPath,
      "node_modules/prettier/bin/prettier.cjs",
      "--write",
      "services/gameserver/src/normal-combat.ts",
      "services/gameserver/src/server.ts",
      "services/gameserver/tests/normal-combat.test.ts",
      "services/gameserver/tests/normal-hit-reference.ts",
      "tools/testing/limited-check.mjs",
      "docs/COMBAT.md",
      "docs/STATUS.md",
    ],
  ],
  "combat-core": [
    [process.execPath, "--test", "--test-concurrency=1", "services/gameserver/tests/combat-profile.test.ts"],
  ],
  "combat-profile": [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/gameserver/tests/combat-profile.test.ts",
      "services/gameserver/tests/characters.test.ts",
      "services/gameserver/tests/commerce.test.ts",
      "services/gameserver/tests/monster-motion.test.ts",
    ],
  ],
  "combat-format": [
    [
      process.execPath,
      "node_modules/prettier/bin/prettier.cjs",
      "--write",
      "services/gameserver/src/combat-profile.ts",
      "services/gameserver/src/config/combat.ts",
      "services/gameserver/src/config/json-resource.ts",
      "services/gameserver/src/items/definitions.ts",
      "services/gameserver/src/world.ts",
      "services/gameserver/src/main.ts",
      "services/gameserver/src/events/item-bags.ts",
      "services/gameserver/tests/combat-profile.test.ts",
      "services/gameserver/tests/combat-reference.ts",
      "tools/testing/limited-check.mjs",
      "compose.yaml",
      "docs/COMBAT.md",
      "docs/CONFIGURATION.md",
      "docs/ITEMS.md",
      "docs/STATUS.md",
    ],
  ],
  "config-validate": [[process.execPath, "tools/development/validate-config.mjs"]],
  "resource-json": [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/dataserver/tests/resource-json.test.ts",
      "services/gameserver/tests/event-bags.test.ts",
      "services/gameserver/tests/game-config.test.ts",
      "services/dataserver/tests/item-json.test.ts",
      "services/gameserver/tests/commerce.test.ts",
      "services/gameserver/tests/ammo-commerce.test.ts",
    ],
  ],
  "resource-json-format": [
    [
      process.execPath,
      "node_modules/prettier/bin/prettier.cjs",
      "--write",
      "config/shops",
      "config/eventitembags",
      "services/dataserver/src/items/catalog.ts",
      "services/dataserver/src/items/shop-json.ts",
      "services/dataserver/src/items/definition-json.ts",
      "services/dataserver/src/items/json-resource.ts",
      "services/gameserver/src/events",
      "services/dataserver/tests/resource-json.test.ts",
      "services/gameserver/tests/event-bags.test.ts",
      "services/gameserver/tests/game-config.test.ts",
      "services/dataserver/tests/item-json.test.ts",
      "tools/development/import-config.mjs",
      "tools/development/resource-documents.mjs",
      "tools/development/validate-config.mjs",
      "tools/development/validate-config.d.mts",
      "tools/development/resource-documents.d.mts",
      "tools/testing/limited-check.mjs",
      "package.json",
      "docs/ITEMS.md",
      "docs/CONFIGURATION.md",
      "docs/STATUS.md",
      "ROADMAP.md",
    ],
  ],
  "items-json": [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/dataserver/tests/item-json.test.ts",
      "services/dataserver/tests/items.test.ts",
      "services/dataserver/tests/equipment.test.ts",
      "services/dataserver/tests/ammo-commerce.test.ts",
      "services/dataserver/tests/repair.test.ts",
      "services/gameserver/tests/game-config.test.ts",
    ],
  ],
  "items-json-format": [
    [
      process.execPath,
      "node_modules/prettier/bin/prettier.cjs",
      "--write",
      "config/items/Item.json",
      "services/dataserver/src/items/definition-json.ts",
      "services/dataserver/src/items/catalog.ts",
      "services/dataserver/src/main.ts",
      "services/dataserver/tests/item-json.test.ts",
      "services/gameserver/tests/game-config.test.ts",
      "tools/development/import-config.mjs",
      "tools/testing/limited-check.mjs",
      "compose.yaml",
      "docs/ITEMS.md",
      "docs/CONFIGURATION.md",
      "docs/STATUS.md",
    ],
  ],
  "monster-motion": [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/gameserver/tests/monster-motion.test.ts",
      "services/gameserver/tests/monster-path.test.ts",
      "services/gameserver/tests/monsters.test.ts",
    ],
  ],
  "monster-format": [
    [
      process.execPath,
      "node_modules/prettier/bin/prettier.cjs",
      "--write",
      "services/gameserver/src/config/simulation.ts",
      "services/gameserver/src/monster-motion.ts",
      "services/gameserver/src/monster-path.ts",
      "services/gameserver/src/monster-path-pool.ts",
      "services/gameserver/src/monster-path-worker.ts",
      "services/gameserver/src/world.ts",
      "services/gameserver/src/monsters.ts",
      "services/gameserver/src/main.ts",
      "services/gameserver/src/server.ts",
      "services/gameserver/tests/monsters.test.ts",
      "services/gameserver/tests/monster-path.test.ts",
      "services/gameserver/tests/monster-motion.test.ts",
      "services/gameserver/tests/world-fixture.ts",
      "tools/testing/limited-check.mjs",
      "compose.yaml",
      "docs/MONSTERS.md",
      "docs/CONFIGURATION.md",
      "docs/STATUS.md",
      "ROADMAP.md",
    ],
  ],
  "monster-path": [
    [process.execPath, "--test", "--test-concurrency=1", "services/gameserver/tests/monster-path.test.ts"],
  ],
  "npc-json": [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/gameserver/tests/npc-json.test.ts",
      "services/gameserver/tests/monsters.test.ts",
      "services/gameserver/tests/game-config.test.ts",
      "services/gameserver/tests/vault.test.ts",
      "services/gameserver/tests/commerce.test.ts",
      "services/gameserver/tests/ammo-commerce.test.ts",
    ],
  ],
  regression: [
    [process.execPath, "tools/testing/regression.mjs"],
    [process.execPath, "node_modules/typescript/bin/tsc", "--noEmit"],
    [process.execPath, "tools/testing/compose-config.mjs"],
    [process.execPath, "node_modules/prettier/bin/prettier.cjs", "--check", "--ignore-unknown", "."],
  ],
  monsters: [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/gameserver/tests/monsters.test.ts",
      "services/gameserver/tests/npc-json.test.ts",
      "services/gameserver/tests/game-config.test.ts",
    ],
  ],
  "pk-clear": [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/dataserver/tests/pk-clear.test.ts",
      "services/gameserver/tests/pk-clear.test.ts",
      "services/gameserver/tests/command-config.test.ts",
    ],
  ],
  "reset-inventory": [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/dataserver/tests/reset.test.ts",
      "services/dataserver/tests/grand-reset.test.ts",
      "services/dataserver/tests/reset-inventory.test.ts",
      "services/gameserver/tests/reset-inventory.test.ts",
      "services/gameserver/tests/reset.test.ts",
      "services/gameserver/tests/grand-reset.test.ts",
    ],
  ],
  "reset-pk": [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/dataserver/tests/reset.test.ts",
      "services/dataserver/tests/grand-reset.test.ts",
      "services/dataserver/tests/reset-pk.test.ts",
      "services/gameserver/tests/reset.test.ts",
      "services/gameserver/tests/grand-reset.test.ts",
      "services/gameserver/tests/reset-pk.test.ts",
    ],
  ],
  "grand-reset": [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/dataserver/tests/reset.test.ts",
      "services/dataserver/tests/grand-reset.test.ts",
      "services/gameserver/tests/reset.test.ts",
      "services/gameserver/tests/grand-reset.test.ts",
      "services/gameserver/tests/command-config.test.ts",
    ],
  ],
  reset: [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/dataserver/tests/reset.test.ts",
      "services/gameserver/tests/reset.test.ts",
    ],
  ],
  "reset-config": [
    [process.execPath, "--test", "--test-concurrency=1", "services/dataserver/tests/reset-config.test.ts"],
  ],
  "command-config": [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/dataserver/tests/vault-select.test.ts",
      "services/gameserver/tests/vault-select.test.ts",
      "services/gameserver/tests/command-config.test.ts",
    ],
  ],
  "add-stats": [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/dataserver/tests/add-stats.test.ts",
      "services/gameserver/tests/add-stats.test.ts",
    ],
  ],
  "vault-select": [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/dataserver/tests/vault-select.test.ts",
      "services/gameserver/tests/vault-select.test.ts",
    ],
  ],
  "item-audit": [[process.execPath, "--env-file-if-exists=.env", "tools/development/audit-items.mjs"]],
  "config-import": [[process.execPath, "--env-file-if-exists=.env", "tools/development/import-config.mjs"]],
  "game-config": [
    [process.execPath, "--test", "--test-concurrency=1", "services/gameserver/tests/game-config.test.ts"],
  ],
  format: [[process.execPath, "node_modules/prettier/bin/prettier.cjs", "--write", "--ignore-unknown", "."]],
  "format-check": [[process.execPath, "node_modules/prettier/bin/prettier.cjs", "--check", "--ignore-unknown", "."]],
  staged: [[process.execPath, "node_modules/lint-staged/bin/lint-staged.js", "--concurrent", "false"]],
  hooks: [[process.execPath, "node_modules/husky/bin.js"]],
  compose: [[process.execPath, "tools/testing/compose-config.mjs"]],
  "setup-db": [[process.execPath, "tools/testing/setup-postgres.mjs"]],
  schema: [
    [
      "python3",
      "services/dataserver/tools/import-schema.py",
      "/home/zdev/Documents/GitHub/iwebbg/muonline-web-laravel/tests/Fixtures/SqlServer/97d99i-schema.sql",
    ],
  ],
  "browser-vault-password": [[process.execPath, "services/gameserver/tests/browser-world.ts", "--vault-password"]],
  "browser-vault": [[process.execPath, "services/gameserver/tests/browser-world.ts", "--vault"]],
  "browser-options": [[process.execPath, "services/gameserver/tests/browser-world.ts", "--options"]],
  "browser-equipment": [[process.execPath, "services/gameserver/tests/browser-world.ts", "--equipment"]],
  "browser-commerce": [[process.execPath, "services/gameserver/tests/browser-world.ts", "--commerce"]],
  "browser-inventory": [[process.execPath, "services/gameserver/tests/browser-world.ts", "--inventory"]],
  "browser-world": [[process.execPath, "services/gameserver/tests/browser-world.ts"]],
  "inventory-stacks": [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/dataserver/tests/inventory-stacks.test.ts",
      "services/gameserver/tests/inventory-stacks.test.ts",
    ],
  ],
  inventory: [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/dataserver/tests/inventory.test.ts",
      "services/gameserver/tests/inventory.test.ts",
    ],
  ],
  "item-persistence": [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/dataserver/tests/database.test.ts",
      "services/dataserver/tests/equipment.test.ts",
      "services/dataserver/tests/inventory.test.ts",
      "services/gameserver/tests/inventory.test.ts",
      "services/dataserver/tests/vault.test.ts",
      "services/gameserver/tests/vault.test.ts",
      "services/dataserver/tests/vault-money.test.ts",
      "services/gameserver/tests/vault-money.test.ts",
      "services/dataserver/tests/vault-password.test.ts",
      "services/dataserver/tests/vault-select.test.ts",
      "services/dataserver/tests/add-stats.test.ts",
      "services/dataserver/tests/reset-config.test.ts",
      "services/dataserver/tests/reset.test.ts",
      "services/gameserver/tests/reset.test.ts",
      "services/dataserver/tests/grand-reset.test.ts",
      "services/gameserver/tests/grand-reset.test.ts",
      "services/dataserver/tests/reset-pk.test.ts",
      "services/gameserver/tests/reset-pk.test.ts",
      "services/dataserver/tests/reset-inventory.test.ts",
      "services/gameserver/tests/reset-inventory.test.ts",
      "services/dataserver/tests/pk-clear.test.ts",
      "services/gameserver/tests/pk-clear.test.ts",
      "services/gameserver/tests/add-stats.test.ts",
      "services/gameserver/tests/vault-select.test.ts",
      "services/gameserver/tests/command-config.test.ts",
      "services/gameserver/tests/vault-password.test.ts",
      "services/dataserver/tests/commerce.test.ts",
      "services/gameserver/tests/commerce.test.ts",
      "services/dataserver/tests/ammo-commerce.test.ts",
      "services/gameserver/tests/ammo-commerce.test.ts",
      "services/dataserver/tests/item-options.test.ts",
      "services/dataserver/tests/repair.test.ts",
      "services/gameserver/tests/repair.test.ts",
      "services/gameserver/tests/characters.test.ts",
      "services/gameserver/tests/game-config.test.ts",
      "services/gameserver/tests/monsters.test.ts",
      "services/dataserver/tests/inventory-stacks.test.ts",
      "services/gameserver/tests/inventory-stacks.test.ts",
    ],
  ],
  "item-locations": [
    [process.execPath, "--test", "--test-concurrency=1", "services/dataserver/tests/item-locations.test.ts"],
  ],
  "item-options": [
    [process.execPath, "--test", "--test-concurrency=1", "services/dataserver/tests/item-options.test.ts"],
  ],
  "vault-password": [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/dataserver/tests/vault-password.test.ts",
      "services/gameserver/tests/vault-password.test.ts",
    ],
  ],
  "vault-money": [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/dataserver/tests/vault-money.test.ts",
      "services/gameserver/tests/vault-money.test.ts",
    ],
  ],
  vault: [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/dataserver/tests/vault.test.ts",
      "services/gameserver/tests/vault.test.ts",
    ],
  ],
  repair: [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/dataserver/tests/repair.test.ts",
      "services/gameserver/tests/repair.test.ts",
    ],
  ],
  equipment: [[process.execPath, "--test", "--test-concurrency=1", "services/dataserver/tests/equipment.test.ts"]],
  "ammo-commerce": [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/dataserver/tests/ammo-commerce.test.ts",
      "services/gameserver/tests/ammo-commerce.test.ts",
    ],
  ],
  commerce: [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/dataserver/tests/commerce.test.ts",
      "services/gameserver/tests/commerce.test.ts",
    ],
  ],
  items: [[process.execPath, "--test", "services/dataserver/tests/items.test.ts"]],
  movement: [[process.execPath, "--test", "services/gameserver/tests/movement.test.ts"]],
  characters: [[process.execPath, "--test", "--test-concurrency=1", "services/gameserver/tests/characters.test.ts"]],
  world: [[process.execPath, "--test", "--test-concurrency=1", "services/gameserver/tests/world.test.ts"]],
  launchers: [[process.execPath, "--test", "tools/testing/launchers.test.mjs"]],
  logs: [[process.execPath, "--test", "services/gameserver/tests/logging.test.ts"]],
  login: [[process.execPath, "--test", "--test-concurrency=1", "services/gameserver/tests/login.test.ts"]],
  auth: [[process.execPath, "--test", "--test-concurrency=1", "services/authserver/tests/sessions.test.ts"]],
  database: [[process.execPath, "--test", "--test-concurrency=1", "services/dataserver/tests/database.test.ts"]],
  probe: [[process.execPath, "tools/testing/probe.mjs"]],
  install: [
    ["npm", "install", "--ignore-scripts", "--no-audit", "--no-fund"],
    ["npm", "--prefix", "services/connectserver", "install", "--ignore-scripts", "--no-audit", "--no-fund"],
    ["npm", "--prefix", "services/dataserver", "install", "--ignore-scripts", "--no-audit", "--no-fund"],
    ["npm", "--prefix", "services/authserver", "install", "--ignore-scripts", "--no-audit", "--no-fund"],
    ["npm", "--prefix", "services/gameserver", "install", "--ignore-scripts", "--no-audit", "--no-fund"],
    [process.execPath, "node_modules/husky/bin.js"],
  ],
  types: [[process.execPath, "node_modules/typescript/bin/tsc", "--noEmit"]],
  unit: [
    [
      process.execPath,
      "--test",
      "--test-concurrency=1",
      "services/connectserver/tests/protocol.test.ts",
      "services/connectserver/tests/connect.test.ts",
    ],
  ],
  skills: ["mu-protocol", "mu-postgres", "mu-bounded-checks"].map((name) => [
    "python3",
    "/home/zdev/.codex/skills/.system/skill-creator/scripts/quick_validate.py",
    `.agents/skills/${name}`,
  ]),
};
const worker = process.argv[2] === "--worker",
  task = process.argv[worker ? 3 : 2];
if (process.platform !== "linux" || !Object.hasOwn(tasks, task) || process.argv.length !== (worker ? 4 : 3))
  throw Error("Usage: node tools/testing/limited-check.mjs " + Object.keys(tasks).join("|"));
const run = (cmd, args, options = {}) =>
  new Promise((yes, no) => {
    const p = spawn(cmd, args, { cwd: root, stdio: "inherit", ...options });
    p.once("error", no);
    p.once("exit", (c) => yes(c ?? 1));
  });
if (!worker) {
  const profile = resourceProfile("audio");
  const lease = await acquireProfileLease("audio", { wait: true, waitMs: 45000 });
  const unit = `mu-agent-audio-check-${process.pid}-${Date.now()}.scope`;
  const stop = () => run("systemctl", ["--user", "stop", unit], { stdio: "ignore" }).catch(() => 1);
  let interrupted = false;
  const interrupt = () => {
    interrupted = true;
    void stop();
  };
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", interrupt);
  try {
    const props = [
      `MemoryMax=${profile.memoryMax}`,
      `MemoryHigh=${profile.memoryHigh}`,
      "MemorySwapMax=0",
      `CPUQuota=${profile.quota}%`,
      "CPUQuotaPeriodSec=100ms",
      "TasksMax=512",
      "RuntimeMaxSec=180s",
      "TimeoutStopSec=5s",
      "KillMode=control-group",
    ];
    console.log(`audio: <=15GB RAM, swap0, 25% host CPU; ${task}`);
    process.exitCode = await run("systemd-run", [
      "--user",
      "--scope",
      "--collect",
      `--unit=${unit}`,
      `--working-directory=${root}`,
      ...props.flatMap((p) => ["--property", p]),
      process.execPath,
      fileURLToPath(import.meta.url),
      "--worker",
      task,
    ]);
    if (interrupted) process.exitCode = 1;
  } finally {
    await stop();
    await lease.release();
  }
} else {
  const budget = await requireBudget(),
    started = Date.now();
  const value = async (name) => (await readFile(resolve(budget.path, name), "utf8")).trim();
  let code = 1,
    stopping = false;
  const emergency = async (reason) => {
    if (stopping) return;
    stopping = true;
    console.error("Budget watchdog:", reason);
    await run("systemctl", ["--user", "stop", budget.cgroup.split("/").at(-1)], { stdio: "ignore" });
  };
  const timer = setInterval(() => {
    void value("memory.current")
      .then((n) => {
        if (Number(n) >= 13500000000) void emergency("memory threshold");
      })
      .catch(() => void emergency("counter unavailable"));
  }, 1000);
  const deadline = setTimeout(() => void emergency("deadline"), 160000);
  try {
    for (const [cmd, ...args] of tasks[task]) {
      code = await run(cmd, args);
      if (code !== 0) break;
    }
  } finally {
    clearInterval(timer);
    clearTimeout(deadline);
    const receipt = {
      task,
      profile: "audio",
      exitCode: code,
      elapsedMs: Date.now() - started,
      limits: budget.limits,
      memoryPeak: await value("memory.peak"),
      memoryEvents: await value("memory.events"),
      cpu: await value("cpu.stat"),
    };
    await mkdir(resolve(root, ".local/checks"), { recursive: true });
    await writeFile(resolve(root, `.local/checks/${task}-${started}.json`), JSON.stringify(receipt, null, 2) + "\n");
    console.log(JSON.stringify(receipt));
  }
  process.exitCode = code;
}
