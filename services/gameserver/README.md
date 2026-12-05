# GameServer: character entry

One Node process/container on TCP55901. Owns authenticated sessions, character
admission, nearby player visibility and basic movement over original MU packets.
AuthServer and DataServer are private HTTP peers; GameServer has no DB dependency
or cross-service runtime imports.

`npm start`: AUTH_URL, DATA_URL, AUTH_SHARED_SECRET (>=32 characters),
MU_SERVER_DATA, GAME_BIND(default0.0.0.0), GAME_PORT(default55901).
Read-only Data must contain Dec1.dat, Enc2.dat, lang/kor/commonloc.cfg, MonsterSetBase.txt and Terrain1.att;
Terrain2..12 are loaded when available. Keys and original binaries stay out of Git.

One world owner validates terrain, path origin/directions and elapsed movement time;
clients receive authoritative destination/correction and visibility packets.
Position checkpoints occur at most once per second, with final save on character
switch/normal disconnect. A process crash can lose the last unacknowledged second.
Generation/revision checks prevent stale saves. Movement ACKs name a destination;
current server coordinates advance at400ms/cardinal or520ms/diagonal, with a50ms
scheduler. Replacement origins are checked against the prior validated route
through walkable tiles, carrying200ms/cell time debt, two-cell slack and a
three-cell idle bank (ProtocolMove.cpp). Full simulation/combat, other NPCs/shops, broader item operations and
worker_threads are pending. Nonimplemented gameplay packets close the session explicitly.

Bounded tasks: login covers original crypto/discovery/auth; world uses the real
NativeSession for creation, entry, two-player visibility, movement, switch and
reconnect; browser-world exercises the original compiled web client through its
real gateway and saves a screenshot under .local/world-browser/. References are
read-only. See docs/PROTOCOL.md for packet sources and vectors.

Preview wings use the actual client's standard97d+99i CharSet layout: empty
slot sets bits2..3 of byte5 to3 and low bits of byte9 to0. The optional SpiderMu
encoding in the C++ reference is incompatible with this client profile.
The movement task checks preview bytes through the real decoder and regression
cases for redirects, long paths, speed/wall checks and gradual server progress.

Inventory C3/24 requests are serialized with the socket's existing queue and
persist through DataServer before success. Revision/generation/operation-ID
checks protect retries; only Inventory is refreshed in the world cache, preserving
timed position state. Peers receive25 after supported worn-slot changes.
The inventory and browser-inventory tasks exercise this path; see docs/ITEMS.md.

Shop support spawns the real Lorencia Potion Girl at(127,86) and Blacksmith
at(116,141), offers verified shop5 plain potions and shop0 ordinary armor/swords/shields with native skill conversion and commits buy/sell through DataServer before ACKs.
Whole-batch potion merges send2a, balance22FE and32/FF after commit.
Prices, partial scope and native references: docs/ITEMS.md. Root commerce task
covers actual encrypted client exchange and atomic/replayed transactions.

Vault Keepers240 use source spawn positions on maps0/2/3/4. GameServer checks
map, PK, distance and a60-second conversation before each location0↔2 or2↔2
move; DataServer commits both item blobs/balances before ACK. Only bag slots,
selected MultiVault0..10 and empty destinations are supported; see docs/ITEMS.md.
Close82 acknowledges already durable state. C1/81 Zen transfers use the same live
conversation gate and same-UUID HTTP retry. Final81 balances follow commit;
invalid/unadmitted requests get81/result0. Protected vaults allow deposits and
rearrangement; withdrawals require a current PIN grant. Extra banks remain pending.
Vault open/item/Zen/close events are logged without raw item blobs or credentials.

NPC talk30 and item move24 replies follow PMHCE_BYTE through outgoing C3, using
Enc2.dat and an independent per-connection wrapping server sequence. Logical
packet builders stay separate from the transport; no server-to-client rolling
XOR is applied. The vault task checks actual client decryption and held-item
release; browser-vault uses a stable local copy of the existing compiled client
for physical UI acceptance. No reference client files are edited.

