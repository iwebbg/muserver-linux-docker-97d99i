import type { Knex } from "knex";

/** Legacy table IP_INFO; identifiers and semantics come from legacy-contract.json. */
export async function up(database: Knex): Promise<void> {
  await database.schema.createTable("IP_INFO", (table) => {
    table.specificType("ip_address", "char(10)").nullable();
    table.specificType("jongyang_guid", "char(15)").nullable();
  });
}

export async function down(): Promise<never> {
  throw Error("The legacy table IP_INFO is forward-only; use an explicit reviewed data migration");
}
