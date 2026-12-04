import type { Knex } from "knex";

/** Legacy table MEMB_STAT; identifiers and semantics come from legacy-contract.json. */
export async function up(database: Knex): Promise<void> {
  await database.schema.createTable("MEMB_STAT", (table) => {
    table.string("memb___id", 10).notNullable();
    table.specificType("ConnectStat", "smallint").nullable();
    table.string("ServerName", 20).nullable();
    table.string("IP", 15).nullable();
    table.timestamp("ConnectTM", { useTz: false, precision: 0 }).nullable().defaultTo(database.raw("LOCALTIMESTAMP"));
    table
      .timestamp("DisConnectTM", { useTz: false, precision: 0 })
      .nullable()
      .defaultTo(database.raw("LOCALTIMESTAMP"));
    table.primary(["memb___id"], { constraintName: "PK_MEMB_STAT" });
    table.check("?? BETWEEN 0 AND 255", ["ConnectStat"], '"MEMB_STAT_ConnectStat_check"');
  });
}

export async function down(): Promise<never> {
  throw Error("The legacy table MEMB_STAT is forward-only; use an explicit reviewed data migration");
}
