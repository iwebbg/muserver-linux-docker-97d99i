import type { Knex } from "knex";
export async function up(database: Knex): Promise<void> {
  await database.raw('CREATE UNIQUE INDEX "Character_name_identity_key" ON "Character" (lower("Name" COLLATE "C"))');
  await database.schema.withSchema("mu_runtime").alterTable("session_leases", (table) => {
    table.string("character_name", 50).nullable();
    table.uuid("character_epoch").nullable();
    table.integer("position_revision").notNullable().defaultTo(0);
  });
}
export async function down(): Promise<never> {
  throw Error("Character ownership migration is forward-only");
}
