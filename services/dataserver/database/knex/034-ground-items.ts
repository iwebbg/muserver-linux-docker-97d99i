import type { Knex } from "knex";
/** Durable ground is a physical item location. Never rewrite public blobs or
 * release permanent serial reservations when a ground item expires. */
export async function up(db: Knex): Promise<void> {
  await db.raw(`
    ALTER TABLE mu_runtime.item_locations DROP CONSTRAINT item_locations_container_check;
    ALTER TABLE mu_runtime.item_locations ADD CONSTRAINT item_locations_container_check CHECK(container IN ('Character','warehouse','ground'));
    ALTER TABLE mu_runtime.item_locations DROP CONSTRAINT item_location_bounds;
    ALTER TABLE mu_runtime.item_locations ADD CONSTRAINT item_location_bounds CHECK(
      (container='Character' AND bank=-1 AND slot BETWEEN 0 AND 75) OR
      (container='warehouse' AND bank BETWEEN 0 AND 10 AND slot BETWEEN 0 AND 119) OR
      (container='ground' AND bank BETWEEN 0 AND 16 AND slot BETWEEN 0 AND 299));
    CREATE TABLE mu_runtime.ground_world (
      singleton integer PRIMARY KEY CHECK(singleton=0), owner_id uuid NOT NULL,
      revision integer NOT NULL DEFAULT 0 CHECK(revision>=0), cursors jsonb NOT NULL DEFAULT '{}'::jsonb);
    CREATE TABLE mu_runtime.ground_items (
      ground_id uuid PRIMARY KEY,map_id smallint NOT NULL CHECK(map_id BETWEEN 0 AND 16),
      slot smallint NOT NULL CHECK(slot BETWEEN 0 AND 299),x smallint NOT NULL CHECK(x BETWEEN 0 AND 255),y smallint NOT NULL CHECK(y BETWEEN 0 AND 255),
      item bytea NOT NULL CHECK(octet_length(item)=10),created_account varchar(10) NOT NULL,
      owner_account varchar(10),owner_name varchar(10),loot_until timestamptz NOT NULL,expires_at timestamptz NOT NULL,
      UNIQUE(map_id,slot),CHECK(NOT(get_byte(item,0)=255 AND (get_byte(item,7)&128)<>0)),
      CHECK((owner_account IS NULL)=(owner_name IS NULL)));
    CREATE INDEX ground_expiry ON mu_runtime.ground_items(expires_at);
    CREATE FUNCTION mu_runtime.track_ground_item() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
    DECLARE number bigint;
    BEGIN
      IF TG_OP<>'INSERT' THEN DELETE FROM mu_runtime.item_locations WHERE container='ground' AND owner=OLD.ground_id::text;END IF;
      IF TG_OP<>'DELETE' THEN
        number:=get_byte(NEW.item,3)::bigint*16777216+get_byte(NEW.item,4)::bigint*65536+get_byte(NEW.item,5)::bigint*256+get_byte(NEW.item,6);
        IF number>0 AND number<4294967295 THEN
          INSERT INTO mu_runtime.item_serials(serial) VALUES(number) ON CONFLICT(serial) DO NOTHING;
          INSERT INTO mu_runtime.item_locations(container,owner,account_id,bank,slot,serial)
            VALUES('ground',NEW.ground_id::text,NEW.created_account,NEW.map_id,NEW.slot,number);
        END IF;
      END IF;RETURN NULL;
    END $$;
    CREATE TRIGGER track_ground_item AFTER INSERT OR DELETE OR UPDATE ON mu_runtime.ground_items
      FOR EACH ROW EXECUTE FUNCTION mu_runtime.track_ground_item();
  `);
}
export async function down(): Promise<never> {
  throw Error("Ground item ownership is forward-only");
}
