import type { Knex } from "knex";

/** Legacy table VI_CURR_INFO; identifiers and semantics come from legacy-contract.json. */
export async function up(database: Knex): Promise<void> {
  await database.schema.createTable("VI_CURR_INFO", (table) => {
    table.string("ends_days", 8).nullable();
    table.string("chek_code", 1).notNullable();
    table.integer("used_time").nullable();
    table.string("memb___id", 10).notNullable();
    table.string("memb_name", 10).notNullable();
    table.integer("memb_guid").notNullable();
    table.string("sno__numb", 13).notNullable();
    table.integer("Bill_Section").nullable();
    table.integer("Bill_Value").nullable();
    table.integer("Bill_Hour").nullable();
    table.integer("Surplus_Point").nullable();
    table.timestamp("Surplus_Minute", { useTz: false, precision: 3 }).nullable();
    table.integer("Increase_Days").nullable();
    table.primary(["memb___id"], { constraintName: "PK_VI_CURR_INFO" });
  });
}

export async function down(): Promise<never> {
  throw Error("The legacy table VI_CURR_INFO is forward-only; use an explicit reviewed data migration");
}
