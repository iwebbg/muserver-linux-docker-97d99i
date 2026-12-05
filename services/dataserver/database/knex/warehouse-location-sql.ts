/** 97d99i website storageColumn/mapVaults contract: Items is authoritative for
 * MultiVault; ItemsNN at that same index is a snapshot, not another live bank.
 * Validate/reserve every physical blob, index only logical live containers. */
export const warehouseLocationSql = `
    CREATE OR REPLACE FUNCTION mu_runtime.warehouse_item_banks(w public.warehouse)
    RETURNS TABLE(bank_number integer,column_name text,payload bytea,is_snapshot boolean)
    LANGUAGE plpgsql IMMUTABLE STRICT SET search_path=pg_catalog AS $$
    BEGIN
      IF w."MultiVault" NOT BETWEEN 0 AND 10 THEN
        RAISE EXCEPTION 'Unsupported warehouse bank selector' USING ERRCODE='22023'; END IF;
      RETURN QUERY SELECT w."MultiVault",'Items'::text,w."Items",false
      UNION ALL SELECT b.n,b.c,b.p,b.n=w."MultiVault" FROM (VALUES
        (0,'Items00',w."Items00"),(1,'Items01',w."Items01"),(2,'Items02',w."Items02"),
        (3,'Items03',w."Items03"),(4,'Items04',w."Items04"),(5,'Items05',w."Items05"),
        (6,'Items06',w."Items06"),(7,'Items07',w."Items07"),(8,'Items08',w."Items08"),
        (9,'Items09',w."Items09"),(10,'Items10',w."Items10")) b(n,c,p);
    END $$;
    CREATE OR REPLACE FUNCTION mu_runtime.index_warehouse_items(w public.warehouse)
    RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$
    DECLARE b record;
    BEGIN
      FOR b IN SELECT * FROM mu_runtime.warehouse_item_banks(w) LOOP
        IF b.is_snapshot THEN
          INSERT INTO mu_runtime.item_serials(serial)
            SELECT DISTINCT s.serial FROM mu_runtime.item_blob_locations(b.payload,120,w."DbVersion"::integer) s ORDER BY s.serial
            ON CONFLICT (serial) DO NOTHING;
        ELSE
          PERFORM mu_runtime.add_item_locations('warehouse',w."AccountID",w."AccountID",b.bank_number,b.payload,120,w."DbVersion"::integer);
        END IF;
      END LOOP;
    END $$;
    CREATE OR REPLACE FUNCTION mu_runtime.track_warehouse_items() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
    BEGIN
      IF TG_OP<>'INSERT' THEN
        DELETE FROM mu_runtime.item_locations WHERE container='warehouse' AND owner=OLD."AccountID";
      END IF;
      IF TG_OP<>'DELETE' THEN
        PERFORM mu_runtime.index_warehouse_items(NEW::public.warehouse);
      END IF;
      RETURN NULL;
    END $$;
`;
