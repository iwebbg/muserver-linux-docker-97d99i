import type { Knex } from "knex";
/** Track valid nonzero item10 serials across every durable container. Deferred
 * uniqueness permits source/destination writes in either order in one transaction.
 * Existing clones stop migration; no item bytes are repaired or discarded. */
export async function up(database: Knex): Promise<void> {
  await database.raw('LOCK TABLE public."Character", public.warehouse IN SHARE ROW EXCLUSIVE MODE');
  await database.raw(`
    CREATE TABLE mu_runtime.item_locations (
      container text NOT NULL CHECK (container IN ('Character','warehouse')),
      owner varchar(50) NOT NULL,
      account_id varchar(10) NOT NULL,
      bank smallint NOT NULL,
      slot smallint NOT NULL,
      serial bigint NOT NULL REFERENCES mu_runtime.item_serials(serial),
      PRIMARY KEY (container,owner,bank,slot),
      CONSTRAINT item_location_bounds CHECK (
        (container='Character' AND bank=-1 AND slot BETWEEN 0 AND 75) OR
        (container='warehouse' AND bank BETWEEN 0 AND 11 AND slot BETWEEN 0 AND 119)),
      CONSTRAINT item_location_serial_unique UNIQUE (serial) DEFERRABLE INITIALLY DEFERRED
    );
    CREATE INDEX item_locations_account ON mu_runtime.item_locations(account_id);
    CREATE FUNCTION mu_runtime.item_blob_locations(payload bytea, slots integer, version integer)
    RETURNS TABLE(slot smallint,serial bigint) LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$
    DECLARE at integer; number bigint;
    BEGIN
      IF payload IS NULL OR octet_length(payload)=0 THEN RETURN; END IF;
      IF slots NOT IN (76,120) OR octet_length(payload)<>slots*10 THEN
        RAISE EXCEPTION 'Unsupported legacy item blob size' USING ERRCODE='22023'; END IF;
      IF payload=decode(repeat('ff',slots*10),'hex') THEN RETURN; END IF;
      IF version IS DISTINCT FROM 1 THEN
        RAISE EXCEPTION 'Convert legacy item encoding before location tracking' USING ERRCODE='22023'; END IF;
      FOR at IN 0..slots-1 LOOP
        IF get_byte(payload,at*10)=255 AND (get_byte(payload,at*10+7)&128)<>0 THEN CONTINUE; END IF;
        number:=get_byte(payload,at*10+3)::bigint*16777216 + get_byte(payload,at*10+4)::bigint*65536 + get_byte(payload,at*10+5)::bigint*256 + get_byte(payload,at*10+6);
        IF number>0 AND number<4294967295 THEN slot:=at; serial:=number; RETURN NEXT; END IF;
      END LOOP;
    END $$;
    CREATE FUNCTION mu_runtime.add_item_locations(kind text, name text, account text, bank_number integer, payload bytea, slots integer, version integer)
    RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$
    BEGIN
      INSERT INTO mu_runtime.item_serials(serial)
        SELECT DISTINCT s.serial FROM mu_runtime.item_blob_locations(payload,slots,version) s ORDER BY s.serial
        ON CONFLICT (serial) DO NOTHING;
      INSERT INTO mu_runtime.item_locations(container,owner,account_id,bank,slot,serial)
        SELECT kind,name,account,bank_number,s.slot,s.serial FROM mu_runtime.item_blob_locations(payload,slots,version) s;
    END $$;
    CREATE FUNCTION mu_runtime.track_character_items() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
    BEGIN
      IF TG_OP<>'INSERT' THEN
        DELETE FROM mu_runtime.item_locations WHERE container='Character' AND owner=OLD."Name";
      END IF;
      IF TG_OP<>'DELETE' THEN
        PERFORM mu_runtime.add_item_locations('Character',NEW."Name",NEW."AccountID",-1,NEW."Inventory",76,NEW."DbVersion"::integer);
      END IF;
      RETURN NULL;
    END $$;
    CREATE FUNCTION mu_runtime.track_warehouse_items() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
    DECLARE bank_number integer; payload bytea;
    BEGIN
      IF TG_OP<>'INSERT' THEN
        DELETE FROM mu_runtime.item_locations WHERE container='warehouse' AND owner=OLD."AccountID";
      END IF;
      IF TG_OP<>'DELETE' THEN
        FOR bank_number,payload IN SELECT * FROM (VALUES
          (0,NEW."Items"),(1,NEW."Items00"),(2,NEW."Items01"),(3,NEW."Items02"),
          (4,NEW."Items03"),(5,NEW."Items04"),(6,NEW."Items05"),(7,NEW."Items06"),
          (8,NEW."Items07"),(9,NEW."Items08"),(10,NEW."Items09"),(11,NEW."Items10")) b(n,p) LOOP
          PERFORM mu_runtime.add_item_locations('warehouse',NEW."AccountID",NEW."AccountID",bank_number,payload,120,NEW."DbVersion"::integer);
        END LOOP;
      END IF;
      RETURN NULL;
    END $$;
    DO $$ DECLARE c record; w record; b record;
    BEGIN
      FOR c IN SELECT "Name","AccountID","Inventory","DbVersion" FROM public."Character" ORDER BY "Name" LOOP
        PERFORM mu_runtime.add_item_locations('Character',c."Name",c."AccountID",-1,c."Inventory",76,c."DbVersion"::integer);
      END LOOP;
      FOR w IN SELECT * FROM public.warehouse ORDER BY "AccountID" LOOP
        FOR b IN SELECT * FROM (VALUES
          (0,w."Items"),(1,w."Items00"),(2,w."Items01"),(3,w."Items02"),(4,w."Items03"),
          (5,w."Items04"),(6,w."Items05"),(7,w."Items06"),(8,w."Items07"),(9,w."Items08"),
          (10,w."Items09"),(11,w."Items10")) banks(n,p) LOOP
          PERFORM mu_runtime.add_item_locations('warehouse',w."AccountID",w."AccountID",b.n,b.p,120,w."DbVersion"::integer);
        END LOOP;
      END LOOP;
    END $$;
    SET CONSTRAINTS mu_runtime.item_location_serial_unique IMMEDIATE;
    SET CONSTRAINTS mu_runtime.item_location_serial_unique DEFERRED;
    CREATE TRIGGER track_character_items AFTER INSERT OR DELETE OR UPDATE OF "Name","AccountID","Inventory","DbVersion"
      ON public."Character" FOR EACH ROW EXECUTE FUNCTION mu_runtime.track_character_items();
    CREATE TRIGGER track_warehouse_items AFTER INSERT OR DELETE OR UPDATE OF "AccountID","Items","Items00","Items01","Items02","Items03","Items04","Items05","Items06","Items07","Items08","Items09","Items10","DbVersion"
      ON public.warehouse FOR EACH ROW EXECUTE FUNCTION mu_runtime.track_warehouse_items();
  `);
}
export async function down(): Promise<never> {
  throw Error("Item location tracking is forward-only");
}
