# M6 combat foundation

GameServer derives source combat profiles from its own validated snapshot of
config/items/Item.json, mounted read-only. The world owns profile caching and
invalidation on level/stat/inventory changes. No runtime source is imported from
DataServer. Ordinary PvE is active; opt-in ordinary monster damage is described below.

The supported projection follows common/zzzitem.cpp CItem::Convert/PlusSpecial/
ItemDefense and Source/UserCalc.cpp gObjCalCharacter: ordinary worn slots0..6,
class base damage, equipment/+level/luck/additional, durability penalties, shields,
full-set defense/blocking, weapon/glove speed, dual wield and+1/+2 ammo bonuses.
Skill/excellent/accessory effects remain unsupported and return no profile,
rather than counting such items as ordinary gear. This matches the present M5
wear restrictions; their full effects/casts remain required roadmap work.

The player's real hit rate comes from UserAttack.cpp (level*5 + dexterity*3/2 +
strength/4), distinct from the legacy UserCalc attack-rating field. The latter is
retained in the profile for evidence. Durable data/HP and protocol replies are
not changed by deriving a profile. No SQL runs per computation/movement tick.

commonserver.cfg source threshold settings are validated .env fields forwarded
only to GameServer: MU_ATTACK_SPEED_TIME_LIMIT=800,
MU_MINIMUM_ATTACK_SPEED_TIME=200 and MU_DEC_TIME_PER_ATTACK_SPEED=5.33. Integer
fields allow1..60000ms; decrement0..1000 with up to4 decimal places is stored as
float32. The source formula uses magic speed twice for Wizard, attack speed for
other classes, with the configured floor. This prepares the detection threshold;
the legacy penalty/count state machine remains pending. Normal PvE admission is
active as described below; no new hard attack cooldown is invented.

## Evidence and limits

The combat-profile target runs20 focused checks covering the new profile and
existing native character/shop/moving-monster slices. Its seven core checks
include551 deterministic loadouts compared field-for-field with compiled,
read-only CItem::Convert, PlusSpecial, ItemDefense, ItemGetDurability and
UserCalc gObjCalCharacter function bodies. The harness stubs unrelated price,
reward and unsupported effect dependencies for this ordinary-equipment scope;
it does not execute the Windows server binary.

The comparison exposed a float32 boundary: at maximum durability70, the source
30% threshold is slightly above21. Durability21 therefore belongs to the lower
band. Both threshold multiplication and subsequent wear penalties preserve
float32 arithmetic. Class/hand/ammo/full-set/broken-item combinations retain the
source's behavior, including bonuses whose presence is checked independently of
whether a broken item contributes its ordinary defense.

GameServer and DataServer load the same Item.json via independent service-owned
readers. Item edits require recreating both services; shop-only edits require
DataServer. The world caches immutable profiles, invalidates on relevant hero
changes, and refuses stale actor identities. Missing/invalid item JSON fails
startup. No new public database fields, protocol packets or rewards are introduced.
Normal PvE admission, damage, resource costs and durable kill EXP are active below.
Monster damage and ordinary death penalties are opt-in below; event/quest drop overrides and complete equipment effects remain work. Source parity for profiles does not prove a playable combat
loop, physical client rendering or300-player capacity.

## Normal-hit resolver and packet contract

The player normal-hit resolver now follows the gObjAttack accuracy/defense/minimum
block and gObjGetAttackDamage. It preserves source15-bit raw random draws,
modulo sampling and draw order: hit check, optional critical check, then both hand
draws. Below target blocking, only raw%100 values0..2 hit, and resulting damage
is reduced to20%. Critical uses each hand's maximum; dual-wield hands are summed
before subtracting defense once. The existing profile already applies each
hand's55% factor. Wear eligibility is recorded before accuracy reduction/minimum
clamping, exactly where the source calls weapon wear.

The minimum check is literal: level/10 truncation with the source conditional.
At levels1..9 an exactly zero result remains zero; a negative result becomes1.
Miss sends zero damage with flag0x20. A critical supplies0x80 even when defense
reduces the final result. Unsupported buff/excellent/wing/pet effects are still
outside this resolver's ordinary-equipment scope.

Normal requests are direct C1/7/15/targetBE16/action100/direction, rolling XOR
only. The parser also requires the original wire marker to prevent accepting an
encrypted request merely because decryption restored C1. Source vectors:

- Request Spider512/dir3: c1071502006403.
- Critical damage200 on512: c10715020080c8.
- Actor4800 attacking/dir3: c1071812c00364 (peers receive this action).
- Death512: c105170200.
- Kill experience template: c109160200345600c8 for EXP0x123456/damage200;
  its EXP field is the source low16 bits. Actual egress encrypts opcode16 as C3,
  using the same sequenced sender as shop/vault replies.

GCDamageSend stores low16 damage bits and masks the upper three only when a
source damage flag is supplied. The supplied original-client decoder uses12
amount bits. For example server damage5000 (0x1388) decodes to amount904/flag1.
The server arithmetic is not silently capped to match that display. This records
the source/native-format limit; high-stat UI compatibility remains acceptance
work, not a proven full-width damage display.

Six normal-combat checks pass under audio:1200 deterministic cases match the
compiled read-only source damage function and accuracy/minimum block, including
random draw counts; boundaries/invalid state, native request encode/server decode,
source packet vectors, original-client receipt decoding and actual C3 cipher/
sequence round-trips are covered. Only Windows exception syntax is adapted for
the Linux harness; validated cases do not enter those error branches. TypeScript
passes. These arithmetic/transport primitives now feed the active ordinary PvE path below;
they do not establish full combat/effect or Windows executable compatibility.

## Durable normal-attack resource costs

The authenticated DataServer `/characters/combat-cost` operation is now available
for the live normal PvE attack handler. It binds the selected lease/epoch, shared
inventory revision, request UUID and SHA256 of the entire760-byte inventory.
It applies at most one ammo decrement and one worn-hand durability decrement,
inside the locked Character/lease transaction. No arbitrary bytes, item transfer,
Zen, skill, HP or reward mutation is accepted by this operation.

Elf crossbows4/8..14 and4/16 require bolts4/7 in the left hand; bows4/0..6 and4/17
require arrows4/15 in the right. Missing/zero/wrong ammo refuses both changes.
The last ammo sends2A(quantity0) then28(delete) and clears its complete10-byte record;
a broken weapon remains stored
at durability0. Other item bytes, serials and opaque bytes8/9 stay unchanged.
Wear-only requests must select the source's physical hand; dual-wield Knight/MG
can wear either hand. Source gObjWeaponDurDown omits left4/17 from the wear branch,
so that bow consumes ammo but is not assigned invented weapon wear. Unsupported
skill/excellent/accessory effects remain refused consistently with the profile.

Success increments the existing027 revision and caches the committed inventory/
changes; exact retries return the same JSON outcome. Reused UUID with a different
payload, stale revision, wrong account/token or selected epoch refuses. SQL
failure rolls back inventory, serial locations and receipt together. No serial
is allocated or recycled. Position checkpoints cannot overwrite these changes.

The GameServer wear helper ports normal/bow/staff counter arithmetic. The source
WORD counter wraps, and exceeding564/780/1050 resets it to0 and decrements exactly1,
discarding excess. Its inputs are the source original damage/magic and additional
bonus after wear; normal staff attacks use the staff formula as well. The live
world tracks these counters by item identity across durability changes, repair
and bag moves. Identical unnumbered legacy weapons conservatively share a counter;
serialized weapons remain distinct. Counters are transient per selection, as
there is no persisted CItem counter field. Removing an item from the inventory
drops its counter on the next attack; vault/trade counter transfer is not claimed.

The combat-cost target passes6 focused checks under audio:1000 deterministic
cases against compiled actual CItem wear/state functions; strict thresholds,
WORD wrap and hand selection; exact byte conservation/removal/refusals; real
HTTP authorization/body validation; eight identical concurrent retries; changed
payload/stale/shared-revision rejection; SQL trigger failure rollback; different
request races; unchanged Zen/serial ledger and single remaining ownership.
TypeScript and the affected combat-profile reference checks also pass. No public
schema or persistent account is changed. The live ordinary attack path consumes this API; full skill/effect/PvP combat
remains outside this slice.

## Received damage and armor wear foundation

Authenticated `/characters/received-damage` is an internal DataServer operation;
the opt-in ordinary monster attack handler now calls it. It accepts trusted positive
integer damage, expected current Life, inventory SHA256, optional wear slot0..6,
selected lease/epoch, shared027 revision and request UUID. It subtracts using
source float32 arithmetic, floors HP at0 and optionally decrements exactly one
ordinary shield/armor durability byte. Broken gear stays stored. It never accepts
replacement inventory/HP, moves items or changes Zen, EXP or serial ownership.

HP, armor and receipt commit in one locked transaction. Replays compare both
committed HP and full inventory; altered payloads, stale revisions/selections and
external HP edits refuse. GM bit8, dead heroes, stale expected HP/hash and
unsupported worn effects refuse without partial mutation. HP-only hits do not
write Inventory. HP0 now dispatches source death17 in the opt-in path. Normal player respawn is active below; ordinary death penalties are integrated below.

GameServer armor helpers follow UserAttack.cpp gObjArmorRandomDurDown and
common/zzzitem.cpp CItem::ArmorDurabilityDown: one15-bit draw modulo7 without
rerolling empty positions, hands restricted to shields, attacker minimum damage
divided by original item defense times the first allowed class factor (shield5,
Wizard/Knight3, Elf2, MG7), plus the current additional bonus. The transient WORD
counter wraps; strictly exceeding69 resets it and wears exactly1. It uses the
item's allowed classes rather than the wearing hero's class. The opt-in monster path consumes these helpers with item-identity counters.
Counters are transient per selection, as in the weapon-wear scope above.

The received-damage target passes9 focused audio tests:1000 compiled original
armor cases plus1000 existing weapon cases, selection/threshold/WORD boundaries,
float32 HP and exact item bytes, HTTP auth/input checks, lost committed response,
eight identical concurrent retries, competing IDs, shared-operation UUID refusal,
SQL rollback of HP/armor/receipt, unchanged Zen/serial ledger/locations, HP-only
writes, GM refusal replay and external HP edits. The shared reference harness now
uses the source BYTE class array, avoiding a truncated memcpy from int storage.
All7 affected combat-profile tests and TypeScript also pass under audio. No
schema migration, persistent database, client or Windows-runtime acceptance.

