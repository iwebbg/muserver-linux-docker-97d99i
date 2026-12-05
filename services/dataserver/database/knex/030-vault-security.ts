import type { Knex } from "knex";
export async function up(database: Knex): Promise<void> {
  await database.schema
    .withSchema("mu_runtime")
    .alterTable("session_leases", (table) => table.binary("vault_authorization").nullable());
  await database.schema.withSchema("mu_runtime").createTable("vault_security", (table) => {
    table.string("account_id", 10).primary().references("memb___id").inTable("public.MEMB_INFO").onDelete("CASCADE");
    table.integer("failures").notNullable().defaultTo(0);
    table.check('"failures" BETWEEN 0 AND 4');
    table.timestamp("blocked_until", { useTz: true }).nullable();
    table.uuid("last_request").nullable();
    table.binary("last_hash").nullable();
    table.jsonb("last_result").nullable();
  });
}
export async function down(): Promise<never> {
  throw Error("Vault security migration is forward-only");
}
