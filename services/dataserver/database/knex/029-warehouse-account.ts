import type { Knex } from "knex";
/** One active legacy warehouse row per ASCII case-insensitive canonical account. Existing duplicate rows
 * stop migration without deleting or merging any data. No legacy names change. */
export async function up(database: Knex): Promise<void> {
  await database.raw(
    'CREATE UNIQUE INDEX mu_warehouse_account_unique ON public.warehouse ((lower("AccountID" COLLATE "C")))',
  );
}
export async function down(): Promise<never> {
  throw Error("Warehouse uniqueness is forward-only");
}