## Opt-in ordinary monster attacks

MU_MONSTER_ATTACKS_ENABLED defaults0, is validated as0/1 and is forwarded only to
GameServer. With1 and AI enabled, BaseAct readiness enters the target's existing
bounded session queue. At most one attack per monster is in flight; a full queue
skips the new intent rather than accumulating catch-up attacks. No session queue
awaits another. The decision clock retains source attackSpeed; no extra rate is
invented. Source HP/damage settings remain in Monster.json, equipment in Item.json.

Only attackType0 is supported. Classes66/73/77/89/95/112/118/124/130 always cast in
gObjMonsterAttack and remain excluded, as do nonzero/mixed attack types. Existing
population/event/trap gates still apply. The queued action rechecks actual actor
and monster identities, living state, loaded map/viewport, safe/wall cells, current
source attack range and line of sight. GM bit8 and unsupported equipment refuse.
The range recheck after queueing is an explicit admission fence. Once the durable
request starts, its admitted hit remains spent even if the monster then dies;
it cannot alter a replacement player selection.

UserAttack.cpp gObjGetAttackDamage's monster branch rolls accuracy, then one
inclusive min/max draw on hit. Monsters have no critical/dual-hand rolls. Low
accuracy retains the3% exception and signed32 multiply20/divide100; the literal
signed-short level/10 minimum is retained. Nonpositive signed-short levels and
zero attack rating refuse. Positive hits roll one armor position, then a25%
target reaction when damage>=5. No physical push packet is invented.

The immutable received-damage request binds current HP, inventory hash, shared
revision, UUID and selected epoch. One lost-response retry repeats all fields.
GameServer independently checks the exact float32 HP subtraction and at most one
durability byte before installing the reply. Item counters advance only after a
confirmed commit. Source Convert leaves zero base defense at0 even at+level;
armor wear now retains this boundary.

Attack18 broadcasts to monster viewers. Successful armor change sends owner2A
before nonlethal owner15; a miss sends15/flag20 with no DB operation. Lethal HP0
sends owner and current peers17 instead of15, freezes the route and refuses further
gameplay actions while still allowing heartbeat/normal close/switch. New viewers
do not create an already dying player. Delayed contribution EXP is not delivered
to a dead actor, preventing a queued level-up from reviving a corpse. This is a
Linux admission invariant, not proof of the complete source death-policy path.
Vectors: monster512/dir7 attack c1071802000764; miss player4800 c1071512c02000;
death player4800 c1051712c0. Existing native damage-width limits still apply.

Normal player respawn and ordinary death EXP/Zen/item penalties are implemented below.
Monster spells and remaining knockback/event reactions remain pending; attacks stay opt-in. The source
user.cpp character-load floor of1 HP/MP is now persisted atomically on selection,
so a dead hero can leave and reenter with matching SQL/actor/entry HP1; this is not
the automatic full-heal respawn below. No new public schema or persistent fixture edits.

The monster-combat target passes22 focused audio checks, including1200 actual
compiled monster-hit comparisons with signed-short level casts and RNG counts,
existing normal-hit/armor/received-damage checks, strict config/Compose wiring,
reply corruption, stale/GM/safe/wall/range/magic admission, in-flight coalescing,
reaction order, late identity changes, dead viewports and SQL floor rollback.
Real NativeSession TCP with two participants covers lost committed response, exact
replay, armor breaking, private damage/public action/death and SQL1HP reconnect.
Twenty adjacent PvE/chase/character tests also pass; TypeScript passes. Evidence
is isolated TCP/source acceptance, not physical UI or Windows executable parity.

## Delayed physical monster hit-stagger

Ordinary player hits of at least5 damage now consume the source raw15-bit
rand()%26 reaction draw after weapon-wear arithmetic. A successful draw queues
monster message4 only after durable costs and the final living-monster identity
check. Failed costs, misses/minimum hits below5, kills and replaced IDs cannot
stagger a new monster. The admitted RNG result remains fixed across a DB wait.

The queue follows user.h MAXMESSAGE10 and user.cpp gObjAddMsgSendDelay/MsgProc:
first free entry, deadline DWORD(now+100), strict literal DWORD now>deadline,
stable slot dispatch order. A full queue containing only message4 drops the new
one; it has no replaceable2/6/7 slot. The literal comparison retains the source's
wrap behavior rather than adding an undocumented timer correction. Queue keys
are monster object identities, so death/respawn/ID reuse cannot inherit messages.
Disabled simulation does not queue or execute this AI work.

The actual gObjMonsterStateProc case4 sets emotion3/count1. Existing BaseAct
stagger decisions decrement that count and keep NextActionTime400, then return
to ordinary behavior. They preserve the source reset to idle when no target is
held. No new teleport, damage packet, physical push or forced route cancellation
is introduced. Ordinary attacked-message targeting/escape is implemented below;
spells, summon/event reactions and intrinsic weapon effects remain separate.

Thirty-one focused audio tests pass, including all32768 modulo draw outcomes,
600 operations against compiled actual add/dispatch/message4 functions, strict
100ms/400ms clocks, old-object fencing, cost refusal and a target replaced during
a cost wait. Affected source AI/PvE/monster-combat tests, their existing native TCP
flows and TypeScript pass. Hit-stagger itself has world/source acceptance;
physical client animation and Windows executable behavior are not claimed.

## Ordinary attacked messages and escape

UserAttack.cpp gObjAttack now queues monster message0 for an admitted ordinary
player attack that passes accuracy, including minimum1 damage, after durable costs and final
actor/monster identity checks. It precedes optional physical message4. Both share
one MAXMESSAGE10 first-free queue: strict literal DWORD now>DWORD(now+100), stable
slot order and drop-on-full for these nonreplaceable codes. Message0 reads the
current sender/state and draws AI RNG on dispatch; the earlier combat-stagger draw
remains frozen across a cost wait. Dead/replaced/reselected senders and replaced
monster IDs cannot apply delayed work to new objects.

The ordinary unsummoned player branch ports gObjMonsterStateProc case0 literally.
Attribute0 returns, idle becomes emotion1/count10 and angry refreshes count10.
An idle nonmoving close branch still consumes rand()%3; the source's boolean
m_RecallMon test treats normal−1 as true, so it does not retarget to that player.
This counterintuitive condition is preserved, not repaired by guesswork. Far
acquisition requires no existing target, a non-safe attacker tile and CheckWall2
result1. That source raster tests stand bit2 before wall bit4 on every cell,
including the start and target, because its start variable stays zero. It sees
player reserved endpoints and stand tiles reserved by accepted monster paths.

The attacking/moving branch consumes rand()%2 before testing PathStartEnd. Its
nonmoving true branch may retarget in range, or uses CheckWall2 to the old target
when farther away. The other branch enters emotion2/count2 only below half of
integer-truncated float32 maxHP, with attribute2 immune. Existing dead/GM/map/
perception identity fences remain. Attribute100 summons and traps100..110 do not
acquire this ordinary AI path; event LastAttackerID switching and summon/guard
behavior remain separate work.

BaseAct emotion2 keeps the active route, then requests escape through existing
bounded path workers: each decision subtracts3 directional cells from accumulated
signed-short MTX/MTY, sets800ms, and decrements count2→1→0 before the final count0
branch returns to idle. It bypasses moveRange/spawn leash as in source. Goals
outside0..255 remain in the signed state but never enter a worker. Actual accepted
paths use the existing400/520ms movement and plain10; no new teleport, damage,
SQL operation or packet family is introduced. Pending paths also reject a target
change from null, so a stale roaming worker cannot overwrite message0 acquisition.
MU_MONSTER_AI_ENABLED controls this integration; no new setting/table is needed.
It is active with ordinary player PvE even when monster damage remains opt-in0.

Thirty focused audio checks compare1000 actual compiled case0/CheckWall2 states
with RNG counts/float32 boundaries and600 BaseAct states including escape and
Attack flags. Mixed queue capacity/ordering/wrap, stale/disabled/unsupported
identities, map edges and hit/miss/minimum/cost-wait integration are covered.
NativeSession uses the original public attack encoder against a real chasing
monster; its delayed response is an ordinary escape10, with unchanged committed
hero HP and no forced monster11/death17. Twenty-four adjacent motion/respawn/
monster-combat checks and TypeScript pass. This is source/native TCP evidence;
physical rendering and upgraded Windows executable parity remain unverified.

## Durable normal player respawn

A committed ordinary-monster death now records a transient world-owned death
clock. Source user.cpp MaxRegenTime4000 plus1000 gives strict DWORD elapsed>5000.
The world queues one due respawn on the same bounded target session queue. Lost/
replaced actors and living selections cannot inherit the old death timer. Closing
or switching before it fires retains the source character-load HP1 behavior;
reconnect does not restore a persisted timer.

Normal non-event maps0..8/10 use the actual MapClass GetMapPos rectangles:
Lorencia/Dungeon return to map0, Icarus to Devias2, others retain their map. The
source internal coordinate selector uses Lorencia's rectangle on maps5/6 without
changing the actual map. Each of at most50 attempts draws X then Y modulo the
rectangle's exclusive right/bottom and accepts cells without terrain bits4/8.
Safe/occupied bits1/2 do not block source town placement. GetMapPos leaves the old
XY outputs unchanged on failure; Linux accepts that fallback only if unblocked
on the loaded destination map. Otherwise it stays dead and retries on a later
bounded tick. No blocked/missing destination is announced as a successful revival.
Guild-war and event-map revival remain outside this normal lifecycle.

Authenticated `/characters/respawn` requires selected lease/epoch, dead SQL Life0,
inventory SHA256, UUID, shared inventory revision and a newer position revision.
It restores float32 persisted maxima for HP/MP and writes the source town position
in one transaction with the receipt/revisions and vault-proof revocation. No
replacement HP/MP, EXP, Zen or items are supplied by the caller. Inventory/serials,
level/stats, EXP/Zen and maxima remain unchanged. Living heroes refuse; concurrent
requests race once. Replays bind the resulting vitals/position/inventory, so later
edits cannot replay an old heal. SQL failures roll back every affected field.

