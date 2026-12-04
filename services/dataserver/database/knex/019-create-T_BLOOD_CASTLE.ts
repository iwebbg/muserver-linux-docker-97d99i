import type { Knex } from "knex";

/** Legacy table T_BLOOD_CASTLE; identifiers and semantics come from legacy-contract.json. */
export async function up(database: Knex): Promise<void> {
  await database.schema.createTable("T_BLOOD_CASTLE", (table) => {
    table.string("AccountID", 10).notNullable();
    table.integer("StoneCount").notNullable().defaultTo(database.raw("0"));
    table.integer("Check_Code").notNullable().defaultTo(database.raw("0"));
    table.primary(["AccountID"], { constraintName: "PK_T_BLOOD_CASTLE" });
  });
}

export async function down(): Promise<never> {
  throw Error("The legacy table T_BLOOD_CASTLE is forward-only; use an explicit reviewed data migration");
}
