import type { Knex } from "knex";
import { readdir } from "node:fs/promises";
import { initialTableMigrations } from "../../database/knex/baseline.ts";
const directory = new URL("../../database/knex/", import.meta.url);

export async function migrateDatabase(database: Knex): Promise<[number, string[]]> {
  await database.schema.createSchemaIfNotExists("mu_runtime");
  const hasHistory = await database.schema.withSchema("mu_runtime").hasTable("knex_migrations");
  const oldBaseline =
    hasHistory &&
    Boolean(await database.withSchema("mu_runtime").table("knex_migrations").where("name", "001-legacy").first("name"));
  const initial = new Set<string>(initialTableMigrations);
  const files = (await readdir(directory))
    .filter((name) => /^\d{3}-.+\.ts$/.test(name) && name !== "001-legacy.ts")
    .sort();
  for (const name of initial) if (!files.includes(name)) throw Error("Missing initial table migration: " + name);
  // Already-applied SQL baselines remain valid, without replaying CREATE TABLE.
  // Both histories receive every subsequent migration outside the initial set.
  const names = oldBaseline ? ["001-legacy", ...files.filter((name) => !initial.has(name))] : files;
  const source: Knex.MigrationSource<string> = {
    async getMigrations() {
      return names;
    },
    getMigrationName(name) {
      return name;
    },
    async getMigration(name) {
      if (!names.includes(name)) throw Error("Unknown migration");
      return import(new URL(name === "001-legacy" ? "001-legacy.ts" : name, directory).href);
    },
  };
  return database.migrate.latest({
    migrationSource: source,
    schemaName: "mu_runtime",
    tableName: "knex_migrations",
    disableTransactions: false,
  });
}
