import type { Knex } from 'knex';

/** Legacy table EVENT_INFO; identifiers and semantics come from legacy-contract.json. */
export async function up(database: Knex): Promise<void> {
  await database.schema.createTable("EVENT_INFO", table => {
    table.specificType("Server", "smallint").notNullable();
    table.specificType("Square", "smallint").notNullable();
    table.string("AccountID", 10).notNullable();
    table.string("CharacterName", 10).notNullable();
    table.specificType("Class", "smallint").notNullable();
    table.integer("Point").notNullable();
    table.primary(["Server", "Square", "AccountID", "CharacterName"], { constraintName: "PK_EVENT_INFO" });
    table.check('?? BETWEEN 0 AND 255', ["Server"], "\"EVENT_INFO_Server_check\"");
    table.check('?? BETWEEN 0 AND 255', ["Square"], "\"EVENT_INFO_Square_check\"");
    table.check('?? BETWEEN 0 AND 255', ["Class"], "\"EVENT_INFO_Class_check\"");
  });
}

export async function down(): Promise<never> {
  throw Error("The legacy table EVENT_INFO is forward-only; use an explicit reviewed data migration");
}
