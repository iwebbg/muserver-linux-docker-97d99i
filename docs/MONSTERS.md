# M6 monster population and roaming

GameServer now owns a normal monster population and real creature visibility.
Normal roaming runs through bounded path workers and the authoritative world.
Ordinary PvE attacks, monster death and durable contribution EXP are active; see
COMBAT.md for their exact scope and acceptance. Normal target selection/chase and monster respawn are active below. Ordinary monster
damage is opt-in via MU_MONSTER_ATTACKS_ENABLED=0 by default (COMBAT.md). Ordinary death penalties are active under that opt-in (COMBAT.md); monster
spells, other skills/effects and event/quest drops remain pending. Ordinary monster
drops and four targeted player spells are active (COMBAT.md). No persistent database or reference client is changed.

## Operator files and settings

Edit `config/monsters/Monster.json` and `config/monsters/Spawns.json`. Compose mounts
them read-only into GameServer at `/config/monsters` and passes internal
MU_MONSTERS_DIR. Recreate GameServer after edits. Direct launches must set that
path explicitly when the container default is unavailable. Neither file is
rewritten by config:import. The original Monster.txt/MonsterSetBase.txt remain
read-only references; no runtime legacy-text parser is introduced.

| .env                            | Default | Active effect                                                        |
| ------------------------------- | ------- | -------------------------------------------------------------------- |
| MU_MONSTERS_ENABLED             | 1       | 0 disables normal monsters; NPC JSON stays active; 1 spawns monsters |
| MU_MONSTER_HP_REDUCTION_PERCENT | 0       | 0..100; source MonsterHp reduction                                   |

Both values are validated before startup; blank/invalid values refuse. Source
commonserver.cfg MonsterHp defaults0. Reduction uses the float32 arithmetic in
MonsterAttr.cpp: HP minus truncated (float HP/100 × reduction). At100%, no live
entity is created when calculated HP is nonpositive. This is not a multiplier.

Monster.json contains175 rows retaining all28 MonsterAttr.cpp source columns.
The numeric property names follow source semantics: id/rate/level/hp/mp,
damageMin/damageMax, defense/magicDefense, attackRating/blocking, moveRange,
attackType/attackRange/viewRange, moveSpeed/attackSpeed, regenTime, attribute,
itemRate/moneyRate, maxItemLevel and monsterSkill. name is text; resistances is
an ordered four-value array. Source names are preserved losslessly, including
the legacy degree byte in Goblin°. JSON uses UTF-8. Rates/skills/resistances are
loaded metadata for later gameplay paths; loading them grants no effects/drops.

Spawns.json contains2156 ordered rows. section is the original0..4 arrangement;
each row has definition, map, distance, x/y and direction. Sections1/3 additionally
have endX/endY/count. Static0, radius2 and ranged1 normal spawns are active on
loaded maps below11 except Devil Square9. Sections3/4, NPC/event actors>=200 and
the source dormant classes44/53..56/76/78..83 remain inactive as monsters. Active
merchant roles also consume this JSON as described below. Blood Castle maps
11..16 are not activated by ordinary population loading. Missing optional terrain
leaves that map inactive; missing main terrain remains a startup error.

The runtime validates known fields, integer bounds, duplicate definitions,
four resistances, spawn shape and active references. Files are bounded regular
UTF-8 JSON files (<=1MiB each); unknown/missing fields, malformed data or invalid
active references fail startup with no legacy fallback. Definition objects and
spawn rows are frozen. Only the single GameServer world owns live coordinates/HP.

## Active merchant NPCs from the shared spawn table

The existing implemented merchants now consume section0 of Spawns.json as well:
253/map0→shop5,251/map0→shop0,243/map3→shop9,254/map0→shop2 and
240/maps0/2/3/4→vault11. Pasi254 at(118,113) offers the active ITEMS.md stock.
Existing
IDs, order, coordinates, stock mapping and viewport bytes match the source-text
reference. Supported merchants require distance0, direction0..7, byte XY, unique
map/XY and at most100 entries. Other NPC/event roles remain inactive.

