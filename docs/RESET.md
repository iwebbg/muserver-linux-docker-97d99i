# Reset command

`/reset` now uses authenticated DataServer persistence and the existing native chat
transport. `MU_RESET_COMMAND_ENABLED=1` is the source default; set it to0 in `.env`
to refuse the command. Compose forwards Enable only to DataServer. The
GameServer-owned `MU_RESET_COMMAND_SYNTAX` keeps its existing blank/missing fallback
to `/reset`, accepts a custom token and takes no arguments. Recreate the owning
services after edits. Rule fields/paths: [CONFIGURATION.md](CONFIGURATION.md).
Grandreset execution is active through the supported contract below, with its own
Enable/Syntax and JSON rule table.

## Supported rule contract

A rule matches the exact public Character.Class (including evolved codes), or
classCode=-1, and the character's current Resets range. Each -1 range endpoint is
unbounded. Zero matches refuse; multiple matches refuse without guessing a
first-row, most-specific-class or range precedence. Class order and range overlap
behavior in the upgraded Windows executable are unverified.

The resulting count is current Resets+1. As a conservative boundary, a finite
maxResets also caps that resulting count: the default999 allows998→999 and
refuses999→1000. This cap is explicit; the source's range comments alone do not
prove the Windows boundary behavior. Resets/GrandResets stay signed SQL ints.

VIP selects the vip object only for IsVip=1 and VipExpirationTime greater than
PostgreSQL's current clock; an expired VIP uses normal. This follows the website's
character VIP representation. The selected tier's minimum level, price and bonus
fields are authoritative. Source numeric flags remain0/1 in JSON.

Let N be the resulting reset count, P existing free points, S the sum of all four
current attributes and B the selected tier's bonusPoints:

| Field / source ID     | Implemented calculation           |
| --------------------- | --------------------------------- |
| priceFormula0         | price                             |
| priceFormula1         | price × N                         |
| bonusPointsFormula0   | P + B                             |
| bonusPointsFormula1   | P + B × N                         |
| bonusPointsFormula2   | B × N                             |
| bonusPointsFormula3   | B                                 |
| bonusPointsFormula4   | S + P + B                         |
| bonusPointsFormula7   | S + B                             |
| bonusPointsFormula5/6 | Refuse: ambiguous source comments |

These IDs come from DTData/ResetSystem.dat comments. The next-reset multiplier is
consistent with the website's PreviewCharacterReset/ResetProfileSettings. This
implements the documented contract, not verified execution of the upgraded binary.
Formula4/7 use the literal full attribute sum, including base attributes; they do
not silently subtract class defaults.

A successful reset writes cLevel=1, Experience=0, Resets=N, calculated free points
and Money minus the exact fee. Exact-price money can become0. resetStats=1 restores
the source level-one family attributes while retaining Class, evolution and
GrandResets. resetStats=0 keeps attributes. Level-one unbuffed maxima use source
class growth; current HP/MP are clamped down to those maxima without healing.
The hero must be alive. Skills, quests, position, warehouse and serial reservations
are preserved. PK fields follow clearPlayerKills below; inventory follows the
selected tier's clearInventory mode.

requireEmptyInventory0 skips the check,1 requires empty worn slots0..11 and2
requires all76 slots empty, using the existing item10 empty marker. These checks
run before clearing: clearInventory cannot satisfy a prerequisite by deleting
the required equipment itself. requireItem 1 consumes the rule's requiredItem (see below);
ambiguous formula IDs remain future work.

Price must fit0..2000000000 and rewards must fit their real destinations. Free
points and final maxima must fit the native F3/03 WORD fields (<=65535); attributes
stay within signed smallint. Credits plus bonusCredits must fit0..2147483647.
Overflow refuses the entire operation. The default1000×N reward therefore cannot
execute reset66 without a different supported point policy. No schema widening,
truncation, saturation or automatic reward reduction is used.

## Transaction and session behavior

DataServer POST /characters/reset requires the internal bearer plus authenticated
account/owner/connection/token, selected name/epoch, request UUID and shared
inventory revision. Lock order is account, online status, lease, hero and the
ASCII case-folded MEMB_CREDITS row. Missing credit rows are created canonically
only when a positive bonus is committed; a unique existing case spelling is
preserved. Ambiguous case-variant rows or invalid balances refuse without repair.

Hero, credit bonus, shared027 revision and receipt commit together. Same-ID retries
compare the digest and current hero/inventory/credit snapshot, then return the
cached result without spending or awarding twice. Changed/stale/reused requests
refuse. SQL failures roll back every write, including a newly created credit row.
Another selection invalidates the old epoch. Success revokes vault PIN authority.
No migration or public identifier changes are required.