GameServer drains older position checkpoints before requesting respawn and uses
the newer position revision to fence late old saves. It repeats one immutable
request on a lost response and checks every permitted reply field before applying
it. It clears old NPC/vault UI state, removes the corpse from old peer views,
then sends encrypted F3/04 and refreshes owner/peer viewports. The native24-byte
packet keeps X/Y/map/direction at4..7, LE WORD HP/MP/BP at8/10/12, opaque zero
alignment14..15, LE unsigned EXP bits16 and Zen20. Example prefix at(130,116),
map0/dir7,HP110/MP20: c118f304827400076e001400. BP now carries the actor's tracked current AG (initially half the base maximum),
without an invented respawn refill. Ability consumption/buffs and extended
high-stat display remain work.
No skill/item/equipment state is fabricated by the revival packet.

The player-respawn target passes16 focused audio checks, including400 actual
compiled GetMapPos comparisons/RNG counts, DWORD boundaries, source map selection,
50-attempt failure, packet/native decoder/reply corruption, in-flight coalescing,
corpse removal before recreation and the existing monster-combat core. Isolated
PostgreSQL covers HTTP/body/epoch auth, SQL rollback, eight identical retries,
competing IDs, living-heal refusal, signed EXP bits, unchanged serial locations
and rejection of an old checkpoint. Real two-player NativeSession TCP receives
one encrypted revival after a lost committed response, resumes timed movement
and reconnects at the durable revived position with full vitals. Twenty adjacent
PvE/chase/entry checks and TypeScript pass under shared audio. No persistent DB,
client/site/source changes, physical browser or Windows-runtime claim.

## Native one-point stat allocation

Direct C1/F3/06/stat0..3 now calls authenticated `/characters/allocate-stat` on the
selected session queue. It consumes exactly one owned LevelUpPoint and increments
Strength/Dexterity/Vitality/Energy once. It has no Zen fee or AddCommand Enable,
minimum-level, GM/VIP gates. The existing operator MU_MAX_STAT cap and signed SQL
smallint32767 limit apply to the selected stat; higher existing unrelated stats
do not block allocation. Unsupported indices/framing fail before persistence.

The selected lease/epoch, shared inventory revision and UUID receipt serialize
this action with items, combat and bulk commands. Lost HTTP responses repeat one
immutable request. Replays compare all resulting stat/vital/Zen fields and full
inventory; changed payloads, stale selections/revisions and cross-operation UUIDs
refuse. SQL rollback/races cannot spend the same point twice. No money, current
HP/MP, item, serial, EXP, skill or quest write occurs.

UserCalc gObjLevelUpPointAdd adds the source class VitalityToLife or EnergyToMana
to the corresponding maximum using float32 arithmetic. Current vitals remain
unchanged. The authoritative actor changes only after exact reply validation;
its ordinary combat projection refreshes on the next access. The source ten-byte
plain F3/06 result has success0x10|stat at4, opaque alignment5, LE maximum at6
(VIT/ENE only) and recalculated base maxBP at8. Ignored/alignment fields are zero,
rather than copying uninitialized source stack bytes. Failure sends result0.
Example Knight VIT25→26: c10af306120071001a00 (maxHP113/maxBP26), with currentHP110
preserved. Native WORD/high-point display and unsupported buff/equipment limits
remain unchanged; no65k schema or extended stat UI is introduced.

Thirteen focused audio checks pass, including800 actual compiled source calls
for four classes, one-point/maxima conservation, cap/zero/dead refusal, malformed
requests/replies, HTTP auth, eight identical retries, competing IDs, shared-operation
UUID refusal and SQL rollback. Existing bulk command tests also pass. Real native
Wizard/Elf buttons spend five configured fixture starting points with commands
disabled, unavailable GM/VIP/min-level gates and an unaffordable command price.
Lost committed replies produce one native receipt, Elf fractional maxMP31.5 uses
source WORD31 and Wizard magic max refreshes. Real switch/reentry retains SQL
stats/maxima/unchanged current vitals/Zen and serial ledger. TypeScript passes
under audio. This is native TCP/source acceptance, not physical browser/Windows
executable acceptance; fixture point settings do not alter persistent accounts.

## Natural MP and AG recovery

Validated GameServer-only MU_MANA_REGEN_ENABLED defaults1. The source
UserUseItem.cpp gObjManaPotionFill runs from gObjSecondProc once per second and
acts on every third call. The owner tracks that counter by selected actor identity,
coalesces a pending session task and never replays missed seconds as a burst.
Runtime World.load wires the validated setting; isolated fixtures explicitly
omit/disable this background component unless testing recovery.

Ordinary profiles use unbuffed maxima: MP gains float32(maxMP*0.037), then float32
addition and a maxMP clamp. The0.037 literal is double in the source before its
explicit float cast. Knight AG gains maxAG*5/100 with integer truncation; the
other classes gain3 per whole hundred, then all add2 (5 on a safe tile). AG caps
at the class/stat-derived maximum. It starts at source half-max on selection and
remains transient, including across stat/level changes and death/respawn. Reconnect
starts half-max again. Source MP/AG recovery may run on a selected dead actor;
it never changes HP or resurrects the actor.

MP-changing cycles call authenticated `/characters/mana-regeneration` with the
selected lease/epoch, expected MP, inventory hash, current AG/safe-tile snapshot,
shared revision and UUID. DataServer independently calculates the source result;
MP and receipt commit atomically. GameServer validates exact values before
installing MP/AG and sending plain source C1/8/27/FF with BE WORD MP/AG. Lost
responses repeat one immutable request. Example MP32/AG11: c10827ff0020000b.
AG-only cycles update the single world owner without SQL or an internal API call;
full resources issue no update/query. No HP, item, Zen or serial write occurs.

Legacy vitals are PostgreSQL real, as in the website fixture. DataServer's pool
now parses REAL text to its actual float32 value per connection, so a stored
32.220001220703125 returned as text32.22 cannot invalidate its own receipt. This
changes no column/data/driver outside that pool; double/numeric parsers remain
unchanged. Fractional MP survives SQL, idempotent retry and native WORD projection.

Thirteen focused checks under audio cover800 actual compiled source states with
bitwise float comparisons and both service copies, class/safe rounding, third-call
clock/coalescing/selection rules, strict env/Compose, malformed replies, HTTP auth,
eight identical retries, SQL rollback/races, dead-HP preservation and AG-only
no-write behavior. Real NativeSession TCP receives one committed MP packet after
response loss, then AG-only recovery without API work, suppresses full-resource
updates and reconnects with durable MP/source half AG. Fifteen adjacent received-
damage/progression/profile tests and TypeScript pass. Accessory/passive HP, item or
buff bonuses, other skills and physical browser/Windows acceptance remain
work. No persistent database or reference files are changed.

## Mana potions

Plain level0 Small/Medium/Large Mana Potions452..454 in bag12..75 are active
through native encrypted C3/26 (five decoded bytes, target0). Source
ProtocolUseItem.cpp CGUseItemRecv uses Item.json value*10 minus level, floored
at zero, plus20/30/40 percent of integer-truncated unbuffed maxMP. The addition
uses float32; a result strictly above float32(maxMP−1) becomes maxMP. Full MP
still consumes one unit, matching source. Operator values come from the mounted
config/items/Item.json, with no new environment setting. Configurations causing
signed-int overflow refuse. HP potions use the deferred contract below; other
consumables remain separate work.

Authenticated `/characters/use-potion` binds selected lease/epoch, UUID, shared
inventory revision, full inventory SHA and expected HP/MP. DataServer independently
computes recovery and atomically writes Mana, one quantity decrement/last-item
clear and the receipt. Same-request retries replay once; competing revisions,
changed vitals/items and cross-operation UUID reuse refuse. Life, Zen and serial
reservations are unchanged. Partial stacks preserve all opaque item bytes; the
last unit clears all10. Plain nonserialized1x1 potion stacks can contain up to255,
including existing shop batches; consumption does not impose merge's cap3.

GameServer uses the selected session queue and installs only an exact validated
reply. Source GCManaSend emits plain27/FF before GCItemDurSend2A quantity/flag1,
or GCInventoryItemDeleteSend28 slot/flag1 for the last unit. There is no last-unit
zero2A. Example Small Mana at slot12, remaining1, MP60/AG9:
c10827ff003c0009 then c1062a0c0101; last unit uses c105280c01.
Refusal follows GCReFillSend's actual ignored-flag behavior: c10726fd000a00 for
HP10. Vault/expired interfaces, dead actors, unsupported worn effects, potion
options and unresolved389 geometry are outside admission; valid shop windows
remain permitted. Unsupported/malformed requests never consume an item.

Five focused audio checks compare603 compiled source arithmetic states and both
service copies, exact packet order/flags, opaque bytes, full-MP consumption,
HTTP auth/validation, SQL rollback, identical replays and competing IDs. Actual
NativeSession encrypted requests survive a lost committed HTTP response, release
the item latch on partial/removal/refusal packets, reject option-bearing HP potions
and reconnect with durable MP/items. This is native TCP/source acceptance;
physical browser and upgraded Windows executable acceptance remain pending.

## HP potions and deferred recovery

Plain level0 Apple/Small/Medium/Large Healing Potions448..451 now share the
use-potion lease/revision/UUID transaction above. ProtocolUseItem.cpp
CGUseItemRecv computes max(0,value*10−level*2) plus15/30/40/50 percent of
integer-truncated unbuffed maxHP. It consumes one unit without changing HP/MP;
only2A/flag1 or last-item28/flag1 acknowledges use. Exact reply validation creates
transient source FillLifeMax/FillLife on the selected world actor. A later HP
dose replaces the remaining dose; mana potion use preserves it. A zero dose
still consumes the item. Item.json value supplies the editable base value.

