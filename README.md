# MU Linux server 97d+99i

A new TypeScript/Node.js MU server targeting Linux and PostgreSQL. C++ source
provides protocol/game rules; DarksTeam data defines the intended behavior.
No Wine or Windows server executable is used. **Not playable yet.**

[Roadmap](ROADMAP.md) · [Current status](docs/STATUS.md) · [Database compatibility](docs/DATABASE.md)

## Service layout

| Directory                 | Ownership                                                                                                 |
| ------------------------- | --------------------------------------------------------------------------------------------------------- |
| `services/connectserver/` | TCP runtime, MU discovery protocol, config, tests, package/lock, Dockerfile                               |
| `services/dataserver/`    | Knex/pg pool, per-table migrations, database contract, tests, migration runtime, package/lock, Dockerfile |
| `services/authserver/`    | Internal authentication API, account/session ownership and Knex pool                                      |
| `services/gameserver/`    | TCP login runtime; world/worker_threads pending                                                           |
| `tools/testing/`          | Shared bounded development runner; not a runtime dependency                                               |

Each implemented service builds from its own directory. ConnectServer has no
Knex/pg dependency and runtime services do not import one another's source files.
GameServer uses one process/container; simulation worker_threads remain pending. Replication
behind a load balancer is not part of the current plan. See its service notes.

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

## Login-only development stack

`docker compose --profile game up --build -d` also starts AuthServer and GameServer.
Set AUTH_SHARED_SECRET to a fresh secret (>=32 characters) and MU_SERVER_DATA_DIR
to your read-only DarksTeam Data folder. Configure a client-reachable GameServer
address/port in ConnectServer's realm config only when that service is running.
No account/password is seeded automatically. The schema and site names stay intact.

Bounded checks: the auth task tests durable session ownership; the login task
uses the actual web-client protocol/profile from its read-only checkout to test
TCP discovery -> TCP login -> private HTTP auth -> temporary PostgreSQL. No GUI
acceptance is claimed; character list/world are M4 and remain unavailable.
