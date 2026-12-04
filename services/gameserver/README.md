# GameServer: login stage

One Node process/container, TCP55901. Implements the original12-byte F1/00
greeting and encrypted C3 F1/01 login, including SimpleModulus, rolling XOR,
account XOR, version/serial and sequence checks. Internal HTTP connects to
AuthServer; there is no database dependency or cross-service runtime import.

`npm start`: AUTH_URL, AUTH_SHARED_SECRET (>=32 characters), MU_SERVER_DATA,
GAME_BIND(default0.0.0.0), GAME_PORT(default55901). The read-only Data directory
must contain Dec1.dat and lang/kor/commonloc.cfg. These inputs are validated and
not copied to Git or exposed over HTTP. Unsupported input fails startup.

The login task uses the actual web client's bundled profile and protocol modules
against temporary native PostgreSQL, HTTP AuthServer and TCP services. It checks
discovery, actual encrypted login, duplicate accounts, wrong passwords, sequence,
corrupt input and disconnect cleanup. This is protocol interoperability, not a
completed browser UI session or playable game. Character-list requests are still
unsupported and close the connection; no fake roster/successful world is sent.

Bounded queues/connections and serialized per-socket work protect login state.
Heartbeats keep owner-bound leases alive; shutdown/disconnect conditionally
releases leases, including a login that completes after its socket closed.
The future simulation remains single-owner with worker_threads for measured CPU
tasks. No world simulation, worker pool or load-balanced replicas exists yet.
