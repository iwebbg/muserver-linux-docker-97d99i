import type { Knex } from "knex";

/** Legacy table MEMB_CREDITS; identifiers and semantics come from legacy-contract.json. */
export async function up(database: Knex): Promise<void> {
  await database.schema.createTable("MEMB_CREDITS", (table) => {
    table.string("memb___id", 10).notNullable();
    table.integer("credits").notNullable().defaultTo(database.raw("0"));
    table.primary(["memb___id"], { constraintName: "PK_MEMB_CREDITS" });
  });
}

export async function down(): Promise<never> {
  throw Error("The legacy table MEMB_CREDITS is forward-only; use an explicit reviewed data migration");
}
