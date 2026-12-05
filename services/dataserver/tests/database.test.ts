import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { once } from "node:events";
import { Client } from "pg";
import { createDatabase } from "../src/database/client.ts";
import { migrateDatabase } from "../src/database/migrations.ts";
import type { Knex } from "knex";
import { initialTableMigrations } from "../database/knex/baseline.ts";
import * as legacyBaseline from "../database/knex/001-legacy.ts";

test(
  "Knex migrations, legacy schema, binary data, transactions and row locks on native PostgreSQL",
  { timeout: 30000 },
  async () => {
    const prefix = resolve(".local/postgres"),
      bin = resolve(prefix, "usr/lib/postgresql/18/bin");
    const temp = await mkdtemp("/tmp/mu-pg-"),
      data = resolve(temp, "data");
    const env = { ...process.env, LD_LIBRARY_PATH: resolve(prefix, "usr/lib/x86_64-linux-gnu") };
    const init = spawnSync(
      resolve(bin, "initdb"),
      [
        "-D",
        data,
        "-L",
        resolve(prefix, "usr/share/postgresql/18"),
        "--auth-local=trust",
        "--auth-host=reject",
        "--encoding=UTF8",
        "--locale=C",
        "-U",
        "mu_test",
      ],
      { env, encoding: "utf8", timeout: 10000 },
    );
    if (init.status !== 0) {
      await rm(temp, { recursive: true, force: true });
      throw Error(init.stderr || init.error?.message || "initdb failed; run bounded setup-db");
    }
    const server = spawn(
      resolve(bin, "postgres"),
      ["-D", data, "-k", temp, "-h", "", "-p", "55432", "-c", "timezone=UTC"],
      { env, stdio: ["ignore", "pipe", "pipe"] },
    );
    let log = "";
    server.stdout.on("data", (d) => {
      log = (log + d).slice(-16000);
    });
    server.stderr.on("data", (d) => {
      log = (log + d).slice(-16000);
    });
    let spawnError: Error | undefined;
    server.on("error", (e) => {
      spawnError = e;
    });
    let client: Client | undefined;
    let database: Knex | undefined;
    try {
      const deadline = Date.now() + 10000;
      while (!client) {
        if (spawnError || server.exitCode !== null) throw Error(spawnError?.message ?? log);
        const candidate = new Client({
          host: temp,
          port: 55432,
          user: "mu_test",
          database: "postgres",
          connectionTimeoutMillis: 500,
        });
        try {
          await candidate.connect();
          client = candidate;
        } catch {
          await candidate.end();
          if (Date.now() > deadline) throw Error(log);
          await new Promise((yes) => setTimeout(yes, 50));
        }
      }
      database = createDatabase({ host: temp, port: 55432, user: "mu_test", database: "postgres" }, 3);
      const first = await migrateDatabase(database);
      assert.deepEqual(first[1], [
        ...initialTableMigrations,
        "025-auth-sessions.ts",
        "026-character-ownership.ts",
        "027-inventory-operations.ts",
        "028-item-serials.ts",
        "029-warehouse-account.ts",
        "030-vault-security.ts",
        "031-item-locations.ts",
        "032-warehouse-logical-locations.ts",
        "033-warehouse-bank-epochs.ts",
        "034-ground-items.ts",
        "035-ground-zen.ts",
      ]);
      const second = await migrateDatabase(database);
      assert.deepEqual(second[1], [], "rerunning migrations must not recreate or erase tables");
      const history = await database.withSchema("mu_runtime").table("knex_migrations").select("name");
      assert.deepEqual(
        history.map((row) => row.name),
        [
          ...initialTableMigrations,
          "025-auth-sessions.ts",
          "026-character-ownership.ts",
          "027-inventory-operations.ts",
          "028-item-serials.ts",
          "029-warehouse-account.ts",
          "030-vault-security.ts",
          "031-item-locations.ts",
          "032-warehouse-logical-locations.ts",
          "033-warehouse-bank-epochs.ts",
          "034-ground-items.ts",
          "035-ground-zen.ts",
        ],
      );
      assert.equal(
        (await database("migrations").count("* as total"))[0]!.total,
        "0",
        "website migration history stays untouched",
      );
      assert.equal((await database.raw("SHOW TIME ZONE")).rows[0].TimeZone, "UTC");
      const contract = JSON.parse(await readFile(new URL("../database/legacy-contract.json", import.meta.url), "utf8"));
      const actual = await client.query(`SELECT table_name,column_name,is_nullable,is_identity,column_default
    FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name,ordinal_position`);
      assert.equal(actual.rowCount, 199);
      for (const table of contract.tables) {
        const rows = actual.rows.filter((row) => row.table_name === table.name);
        assert.deepEqual(
          rows.map((row) => row.column_name),
          table.columns.map((col: { name: string }) => col.name),
        );
        for (const col of table.columns) {
          const row = rows.find((row) => row.column_name === col.name)!;
          assert.equal(row.is_nullable, col.nullable ? "YES" : "NO");
          assert.equal(row.is_identity, col.identity ? "YES" : "NO");
          if (col.default !== null) assert.ok(row.column_default);
        }
        const keys: { rows: { attname: string }[] } = await client.query(
          `SELECT a.attname FROM pg_index i JOIN pg_attribute a
    ON a.attrelid=i.indrelid AND a.attnum=ANY(i.indkey)
    WHERE i.indrelid=$1::regclass AND i.indisprimary ORDER BY array_position(i.indkey,a.attnum)`,
          ['"' + table.name + '"'],
        );
        assert.deepEqual(
          keys.rows.map((row) => row.attname),
          table.primaryKey,
        );
      }
      await client.query(`INSERT INTO "MEMB_INFO" ("memb___id","memb__pwd","memb_name","sno__numb","bloc_code","ctl1_code")
    VALUES ('audio','test','audio','0000000000000','0','0')`);
      const account = await client.query(
        `SELECT "memb_guid","IsVip","VipExpirationTime" FROM "MEMB_INFO" WHERE "memb___id"=$1`,
        ["audio"],
      );
      assert.equal(account.rows[0].IsVip, 0);
      assert.equal(account.rows[0].VipExpirationTime, 0);
      assert.equal(account.rows[0].memb_guid, 1);
      await client.query(`INSERT INTO "warehouse" ("AccountID","Items") VALUES ($1,$2)`, [
        "audio",
        Buffer.alloc(1200, 255),
      ]);
      const items = await client.query(`SELECT "Items","MultiVault" FROM "warehouse" WHERE "AccountID"=$1`, ["audio"]);
      assert.deepEqual(items.rows[0].Items, Buffer.alloc(1200, 255));
      assert.equal(items.rows[0].MultiVault, 1);
      await assert.rejects(client.query(`UPDATE "warehouse" SET "Items"=$1`, [Buffer.alloc(1201)]), { code: "23514" });
      await assert.rejects(client.query(`INSERT INTO "MEMB_STAT" ("memb___id","ConnectStat") VALUES ('audio',256)`), {
        code: "23514",
      });
      // Query builder must retain original identifiers and Buffer values.
      const db = database;
      const binaryItems = Buffer.alloc(1200, 255);
      binaryItems.set([0, 0, 20, 0xaa, 0xbb, 0xcc, 0xdd, 0, 0xaa, 0xaa]);
      await db.transaction(async (trx) => {
        await trx("warehouse").where("AccountID", "audio").update({ Money: 100, Items: binaryItems, DbVersion: 1 });
        await trx("MEMB_CREDITS").insert({ memb___id: "audio", credits: 10 });
      });
      assert.equal((await db("warehouse").where("AccountID", "audio").first("Money"))!.Money, 100);
      assert.deepEqual((await db("warehouse").first("Items"))!.Items, binaryItems);
      await assert.rejects(
        db.transaction(async (trx) => {
          await trx("warehouse").where("AccountID", "audio").update({ Money: 0 });
          await trx("MEMB_CREDITS").where("memb___id", "audio").update({ credits: 999 });
          throw Error("cancel transfer");
        }),
        /cancel transfer/,
      );
      assert.equal((await db("warehouse").first("Money"))!.Money, 100);
      assert.equal((await db("MEMB_CREDITS").first("credits"))!.credits, 10);
      await assert.rejects(
        db.transaction(async (trx) => {
          await trx("warehouse").update({ Money: 0 });
          await trx("warehouse").update({ Items: Buffer.alloc(1201) });
        }),
        { code: "23514" },
      );
      assert.equal((await db("warehouse").first("Money"))!.Money, 100);
      await db.transaction(async (locked) => {
        await locked("MEMB_INFO").where("memb___id", "audio").forUpdate().first();
        await assert.rejects(
          db.transaction(async (competing) => {
            await competing("MEMB_INFO").where("memb___id", "audio").forUpdate().noWait().first();
          }),
          { code: "55P03" },
        );
      });
      // An existing single-baseline database is preserved, including its data/history.
      await client.query("CREATE DATABASE legacy_baseline_test");
      const previous = createDatabase(
        { host: temp, port: 55432, user: "mu_test", database: "legacy_baseline_test" },
        2,
      );
      try {
        await previous.schema.createSchema("mu_runtime");
        await previous.migrate.latest({
          schemaName: "mu_runtime",
          migrationSource: {
            async getMigrations() {
              return ["001-legacy"];
            },
            getMigrationName(name: string) {
              return name;
            },
            async getMigration() {
              return legacyBaseline;
            },
          },
        });
        await previous("MEMB_CREDITS").insert({ memb___id: "keep", credits: 42 });
        assert.deepEqual((await migrateDatabase(previous))[1], [
          "025-auth-sessions.ts",
          "026-character-ownership.ts",
          "027-inventory-operations.ts",
          "028-item-serials.ts",
          "029-warehouse-account.ts",
          "030-vault-security.ts",
          "031-item-locations.ts",
          "032-warehouse-logical-locations.ts",
          "033-warehouse-bank-epochs.ts",
          "034-ground-items.ts",
          "035-ground-zen.ts",
        ]);
        assert.equal((await previous("MEMB_CREDITS").first("credits"))!.credits, 42);
        assert.deepEqual(
          (await previous.withSchema("mu_runtime").table("knex_migrations").select("name")).map((r) => r.name),
          [
            "001-legacy",
            "025-auth-sessions.ts",
            "026-character-ownership.ts",
            "027-inventory-operations.ts",
            "028-item-serials.ts",
            "029-warehouse-account.ts",
            "030-vault-security.ts",
            "031-item-locations.ts",
            "032-warehouse-logical-locations.ts",
            "033-warehouse-bank-epochs.ts",
            "034-ground-items.ts",
            "035-ground-zen.ts",
          ],
        );
        const catalog = `SELECT table_name,column_name,udt_name,character_maximum_length,datetime_precision,
      is_nullable,is_identity,column_default FROM information_schema.columns
      WHERE table_schema='public' ORDER BY table_name,ordinal_position`;
        assert.deepEqual((await db.raw(catalog)).rows, (await previous.raw(catalog)).rows);
        const constraints = `SELECT t.relname AS table_name,c.conname,c.contype,pg_get_constraintdef(c.oid) AS definition
      FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
      WHERE n.nspname='public' ORDER BY t.relname,c.conname`;
        assert.deepEqual((await db.raw(constraints)).rows, (await previous.raw(constraints)).rows);
        const indexes = `SELECT tablename,indexname,indexdef FROM pg_indexes WHERE schemaname='public' ORDER BY tablename,indexname`;
        assert.deepEqual((await db.raw(indexes)).rows, (await previous.raw(indexes)).rows);
      } finally {
        await previous.destroy();
      }
      // A failed migration must roll back both its DDL and its history entry.
      await db.schema.createSchema("mu_failed_migration_test");
      await assert.rejects(
        db.migrate.latest({
          schemaName: "mu_failed_migration_test",
          migrationSource: {
            async getMigrations() {
              return ["broken"];
            },
            getMigrationName(name: string) {
              return name;
            },
            async getMigration() {
              return {
                async up(trx: Knex) {
                  await trx.schema.createTable("failed_migration_probe", (t) => t.integer("value"));
                  throw Error("migration probe failure");
                },
                async down() {
                  throw Error("unused");
                },
              };
            },
          },
        }),
        /migration probe failure/,
      );
      assert.equal(await db.schema.hasTable("failed_migration_probe"), false);
      assert.equal(
        (await db.withSchema("mu_failed_migration_test").table("knex_migrations").count("* as total"))[0]!.total,
        "0",
      );
    } finally {
      await database?.destroy();
      await client?.end();
      if (server.exitCode === null) {
        const exited = once(server, "exit");
        server.kill("SIGINT");
        const timer = setTimeout(() => server.kill("SIGKILL"), 3000);
        try {
          await exited;
        } finally {
          clearTimeout(timer);
        }
      }
      await rm(temp, { recursive: true, force: true });
    }
  },
);
