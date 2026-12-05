import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { nativePostgres } from "../../../tools/testing/native-postgres.mjs";
import { createDatabase } from "../src/database/client.ts";
import { migrateDatabase } from "../src/database/migrations.ts";
import { testItem } from "./item-fixtures.ts";
const blob = (serial: number, slots = 76, slot = 12) => {
  const bytes = Buffer.alloc(slots * 10, 255);
  testItem(0, serial).copy(bytes, slot * 10);
  return bytes;
};
async function fixture(beforeLocations: boolean | "before032" = false) {
  const pg = await nativePostgres(),
    db = createDatabase(pg.connection, 4);
  try {
    if (beforeLocations) {
      await db.schema.createSchema("mu_runtime");
      const directory = new URL("../database/knex/", import.meta.url),
        names = (await readdir(directory))
          .filter(
            (n) =>
              /^\d{3}-.+\.ts$/.test(n) &&
              n !== "001-legacy.ts" &&
              n < (beforeLocations === "before032" ? "032" : "031"),
          )
          .sort();
      await db.migrate.latest({
        schemaName: "mu_runtime",
        migrationSource: {
          getMigrations: async () => names,
          getMigrationName: (n: string) => n,
          getMigration: async (n: string) => import(new URL(n, directory).href),
        },
      });
    } else await migrateDatabase(db);
    return {
      db,
      close: async () => {
        await db.destroy();
        await pg.close();
      },
    };
  } catch (e) {
    await db.destroy();
    await pg.close();
    throw e;
  }
}
test(
  "location migration refuses legacy clones without changing bytes/history; backfills logical vault banks",
  { timeout: 15000 },
  async () => {
    const f = await fixture(true),
      { db } = f;
    try {
      const inventory = blob(42),
        warehouse: Record<string, unknown> = { AccountID: "Owner", DbVersion: 1, Items: blob(42, 120, 0) };
      for (let i = 0; i < 11; i++) warehouse[`Items${String(i).padStart(2, "0")}`] = blob(100 + i, 120, i);
      await db("Character").insert({ AccountID: "Owner", Name: "OldHero", DbVersion: 1, Inventory: inventory });
      await db("warehouse").insert(warehouse);
      await assert.rejects(migrateDatabase(db), { code: "23505" });
      assert.equal(await db.schema.withSchema("mu_runtime").hasTable("item_locations"), false);
      assert.deepEqual((await db("Character").first()).Inventory, inventory);
      assert.deepEqual((await db("warehouse").first()).Items, warehouse.Items);
      assert.equal(
        (await db.withSchema("mu_runtime").table("knex_migrations").where("name", "031-item-locations.ts")).length,
        0,
      );
      // Explicit reconciliation is confined to this temporary fixture, never automatic.
      warehouse.Items = blob(43, 120, 0);
      await db("warehouse").where("AccountID", "Owner").update({ Items: warehouse.Items });
      await migrateDatabase(db);
      const rows = await db.withSchema("mu_runtime").table("item_locations").orderBy(["container", "bank"]);
      assert.equal(rows.length, 12);
      assert.deepEqual(
        rows.filter((r) => r.container === "warehouse").map((r) => r.bank),
        Array.from({ length: 11 }, (_, i) => i),
      );
      assert.equal(rows[0].owner, "OldHero");
      assert.equal(rows[0].slot, 12);
      assert.deepEqual((await db("Character").first()).Inventory, inventory);
      assert.deepEqual((await db("warehouse").first()).Items10, warehouse.Items10);
      assert.equal(
        (await db.raw("SELECT count(*) FROM information_schema.columns WHERE table_schema='public'")).rows[0].count,
        "199",
      );
    } finally {
      await f.close();
    }
  },
);
test(
  "item10 locations track moves, both transfer write orders, bank switches, rename/delete and permanent reservations",
  { timeout: 15000 },
  async () => {
    const f = await fixture(),
      { db } = f;
    try {
      const item = blob(42),
        empty = Buffer.alloc(760, 255),
        bankEmpty = Buffer.alloc(1200, 255);
      await db("Character").insert({ AccountID: "Owner", Name: "Hero", DbVersion: 1, Inventory: item });
      await db("warehouse").insert({ AccountID: "Owner", DbVersion: 1, Items: bankEmpty });
      const locations = () => db.withSchema("mu_runtime").table("item_locations").orderBy("serial");
      await db("Character")
        .where("Name", "Hero")
        .update({ Inventory: blob(42, 76, 15) });
      assert.equal((await locations())[0].slot, 15);
      await db.transaction(async (trx) => {
        await trx("warehouse")
          .where("AccountID", "Owner")
          .update({ Items: blob(42, 120, 0) });
        await trx("Character").where("Name", "Hero").update({ Inventory: empty });
      });
      assert.equal((await locations())[0].container, "warehouse");
      await db.transaction(async (trx) => {
        await trx("warehouse")
          .where("AccountID", "Owner")
          .update({ Items: bankEmpty, Items10: blob(42, 120, 119) });
      });
      assert.equal((await locations())[0].bank, 10);
      assert.equal((await locations())[0].slot, 119);
      await db.transaction(async (trx) => {
        await trx("warehouse").where("AccountID", "Owner").update({ Items10: bankEmpty });
        await trx("Character").where("Name", "Hero").update({ Inventory: item });
      });
      await db("Character").where("Name", "Hero").update({ Name: "Renamed", AccountID: "Changed" });
      assert.equal((await locations())[0].owner, "Renamed");
      assert.equal((await locations())[0].account_id, "Changed");
      const ctid = (await db.raw("SELECT ctid FROM mu_runtime.item_locations")).rows[0].ctid;
      await db("Character").where("Name", "Renamed").update({ MapPosX: 100, Money: 800 });
      assert.equal(
        (await db.raw("SELECT ctid FROM mu_runtime.item_locations")).rows[0].ctid,
        ctid,
        "Position/money updates do not rebuild item locations",
      );
      await db("Character").where("Name", "Renamed").delete();
      assert.equal((await locations()).length, 0);
      assert.equal((await db.withSchema("mu_runtime").table("item_serials").where("serial", 42)).length, 1);
      await db.raw("SELECT setval('mu_runtime.item_serial_sequence',42,false)");
      assert.equal(Number((await db.raw('SELECT public."WZ_GetItemSerial"() AS serial')).rows[0].serial), 43);
    } finally {
      await f.close();
    }
  },
);
test(
  "concurrent clones and late commit failures roll back blobs, money, locations and new import reservations",
  { timeout: 15000 },
  async () => {
    const f = await fixture(),
      { db } = f;
    try {
      for (const name of ["First", "Second"])
        await db("Character").insert({
          AccountID: "Owner",
          Name: name,
          DbVersion: 1,
          Inventory: Buffer.alloc(760, 255),
          Money: 1000,
        });
      const results = await Promise.allSettled(
        ["First", "Second"].map((name) =>
          db.transaction(async (trx) => {
            await trx("Character")
              .where("Name", name)
              .update({ Inventory: blob(42), Money: 900 });
          }),
        ),
      );
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
      const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
      assert.equal(failed.reason.code, "23505");
      assert.equal((await db("Character").where("Money", 1000)).length, 1);
      const current = (await db.withSchema("mu_runtime").table("item_locations").first()).owner,
        loser = current === "First" ? "Second" : "First",
        copy = blob(42);
      testItem(0, 99).copy(copy, 130);
      await assert.rejects(
        db.transaction(async (trx) => {
          await trx("Character").where("Name", loser).update({ Inventory: copy, Money: 1 });
          assert.equal(
            (await trx.withSchema("mu_runtime").table("item_locations").where("serial", 42)).length,
            2,
            "Uniqueness checks the final transaction state",
          );
        }),
        { code: "23505" },
      );
      assert.equal((await db("Character").where("Name", loser).first()).Money, 1000);
      assert.equal((await db.withSchema("mu_runtime").table("item_serials").where("serial", 99)).length, 0);
      assert.equal((await db.withSchema("mu_runtime").table("item_locations")).length, 1);
    } finally {
      await f.close();
    }
  },
);
test(
  "unknown encodings/sizes refuse, null/empty/sentinel serials remain untracked and high unsigned serials are exact",
  { timeout: 15000 },
  async () => {
    const f = await fixture(),
      { db } = f;
    try {
      await db("Character").insert({ AccountID: "Owner", Name: "Hero", Inventory: null });
      await assert.rejects(
        db("Character")
          .where("Name", "Hero")
          .update({ Inventory: blob(42), DbVersion: 0 }),
        { code: "22023" },
      );
      await assert.rejects(
        db("Character")
          .where("Name", "Hero")
          .update({ Inventory: Buffer.alloc(10), DbVersion: 1 }),
        { code: "22023" },
      );
      for (const serial of [0, 0xffffffff, 0xf2345678])
        await db("Character")
          .where("Name", "Hero")
          .update({ Inventory: blob(serial), DbVersion: 1 });
      const rows = await db.withSchema("mu_runtime").table("item_locations");
      assert.equal(rows.length, 1);
      assert.equal(Number(rows[0].serial), 0xf2345678);
      await db("Character")
        .where("Name", "Hero")
        .update({ Inventory: Buffer.alloc(0) });
      assert.equal((await db.withSchema("mu_runtime").table("item_locations")).length, 0);
    } finally {
      await f.close();
    }
  },
);

