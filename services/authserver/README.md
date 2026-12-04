# AuthServer

Internal HTTP replacement for JoinServer authentication/session ownership. Owns
account credential checks and MEMB_STAT/session lease writes through its own Knex
pool. No runtime source imports from another service. Requires migration025.

`npm start`: PG* connection settings, AUTH_SHARED_SECRET (>=32 characters),
AUTH_BIND (default0.0.0.0), AUTH_PORT(default55970). No public Compose port.
Requests use Bearer AUTH_SHARED_SECRET. POST /login, /renew, /release; GET /health.
Credentials are never logged or returned. Passwords remain exact legacy plaintext
comparisons for website compatibility; account identity is case-insensitive ASCII.
MD5 login/non-ASCII accounts are not implemented or silently converted.

Leases bind account + process owner UUID + connection UUID + token hash. Login
locks MEMB_INFO then MEMB_STAT before claiming a lease. Retried requests for the
same connection are idempotent. Disconnect is conditional on the owner/token;
stale disconnects cannot clear a newer session. Heartbeats extend a30s lease;
cleanup processes expired leases in bounded batches. Crash cleanup may take up
to the TTL plus cleanup interval, without resetting another server's online flag.
The frontend website remains unchanged; full pgsql adapter acceptance is pending.
