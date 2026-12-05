import type { Knex } from "knex";
import { warehouseLocationSql } from "./warehouse-location-sql.ts";
/** Upgrade original031 installations; fresh031 also uses logical banks so that
 * legitimate legacy active snapshots cannot prevent reaching this migration.
 * Only private metadata changes. All legacy blobs and serial reservations stay. */
export async function up(database: Knex): Promise<void> {
  await database.raw('LOCK TABLE public."Character", public.warehouse IN SHARE ROW EXCLUSIVE MODE');
  await database.raw(warehouseLocationSql);
  await database.raw(`
    DELETE FROM mu_runtime.item_locations WHERE container='warehouse';
    DO $$ DECLARE w public.warehouse;
    BEGIN
      FOR w IN SELECT * FROM public.warehouse ORDER BY "AccountID" LOOP
        PERFORM mu_runtime.index_warehouse_items(w);
      END LOOP;
    END $$;
    SET CONSTRAINTS mu_runtime.item_location_serial_unique IMMEDIATE;
    SET CONSTRAINTS mu_runtime.item_location_serial_unique DEFERRED;
    ALTER TABLE mu_runtime.item_locations DROP CONSTRAINT item_location_bounds;
    ALTER TABLE mu_runtime.item_locations ADD CONSTRAINT item_location_bounds CHECK (
      (container='Character' AND bank=-1 AND slot BETWEEN 0 AND 75) OR
      (container='warehouse' AND bank BETWEEN 0 AND 10 AND slot BETWEEN 0 AND 119));
    DROP TRIGGER track_warehouse_items ON public.warehouse;
    CREATE TRIGGER track_warehouse_items AFTER INSERT OR DELETE OR UPDATE OF "AccountID","Items","Items00","Items01","Items02","Items03","Items04","Items05","Items06","Items07","Items08","Items09","Items10","DbVersion","MultiVault"
      ON public.warehouse FOR EACH ROW EXECUTE FUNCTION mu_runtime.track_warehouse_items();
  `);
}
export async function down(): Promise<never> {
  throw Error("Logical warehouse locations are forward-only");
}