test(
  "read-only preflight diagnoses legacy duplicates/encoding before031 and CLI exits2 without migration or repair",
  { timeout: 15000 },
  async () => {
    const f = await fixture(true),
      { db } = f;
    try {
      const { auditItemLocations } = await import("../src/items/audit.ts"),
        { execFile } = await import("node:child_process"),
        { promisify } = await import("node:util");
      await db("Character").insert([
        { AccountID: "Owner", Name: "First", DbVersion: 1, Inventory: blob(42) },
        { AccountID: "Owner", Name: "Second", DbVersion: 1, Inventory: blob(42) },
        { AccountID: "Owner", Name: "BadSize", DbVersion: 1, Inventory: Buffer.alloc(10) },
        { AccountID: "Owner", Name: "OldEncoding", DbVersion: 0, Inventory: blob(43) },
      ]);
      await db("warehouse").insert({ AccountID: "Owner", DbVersion: 1, Items10: blob(42, 120, 119) });
      const before = await db("Character").orderBy("Name"),
        history = await db.withSchema("mu_runtime").table("knex_migrations").count("* as n"),
        report = await auditItemLocations(db);
      assert.equal(report.ok, false);
      assert.equal(report.duplicate_serials, "1");
      assert.equal(report.invalid_containers, "2");
      assert.equal(report.locations, "3");
      assert.equal(report.containers, "16");
      assert.deepEqual(report.duplicates, [{ serial: "42", copies: "3" }]);
      assert.equal(report.duplicate_locations.find((l: any) => l.container === "warehouse").column_name, "Items10");
      assert.deepEqual(report.invalid_examples.map((e: any) => e.problem).sort(), [
        "unsupported_encoding",
        "unsupported_size",
      ]);
      const config = db.client.config.connection as Record<string, any>;
      await assert.rejects(
        promisify(execFile)(
          process.execPath,
          [new URL("../../../tools/development/audit-items.mjs", import.meta.url).pathname],
          {
            env: {
              ...process.env,
              PGHOST: config.host,
              PGPORT: String(config.port),
              PGUSER: config.user,
              PGDATABASE: config.database,
              PGPASSWORD: "unused-local-test",
            },
            timeout: 10000,
          },
        ),
        (error: any) => {
          assert.equal(error.code, 2);
          assert.equal(error.stderr, "");
          assert.deepEqual(JSON.parse(error.stdout), report);
          return true;
        },
      );
      assert.deepEqual(await db("Character").orderBy("Name"), before);
      assert.deepEqual(await db.withSchema("mu_runtime").table("knex_migrations").count("* as n"), history);
      assert.equal(await db.schema.withSchema("mu_runtime").hasTable("item_locations"), false);
      assert.equal((await db.withSchema("mu_runtime").table("item_serials")).length, 0);
    } finally {
      await f.close();
    }
  },
);
test(
  "preflight counts every duplicate but caps examples and clean migrated data passes",
  { timeout: 15000 },
  async () => {
    const f = await fixture(true),
      { db } = f;
    try {
      const { auditItemLocations } = await import("../src/items/audit.ts"),
        bytes = Buffer.alloc(760, 255);
      for (let i = 0; i < 25; i++) testItem(0, 100 + i).copy(bytes, i * 10);
      for (const name of ["First", "Second"])
        await db("Character").insert({ AccountID: "Owner", Name: name, DbVersion: 1, Inventory: bytes });
      const report = await auditItemLocations(db);
      assert.equal(report.duplicate_serials, "25");
      assert.equal(report.locations, "50");
      assert.equal(report.duplicates.length, 20);
      assert.equal(report.duplicate_locations.length, 20);
      await db("Character").where("Name", "Second").delete();
      await migrateDatabase(db);
      const clean = await auditItemLocations(db);
      assert.equal(clean.ok, true);
      assert.equal(clean.duplicate_serials, "0");
      assert.equal(clean.invalid_containers, "0");
      assert.equal(clean.locations, "25");
    } finally {
      await f.close();
    }
  },
);

