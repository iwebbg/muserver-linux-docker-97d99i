# Reset command

`/reset` now uses authenticated DataServer persistence and the existing native chat
transport. `MU_RESET_COMMAND_ENABLED=1` is the source default; set it to0 in `.env`
to refuse the command. Compose forwards Enable only to DataServer. The
GameServer-owned `MU_RESET_COMMAND_SYNTAX` keeps its existing blank/missing fallback
to `/reset`, accepts a custom token and takes no arguments. Recreate the owning
services after edits. Rule fields/paths: [CONFIGURATION.md](CONFIGURATION.md).
Grandreset execution remains pending; its JSON is loaded/validated only.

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
The hero must be alive. Skills, quests, position, PK fields, inventory, warehouse
and item serial state are preserved. No item minting or inventory clearing occurs.

requireEmptyInventory0 skips the check,1 requires empty worn slots0..11 and2
requires all76 slots empty, using the existing item10 empty marker. clearInventory,
requireItem and clearPlayerKills must be0 for execution; configured nonzero values
refuse without changing character, money or credits. Their destructive/item
semantics remain future work. Unsupported formula IDs likewise refuse.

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

## Focused evidence

`node tools/testing/limited-check.mjs reset` runs9 checks under audio: source-enable
forwarding, formulas/classes/expiry/limits, strict rule/prerequisite refusal,
concurrent replay, rollback, stale epochs/requests, authenticated HTTP and actual
NativeSession Wizard/Knight flows. Those flows use the real rolling encoder and
TCP listener, custom syntax, ignored spoofed sender bytes, NPC-window gating, a lost
post-commit HTTP response, native character switch and reentry with persisted
points/money/base stats. The spoofed sender has no authority: the selected hero
alone changes. Helpers do not edit the client or fabricate UI state.

All database seeding and mutations occur in temporary PostgreSQL instances.
Physical chat UI, upgraded Windows executable parity, deployment, full simulation
leveling and grandreset execution remain unverified/unimplemented as applicable.
