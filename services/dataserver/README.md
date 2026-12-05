# DataServer persistence

Owns its Knex/pg pool, per-table migrations and private character HTTP API on 55960. `node src/migrate.ts` applies migrations; `node src/main.ts` runs the API.
Use PG* settings and AUTH_SHARED_SECRET (>=32 characters). Docker context is this
directory; Compose uses separate migrator and live service instances.

API routes: authenticated `/health` and POST `/characters/list`, `create`,
`select`, `save`, `leave`, `options`, `move`, `stock`, `commerce`, `repair`, `vault`, `vault-move`, `vault-money`, `vault-password`, `vault-close`, `vault-select`, `add-stats`. Every operation validates an unexpired
owner/connection/token lease. Selection returns a fresh generation; old generation
saves/leaves cannot affect a newly selected hero. Revision checks reject stale
position saves. Account/roster/character writes use callback transactions and row
locks. Existing table/column names and website migration history are unchanged.

Creation supports level1 Wizard/Knight/MG at Lorencia(182,128) and Elf at
Noria(180,117), with source base stats and DefaultClassType starter items.
Only Wizard has Energy Ball; starting Zen/free points use validated .env settings (default0). Serial-bearing starter gear
uses the028 allocator in the same Character/AccountCharacter transaction.
Existing heroes are not retroactively granted items. Randomized low-level
login repositioning remains future work. MG requires a currently owned roster
character at level220 or higher, rechecked under row locks in the create transaction. Existing supported classes require DbVersion1 and valid data.
No automatic import of original accounts or items takes place.

`node src/dev-account.ts` requires explicit MU_ALLOW_DEV_ACCOUNT=1,
MU_DEV_ACCOUNT and MU_DEV_PASSWORD. It creates an account plus empty roster
transactionally; an existing account/password is never replaced. Development only.

Root bounded tasks: database (catalog/migrations/transactions), world (actual
client through GameServer/DataServer), browser-world (real Chromium UI flow).
Runtime code does not import another service's source.

Item catalog loads read-only MU_SERVER_DATA (default/data/mu), including
lang/kor/item(Kor).txt and shop0..12.txt. Compose mounts the same reference Data
directory as GameServer. Inventory operations use migration027 and persist the
full legacy760-byte blob transactionally. Scope/limitations: docs/ITEMS.md.

Migration028 provides permanent serial reservations and the shared PostgreSQL
WZ_GetItemSerial function. Armor minting allocates in the item transaction;
normal startup requires the ledger and031 location index. Import/website adapter limits: docs/DATABASE.md.

Warehouse persistence is an internal API; GameServer owns Vault Keeper admission
and the native open/move/close protocol. It supports the already selected Items bank
(MultiVault0..10/DbVersion1), bag12..75↔vault0..119 and internal vault moves into empty
destinations. Revision/snapshot checks and one cached operation receipt protect
paired blob/balance updates. Migration029 enforces one warehouse row per account
and stops on existing duplicates without changing their data. Protected PIN
banks are supported; `/vault N` uses the documented supported policy. Merging remains unsupported. Zen transfers share the revision/snapshot
and operation receipt with item moves but update only the two Money columns.
Deposits cap the bank at100,000,000; each request caps at100,000,000. Withdrawals
check carried2,000,000,000 before charging the source warehouse fee. Vault reads
validate the complete active grid and return current carried money with the snapshot.

Migration 030 adds private lease-bound vault authorization plus an account-owned
PIN attempt/replay row that survives lease deletion/restart. Public warehouse.pw
stays numeric; PIN0 is the legacy unprotected sentinel. Unlock/reset authority
uses a token-keyed proof bound to the current PIN. Open/close/selection revoke
the proof; a password change invalidates older authorization automatically.
Five wrong PIN/personal attempts block for 5 minutes and return a disconnect flag;
the threshold also revokes a current grant before GameServer disconnect cleanup.
Sensitive request digests use HMAC keyed by the lease token. No PIN/personal
values enter logs or replay responses. Details/identity mapping: docs/ITEMS.md.

Commerce supports shops0/5/9. Plain level0 arrows/bolts use source quantity
pricing and sale wear; ammo buys require a separate free bag cell and allocate
no serial. Partial sale prices differ from the current client display (ITEMS.md).

