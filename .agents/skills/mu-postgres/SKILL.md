---
name: mu-postgres
description: Implement PostgreSQL schema and persistence compatible with the existing DarksTeam 97d+99i Laravel website without renaming tables or columns.
---

Use the website UTF-16 schema fixture cited in ROADMAP.md as the identifier and
legacy type contract. Quote identifiers exactly, including MEMB_INFO, Character,
AccountID and warehouse.Items00..Items10. Do not derive from the base-server DDL.
Preserve nullability, identity, defaults and keys where supported; document any
semantic translation. SQL Server tinyint is unsigned; PostgreSQL smallint needs
an equivalent range check. bytea must respect original fixed/max byte lengths.
Keep legacy password representation compatible until an explicit joint migration.
Audit raw TOP/ISNULL/CONVERT/bracket/schema-qualified queries, binary bindings,
collation and stored procedures: switching sqlsrv to pgsql is not proof of parity.
Validate catalog names and transaction behavior on an isolated bounded database
when available. Never mutate the site's database or edit the site implicitly.

DataServer persistence uses its Knex factory in services/dataserver/src/database/client.ts;
pg is its driver. Other service runtimes must not import DataServer source. Keep
identifier/response casing unchanged. Use callback transactions and await all
queries on trx; use forUpdate for protected rows. Track migrations through
services/dataserver/src/database/migrations.ts in mu_runtime, never the website's migrations table.
The generated SQL payload must not contain BEGIN/COMMIT because Knex owns them.

AuthServer owns account/session writes through its own Knex pool. Migration025
provides ASCII case-insensitive account uniqueness and mu_runtime session leases.
Do not case-fold passwords. Lock MEMB_INFO, then MEMB_STAT, then its lease; stale
owner/token releases must never clear a newer session or an unknown online flag.
