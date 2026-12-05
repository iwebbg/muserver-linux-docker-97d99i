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

## Item serial migration028

Migration028 adds mu_runtime.item_serials, a noncycling sequence and private
blob_serials/reserve_item_serial functions. Public legacy tables/columns/types
remain unchanged. With all item writers stopped during migration, it reserves
valid existing serials from Character.Inventory and warehouse.Items/Items00..10,
then seeds above the greatest eligible serial or GameServerInfo.ItemCount.
Null/empty blobs are accepted; unsupported lengths/encoding or negative old
counters fail transactionally instead of rewriting data. Repeated vault snapshots
reserve the same serial once; this is not a duplicate-location audit or repair.

New numbers use1..2147483647, matching the website's ItemCodec97d99i bound.
Unsigned legacy serials above that range can be reserved but are never newly
issued. Exhaustion stops without wrapping. nextval is nontransactional: failed
item writes may burn numbers, but never reuse them; ledger/item/money/receipt
writes roll back together. The server never removes reservations on item sale.

The PostgreSQL website adapter must replace EXEC dbo.WZ_GetItemSerial with
`SELECT public."WZ_GetItemSerial"() AS serial`; the function uses the same private
allocator as DataServer. Normal database permissions still apply. The adapter
and website are read-only references here and were not changed or accepted.
The allocator prevents repeat minting by participating creators. Migration031
adds global committed-location uniqueness and reserves valid serials from later
ordinary SQL imports. Privileged trigger bypass and private-table edits remain
outside these guarantees. No production/site database was touched.

## Warehouse uniqueness migration029

Adds mu_warehouse_account_unique on lower(warehouse.AccountID COLLATE C) to guarantee one active
warehouse row per ASCII case-insensitive canonical account. The23 tables/199 public column names
and types remain unchanged. Existing duplicate rows cause transactional failure;
no duplicate is merged or deleted automatically. Both historical and per-table
Knex histories receive this forward migration. DataServer initializes absent
base vaults with Items=1200xFF, Money0, DbVersion1,pw0,MultiVault1; it never
rewrites existing locked/unsupported banks to those defaults. Vault item/balance
updates share the selected character's027 revision/receipt; no new runtime
columns or website migration entries are introduced.

Warehouse lookup follows the same ASCII account identity as AuthServer. An
existing differently cased AccountID is reused and kept unchanged, avoiding a
second empty vault. Ambiguous case variants stop029 without deleting data.

## Vault PIN migration 030

Public warehouse.pw and the23 tables/199 public columns keep their names/types.
Private session_leases.vault_authorization stores only a lease-token/PIN-bound
proof, cleared on selection/open/close;033 also binds it to the bank epoch. mu_runtime.vault_security stores one
account-owned failures/cooldown row and a bounded HMAC request/result receipt.
It references MEMB_INFO, not the disposable session lease, so release/expiry
does not erase attempt limits. Cached results contain lock metadata only, no
PIN/personal code. Attempt counters, PW changes, authorization and shared027
revision updates are transactional. The migration applies to both Knex histories.

## Item location migration031

Private mu_runtime.item_locations maps serials to Character.Name/slot or
warehouse.AccountID/logical-bank/slot. MultiVault0..10 selects the authoritative
Items blob; inactive bankN reads ItemsNN. The corresponding active ItemsNN is a
snapshot, not another owner (website mapVaults/storageColumn contract). SQL row triggers
maintain the map and permanent028 reservations on relevant INSERT/UPDATE/DELETE.
The unique serial constraint is DEFERRABLE INITIALLY DEFERRED: multi-container
transfers can temporarily duplicate a serial within their transaction; commit
requires exactly one final location. Failed clone writes roll back blobs, money,
new reservations and location changes together. Names and all199 public columns
remain unchanged. Position and money-only updates do not scan item blobs.

