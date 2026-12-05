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
