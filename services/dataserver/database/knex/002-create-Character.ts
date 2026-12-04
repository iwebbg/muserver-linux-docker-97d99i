import type { Knex } from 'knex';

/** Legacy table Character; identifiers and semantics come from legacy-contract.json. */
export async function up(database: Knex): Promise<void> {
  await database.schema.createTable("Character", table => {
    table.string("AccountID", 10).notNullable();
    table.string("Name", 50).notNullable();
    table.specificType("cLevel", "smallint").nullable();
    table.integer("LevelUpPoint").nullable();
    table.specificType("Class", "smallint").nullable();
    table.integer("Experience").nullable();
    table.specificType("Strength", "smallint").nullable();
    table.specificType("Dexterity", "smallint").nullable();
    table.specificType("Vitality", "smallint").nullable();
    table.specificType("Energy", "smallint").nullable();
    table.binary("Inventory").nullable();
    table.binary("MagicList").nullable();
    table.integer("Money").nullable();
    table.specificType("Life", "real").nullable();
    table.specificType("MaxLife", "real").nullable();
    table.specificType("Mana", "real").nullable();
    table.specificType("MaxMana", "real").nullable();
    table.specificType("MapNumber", "smallint").nullable();
    table.specificType("MapPosX", "smallint").nullable();
    table.specificType("MapPosY", "smallint").nullable();
    table.specificType("MapDir", "smallint").nullable();
    table.integer("PkCount").nullable().defaultTo(database.raw("0"));
    table.integer("PkLevel").nullable().defaultTo(database.raw("3"));
    table.integer("PkTime").nullable();
    table.timestamp("MDate", { useTz: false, precision: 0 }).nullable();
    table.timestamp("LDate", { useTz: false, precision: 0 }).nullable();
    table.specificType("CtlCode", "smallint").nullable();
    table.specificType("DbVersion", "smallint").nullable();
    table.binary("Quest").nullable();
    table.integer("Resets").notNullable().defaultTo(database.raw("0"));
    table.integer("IsMarried").notNullable().defaultTo(database.raw("0"));
    table.string("MarryName", 10).nullable();
    table.integer("QuestNumber").notNullable().defaultTo(database.raw("0"));
    table.integer("QuestMonsters").notNullable().defaultTo(database.raw("0"));
    table.integer("QuestInCurse").notNullable().defaultTo(database.raw("0"));
    table.integer("BanPost").notNullable().defaultTo(database.raw("0"));
    table.integer("GrandResets").notNullable().defaultTo(database.raw("0"));
    table.integer("SkyEventWins").notNullable().defaultTo(database.raw("0"));
    table.integer("IsVip").notNullable().defaultTo(database.raw("0"));
    table.integer("VipExpirationTime").notNullable().defaultTo(database.raw("0"));
    table.primary(["Name"], { constraintName: "PK_Character" });
    table.check('?? BETWEEN 0 AND 255', ["Class"], "\"Character_Class_check\"");
    table.check('octet_length(??) <= 760', ["Inventory"], "\"Character_Inventory_check\"");
    table.check('octet_length(??) <= 60', ["MagicList"], "\"Character_MagicList_check\"");
    table.check('?? BETWEEN 0 AND 255', ["MapDir"], "\"Character_MapDir_check\"");
    table.check('?? BETWEEN 0 AND 255', ["CtlCode"], "\"Character_CtlCode_check\"");
    table.check('?? BETWEEN 0 AND 255', ["DbVersion"], "\"Character_DbVersion_check\"");
    table.check('octet_length(??) <= 50', ["Quest"], "\"Character_Quest_check\"");
  });
}

export async function down(): Promise<never> {
  throw Error("The legacy table Character is forward-only; use an explicit reviewed data migration");
}