test(
  "legacy active snapshot aliases migrate byte-exactly and audit counts logical ownership only",
  { timeout: 15000 },
  async () => {
    const f = await fixture(true),
      { db } = f;
    try {
      const { auditItemLocations } = await import("../src/items/audit.ts"),
        active = blob(42, 120, 0),
        stale = blob(43, 120, 0);
      // Website mapVaults/storageColumn: bank1 reads Items, never Items01.
      await db("warehouse").insert({ AccountID: "Owner", DbVersion: 1, MultiVault: 1, Items: active, Items01: active });
      const before = await db("warehouse").first(),
        report = await auditItemLocations(db);
      assert.equal(report.ok, true);
      assert.equal(report.locations, "1");
      assert.equal(report.active_snapshots, "1");
      await migrateDatabase(db);
      assert.deepEqual(await db("warehouse").first(), before);
      let rows = await db.withSchema("mu_runtime").table("item_locations");
      assert.equal(rows.length, 1);
      assert.equal(rows[0].bank, 1);
      assert.equal(Number(rows[0].serial), 42);
      // A stale active snapshot can mention an item now owned by a character.
      await db("Character").insert({ AccountID: "Owner", Name: "SnapshotOwner", DbVersion: 1, Inventory: blob(43) });
      await db("warehouse").where("AccountID", "Owner").update({ Items01: stale });
      assert.equal((await auditItemLocations(db)).ok, true);
      assert.equal((await db.withSchema("mu_runtime").table("item_serials").where("serial", 43)).length, 1);
      await assert.rejects(db("warehouse").where("AccountID", "Owner").update({ Items00: active }), { code: "23505" });
      // Selector-only changes must revalidate the newly inactive snapshot.
      await assert.rejects(db("warehouse").where("AccountID", "Owner").update({ MultiVault: 2 }), { code: "23505" });
      assert.equal((await db("warehouse").first()).MultiVault, 1);
      await db("Character").where("Name", "SnapshotOwner").delete();
      await db("warehouse").where("AccountID", "Owner").update({ MultiVault: 2 });
      rows = await db.withSchema("mu_runtime").table("item_locations").orderBy("serial");
      assert.deepEqual(
        rows.map((r) => [Number(r.serial), r.bank]),
        [
          [42, 2],
          [43, 1],
        ],
      );
      await assert.rejects(db("warehouse").where("AccountID", "Owner").update({ MultiVault: 11 }), { code: "22023" });
    } finally {
      await f.close();
    }
  },
);