Edit these rows in the host JSON and recreate GameServer. NPC changes remain
active with MU_MONSTERS_ENABLED=0. Both JSON resources are still required and
validated; disabling monsters does not disable shops/vaults or restore a legacy
fallback. World.load never reads MonsterSetBase.txt. A pure legacy-text comparator
is retained for source tests only; original files stay untouched. Invalid/missing
JSON refuses startup. Existing live worlds keep their loaded snapshot.

`node tools/testing/limited-check.mjs npc-json` runs25 focused checks under audio:
source merchant ID/stock/packet parity, invalid/duplicate supported rows, active
operator changes with monsters disabled, no fallback on missing JSON and real
NativeSession shop purchase from a relocated JSON-only NPC. Affected monster,
configuration, commerce/ammo and vault slices also pass. No broad suite rerun is
needed until the next ten-task boundary.

## Placement and visibility

Placement follows MonsterSetBase.cpp: section1 uses half-open rectangles and
max(1,end-start); section2 preserves both the load-time BYTE jitter and subsequent
+/-3 placement jitter. Direction-1 draws0..7. Random placement rejects safe1,
blocked4 and wall8 terrain bits, with100 attempts. Fixed section0 keeps its point
but must be inside loaded walkable terrain. Population attempts cap at4200 and
monster IDs512..4711 avoid existing merchant and player ranges.

Some supplied Dungeon coordinates fail placement on the supplied terrain. Source
gObjSetPosMonster returns false while its caller continues; this implementation
retains those rows in JSON and World.unplacedMonsterSpawns but omits their live
entity. Startup logs monster_population_loaded and monster_spawns_unplaced counts.
A sampled run placed about2.9k monsters and left39 unplaced; counts can vary with
random initial jitter. It does not repair source positions, silently move them to
another region or claim Windows fallback parity. Respawn work must address
pending placement explicitly.

Source PMSG_MONSTER_VIEWPORTCREATE is12 bytes inside C2/13. IDs are BE with create
flag, class is a byte, effects are zero, current/target XY match at spawn, and
direction occupies the high nibble at row10. Example Spider512 at100,100/dir2:
`c200111301820003000000646464642000`. This is the existing real-client creature
layout, not a merchant/shop surrogate. Monster IDs are never admitted as NPCs.

Players see living monsters on their map within15 cells per axis. The current
reference decoder's400-creature budget includes merchants; removals precede all
additions, and create batches cap at255 records. Dense views retain stable ID
order. Leaving range/removing the last monster emits the source C1/14 removal.
This is a bounded implementation policy, not proof of the customized Windows
viewport selection order. Normal roaming is described below; visibility alone does not implement combat.

## Evidence and limits

`node tools/testing/limited-check.mjs monsters` runs12 focused checks under audio,
including the existing operator configuration slice. It compares all source
columns/rows to checked-in JSON, rejects invalid files, checks source placement
and HP arithmetic, exercises actual terrain population, decodes golden create/
removal packets and tests the full400-row removal-before-add boundary. Compose
ownership/read-only mounts and actual NativeSession Spider appearance/reentry
are verified without fake client state. No browser rendering or Windows executable
acceptance is claimed. Existing M4/M5 test fixtures explicitly disable monster
population; M6 tests enable it and provide real operator resources.

The ten-task regression at1d33752 passed all166 tests from48 service/tool files,
TypeScript, Compose and full formatting under one audio lease (108s,524MB peak,
no OOM). It supplements targeted M6 acceptance; it does not prove AI/combat or
physical browser/Windows execution, which remain separate work.

## Active roaming and workers

Normal monsters with nonzero attribute/moveRange and positive spawn distance
alternate rest/roam decisions, following gObjMonsterBaseAct/MoveAction. Targets
use BYTE coordinate wrapping, up to10 draws, low terrain bits1/2/4/8 rejection,
and floor Euclidean distance from the initial actual position <= spawn distance.
Failed target search waits1000ms; rest/accepted target waits500ms. Normal player targeting/chase is active below; summons/trap AI remains pending.

