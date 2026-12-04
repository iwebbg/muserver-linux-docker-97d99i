import type { Knex } from 'knex';

/** Legacy table EVENT_INFO_BC; identifiers and semantics come from legacy-contract.json. */
export async function up(database: Knex): Promise<void> {
  await database.schema.createTable("EVENT_INFO_BC", table => {
    table.specificType("Server", "smallint").notNullable();
    table.specificType("Bridge", "smallint").notNullable();
    table.string("AccountID", 10).notNullable();
    table.string("CharacterName", 10).notNullable();
    table.specificType("Class", "smallint").notNullable();
    table.integer("Point").notNullable();
    table.integer("PlayCount").notNullable().defaultTo(database.raw("1"));
    table.primary(["Server", "Bridge", "AccountID", "CharacterName"], { constraintName: "PK_EVENT_INFO_BC" });
    table.check('?? BETWEEN 0 AND 255', ["Bridge"], "\"EVENT_INFO_BC_Bridge_check\"");
    table.check('?? BETWEEN 0 AND 255', ["Class"], "\"EVENT_INFO_BC_Class_check\"");
  });
}

export async function down(): Promise<never> {
  throw Error("The legacy table EVENT_INFO_BC is forward-only; use an explicit reviewed data migration");
}