GameServer requires the NPC window closed and serializes the operation with the
session's other actions. A lost DataServer response is retried once with the same
UUID/revision. After confirmed success it removes the world actor, flushes only
position and releases the character selection before sending final money22FE,
notice0D and `c105f10201`. The latter is the existing native F1/02 mode1 character
switch response, not a bulk stat-update packet. The client requests its real
roster and selects again to receive the new F3/03 stats. The authenticated account
session stays online. Failed resets keep the current actor selected.

Reference trace: source user.cpp/classdef.cpp and DefaultClassType provide base
attributes/growth; ProtocolChat.cpp provides command chat/notice. The read-only
client's packages/protocol/src/character-switch.ts records GS417280's post-cleanup
response; apps/desktop/session.ts handles incoming kind1 in selected state and
requests the roster without requiring a pending local close. This reuse is
verified over native TCP; the customized Windows reset command's UI sequence
itself has not been run.

## Grandreset command

`/grandreset` takes no arguments. DataServer reads
`MU_GRAND_RESET_COMMAND_ENABLED=1`; GameServer reads
`MU_GRAND_RESET_COMMAND_SYNTAX=/grandreset`. These source defaults are independent
of the normal reset command. Blank/missing syntax falls back to `/grandreset`;
case-insensitive collisions with any other command stop startup. The existing
`GrandResetSystem.json` and read-only mount are authoritative for all31 fields.

Match class/current GrandResets range uniquely, select the normal/active VIP tier
and enforce its requiredResets and minLevel. The owner explicitly confirmed the
consumption rule: subtract exactly that tier's requiredResets and preserve the
surplus. With requirement50,51→1 and55→5;49 refuses. This also matches the website's
ResetProfileSettings.resetsAfterGrandReset with consumeRequiredResets=true.
The .dat comments alone do not describe consumption; this is the owner-approved
server contract, not a claim about running the upgraded Windows executable.

Increment GrandResets by1, set level/EXP to1/0 and apply price/point formulas using
the **resulting GrandResets** as N. Source defaults require normal level350 or VIP
level330,50 resets,5000000/4000000 Zen, base-stat reset, formula3 with0 free points,
and1000 credits. Formula3 replaces existing free points with0; it does not retain
or refund them. JSON edits can use other supported formulas0..4/7. Negative
balances, ambiguous matches, unsupported clearing/item policies and overflow
refuse without partial changes. A finite maxGrandResets caps the resulting count.
All shared SQL/native limits and no-heal maxima rules above apply.

POST /characters/grand-reset uses the same account/lease/hero/credit lock order and
atomic027 receipt as reset. Its digest includes the distinct operation name;
reset and grandreset cannot reuse each other's UUID receipt. GrandResets, the
reset deduction, fee, stat/point outcome and credit bonus commit or roll back
together. Unique case-folded credit rows retain spelling; missing rows are created
only for positive rewards. Skills, quests and position stay; inventory and PK
follow the same optional policies below.
No migration or public schema change is needed.

GameServer uses the same closed-NPC-window gate, one same-UUID retry after HTTP
response loss, post-commit actor/selection cleanup and `c105f10201` roster/reentry
sequence. A failed grandreset keeps the actor selected. No reward, close response
or success notice precedes confirmed persistence.

## Optional inventory clearing

The selected normal/VIP tier's clearInventory0 preserves all760 bytes,1 clears
worn slots0..11 (first120 bytes) and2 clears all76 slots. Cleared item10 slots are
all FF bytes. The two checked-in JSON files retain their original0 defaults;
operators enable this only by editing their rule and recreating DataServer.
These mode meanings come directly from the29/31-column source table comments.
No database or original resource file is rewritten merely by loading settings.

DataServer requires a loaded item catalog before any destructive clear. It
validates the original inventory and refuses unknown/malformed/overlapping data
or the unresolved389 client footprint. Clearing, counters, fee, PK and rewards
commit in one transaction. Inventory's existing031 location trigger removes live
serial locations for deleted items; permanent028 serial reservations remain,
including after an all-inventory clear. There is no serial recycling or item
minting. SQL failure rolls every change back, including location-index changes.

A successful receipt contains the resulting inventory and mode. Retrying the
same request UUID compares that result against persisted bytes and returns the
same outcome. GameServer independently checks that the returned bytes equal
exactly the announced clear range and retain every byte outside it. A denial
must report mode0 and the unmodified inventory. Confirmed success then uses the
normal character-selection cleanup; real inventory packets on reentry expose the
remaining bag/equipment. The current actor never receives a fabricated live
multi-item deletion acknowledgement.

## Optional PK cleanup

Both JSON rule tables support the existing top-level `clearPlayerKills` flag.
The checked-in defaults remain0. For a selected matching rule,0 preserves all
three public fields exactly (including nullable legacy values and signed counts),
and1 writes `PkLevel=3`, `PkCount=0`, `PkTime=0`. This is a shared normal/VIP rule
field; it applies to either selected tier. It is not a separate command or an
extra `.env` switch. Edit the appropriate JSON and recreate DataServer.

