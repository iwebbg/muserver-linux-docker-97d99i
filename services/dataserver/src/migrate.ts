import { log } from "./logger.ts";
import { createDatabase, connectionFromEnvironment } from "./database/client.ts";
import { migrateDatabase } from "./database/migrations.ts";
const database = createDatabase(connectionFromEnvironment());
try {
  const [batch, migrations] = await migrateDatabase(database);
  log("info", "migrations_applied", { operation: "migrate", batch, migrations });
} finally {
  await database.destroy();
}
