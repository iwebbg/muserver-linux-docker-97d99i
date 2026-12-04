import type { Knex } from "knex";

/** Legacy table USE_TIME; identifiers and semantics come from legacy-contract.json. */
export async function up(database: Knex): Promise<void> {
  await database.schema.createTable("USE_TIME", (table) => {
    table.specificType("use_minute", "char(10)").nullable();
    table.specificType("use_month", "char(10)").nullable();
    table.specificType("use_year", "char(10)").nullable();
    table.specificType("jongyang_guid", "char(10)").nullable();
  });
}

export async function down(): Promise<never> {
  throw Error("The legacy table USE_TIME is forward-only; use an explicit reviewed data migration");
}