C3/83 handles unlock, set and remove. DataServer verifies credentials/attempt
limits and returns only lock metadata. Replies use native83 states0/1/10/11/12/13;
the fifth failed credential sends its response then ends the socket. Read-only
client references are unchanged. Browser acceptance covers the original PIN
keypad; set/remove are verified over original C3 packets because that web UI is
not implemented yet. Protected fees add level*2 before min/rounding.

Noria Craftsman243 at(195,124) opens shop9 with17 verified gear/ammo entries.
The reference web UI currently excludes243; encrypted request/response codecs
and reconnect verify TCP behavior without fabricated pending UI state.

Operator .env settings override client version/serial and prepare MaxLevel/EXP/drop
policy for M6. Progression/drop execution remains unimplemented. Terrain is read
from config/maps in Compose; startup changes require recreation. See CONFIGURATION.md.

`/vault N` uses rolling C1/00 command text from the selected actor, with a closed
NPC interface. DataServer owns .env policy and atomic bank/Zen/epoch/receipt
changes; lost HTTP replies retry the same UUID. Money22FE and notice0D follow
commit. Same-bank is free. The four `/add*` commands share this bounded route; other chat/commands get an explicit unsupported notice.
Current reference chat UI blocks command prefixes: acceptance uses its real codec,
TCP session and notice decoder, without editing/fabricating UI state. Supported
policy and pending advanced gates: docs/CONFIGURATION.md and docs/ITEMS.md.

Stat-add commands require a closed NPC interface and confirmed durable owned-point
allocation. The world owner validates exact attribute/point conservation, updates
its actor after commit and emits money22FE plus MSG25 notice0D. Client attributes
refresh on relog, as the DarksTeam message requests; no unsolicited bulk F3/06 is
invented. Focused add-stats tests cover actual Wizard/Elf commands, lost HTTP
response, refusals, shared revision and reconnect; physical command UI is unverified.

Command Syntax values are .env-owned: Vault, four Add aliases and reserved Reset.
Blank/missing values use source names; source trailing spaces normalize. Invalid/
case-insensitive duplicate tokens stop startup. Usage follows the active token.
Add's one shared Enable and all Vault eligibility fields remain DataServer-owned,
so renaming does not bypass permission checks. No runtime INI files are loaded.
See CONFIGURATION.md for the exact DarksTeam field→env mapping and activation.

/reset (configurable syntax) calls authenticated DataServer reset persistence with
a closed NPC window. Confirmed success removes the actor, flushes position, leaves
the selection and sends final money, notice and native c105f10201 for real roster
reentry in the same authenticated session. Lost HTTP responses retry the same UUID.
Grandreset uses its own configurable syntax and the same verified cleanup/reentry
path, with independent Enable in DataServer. Supported rules/limits and native
TCP evidence: docs/RESET.md. No live bulk stat refresh or full Windows-binary
parity is claimed.

Optional reset/grandreset PK cleanup is validated before acknowledgement and
uses the existing post-cleanup roster/reentry path. F3/03 offset44 exposes PK3
after a successful clear; failed commands keep the actor and PK. Native TCP
coverage includes both commands and lost HTTP response retry; see docs/RESET.md.

Standalone /pkclear stays selected, uses the DataServer's independent .env policy
and sends source F3/08 to the owner/visible peers after durable commit. Current
reference NativeSession keeps that packet opaque; server PK restrictions update
immediately and real reentry confirms the new PK. Native two-peer acceptance
and exact packet/source evidence: docs/PK-CLEAR.md.

M6 population: validated operator JSON in MU_MONSTERS_DIR (Compose /config/monsters)
feeds normal terrain-aware spawns and real C2/13/C1/14 visibility, bounded to400
creatures per view. MU_MONSTERS_ENABLED defaults1; source MonsterHp reduction is
MU_MONSTER_HP_REDUCTION_PERCENT (default0). Invalid data refuses startup; unplaced
source positions are omitted and counted in startup warnings. AI/combat/respawn/
progression/drop are pending. Full data/packet evidence: docs/MONSTERS.md.

Active merchant/vault section0 rows now come from the same operator Spawns.json.
NPC configuration remains active when monsters are disabled; invalid/missing
JSON refuses without reading legacy MonsterSetBase.txt. Source IDs/shops/packet
parity and a real purchase from a JSON-relocated NPC are checked under audio.
