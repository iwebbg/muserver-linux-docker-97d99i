import type { Knex } from 'knex';

/** Legacy table OptionData; identifiers and semantics come from legacy-contract.json. */
export async function up(database: Knex): Promise<void> {
  await database.schema.createTable("OptionData", table => {
    table.string("Name", 10).notNullable();
    table.binary("SkillKey").nullable();
    table.specificType("GameOption", "smallint").nullable();
    table.specificType("Qkey", "smallint").nullable();
    table.specificType("Wkey", "smallint").nullable();
    table.specificType("Ekey", "smallint").nullable();
    table.specificType("ChatWindow", "smallint").nullable();
    table.check('octet_length(??) = 10', ["SkillKey"], "\"OptionData_SkillKey_check\"");
    table.check('?? BETWEEN 0 AND 255', ["GameOption"], "\"OptionData_GameOption_check\"");
    table.check('?? BETWEEN 0 AND 255', ["Qkey"], "\"OptionData_Qkey_check\"");
    table.check('?? BETWEEN 0 AND 255', ["Wkey"], "\"OptionData_Wkey_check\"");
    table.check('?? BETWEEN 0 AND 255', ["Ekey"], "\"OptionData_Ekey_check\"");
    table.check('?? BETWEEN 0 AND 255', ["ChatWindow"], "\"OptionData_ChatWindow_check\"");
  });
}

export async function down(): Promise<never> {
  throw Error("The legacy table OptionData is forward-only; use an explicit reviewed data migration");
}
