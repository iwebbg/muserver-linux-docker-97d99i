# Roadmap

Each stage ends in a reviewable local commit with focused checks under audio.
The target is a playable server; the repository is not yet a working full game.

| Stage | Deliverable and acceptance                                                                                                                  |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| M0    | Project skills, architecture and verified bounded test runner                                                                               |
| M1    | TCP framing and ConnectServer: hello, list, selection; malformed/fragmented input tests                                                     |
| M2    | PostgreSQL legacy schema preserving all fixture names, constraints and defaults; catalog verification and website query compatibility audit |
| M3    | Session/authentication, account locks and disconnect cleanup; real client login, no fabricated success                                      |
| M4    | Character list/create/select, Lorencia admission, two-player visibility, movement and durable reconnect                                     |
| M5    | Item definitions, shop formats including excellent field, inventory/equipment/vault; atomic buy/sell/trade and duplicate prevention         |
| M6    | Terrain/gates, NPC/monster spawning, AI, combat, skills, death/respawn, EXP/drop                                                            |
| M7    | Party/guild, Blood Castle/Devil Square and DarksTeam /add* /reset /grandreset, VIP/quests/events                                            |
| M8    | Compose integration, bounded representative load/restart tests, client and website acceptance                                               |

Architecture: connect-server, auth-server, game-server, data-server and PostgreSQL
share a Compose network. Add implemented services incrementally; do not ship
healthy placeholders for unimplemented roles. World state stays in game-server;
internal APIs may be new, external MU packets retain compatibility. Browser
transport uses the existing client's gateway until a separately verified change.

The GameServer starts as ONE process/container with bounded worker_threads,
not replicated instances or additional public GameServer ports. Keep one
authoritative simulation owner; offload measured CPU tasks through bounded
queues with stale-result checks. Async/await alone does not parallelize work.
One zone/world owner serializes actions. Async database waits must not permit
interleaved mutations of the same inventory/session. SQL transactions and
idempotent operations are required for currency/item transfers; no database
query per movement tick. Durable critical transfers precede success replies.

Compatibility inputs (read-only):

- `/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer`
- `/home/zdev/Downloads/muserver 97d+99i` (Darksteam 97d+99i including modified Stadium terrain)
- `/home/zdev/Downloads/DarksTeam 97d99i Client` (original Windows client/resources)
- `/home/zdev/Documents/GitHub/iwebbg/muonline-client-97d-99i` (unfinished web client)
- `/home/zdev/Documents/GitHub/iwebbg/muonline-web-laravel/tests/Fixtures/SqlServer/97d99i-schema.sql`

Keep DarksTeam behavior distinct from base 0.96.40 behavior. Unconfirmed details
are open work, not permission to guess a packet, stat formula or event reward.
The web client is incomplete: missing UI/protocol support does not define the
server feature scope. Consult the supplied C++ source and original Windows client
resources; distinguish base-source behavior, DarksTeam data and verified Windows
behavior. Resource inspection alone does not prove executable/runtime behavior.

Service layout follows the separate backend packages in the owner's uptime-app:
services/connectserver owns its protocol/socket/config/runtime; services/dataserver
owns its pool/migrations/persistence. Each builds only its directory with its own
package-lock. services/authserver owns credential/session persistence; services/gameserver
owns TCP login and the future world. Each has an independent package and Docker
context. Bounded path worker_threads now support normal monster roaming; real DB-backed character entry and basic movement are implemented.

Operator policy is externalized through .env; see docs/CONFIGURATION.md.
Native one-point stat allocation is active alongside bulk /add* commands, using
the same owned points and MU_MAX_STAT cap without command eligibility/Zen fees.
Source natural MP/AG recovery is active through MU_MANA_REGEN_ENABLED=1; accessory
HP, other consumables, buff effects and other skills remain separate work.
Ordinary mana potions452..454 recover MP atomically; HP potions448..451 consume
into transient FillLife with durable one-second recovery. Native resting actions
108/109/110 now restore ordinary HP/MP every fifth resting second.
MaxLevel and per-class point policy now feed the durable EXP/level-up API.
Normal PvE kill/contribution awards now use the durable EXP API; ordinary drops are active within COMBAT.md scope. Owned targeted Wizard/MG spells2/3/4/7/11/17 are active with durable MP/staff costs;
source speed-detection counters/penalties and opt-in kicking cover normal attacks
and these spells, with DarksTeam ignore/kick defaults0. Plain scrolls15/1,15/2,15/3,15/6,15/10
now teach2/3/4/7/11 with atomic Inventory/MagicList persistence. Source Pasi254/shop2
now supplies those scrolls and13 equipment rows, including source staff durability;
other skills and
full combat remain M6 work. Item/shop/event bag/skill tables use commented named JSON in config/items, shops,
eventitembags and skills; terrain stays binary in config/maps. config:validate checks all
four table types; event/drop activation remains separate. Reset/grandreset JSON rules with named fields are loaded and
validated by DataServer from config/commands; /reset executes the documented
supported subset, and /grandreset adds owner-confirmed exact reset consumption
with atomic rewards (docs/RESET.md). Remaining ambiguous/item policies are pending.
Event and other text .dat configuration tables migrate to JSON as their systems
are implemented. Command switches/syntax stay in .env. See CONFIGURATION.md for
activation status. Hot reload remains separate future work.

Nonzero gate warps between maps are active (docs/GATES.md); Wizard Teleport and the Flame/Twister/Evil Spirits/Hell Fire/Blast/Inferno 1E/1D skills are active; Mass Teleport and /move remain pending. M6 is partial: normal monster JSON/spawn/viewport and roaming with bounded path
workers plus ordinary PvE damage/death/durable kill EXP and normal monster
respawn are active. Normal targeting/chase is active. Ordinary monster attacks
are opt-in via MU_MONSTER_ATTACKS_ENABLED=0 by default: durable HP/armor wear,
source damage/reaction/death packets, durable normal player respawn and source1HP
reentry, delayed physical hit-stagger and ordinary attacked0/escape are implemented.
Lightning3 now produces shared message2 with source resistance and150ms/stand/path rules;
other producers remain pending. Ice7 now applies cold with source resistance,
no-refresh RNG, movement/AI delays, expiry and viewport/cancel packets; its
plain scroll486 is learned and traded atomically. Poison1 now applies the
source 20-call poison with resistance, periodic HP loss, cold priority and normal
kill contribution; its plain scroll480 is learned and traded atomically. Ordinary manual ground drop/pickup is active with durable serial ownership and restart recovery (ITEMS.md). Ordinary lethal HP/armor/EXP/carried/loaded-vault Zen and item loss now commit atomically (COMBAT.md). Native ground Zen/valuable pickup and durable private mixed item/Zen awards are ready (ITEMS.md); ordinary common/excellent/Zen kill production now uses800ms message1 and durable mixed awards. Monster spells, other skills/effects, remaining scroll/orb learning and event/quest overrides remain. Scope and source/data boundaries: docs/COMBAT.md and docs/MONSTERS.md.

M8 includes owner-requested load acceptance with200–300 simultaneous protocol
players, realistic mixed actions, dense/distributed views, reconnect/restart cases,
latency/resource measurements and durable data/serial audits. Run under the shared
audio budget with isolated fixture accounts/database. Full scope and evidence:
[LOAD-TEST.md](docs/LOAD-TEST.md). The harness/results remain planned.
