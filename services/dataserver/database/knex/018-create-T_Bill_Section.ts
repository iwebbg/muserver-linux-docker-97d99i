import type { Knex } from "knex";

/** Legacy table T_Bill_Section; identifiers and semantics come from legacy-contract.json. */
export async function up(database: Knex): Promise<void> {
  await database.schema.createTable("T_Bill_Section", (table) => {
    table.specificType("Bill_Start_Date", "char(10)").nullable();
    table.specificType("Bill_End_Date", "char(10)").nullable();
  });
}

export async function down(): Promise<never> {
  throw Error("The legacy table T_Bill_Section is forward-only; use an explicit reviewed data migration");
}