World's second clock queues one coalesced selected-session recovery task,
independently of MU_MANA_REGEN_ENABLED. On a shared third-second pulse, natural
MP/AG is queued first, as in user.cpp gObjSecondProc. No missed seconds are
replayed as a burst. UserUseItem.cpp gObjRestPotionFill's potion branch drains
float32(float32(FillLifeMax*30)/100) per second, with the smaller last remainder.
Every subtraction and HP addition uses float32. HP strictly above maxHP caps
and clears the remaining dose; equality alone does not clear it. Apple57 from
HP1 yields18.100000381,35.200000763,52.300003052,58.000003815 over four pulses;
the final native WORD displays58. Accessory/passive HP regeneration
branches are not enabled.

Authenticated `/characters/potion-recovery` receives the trusted owner's transient
dose, expected HP, full inventory SHA and the selected lease/epoch/shared
revision/UUID. DataServer independently calculates the step and commits only
Life plus its receipt, without writing Mana/Inventory/Zen/serials. An exact
lost-response retry cannot heal twice. GameServer validates HP, remaining dose,
unchanged item bytes and revision before installing state and sending plain
GCReFillSend26/FF/flag0. Example HP18: c10726ff001200. Per-actor pending tracking
and the16-task session queue bound background work; queued recovery calculates
from current state after earlier mutations rather than a captured obsolete dose.

The dose is intentionally not persisted across selection/disconnect/process
restart, matching transient source fields. Successful lethal received-damage
clears it; a dead actor never queues/heals from it. This is an explicit Linux
scope boundary: source tracks Live separately from Life and can tick corpse
vitals; Linux currently uses Life0 as its death marker and does not implement
that corpse-vital behavior. Automatic normal respawn and source1HP reentry keep
their existing contracts. No potion may revive a corpse through this API.

Ten focused potion checks pass under audio:800 compiled source HP-dose/four-tick
states plus603 MP states compare float bits in both independent service copies.
Coverage includes SQL-only-HP writes, injected rollback/receipt rollback, replay,
races, malformed requests/replies, source packet order, one pending clock task,
replacement/selection/death boundaries and actual NativeSession encrypted HP
consumption, four unsolicited heals, a lost committed heal reply and durable
reentry. Natural MP is disabled in this HP fixture; its setting does not disable
potion recovery. Physical browser/Windows execution remains unverified.

## Resting posture and recovery

Native direct C1/5/18 actions108/109/110 (sit/lean/pose in the client encoder)
now follow ProtocolAttack.cpp CGActionRecv and public.h AT_SIT1/AT_POSE1/
AT_HEALING1. Direction is0..7. The source sends plain C1/7/18 actorBE16, direction,
action to existing peers, without an own-action echo. Example actor4800,
direction5, sit108: c1071812c0056c. UserViewport.cpp's CharSet[0] low nibble2/3/4
is included in later12 appearances. The existing102 turn acknowledgement remains
supported. Unimplemented action IDs and encrypted18 requests refuse explicitly.
As in CGActionRecv, the server does not invent a chair/model registry or safe-tile
gate for these packets. The client owns its registered-object input preflight.

UserUseItem.cpp gObjRestPotionFill increments the selected actor's resting counter
once per source second and acts on the fifth call. Pausing rest preserves the
partial count; reselect starts a new counter. Accepted10 movement clears rest
and viewport posture; an attack that passes accuracy clears the attacker's rest
after its durable cost. Accuracy misses and refused targets/costs preserve it.
CGPositionSetRecv/RecvPositionSetProc client11 reports and ordinary102 turns
preserve rest. Source gObjSetPosition is a separate forced-position helper.
Death clears rest under the existing Linux Life0 contract; normal revival clears
viewport posture. Accessory/wing passive regeneration, bonus maxima, effects and
full corpse-vital source behavior remain outside admission.

Ordinary recovery adds float32(float32(maxHP*3)/100) to HP and the equivalent
maxMP amount to MP, then caps both. The fixed3%/five calls are source constants;
no new environment policy is needed. It runs independently of
MU_MANA_REGEN_ENABLED. The authoritative session queue counts/rest-checks after
earlier input; one pending task coalesces delayed pulses without a catch-up burst.
The shared second pulse queues natural MP/AG, then resting recovery, then potion
HP, matching gObjSecondProc/gObjRestPotionFill. Potion recovery remains a separate
step, so a shared pulse can emit27,26,27,26 in that order.

Authenticated `/characters/rest-recovery` binds selected lease/epoch, shared
revision/UUID, expected HP/MP and full inventory SHA. DataServer independently
calculates the ordinary result; both vitals and the receipt commit atomically.
Exact retries cannot restore twice. The world installs only exact validated
vitals/items/revision, then sends26/FF/flag0 followed by27/FF with unchanged AG.
Full resources still receive that source pair every fifth call, without SQL/API
work. No item, money, maximum or serial write occurs. Example HP11/MP13/AG9:
c10726ff000b00 then c10827ff000d0009.

Nineteen focused audio checks include800 actual compiled source float-bit states,
SQL rollback/replay/races and HTTP validation, clock coalescing, peer/late-view
posture, movement/attack/position transitions and existing movement/PvE flows.
NativeSession TCP uses the original registered-action encoder/socket and receives
real source packets, including lost committed response recovery, paused counter
resume, full-resource no-query pairs, HP-potion ordering and durable reentry.
A separate default-MP-enabled fixture checks the combined15th-second27/26/27/26
order and consecutive SQL revisions. This does not fabricate a registered-object
UI permit or prove physical chair/Noria-object input or Windows rendering.
Twenty-three adjacent potion/MP/respawn/stat checks and TypeScript also pass.

## Durable experience and leveling

The authenticated DataServer `/characters/experience` operation now persists a
trusted GameServer award with selected lease/epoch, shared027 revision and
request UUID receipt. It takes an integer award0..INT32_MAX; it does not accept a
client-supplied new level, point balance or HP. Zero awards change no character
state. Concurrent identical requests replay once; changed/reused/stale requests
refuse. Level/EXP/points/vitals and the receipt commit or roll back together.
Inventory/Zen and permanent serial reservations are unchanged. The result carries
levelRules metadata from the same operator point settings used on selection.

Positive awards follow the source gObjLevelUp ordering: add to the32-bit EXP
bit pattern first,
then at most one level-up if below the configured maximum and at the threshold.
The internal Experience/NextExp fields are signed int in user.h; the comparison
therefore uses signed32-bit values even though entry packets expose unsigned
bits. High-bit comparison behavior is not silently replaced by unsigned ordering.
A level-up sets EXP to the old threshold and discards all surplus; this is not a
multi-level loop. Points use the existing DarksTeam .env rates8/8/8/10 (base C++
constants5/7 are overridden by that explicit policy). Base life/mana maxima grow
by class and refill on level-up, including fractional mana growth. At the maximum,
EXP still adds with32-bit wrap; level, points and health do not change. Integer
point overflow refuses the whole award. Unsupported worn effects remain outside
this ordinary-equipment progression path.

The threshold is the same polynomial already announced by M4 character entry.
The supplied base source defines MAX_LEVEL350 and initializes entries1..349.
The Linux maxLevel setting already permits400; the existing entry curve is
extended consistently to that range for the durable API. Tests distinguish the
base function body from this configured range extension. This is not proof of
the customized DarksTeam executable's high-level curve or reward behavior;
that remains compatibility acceptance work. Ordinary monster award/contribution
calculation now supplies this API below. Party/event bonuses remain separate work.

Legacy SQL Experience remains signed int, as do the original DataServer's Exp
fields/SQL `%d` save and GetInt read. The character-entry packet exposes
the same bits as unsigned DWORD; GameServer internal comparisons remain signed. DataServer therefore stores
unsigned values>=2^31 as the equivalent negative int and projects them back to
unsigned on selection and reset state handling. GameServer accepts the full
uint32 wire range. No public type, table or column changes. Source references:
GameServer Include/Sprodef.h Exp, Source/DSProtocol.cpp and the supplied
servers/spider-emu/DataServer Source/Sources/DSProtocol.cpp save/read path.
Website rendering of negative raw SQL values is not independently accepted by
this transport/persistence proof.

The progression target passes21 focused checks under audio:504 deterministic
states compared with the compiled source level-up body (base5/7 and parameterized
cap), configured point/cap policy, one-level surplus loss, zero/wrap/overflow,
real HTTP auth and eight replaying transactions, shared-revision races, trigger
failure rollback and unchanged inventory/Zen/serial ledger. A high-bit EXP award
round-trips PostgreSQL int, source-style reset refusal/replay, and actual native
character selection/switch/reentry. Affected reset/grandreset and configuration
slices also pass; TypeScript passes. No persistent database or reference files
are changed. Live normal kill/level-up dispatch is active below.

## Active ordinary PvE path

Direct C1/15 requests now enter the authoritative world, with selected actor
identity, living target, map/viewport, ordinary-equipment and safe/wall checks.
NPC windows must be closed. PvP, traps100..110 and Devil Square targets refuse.
No extra melee radius is invented: the supplied server checks the viewport.
The safe/map/view checks always apply here, including when the original
IsIgnorePacketHackDetect default0 would merely log an invalid-area request.
That is an explicit server admission policy, not disabled-source-hack parity.
The source speed-detection penalty/count state machine is active for this admitted
ordinary path and the six targeted spells; default DarksTeam ignore/kick flags
remain0. Its source semantics and operator settings are documented below.

Peers receive C1/18 attack animation; the attacker already animates locally.
Elf ammunition is charged even on misses. Needed ammo/wear uses one immutable
UUID/revision/hash request with one exact lost-response retry. Only a validated
committed response changes the actor inventory or sends2A/28 acknowledgements.
HP/death applies once on the world owner after the cost returns. A target killed
or replaced during that wait cannot be hit twice or pass damage to a reused ID;
committed ammunition stays spent. Accepted shots use their admission snapshot.
Nonlethal/miss damage goes to the attacker; lethal damage broadcasts17 before EXP.
Existing viewers retain the corpse until strict elapsed > regenTime*1000+1000,
matching user.cpp gObjStateSetCreate. New viewers do not create dead monsters.
Normal monster respawn is now active; see MONSTERS.md for placement, retry and
identity rules.

