# Current status

- M0: service packages/containers, bounded audio checks, Husky/lint-staged/Prettier
  installed; actual pre-commit hook verified. Root owns development tooling only.
- M1: ConnectServer hello/list/selection, bounded framing/socket lifecycle; tests
  pass. Realm availability/load remains operator-configured, not heartbeat-driven.
- M2: 23 per-table baseline migrations preserve23 tables/199 columns. Catalogs
  match the historical baseline. Knex migrations/transactions and binary bounds
  verified on native PostgreSQL18.6. Migration025 adds a case-insensitive ASCII
  account index and owner-bound session leases in mu_runtime; no legacy names
  changed. Website adapter/collation/procedure gaps remain in DATABASE.md.
- M3 server login implemented: separate AuthServer + GameServer, C3 crypto and
  native greeting/result packets; exact password comparison, canonical account
  lookup, concurrent-login exclusion, renew/release, expiry and restart behavior.
  Actual web-client protocol/profile integration passes through TCP discovery,
  TCP GameServer, HTTP AuthServer and temporary PostgreSQL; no reference edits.
  This is NOT a completed browser UI session: character-list requests still close
  the connection until M4. Worker_threads/world simulation are not implemented.
- Compose includes an optional game profile for auth/game and read-only protocol
  inputs. Config validation passed; Docker image/container runtime unverified.

Next: M4 character list/create/select, Lorencia admission and two-player movement,
then UI acceptance against that flow. No playable world yet. All focused checks
use the shared audio cgroup. Real client/site/original server remain unchanged.