The path algorithm follows common/ZzzPath.h and MapClass::PathFinding2, with
backtracking, a second partial-route fallback and at most14 nodes. Path terrain
rejects raw attributes>1; safe1 can therefore be crossed, although it cannot be
chosen as a roaming target. Stand snapshots reserve other live monsters' route
endpoints/current cells. The owner rechecks actor identity, life, start coordinates,
all route cells/steps and current reservations before accepting an async result.
Workers never mutate actors. Removed/replaced/dead/relocated identities reject
stale replies. Invalid/overflow paths yield no movement; no teleport is fabricated.

Active user.cpp MoveMonsterProc forces ordinary monsters to400ms/cardinal and
520ms/diagonal, with strict elapsed > duration and one step per tick. The older
commented thread uses1.4 and is not the active rule. Monster.json moveSpeed is
retained metadata; it does not override this active source behavior. The final
direction and C1/10 endpoint are announced when accepting a route; current XY
advances gradually. A new viewport contains current XY and the pending endpoint.
Delay/freeze effects and summoned movement speed need their future effect systems.

| .env                             | Default | Active effect                                                |
| -------------------------------- | ------- | ------------------------------------------------------------ |
| MU_MONSTER_AI_ENABLED            | 1       | 0 stops normal roaming/chase; population/respawn stay active |
| MU_SIMULATION_WORKERS            | 2       | 1..4 actual path worker_threads in the single GameServer     |
| MU_SIMULATION_QUEUE_LIMIT        | 128     | 1..1024 total queued/in-flight jobs; overflow refuses        |
| MU_MONSTER_AI_DECISIONS_PER_TICK | 64      | 1..1024 actors examined per50ms tick, round robin            |

These are validated runtime controls, explicitly forwarded only to GameServer;
they are not claimed as DarksTeam INI fields. Workers start lazily, share bounded
terrain snapshots and receive only immutable job data. Each job has a5s deadline;
worker failure/deadline fails the pool closed and the next world tick refuses
simulation. Shutdown resolves pending jobs and awaits thread termination. No
service replicas, movement SQL or hidden container processes are added.

`node tools/testing/limited-check.mjs monster-motion` runs17 targeted checks:
602 deterministic paths against a compiled read-only C++ header, real worker
queue/snapshot/shutdown behavior, strict timing/no catch-up, owner stale-result
and terrain/reservation checks, round-robin fairness, environment/Compose controls,
viewport bytes, actual NativeSession movement over TCP and unchanged durable hero
state. The C++ harness zero-initializes PATH storage: the source can read before
Dir after backtracking; TypeScript bounds that undefined read to zero. Agreement
in these cases is evidence for this bounded policy, not universal executable
parity for undefined memory. Types pass under audio. Browser animation/Windows
execution and representative load acceptance remain unverified.

## Normal monster respawn

Normal population monsters now return through the authoritative world tick after
strict elapsed > Monster.json `regenTime` seconds ×1000 +1000ms. Both the DWORD
delay and GetTickCount-style elapsed subtraction retain32-bit wrap. The owner
checks this on its50ms tick; no exact Windows scheduler cadence is claimed.
Current viewers receive removal14 before any new create13 for the same ID. A
new object with full reduced maxHP fences old path jobs, accepted attacks and
contribution ledgers. Repeated kills can grant separately persisted EXP.

Placement reuses the same stored Spawns.json row as startup: fixed0, half-open
rectangle1 or signed ±3 jitter2, with at most100 random attempts. Section2's
load-time BYTE jitter is retained and is not applied a second time on each
respawn. Direction remains the last direction, as gObjMonsterRegen does not roll
it again. The fixed-position available/valid-terrain policy remains the startup
policy; the base GetPosition directly accepts a fixed source coordinate.
Failed placement removes the corpse and restarts the full death interval,
without announcing a live monster in an invalid cell or recreating a corpse.

