import { createDatabase, connectionFromEnvironment } from '../../src/database/client.ts';
import { migrateDatabase } from '../../src/database/migrations.ts';
const database = createDatabase(connectionFromEnvironment());
try {
  const [batch, migrations] = await migrateDatabase(database);
  console.log(JSON.stringify({ service: 'database-migrate', batch, migrations }));
} finally { await database.destroy(); }
