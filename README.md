# MU Linux server 97d+99i

A new TypeScript/Node.js MU server targeting Linux and PostgreSQL. C++ source
provides protocol/game rules; DarksTeam data defines the intended behavior.
No Wine or Windows server executable is used. **Character entry and basic movement implemented; full gameplay remains in progress.**

[Roadmap](ROADMAP.md) · [Current status](docs/STATUS.md) · [Database compatibility](docs/DATABASE.md) · [Items/inventory](docs/ITEMS.md)

## Service layout

| Directory                 | Ownership                                                                                                 |
| ------------------------- | --------------------------------------------------------------------------------------------------------- |
| `services/connectserver/` | TCP runtime, MU discovery protocol, config, tests, package/lock, Dockerfile                               |
| `services/dataserver/`    | Knex/pg pool, per-table migrations, database contract, tests, migration runtime, package/lock, Dockerfile |
| `services/authserver/`    | Internal authentication API, account/session ownership and Knex pool                                      |
| `services/gameserver/`    | TCP login, character entry, visibility and basic movement; worker_threads pending                         |
| `tools/testing/`          | Shared bounded development runner; not a runtime dependency                                               |

Each implemented service builds from its own directory. ConnectServer has no
Knex/pg dependency and runtime services do not import one another's source files.
GameServer uses one process/container; simulation worker_threads remain pending. Replication
behind a load balancer is not part of the current plan. See its service notes.

## Interactive Docker commands

Like the web client, launch from any working directory using `docker/up.sh`,
`docker/down.sh` and `docker/build.sh`. With no arguments each asks for a target
(Enter selects all,0 cancels). The game profile is always enabled, so starting all
includes both ConnectServer44405 and GameServer55901, AuthServer, DataServer,
PostgreSQL, migrator and Dozzle. Build offers only services with build contexts.
Down stops the entire Compose project and retains volumes by default.

```bash
npm run docker                 # Combined up/down/build menu
npm run docker:up              # Interactive; up -d --build
npm run docker:build           # Interactive; build without starting
npm run docker:down            # Interactive; normal down preserves database
npm run docker:up -- all --no-build
npm run docker:build -- game-server --no-cache
```

First copy root `.env.example` to `.env` and set POSTGRES_PASSWORD,
AUTH_SHARED_SECRET (>=32 characters), MU_SERVER_DATA_DIR and
CONNECT_REALMS_FILE=./services/connectserver/config/realms.local.json for a local
realm. Scripts preserve .env and pass it to Compose, never source it as shell code.
Missing .env stops before Docker is invoked. Extra arguments are passed literally.

Ports44405/55901 are TCP and are published only while their services run. Default
bind is127.0.0.1. A gateway on another host/container needs reachable public binds
and a GameServer address in its advertised realm; localhost refers to the gateway
itself. The launchers do not change firewall rules or the reference client.

## Development

Node >=24.12. `node tools/testing/limited-check.mjs install` installs the root
compiler and each service's independent dependencies/locks. `npm test` checks
ConnectServer; `npm run check` checks TypeScript across services.

Husky runs lint-staged before each commit and Prettier formats staged supported
files automatically, using the same rules as the web client. Root `npm install`
sets up hooks through `prepare`; the bounded `install` task also installs them
explicitly because it disables dependency lifecycle scripts. Formatting and hooks
use the shared audio budget. Run `npm run format` or `npm run format:check` for
all supported files; dependency locks and generated reference data are ignored.
`npm run test:regression` covers every service/tool test file exactly once across
two sequential shared-audio jobs, then checks TypeScript, Compose and formatting.
Each job retains the160s watchdog/180s cgroup runtime; manifests are compared to
reject missing/duplicate test coverage. Memory/CPU/swap limits are unchanged.

The audio runner verifies a live shared lease and cgroup (<=15GB RAM, swap0,
25% host CPU); no unrestricted fallback. Receipts stay in `.local/checks/`.

`npm run start:connect` starts ConnectServer on TCP 44405. CONNECT_BIND,
CONNECT_PORT and REALMS_FILE override defaults. Configuration lives in
`services/connectserver/config/realms.json` (empty initially). Readiness/load
is operator-configured; do not mark a nonexistent GameServer online.

## PostgreSQL and Compose

Knex + pg provide pools and transactions. The 23 schema-builder migrations in
`services/dataserver/database/knex/002-create-Character.ts` through
`024-create-warehouse.ts` preserve all 23 tables/199 columns from the website
fixture. The historical combined baseline is only for old migration histories.
No accounts or fixture data are imported. Website pgsql compatibility remains
separate work: keeping names alone does not translate SQL Server expressions.