Class43 uses the source random map0/2/3 and100 attempts inside [10,240)².
An unavailable selected map refuses this attempt; it never silently chooses a
different map. A failed43 attempt does not announce the source's internal dead
map change. Event maps/templates, dormant44/53..56/76/78..83, NPCs and summons
remain outside normal respawn. Event-specific lifecycle and boss/shield links
remain separate work. No extra scalar setting or runtime legacy table is added;
edit the per-monster `regenTime` in Monster.json and recreate GameServer.
Respawn stays active with roaming disabled; the AI switch controls roaming/chase.

The source resets NextActionTime to5000 while retaining CurActionTime. The
roaming owner carries its last decision clock into the new identity. A long
regen interval can therefore exhaust that delay before the monster returns;
there is no invented fresh five-second pause on every respawn.

Thirty-one focused checks pass under audio, including seven new lifecycle checks:
300 placements/RNG counts against compiled actual GetPosition/GetBoxPosition/
gObjMonsterRegen functions; DWORD/strict boundaries, placement retry, dormant/map
exclusions, retained AI clock, pending attacks across actual respawn, corpse
cleanup and real native TCP kill →14/13→ second kill with durable leveling.
Existing monster spawn/roaming and ordinary PvE acceptance also pass. No broad
regression is repeated for this first task after the227-test baseline; full
client rendering and representative load remain M8 acceptance work.

## Normal target selection and pursuit

MU_MONSTER_AI_ENABLED now activates normal player targeting and pursuit alongside
roaming. Each monster maintains20 stable perception slots. Candidates use the
source InitFrustrum/CheckViewport polygon clipped to the15-tile square, same map
and selected actor identity. Ascending actor IDs fill free slots; departing or
reselected actors free their slots. The nearest living non-GM target wins only
when floor Euclidean distance is strictly less than Monster.json viewRange.
Equal distances retain the first viewport slot. CtlCode bit8 maps the source GM
immunity. Teleport, summons, guards and event targeting need their own systems.
The source polygon currently governs monster AI; player/NPC wire visibility
still uses the existing rectangular viewport.

Ordinary BaseAct idle/angry/delay decisions retain the rest/roam draw,30-decision
aggression window, seven-neighbor pursuit fallback and prior delay when a wall
blocks an in-range target. AttackType>=100 adds2 to attackRange. In pursuit,
moveRange0 alone does not prevent movement and the spawn roaming leash is
bypassed while angry. Safe in-range targets clear readiness. Source CheckWall
raster checks bit4, including both endpoints; candidate/path traversability has
its separate terrain/stand checks. Runtime short range/type fields retain the
source signed16 projection; operator JSON source values remain unchanged.
Roaming/pursuit randomness uses15-bit raw modulo draws rather than scaling a
floating draw directly to each range.

The existing bounded path workers and round-robin decision budget carry pursuit
routes. The owner validates path cells, current monster/target identities and
target coordinates again after the worker returns; moved/reselected/disconnected/
dead/GM targets reject stale replies. Accepted paths advance with the existing
strict400/520ms movement. A disappearing selection cancels its active pursuit
and sends native11 with the current position. It cannot transfer a route to
another hero reusing the numeric ID. Stand snapshots now include live players'
reserved movement endpoints as well as other monsters' endpoints. Player current
positions are advanced before monster decisions; there is no movement SQL.

Attack readiness now queues ordinary monster damage when the separate
MU_MONSTER_ATTACKS_ENABLED opt-in is1. HP/armor commit before damage/death packets;
source reaction flags are supported. Normal automatic player respawn is active; it defaults0 until death
penalties exist. Delayed physical hit-stagger and ordinary attacked0 targeting/escape
are active (COMBAT.md). Monster spells, summon/event targeting and event/guild
player lifecycle remain pending. Exact admission/queue/source evidence: COMBAT.md.

Thirty targeted audio checks pass, including seven new AI checks:600 cases
against actual compiled BaseAct/SearchEnemy/GetTargetPos/MoveAction/CheckWall,
source-derived frustum vertices and1089 polygon cells, strict nearest/cap/tie
rules, worker pursuit beyond a zero spawn leash, stale selection/coordinate/
life/GM fences, native TCP chase endpoint and a second observer receiving the
stop correction on disconnect, with unchanged durable HP/EXP. Vectors: monster512
to(104,100)/dir3 is c108100200686430; stop at(101,100) is c1071102006564. The
comparison stubs unrelated guard/summon/event hooks and bounds terrain reads;
it is not execution of the customized Windows binary. Existing movement/respawn
checks and TypeScript also pass. Full regression remains at the ten-task cadence.

