import type { Knex } from "knex";
export async function up(database: Knex): Promise<void> {
  // ASCII account identity matches the client/native JoinServer's supported subset.
  // A conflicting old dataset must fail migration, not silently choose an account.
  await database.raw(
    'CREATE UNIQUE INDEX "MEMB_INFO_login_identity_key" ON "MEMB_INFO" (lower("memb___id" COLLATE "C"))',
  );
  await database.schema.withSchema("mu_runtime").createTable("session_leases", (table) => {
    table.string("account_id", 10).primary().references("memb___id").inTable("public.MEMB_INFO").onDelete("CASCADE");
    table.uuid("owner_id").notNullable();
    table.uuid("connection_id").notNullable();
    table.binary("token_hash").notNullable();
    table.timestamp("expires_at", { useTz: true }).notNullable().index();
    table.unique(["owner_id", "connection_id"]);
    table.check("octet_length(??) = 32", ["token_hash"]);
  });
}
export async function down(): Promise<never> {
  throw Error("Session migration is forward-only");
}
