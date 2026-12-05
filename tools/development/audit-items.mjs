import { requireBudget } from "../testing/budget.mjs";
import { createDatabase, connectionFromEnvironment } from "../../services/dataserver/src/database/client.ts";
import { auditItemLocations } from "../../services/dataserver/src/items/audit.ts";
await requireBudget();
let database;
try {
  if (!process.env.PGHOST) throw Error("Missing explicit audit database host");
  database = createDatabase(
    {
      ...connectionFromEnvironment({
        ...process.env,
        PGPASSWORD: process.env.PGPASSWORD ?? process.env.POSTGRES_PASSWORD,
      }),
      options: "-c statement_timeout=10000 -c lock_timeout=2000",
    },
    1,
  );
  const report = await auditItemLocations(database);
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = report.ok ? 0 : 2;
} catch {
  console.error(
    "Item audit failed. Check explicit PGHOST, PG* settings and database availability. No credentials printed; no migrations or repairs run.",
  );
  process.exitCode = 1;
} finally {
  await database?.destroy();
}
