# DataServer persistence

Owns the Knex/pg pool, schema contract, 23 initial table migrations, historical
baseline compatibility and database migration entrypoint. `npm run migrate`
uses PG* environment settings. The Docker context is this directory.

This currently implements persistence infrastructure and a one-shot migrator,
not the legacy live DataServer protocol/API. No healthy placeholder is exposed.
Tests use the root bounded runner (`database`). No runtime imports from another
service directory are allowed; public APIs will form the service boundary.
