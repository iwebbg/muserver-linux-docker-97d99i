import type { Knex } from "knex";
export async function up(db: Knex) {
  await db.raw(`
ALTER TABLE mu_runtime.ground_items ALTER COLUMN item DROP NOT NULL;
ALTER TABLE mu_runtime.ground_items ADD COLUMN money integer;
ALTER TABLE mu_runtime.ground_items ADD CONSTRAINT ground_payload CHECK(
 (item IS NOT NULL AND money IS NULL) OR
 (item IS NULL AND money IS NOT NULL AND money BETWEEN 1 AND 2147483647 AND owner_account IS NULL));
CREATE TABLE mu_runtime.ground_rewards (
 source_id integer PRIMARY KEY CHECK(source_id BETWEEN 0 AND 4799),owner_id uuid NOT NULL,
 generation integer NOT NULL CHECK(generation BETWEEN 1 AND 2147483647),request uuid NOT NULL,
 digest bytea NOT NULL CHECK(octet_length(digest)=32),result jsonb NOT NULL);
`);
}
export async function down(): Promise<never> {
  throw Error("Ground Zen ownership is forward-only");
}
