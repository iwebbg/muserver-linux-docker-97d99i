import type { Knex } from 'knex';

/** Legacy table GuildMember; identifiers and semantics come from legacy-contract.json. */
export async function up(database: Knex): Promise<void> {
  await database.schema.createTable("GuildMember", table => {
    table.string("Name", 10).notNullable();
    table.string("G_Name", 50).notNullable();
    table.specificType("G_Level", "smallint").nullable();
    table.check('?? BETWEEN 0 AND 255', ["G_Level"], "\"GuildMember_G_Level_check\"");
  });
}

export async function down(): Promise<never> {
  throw Error("The legacy table GuildMember is forward-only; use an explicit reviewed data migration");
}
