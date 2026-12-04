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