For bounded native PostgreSQL tests, run `node tools/testing/limited-check.mjs setup-db`, then the `database` task. Tools are extracted in ignored `.local/`;
the temporary database has no TCP listener and is removed after checking.

For manual development startup: copy `.env.example` to `.env`, set
POSTGRES_PASSWORD, then `docker compose up --build -d`. This starts ConnectServer,
PostgreSQL and the one-shot database-migrate service using the DataServer image.
PostgreSQL is `postgres:5432` on the Compose network, not host-published.
`npm run db:migrate` also runs the migrator with exported PG* settings.
The initial mu_owner is a development bootstrap role.

Knex history uses mu_runtime, not the website's public.migrations. Old Knex
001-legacy databases remain supported; older SQL-entrypoint volumes with no
history need reviewed adoption. `docker compose down` preserves database data.
Agent service tests run inside audio; daemon-launched containers do not inherit
that cgroup. The compose task validates configuration without launching Docker.
Image build/container runtime validation is still pending.

## Gameplay configuration

Operator settings are documented in [.env.example](.env.example) and
[CONFIGURATION.md](docs/CONFIGURATION.md): starting points/Zen, per-class points,
max level, EXP/drop rates and client version/serial. Base class stats stay in code.
EXP/level progression and drops remain M6 work; their values are prepared settings.
On a fresh checkout run `npm run config:import` before `npm run docker:up -- all`.
This copies shops/maps/event item bags into separate editable config/ folders
without replacing existing edits. Terrain stays local/ignored. Changes apply
when services are recreated; live reload is not implemented.

## Character-entry development stack

`docker compose --profile game up --build -d` adds AuthServer, DataServer and GameServer.
Set AUTH_SHARED_SECRET (fresh, >=32 characters), MU_SERVER_DATA_DIR to the read-only
DarksTeam Data folder, and CONNECT_REALMS_FILE to
`./services/connectserver/config/realms.local.json` in .env. That realm advertises
127.0.0.1:55901, suitable for a gateway on this host. For a remote gateway, configure
an address reachable from the gateway and the public bindings. Defaults bind only
localhost. Existing web-client files/settings are not modified.

For a Linux host with local Docker, `MU_DEV_ACCOUNT=<id> MU_DEV_PASSWORD=<password>
npm run dev:account` provisions the running Compose PostgreSQL directly over its
private bridge address, applies pending Knex migrations and creates the roster.
It reads root .env without printing secrets. Repeating the same credentials is
safe; different credentials for an existing account are rejected. This operator
command targets the persistent development database, not temporary test fixtures.

Alternatively, create a development account explicitly after startup (choose your own values;
password is supplied through environment, not committed):

```bash
export MU_DEV_ACCOUNT=audio
read -rs -p 'Development password (1..10 ASCII chars): ' MU_DEV_PASSWORD
export MU_DEV_PASSWORD
docker compose --profile game run --rm -e MU_ALLOW_DEV_ACCOUNT=1 -e MU_DEV_ACCOUNT -e MU_DEV_PASSWORD data-server node src/dev-account.ts
unset MU_DEV_PASSWORD
```

Point the existing client's gateway endpoint at localhost:44405. Choose the
realm, log in, create a **Dark Wizard**, **Dark Knight**, **Fairy Elf** or an
unlocked **Magic Gladiator**, click
its roster entry, then Connect. Wizard/Knight/MG start in Lorencia(182,128);
Elf starts in Noria(180,117), using the original terrain. All start at level1
with configurable Zen (default0); only Wizard has Energy Ball. Knight starts with Small Axe, Elf with
Short Bow/255 Arrows, and MG with Short Sword/Round Shield. Wizard starts without
equipment. These starter entries follow the supplied DefaultClassType SQL. Ordinary
inventory moves/equipment and Potion Girl plain-potion buy/sell are implemented.
MG requires an owned roster character at level220 or higher.
Knight/Elf/MG acceptance uses NativeSession; their browser rendering remains unverified.
Other NPCs/monsters and combat remain pending.
Unsupported gameplay requests disconnect explicitly; this is a working entry
milestone, not a complete DarksTeam replacement.

Bounded checks (each through `node tools/testing/limited-check.mjs <task>`):
`database`, `auth`, `login`, `characters`, `world`, `browser-world`, `items`, `inventory`,
`browser-inventory`, `inventory-stacks`, `ammo-commerce`, `vault`, `vault-money`, `vault-password`, `browser-vault`, `browser-vault-password`, `equipment`, `item-options`, `browser-options`, `browser-equipment`, `commerce`, `browser-commerce`, `types`, `unit`, `compose`.
The world task uses the actual NativeSession against isolated PostgreSQL plus all
four services. The browser task uses the read-only client's existing web-dist
build, real gateway, Chromium and UI clicks; screenshots/report go to
`.local/world-browser/`. No synthetic roster, map-entry or client state is injected.
Temporary test accounts/databases are removed after the checks. Compose config
validation is separate from Docker image/runtime acceptance, which remains pending.