test(
  "032 upgrades original031 physical indexes without rewriting public blobs or dropping permanent reservations",
  { timeout: 15000 },
  async () => {
    const f = await fixture("before032"),
      { db } = f;
    try {
      await db("warehouse").insert({
        AccountID: "Owner",
        DbVersion: 1,
        MultiVault: 1,
        Items: blob(42, 120, 0),
        Items00: blob(100, 120, 0),
        Items01: blob(43, 120, 0),
        Items10: blob(110, 120, 0),
      });
      // Reproduce original031's physical numbering and live snapshot row.
      await db.transaction(async (trx) => {
        await trx.withSchema("mu_runtime").table("item_locations").where("container", "warehouse").delete();
        await trx
          .withSchema("mu_runtime")
          .table("item_locations")
          .insert([
            { container: "warehouse", owner: "Owner", account_id: "Owner", bank: 0, slot: 0, serial: 42 },
            { container: "warehouse", owner: "Owner", account_id: "Owner", bank: 1, slot: 0, serial: 100 },
            { container: "warehouse", owner: "Owner", account_id: "Owner", bank: 2, slot: 0, serial: 43 },
            { container: "warehouse", owner: "Owner", account_id: "Owner", bank: 11, slot: 0, serial: 110 },
          ]);
      });
      // Original031 did not include selector-only updates in its trigger.
      await db.raw("DROP TRIGGER track_warehouse_items ON public.warehouse");
      await db.raw(
        'CREATE TRIGGER track_warehouse_items AFTER INSERT OR DELETE OR UPDATE OF "Items" ON public.warehouse FOR EACH ROW EXECUTE FUNCTION mu_runtime.track_warehouse_items()',
      );
      const before = await db("warehouse").first(),
        ledger = await db.withSchema("mu_runtime").table("item_serials").orderBy("serial");
      const applied = await migrateDatabase(db);
      assert.deepEqual(applied[1], [
        "032-warehouse-logical-locations.ts",
        "033-warehouse-bank-epochs.ts",
        "034-ground-items.ts",
        "035-ground-zen.ts",
      ]);
      assert.deepEqual(await db("warehouse").first(), before);
      assert.deepEqual(await db.withSchema("mu_runtime").table("item_serials").orderBy("serial"), ledger);
      const rows = () => db.withSchema("mu_runtime").table("item_locations").orderBy("serial");
      assert.deepEqual(
        (await rows()).map((r) => [Number(r.serial), r.bank]),
        [
          [42, 1],
          [100, 0],
          [110, 10],
        ],
      );
      await db("warehouse").where("AccountID", "Owner").update({ MultiVault: 2 });
      assert.deepEqual(
        (await rows()).map((r) => [Number(r.serial), r.bank]),
        [
          [42, 2],
          [43, 1],
          [100, 0],
          [110, 10],
        ],
      );
      assert.deepEqual((await migrateDatabase(db))[1], []);
    } finally {
      await f.close();
    }
  },
);
