import type { Knex } from "knex";
/** Read-only preflight, usable before031 exists. Never returns raw item blobs.
 * One repeatable snapshot covers every inventory and all12 warehouse banks.
 * Counts are complete; examples are capped to keep operator output bounded. */
export async function auditItemLocations(database: Knex) {
  return database.transaction(
    async (trx) => {
      const result = await trx.raw(`
      WITH containers AS MATERIALIZED (
        SELECT 'Character'::text AS container,c."Name"::text AS owner,c."AccountID"::text AS account,
          'Inventory'::text AS column_name,c."Inventory" AS payload,76 AS slots,c."DbVersion" AS version
          FROM public."Character" c
        UNION ALL
        SELECT 'warehouse',w."AccountID",w."AccountID",b.column_name,b.payload,120,w."DbVersion"
          FROM public.warehouse w CROSS JOIN LATERAL (VALUES
            ('Items',w."Items"),('Items00',w."Items00"),('Items01',w."Items01"),('Items02',w."Items02"),
            ('Items03',w."Items03"),('Items04',w."Items04"),('Items05',w."Items05"),('Items06',w."Items06"),
            ('Items07',w."Items07"),('Items08',w."Items08"),('Items09',w."Items09"),('Items10',w."Items10")) b(column_name,payload)
      ), classified AS MATERIALIZED (
        SELECT *,CASE
          WHEN payload IS NULL OR octet_length(payload)=0 THEN NULL
          WHEN octet_length(payload)<>slots*10 THEN 'unsupported_size'
          WHEN version IS DISTINCT FROM 1 AND payload<>decode(repeat('ff',slots*10),'hex') THEN 'unsupported_encoding'
          ELSE NULL END AS problem FROM containers
      ), valid AS MATERIALIZED (
        SELECT * FROM classified WHERE problem IS NULL AND payload IS NOT NULL AND octet_length(payload)>0
      ), locations AS MATERIALIZED (
        SELECT container,owner,account,column_name,i AS slot,
          get_byte(payload,i*10+3)::bigint*16777216 + get_byte(payload,i*10+4)::bigint*65536 +
          get_byte(payload,i*10+5)::bigint*256 + get_byte(payload,i*10+6) AS serial
          FROM valid CROSS JOIN LATERAL generate_series(0,slots-1) i
          WHERE NOT (get_byte(payload,i*10)=255 AND (get_byte(payload,i*10+7)&128)<>0)
      ), numbered AS MATERIALIZED (
        SELECT * FROM locations WHERE serial BETWEEN 1 AND 4294967294
      ), duplicates AS MATERIALIZED (
        SELECT serial,count(*) AS copies FROM numbered GROUP BY serial HAVING count(*)>1
      ) SELECT
        (SELECT count(*)::text FROM containers) AS containers,
        (SELECT count(*)::text FROM numbered) AS locations,
        (SELECT count(*)::text FROM duplicates) AS duplicate_serials,
        (SELECT count(*)::text FROM classified WHERE problem IS NOT NULL) AS invalid_containers,
        coalesce((SELECT jsonb_agg(to_jsonb(d)) FROM (SELECT serial::text,copies::text FROM duplicates ORDER BY duplicates.serial LIMIT 20) d),'[]'::jsonb) AS duplicates,
        coalesce((SELECT jsonb_agg(to_jsonb(l)) FROM (
          SELECT container,owner,account,column_name,slot,serial::text FROM numbered
          WHERE serial IN (SELECT serial FROM duplicates ORDER BY serial LIMIT 20)
          ORDER BY serial,container,owner,column_name,slot LIMIT 20) l),'[]'::jsonb) AS duplicate_locations,
        coalesce((SELECT jsonb_agg(to_jsonb(c)) FROM (
          SELECT container,owner,account,column_name,problem FROM classified WHERE problem IS NOT NULL
          ORDER BY container,owner,column_name LIMIT 20) c),'[]'::jsonb) AS invalid_examples
    `);
      const row = result.rows[0];
      return { ...row, ok: row.duplicate_serials === "0" && row.invalid_containers === "0", exampleLimit: 20 };
    },
    { isolationLevel: "repeatable read", readOnly: true },
  );
}