The40-row contribution ledger follows gObjMonsterSetHitDamage/UserDel: first and
subsequent contributions cap at max life per player, not remaining HP. At death
it prunes disconnected/reselected actors, different maps, >20 seconds since the
last hit and positions outside the inclusive20-tile square. A full table only
admits another contributor if pruning frees a row; the unrecorded hit still hurts.
Rows bind actor/selection identity, never just a reusable numeric socket ID.

Ordinary solo-contributor awards follow gObjMonsterExpSingle's level penalty,
level65 bonus, raw15-bit modulo bonus, signed32 damage multiplication/division,
map11..16 reduction, signed level-table cap and float32 experience multiplier.
Negative/zero or out-of-signed32 float rewards grant nothing. This explicit
fail-closed overflow boundary does not claim portable behavior for undefined C++
float-to-int overflow. The source350/Linux400 curve distinction above still
applies: a high-bit signed cap can suppress an award; no unsigned reward fix or
custom DarksTeam high-level behavior is inferred. Event/party formulas are pending.

All eligible reward amounts are fixed before any DB await. Other participants
receive bounded tasks on their own session queues; the killer awaits only its own
award. No cross-session queue is awaited, avoiding simultaneous-kill deadlocks.
The shared inventory revision serializes costs, awards, items and commands within
each session. EXP/level/points/vitals commit before native F3/05 and encrypted16.
A lost reply repeats the same request; a failed delivery disconnects without
fabricating a successful reward. Only the final attacker receives final damage
in16; other contributors receive damage0.

F3/05 is18 bytes: level, points, maxHP, maxMP, maxBP and signed fruit limits.
The source GCLevelUpMsgSend takes BYTE points before assigning its WORD field;
this truncation is retained (264 stored points displays8 until a normal entry
sends the WORD balance). Fractional vital values also use source WORD truncation.
No upgraded high-stat display is claimed.

Eleven focused PvE checks under audio cover800 comparisons with the actual compiled
monster EXP function, contribution bounds/expiry, admissions, one death/corpse
removal, target/selected-epoch reuse, wear debt across repair/bag moves, exact
packet validation/native level decoding and two real encrypted TCP participants.
Each participant damages the same monster and durably levels; separate runs
lose a committed ammo or EXP reply, prove immutable replay, exhaust arrows,
refuse a subsequent shot and reconnect with SQL-authoritative EXP/points/items.
These checks use isolated temporary databases, not persistent accounts.

Normal monster targeting/chase is active (MONSTERS.md). Remaining M6 work includes
monster spells,
knockback and intrinsic weapon effects (including crystal-sword slow), other skills,
buffs, complete equipment effects and event/quest drop overrides. Source parity for tested
ordinary arithmetic and TCP receipts does not prove full playable combat,
physical client rendering or200–300-player stability.

## Ordinary lethal transactions

Opt-in ordinary monster damage now commits HP/armor, EXP/carried Zen,
previously loaded warehouse Zen and an optional ordinary item drop in one
received-damage transaction/027 receipt. A lethal request requires owned world
context and frozen15-bit draws; a bare HP-only lethal request refuses. The
bounded selected-session queue enters the shared ground owner before private
prepare-death, RNG and commit. Preparation locks/validates but changes no bytes,
revision or receipt. Commit rechecks inventory/HP/revision, world owner/revision
and the loaded warehouse balance; it replays the exact source RNG sequence and
uses the same ground insertion rules as manual drop. No after-death debit occurs. The world holds a pending lethal route at its
admitted tile through SQL waits; a refusal resumes its prior route without
charging the paused time as movement progress.

UserPk.cpp's complete gObjUserDie body matches2000 compiled ordinary monster
cases for both services' independent implementations. User.h signed char PK,
signed32 EXP, source draw counts/order, repeated slots,24 worn attempts for PK>=4
then64 bag attempts, divide-first Zen and level200's zero Zen loss are preserved.
EXP clamps to the source previous-level threshold, including raising an
inconsistent lower stored EXP. Source350 versus existing Linux400 curve extension
remains explicit; the harness extends the same polynomial for350..400 only.
Source PKItemDrop0 does not suppress ordinary monster-kill drops. No PvP/language,
guild-war, summon or event-death policy is claimed.

Warehouse money is initially unloaded for every selected character. Successful
Vault Keeper opening loads it; closing the UI preserves the loaded value, and
subsequent warehouse replies refresh it. Unopened warehouse money remains
untouched. Death debits the already loaded balance even with its UI closed;
respawn preserves the new balance. All logical banks share legacy warehouse.Money.
Missing/stale loaded rows refuse without creating a warehouse. No item bytes or
public legacy fields are renamed, and no new migration or tuning flag is needed.

Source UserAttack wears armor before gObjLifeCheck invokes gObjUserDie. A dropped
piece therefore retains its decremented durability. After commit, owner2A
precedes death-drop23 and worn25 to owner/peers, then death17 precedes fresh
C2/20. Non-shop interfaces suppress drop success/23 while RNG and financial
penalties still follow source; a full map or blocked tile keeps the item without
cancelling other penalties. EXP/Zen are conveyed by the existing encrypted
respawn F3/04, with no invented immediate currency/EXP packet. Ordinary item
scope and protected/quest/event exclusions: ITEMS.md. Monster spells, full
skills/effects and event/quest drop overrides remain pending; attacks retain
the existing opt-in0 default.

Committed ground state is installed even after the socket leaves. Ambiguous
RPC failure reconciles through a same-owner ground-snapshot, never another
claim. A fenced/unavailable snapshot stops ground work and disconnects its
actors. This also covers manual transfers. Reused actor IDs cannot receive the
old actor's equipment publication. Unexpired ledger rows survive GS restart.

Evidence: ten lethal audio checks cover read-only preparation, both SQL
failure points, same/different-UUID races, exact replay, full/blocked maps,
bag fallback/signed EXP400 and native TCP unopened/closed/open vaults, lost replies,
post-commit disconnect, pending movement during SQL, legacy NULL balances, peer
pickup and source respawn money/EXP. Three source
checks retain2000 full-body comparisons. Ground, combat, respawn and warehouse
adjacent checks also pass. The unfinished NativeSession rejects unsolicited23
without a manual pendingDrop: the TCP observer records that source death packet
without fabricating a pending operation or changing the client. Ordinary death
packet order/SQL ownership are verified; complete headless UI and original
Windows gameplay/rendering acceptance remain unverified.

## Ordinary monster drops

MU_MONSTER_DROPS_ENABLED=1 activates source ordinary drops at World.load, after
validated Item.json/Monster.json and population loading, before service admission.
It is independent of MU_MONSTER_ATTACKS_ENABLED and roaming AI. Setting it0
preserves ordinary combat/EXP/respawn without preparing pools or creating kill
rewards. Recreate GameServer after changing drop configuration.

Source UserPk.cpp gObjLifeCheck schedules message1 after800ms, and
gObjMonsterProcess dispatches messages before its Live0 return. The same ten
first-free slots now carry attacked0/stagger4/death1, with literal DWORD
now>deadline, source slot order and drop-on-full. A rejected message1 creates no
reward/serial and does not hold respawn. Corpse dispatch works with AI off and
runs before replacement. The class43 Box of Luck branch returns14/11 level0,
durability255 before ordinary/burst RNG. Event classes44/53..56/76/78..83,
gates/statues131..134, NPCs>=200, event spawn sections>=3, maps9/11..16 and
attribute100 controlled monsters are outside this producer. Summoning, event/
quest intercepts and box opening remain separate work; ordinary drops do not
activate those systems. The active ordinary profile has no accessory Zen bonus,
so source MonsterDieGetMoney is0 here.

The common1000-row per-level pools follow source CMonsterItemMng::Init's
ascending definition0..199 construction. Each ordinary monster has its own
excellent256-attempt/76-row warehouse list, preserved by gObjMonsterRegen.
ItemDropPer compares rand()%max(1,itemRate), rather than a fixed percent roll.
The1-in120 excellent branch can return without a Zen fallback for an empty list;
secondary-class rerolls can switch back to ordinary option rates. Failed normal
selection can drop float32(Money)+7 using moneyRate, and an independent1-in400
draw can add four scattered piles after either item/Zen branch. Out-of-map
scatter attempts are refused after consuming source RNG.

Source gObjMonsterExpDivision sums positive EXP return values into signed32
Money. Kill contributions and all EXP amounts freeze before the first DB await;
this sum is not a fixed monster-level price or the later SQL level-up delta.
Top-hit reservation uses the first highest-damage contribution, independently of
last hitter. Actor references/selected epochs prevent ID reuse from inheriting
ownership. Dispatch freezes RNG and item/Zen requests once; it observes EXP
queue settlement outside the ground FIFO, then submits the immutable batch.
A pending reward holds the original corpse until EXP/durable creation settles,
so slow SQL cannot revive an ID underneath that work. Other session queues are
never cross-awaited. This Linux hold may delay ordinary respawn beyond its
source minimum during SQL latency. EXP and the ground batch remain separate
transactions; the source Money calculation is not an all-player SQL transaction.
Shutdown/replaced identities cannot publish uncommitted old work. Committed
unexpired ground survives restart; unprocessed volatile kill messages do not.

The private ground-award-items API commits mixed item/Zen rows, serial ledger,
location index, cursor/revision and one bounded generation receipt on the shared
world owner. Both services normalize item10 independently from Item.json; their
codecs match10400 cases against actual ItemSerialCreateSend/CItem::Convert.
Serial creation fills zero durability using raw excellent flags before Convert
masks them; nonserial creation keeps zero. Weapon magic durability, eligible
skill/luck/additional/excellent fields, Dinorant skill and Rena469's Value-side
refill follow source. New opaque tails are0; transfers preserve existing tails.

A serial-bearing attempt reserves before terrain/capacity refusal, matching the
source serial sender before MapClass placement. A committed failed placement
keeps one reservation, and replay never reserves again. SQL rollback removes
ledger rows/locations/ground/receipt but permits permanent sequence gaps.
Nonserial items use serial0. All ordinary generated items, including potions/
ammo, use top-hit grace when present; Zen stays unreserved. Item lifetime120s
and configured Zen lifetime remain independent. Quest/Archangel/389 attempts
refuse before minting. Private creation retries once with the same UUID; ambiguous
replies reconcile the same owner without rerolling or resurrecting consumed rows.
If creation never committed and both RPC attempts fail, the producer records
monster_reward_failed and releases the corpse; it does not fabricate a reward.

