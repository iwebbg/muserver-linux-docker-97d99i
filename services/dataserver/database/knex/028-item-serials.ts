import type { Knex } from "knex";
/** Private mint ledger. Existing public identifiers/types are unchanged.
 * All future creators (including the website adapter) must use this allocator. */
export async function up(database: Knex): Promise<void> {
  await database.raw('LOCK TABLE public."Character", public.warehouse, public."GameServerInfo" IN SHARE MODE');
  await database.schema.withSchema("mu_runtime").createTable("item_serials", (table) => {
    table.bigInteger("serial").primary();
    table.uuid("operation_id").nullable().unique();
    table.timestamp("reserved_at", { useTz: true }).notNullable().defaultTo(database.fn.now());
    table.check('"serial" BETWEEN 1 AND 4294967294', [], '"item_serial_range_check"');
  });
  await database.raw(`
    CREATE FUNCTION mu_runtime.blob_serials(payload bytea, slots integer)
    RETURNS TABLE(serial bigint) LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog AS $$
    DECLARE at integer; number bigint;
    BEGIN
      IF payload IS NULL OR octet_length(payload) = 0 THEN RETURN; END IF;
      IF octet_length(payload) <> slots * 10 THEN
        RAISE EXCEPTION 'Unsupported legacy item blob size' USING ERRCODE = '22023';
      END IF;
      FOR at IN 0..slots-1 LOOP
        IF get_byte(payload, at*10) = 255 AND (get_byte(payload, at*10+7) & 128) <> 0 THEN CONTINUE; END IF;
        number := get_byte(payload, at*10+3)::bigint * 16777216 + get_byte(payload, at*10+4)::bigint * 65536 + get_byte(payload, at*10+5)::bigint * 256 + get_byte(payload, at*10+6);
        IF number > 0 AND number < 4294967295 THEN serial := number; RETURN NEXT; END IF;
      END LOOP;
    END $$;
    CREATE SEQUENCE mu_runtime.item_serial_sequence AS bigint MINVALUE 1 MAXVALUE 2147483647 NO CYCLE CACHE 1;
  `);
  // Old encodings must be explicitly converted before importing their serials.
  await database.raw(`DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM public."GameServerInfo" WHERE "ItemCount" < 0) THEN
      RAISE EXCEPTION 'Reconcile negative legacy item counter before serial migration'; END IF;
    IF EXISTS (SELECT 1 FROM public."Character" c WHERE c."DbVersion" IS DISTINCT FROM 1 AND c."Inventory" IS NOT NULL AND octet_length(c."Inventory")>0 AND c."Inventory"<>decode(repeat('ff',octet_length(c."Inventory")),'hex')) THEN
      RAISE EXCEPTION 'Convert Character item encoding before serial migration'; END IF;
    IF EXISTS (SELECT 1 FROM public.warehouse w CROSS JOIN LATERAL (VALUES (w."Items"),(w."Items00"),(w."Items01"),(w."Items02"),(w."Items03"),(w."Items04"),(w."Items05"),(w."Items06"),(w."Items07"),(w."Items08"),(w."Items09"),(w."Items10")) b(payload)
      WHERE w."DbVersion" IS DISTINCT FROM 1 AND b.payload IS NOT NULL AND octet_length(b.payload)>0 AND b.payload<>decode(repeat('ff',octet_length(b.payload)),'hex')) THEN
      RAISE EXCEPTION 'Convert warehouse item encoding before serial migration'; END IF;
    END $$;
    INSERT INTO mu_runtime.item_serials(serial)
    SELECT DISTINCT s.serial FROM public."Character" c CROSS JOIN LATERAL mu_runtime.blob_serials(c."Inventory",76) s
    ON CONFLICT DO NOTHING;
    INSERT INTO mu_runtime.item_serials(serial)
    SELECT DISTINCT s.serial FROM public.warehouse w CROSS JOIN LATERAL (VALUES (w."Items"),(w."Items00"),(w."Items01"),(w."Items02"),(w."Items03"),(w."Items04"),(w."Items05"),(w."Items06"),(w."Items07"),(w."Items08"),(w."Items09"),(w."Items10")) b(payload)
    CROSS JOIN LATERAL mu_runtime.blob_serials(b.payload,120) s ON CONFLICT DO NOTHING;
    SELECT setval('mu_runtime.item_serial_sequence', greatest(1,
      coalesce((SELECT max(serial) FROM mu_runtime.item_serials WHERE serial<=2147483647),0),
      coalesce((SELECT max("ItemCount") FROM public."GameServerInfo" WHERE "ItemCount">0),0)),
      EXISTS (SELECT 1 FROM mu_runtime.item_serials WHERE serial<=2147483647) OR EXISTS (SELECT 1 FROM public."GameServerInfo" WHERE "ItemCount">0));
    CREATE FUNCTION mu_runtime.reserve_item_serial(operation uuid DEFAULT gen_random_uuid())
    RETURNS bigint LANGUAGE plpgsql SET search_path = pg_catalog, mu_runtime AS $$
    DECLARE candidate bigint;
    BEGIN
      IF operation IS NULL THEN RAISE EXCEPTION 'Missing serial operation' USING ERRCODE='22004'; END IF;
      LOOP
        candidate := nextval('mu_runtime.item_serial_sequence');
        INSERT INTO mu_runtime.item_serials(serial,operation_id) VALUES(candidate,operation) ON CONFLICT (serial) DO NOTHING;
        IF FOUND THEN RETURN candidate; END IF;
      END LOOP;
    END $$;
    CREATE FUNCTION public."WZ_GetItemSerial"() RETURNS bigint LANGUAGE sql VOLATILE
    SET search_path=pg_catalog AS 'SELECT mu_runtime.reserve_item_serial()';
  `);
}
export async function down(): Promise<never> {
  throw Error("Serial reservations are permanent; migration is forward-only");
}
