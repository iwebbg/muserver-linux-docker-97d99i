import type { Knex } from "knex";
export async function up(database: Knex): Promise<void> {
  await database.schema.withSchema("mu_runtime").alterTable("session_leases", (table) => {
    table.integer("inventory_revision").notNullable().defaultTo(0);
    table.uuid("item_operation_id").nullable();
    table.binary("item_operation_hash").nullable();
    table.jsonb("item_operation_result").nullable();
    table.check('"inventory_revision" >= 0', [], '"session_inventory_revision_check"');
  });
}
export async function down(): Promise<never> {
  throw Error("Inventory operation migration is forward-only");
}