Sixteen focused audio checks include2500 operations against actual message queue/
case1 and corpse-dispatch source,1000 signed32 cases against actual
gObjMonsterExpDivision, full startup population preparation, queue overflow,
disabled drops, top-hit/selection reuse, slow EXP, generation/respawn, shutdown
and replacement guards. Actual NativeSession kills produce ordinary/excellent
items and Zen/four-pile bursts after EXP16 and death17, then encrypted22 before21.
Tests lose committed EXP, both award replies and a pickup reply, and verify
restart/reentry with SQL item/serial audits. Adjacent PvE/AI, atomic batch/Zen, logging, TypeScript and Compose checks pass. Core arithmetic retains1732
compiled source list/death-drop comparisons, and atomic batch tests cover
rollback/full/blocked maps and malformed/duplicate replies. Source harnesses
keep event/quest hooks/transport inert and isolate Value's sole durability side
effect; these results do not prove upgraded Windows rendering or full gameplay.

## Ordinary attack speed detection

ProtocolAttack.cpp CGAttack and ObjUseSkill.cpp SpeedHackCheck now share one
bounded transient state per selected actor in PveCombat. Normal attacks count
fast nonzero intervals only with source HaveWeaponInHand; targeted spells count
without that weapon gate. A strict interval<threshold and count>HackCheckCount
increment the cumulative kick count and set SpeedHackPenalty. Source DWORD
tick/count/sum wrap and signed32 elapsed/kick behavior are preserved, including
same-millisecond requests resetting the streak. This is the source detector,
not a minimum inter-packet cooldown. Thresholds still use UserCalc and Item.json.

IsIgnorePacketHackDetect1 drains one outstanding penalty per admitted request,
including slow and unarmed requests, and refuses it before attack animation,
RNG, durable MP/AG/ammo/wear and damage. A new fast streak can refill the penalty.
IsKickDetecHackCountLimit1 disconnects only at cumulative kicks>
DetectedHackKickCount; it is independent of the ignore flag. The selected owner
fences later coalesced requests after kick even if disconnect cleanup is pending.
Native closure uses the existing socket cleanup; no success or resource packet
is fabricated for a refused attack. State remains across ordinary death/respawn
but a fresh selection receives fresh counters; persistent MP/items are unaffected.

Existing map/view/safe/profile/ordinary-target admission remains authoritative
and runs before detection. This intentionally does not implement source invalid-area
count/kick behavior. Owned/class spell validation runs before detection; an owned
cast lacking MP/AG still updates detection before resource refusal, matching
CGMagicAttack -> SpeedHackCheck -> UseSkill. Other skills, directional/multi-hit
requests and client check/F1 speed reporting are outside this handler scope.

Five validated GameServer-only .env scalars map the source fields with DarksTeam
commonserver.cfg defaults: ignore0, HackCheckCount3, penalty3, kick-enable0,
kick-count15. See CONFIGURATION.md. No schema, JSON rule table or migration is
needed. Recreate GameServer after edits. Default flags keep packet timing accepted;
Windows executable enforcement/physical UI acceptance is not claimed.

Six focused audio checks include1413 compiled literal CGAttack/SpeedHackCheck
states and mixed sequences, numeric/Compose policy bounds, world-owner ammo/
unarmed/resource ordering and actual encrypted TCP mixed requests, penalty drain,
strict kick closure, coalesced requests, lost-cost retry and durable reentry.
Adjacent ordinary PvE, targeted spell and combat-profile checks plus TypeScript
and Compose pass. Logs: ignored .local/attack-speed-*.log and audio resource receipts.

## Ordinary targeted Wizard spells

C3/19 now admits owned Meteorite2, Lightning3, Fire Ball4, Ice7, Power Wave11 and Energy Ball17
for ordinary Wizard/Soul Master and Magic Gladiator profiles against ordinary
monsters. Casting checks the source class rule and owned MagicList; learning-level
and energy requirements are not reapplied to an already-owned skill. Starter17
therefore works at level1. Five ordinary scrolls now teach2/3/4/7/11 as documented
below. Other skills/learning items, weapon/area skills, buffs,
PvP and monster spells remain pending. The existing combat profile still refuses
unsupported equipment/effects.

Operator table config/skills/Skill.json preserves all45 DarksTeam skill(Kor).txt
rows as named objects. Both services load independent validated snapshots through
read-only /config/skills mounts; recreate both after edits. Damage, MP/AG cost and
class rules affect these six handlers; requiredLevel/energyRate also feed the
five active scroll-learning requirements below. Other rows and range fields are
retained without activating their handlers. CGMagicAttack does not use a server
skill-table radius; existing viewport/terrain admission applies. Original client
BMD range/input preflight remains separate. Reference resources and compiled
source tests do not establish physical Windows play acceptance.

Source references under GameServer: ProtocolAttack.cpp CGMagicAttack and
GCMagicAttackNumberSend; ObjUseSkill.cpp UseSkill/RunningSkill/GetUseMana/GetUseBP;
MagicDamage.cpp Set; MagicInf.cpp Set/GetDamage; UserAttack.cpp
gObjGetAttackDamageWizard/gObjAttack. The independently audited original targeted
sender produces six decoded bytes, despite the old C++ struct's unused Dis field.
Decoded request17/target512: c10619110200, accepted only from encrypted C3.
Animation17/caster4800/target512: c108191112c08200 before C3 encryption; the high
bit of the target marks the skill effect success, including an accuracy miss;
Lightning resistance or Ice resistance/existing cold can clear it while damage still applies. Owner and
visible peers receive encrypted19. The socket owner supplies its own sequence.

Damage uses normal target defense; right-staff wear uses magicDefense. Only the
right staff boosts damage, including source float32 durability-loss adjustment.
Accuracy precedes the literal unused GetDamage rand()%(+1), random damage and then
critical RNG. Low-accuracy20%, level/10 minimum and positive preminimum wear flag
follow source ordering. Integer-overflow damage ranges refuse explicitly.

One private spell-cost operation commits MP, optional right-staff wear and the
shared inventory revision/UUID receipt before world HP or success. Both services
compare a canonical skill fingerprint; mismatch refuses without spending. SQL
locks/fences and retries follow ordinary combat costs; cached replies preserve
one debit and serial ownership. Costs use float32 MP subtraction followed by
integer truncation and integer AG subtraction. Insufficient MP/AG spends neither.
AG remains transient and starts at half maximum on selection. Lost replies may
leave a committed cost; reconciliation disconnects without applying phantom HP.

UseSkill captures post-cost resources before RunningSkill. A lethal spell's own
nested EXP level-up preserves that committed MP, matching the source overwrite
after RunningSkill; ordinary awards and other contributors retain normal refill.
Nonmiss order is19, damage15 (or death17 and EXP16), then owner27. Accuracy misses
send15 before19 and27, retain rest and enqueue no attacked0. Nonmiss hits enqueue0
and eligible stagger4 before death1 on the shared ten-slot queue. A full queue
can suppress death1 exactly as in source; lethal HP does not prematurely suppress4.
Peer clients receive animation without the owner's MP/AG packet.

Twelve focused audio checks cover five source/protocol tests, two SQL tests and
three native socket plus two lifecycle tests. Compiled source comparisons cover
945 table/class/resource states,1200 damage/RNG states and225 UseSkill resource
states. Native checks exercise all four projectiles, visible peers, staff wear,
lethal level-up, lost cost/EXP replies, restart/reentry and serial audits.

## Durable ordinary scroll learning

Encrypted native26 with bag slot12..75 and target0 now teaches Meteorite2 from
15/1 (definition481), Lightning3 from15/2 (482), Fire Ball4 from15/3 (483), Ice7 from15/6 (486), and Power Wave11 from15/10
(490). Only plain level0 scrolls are active; zero durability is valid and the
whole item is consumed. Wizard/Soul Master/MG follow both Item.json and Skill.json
class rules. Other scrolls/orbs/options and their handlers remain pending;
Energy Ball17 stays the existing Wizard starter skill with no invented scroll.

ProtocolUseItem.cpp CGUseItemRecv -> UserMagic.cpp gObjMagicAdd -> MagicInf.cpp
GetSkillNumberInex/Set supplies the behavior. CItem::Convert strength/dexterity
requirements retain int32 multiplication and WORD assignment. Learning checks
SkillRequiredEnergy (20 + energyRate*requiredLevel*4/10, signed32 arithmetic),
not Item.json's energy value or a separate hero-level gate. Level1 with enough
Energy can learn; having enough character levels alone grants nothing. Negative
computed energy, incompatible item/skill classes, duplicates and a full20-slot
MagicList refuse. First empty slot wins. Casting keeps its owned-skill contract.

Private learn-scroll locks the session lease and owned character, validates both
blob hashes and a canonical item/skill policy fingerprint, and shares the027
revision/UUID receipt with inventory/cost operations. Inventory removal and the
one new MagicList triplet commit atomically; valid serial locations disappear
through existing triggers and permanent reservations remain. No serial is minted,
other character fields change, or migration is required. Geometry/unknown item/
389 conflicts refuse before mutation. Same-ID lost-response retries cannot consume
another item or teach twice; changed payload/generation/revision snapshots refuse.

After a validated commit the private owner receives plain F3/11 FE insertion,
then28 deletion with release flag1: Fire Ball at skill slot1 from bag12 emits
c108f311fe010400 then c105280c01. Strength/dexterity or unsupported-use refusal
uses26/FD; class/energy/duplicate/full-list refusal uses28/FF/1. Neither removes
the item. Existing shop-use admission is retained; vault/closed/dead/unsupported
combat profiles refuse. GameServer independently validates the exact expected
Inventory/MagicList delta before changing its actor or emitting success. Peers
receive no learning packets. Two lost replies close the session; reentry recovers
the committed state. No fake success or local pending state is introduced.

