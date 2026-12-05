import type { Knex } from "knex";
/** Fence PIN grants/receipts across selector changes, including change-and-back
 * and warehouse recreation. No lease update from the warehouse trigger: retain
 * the runtime lease -> Character -> warehouse lock order. */
export async function up(database: Knex): Promise<void> {
  await database.raw("LOCK TABLE public.warehouse IN SHARE ROW EXCLUSIVE MODE");
  await database.raw(`
    CREATE TABLE mu_runtime.warehouse_bank_epochs (
      account_id varchar(10) PRIMARY KEY,
      epoch uuid NOT NULL DEFAULT gen_random_uuid()
    );
    INSERT INTO mu_runtime.warehouse_bank_epochs(account_id)
      SELECT lower("AccountID" COLLATE "C") FROM public.warehouse;
    CREATE FUNCTION mu_runtime.track_warehouse_bank_epoch() RETURNS trigger
    LANGUAGE plpgsql SET search_path=pg_catalog AS $$
    BEGIN
      IF TG_OP='UPDATE' AND NEW."MultiVault"=OLD."MultiVault" AND
        lower(NEW."AccountID" COLLATE "C")=lower(OLD."AccountID" COLLATE "C") THEN RETURN NULL; END IF;
      IF TG_OP<>'INSERT' THEN
        DELETE FROM mu_runtime.warehouse_bank_epochs WHERE account_id=lower(OLD."AccountID" COLLATE "C");
      END IF;
      IF TG_OP<>'DELETE' THEN
        INSERT INTO mu_runtime.warehouse_bank_epochs(account_id)
          VALUES(lower(NEW."AccountID" COLLATE "C"));
      END IF;
      RETURN NULL;
    END $$;
    CREATE TRIGGER warehouse_bank_epoch AFTER INSERT OR DELETE OR UPDATE OF "AccountID","MultiVault"
      ON public.warehouse FOR EACH ROW EXECUTE FUNCTION mu_runtime.track_warehouse_bank_epoch();
  `);
}
export async function down(): Promise<never> {
  throw Error("Warehouse bank epochs are forward-only");
}
