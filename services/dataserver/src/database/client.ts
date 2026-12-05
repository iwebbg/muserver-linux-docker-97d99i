import knex from "knex";
import type { Knex } from "knex";
import type { Client } from "pg";

/** Each service owns one pool and calls destroy() during shutdown.
 * Default Knex pg quoting preserves legacy mixed-case identifiers verbatim. */
export function createDatabase(connection: Knex.PgConnectionConfig | string, poolMax = 10): Knex {
  if (!Number.isInteger(poolMax) || poolMax < 1 || poolMax > 100) throw Error("Invalid database pool size");
  return knex({
    client: "pg",
    connection,
    searchPath: ["public"],
    pool: {
      min: 0,
      max: poolMax,
      afterCreate(client: Client, done: (error: Error | null, client: Client) => void) {
        // PostgreSQL real text is shortest-roundtrip for float32; parsing it
        // only as a JS double loses the actual stored bits (32.22 is one case).
        // Keep overrides local to this pool client, without global pg changes.
        client.setTypeParser(700, (value) => Math.fround(Number(value)));
        client.query("SET TIME ZONE 'UTC'", (error) => done(error, client));
      },
    },
    acquireConnectionTimeout: 10000,
    compileSqlOnError: false,
  });
}

/** No credentials or connection strings are logged. Use libpq-style PG* settings. */
export function connectionFromEnvironment(env: NodeJS.ProcessEnv = process.env): Knex.PgConnectionConfig {
  const port = Number(env.PGPORT ?? 5432);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error("Invalid PGPORT");
  if (!env.PGPASSWORD) throw Error("Set PGPASSWORD for the database connection");
  return {
    host: env.PGHOST ?? "127.0.0.1",
    port,
    database: env.PGDATABASE ?? "MuOnline",
    user: env.PGUSER ?? "mu_owner",
    password: env.PGPASSWORD,
    connectionTimeoutMillis: 10000,
    application_name: "mu97d-server",
  };
}
