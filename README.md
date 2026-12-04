# MU Linux server 97d+99i

A new TypeScript/Node.js MU server targeting Linux and PostgreSQL. The original
C++ source describes protocol/game rules; DarksTeam data describes the desired
97d+99i behavior. No Wine or Windows server executable is used.

Development plan: [ROADMAP.md](ROADMAP.md). Current implementation and checks:
[docs/STATUS.md](docs/STATUS.md). Project workflows: [.agents/skills](.agents/skills).

The database preserves the website's existing table/column names, including
case. Driver replacement alone is not yet a verified website migration: SQL
Server-specific queries, binary handling, collation and stored procedures need
compatibility checks. The website and client are not modified by this project.

## Development

Node >=24.12. Install development dependencies with
`node tools/testing/limited-check.mjs install`; run `npm test` and `npm run check`.
The runner uses systemd user scopes and the same audio lease as the web client;
resource receipts are local under `.local/checks/`. Busy/unavailable budgets do
not fall back to unrestricted execution.

## ConnectServer

`npm run start:connect` listens on TCP 44405. `CONNECT_BIND`, `CONNECT_PORT` and
`REALMS_FILE` override defaults. `config/realms.json` starts empty; the example
shows the shape of an explicitly registered realm. Advertised hosts must be
client-reachable IPv4 addresses. Do not mark an unimplemented game service online.
Realm readiness/load are currently operator-configured, not heartbeat-derived.
Plain C1/C2 is supported here; no game login/crypto/world implementation yet.

## PostgreSQL and Compose

Knex + `pg` provide pooled PostgreSQL connections and transactions. The tracked
migration preserves all **23 tables and 199 columns** in the website fixture.
See [database compatibility](docs/DATABASE.md) for verified scope and remaining
SQL Server semantic differences. No fixture data or test account is imported.

For bounded native database validation on this Ubuntu host:
`node tools/testing/limited-check.mjs setup-db`, then
`node tools/testing/limited-check.mjs database`. Tools are downloaded/extracted
only under ignored `.local/`; the test database is temporary, has no TCP listener
and is removed on completion. No system PostgreSQL service is installed.

For manual development startup: copy `.env.example` to `.env`, set
`POSTGRES_PASSWORD`, then `docker compose up --build -d`. This currently starts
ConnectServer, PostgreSQL and the one-shot Knex migration service. There is no playable world.
The one-shot `database-migrate` service applies tracked Knex migrations after
PostgreSQL is healthy. It exits successfully when no migrations are pending.
Existing volumes initialized by the old SQL entrypoint need baseline adoption;
see DATABASE.md. Later schema upgrades need explicit forward migrations. `docker compose down` preserves database data.
PostgreSQL is reachable as `postgres:5432` on the Compose network and is not
published to the host. A site container may join that network when integration
is ready. The initial `mu_owner` is a development bootstrap role.

Agent test runs must keep every service process within the audio cgroup. Docker
daemon containers do not inherit that scope, so Compose runtime tests are not
silently launched outside the budget. The focused `compose` task validates the
configuration without launching containers. Image build/runtime validation is
tracked separately from native process/schema tests.
