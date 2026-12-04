# GameServer: character entry

One Node process/container on TCP55901. Owns authenticated sessions, character
admission, nearby player visibility and basic movement over original MU packets.
AuthServer and DataServer are private HTTP peers; GameServer has no DB dependency
or cross-service runtime imports.

`npm start`: AUTH_URL, DATA_URL, AUTH_SHARED_SECRET (>=32 characters),
MU_SERVER_DATA, GAME_BIND(default0.0.0.0), GAME_PORT(default55901).
Read-only Data must contain Dec1.dat, lang/kor/commonloc.cfg and Terrain1.att;
Terrain2..12 are loaded when available. Keys and original binaries stay out of Git.

One world owner validates terrain, path origin/directions and a movement budget;
clients receive authoritative destination/correction and visibility packets.
Position checkpoints occur at most once per second, with final save on character
switch/normal disconnect. A process crash can lose the last unacknowledged second.
Generation/revision checks prevent stale saves. This is basic destination-based
movement; timed simulation, combat, NPCs, shops, items and worker_threads are
pending. Nonimplemented gameplay packets close the session explicitly.

Bounded tasks: login covers original crypto/discovery/auth; world uses the real
NativeSession for creation, entry, two-player visibility, movement, switch and
reconnect; browser-world exercises the original compiled web client through its
real gateway and saves a screenshot under .local/world-browser/. References are
read-only. See docs/PROTOCOL.md for packet sources and vectors.
