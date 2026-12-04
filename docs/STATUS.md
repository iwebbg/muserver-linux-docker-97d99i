# Current status

- M0 complete: project skills/roadmap, Node/TypeScript setup, shared audio runner.
  Kernel cap + live lease + child inheritance probe passed; skills validated.
- M1 initial ConnectServer complete: bounded C1/C2 framing, hello/list/selection;
  five unit/TCP tests and strict types pass. Real-client session untested.
  Realm readiness/load is operator-configured; no heartbeat implementation yet.
- M2 schema foundation: 23 per-table Knex schema-builder migrations preserve
  23 tables/199 exact column names, defaults, identities,
  primary keys and binary/tinyint limits verified on isolated native PostgreSQL
  18.6 inside audio cgroup. Knex + pg pool, tracked migration replay, binary roundtrips, multi-table
  commit/rollback, constraint rollback, row locks and failed-migration rollback
  checked. Fresh/old baseline catalogs match; old history and data survive replay.
  Knex history lives in mu_runtime; public.migrations is untouched. See DATABASE.md
  for collation, datetime, raw SQL and stored-procedure gaps; website not migrated.
- Compose defines ConnectServer, PostgreSQL and a one-shot Knex migrator. Configuration check passed;
  image build/container runtime not yet verified. No auth/game placeholders.

Not playable yet. Next: session/auth ownership and case/collation contract,
then protocol login + character selection + Lorencia movement/persistence.
Reference client, Laravel site and original server are unchanged.

Service isolation: ConnectServer and DataServer now own their source/config/tests,
independent dependency locks and Docker contexts. Root is development tooling.
GameServer remains planned: one process/container with bounded worker_threads,
no load-balanced replicas. Post-move TCP/protocol, native PostgreSQL, strict types and Compose config checks
passed under audio; Docker image build/runtime remains unverified.