Edit existing Item.json (scroll class/strength/agility/level) and Skill.json
(skill class/requiredLevel/energyRate), then recreate both services; no scalar
switch or new table is added. Six focused audio checks include504 compiled
literal item-use/magic-add/mapping/WORD source states, SQL auth/rollback/replay/
races, serial audits, exact packet decoding and native TCP three-scroll learning,
a newly learned Fire Ball cast, duplicate refusal and lost-reply reentry. These
prove the server/transport path; physical Windows/browser learning UI is unverified.
Logs: ignored .local/scroll-*.log and .local/learn-scroll.log, plus audio receipts.

The five active scrolls can now be purchased from source Pasi254/shop2 in
Lorencia. Staff stock uses the same combined base durability as this combat
profile; actual purchase/learn/equip/cast/wear/sale/reentry is checked under
audio. Commerce scope, operator paths and source price evidence: ITEMS.md.

## Prepared ordinary monster knockback message2

The world owner can now queue source message2 with150ms delay on the same
MAXMESSAGE10 slots as attacked0/stagger4/death1. Owned Wizard/Soul Master/MG
Lightning3 now produces2 through ordinary encrypted targeted19. Other weapon,
player-skill and monster-spell producers remain pending.

UserAttack.cpp retResistance(RESISTANCE_THUNDER=2) runs before accuracy. BYTE
resistance0 consumes no draw; otherwise raw rand()%(r+1)==0 permits the effect.
Resistance prevents2 and clears only the C3/19 target high success bit; ordinary
damage, MP/AG and staff wear still apply. An accuracy miss can still queue2.
Example caster4800/target512: c108190312c08200 succeeds; c108190312c00200 resists.
The world freezes resistance, damage/wear and stagger draws before the durable
spell-cost wait, then queues2 before attacked0/stagger4/death1 only after cost
success and final actor/monster identity checks. Replayed cost receipts cannot
replay the cast. Refused costs or a replaced target produce no knockback/damage.
Lethal2 drains without moving the corpse. Existing Skill.json and Monster.json
own all numeric policy; AI disabling suppresses physics, not ordinary combat.

Focused evidence includes1200 compiled Lightning effect+damage/RNG states,
six owner lifecycle cases, atomic SQL rollback/replay/races for3 and17, native
lost-cost two-viewer/late-entry push and Pasi buy/learn/staff cast/reentry.
These are protocol/source checks; physical Windows animation acceptance remains
pending. Logs: ignored .local/lightning-*.log and audio receipts.

user.cpp gObjAddMsgSendDelay/MsgProc and gObjMonster.cpp case2 select the behavior.
First free slot wins; at capacity the first active2 slot may be replaced by any
new code WITHOUT its requested delay. Strict DWORD now>deadline and source wrap
behavior remain, including the immediate replacement deadline. Future6/7 handlers
must join that same source replacement policy when implemented. An all0/4/1 queue
still rejects new entries when full. Corpses drain2 without moving; death1 remains
owned by the existing durable drop producer.

UserAttack.cpp gObjBackSpring uses the attacker's CURRENT direction at dispatch,
reversed on raw rand()%3==0, for one RoadPathTable tile. Safe1/stand2/blocked4/wall8
and map boundaries refuse. A successful move updates actual monster XY and its
stand/TX/TY layer, then broadcasts plain11 to existing viewers. Example monster512
at183,129: c107110200b781. HP/items/EXP/MP and durability are untouched. No actor
or SQL resource mutation is needed. Dynamic stand changes are visible to later
messages in the same tick, so two pushed monsters cannot claim the same stand.

The source clears a CHARACTER path only. An existing MONSTER path retains its
absolute waypoints, stored direction and strict400/520ms clock after a push;
its next step can return to an earlier path cell. The position11 stand/TX/TY
stays at the pushed point until a new path is accepted, even while that old path
advances. The owner preserves this source quirk, not a fabricated fresh route.
Pending worker tokens are invalidated on a push, including an out-and-back XY
change; old replies cannot restore the old route. Normal path admission/bounds
and non-push AI behavior retain their existing contract.

Queued attacker and target identities are checked on the authoritative owner.
Disconnected/replaced actors, cross-map/dead attackers, monster ID reuse, corpses,
closed/disabled simulation, traps and summon-attribute100 are excluded. Source
case2's attacker maps11..16 exclusion is retained. Other event/summon/PvP paths
and teleport/freeze effects remain outside this ordinary-monster scope. This
prepared reaction follows MU_MONSTER_AI_ENABLED; no new setting/table is added.

Eight focused audio checks include5120 compiled literal gObjBackSpring states,
3000 compiled mixed queue operations, strict deadlines/terrain/stand/path/worker
fencing and lifecycle cases. Native TCP checks inject only server-owned queued
messages: both viewers receive exact plain11, late reentry sees authoritative
coordinates, resources remain unchanged, and eleven full-queue requests emit
ten bounded corrections. These prove dispatch/transport, not Lightning casting
or physical Windows/browser animation. Adjacent attacked/stagger, path/respawn,
combat/reward and spell checks plus TypeScript pass. Evidence: ignored
.local/knockback-_.log/.local/monster-knockback_.log and audio receipts.

## Ordinary monster cold

Owned targeted C3/19 Ice7 now uses World.monsterCold after its atomic MP/AG/
right-staff cost. Plain scroll486 (15/6) learns7 with the same Inventory/MagicList
receipt and joins Pasi stock. Other cold producers and PvP remain pending.

The independently audited original targeted Ice sender uses c10619070200 after
C3 decoding. Before accuracy, source AT_SKILL_SLOW checks existing cold. Active
cold skips resistance RNG and cannot refresh. Otherwise retResistance reads
RESISTANCE_COLD=0 (Monster.json resistances[0]): BYTE0 consumes no draw; raw
rand()%(r+1)==0 permits the effect for positive r. Resistance/existing cold
clears only the cast success bit. Damage, MP/AG and staff wear still apply;
an accuracy miss can still apply cold. Animation caster4800/target512:
c108190712c08200 succeeds, c108190712c00200 has no new cold effect.

Admission freezes the effect outcome and damage/wear/stagger RNG before durable
cost. Refused cost, stale actor or replaced/dead target cannot install cold.
If another committed cast applies cold during the DB wait, final application
clears this cast's effect bit and keeps the existing counter, while its damage
and cost still apply. An already-cold admission that expires during the wait
remains a no-effect cast; it does not reroll RNG. Already-consumed random draws
are never replayed during cost retries or final conflict reconciliation.

UserAttack.cpp's admitted AT_SKILL_SLOW branch sets m_ColdBeattackCount10,
DelayActionTime800, DelayLevel1 and m_ViewSkillState|2. Existing cold refuses
reapplication instead of refreshing. Source gObjSecondProc invokes
UserMagic.cpp gObjSkillBeAttackProc once per second for connected objects,
including corpses. Ordinary cold decrements each call and on zero clears delay,
level and bit2, then calls GCMagicCancelSend. Runtime uses one global pulse with
DWORD elapsed comparison, no accumulated catch-up calls, independent of AI.
Prepared owner-injected poison now takes the source poison-before-cold else-if
priority, including its final call. Cold resumes on the following second; the
Poison1 player cast is now active (see Poison1 section below).

Active user.cpp MoveMonsterProc adds300 to the forced ordinary400ms speed before
its1.3 diagonal multiplier, yielding700/910ms (normal400/520). Its strict> test,
one-step-per-tick and existing path clock/points stay intact. gObjMonsterProcess
checks NextActionTime+DelayActionTime before its next decision. The owner adds800
to the saved deadline while cold is active, so expiry does not retain a stale
baked-in penalty. Pending paths are still accepted only by existing owner tokens.
Summon-specific200ms movement and other status effects remain outside this slice.

UserViewport.cpp assigns BYTE m_ViewSkillState to the aligned viewport13 WORD
at record+4, little endian; record+3 remains padding. Cold monster512 at100,100:
c200111301820000000200646464643000. ProtocolAttack GCMagicCancelSend emits
c1061b070200 (plain C1, skill7, full targetBE512); it has no duration or success
bit. Existing viewers learn the initial effect from encrypted cast19;
late entrants receive the active viewport flag. The cold lifecycle itself
only broadcasts expiry; durable spell costs remain owned by the cast path.

Cold belongs to the monster object, survives caster departure and is discarded
on replacement/respawn/close. Respawn must clear the inherited viewport bit
because its fresh object spreads the corpse's remaining fields. No stale1B can
reach a later monster reusing the numeric ID. No settings/table/schema edits or
reference changes are required. Six focused cold tests include2048 compiled
application/expiry/movement states, DWORD pulse/no-refresh/dead/identity cases,
source packet decoding, live path/AI deadlines and native two-viewer/late-entry/
caster-departure/respawn/resource-conservation checks. These establish source
and socket behavior; physical Windows Ice animation remains pending. Logs:
ignored .local/cold-*.log and shared audio receipts.

Ice activation evidence adds1200 compiled effect/accuracy/damage RNG states,
nine owner lifecycle cases (including active/raced/expired cold across a cost
wait), SQL rollback/replay/races for7, and native lost-cost/peer/no-refresh/
expiry/reentry plus Pasi purchase/learning/staff-wear checks. Scroll learning
matches840 literal source states; all five scroll prices match1240 compiled
BuyMoney states and original Windows metadata. Logs: ignored .local/ice-*.log
and shared audio receipts. Physical Windows casting remains unverified.

## Prepared ordinary monster poison

World.monsterPoison requires current actor/monster identities, live caster/target
and the same map; Poison1 casting now calls it (section below). No new
scalar/table/schema or reference edits.

UserAttack.cpp's admitted AT_SKILL_POISON branch sets20 calls, shared lpAttackObj
and view bit1; active poison refuses without refreshing or replacing the attacker.
UserMagic.cpp gObjSkillBeAttackProc decrements before its modulo3 test, so damage
runs on calls2/5/8/11/14/17/20. Positive HP loses trunc(float32(float32(HP*3)/100))
with float32 subtraction; zero HP selects damage1 and stays0. Small positive HP
can lose0, and poison alone cannot kill a live ordinary target. No invented
minimum damage or poison EXP/death is added.