Character policy is loaded once from .env at startup (docs/CONFIGURATION.md).
Per-class points8/8/8/10 follow DarksTeam Common.ini; selection includes the
authenticated policy used by GameServer entry accounting. Compose reads shops
from config/shops rather than modifying the original Data folder.

Migration031/032 maintain private serial locations across every inventory and
logical warehouse banks0..10, with deferred uniqueness for atomic transfers.
Items owns MultiVault; the corresponding ItemsNN is a non-live snapshot, while
inactive bankN uses ItemsNN. All12 physical blobs retain validation/reservation.
032 upgrades original031 indexes without changing public item bytes.
Ordinary SQL imports reserve valid serials; committed clones refuse. Existing
clones/unsupported encodings stop migration without changing data. Details and
privileged-maintenance limits: docs/ITEMS.md and docs/DATABASE.md.

Read-only operator preflight: root `npm run items:audit` (audio), with explicit
PGHOST plus PG* settings in .env; PGPASSWORD falls back to POSTGRES_PASSWORD.
It works before031, reports duplicate locations/invalid encodings, caps examples
and never migrates or repairs. Exit0 clean,2 conflicts,1 unavailable. Tests use
only temporary PostgreSQL; no persistent audit/deployment is claimed.

Migration033 adds private warehouse bank epochs. Vault hashes and PIN proofs bind
the epoch; selector change-and-back or row recreation invalidates stale authority
and receipts. No-op writes preserve it, failed transactions roll it back. The
warehouse trigger never reverse-locks a lease. Existing proof-v1 grants require
fresh unlock. Runtime startup requires033. Authenticated vault-select provides atomic bank changes; GameServer admits the command only with the NPC interface closed.

`/vault N` policy: MU_VAULT_COMMAND_ENABLED/MIN_LEVEL/PRICE/MAX_VAULTS, validated at
startup and forwarded to DataServer by Compose. Defaults1/1/100000/3. Only real
bank changes pay; same-bank is free, exact-price funds may reach zero. Selection
snapshots Items to the old ItemsNN, loads destination ItemsNN into Items and
updates MultiVault,033 epoch, cleared PIN grant and027 receipt atomically.
All source VaultCommand eligibility fields are active; physical command UI remains unverified.

`/addstr`, `/addagi`, `/addvit`, `/addene` use authenticated add-stats persistence
with owned-point conservation, fixed fee and027 replay fencing. MU_ADD_COMMAND_*
and MU_MAX_STAT are validated/forwarded only to DataServer. Current health stays;
source unbuffed maxima are recalculated. GM bit8 and unexpired Character VIP gates
read locked SQL state. No schema widening or new migration. Details/activation:
docs/CONFIGURATION.md and docs/ITEMS.md.

VaultCommand additionally validates ONLY_GM/ONLY_VIP/MIN_RESETS/REQUIRED_CREDITS
with source defaults0. RequiredCredits is a locked minimum check, without debit;
case-variant duplicate rows refuse. MAX_BANK is a compatibility fallback alias.
Syntax variables are owned by GameServer, not by this persistence process.

Reset/grandreset rule configuration is loaded/validated before database/listener
startup from MU_COMMANDS_DIR (default /config/commands). Compose mounts the host
config/commands JSON files read-only. Missing/invalid files fail closed, without
.dat fallback. All original 29/31 columns and normal/VIP defaults are retained;
objects are frozen snapshots. Both commands execute their supported subsets with
atomic hero/credits/027 receipt writes; grandreset subtracts exactly requiredResets
and preserves surplus. Independent Enable fields; distinct operation digests
protect against reset/grandreset receipt reuse. Field guide:
docs/CONFIGURATION.md; reset limits/transaction evidence: docs/RESET.md.

Reset/grandreset clearPlayerKills1 atomically normalizes PkLevel/PkCount/PkTime
to3/0/0 with rewards/counters/receipt. Default0 preserves nullable/signed values.
All three fields participate in replay fencing and rollback; original JSON
defaults are unchanged. Reset-specific behavior: RESET.md. Standalone /pkclear
now has its own validated .env policy and authenticated pk-clear API, with atomic
fee/PK/027 receipt and no item/stat/reset writes. Details: docs/PK-CLEAR.md.
