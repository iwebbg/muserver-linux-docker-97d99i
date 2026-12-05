import type { Knex } from "knex";
import { randomUUID, createHash } from "node:crypto";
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
    item: row.item.toString("hex"),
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
  async transfer(
    input: GroundRequest & { kind: "drop" | "pickup"; slot: number; key?: string },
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
      (input.kind === "pickup" && !uuid(input.key))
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
      const world = await this.world(trx, input.owner);
      if (selected.item_operation_id === input.request) {
        const cached = selected.item_operation_result;
        if (
          !Buffer.isBuffer(selected.item_operation_hash) ||
          !selected.item_operation_hash.equals(digest) ||
          cached?.Inventory !== hero.Inventory.toString("hex")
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
                (row.owner_account === input.account && row.owner_name === input.name);
            if (allowed) {
              try {
                const delta = pickupGroundItem(hero.Inventory, this.catalog!, row.item);
                Inventory = delta.Inventory;
                slot = delta.slot;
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
        slot,
        ground,
        revision: selected.inventory_revision + (ok ? 1 : 0),
        worldRevision: world.revision + (ok ? 1 : 0),
      };
      if (ok) {
        await trx("Character")
          .where({ AccountID: input.account, Name: input.name })
          .update({ Inventory: Buffer.from(Inventory, "hex") });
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