## Container logs and Dozzle

Dozzle is adapted from `stefanInterWeb/uptime-app/docker/docker-compose.uptime.yaml`:
`amir20/dozzle:v8`, `/dozzle`, analytics disabled, read-only Docker socket mount,
same healthcheck. It starts with Compose and listens on
**http://127.0.0.1:8089/dozzle/** (override DOZZLE_PORT in .env).
Its [label filter](https://dozzle.dev/guide/filters) selects the current Compose
project, including when started with `docker compose -p another-name`.
The socket mount grants Docker API access; `:ro` does not restrict API methods.
Keep this local viewer private; shell/actions are not enabled.

Each application service writes one JSON record per event to stdout: timestamp,
level, service, event and selected context (connection ID, account/character,
operation, status and duration). Default LOG_LEVEL=info shows login outcomes,
character admission/creation/leave, shutdown and rejected/failed requests.
LOG_LEVEL=debug adds discovery, packet opcodes (no payload), movement coordinates,
position saves and internal HTTP timing. Successful healthchecks are suppressed.
An allowlist excludes passwords, tokens, authorization headers, packet/body dumps
and raw exception/SQL text. No Knex query debugging is enabled.

After changing LOG_LEVEL in .env, recreate services to apply it:

```bash
docker compose --profile game up --build -d
docker compose logs --follow --tail=100 game-server auth-server data-server
```

Dozzle and CLI show the same container stdout/stderr. Docker rotates logs for all
services, PostgreSQL, migrator and Dozzle at 10MB/file, retaining3 files/container;
these are bounded local logs, not a long-term archive. Config checks cover the
project filter/localhost binding/rotation; `logs` checks sensitive-data exclusion.
Dozzle image startup/UI acceptance remains pending alongside Docker runtime tests.

M5 currently includes DarksTeam item/shop metadata and durable empty-destination
inventory moves plus ordinary equipment0..6, and Potion Girl plain-potion
buy/sell with whole-batch shop merges and Blacksmith armor/sword/shield
buy/sell with reserved serials, native skill conversion and additional/excellent
trade prices. Potion Girl also offers its four original additional armor pieces.
Pasi254/shop2 offers13 equipment rows and the three active Wizard scrolls, with
atomic purchase/learning and source staff durability. Noria Craftsman offers17
verified entries, including plain arrows/bolts. Ammo
purchases use separate bag cells; partial sales follow source wear pricing.
Plain potion bag stacks can merge partially or fully up to3; arrows/bolts up to255.
The inventory-stacks task verifies real TCP receipts and reconnect. The current web client preflight
still blocks occupied destinations, so browser drag/drop merging is pending.
Vault PIN unlock and source set/remove packets are implemented, with per-account
five-attempt/five-minute throttling. Protected fees and the original browser PIN
keypad are checked by vault-password/browser-vault-password. Other banks remain pending.
Base vault item/Zen transfers and withdrawal fees work through source Vault Keepers
and native open/move/close packets. The bounded vault task covers actual client
held-item flows, lost withdrawal replies and durable reconnect. NPC talk30 and
item move24 replies now use source-required server C3/Enc2 encryption.
The browser-vault task verifies physical NPC/item clicks, PostgreSQL state,
item/Zen withdrawal fees and Escape close; artifacts are under .local/vault-browser/. Other shop stock, swaps, trade and bonus
gear effects remain pending. The browser-inventory task seeds
items only into an isolated fixture DB and exercises real UI clicks plus C3/24.
It saves a report/screenshot under .local/inventory-browser/; no fixture items or
stat changes are added to the owner's persistent account. Details: docs/ITEMS.md.

The browser-commerce task seeds position(127,85) and1000 Zen only in a temporary
fixture DB, then exercises real Potion Girl/shop clicks, whole-batch merges
to2 then3, a full-stack sale and checks committed Inventory/Money. Artifacts: .local/commerce-browser/. Persistent accounts are not
seeded or modified; new heroes use MU_STARTING_ZEN (default0).

The browser-equipment task seeds only a temporary hero's position and Zen,
clicks Blacksmith, compares the live price tooltip, purchases a skill sword and
confirms its sale through the original dialog. Report/screenshots:
.local/equipment-browser/. Skill use/combat remains pending.

Additional1..4/excellent trade follows the supplied source; additional5..7 and
unverified excellent auto-durability remain refused. Known100-Zen differences
from client float32 display arithmetic are documented in docs/ITEMS.md. The
browser-options task tests the actual additional armor at Potion Girl; custom
excellent fixtures stay isolated from the owner's persistent accounts/items.