Migration031 holds SHARE ROW EXCLUSIVE locks on both public container tables.
Existing duplicate locations or unsupported item encodings/sizes stop the
migration transaction, preserving original data and history. No automatic item
repair/deletion occurs. Empty containers are allowed; nonempty records require
DbVersion1/full item10 blobs. Deployment of031 to the persistent stack is pending.
Table owners who disable triggers, use TRUNCATE, or edit private state must
explicitly reconcile the index before normal writes; this is not protection
against a privileged database administrator. Native bank selection and escrow/
trade remain separate work. See ITEMS.md for exact serial/bank bounds.

Before031, `npm run items:audit` can report conflicting serials and their
Character/warehouse column+slot locations without migrating or changing data.
It also reports unsupported encoding/size, uses a read-only repeatable snapshot,
returns complete counts with at most20 examples per list and prints no raw blobs
or credentials. Connection/exit-code details: CONFIGURATION.md. This scan detects
current blob conflicts; it does not certify private-index consistency after
privileged maintenance. A later write can invalidate a clean snapshot, so031
always validates again under its own table locks.

## Logical warehouse locations032

Original031 treated every physical warehouse column as live storage. That could
incorrectly refuse an active ItemsNN snapshot alias. Fresh031 now uses logical
banks immediately, allowing legacy aliases to reach032. Migration032 upgrades
already-applied031: under container-table write locks it replaces warehouse
indexing functions, rebuilds only private warehouse locations and adds MultiVault
to the update trigger. The private bank bound becomes0..10. Original public blobs,
balances, selector, PIN and permanent serial reservations remain unchanged.

Every physical blob still receives encoding/size validation and serial reservation;
active snapshots have no live location. True cross-container clones still refuse
at commit. A selector-only change revalidates the old active snapshot when it
becomes live. The preflight uses this mapping without needing032 functions and
reports active_snapshots separately; raw physical-column count remains complete.
Upgrade and snapshot tests verify byte-exact public preservation and unchanged
reservations. Native `/vault N` now uses the supported command policy; advanced gates remain pending.

## Warehouse bank epochs033

Private warehouse_bank_epochs contains one UUID per lower(AccountID COLLATE C).
Backfill changes no public data. A warehouse INSERT/DELETE or real MultiVault/
canonical-account change rotates/removes the marker in the same transaction;
no-op selector changes preserve it. The trigger updates only this private table,
without reverse-locking session leases. DataServer reads the marker while holding
the warehouse lock and includes it in vault snapshots and token-keyed PIN proof-v2.

This prevents change-and-back or delete/recreate from reviving old PIN authority
or replay receipts. SQL rollback restores the old marker and preserves valid
retries. Attempt limits remain account-owned in030. Startup requires033; old
proof-v1 authorizations need a fresh unlock. Runtime now admits already selected
MultiVault0..10 through Items, preserving inactive and active snapshot columns.
The supported `/vault N` policy is documented in CONFIGURATION.md. No persistent migration was run.

Vault-select uses existing027/033 metadata, with no new migration: snapshot old
Items into its ItemsNN, load target ItemsNN into Items, set MultiVault, debit
Character.Money and clear PIN authority in one transaction. Other snapshot columns,
warehouse.Money/pw and Character.Inventory remain unchanged. The source/destination
snapshot alias is expected by032 logical ownership. Same-UUID HTTP retries check
final inventory, wallets and epoch-bound hash; same-bank no-op charges nothing.

## Stat allocation commands

Authenticated add-stats uses existing027 selection/revision/receipt and canonical
account→status→lease→Character locks. It atomically consumes LevelUpPoint, raises
one base attribute, debits the fixed command Zen price and persists source-derived
unbuffed MaxLife/MaxMana. Current Life/Mana remain unchanged. No public identifiers,
smallint types, inventory/skill blobs, serial reservations or migrations change.
Strict payload fingerprints and current final-stat/inventory checks fence same-ID
retries, reused requests and competing revisions. GM/VIP authorization reads the
locked Character; VIP expiry uses the DB clock. SQL failure rolls back stats,
wallet, derived maxima and receipt together. No persistent database was touched.

