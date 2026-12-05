# M6 combat foundation

GameServer derives source combat profiles from its own validated snapshot of
config/items/Item.json, mounted read-only. The world owns profile caching and
invalidation on level/stat/inventory changes. No runtime source is imported from
DataServer. This is the ordinary-equipment foundation for combat, not an active
attack, damage, death or reward path yet.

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
the legacy penalty/count state machine and attack admission remain pending.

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
Attack admission, normal damage application, ammo/durability transactions,
monster retaliation, death/respawn, EXP/drop and complete equipment effects remain
required next work. Source parity for profiles does not prove a playable combat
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
passes. These are arithmetic/transport primitives; live attack admission, durable
ammo/wear and kill awards must be connected before claiming a playable attack.

## Durable normal-attack resource costs

The authenticated DataServer `/characters/combat-cost` operation is now available
for the upcoming live attack handler. It binds the selected lease/epoch, shared
inventory revision, request UUID and SHA256 of the entire760-byte inventory.
It applies at most one ammo decrement and one worn-hand durability decrement,
inside the locked Character/lease transaction. No arbitrary bytes, item transfer,
Zen, skill, HP or reward mutation is accepted by this operation.

Elf crossbows4/8..14 and4/16 require bolts4/7 in the left hand; bows4/0..6 and4/17
require arrows4/15 in the right. Missing/zero/wrong ammo refuses both changes.
The last ammo clears its complete10-byte record; a broken weapon remains stored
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
world's item-identity counter lifecycle and dispatch integration remain next work;
this helper alone does not consume player resources or acknowledge an attack.

The combat-cost target passes6 focused checks under audio:1000 deterministic
cases against compiled actual CItem wear/state functions; strict thresholds,
WORD wrap and hand selection; exact byte conservation/removal/refusals; real
HTTP authorization/body validation; eight identical concurrent retries; changed
payload/stale/shared-revision rejection; SQL trigger failure rollback; different
request races; unchanged Zen/serial ledger and single remaining ownership.
TypeScript and the affected combat-profile reference checks also pass. No public
schema or persistent account is changed. Ammo/wear is a prepared durable API;
normal attack/kill EXP is not yet a complete active gameplay path.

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
that remains compatibility acceptance work. Monster award calculation, damage
contribution distribution, party/event bonuses and the live kill dispatcher must
still supply the correct award before this API is a gameplay progression loop.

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
are changed. Live kill/level-up packet dispatch is still the next integration.
