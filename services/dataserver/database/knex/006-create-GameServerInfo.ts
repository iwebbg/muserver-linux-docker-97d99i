import type { Knex } from "knex";

/** Legacy table GameServerInfo; identifiers and semantics come from legacy-contract.json. */
export async function up(database: Knex): Promise<void> {
  await database.schema.createTable("GameServerInfo", (table) => {
    table.integer("Number").notNullable();
    table.integer("ItemCount").nullable();
    table.integer("ZenCount").nullable();
  });
}

export async function down(): Promise<never> {
  throw Error("The legacy table GameServerInfo is forward-only; use an explicit reviewed data migration");
}