Ordinary PvE attacks passing accuracy enqueue source attacked0 alongside stagger4 in
one bounded ten-slot queue. Message0 preserves the source−1 recall condition,
stand-aware CheckWall2 and attribute2 escape immunity. Escape accumulates a
signed-short goal three cells away per800ms decision, then uses ordinary path
workers and movement10. It keeps an already accepted route; stale roaming replies
cannot overwrite a newly acquired target. Thirty focused and24 adjacent audio
checks pass, including1000 compiled handlers and actual native chase/hit/escape.
Exact source quirks, activation and remaining event/summon scope: COMBAT.md.

## Prepared delayed knockback2

MonsterMotion supports Lightning3 and owner-injected message2 on the shared ten-slot queue.
The150ms reaction checks live identities/current caster direction, terrain and
stand occupancy, and sends plain11 after accepted displacement. Full queues
replace the first active2 entry without the requested delay; this applies to
new0/4/1/2 messages equally. Lightning queues2 after a committed cost, including accuracy misses, when thunder
resistance permits its effect. Other producers remain pending.

Existing monster paths keep their absolute points and400/520ms clock as in
MoveMonsterProc; source position11 TX/TY/stand survives until a new path. Worker
tokens from before displacement are fenced even if the monster returns to its
old XY. Stand updates are shared within the tick. Corpses, stale owners, event
maps11..16, traps/summons and disabled simulation do not move in this ordinary
scope. MU_MONSTER_AI_ENABLED governs the reaction, with no new scalar
or table. Source arithmetic/queue/native packet evidence and explicit scope
limitations: [COMBAT.md](COMBAT.md#prepared-ordinary-monster-knockback-message2).

## Ordinary monster cold

Owned targeted Ice7 applies ten-call cold to an existing live monster after
its atomic MP/AG/staff cost. Cold resistance uses Monster.json resistances[0];
already-cold targets skip resistance RNG. Reapplication
refuses without refreshing the count. Active paths keep their absolute points
and step clock; ordinary400/520ms becomes700/910ms with strict elapsed>duration.
AI uses the existing decision deadline plus800 while cold is active; expiry
removes that addition immediately, without changing the saved deadline. Pending
path work retains its existing identity/origin guards.

The global one-second lifecycle decrements once per call, even on corpses and
with AI disabled; missed seconds never burst. Viewport13 carries source flag2
in its aligned little-endian WORD at record+4. Expiry clears flag2 and emits
plain1B/skill7/targetBE to current viewers. Caster departure does not cancel cold.
Respawn clears the inherited bit and drops the old object's counter; replacement
and shutdown cannot send a stale cancellation for a reused ID. No SQL state or
resource changes are needed. Prepared poison now pauses cold by source else-if priority; other
producers remain separate work; see [COMBAT.md](COMBAT.md#ordinary-monster-cold).

## Prepared ordinary monster poison

The owner-only Poison foundation applies20 calls without refresh, view flag1
and a shared status attacker. Seven source float32 losses occur on calls2/5/8/
11/14/17/20, without damage packets for ordinary monster targets. Positive live
loss joins the normal kill contribution ledger; expiry emits plain1B/skill1.
Poison pauses cold through its final call, so simultaneous poison/cold ends at
20/30 calls. Successful Ice changes the shared attacker, matching source.
HP continues after caster departure; contribution identity checks prevent reused
player IDs from inheriting credit. Respawn clears both inherited view bits and
old status counters. No SQL or resource mutation occurs per pulse, and AI-off
still runs the lifecycle. Poison casting/resistance/scroll activation remain
pending. Full source and native evidence: [COMBAT.md](COMBAT.md#prepared-ordinary-monster-poison).
