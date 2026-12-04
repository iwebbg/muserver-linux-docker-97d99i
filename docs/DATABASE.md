# PostgreSQL compatibility

`database/legacy-contract.json` records identifiers/types from the website's
reviewed DarksTeam fixture and its SHA-256. Regenerate with
`python3 tools/database/import-schema.py <fixture>` under the bounded runner.
`001-legacy.sql` is the payload of the tracked Knex baseline, not a data dump.
Knex owns the transaction and migration-history write; the SQL has no BEGIN/COMMIT.
All 23 fixture tables retain exact names/case, including web-owned fixture tables.
Use `public` search_path; no `dbo` aliases are installed.

Translations: nvarchar/varchar -> varchar, varbinary/binary -> bytea with maximum/
exact byte checks, tinyint -> smallint with 0..255 checks, identities -> generated
by default identity, getdate -> localtimestamp. Set database/session timezone UTC.
Defaults and primary keys are carried over; missing legacy keys are not invented.
No accounts/passwords or backup contents are copied.

Remaining compatibility decisions:
- SQL Server collation/case-insensitive comparison differs from PostgreSQL default.
  Resolve account/name uniqueness and lookup before admitting logins.
- SQL Server smalldatetime rounds to minutes; the current timestamp(0) mapping
  preserves date/time storage but does not reproduce that rounding.
- UTF-16 nvarchar limits and PostgreSQL character lengths can differ for non-BMP
  text. Wire account/hero limits must be validated independently.
- Legacy password field/representation is retained for website compatibility.
- Stored procedures, triggers and runtime game defaults are separate work;
  generating table DDL does not implement their behavior.

Concrete website adaptation findings (read-only audit):
`SqlServer97d99iMarketItemEscrowRepository.php` and
`SqlServer97d99iCharacterInventoryEscrowRepository.php` write via
`CONVERT(varbinary(max), ?, 2)`. PostgreSQL needs binary binding or decode(hex).
Laravel query-builder identifier quoting/lockForUpdate is promising, but the
site has NOT been tested with pgsql. Retain all gameplay/business features.

## Knex connection, migrations and transactions

Runtime database access uses `createDatabase()` in `src/database/client.ts`:
Knex with the `pg` driver, public search_path, UTC sessions, pool min0/max10
(configurable per instance), and a bounded connection acquisition timeout.
Use one pool per service and await `destroy()` at shutdown. Identifier quoting
and returned column names are unchanged; there are no casing conversion hooks.

`migrateDatabase()` tracks the baseline in `mu_runtime.knex_migrations` and its
lock table. It never uses the website's `public.migrations`. `npm run db:migrate`
uses exported PGHOST/PGPORT/PGDATABASE/PGUSER/PGPASSWORD settings. In Compose,
`database-migrate` runs after PostgreSQL is healthy; rerunning is idempotent.
The Docker entrypoint no longer runs the SQL independently of Knex.

A volume initialized by the earlier SQL entrypoint has no Knex history. It needs
a separately reviewed baseline adoption; do not erase it or mark it migrated
without validation. The current migration fails on existing legacy tables.
The baseline down migration refuses to drop game/website data; later upgrades
must be explicit forward migrations.

For atomic work use `await database.transaction(async trx => { ... })` and await
every query on `trx`, including `trx('MEMB_INFO').where(...).forUpdate()` when
locking. Throwing rejects the callback and rolls back; resolving commits.
The native database check verifies migration replay, all 199 legacy columns,
binary query-builder roundtrips, multi-table commit/rollback, constraint-error
rollback, competing row locks and failed-migration DDL/history rollback.