The neutral state follows source UserPk.cpp (`PK_LEVEL_DEFAULT`, count0/time0)
and the website's PreviewCharacterPkClear/97d99i repository. Signed PkCount values
can represent the source's hero state; flag0 must not normalize them. All three
fields accept their legacy nullable signed-int representation in persistence.
Invalid numeric state refuses without writes. The website preview's neutral
result supports the reset flag; standalone /pkclear is documented separately in
[PK-CLEAR.md](PK-CLEAR.md). Customized Windows reset executable behavior remains
unverified.

PK changes commit with the reset/grandreset counters, fee, point/credit rewards
and027 receipt. Every refusal preserves PK, including empty-equipment/inventory,
level, money and unsupported policy refusals. SQL failures roll back all changes.
The receipt snapshot now includes all three PK fields, so a later SQL PK change
invalidates a cached replay. Old receipt snapshots without those fields refuse
safely rather than issuing another reset or accepting an incomplete snapshot.

GameServer validates the returned PK state before acknowledgement. A changed PK
level must be the full neutral3/0/0 state. After normal actor cleanup and real
roster/reentry, F3/03 offset44 carries the new PkLevel; there is no invented live
PK/status packet. Protocol/decoder: character-packets.ts mapEntry and the read-only
client's packages/protocol/src/map-entry.ts. Normal reset and grandreset both use
this existing packet path.

## Focused evidence

`node tools/testing/limited-check.mjs reset` runs9 checks under audio: source-enable
forwarding, formulas/classes/expiry/limits, strict rule/prerequisite refusal,
concurrent replay, rollback, stale epochs/requests, authenticated HTTP and actual
NativeSession Wizard/Knight flows. Those flows use the real rolling encoder and
TCP listener, custom syntax, ignored spoofed sender bytes, NPC-window gating, a lost
post-commit HTTP response, native character switch and reentry with persisted
points/money/base stats. The spoofed sender has no authority: the selected hero
alone changes. Helpers do not edit the client or fabricate UI state.

`node tools/testing/limited-check.mjs grand-reset` runs20 focused checks: the9
reset checks above,9 grandreset checks and2 shared command-config checks. New
coverage includes normal/VIP requirements/formulas, count consumption51→1/55→5,
independent Enable/Compose forwarding, syntax fallback/collisions, SQL rollback,
competing IDs, cross-operation receipt reuse and native Wizard/Elf TCP. The native
flows keep reset disabled while grandreset succeeds, lose its first committed
HTTP response, receive the real roster and reenter with confirmed level, points,
base stats and money; SQL checks confirm the persisted reset/grandreset counters. This is native TCP acceptance; browser chat
UI and Windows reset/grandreset execution remain unverified.

`node tools/testing/limited-check.mjs reset-pk` runs25 focused checks: the affected
reset/grandreset checks plus PK flag0/1, normal/VIP, nullable/signed state,
malformed replies, SQL rollback, eight-way same-ID retry, changed-PK replay
fencing and worn-versus-bag inventory prerequisites. Native reset and grandreset
flows start at PK6, lose the first committed HTTP reply, return through the real
roster and decode PK3 from F3/03 offset44 after reentry. Checked-in JSON defaults
and original reference resources remain unchanged.

`node tools/testing/limited-check.mjs reset-inventory` runs24 focused checks:
existing reset/grandreset behavior, both clear modes for both commands, SQL
rollback and unchanged serial reservations, unknown/missing catalog refusal,
prerequisites before clearing and eight-way same-ID retries. Native reset mode1
and grandreset mode2 lose the first committed HTTP reply and reenter through the
real roster with exact retained bag/all-empty inventory bytes. Defaults stay0.

All database seeding and mutations occur in temporary PostgreSQL instances.
Physical chat UI, upgraded Windows executable parity, deployment, full simulation
leveling remain unverified/unimplemented as applicable.

## Required item (requireItem)

With the selected tier's `requireItem` 1, the matching rule's `requiredItem` (group, index, level, count) must be present in the bag: `count` items with that exact definition and +level, one per slot, slots
12..75 only (worn items are never consumed). They are removed in the same transaction as the counters and fee (the location trigger retires live serials; reservations stay). A shortage refuses with
MSG309 and MSG310 ("You need %dx%s.", name from `requiredItem.name`) and changes nothing. Stacking items (potions, arrows/bolts) keep their quantity in the durability byte and are refused as
unsupported_policy. The reply lists the consumed slots (`itemSlots`); GameServer checks they are bag slots and that the returned inventory equals the original minus exactly those slots (and the clear range).
Assumption: DarksTeam consumes the items on success only. Unit tested for the reset rule function; no live database test of the consumption yet.
