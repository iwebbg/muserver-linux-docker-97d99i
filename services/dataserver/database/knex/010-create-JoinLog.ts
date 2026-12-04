import type { Knex } from "knex";

/** Legacy table JoinLog; identifiers and semantics come from legacy-contract.json. */
export async function up(database: Knex): Promise<void> {
  await database.schema.createTable("JoinLog", (table) => {
    table.specificType("servername", "char(10)").nullable();
    table.specificType("id", "char(10)").nullable();
    table.specificType("state", "char(10)").nullable();
    table.specificType("ip", "char(10)").nullable();
    table.specificType("sdatetime", "char(10)").nullable();
    table.specificType("edatetime", "char(10)").nullable();
  });
}

export async function down(): Promise<never> {
  throw Error("The legacy table JoinLog is forward-only; use an explicit reviewed data migration");
}
