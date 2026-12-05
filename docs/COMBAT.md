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
