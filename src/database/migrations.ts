import type { Knex } from 'knex';
import * as legacy from '../../database/knex/001-legacy.ts';

/** Explicit source keeps native Node TypeScript loading independent of CLI transpilers. */
const source: Knex.MigrationSource<string> = {
  async getMigrations() { return ['001-legacy']; },
  getMigrationName(name) { return name; },
  async getMigration(name) {
    if (name !== '001-legacy') throw Error('Unknown database migration');
    return legacy;
  },
};

export async function migrateDatabase(database: Knex): Promise<[number, string[]]> {
  // Keep history separate from the website's public.migrations table.
  await database.schema.createSchemaIfNotExists('mu_runtime');
  return database.migrate.latest({
    migrationSource: source, schemaName: 'mu_runtime', tableName: 'knex_migrations',
    disableTransactions: false,
  });
}
