# Server configuration

Operator settings live in root `.env`; `.env.example` is the documented template.
Docker Compose passes only the relevant values to each service. Invalid numeric
values stop startup before opening a listener. Blank numeric values are errors.
Settings are immutable for one process lifetime: recreate the relevant services
after editing. Hot reload and online administrative changes are future work.
No database/table/column rename or rewrite of existing heroes is involved.

| Variable                      | Default | Range / effect                                            |
| ----------------------------- | ------- | --------------------------------------------------------- |
| MU_STARTING_LEVEL_UP_POINTS   | 0       | 0..65535; free points on NEW heroes                       |
| MU_STARTING_ZEN               | 0       | 0..2000000000; Zen on NEW heroes                          |
| MU_WIZARD_POINTS_PER_LEVEL    | 8       | 0..255                                                    |
| MU_KNIGHT_POINTS_PER_LEVEL    | 8       | 0..255                                                    |
| MU_ELF_POINTS_PER_LEVEL       | 8       | 0..255                                                    |
| MU_GLADIATOR_POINTS_PER_LEVEL | 10      | 0..255                                                    |
| MU_MAX_LEVEL                  | 400     | 1..400; prepared progression cap                          |
| MU_EXPERIENCE_RATE            | 400     | 0..100000; prepared AddExperience multiplier, not percent |
| MU_ITEM_DROP_PERCENT          | 70      | 0..100; prepared ItemDropPer percent                      |
| MU_VAULT_COMMAND_ENABLED      | 1       | 0/1; enable `/vault N`                                    |
| MU_VAULT_COMMAND_MIN_LEVEL    | 1       | 1..400; command minimum level                             |
| MU_VAULT_COMMAND_PRICE        | 100000  | 0..2000000000; Zen per actual bank change                 |
| MU_VAULT_COMMAND_MAX_BANK     | 3       | 1..10; highest selectable bank                            |
| MU_CLIENT_VERSION             | empty   | d.dd.dd; e.g. 0.97.04                                     |
| MU_CLIENT_SERIAL              | empty   | exactly16 printable ASCII bytes, no spaces                |

Defaults come from the supplied DTData/Common.ini Character/Level/PointsPerLevel
and Data/commonserver.cfg AddExperience/ItemDropPer. They are configuration
references, not evidence that the upgraded Windows binary was executed.
Progression, EXP awards and monster/event drops are not implemented yet. Their
settings are parsed/stored in GameServer's world configuration for M6, but do
not create level-ups or drops. Per-class points currently feed the entry packet's
expected point baseline via authenticated DataServer selection metadata; the
future award path must use the same policy. Quest bonuses remain source-defined.
The base protocol still supports levels1..400. A lower configured progression
cap does not lock existing higher-level heroes out of the game.

Starting Zen/free points apply only at creation. Changing them does not grant
points or money to existing characters. Entry baseline accounting uses current
policy, including starting free points; changing policy for already leveled
characters may change the reported extra-point baseline, without rewriting SQL.
Base class attributes/HP/MP, their growth coefficients, starter gear and the
source MG creation threshold220 remain code/data defaults. Source-specific
constants and binary layout sizes are not operator tuning options.

Version/serial overrides participate in real greeting/login validation. Empty
values retain the legacy commonloc.cfg fields; providing both removes that file
dependency. Dec1/Enc2 keys remain external and are never copied into Git. This
server setting does not patch the client: its version/serial must match. Never
print the entire environment in startup logs.

## Resource folders

Before first Compose startup on a fresh checkout:

```sh
# Set MU_SERVER_DATA_DIR and secrets in .env first.
npm run config:import
npm run docker:up -- all
```

The importer copies shops, terrain and event item bags to config/ subfolders
without replacing existing edits. Terrain stays ignored by Git; shops and bags
are reviewable text configuration. Compose mounts the folders read-only:
DataServer reads `/config/shops`, GameServer reads `/config/maps`. Event bags are
mounted at `/config/eventitembags` for later implementation. The external source
folder still supplies item definitions, spawn scripts and cryptographic keys.
Direct readers/tests retain legacy flat-directory support by omitting the new
explicit directory arguments. There is no silent fallback from a configured
resource folder to an old copy: missing shop/main terrain files fail closed.

Add new operator-adjustable gameplay rules through validated `.env` settings,
with Compose forwarding, `.env.example`, tests and documented activation status.
Keep large item/terrain/shop/event tables in their corresponding folders. Do not
advertise unimplemented systems as enabled configuration switches.

## Item serial preflight

`npm run items:audit` runs a read-only scan through the shared audio runner.
Set an explicit reachable `PGHOST` in `.env`; there is no audit host fallback.
Optional `PGPORT=5432`, `PGDATABASE=MuOnline`, `PGUSER=mu_owner` use those defaults.
`PGPASSWORD` overrides the existing `POSTGRES_PASSWORD`. These are connection
settings for the audit command; Compose continues to supply service connections.
The command does not start PostgreSQL or run migrations/repairs. Its queries use
one read-only repeatable snapshot with a10-second statement timeout.

The report counts duplicate valid serials and invalid item encodings/sizes across
all Character inventories and logical warehouse banks0..10. All12 physical
warehouse columns receive encoding/size checks; the active ItemsNN snapshot is
excluded from live ownership and counted as active_snapshots. Items belongs to
MultiVault; inactive bankN uses ItemsNN (website storage contract).
Each example list caps at20 records; aggregate counts cover the complete scan.
Locations include account/character, column and slot, with no raw blobs/passwords.
Exit0 means no detected issues,2 means data needs review,1 means the audit could
not complete. It works before migration031; reported conflicts stop031/032 without
modifying their item bytes. A clean snapshot does not lock out later writers;
031 performs its own locked validation. Privileged index drift is not audited.

Vault Keeper access honors an account's already persisted MultiVault0..10 and
uses authoritative Items, preserving all snapshot columns. This is account state,
not an operator tuning value. `/vault N` changes it through the validated command
settings above, forwarded explicitly only to DataServer. Recreate DataServer to
apply edits. The NPC window must be closed; N is1..MU_VAULT_COMMAND_MAX_BANK.
Already-selected banks are free; an actual change may spend the exact carried
balance to zero. Bank0 remains readable if persisted, but `/vault 0` refuses.
Lowering the command limit does not block existing selected-bank access.
GM/VIP/reset/credit command restrictions remain pending; no switches advertise
those unimplemented policies. Migration033 binds PIN grants and receipts to a private
bank epoch; applying it requires a fresh unlock for old proof-v1 authorizations.
Editing .env alone does not rewrite warehouse selectors or existing item bytes.