VaultCommand RequiredCredits is minimum eligibility, matching its source comment.
When enabled it locks the case-folded MEMB_CREDITS row after Character and before
warehouse; no debit or credit-row initialization occurs. Missing credits mean0;
ambiguous case variants or invalid balances refuse. GM/VIP and MinResets are read
from the locked Character. Syntax changes belong to GameServer and cannot bypass
these persistence checks. No migration or public identifier change is introduced.

Reset persistence updates existing Character reset/level/EXP/stats/points/Zen/HP/MP
columns and MEMB_CREDITS.credits with the existing027 revision/receipt in one
transaction. It preserves GrandResets and all item bytes/serials, requires the
authenticated selected epoch, rejects duplicate case-variant credit rows and
replays one UUID without double rewards. No migration/public schema change.
Supported contract and SQL/native limits: RESET.md.

Grandreset shares the same transaction/locks/027 receipt while using a distinct
operation digest. It updates GrandResets and subtracts exactly the selected
requiredResets from Resets (owner-confirmed51−50=1); fee/stats/points/credits commit
or roll back with both counters. No public schema or migration changes.

The optional reset/grandreset clearPlayerKills flag updates the existing public
PkLevel/PkCount/PkTime fields to3/0/0 in the same transaction and027 snapshot.
Default0 preserves nullable/signed legacy values; changed PK invalidates replay.
No new migration, serial operation or public schema change. Details: RESET.md.

Reset/grandreset clearInventory1/2 writes the existing Inventory blob atomically
with counters/rewards/027 receipt. Trigger031 removes deleted live locations;
028 serial reservations remain permanent. Rollback restores both bytes and
locations. Default0 preserves all bytes. No migration. Details: RESET.md.

Standalone pk-clear writes only Money/PkLevel/PkCount/PkTime with027 receipt and
revision under the selected lease/hero locks. No credits, item or reset writes;
same-ID replay compares live snapshot/revision. No migration. PK-CLEAR.md.

Migration034 adds private mu_runtime.ground_world/ground_items and extends the
031/032 item_locations bounds to ground map0..16/slot0..299. Its trigger moves
valid item10 serials under the existing deferred global uniqueness constraint;
expiration deletes a live location while028 reservations remain permanent.
Public legacy tables/columns and blob sizes remain unchanged. The migration is
forward-only. Apply migrations before restarting DataServer/GameServer. The
private owner UUID/world revision fences older GameServers; selected lease,
Character, world locks and027 receipt make inventory/ground transfer atomic.
Ground ownership uses one world and cannot be shared by active GS replicas.
The read-only item audit now includes ground locations when034 exists, while
remaining usable before031/034; map IDs appear in column_name and actual ground
slots in examples. Raw item blobs are still excluded from reports. Ground API,
source scope and restart semantics: ITEMS.md.

Ordinary lethal received-damage now extends027's single receipt/revision to
HP/armor, EXP/carried Zen, already loaded warehouse.Money and optional034 ground
ownership. Lease/Character/loaded warehouse/world locks keep one atomic boundary.
Read-only prepare-death performs no write; frozen draws and world revision guard
its later commit. Unopened warehouse rows remain untouched. Retries validate the
persisted financial/HP/item snapshot. A same-owner ground-snapshot reconciles an
ambiguous reply/disconnect without reclaiming a newer world's ownership. No new
migration or public schema change. Protocol and activation limits: COMBAT.md.

Migration035 permits exactly one private ground payload: non-null item10 or
positive money with null item/no owner grace. Currency never creates an item
serial/location. The existing trigger/audit safely skip null item payloads;
serial reservations remain unchanged on currency pickup/expiry. ground_rewards
keeps one latest owner/generation/request/digest/result per source slot0..4799.
The world lock fences owners; newer generations overwrite only their own slot,
older generations/conflicting same-generation requests refuse. Claims clear old
owner receipts, not live piles. Creation batches cap16, keep source300-slot
partial capacity, and commit all accepted rows plus revision/receipt together.
Pickup commits only Character.Money, live ground deletion and027 receipt/revision;
Inventory remains unchanged, even when full. This migration is forward-only and
changes no public legacy table/column. Apply before DataServer/GameServer restart.
Source wire/activation details: ITEMS.md. Monster reward selection remains work.
