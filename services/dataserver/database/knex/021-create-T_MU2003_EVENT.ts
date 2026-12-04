import type { Knex } from "knex";

/** Legacy table T_MU2003_EVENT; identifiers and semantics come from legacy-contract.json. */
export async function up(database: Knex): Promise<void> {
  await database.schema.createTable("T_MU2003_EVENT", (table) => {
    table.string("AccountID", 50).notNullable();
    table.specificType("EventChips", "smallint").notNullable().defaultTo(database.raw("0"));
    table.integer("MuttoIndex").notNullable().defaultTo(database.raw("-1"));
    table.integer("MuttoNumber").notNullable().defaultTo(database.raw("0"));
    table.specificType("Check_Code", "char(1)").notNullable().defaultTo(database.raw("0"));
    table.primary(["AccountID"], { constraintName: "PK_T_MU2003_EVENT_1" });
  });
}

export async function down(): Promise<never> {
  throw Error("The legacy table T_MU2003_EVENT is forward-only; use an explicit reviewed data migration");
}
