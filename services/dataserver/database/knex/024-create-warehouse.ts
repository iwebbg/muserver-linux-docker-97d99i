import type { Knex } from 'knex';

/** Legacy table warehouse; identifiers and semantics come from legacy-contract.json. */
export async function up(database: Knex): Promise<void> {
  await database.schema.createTable("warehouse", table => {
    table.string("AccountID", 10).notNullable();
    table.binary("Items").nullable();
    table.integer("Money").nullable();
    table.timestamp("EndUseDate", { useTz: false, precision: 0 }).nullable();
    table.specificType("DbVersion", "smallint").nullable();
    table.specificType("pw", "smallint").nullable();
    table.integer("MultiVault").notNullable().defaultTo(database.raw("1"));
    table.binary("Items00").nullable();
    table.binary("Items01").nullable();
    table.binary("Items02").nullable();
    table.binary("Items03").nullable();
    table.binary("Items04").nullable();
    table.binary("Items05").nullable();
    table.binary("Items06").nullable();
    table.binary("Items07").nullable();
    table.binary("Items08").nullable();
    table.binary("Items09").nullable();
    table.binary("Items10").nullable();
    table.check('octet_length(??) <= 1200', ["Items"], "\"warehouse_Items_check\"");
    table.check('?? BETWEEN 0 AND 255', ["DbVersion"], "\"warehouse_DbVersion_check\"");
    table.check('octet_length(??) <= 1200', ["Items00"], "\"warehouse_Items00_check\"");
    table.check('octet_length(??) <= 1200', ["Items01"], "\"warehouse_Items01_check\"");
    table.check('octet_length(??) <= 1200', ["Items02"], "\"warehouse_Items02_check\"");
    table.check('octet_length(??) <= 1200', ["Items03"], "\"warehouse_Items03_check\"");
    table.check('octet_length(??) <= 1200', ["Items04"], "\"warehouse_Items04_check\"");
    table.check('octet_length(??) <= 1200', ["Items05"], "\"warehouse_Items05_check\"");
    table.check('octet_length(??) <= 1200', ["Items06"], "\"warehouse_Items06_check\"");
    table.check('octet_length(??) <= 1200', ["Items07"], "\"warehouse_Items07_check\"");
    table.check('octet_length(??) <= 1200', ["Items08"], "\"warehouse_Items08_check\"");
    table.check('octet_length(??) <= 1200', ["Items09"], "\"warehouse_Items09_check\"");
    table.check('octet_length(??) <= 1200', ["Items10"], "\"warehouse_Items10_check\"");
  });
}

export async function down(): Promise<never> {
  throw Error("The legacy table warehouse is forward-only; use an explicit reviewed data migration");
}
