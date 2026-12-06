import type { Knex } from "knex";
import { randomUUID, createHash } from "node:crypto";
import { generatedItem } from "./items/generated.ts";
import type { ShopItem } from "./items/catalog.ts";
import type { ItemCatalog } from "./items/catalog.ts";
import type { GroundSettings } from "./config/ground.ts";
import { dropGroundItem, pickupGroundItem } from "./items/ground.ts";
export const uuid = (n: unknown): n is string =>
  typeof n === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(n);
export class GroundFailure extends Error {
  readonly status: number;
  constructor(status: number) {
    super("Ground operation rejected");
    this.status = status;
  }
}
interface GroundRequest {
  account: string;
  owner: string;
  name: string;
  epoch: string;
  request: string;
  revision: number;
  map: number;
  x: number;
  y: number;
  inventoryHash: string;
}
export function groundRecord(row: any) {
  return {
    key: row.ground_id,
    map: row.map_id,
    slot: row.slot,
    x: row.x,
    y: row.y,
    item: row.item?.toString("hex") ?? "cf000000000000800000",
    ...(row.money == null ? {} : { money: row.money }),
    expiresAt: new Date(row.expires_at).getTime(),
  };
}
export class GroundStore {
  private readonly db: Knex;
  private readonly catalog: ItemCatalog | undefined;
  private readonly settings: GroundSettings;
  constructor(db: Knex, catalog: ItemCatalog | undefined, settings: GroundSettings) {
    this.db = db;
    this.catalog = catalog;
    this.settings = settings;
  }
  private async world(trx: Knex.Transaction, owner: string) {
    const row = await trx.withSchema("mu_runtime").table("ground_world").where("singleton", 0).forUpdate().first();
    if (!row || row.owner_id !== owner) throw new GroundFailure(409);
    if (row.revision >= 2147483647) throw new GroundFailure(409);
    return row;
  }
  async claim(input: { owner: string }) {
    if (!uuid(input?.owner)) throw new GroundFailure(400);
    return this.db.transaction(async (trx) => {
      await trx
        .withSchema("mu_runtime")
        .table("ground_world")
        .insert({ singleton: 0, owner_id: input.owner })
        .onConflict("singleton")
        .ignore();
      const world = await trx.withSchema("mu_runtime").table("ground_world").where("singleton", 0).forUpdate().first();
      await trx.withSchema("mu_runtime").table("ground_rewards").whereNot("owner_id", input.owner).delete();
      const expired = await trx
        .withSchema("mu_runtime")
        .table("ground_items")
        .where("expires_at", "<", trx.raw("clock_timestamp()"))
        .delete()
        .returning("ground_id");
      const revision = world.revision + (expired.length ? 1 : 0);
      if (revision >= 2147483647) throw new GroundFailure(409);
      await trx
        .withSchema("mu_runtime")
        .table("ground_world")
        .where("singleton", 0)
        .update({ owner_id: input.owner, revision });
      const rows = await trx.withSchema("mu_runtime").table("ground_items").orderBy(["map_id", "slot"]),
        now = Number((await trx.raw("SELECT extract(epoch from clock_timestamp())*1000 AS now")).rows[0].now);
      return { revision, now, items: rows.map(groundRecord) };
    });
  }
  async snapshot(input: { owner: string }) {
    if (!uuid(input?.owner)) throw new GroundFailure(400);
    return this.db.transaction(async (trx) => {
      const world = await this.world(trx, input.owner),
        rows = await trx.withSchema("mu_runtime").table("ground_items").orderBy(["map_id", "slot"]),
        now = Number((await trx.raw("SELECT extract(epoch from clock_timestamp())*1000 AS now")).rows[0].now);
      return { revision: world.revision, now, items: rows.map(groundRecord) };
    });
  }
  async expire(input: { owner: string }) {
    if (!uuid(input?.owner)) throw new GroundFailure(400);
    return this.db.transaction(async (trx) => {
      const world = await this.world(trx, input.owner),
        rows = await trx
          .withSchema("mu_runtime")
          .table("ground_items")
          .where("expires_at", "<", trx.raw("clock_timestamp()"))
          .delete()
          .returning("*");
      const revision = world.revision + (rows.length ? 1 : 0);
      if (rows.length)
        await trx.withSchema("mu_runtime").table("ground_world").where("singleton", 0).update({ revision });
      return { revision, removed: rows.map(groundRecord) };
    });
  }
  /** Called after lease/Character/(loaded warehouse) locks, on the world queue. */
  async deathState(trx: Knex.Transaction, owner: string, map: number, bytes: Buffer) {
    const world = await this.world(trx, owner),
      rows = await trx.withSchema("mu_runtime").table("ground_items").where("map_id", map).select("slot"),
      occupied: number[] = [],
      droppable: number[] = [];
    for (let slot = 0; slot < 76; slot++) {
      if (bytes[slot * 10] === 255 && bytes[slot * 10 + 7]! & 128) continue;
      occupied.push(slot);
      try {
        dropGroundItem(bytes, this.catalog!, slot);
        droppable.push(slot);
      } catch {}
    }
    return { revision: world.revision, hasSpace: rows.length < 300, occupied, droppable };
  }
  async deathDrop(
    trx: Knex.Transaction,
    input: { owner: string; account: string; name: string; map: number; x: number; y: number },
    bytes: Buffer,
    slot: number,
    revision: number,
  ) {
    const world = await this.world(trx, input.owner);
    if (world.revision !== revision) throw new GroundFailure(409);
    const delta = dropGroundItem(bytes, this.catalog!, slot),
      dropped = await this.insertDrop(trx, input, delta, world);
    if (!dropped) throw new GroundFailure(409);
    await trx
      .withSchema("mu_runtime")
      .table("ground_world")
      .where("singleton", 0)
      .update({ revision: revision + 1, cursors: dropped.cursors });
    return { Inventory: delta.Inventory, ground: dropped.ground };
  }
  private async insertDrop(
    trx: Knex.Transaction,
    input: { account: string; name: string; map: number; x: number; y: number },
    delta: ReturnType<typeof dropGroundItem>,
    world: any,
  ) {
    const used = new Set(
        (await trx.withSchema("mu_runtime").table("ground_items").where("map_id", input.map).select("slot")).map(
          (r) => r.slot,
        ),
      ),
      cursor = Number(world.cursors[String(input.map)] ?? 0);
    let free = -1;
    for (let n = 0; n < 300; n++) {
      const at = (cursor + n) % 300;
      if (!used.has(at)) {
        free = at;
        break;
      }
    }
    if (free < 0) return null;
    const now = (await trx.raw("SELECT clock_timestamp() AS now")).rows[0].now as Date,
      row = {
        ground_id: randomUUID(),
        map_id: input.map,
        slot: free,
        x: input.x,
        y: input.y,
        item: Buffer.from(delta.item, "hex"),
        created_account: input.account,
        owner_account: delta.reserved ? input.account : null,
        owner_name: delta.reserved ? input.name : null,
        loot_until: new Date(now.getTime() + this.settings.lootingTime * 1000),
        expires_at: new Date(now.getTime() + 120000),
      };
    await trx.withSchema("mu_runtime").table("ground_items").insert(row);
    return { ground: groundRecord(row), cursors: { ...world.cursors, [String(input.map)]: (cursor + 1) % 300 } };
  }
  /** Internal world producer only. One latest receipt per bounded monster slot;
   * old generations cannot be replayed after its next death or an owner change. */
  awardZen(input: ZenAward) {
    return this.award(input, false);
  }
  awardItems(input: GroundAward) {
    return this.award(input, true);
  }
  private async award(input: GroundAward, mixed: boolean) {
    const valid = (n: number, max: number) => Number.isInteger(n) && n >= 0 && n <= max;
    if (
      !uuid(input?.owner) ||
      !uuid(input.request) ||
      !valid(input.source, 4799) ||
      !valid(input.generation, 2147483647) ||
      input.generation < 1 ||
      !valid(input.revision, 2147483647) ||
      !Array.isArray(input.drops) ||
      input.drops.length > 16 ||
      input.drops.some(
        (d) =>
          !d ||
          !valid(d.map, 16) ||
          !valid(d.x, 255) ||
          !valid(d.y, 255) ||
          typeof d.allowed !== "boolean" ||
          !("money" in d
            ? valid(d.money, 2147483647) && d.money >= 1 && !("item" in d) && !("looter" in d)
            : mixed && this.validGeneratedDrop(d)),
      )
    )
      throw new GroundFailure(400);
    const digest = createHash("sha256")
      .update(
        JSON.stringify([
          input.owner,
          input.source,
          input.generation,
          input.request,
          input.revision,
          input.drops.map((d) =>
            "money" in d
              ? [d.map, d.x, d.y, d.money, d.allowed]
              : [
                  d.map,
                  d.x,
                  d.y,
                  "item",
                  d.allowed,
                  ...[
                    d.item.definition,
                    d.item.level,
                    d.item.durability,
                    d.item.skill,
                    d.item.luck,
                    d.item.option,
                    d.item.excellent,
                  ],
                  d.looter?.account ?? null,
                  d.looter?.name ?? null,
                ],
          ),
        ]),
      )
      .digest();
    return this.db.transaction(async (trx) => {
      const world = await this.world(trx, input.owner),
        old = await trx.withSchema("mu_runtime").table("ground_rewards").where("source_id", input.source).first();
      if (old) {
        if (old.owner_id !== input.owner || input.generation < old.generation) throw new GroundFailure(409);
        if (input.generation === old.generation) {
          if (old.request !== input.request || !old.digest.equals(digest)) throw new GroundFailure(409);
          return old.result;
        }
      }
      if (world.revision !== input.revision) throw new GroundFailure(409);
      let cursors = { ...world.cursors };
      const results: (ReturnType<typeof groundRecord> | null)[] = [];
      for (const drop of input.drops) {
        let item: Buffer | null = null;
        if (!("money" in drop)) {
          const metadata = this.catalog!.definitions.get(drop.item.definition)!,
            serial = metadata.serial
              ? Number((await trx.raw("SELECT mu_runtime.reserve_item_serial() AS serial")).rows[0].serial)
              : 0;
          item = generatedItem(metadata, drop.item, serial);
        }
        if (!drop.allowed) {
          results.push(null);
          continue;
        }
        const used = new Set(
            (await trx.withSchema("mu_runtime").table("ground_items").where("map_id", drop.map).select("slot")).map(
              (r) => r.slot,
            ),
          ),
          cursor = Number(cursors[String(drop.map)] ?? 0);
        let free = -1;
        for (let n = 0; n < 300; n++) {
          const at = (cursor + n) % 300;
          if (!used.has(at)) {
            free = at;
            break;
          }
        }
        if (free < 0) {
          results.push(null);
          continue;
        }
        const now = (await trx.raw("SELECT clock_timestamp() AS now")).rows[0].now as Date,
          row = {
            ground_id: randomUUID(),
            map_id: drop.map,
            slot: free,
            x: drop.x,
            y: drop.y,
            item,
            money: "money" in drop ? drop.money : null,
            created_account: "money" in drop ? "" : (drop.looter?.account ?? ""),
            owner_account: "money" in drop ? null : (drop.looter?.account ?? null),
            owner_name: "money" in drop ? null : (drop.looter?.name ?? null),
            loot_until: new Date(now.getTime() + ("money" in drop ? 0 : this.settings.lootingTime * 1000)),
            expires_at: new Date(now.getTime() + ("money" in drop ? this.settings.zenDuration * 1000 : 120000)),
          };
        await trx.withSchema("mu_runtime").table("ground_items").insert(row);
        cursors[String(drop.map)] = (cursor + 1) % 300;
        results.push(groundRecord(row));
      }
      const changed = results.some(Boolean),
        reply = { results, revision: world.revision + (changed ? 1 : 0) };
      if (changed)
        await trx
          .withSchema("mu_runtime")
          .table("ground_world")
          .where("singleton", 0)
          .update({ revision: reply.revision, cursors });
      await trx
        .withSchema("mu_runtime")
        .table("ground_rewards")
        .insert({
          source_id: input.source,
          owner_id: input.owner,
          generation: input.generation,
          request: input.request,
          digest,
          result: JSON.stringify(reply),
        })
        .onConflict("source_id")
        .merge();
      return reply;
    });
  }
  private validGeneratedDrop(drop: ItemAwardDrop) {
    if (!drop.item || !this.catalog || !Object.hasOwn(drop, "looter")) return false;
    if (
      drop.looter !== null &&
      (!drop.looter ||
        typeof drop.looter.account !== "string" ||
        typeof drop.looter.name !== "string" ||
        !/^[\x21-\x7e]{1,10}$/.test(drop.looter.account) ||
        !/^[\x21-\x7e]{4,10}$/.test(drop.looter.name))
    )
      return false;
    const metadata = this.catalog.definitions.get(drop.item.definition);
    if (!metadata || [389, 435, 471, 472, 473, 474].includes(metadata.id)) return false;
    try {
      generatedItem(metadata, drop.item, metadata.serial ? 1 : 0);
      return true;
    } catch {
      return false;
    }
  }
  async transfer(
    input: GroundRequest & { kind: "drop" | "pickup"; slot: number; key?: string; partyNames?: string[] },
    lease: (trx: Knex.Transaction) => Promise<any>,
  ) {
    if (
      !this.catalog ||
      !uuid(input.request) ||
      !Number.isSafeInteger(input.revision) ||
      input.revision < 0 ||
      !Number.isInteger(input.map) ||
      input.map < 0 ||
      input.map > 16 ||
      ![input.x, input.y].every((n) => Number.isInteger(n) && n >= 0 && n <= 255) ||
      typeof input.inventoryHash !== "string" ||
      !/^[a-f0-9]{64}$/.test(input.inventoryHash) ||
      !["drop", "pickup"].includes(input.kind) ||
      !Number.isInteger(input.slot) ||
      input.slot < 0 ||
      input.slot >= (input.kind === "drop" ? 76 : 300) ||
      (input.kind === "pickup" && !uuid(input.key)) ||
      (input.partyNames !== undefined &&
        (!Array.isArray(input.partyNames) ||
          input.partyNames.length > 4 ||
          input.partyNames.some((n) => typeof n !== "string" || !/^[\x21-\x7e]{4,10}$/.test(n))))
    )
      throw new GroundFailure(400);
    const digest = createHash("sha256")
      .update(
        JSON.stringify([
          "ground-" + input.kind,
          input.name,
          input.epoch,
          input.revision,
          input.map,
          input.x,
          input.y,
          input.slot,
          input.key ?? null,
          input.inventoryHash,
        ]),
      )
      .digest();
    return this.db.transaction(async (trx) => {
      const selected = await lease(trx);
      if (selected.character_name !== input.name || selected.character_epoch !== input.epoch)
        throw new GroundFailure(403);
      const hero = await trx("Character").where({ AccountID: input.account, Name: input.name }).forUpdate().first();
      if (!hero || hero.DbVersion !== 1 || !Buffer.isBuffer(hero.Inventory) || hero.Inventory.length !== 760)
        throw new GroundFailure(409);
      const world = await this.world(trx, input.owner),
        initialMoney = hero.Money ?? 0;
      if (!Number.isInteger(initialMoney) || initialMoney < 0 || initialMoney > 2000000000)
        throw new GroundFailure(409);
      let Money = initialMoney;
      if (selected.item_operation_id === input.request) {
        const cached = selected.item_operation_result;
        if (
          !Buffer.isBuffer(selected.item_operation_hash) ||
          !selected.item_operation_hash.equals(digest) ||
          cached?.Inventory !== hero.Inventory.toString("hex") ||
          cached?.Money !== initialMoney
        )
          throw new GroundFailure(409);
        return cached;
      }
      if (
        selected.inventory_revision !== input.revision ||
        selected.inventory_revision >= 2147483647 ||
        createHash("sha256").update(hero.Inventory).digest("hex") !== input.inventoryHash
      )
        throw new GroundFailure(409);
      let ok = false,
        reason: string | null = "ground_state",
        Inventory = hero.Inventory.toString("hex"),
        slot = input.slot,
        ground: any = null,
        cursors = world.cursors;
      if (hero.Life > 0 && hero.MapNumber === input.map) {
        if (input.kind === "drop") {
          let delta;
          try {
            delta = dropGroundItem(hero.Inventory, this.catalog!, input.slot);
          } catch (error) {
            reason = (error as Error).message;
          }
          if (delta) {
            const dropped = await this.insertDrop(trx, input, delta, world);
            if (dropped) {
              Inventory = delta.Inventory;
              ground = dropped.ground;
              ok = true;
              reason = null;
              cursors = dropped.cursors;
            } else reason = "ground_full";
          }
        } else {
          const row = await trx
            .withSchema("mu_runtime")
            .table("ground_items")
            .where({ map_id: input.map, slot: input.slot, ground_id: input.key })
            .forUpdate()
            .first();
          if (row && Math.abs(row.x - input.x) <= 2 && Math.abs(row.y - input.y) <= 2) {
            const now = (await trx.raw("SELECT clock_timestamp() AS now")).rows[0].now as Date,
              allowed =
                !row.owner_account ||
                now >= row.loot_until ||
                (row.owner_account === input.account && row.owner_name === input.name) ||
                // MapClass::ItemGive: the owner's party members may take a reserved item early.
                (input.partyNames?.includes(row.owner_name) ?? false);
            if (allowed) {
              try {
                if (row.money != null) {
                  Money = Math.min(2000000000, initialMoney + row.money);
                  slot = 254;
                } else {
                  const delta = pickupGroundItem(hero.Inventory, this.catalog!, row.item);
                  Inventory = delta.Inventory;
                  slot = delta.slot;
                }
                ground = groundRecord(row);
                ok = true;
                reason = null;
              } catch (error) {
                reason = (error as Error).message;
              }
              if (ok)
                await trx.withSchema("mu_runtime").table("ground_items").where("ground_id", row.ground_id).delete();
            } else reason = "loot_reserved";
          }
        }
      }
      const reply = {
        ok,
        reason,
        Inventory,
        Money,
        slot,
        ground,
        revision: selected.inventory_revision + (ok ? 1 : 0),
        worldRevision: world.revision + (ok ? 1 : 0),
      };
      if (ok) {
        await trx("Character")
          .where({ AccountID: input.account, Name: input.name })
          .update({
            ...(Inventory !== hero.Inventory.toString("hex")
              ? { Inventory: Buffer.from(Inventory, "hex") }
              : { Money }),
          });
        await trx
          .withSchema("mu_runtime")
          .table("ground_world")
          .where("singleton", 0)
          .update({ revision: reply.worldRevision, cursors });
      }
      await trx
        .withSchema("mu_runtime")
        .table("session_leases")
        .where("account_id", input.account)
        .update({
          inventory_revision: reply.revision,
          item_operation_id: input.request,
          item_operation_hash: digest,
          item_operation_result: JSON.stringify(reply),
        });
      return reply;
    });
  }
}

export interface ZenAward {
  owner: string;
  source: number;
  generation: number;
  request: string;
  revision: number;
  drops: readonly { map: number; x: number; y: number; money: number; allowed: boolean }[];
}

interface ItemAwardDrop {
  map: number;
  x: number;
  y: number;
  allowed: boolean;
  item: ShopItem;
  looter: { account: string; name: string } | null;
}
export interface GroundAward extends Omit<ZenAward, "drops"> {
  drops: readonly (ZenAward["drops"][number] | ItemAwardDrop)[];
}
