# PostgreSQL compatibility

`services/dataserver/database/legacy-contract.json` records identifiers/types from the website's
reviewed DarksTeam fixture and its SHA-256. Regenerate with
`python3 services/dataserver/tools/import-schema.py <fixture>` under the bounded runner.
New databases run 23 independent Knex schema-builder migrations, one per table,
under `services/dataserver/database/knex/002-create-Character.ts` through `024-create-warehouse.ts`.
Each has its own tracked migration name and runs within Knex transactions.
The immutable `001-legacy` module and SQL are retained only for old migration
histories; fresh databases do not execute the combined SQL payload.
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

Runtime database access uses `createDatabase()` in `services/dataserver/src/database/client.ts`:
Knex with the `pg` driver, public search_path, UTC sessions, pool min0/max10
(configurable per instance), and a bounded connection acquisition timeout.
Use one pool per service and await `destroy()` at shutdown. Identifier quoting
and returned column names are unchanged; there are no casing conversion hooks.

`migrateDatabase()` discovers versioned migration files and tracks them in `mu_runtime.knex_migrations` and its
lock table. It never uses the website's `public.migrations`. `npm run db:migrate`
uses exported PGHOST/PGPORT/PGDATABASE/PGUSER/PGPASSWORD settings. In Compose,
`database-migrate` runs after PostgreSQL is healthy; rerunning is idempotent.
The Docker entrypoint no longer runs the SQL independently of Knex.

A volume initialized by the earlier SQL entrypoint has no Knex history. It needs
a separately reviewed baseline adoption. Databases already migrated through
Knex's previous `001-legacy` keep that history and skip the 23 initial table
creations. Subsequent migration files apply to both histories. No table is
recreated or data erased by that compatibility path.
The baseline down migration refuses to drop game/website data; later upgrades
must be explicit forward migrations.

For atomic work use `await database.transaction(async trx => { ... })` and await
every query on `trx`, including `trx('MEMB_INFO').where(...).forUpdate()` when
locking. Throwing rejects the callback and rolls back; resolving commits.
The native database check verifies migration replay, all 199 legacy columns,
binary query-builder roundtrips, multi-table commit/rollback, constraint-error
rollback, competing row locks and failed-migration DDL/history rollback.

Validation compares fresh per-table and historical baseline PostgreSQL catalogs:
all column types/defaults/identities, primary/check constraints (including names)
and indexes match. The legacy-history path also retains seeded data on replay.
The schema importer extracts reference snapshots; versioned migrations are
maintained explicitly and must not be rewritten after application.

## Authentication migration025

Migration025 adds an ASCII-case-insensitive unique account identity index without
renaming/changing MEMB_INFO columns, and mu_runtime.session_leases. Ambiguous
preexisting account variants fail migration transactionally. Runtime accepts the
same1..10 printable ASCII login subset as the web-client codec; non-ASCII and
SQL Server-wide collation equivalence remain unimplemented. Password comparison
is exact/case-sensitive, matching normal JoinServer and the website's hash_equals.
MEMB_STAT ConnectStat is1 only while an owned session is live; disconnect/expiry
sets0 conditionally, preserving external online flags with no known lease.
AuthServer owns this persistence with its own Knex pool; DataServer remains owner
of schema migrations and future character/item persistence.