The poison branch takes priority over cold, even when poison reaches0 that call.
An initial20-call poison plus10-call cold therefore expires as1B/skill1 at call20,
then1B/skill7 at call30. The same global DWORD pulse coalesces missed seconds
without a burst and runs with AI disabled. Bits clear independently: viewport13
shows3 while both statuses are active,2 after poison ends,0 after cold ends.
Poison cancel for monster512 is plain c1061b010200 (full targetBE).

Successful Ice application updates the source shared attacker for future poison
credit; failed/repeated Ice or poison leaves it unchanged. At each positive live
pulse, UserPk.cpp gObjLifeCheck adds source monster hit damage before testing its
send type. The owner joins the same bounded contribution ledger as ordinary hits:
no immediate EXP/Zen/drop, MP/AG/staff wear, attacked0/stagger4 or resting reset.
The later normal kill consumes those contributions with existing cap/range/time
pruning. A disconnected/replaced caster cannot transfer credit to a reused ID;
HP loss and expiry continue. Corpses cannot recreate an already-settled ledger.

DamageSendType1 calls ProtocolAttack GCDamageSend(int,int), which returns for
non-character targets. Ordinary monster poison sends neither15 nor F3/07 for
its pulses; no synthetic packet is broadcast. Its expiry1B reaches current
viewers; late entrants receive view bit1 in the existing aligned viewport WORD.
Replacement/respawn/close discard old counters/attribution, and fresh respawn
clears inherited poison/cold bits. PvP, summons and other damage/status paths
remain outside this ordinary-monster scope.

Six focused poison checks include6144 compiled original application/priority/
float32/attribution states and the literal monster no-send overload, source
pulse boundaries, normal kill EXP sharing, actor reuse and native two-viewer/
late-entry/quiet-pulse/20-then30 cancellation/respawn/disconnect/resource checks.
These verify source and socket behavior; physical Windows animation remains
pending. Logs: ignored .local/poison-*.log and audio receipts.

## Poison1 cast, resistance and scroll480

Owned targeted C3/19 skill1 (Poison) is admitted for Wizard/Soul Master/MG with
the existing atomic MP/AG/staff cost endpoint and ordinary magic damage.
UserAttack.cpp AT_SKILL_POISON: an existing poison counter refuses with no RNG;
otherwise retResistance(RESISTANCE_POISON=1, monster resistances[1]) runs before
accuracy, zero consuming no RNG. Resistance or active poison clears only the
animation success bit; damage still lands and accuracy misses still apply the
effect. The status is installed after the durable cost, so a counter installed
during the DB wait is never refreshed. Plain scroll480 (15/0, energy 140 from
Skill.json) learns atomically and joins Pasi stock (19 of 29 rows, buy28900/
sell9600). Evidence: 1200 compiled poison source states, SQL rollback/replay/
races, lifecycle hit/resisted/miss/denied/stale/lethal/active/race/expired and
native lost-cost/peer/no-refresh/20-call expiry/reentry. Physical Windows
animation and other skills remain pending.

## Directional skills: 1E cast and 1D hits (Evil Spirits 9)

Source: ProtocolAttack.cpp CGDurationMagicRecv/CGBeattackRecv, CObjUseSkill::UseSkill
(x,y,dir), SpeedHackCheck, EnableSkill. Client codecs: evil-spirits.ts.
C3/1E [skill,x,y,dir,0] needs a learned skill and the shared speed check, then charges
MP/AG through the existing atomic endpoint (no staff wear), broadcasts the encrypted
C1/1E [skill, caster BE, x, y, dir] to the owner and viewers and sends the MP/AG packet.
Short MP is silent. C3/1D [skill,x,y,serial,count,ids BE] has no 1E-skill match
requirement: any committed cast within 8s authorizes five 1D packets. A skill the class
may not use disconnects; repeated target IDs disconnect; the speed penalty drops
packets; each live ordinary monster in the owner's viewport takes normal magic damage
with per-hit staff wear and ordinary kill/EXP/drop handling, with no 0x19 animation.
Skills 5 Flame, 8 Twister, 9 Evil Spirits, 10 Hell Fire, 13 Blast and 14 Inferno are
enabled (durationSpells): the source 1D allowlist gives them no skill-specific server
rule beyond normal magic damage. Skill 12 Aqua Beam (AT_SKILL_FLASH in the source allowlist; an
earlier note here wrongly called it absent) uses the same 1E/1D rules; scroll 491 (buy 345500/sell 115100)
teaches it and Pasi offers 28 rows. Plain scrolls 484/487/488/489/492/493
learn atomically and Pasi now offers 26 of29 rows (Evil Spirits buy117600/sell39200;
Flame 44100/14700, Twister 63700/21200, Hell Fire 194100/64700, Blast 428000/142600,
Inferno 647600/215800). Area/knockback/status effects beyond damage are not source-backed. Evidence: 1344 scroll-learning,
1384 price and 1200 damage source states, two world tests and a native encrypted
lost-reply cast/hit/reentry test. Physical Windows acceptance remains pending.

Skills 19 Earth Cut, 20 Stab, 21 Upper Cut, 22 Spin Attack and 23 Cross Sword (Knight/Magic
Gladiator) use C3/19 with the normal physical damage, the weapon wear slot of a normal
attack, damage*(200+energy/10)/100 (energy/30 for Magic Gladiators), the knockback and the 0x19 animation. They are granted by worn weapons with the skill bit (weapon-skills.ts), not learned. Activation: partial; Windows animation acceptance are pending. Evidence: sword-skill
test and the unchanged spell-core class/cost source parity.

Skill 41 Twisting Slash (Knight/Magic Gladiator, Orb 391) is a melee skill on the 1E/1D path: each 1D target takes
one normal physical hit times (200+energy/10)/100 (energy/30 for Magic Gladiators) with ordinary weapon wear, no 0x19
animation and no knockback (source pushes only 19-23 and Lightning). Skill 42 (Orb 396, Blade Knight) uses (240+energy/10)/100. Skill 43 (Orb 403) uses (230+energy/10)/100. Skill 55 Fire Slash (Magic Gladiator, Orb 400) uses (230+energy/30)/100; its 45% roll lowers the monster's defense 10% for 10 s before the hit (0x19 animation, 1B cancel at expiry; viewport state bit 0x40 is set on the monster record and cleared at expiry/respawn). Skill 52 Penetration (Elf, Orb 401) hits each 1D target for 250% of a normal ranged hit and spends one arrow per target. Skill 47 Fury of Light (Orb 397) uses (225+energy/div)/100 mounted on a Dinorant, (210+energy/div)/100 on a Horn of Unilia, otherwise the plain hit; helper-slot pets/mounts without option bits are admitted by the combat profile but have no other effect yet. Other melee 1E/1D skills share
`skillMultiplier` in spell-combat.ts. Activation: partial; Windows animation acceptance pending. Evidence: sword-skill test.

Skill 18 Defense (Knight/Magic Gladiator, granted by a worn shield with the skill bit) uses C3/19: MP is paid, action 0x18/18 goes
to the viewport and, for 4 s, monster hits above 1 are halved (`>>1`) before the Mana Shield absorbs. The source also spends MP when
no shield is worn and ends the stance on any later targeted cast; here a refused cast is free and only time ends it. Activation:
partial (monster hits only, no PvP); Windows animation acceptance pending. Evidence: mana-shield test.

Skill 51 Ice Age (Muse Elf, Orb 402) uses C3/19 on a monster: MP/AG are paid, then one normal ranged hit times 2 (arrow and weapon wear
through the plain-hit cost, no knockback) with the 0x19 animation. Before the hit a 40% roll (none while held) holds the monster for 7 landed hits or 7 s (no refresh): its route is dropped with a position resend, it plans no movement but may still attack, and a 1B cancel(51) ends it (release uses a 7000 ms deadline). Evidence: melee-skill and monster-harden tests.

Skill 24 Multi Arrow (Elf, granted by a worn crossbow/bow with the skill bit) casts with C3/1E
for 5 MP; each C3/1D target then takes a normal ranged hit with one arrow and the usual weapon
wear. Activation: partial; no 0x19 animation (the source sends none for 1D), per-shot serial speed
detection is approximated, and Windows animation acceptance is pending. Evidence: sword-skill test.

Skill 16 Mana Shield (Wizard/Magic Gladiator, scroll 495) uses C3/19 on oneself only. Effect: absorbs
(10 + dexterity/50 + energy/200)% of each monster hit for 60 + energy/40 seconds while each absorption
costs max(1, trunc(mana/100)*2) mana and is skipped when the cost reaches the current mana; mana and
HP commit in one dataserver transaction and the 1B cancel is sent at expiry or dropped on death/leave.
Corrections to the source (not ported on purpose): the party check there lets any player be shielded
when both have no party (-1 == -1), MP was spent even when the effect was refused, and the cost
`(WORD)mana/100*2` was free below 100 mana and wrapped above 65535. Party members need a party system;
until then only the caster is accepted. Activation: partial; PvP damage, Windows animation acceptance
and party targets are pending. Evidence: mana-shield, sword-live (native) and received-damage tests.

Skill 26 Heal (Elf, Orb of Heal 392) heals the caster or a visible party member by (level+1)*5 + energy/5 up to MaxLife. The
source has no party, range or target validation (any player index, anywhere) and is not ported. Self: Life and the
MP/AG cost commit in one dataserver transaction. A member: the caster pays the cost, then the member's own connection
commits the Life through the fenced `life-heal` operation. Activation: partial (Windows animation acceptance pending).
Evidence: sword-skill, sword-live (native orb learn + cast), mana-shield, dataserver life-heal and heal-live
(two native clients, member heal) tests.

Skills 27 Defense and 28 Attack (Elf, Orbs 393/394) buff only the caster for 60 s: defense is added to the
defense used against monster hits, attack to the damage of the caster's normal hits, sword skills and Multi
Arrow after the defense subtraction. Activation: partial (self only, no viewport state bits, no PvP).
Evidence: mana-shield test (elf buffs) and sword-skill learning mapping.
