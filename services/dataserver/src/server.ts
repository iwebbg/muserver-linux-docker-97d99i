import { GroundFailure } from "./ground.ts";
import { log } from "./logger.ts";
import { createServer } from "node:http";
import { createHash, timingSafeEqual } from "node:crypto";
import { Characters, DataFailure, type Lease } from "./characters.ts";
export function createDataServer(characters: Characters, secret: string, ready: () => Promise<unknown>) {
  if (secret.length < 32) throw Error("Invalid internal secret");
  const digest = createHash("sha256")
    .update("Bearer " + secret)
    .digest();
  let pending = 0;
  const server = createServer(async (req, res) => {
    const started = performance.now();
    const operation =
      req.url === "/health"
        ? "health"
        : [
              "/characters/list",
              "/characters/create",
              "/characters/select",
              "/characters/save",
              "/characters/leave",
              "/characters/options",
              "/characters/move",
              "/characters/vault",
              "/characters/vault-move",
              "/characters/vault-money",
              "/characters/vault-password",
              "/characters/vault-close",
              "/characters/vault-select",
              "/characters/mana-regeneration",
              "/characters/ground-claim",
              "/characters/ground-expire",
              "/characters/ground-snapshot",
              "/characters/ground-award-zen",
              "/characters/ground-award-items",
              "/characters/ground-transfer",
              "/characters/learn-scroll",
              "/characters/use-potion",
              "/characters/potion-recovery",
              "/characters/rest-recovery",
              "/characters/helper-cost",
              "/characters/life-heal",
              "/characters/wing-wear",
              "/characters/move-charge",
              "/characters/command-charge",
              "/characters/buy-vip",
              "/characters/set-post-ban",
              "/characters/set-char-ban",
              "/characters/set-character-value",
              "/characters/evolve",
              "/characters/reload-shops",
              "/characters/marry",
              "/characters/divorce",
              "/characters/clear-inventory",
              "/characters/reset-skills",
              "/characters/trade-settle",
              "/characters/allocate-stat",
              "/characters/add-stats",
              "/characters/reset",
              "/characters/grand-reset",
              "/characters/pk-clear",
              "/characters/stock",
              "/characters/commerce",
              "/characters/repair",
              "/characters/respawn",
              "/characters/received-damage",
              "/characters/prepare-death",
              "/characters/combat-cost",
              "/characters/spell-cost",
              "/characters/experience",
            ].includes(req.url ?? "")
          ? req.url!.slice(12)
          : "unknown";
    res.once("finish", () => {
      const status = res.statusCode;
      if (operation === "health" && status < 400) return;
      log(status >= 500 ? "error" : status >= 400 ? "warn" : "debug", "request_completed", {
        operation,
        status,
        durationMs: Math.round(performance.now() - started),
      });
    });
    res.setHeader("content-type", "application/json");
    res.setHeader("cache-control", "no-store");
    const reply = (status: number, value: unknown) => {
      res.writeHead(status);
      res.end(JSON.stringify(value));
    };
    if (
      !timingSafeEqual(
        digest,
        createHash("sha256")
          .update(req.headers.authorization ?? "")
          .digest(),
      )
    ) {
      req.resume();
      reply(401, { error: "unauthorized" });
      return;
    }
    if (pending >= 64) {
      req.resume();
      reply(503, { error: "busy" });
      return;
    }
    pending++;
    try {
      if (req.method === "GET" && req.url === "/health") {
        await ready();
        reply(200, { status: "ok" });
        return;
      }
      const operations = {
        list: characters.list.bind(characters),
        create: characters.create.bind(characters),
        select: characters.select.bind(characters),
        save: characters.save.bind(characters),
        leave: characters.leave.bind(characters),
        options: characters.options.bind(characters),
        move: characters.move.bind(characters),
        vault: characters.vault.bind(characters),
        "vault-move": characters.vaultMove.bind(characters),
        "vault-money": characters.vaultMoney.bind(characters),
        "vault-password": characters.vaultPassword.bind(characters),
        "vault-close": characters.vaultClose.bind(characters),
        "vault-select": characters.vaultSelect.bind(characters),
        "mana-regeneration": characters.regenerateMana.bind(characters),
        "ground-claim": characters.groundClaim.bind(characters),
        "ground-expire": characters.groundExpire.bind(characters),
        "ground-snapshot": characters.groundSnapshot.bind(characters),
        "ground-award-items": characters.groundAwardItems.bind(characters),
        "ground-award-zen": characters.groundAwardZen.bind(characters),
        "ground-transfer": characters.groundTransfer.bind(characters),
        "learn-scroll": characters.learnScroll.bind(characters),
        "use-potion": characters.usePotion.bind(characters),
        "potion-recovery": characters.recoverPotion.bind(characters),
        "rest-recovery": characters.restRecovery.bind(characters),
        "helper-cost": characters.helperCost.bind(characters),
        "life-heal": characters.lifeHeal.bind(characters),
        "wing-wear": characters.wingWear.bind(characters),
        "move-charge": characters.moveCharge.bind(characters),
        "command-charge": characters.commandCharge.bind(characters),
        "buy-vip": characters.buyVip.bind(characters),
        "set-post-ban": characters.setPostBan.bind(characters),
        "set-char-ban": characters.setCharBan.bind(characters),
        "set-character-value": characters.setCharacterValue.bind(characters),
        evolve: characters.evolve.bind(characters),
        "reload-shops": characters.reloadShops.bind(characters),
        marry: characters.marry.bind(characters),
        divorce: characters.divorce.bind(characters),
        "clear-inventory": characters.clearInventory.bind(characters),
        "reset-skills": characters.resetSkills.bind(characters),
        "trade-settle": characters.tradeSettle.bind(characters),
        "allocate-stat": characters.allocateStat.bind(characters),
        "add-stats": characters.addStats.bind(characters),
        reset: characters.reset.bind(characters),
        "grand-reset": characters.grandReset.bind(characters),
        "pk-clear": characters.pkClear.bind(characters),
        stock: characters.stock.bind(characters),
        commerce: characters.commerce.bind(characters),
        repair: characters.repair.bind(characters),
        respawn: characters.respawn.bind(characters),
        "received-damage": (input: any) => characters.receivedDamage(input),
        "prepare-death": characters.prepareDeath.bind(characters),
        "spell-cost": characters.spellCost.bind(characters),
        "combat-cost": characters.combatCost.bind(characters),
        experience: characters.experience.bind(characters),
      };
      const operation = req.url?.startsWith("/characters/") ? req.url.slice(12) : "";
      if (req.method !== "POST" || !Object.hasOwn(operations, operation)) {
        req.resume();
        reply(404, { error: "route" });
        return;
      }
      let body = "";
      for await (const chunk of req) {
        body += chunk.toString();
        if (Buffer.byteLength(body) > 4096) {
          reply(413, { error: "body limit" });
          req.destroy();
          return;
        }
      }
      let input: unknown;
      try {
        input = JSON.parse(body);
      } catch {
        reply(400, { error: "invalid JSON" });
        return;
      }
      if (!input || typeof input !== "object") {
        reply(400, { error: "invalid body" });
        return;
      }
      const action = operations[operation as keyof typeof operations] as (input: Lease) => Promise<unknown>;
      const result = await action(input as Lease);
      log(["create", "select", "leave"].includes(operation) ? "info" : "debug", "character_operation", {
        operation,
        account: (input as Lease).account,
        character: (input as { name?: string }).name,
        result: (result as { result?: number }).result,
      });
      reply(200, result);
    } catch (error) {
      if (!res.headersSent)
        reply(error instanceof DataFailure || error instanceof GroundFailure ? error.status : 503, {
          error: "character operation rejected",
        });
      else res.destroy();
    } finally {
      pending--;
    }
  });
  server.requestTimeout = 5000;
  server.headersTimeout = 5000;
  server.keepAliveTimeout = 1000;
  server.maxConnections = 128;
  return {
    server,
    async close() {
      const done = server.listening
        ? new Promise<void>((yes, no) => server.close((e) => (e ? no(e) : yes())))
        : Promise.resolve();
      server.closeAllConnections();
      await done;
    },
  };
}
