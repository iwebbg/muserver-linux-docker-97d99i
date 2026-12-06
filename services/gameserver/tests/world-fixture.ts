import { readSkillDefinitions, type SkillDefinition } from "../../dataserver/src/skills/definitions.ts";
import type { GroundSettings } from "../../dataserver/src/config/ground.ts";
import { readManaRegenerationSettings } from "../src/config/mana-regeneration.ts";
import { readMonsterSettings, type MonsterSettings } from "../src/config/monsters.ts";
import type { PkClearSettings } from "../../dataserver/src/config/pk-clear.ts";
import type { ResetRuleTables } from "../../dataserver/src/config/reset-rules.ts";
import type { ResetCommandSettings } from "../../dataserver/src/config/reset-command.ts";
import type { CommandSyntax } from "../src/config/commands.ts";
import type { AddCommandSettings } from "../../dataserver/src/config/add-command.ts";
import type { VaultCommandSettings } from "../../dataserver/src/config/vault-command.ts";
import type { CharacterSettings } from "../../dataserver/src/config/characters.ts";
import type { VipSettings } from "../../dataserver/src/config/vip.ts";
import { nativePostgres } from "../../../tools/testing/native-postgres.mjs";
import { createDatabase } from "../../dataserver/src/database/client.ts";
import { migrateDatabase } from "../../dataserver/src/database/migrations.ts";
import { readItemCatalog, type ItemCatalog } from "../../dataserver/src/items/catalog.ts";
import { Characters } from "../../dataserver/src/characters.ts";
import { createDataServer } from "../../dataserver/src/server.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { createAuthServer } from "../../authserver/src/server.ts";
import { createConnectServer } from "../../connectserver/src/server.ts";
import { createGameServer } from "../src/server.ts";
import type { MoveDestination } from "../src/config/move-system.ts";
import { readGameProfile } from "../src/protocol.ts";
import { World } from "../src/world.ts";
import { createServer as createProxy } from "node:http";
import { once } from "node:events";
import type { Server } from "node:net";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
export const clientRoot = "/home/zdev/Documents/GitHub/iwebbg/muonline-client-97d-99i";
export const source = (path: string) => import(pathToFileURL(clientRoot + path).href);
export async function listen(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const at = server.address();
  assert.ok(at && typeof at !== "string");
  return at.port;
}
export async function until(check: () => boolean | Promise<boolean>, message: string, ms = 8000) {
  const deadline = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > deadline) throw Error(message);
    await new Promise((yes) => setTimeout(yes, 20));
  }
}
export async function worldFixture(
  options: {
    onLethalCommit?: () => Promise<void>;
    dropItemAwardReplies?: number;
    dropSpellCostReplies?: number;
    dropScrollReplies?: number;
    dropFirstZenAwardReply?: boolean;
    dropZenAwardReplies?: number;
    groundSettings?: GroundSettings;
    skills?: ReadonlyMap<number, SkillDefinition>;
    dropFirstGroundReply?: "drop" | "pickup";
    manaRegenerationEnabled?: boolean;
    dropFirstRestRecoveryReply?: boolean;
    dropFirstPotionRecoveryReply?: boolean;
    dropFirstPotionReply?: boolean;
    dropFirstManaRegenerationReply?: boolean;
    dropFirstStatAllocationReply?: boolean;
    dropFirstRespawnReply?: boolean;
    dropFirstReceivedDamageReply?: boolean;
    dropFirstCombatCostReply?: boolean;
    dropFirstExperienceReply?: boolean;
    dropFirstMoveReply?: boolean;
    dropFirstCommerceReply?: boolean;
    dropFirstRepairReply?: boolean;
    dropFirstVaultSelectReply?: boolean;
    dropFirstVaultWithdrawalReply?: boolean;
    dropFirstVaultMoneyWithdrawalReply?: boolean;
    dropFirstVaultPasswordReply?: boolean;
    catalog?: ItemCatalog;
    characterSettings?: CharacterSettings;
    vipSettings?: VipSettings;
    vaultCommandSettings?: VaultCommandSettings;
    addCommandSettings?: AddCommandSettings;
    commandSyntax?: CommandSyntax;
    moveSystem?: ReadonlyMap<string, MoveDestination>;
    /** Extra createGameServer options (Game Masters, chat command settings). */
    gameOptions?: Record<string, unknown>;
    dropFirstAddStatsReply?: boolean;
    dropFirstResetReply?: boolean;
    resetRules?: ResetRuleTables;
    resetCommandSettings?: ResetCommandSettings;
    grandResetCommandSettings?: ResetCommandSettings;
    dropFirstGrandResetReply?: boolean;
    dropFirstPkClearReply?: boolean;
    pkClearSettings?: PkClearSettings;
    profileEnvironment?: NodeJS.ProcessEnv;
    monsterSettings?: MonsterSettings;
    monstersDirectory?: string;
    world?: World;
  } = {},
) {
  const pg = await nativePostgres(),
    db = createDatabase(pg.connection, 4),
    secret = "isolated-world-test-secret-not-for-deployment";
  let proxy: ReturnType<typeof createProxy> | undefined;
  let scrollDropped = 0;
  const scrollAttempts: Record<string, unknown>[] = [];
  let spellDropped = 0;
  const spellCostAttempts: any[] = [];
  let itemDropped = 0;
  const itemAwardAttempts: any[] = [];
  const zenAwardAttempts: unknown[] = [];
  const groundTransferAttempts: Record<string, unknown>[] = [];
  const restRecoveryAttempts: Record<string, unknown>[] = [];
  const potionRecoveryAttempts: Record<string, unknown>[] = [];
  const potionAttempts: Record<string, unknown>[] = [];
  const moveAttempts: { request: string; revision: number }[] = [];
  const pkClearAttempts: { request: string; revision: number }[] = [];
  const grandResetAttempts: { request: string; revision: number }[] = [];
  const resetAttempts: { request: string; revision: number }[] = [];
  const addStatsAttempts: { request: string; revision: number }[] = [];
  const vaultSelectAttempts: { request: string; revision: number }[] = [];
  const repairAttempts: { request: string; revision: number }[] = [];
  const commerceAttempts: { request: string; revision: number }[] = [];
  const vaultAttempts: { request: string; revision: number }[] = [];
  const vaultMoneyAttempts: { request: string; revision: number }[] = [];
  const vaultPasswordAttempts: { request: string; revision: number }[] = [];
  const manaRegenerationAttempts: {
    request: string;
    revision: number;
    mana: number;
    ability: number;
    safe: boolean;
    inventoryHash: string;
  }[] = [];
  const statAllocationAttempts: { request: string; revision: number; stat: number }[] = [];
  const respawnAttempts: {
    request: string;
    revision: number;
    positionRevision: number;
    map: number;
    x: number;
    y: number;
  }[] = [];
  const receivedDamageAttempts: {
    request: string;
    revision: number;
    life: number;
    damage: number;
    wear: number | null;
    inventoryHash: string;
    death?: unknown;
  }[] = [];
  const combatCostAttempts: { request: string; revision: number }[] = [];
  const experienceAttempts: { request: string; revision: number }[] = [];
  let groundDropped = false;
  let zenDropped = 0;
  let dropped = false,
    interceptedLethal = false;
  let auth: ReturnType<typeof createAuthServer> | undefined,
    data: ReturnType<typeof createDataServer> | undefined,
    game: ReturnType<typeof createGameServer> | undefined,
    cs: ReturnType<typeof createConnectServer> | undefined;
  const close = async () => {
    await cs?.close();
    await game?.close();
    if (proxy) {
      proxy.closeAllConnections();
      await new Promise<void>((yes) => proxy!.close(() => yes()));
    }
    await data?.close();
    await auth?.close();
    await db.destroy();
    await pg.close();
  };
  try {
    await migrateDatabase(db);
    await db("MEMB_INFO").insert(
      ["Audio", "Other"].map((memb___id) => ({
        memb___id,
        memb__pwd: "TestPass",
        memb_name: "Test",
        sno__numb: "0000000000000",
        bloc_code: "0",
        ctl1_code: "0",
      })),
    );
    auth = createAuthServer(new Sessions(db, secret, 30000), secret, () => db.raw("SELECT 1"));
    data = createDataServer(
      new Characters(
        db,
        options.catalog ?? (await readItemCatalog("/home/zdev/Downloads/muserver 97d+99i/Data")),
        options.characterSettings,
        options.vaultCommandSettings,
        options.addCommandSettings,
        options.resetRules,
        options.resetCommandSettings,
        options.grandResetCommandSettings,
        options.pkClearSettings,
        options.groundSettings,
        options.skills ?? (await readSkillDefinitions()),
        options.vipSettings,
      ),
      secret,
      () => db.raw("SELECT 1"),
    );
    const authPort = await listen(auth.server),
      dataPort = await listen(data.server);
    let world =
      options.world ??
      (await World.load(
        "/home/zdev/Downloads/muserver 97d+99i/Data",
        undefined,
        undefined,
        options.monsterSettings ?? readMonsterSettings({ MU_MONSTERS_ENABLED: "0" }),
        options.monstersDirectory ?? "config/monsters",
        undefined,
        undefined,
        undefined,
        undefined,
        readManaRegenerationSettings({ MU_MANA_REGEN_ENABLED: options.manaRegenerationEnabled ? "1" : "0" }),
      ));
    let dataUrl = `http://127.0.0.1:${dataPort}`;
    if (
      options.dropScrollReplies ||
      options.dropSpellCostReplies ||
      options.dropItemAwardReplies ||
      options.dropZenAwardReplies ||
      options.dropFirstZenAwardReply ||
      options.onLethalCommit ||
      options.dropFirstGroundReply ||
      options.dropFirstRestRecoveryReply ||
      options.dropFirstPotionRecoveryReply ||
      options.dropFirstPotionReply ||
      options.dropFirstManaRegenerationReply ||
      options.dropFirstStatAllocationReply ||
      options.dropFirstRespawnReply ||
      options.dropFirstReceivedDamageReply ||
      options.dropFirstCombatCostReply ||
      options.dropFirstExperienceReply ||
      options.dropFirstMoveReply ||
      options.dropFirstCommerceReply ||
      options.dropFirstRepairReply ||
      options.dropFirstVaultSelectReply ||
      options.dropFirstAddStatsReply ||
      options.dropFirstResetReply ||
      options.dropFirstGrandResetReply ||
      options.dropFirstPkClearReply ||
      options.dropFirstVaultWithdrawalReply ||
      options.dropFirstVaultMoneyWithdrawalReply ||
      options.dropFirstVaultPasswordReply
    ) {
      proxy = createProxy(async (req, res) => {
        let body = "";
        for await (const chunk of req) body += chunk.toString();
        if (req.url === "/characters/learn-scroll") scrollAttempts.push(JSON.parse(body));
        if (req.url === "/characters/spell-cost") {
          const { request, revision, skill, skillHash, inventoryHash, ability, wear } = JSON.parse(body);
          spellCostAttempts.push({ request, revision, skill, skillHash, inventoryHash, ability, wear });
        }
        if (req.url === "/characters/ground-award-items") itemAwardAttempts.push(JSON.parse(body));
        if (req.url === "/characters/ground-award-zen") zenAwardAttempts.push(JSON.parse(body));
        if (req.url === "/characters/ground-transfer") {
          const { request, revision, kind, map, slot, key, inventoryHash, x, y } = JSON.parse(body);
          groundTransferAttempts.push({ request, revision, kind, map, slot, key, inventoryHash, x, y });
        }
        if (req.url === "/characters/rest-recovery") restRecoveryAttempts.push(JSON.parse(body));
        if (req.url === "/characters/potion-recovery") potionRecoveryAttempts.push(JSON.parse(body));
        if (req.url === "/characters/use-potion") potionAttempts.push(JSON.parse(body));
        if (req.url === "/characters/mana-regeneration") {
          const { request, revision, mana, ability, safe, inventoryHash } = JSON.parse(body);
          manaRegenerationAttempts.push({ request, revision, mana, ability, safe, inventoryHash });
        }
        if (req.url === "/characters/allocate-stat") {
          const { request, revision, stat } = JSON.parse(body);
          statAllocationAttempts.push({ request, revision, stat });
        }
        if (req.url === "/characters/respawn") {
          const { request, revision, positionRevision, map, x, y } = JSON.parse(body);
          respawnAttempts.push({ request, revision, positionRevision, map, x, y });
        }
        if (req.url === "/characters/received-damage") {
          const { request, revision, life, damage, wear, inventoryHash, death } = JSON.parse(body);
          receivedDamageAttempts.push({ request, revision, life, damage, wear, inventoryHash, death });
        }
        if (req.url === "/characters/combat-cost" || req.url === "/characters/experience") {
          const input = JSON.parse(body);
          (req.url.endsWith("combat-cost") ? combatCostAttempts : experienceAttempts).push({
            request: input.request,
            revision: input.revision,
          });
        }
        if (req.url === "/characters/move") {
          const input = JSON.parse(body);
          moveAttempts.push({ request: input.request, revision: input.revision });
        }
        if (req.url === "/characters/vault-password") {
          const input = JSON.parse(body);
          vaultPasswordAttempts.push({ request: input.request, revision: input.revision });
        }
        if (req.url === "/characters/vault-money") {
          const input = JSON.parse(body);
          vaultMoneyAttempts.push({ request: input.request, revision: input.revision });
        }
        if (req.url === "/characters/vault-move") {
          const input = JSON.parse(body);
          vaultAttempts.push({ request: input.request, revision: input.revision });
        }
        if (req.url === "/characters/pk-clear") {
          const input = JSON.parse(body);
          pkClearAttempts.push({ request: input.request, revision: input.revision });
        }
        if (req.url === "/characters/grand-reset") {
          const input = JSON.parse(body);
          grandResetAttempts.push({ request: input.request, revision: input.revision });
        }
        if (req.url === "/characters/reset") {
          const input = JSON.parse(body);
          resetAttempts.push({ request: input.request, revision: input.revision });
        }
        if (req.url === "/characters/add-stats") {
          const input = JSON.parse(body);
          addStatsAttempts.push({ request: input.request, revision: input.revision });
        }
        if (req.url === "/characters/vault-select") {
          const input = JSON.parse(body);
          vaultSelectAttempts.push({ request: input.request, revision: input.revision });
        }
        if (req.url === "/characters/repair") {
          const input = JSON.parse(body);
          repairAttempts.push({ request: input.request, revision: input.revision });
        }
        if (req.url === "/characters/commerce") {
          const input = JSON.parse(body);
          commerceAttempts.push({ request: input.request, revision: input.revision });
        }
        try {
          const upstream = await fetch(`http://127.0.0.1:${dataPort}${req.url}`, {
            method: "POST",
            headers: { authorization: req.headers.authorization ?? "", "content-type": "application/json" },
            body,
          });
          const result = await upstream.text();
          if (
            req.url === "/characters/learn-scroll" &&
            upstream.ok &&
            JSON.parse(result).ok &&
            scrollDropped < (options.dropScrollReplies ?? 0)
          ) {
            scrollDropped++;
            res.destroy();
            return;
          }
          if (
            req.url === "/characters/spell-cost" &&
            upstream.ok &&
            JSON.parse(result).ok &&
            spellDropped < (options.dropSpellCostReplies ?? 0)
          ) {
            spellDropped++;
            res.destroy();
            return;
          }
          if (
            req.url === "/characters/ground-award-items" &&
            upstream.ok &&
            itemDropped < (options.dropItemAwardReplies ?? 0)
          ) {
            itemDropped++;
            res.destroy();
            return;
          }
          if (
            req.url === "/characters/ground-award-zen" &&
            (options.dropFirstZenAwardReply || options.dropZenAwardReplies) &&
            upstream.ok &&
            zenDropped < (options.dropZenAwardReplies ?? 1)
          ) {
            zenDropped++;
            res.destroy();
            return;
          }
          if (
            req.url === "/characters/received-damage" &&
            options.onLethalCommit &&
            upstream.ok &&
            JSON.parse(result).ok &&
            JSON.parse(result).Life === 0 &&
            !interceptedLethal
          ) {
            interceptedLethal = true;
            await options.onLethalCommit();
          }
          if (
            req.url === "/characters/ground-transfer" &&
            options.dropFirstGroundReply === JSON.parse(body).kind &&
            upstream.ok &&
            JSON.parse(result).ok &&
            !groundDropped
          ) {
            groundDropped = true;
            res.destroy();
            return;
          }
          if (
            ((req.url === "/characters/rest-recovery" &&
              options.dropFirstRestRecoveryReply &&
              upstream.ok &&
              JSON.parse(result).ok) ||
              (req.url === "/characters/potion-recovery" &&
                options.dropFirstPotionRecoveryReply &&
                upstream.ok &&
                JSON.parse(result).ok) ||
              (req.url === "/characters/use-potion" &&
                options.dropFirstPotionReply &&
                upstream.ok &&
                JSON.parse(result).ok) ||
              (req.url === "/characters/mana-regeneration" &&
                options.dropFirstManaRegenerationReply &&
                upstream.ok &&
                JSON.parse(result).ok) ||
              (req.url === "/characters/allocate-stat" &&
                options.dropFirstStatAllocationReply &&
                upstream.ok &&
                JSON.parse(result).ok) ||
              (req.url === "/characters/respawn" &&
                options.dropFirstRespawnReply &&
                upstream.ok &&
                JSON.parse(result).ok) ||
              (req.url === "/characters/received-damage" &&
                options.dropFirstReceivedDamageReply &&
                upstream.ok &&
                JSON.parse(result).ok) ||
              (req.url === "/characters/combat-cost" && options.dropFirstCombatCostReply) ||
              (req.url === "/characters/experience" && options.dropFirstExperienceReply) ||
              (req.url === "/characters/move" && options.dropFirstMoveReply) ||
              (req.url === "/characters/commerce" && options.dropFirstCommerceReply) ||
              (req.url === "/characters/repair" && options.dropFirstRepairReply) ||
              (req.url === "/characters/vault-select" && options.dropFirstVaultSelectReply) ||
              (req.url === "/characters/add-stats" && options.dropFirstAddStatsReply) ||
              (req.url === "/characters/reset" && options.dropFirstResetReply) ||
              (req.url === "/characters/grand-reset" && options.dropFirstGrandResetReply) ||
              (req.url === "/characters/pk-clear" && options.dropFirstPkClearReply) ||
              (req.url === "/characters/vault-move" &&
                options.dropFirstVaultWithdrawalReply &&
                JSON.parse(body).sourceLocation === 2 &&
                JSON.parse(body).destinationLocation === 0) ||
              (req.url === "/characters/vault-money" &&
                options.dropFirstVaultMoneyWithdrawalReply &&
                JSON.parse(body).mode === 1) ||
              (req.url === "/characters/vault-password" && options.dropFirstVaultPasswordReply)) &&
            !dropped
          ) {
            dropped = true;
            res.destroy();
            return;
          }
          res.writeHead(upstream.status, { "content-type": "application/json" }).end(result);
        } catch {
          res.writeHead(503).end();
        }
      });
      dataUrl = `http://127.0.0.1:${await listen(proxy)}`;
    }
    game = createGameServer(
      await readGameProfile("/home/zdev/Downloads/muserver 97d+99i/Data", options.profileEnvironment),
      `http://127.0.0.1:${authPort}`,
      secret,
      "AudioTest",
      {
        url: dataUrl,
        world,
        commandSyntax: options.commandSyntax,
        moveSystem: options.moveSystem,
        ...options.gameOptions,
      },
    );
    await game.ready;
    const gamePort = await listen(game.server);
    cs = createConnectServer([{ code: 0, host: "127.0.0.1", port: gamePort, load: 0, online: true }]);
    return {
      db,
      get world() {
        return world;
      },
      async restartGame(next: World) {
        await game!.close();
        world = next;
        game = createGameServer(
          await readGameProfile("/home/zdev/Downloads/muserver 97d+99i/Data", options.profileEnvironment),
          `http://127.0.0.1:${authPort}`,
          secret,
          "AudioTest",
          {
            url: dataUrl,
            world,
            commandSyntax: options.commandSyntax,
            moveSystem: options.moveSystem,
            ...options.gameOptions,
          },
        );
        await game.ready;
        game.server.listen(gamePort, "127.0.0.1");
        await once(game.server, "listening");
      },
      secret,
      dataUrl,
      scrollAttempts,
      spellCostAttempts,
      itemAwardAttempts,
      zenAwardAttempts,
      groundTransferAttempts,
      restRecoveryAttempts,
      potionRecoveryAttempts,
      potionAttempts,
      manaRegenerationAttempts,
      statAllocationAttempts,
      respawnAttempts,
      receivedDamageAttempts,
      combatCostAttempts,
      experienceAttempts,
      moveAttempts,
      commerceAttempts,
      repairAttempts,
      vaultSelectAttempts,
      addStatsAttempts,
      resetAttempts,
      grandResetAttempts,
      pkClearAttempts,
      vaultAttempts,
      vaultMoneyAttempts,
      vaultPasswordAttempts,
      csPort: await listen(cs.server),
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
