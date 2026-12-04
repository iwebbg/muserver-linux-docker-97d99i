import type { Knex } from "knex";
import { readFile } from "node:fs/promises";

export async function up(database: Knex): Promise<void> {
  // The Knex migrator owns BEGIN/COMMIT and the migration-history write.
  // Do not add transaction delimiters to the generated SQL payload.
  await database.raw(await readFile(new URL("../migrations/001-legacy.sql", import.meta.url), "utf8"));
}

export async function down(): Promise<never> {
  throw Error("The legacy baseline is forward-only; rollback must not drop game or website tables");
}
