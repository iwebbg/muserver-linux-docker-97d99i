# Current status

- DarksTeam /reload (task 56): /reload 1 monsters (population replaced), 2 shops (DataServer re-read), 3 tables (item/Zen drops, experience); MSG177-183, GMSystem `reload`. Live native-client test.
  Focused shared-audio tests, compose and TypeScript pass. Completed task cadence:56/10 (owner-run regression pending).
- DarksTeam /evo (task 55): MU_EVO_COMMAND_* settings, fenced class change with fee (DataServer evolve), MSG184-192, return to character selection. Live native-client test (success, level, Zen, evolved, Magic Gladiator).
  Focused shared-audio tests, compose and TypeScript pass. Completed task cadence:55/10 (owner-run regression pending).
- DarksTeam /setlevel and /setzen (tasks 53 and 54): GM commands with a durable DataServer write (set-character-value), MU_SETLEVEL_/MU_SETZEN_ settings, GMSystem permissions. Live native-client test.
  Focused shared-audio tests, compose and TypeScript pass. Completed task cadence:54/10 (owner-run regression pending).
- DarksTeam reset required item (task 52): requireItem consumes `requiredItem` count from the bag on /reset and /grandreset (MSG309/310); stacking items stay unsupported. Rule-function and message tests; no live DB test of the deletion.
  Focused shared-audio tests and TypeScript pass. Completed task cadence:52/10 (owner-run regression pending).
- DarksTeam MSG318 (task 51): reset/grand reset replies carry creditsAdded and the player gets "%d credits has been added to your account.". DataServer and native live tests updated.
  Focused shared-audio tests and TypeScript pass. Completed task cadence:51/10 (owner-run regression pending).
- DarksTeam MSG235 (task 50): the non-VIP entry hint now has its first line "You are currently not a vip member." Live test updated.
  Focused shared-audio tests and TypeScript pass. Completed task cadence:50/10 (owner-run regression pending).
- DarksTeam MSG200 (task 49): /move to Icarus on Uniria answers "...while riding uniria." instead of the generic riding text. Unit tested.
  Focused shared-audio tests and TypeScript pass. Completed task cadence:49/10 (owner-run regression pending).
- DarksTeam MSG122 (task 48): commands refused because the vault window is open now answer "Close your vault first.". Five existing live suites updated.
  Focused shared-audio tests and TypeScript pass. Completed task cadence:48/10 (owner-run regression pending).
- DarksTeam MSG319 (task 47): a gate request refused for the destination gate's level now tells the required level. Unit tested in the gate travel suite.
  Focused shared-audio tests and TypeScript pass. Completed task cadence:47/10 (owner-run regression pending).
- DarksTeam /drop GM command (task 46): MU_DROP_COMMAND_ENABLED/_SYNTAX, GMSystem `drop` permission, MSG153-157; the item is created by the serial ground-award path at the GM's feet. Live native-client test (item bytes in the ground table, refusals).
  Focused shared-audio tests, compose and TypeScript pass. Completed task cadence:46/10 (owner-run regression pending).
- DarksTeam DecreaseElfArrows (task 45): MU_DECREASE_ELF_ARROWS=0 stops Elf bow attacks from spending an arrow (default 1 = source). Unit tested with the durable cost counted.
  Focused shared-audio tests, compose and TypeScript pass. Completed task cadence:45/10 (owner-run regression pending).
- DarksTeam NPC buffers types 3/4 (task 44): the Elf Orb of Defense/Damage NPCs apply the skill 27/28 value (elfBuffValue shared with the Elf skill) for 60 s after the fenced charge. Live native-client test.
  Focused shared-audio tests and TypeScript pass. Completed task cadence:44/10 (owner-run regression pending).
- DarksTeam NPC buffer conversation + Mana Shield (task 43): talking to a buffer NPC checks VIP/level/reset/grand reset gates (MSG244-250), refuses a running effect (MSG254) and otherwise charges the price through the
  fenced command charge (MSG251) before applying Mana Shield (MSG255). Live native-client test; the fixed charge helper gained grand-reset/VIP text parameters (movecharge suite passes).
  Focused shared-audio tests and TypeScript pass. Completed task cadence:43/10 (owner-run regression pending).
- DarksTeam NPC buffers table (task 42): config/commands/NPCBuffers.json (48 named rows of NPCBuffers.dat), validated parser and the NPCs spawn in the viewport. Unit tested; talking to them is the next task.
  Focused shared-audio tests and TypeScript pass. Completed task cadence:42/10 (owner-run regression pending).
- DarksTeam Party Bonus (task 40): event 1 of the schedule adds MU_PARTY_BONUS_EXP_PERCENT to the experience rate of party members; MSG301-303. The manager and the announcements are unit/live tested; the per-member bonus is covered by a real kill test (a party member gains, a solo player does not). Focused shared-audio tests and TypeScript pass.
  Completed task cadence:41/10 (owner-run regression pending).
- DarksTeam EventManager + Happy Hour (task 39): config/events/EventManager.json schedule, MU_EVENT_MANAGER__/MU_HAPPY_HOUR__; experience and drop bonuses with MSG297-299. Unit and live tested (the live test drives a fake clock). Also fixed: messages.text printed %% literally;
  the time-command test expected the old settings. Focused shared-audio tests and TypeScript pass. Completed task cadence:39/10 (owner-run regression pending).
- DarksTeam ItemDropRate.txt (task 38): the table rows now add extra item piles to real kills. Live kill test. Focused shared-audio tests and TypeScript pass.
  Completed task cadence:38/10 (owner-run regression pending).
- DarksTeam ItemDropRate.txt table (task 37): config/monsters/ItemDropRate.json (65 rows as named fields), parser, start-up validation against the item tables and the per-kill roll (rollItemDrops). Unit tested; not yet wired into kills (task 38).
  Focused shared-audio tests and TypeScript pass. Completed task cadence:37/10 (owner-run regression pending).
- DarksTeam CalCharacter.ini [MagicDamage] (task 36): magicMinEne/magicMaxEne divisors of CalCharacter.json applied to the player combat profile. Unit tested.
  Focused shared-audio tests and TypeScript pass. Completed task cadence:36/10 (owner-run regression pending).
- DarksTeam CalCharacter.ini [AttackDamage] (task 35): damage/bowDamage divisors (min/max, right/left hand) of CalCharacter.json applied to the player combat profile. Unit tested.
  Focused shared-audio tests and TypeScript pass. Completed task cadence:35/10 (owner-run regression pending).
- DarksTeam CalCharacter.ini [SuccessfulBlocking]/[Defense] (task 34): blockingAgi/defenseAgi divisors of CalCharacter.json applied to the player combat profile. Unit tested.
  Focused shared-audio tests and TypeScript pass. Completed task cadence:34/10 (owner-run regression pending).
- DarksTeam CalCharacter.ini [AttackSpeed]/[MagicSpeed] (task 33): config/commands/CalCharacter.json per-class Agility divisors (source values shipped). Unit tested. Focused shared-audio tests and TypeScript pass.
  Completed task cadence:33/10 (owner-run regression pending).
- DarksTeam [ResetSkillsCommand] (task 32): /resetskills (MU_RESETSKILLS_COMMAND_*) with a fenced charge that restores the class MagicList; MSG320-325. Live tested. Focused shared-audio tests and TypeScript pass.
  Completed task cadence:32/10 (owner-run regression pending).
- AllowKillersToMove live test (task 30): a murderer's /move is accepted and charged when MU_ALLOW_KILLERS_TO_MOVE is on (the refusal case already existed). Focused shared-audio tests and TypeScript pass.
  Completed task cadence:30/10 (owner-run regression pending).
- DarksTeam Common.ini [AntiAfk] + AfkSafeZones.txt (task 29): MU_ANTI_AFK_* with config/commands/AfkSafeZones.json; per-connection check timer, MSG312-315, warp to town or disconnect. Disabled by default; the AFK definition is an
  assumption (see CONFIGURATION.md). Unit and live tested. Focused shared-audio tests and TypeScript pass. Completed task cadence:29/10 (owner-run regression pending).
- DarksTeam Common.ini [ExcellentItemDrop] (task 28): MU_EXCELLENT_DROP_MIN/MAX_OPTIONS bound the excellent option count of monster drops (0/0 = source roll). Unit tested.
  Focused shared-audio tests and TypeScript pass. Completed task cadence:28/10 (owner-run regression pending).
- DarksTeam Common.ini [ManaShield] (task 27): MU_MANA_SHIELD_* settings parametrize the Mana Shield percent and duration (source defaults, cap, operator divisors). Unit tested.
  Focused shared-audio tests and TypeScript pass. Completed task cadence:27/10 (owner-run regression pending).
- DarksTeam Common.ini [Heal]/[Mana] (tasks 25 and 26): potion percents (MU_POTION_*_PERCENT, both services, 97d source defaults) and the potion usage delay with MSG277/278. Unit and live
  tested; the older potion tests set the delay to 0. Focused shared-audio tests and TypeScript pass. Completed task cadence:26/10 (owner-run regression pending).
- DarksTeam Character.ini (task 24): config/commands/CharacterStatLimits.json per-class stat maxima for point allocation and the add commands, bounded by MU_MAX_STAT. Unit tested.
  Focused shared-audio tests and TypeScript pass. Completed task cadence:24/10 (owner-run regression pending).
- Test completion (task 22): ZenDropSystem now has a kill-level test: matching rows add independent piles at the monster, filtered rows add none, the ordinary drop is
  unchanged. Completed task cadence:22/10 (owner-run regression pending).
- Test completion (task 23): DynamicExpSystem bracket, ExpSystem map bonus, reset range and VIP bonus are checked against the awarded experience of a real kill.
  Completed task cadence:23/10 (owner-run regression pending).
- Test completion (task 21): the AllowKillersToUseShops gate was actually enforced by World.merchant (PK level 5+), so the flag now lifts that gate (the earlier
  server-side check could never run); unit tested together with the unchanged distance/map rules. Completed task cadence:21/10 (owner-run regression pending).
- DarksTeam ZenDropSystem (task 20): config/monsters/ZenDropSystem.json (validated named rows) adds independently rolled extra Zen piles to ordinary monster drops. Unit tested
  (filters, rates, amounts); not tested through a live kill. Focused shared-audio tests and TypeScript pass. Completed task cadence:20/10 (owner-run regression pending).
- DarksTeam AllowKillersToMove / AllowKillersToUseShops (task 19): MU_ALLOW_KILLERS_TO_MOVE and MU_ALLOW_KILLERS_TO_USE_SHOPS with MSG201 for /move. /move live tested; the shop
  gate is untested end to end. Focused shared-audio tests and TypeScript pass. Completed task cadence:19/10 (owner-run regression pending).
- DarksTeam MaxZenInVault (task 18): MU_MAX_ZEN_IN_VAULT replaces the vault Zen constant in the DataServer transfer and the GameServer reply check. Unit tested.
  Focused shared-audio tests and TypeScript pass. Completed task cadence:18/10 (owner-run regression pending).
- DarksTeam NewsSystem (task 17): config/messages/NewsSystem.json (named fields, validated) with a rotating periodic notice to all players. Live tested with a
  short interval. Focused shared-audio tests and TypeScript pass. Completed task cadence:17/10 (owner-run regression pending).
- DarksTeam MaxOnline (task 16): MU_MAX_ONLINE login cap with the client's server-full reply, released on close. Live tested. Focused shared-audio tests and
  TypeScript pass. Completed task cadence:16/10 (owner-run regression pending).
- DarksTeam entry notices (task 15): ConnectNotice, GM login announcement (MSG260), GM row expiry (MSG262/311) and the VIP hint (MSG236). Live tested.
  Focused shared-audio tests and TypeScript pass. Completed task cadence:15/10 (owner-run regression pending).
- DarksTeam /exit (task 14): delayed or immediate connection close through the normal close path, OnlyForVIPs, MSG83/84. Live tested (type 1).
  Focused shared-audio tests and TypeScript pass. Completed task cadence:14/10 (owner-run regression pending).
- DarksTeam /banchar and /unbanchar (task 13): GMSystem-permissioned durable CtlCode bit 1 set/clear, online target disconnected, selection already
  refuses blocked characters. Live tested. Focused shared-audio tests and TypeScript pass. Completed task cadence:13/10 (owner-run regression pending).
- DarksTeam /divorce, /marrystatus, /tracemarry (task 12): durable divorce of both rows, online status, cooldown trace next to the spouse with
  blocked maps. /getmarry and the trace level/event-map refusals are not implemented. Live tested with two clients. Focused shared-audio tests and
  TypeScript pass. Completed task cadence:12/10 (owner-run regression pending).
- DarksTeam /charinfo (task 11): resets, grand resets, spouse and VIP expiry of the caller with per-line switches
  (MU_CHARINFO_COMMAND_*). Unit and live tested. Focused shared-audio tests and TypeScript pass. Completed task cadence:11/10
  (owner-run regression pending).
- DarksTeam /marry, /accept, /gmove, /moveall (task 10): /marry + /accept marry two players in one fenced DataServer
  transaction (both pay, both leases advance, IsMarried/MarryName set on both rows, replay-safe); /gmove and /moveall warp
  players for Game Masters with a GMSystem `moveall` row. The DataServer select now also returns the spouse and Resets,
  and reads IsVip/VipExpirationTime from the row (a bought VIP was previously lost at the next entry; fixed with a test).
  Two-client live test passes; assumptions and gaps (/divorce, /marrystatus, /tracemarry, /getmarry) in
  docs/CONFIGURATION.md. Focused shared-audio tests and TypeScript pass. Completed task cadence:10/10. The full
  regression is owner-run.
- DarksTeam ExpSystem.ini / DynamicExpSystem.txt (task 9): config/experience/ExpSystem.json (map rectangle bonus) and
  DynamicExpSystem.json (level/reset bracket rate, default disabled) with validation; monster experience (single and
  party) uses the dynamic rate plus VIP and map bonuses. Replace-vs-add and the position used are assumptions (closed
  DLL, documented in docs/CONFIGURATION.md). Unit-tested; no live kill test. Focused shared-audio tests and TypeScript
  pass. Completed task cadence:9/10.
- DarksTeam VipSystem.ini (task 8): /buyvip (Enable/MinLevel/Zen/Duration/RequiredCredits/MinResets/MinGrandResets from
  validated MU_VIP_* settings) debits the zen and sets Character.IsVip/VipExpirationTime in one fenced DataServer
  operation (lease, revision, hash, replay); an active VIP is refused with its expiry. A VIP expired at entry is cleared.
  VIP Bonus Exp adds to the monster experience rate (additive, assumption); money drops keep the plain rate. OnlyForVIPs
  now works for /time and the fixed-charge commands. Type=1 (per-account VIP) is refused at startup. Unconfirmed: the
  expiry date format and BonusExp semantics. Tested (settings, texts, DataServer path through a live /buyvip, VIP-gated
  /online); no real-client run. Focused shared-audio tests and TypeScript pass. Completed task cadence:8/10.
- Wing max Life/Mana (AT_PLUS_WING_MAXLIFE/MAXMANA): a worn second-generation wing (12/3..6) with the 0x01 / 0x02
  excellent bit adds 50 + 5 * item level to the maximum Life / Mana (the 0x04 +1% damage bit is accepted and has no
  effect, as in the source). The combat profile exposes addLife/addMana; the DataServer validators and the wing
  recognisers accept the bits. The effective maximum (MaxLife + AddLife) now caps potions, resting and mana
  regeneration, member/wing heals, respawn (full vitals), the character-entry vitals and the party roster; equipping
  or removing the wing sends the client the new maxima (0x26/0x27 0xFE) and the DataServer move clamps Life/Mana
  durably when the cap falls. The wing slot (7) now also broadcasts its equipment change. Tested (pure functions,
  DataServer equip/clamp through the Characters API, profile); not socket-tested with a real client. Not covered:
  other AddLife sources (Swell Life, Death Cow ring), monster-kill life gain, and the 112+2L% damage / life cost of
  gObjWingSprite. Focused shared-audio tests and TypeScript pass. Completed task cadence:7/10.
- Second-generation wings (12/3..6, Item.json ids 387..390) are supported when worn: the combat profile counts
  their defense and the additional option picked by the 0x20 bit of the excellent byte (12/3 regeneration or damage,
  12/4 magic or regeneration, 12/5 damage or regeneration, 12/6 damage or magic; +4 per point), the regeneration
  option and wear tick apply, and the DataServer validators (received-damage, combat-cost, potion, wing-wear) accept
  them. Wings can now be equipped to and removed from slot 7 through the inventory move: class (second class only for
  12/3..6), character level >= the Item.json requiredLevel (180/215) and no strength/agility rule, as in
  gObjIsItemEquipable; skill bit, other excellent bits and non-wing 12/x are refused. Tested at the pure-function and
  profile level (no socket test of an equip yet). Not done: the wing life/mana excellent bits (next task), the +1%
  damage bit, the 112+2L% damage and life cost per hit of gObjWingSprite, and the Satan Wings 2 (389) client footprint.
  Focused shared-audio tests and TypeScript pass. Completed task cadence:6/10.
- DarksTeam /buy and /sell: MU_BUY_COMMAND_* and MU_SELL_COMMAND_* (enable, level, price, GM-only, resets, credits,
  colour, syntax), texts MSG85..98. They reuse the /post channel (fenced `command-charge`, then a line to every online
  character) without the delay or ban rules; colours default to 2 (buy) and 1 (sell). Socket-tested with a real
  client (usage, one debit each, ignores BanPost, level refusal). The colour-to-channel mapping stays unconfirmed.
  Focused shared-audio tests and TypeScript pass. Completed task cadence:5/10.
- DarksTeam /post, /banpost, /unbanpost: MU_POST_COMMAND_* (enable, level, price, GM-only, resets, credits, colour,
  delay, syntax) and MU_BANPOST/UNBANPOST_COMMAND_*, texts MSG1..10 and MSG158..166. /post takes its price in the
  fenced `command-charge` (a set Character.BanPost refuses first, MSG7), then sends the line to every online
  character; the delay is per connection. /banpost and /unbanpost set Character.BanPost durably through the new
  DataServer `set-post-ban` for a Game Master whose GMSystem.json row has the permission (a Game Master is also a
  character with CtlCode bit 8, matching the existing OnlyForGM checks). Socket-tested with a real client (usage,
  ban, delay, banned refusal, unban, level). Unconfirmed: how the source maps Color 0..3 to chat channels (we use a
  whisper packet, "~", "@" prefixes and the blue notice) and the refusal order; "No such character." is our text.
  Focused shared-audio tests and TypeScript pass. Completed task cadence:4/10.
- DarksTeam /clearinventory: MU_CLEAR_INVENTORY_COMMAND_ENABLED/MIN_LEVEL/PRICE/ONLY_FOR_GM/MIN_RESETS/
  REQUIRED_CREDITS/SYNTAX, replies MSG104..110. One fenced DataServer `clear-inventory` transaction (the
  command-charge gates, including the MEMB_CREDITS threshold) debits the price and empties the 64 bag slots; the
  client gets the new item list. Refused while an NPC/vault window is open. Socket-tested with a real client
  (usage, resets refusal keeps the bag, success clears durably, worn wings stay). Unconfirmed: the source's scope
  (we never delete worn items) and refusal order. OnlyForVIPs waits for VipSystem.ini. Focused shared-audio tests
  and TypeScript pass. Completed task cadence:3/10.
- DarksTeam /online: MU_ONLINE_COMMAND_ENABLED/MIN_LEVEL/PRICE/ONLY_FOR_GM/SYNTAX, replies MSG99..103 with the player
  and Game Master counts. The price is debited by the new generic DataServer `command-charge` (the /move charge
  generalised: level, resets, grand resets, credits threshold, VIP, zen; fenced, replay-safe) that /post, /buy,
  /sell and /clearinventory will reuse. Game Masters come from config/commands/GMSystem.json (the named-field form
  of GMSystem.ini; empty by default). Socket-tested with a real client (usage, level, zen refusals, one debit,
  counts). Unconfirmed: the source's player-count rule and refusal order; OnlyForVIPs waits for VipSystem.ini.
  Focused shared-audio tests and TypeScript pass. Completed task cadence:2/10.
- Party experience percents are operator settings: MU_PARTY_EXP_2..5_PLAYERS (120/150/170/190) and
  MU_PARTY_SET_EXP_2..5_PLAYERS (120/200/230/260, Wizard+Knight+Elf party) replace the numbers hardcoded in
  monster-experience.ts (DTData/Party.ini [PartyExp]); validated 0..1000, forwarded by Compose, documented in
  CONFIGURATION.md. The Party.ini [DevilSquarePartyExp] values wait for the Devil Square event. Focused shared-audio
  tests (party, progression, compose) and TypeScript pass. Completed task cadence:1/10.

- DarksTeam /move <name> is active: the name is matched against MoveSystem.json; level, reset, grand reset, VIP and
  zen gates and the debit run in the fenced DataServer `move-charge` (refusals use MSG196/202..205), the riding,
  wings and transformation-ring rules of gObjMoveGate map to MSG197..199, a random walkable cell of the
  destination rectangle is chosen and the actor warps (open trade closed, F3/12 handshake like a gate). Busy
  NPC/vault/trade/dead/PK>=6 states answer MSG194. Socket-tested with a real client (usage, level refusal, debit
  and warp). Not covered: transformation rings (no transformation system yet), the bare "/gmove" text (MSG195) and
  the debit-then-warp window (a crash between them loses the price, the position is saved with the next checkpoint).
  Focused shared-audio tests and TypeScript pass. Completed task cadence:10/10. The full regression is owner-run.

- DataServer `move-charge` operation for /move: checks the destination's level, resets, grand resets and VIP gates
  and debits the price in one fenced, replay-safe transaction; a refusal names the missing value as `limit` and
  changes nothing. Not called by the GameServer yet. Focused shared-audio test and TypeScript pass. Completed task
  cadence:9/10.

- /move data: config/commands/MoveSystem.json holds the 24 rows of DTData/MoveSystem.dat as named fields (name, map,
  x/y/x2/y2 corners in either order, minLevel, price, minResets, minGrandResets, vipOnly) with a validating loader
  (`readMoveSystem`). The command itself (price debit, level/reset/VIP gates, riding/transformed/wings rules and
  the random cell) is not implemented yet. Focused shared-audio tests and TypeScript pass. Completed task
  cadence:8/10.

- DarksTeam /time command: MU_TIME_COMMAND_ENABLED/TYPE/SYNTAX, replies MSG80..82 (hh:mm, dd.mm.yy), takes no
  arguments. Socket-tested through the vault NativeSession; OnlyForVIPs and the exact date argument order are not
  confirmed. Focused shared-audio tests and TypeScript pass. Completed task cadence:7/10.

- DarksTeam messages: /reset and /grandreset replies use MSG32..39, 308 and MSG206..214 (the refusal reply carries
  the rule's level, zen price or required resets as `limit`; dead, no-rule, ambiguous, unsupported-policy and numeric
  refusals share the generic "cannot reset right now" text; the grand reset success has no DarksTeam text and
  keeps ours). Every existing command now speaks Messages.ini. Focused shared-audio tests and TypeScript pass.
  Completed task cadence:6/10.

- Trade on an operator-disabled map now tells the requester with the DarksTeam notice "Trading is disabled in
  <map>!" (Messages.ini MSG264..273, found in the table; the earlier "reply unconfirmed" note is resolved). Focused
  shared-audio tests and TypeScript pass. Completed task cadence:5/10.

- DarksTeam messages: /pkclear replies use MSG26..31 (the refusal reply carries the level or the computed price as
  `limit`; the VIP and price-limit refusals keep our text). The /vault usage text shows the operator-configured
  command name instead of the fixed "/vault" of MSG121. /reset and /grandreset texts still to move. Focused
  shared-audio tests and TypeScript pass. Completed task cadence:4/10.

- DarksTeam messages: /addstr /addagi /addvit /addene now reply with MSG11..25 (a reached stat limit says
  "maximum points on <stat>", an exceeded one "limit of N points"; the refusal reply carries the policy value as
  `limit`; the VIP and unsupported-health refusals keep our text). /pkclear and /reset texts still to move.
  Focused shared-audio tests and TypeScript pass. Completed task cadence:3/10.

- DarksTeam command messages: config/messages/Messages.json holds the 329 MSG rows of DTData/Messages.ini (named
  id/text rows) and `readMessages` fills their %d/%02d/%s placeholders in order. The existing /vault, /add*,
  /pkclear and /reset notices used invented texts; they move to this table task by task. /vault now uses MSG115..123
  (the DataServer reply carries the policy value as `limit`; "already selected" and the VIP refusal have no
  DarksTeam text and keep ours); the table is mounted at /config/messages (MU_MESSAGES_DIR). Tested; /add*, /pkclear
  and /reset still use their old texts. Completed task cadence:2/10.

- M5 trade now honours DarksTeam's DTData/TradeSystem.ini through MU_TRADE_DISABLED_MAPS (default empty = every
  map except 9): a request on a disabled map is ignored like map 9; the binary's reply is unconfirmed (the .ini was
  not read before). Other DTData files still to review against the rewrite: Party.ini (exp percents are hardcoded to
  the same values), MoveSystem.dat (/move table, to become config/commands/MoveSystem.json), Messages.ini. Focused
  shared-audio tests and TypeScript pass. Completed task cadence:11/10 (owner-run regression pending).

- M6 wing socket coverage: a real client wearing Fairy Wings (+2) regenerates 2% of MaxLife after the seventh
  second through the owner's queued `life-heal`, and the wing-wear closure commits one durability point durably
  (DB, live hero and item-location audit agree). Test-only change, no cadence count. Focused shared-audio tests
  and TypeScript pass.

- M6 Elf Heal on a party member now has a socket test: two real NativeSession clients form a party, the elf casts
  Heal (C3/19) on the wounded member, the member's own connection commits the Life through `life-heal` (DB Life,
  live hero and the 0x26 refill agree) and the caster pays the MP. Windows animation acceptance is still pending.
  Focused shared-audio tests and TypeScript pass. Completed task cadence:10/10. The full regression is owner-run.

- M6 Fairy Wings (12/0) life regeneration option is active outside resting: every seventh counted second the
  worn wing with durability returns Option3 percent (1..4) of MaxLife through the owning connection's `life-heal`.
  The dead get nothing (SOURCE_BUG_FIXES #16). The Life regeneration of rings/amulets, the resting branch's
  option bonus and second-generation wing options remain. Unit-tested with a fake heal; the socket closure is
  covered by types and the DataServer test only. Focused shared-audio tests and TypeScript pass.
  Completed task cadence:9/10.

- M6 DataServer `life-heal` now accepts a fractional float32 heal (0 < heal <= 65535) so a wing's regeneration
  percentage can use it; the Elf member heal is unchanged. Focused shared-audio test and TypeScript pass.
  Completed task cadence:8/10.

- M6 wing durability use is active: every tenth second of a selection a worn plain first-generation wing adds 1 to
  an in-memory counter and loses one durability point (durable `wing-wear`, item-durability notice 0x2A) after the
  565th call, about every 94 minutes, like the source's m_DurabilitySmall. The wing-wear and member-heal closures
  now run inside the owning connection's operation queue so a heal from another connection cannot race its
  revision. The timing/counter is unit-tested; the socket closures are covered by types only. Focused shared-audio
  tests and TypeScript pass. Completed task cadence:7/10.

- M6 DataServer `wing-wear` operation (UserMagic gObjSecondDurDown): a worn plain first-generation wing loses one
  durability point, fenced by lease revision and inventory hash and replay-safe; no wing or a spent wing changes
  nothing. Not yet called by the GameServer (it must count the source's 565 ten-second calls first). Focused
  shared-audio test and TypeScript pass. Completed task cadence:6/10.

- M6 first-generation wings (12/0..2, ids 384..386) are counted in combat: GameServer profile slot 7 adds the wing's
  defense before the halving and the +4/level damage (12/2) or magic (12/1) option, luck adds the critical chance, a
  broken wing adds no option. The DataServer validators (received-damage, combat-cost, potion, one character op) now
  accept a plain worn wing through `plainWing` and the wing never wears. Second-generation wings, excellent/skill
  bits and other slot-7 items stay refused. Wing durability use, wing life/mana options and the wing equip
  requirements are not implemented. The spell-cost test was updated: a heal-less skill 26 is the member heal.
  Focused shared-audio tests and TypeScript pass. Completed task cadence:5/10.

- M6 Elf Heal on a visible party member: the caster pays, the member's own connection commits the Life through
  `life-heal`, both hear the cast. Strangers, dead members and non-visible members are refused for free. Unit-tested
  (mana-shield) and the DataServer op tested; no socket test of a member heal yet. Focused shared-audio tests and
  TypeScript pass. Completed task cadence:3/10.

- M6 DataServer `life-heal` operation (Elf Heal received by a party member): adds Life capped at MaxLife on the
  receiver's own durable character, fenced by lease revision, Life and inventory hash, replay-safe. Not yet called
  by the GameServer. Focused shared-audio test and TypeScript pass. Completed task cadence:2/10.

- M5 trade: a successful gate warp now closes the traveller's open trade window (result 0 to the partner; the source
  never did, see SOURCE_BUG_FIXES #15). Focused shared-audio gate test and TypeScript pass.
  Completed task cadence:1/10.

- M5 player trade active end to end: the GameServer completes the second ready flag through the DataServer
  `trade-settle` operation (both connections' leases and fences, results adopted by both actors, bag lists and zen
  resent when the window closes). Two real NativeSession clients complete a trade of one item each plus zen
  (invitation, offers, money, ready flags, durable swap, serial audit clean) and cancel one with nothing changed.
  Stale revisions or a failed settlement close the window with result 2/0 and move nothing. Not yet: trade
  restrictions by item kind/event map, cancel on distance. A trader's death now cancels the open window
  (result 0 to the partner). Focused shared-audio tests and TypeScript pass.
  Owner-run full regression after this batch: 2 stages, 278 and 275 tests, 0 failures.
  Completed task cadence:0/10.

- M5 durable trade settlement (DataServer `trade-settle`, items/trade.ts): one transaction over both selected
  characters locks both leases and characters in account order, fences revision and inventory hash, removes the
  offered bag items from both bags, places the partner's items first-fit (no room, a changed offer, an invalid
  zen offer or a zen overflow refuse without any change), exchanges the zen offers and advances both receipts; a
  replay of the same request returns the stored result. The serial audit stays clean. The GameServer does not call
  it yet. Focused shared-audio tests and TypeScript pass. Completed task cadence:8/10.

- M5 trade routing (server.ts): C3 0x36 request, plain 0x37 answer and 0x3A money, C3 0x3C ready and 0x3D cancel,
  and inventory moves to location 1 (bag to offer cell, cell to cell, cell back to a free bag slot through the
  durable move). While a window is open pickup, drop, item use, NPC/shop/repair/vault and slash commands are
  refused. The socket paths (tradeMove, routing) are covered by types and the unchanged ground/potion/character
  suites only; the end-to-end socket test comes with the durable settlement, which still fails closed (result 2).
  Completed task cadence:7/10.

- M5 trade service (trade-service.ts, world.ts; not yet routed to the socket or durable): request/invitation,
  answer, 5 s timeout, window with 32 offer cells (8x4, bag slots only), money offer (cap 100,000,000), ready flags,
  cancel and disconnect. Both ready flags call a settlement hook that fails closed (result 2) until the DataServer
  swap exists. Every offer or money change resets both ready flags (the source only did so on withdrawal) and a
  request needs a nearby target (SOURCE_BUG_FIXES.md). Focused shared-audio tests and TypeScript pass.
  Completed task cadence:6/10.

- M5 trade packets (trade-packets.ts, not yet routed): server 0x36 invitation (the only encrypted C3), 0x37 response
  (20 bytes: result, name, level LE16, guild LE32), 0x38/0x39 partner offer cells (32 = 8x4), 0x3A/0x3B money, 0x3C
  ready, 0x3D result; client parsers for C3 0x36/0x3C/0x3D and plain 0x37/0x3A with the 100,000,000 money cap in the
  service. Checked against the web client decoders. Trade stays inactive until the service and the durable swap land.
  Focused shared-audio tests and TypeScript pass. Completed task cadence:5/10.

- M6 helper attack effects: a worn Satan adds 30% to each hit for 3 Life and a Dinorant 15% for 1 Life (before the
  skill multiplier). The Life cost is committed first through the new DataServer `helper-cost` operation (lease
  revision, Life and inventory fences, replay-safe) and refreshes the client Life; a cost that would leave 0 Life
  gives no bonus and costs nothing (corrected, SOURCE_BUG_FIXES.md). The GameServer socket wiring of the new
  operation is covered by types only (no socket test yet). Pet durability loss and wings remain pending.
  Focused shared-audio tests and TypeScript pass. Completed task cadence:4/10.

- M7 party loot: a ground item reserved for its owner (LootingTime) can be taken early by the owner's party mates
  (MapClass::ItemGive). The gameserver sends the picker's party mate names with the pickup; DataServer validates
  them (at most 4 names) and the SQL transaction still decides. Quest-item and Blood Castle exceptions of the
  source do not exist yet. Focused shared-audio tests and TypeScript pass. Completed task cadence:3/10.

- M7 chat (chat.ts, server.ts): C1/00 normal chat reaches the speaker and the viewport under the authenticated name,
  '~' reaches the whole party, C1/02 whispers reach the named player anywhere (not echoed; an absent name answers
  C1 0C 00). Packets are checked against the web client decoders. '!' notices and '@' guild chat, the chat ban
  penalty and the packet-rate check are not implemented yet; '/' stays command-only. Focused shared-audio tests
  and TypeScript pass. Completed task cadence:2/10.

- M7 party elf buffs: Defense (27) and Attack (28) may target oneself or a visible party member; the receiver's
  Wizard class loses 10% of the value and Knight gains 10% (float32, truncated, source SkillDefense/SkillAttack).
  Elf Heal on a member stays pending: it needs a durable Life write on another character's connection.
  Focused shared-audio tests and TypeScript pass. Completed task cadence:1/10.

- Full regression at 7adb3da: both halves passed (second half 265/265 tests), exit 0 under the shared audio profile.

- M7 party Mana Shield: skill 16 may target oneself or a visible member of the caster's party (the receiver gets the
  shield, its mana pays the absorption and it receives the cancel; the caster pays the cast). Elf Heal/Defense/Attack
  and Inner Strength remain caster-only. Focused shared-audio tests and TypeScript pass. Completed task cadence:0/10.

- M7 party experience (monster-experience.ts `partyExperience`, pve-combat.ts): when the killing hit comes from a
  party member, the whole party within 10 tiles of the monster on its map shares one gObjExpParty total (percent
  by headcount, wizard+knight+elf set bonus, level scaling, one random draw) instead of the damage division;
  map 9 stays on the division. Focused shared-audio tests and TypeScript pass. Completed task cadence:9/10.

- M7 party service wired (party-service.ts, world.ts, server.ts): C3 0x40 request, C3 0x41 answer, plain 0x42
  roster and 0x43 remove, 5 s request timeout, disconnect leaves the party, once-per-second 0x44 life summary.
  Not yet done: party EXP sharing, party targets for buffs, party item rules, party chat. Focused shared-audio
  tests and TypeScript pass. Completed task cadence:8/10.

- M7 party packets (party-packets.ts, not yet routed): server C1 0x40 request, 0x41 result, 0x42 roster (24-byte
  rows), 0x43 removed, 0x44 life nibbles, and client parsers that accept 0x40/0x41 only as encrypted C3 and
  0x42/0x43 only as plain C1. Checked against the web client's unchanged decoders. Focused shared-audio tests
  and TypeScript pass. Completed task cadence:7/10.

- M7 party core (party.ts, not yet wired to the protocol): five-slot parties with the leader in slot 0,
  source add/remove/disband rules (leader removal or a two-member party ends it) and the 130-level gap gate
  over live member levels. Focused shared-audio test and TypeScript pass. Completed task cadence:6/10.

- M6 Spit Fire (49, granted by a worn Dinorant, Blade Knight/Dark Knight class rule of Skill.json): C3/19 on a
  monster pays MP, lands the normal hit times (230+energy/div)/100 with weapon wear and the 0x19 animation, no
  knockback. The Dinorant's own +15% damage for 1 Life per hit stays pending. Focused shared-audio tests and
  TypeScript pass. Completed task cadence:5/10.

- M6 helper wear: a plain Guardian Angel/Satan/Unilia/Dinorant (no level, luck, option or excellent bits)
  can now be moved between the bag and the helper slot (8) only; peers receive the 0x25 equipment change and
  the appearance record already carried the helper. Weapons and optioned pets stay refused. Focused
  shared-audio tests (helper task: dataserver wear, inventory, profile) and TypeScript pass.
  Completed task cadence:4/10.

- M6 Horn of Unilia (13/2): a worn Unilia with durability suppresses the damage-packet reaction flag of
  monster hits (the 1-in-4 roll is still consumed). Focused shared-audio test and TypeScript pass.
  Completed task cadence:3/10.

- M6 Guardian Angel (13/0): a worn Angel with durability keeps 8/10 of monster hits above 1 (gObjAngelSprite,
  float32), applied after the blocking stance and before Mana Shield. Its +50 Life and durability wear are
  pending. Focused shared-audio test and TypeScript pass. Completed task cadence:2/10.

- M6 Fury of Light (47, orb 397, Knight/Magic Gladiator) and helper-slot admission: a plain Guardian Angel,
  Satan, Horn of Unilia or Dinorant (no level/luck/option/excellent bits) no longer voids the combat profile or
  the dataserver combat-cost/received-damage/potion guards (Angel still refuses potions: its +50 Life is
  not modelled). Fury of Light multiplies the 1D hit by (225+energy/div)/100 on a Dinorant, (210+energy/div)/100
  on a Unilia, otherwise 100%. Pet effects (Satan +30%/-3 Life, Angel -20%, Dinorant, durability loss) remain
  pending. Focused shared-audio tests and TypeScript pass. Completed task cadence:1/10.

- Full regression at 285fbe6: all 122 test files passed (second half 257/257), TypeScript, Compose and
  Prettier passed; completed task cadence:0/10.

- M6 Fire Slash view state: the monster's transient viewState bit 0x40 now follows the 10 s defense drop, so
  late-entering clients see it in the monster viewport record; expiry and respawn clear it. Focused
  shared-audio tests and TypeScript pass. Completed task cadence:11/10 (full regression follows).

- M6 Ice Age hold (51): before the hit a 40% roll (skipped while held) holds the monster in place for 7 landed
  hits or 7 s (no refresh); its route is dropped with a 0x11 position resend, it plans no movement but may
  still attack, and a 1B cancel (51) ends it. View-state bit 0x20 is set on the transient field; respawns
  reset it. Release uses a 7000 ms deadline, not per-second ticks. Focused shared-audio tests (melee task,
  motion/cold/respawn/AI neighbours) and TypeScript pass. Completed task cadence:10/10.

- M6 elf Ice Age (51, orb 402, Muse Elf): C3/19 on a monster pays MP/AG, then lands twice the normal ranged
  hit (arrow and weapon wear as a plain hit) with the 0x19 animation. The 40% hold-in-place effect is
  separate work. Focused shared-audio tests and TypeScript pass. Completed task cadence:9/10.

- M6 skill 18 Defense (shield blocking): a worn skill-bit shield grants it (computed list); C3/19 pays MP,
  broadcasts action 0x18/18 to viewers only and halves monster hits above 1 for 4 s before Mana Shield
  absorption. Refused casts are free; the source's cancel-on-any-later-cast is not ported. Also fixed the
  dataserver spell-cost allowlist missing Penetration (52), now covered by a parity test.
  Focused shared-audio tests and TypeScript pass. Completed task cadence:8/10.

- M6 elf Penetration (52, orb 401): melee-table 1E/1D skill, normal ranged hit times 250% per target; the
  shared strike spends one arrow per target like Multi Arrow. Focused shared-audio test and TypeScript pass.
  Completed task cadence:7/10.

- M6 Fire Slash defense down (55): before each 1D hit a 45% roll (retCalcSkillResistance double) lowers the
  monster's defense by 10% for 10 s (renewed by repeats), announced with a 0x19 animation and ended by a 1B
  cancel to viewers. Focused shared-audio tests and TypeScript pass.
  Completed task cadence:6/10.

- M6 Fire Slash (55, orb 400, Magic Gladiator): melee 1E/1D skill, normal hit times (230+energy/30)/100.
  The target defense reduction (10 s) is separate work. Focused shared-audio test and TypeScript pass.
  Completed task cadence:5/10.

- M6 Death Stab (43, orb 403, Blade Knight): melee 1E/1D skill, normal hit times (230+energy/10)/100.
  Focused shared-audio test and TypeScript pass. Completed task cadence:4/10.

- M6 Hell Blast (42, orb 396, Blade Knight): melee 1E/1D skill, normal hit times (240+energy/10)/100.
  New melee-skill.test.ts table (task `melee`). Focused shared-audio test and TypeScript pass.
  Completed task cadence:3/10.

- M6 Twisting Slash (41, orb 391, Knight/Magic Gladiator): the first melee skill on the 1E cast / 1D hit
  path (source allowlist); each target takes one normal hit times (200+energy/div)/100 with the usual
  weapon wear, no 0x19 animation and no knockback (the source pushes only skills 19-23 and Lightning).
  Shared melee table in spell-combat.ts for the next orbs. Focused shared-audio tests and TypeScript
  pass. Completed task cadence:2/10.

- M6 directional skills: Flame, Twister, Hell Fire, Blast and Inferno now use the
  1E/1D path with scrolls484/487/489/492/493 learned atomically and sold by Pasi
  (26 of29 rows); Aqua Beam was added later (see below). Focused
  shared-audio tests (1200 damage states over 13 skills, 2184 learning states, 1624
  prices, native Pasi purchase/learn of all new scrolls) and TypeScript pass.
  Completed task cadence:1/10.

- M6 Aqua Beam (12): enabled on the shared 1E cast / 1D hit path (the source allowlist names it as
  AT_SKILL_FLASH; the earlier "refused" note was a misreading) with scroll 491 learned atomically and
  sold by Pasi (28 rows). Focused shared-audio tests and TypeScript pass. Completed task cadence:1/10.

- Full regression at the elf buff commit plus this documentation change: 501/501 tests (two audio
  halves 249 + 252), TypeScript, Compose and Prettier passed; completed task cadence:0/10.

- Source bugs fixed instead of ported, and quirks still retained, are tracked in docs/SOURCE_BUG_FIXES.md
  for the final review after the rewrite.

- M6 elf Defense (27) and Attack (28): Orbs 393/394 teach them; C3/19 on oneself adds
  (level+1)*2 + energy/8 defense against monster hits (also when the monster rolls) and
  (level+1)*3 + energy/7 damage to the caster's normal hits, sword skills and Multi Arrow, for
  60 s, with the 1B cancel to the owner and viewers at expiry. Only the caster is accepted (the
  source buffs any index at any range); the source's swapped view-state bits are not ported and
  viewport state bits are not sent. Focused shared-audio tests and TypeScript pass. Completed
  task cadence:10/10.

- M6 elf Heal (26) and orb learning: using Orb of Heal (392) teaches skill 26 atomically with
  the existing learning endpoint (orbs map through GetSkillNumberInex; unmapped group-12 items
  teach nothing, the source taught Poison). C3/19 Heal on oneself pays MP/AG and adds
  (level+1)*5 + energy/5 Life up to the maximum, committed in the same dataserver transaction
  as the cost (Life fenced against the stored value). Only the caster is accepted (the source
  heals any player index at any range). Native socket test: learn, cast, persisted Life/MP.
  Defense/Attack buffs, summon orbs and other orbs remain pending. Focused shared-audio tests
  and TypeScript pass. Completed task cadence:9/10.

- M6 Mana Shield (skill 16, scroll 495 "Defense Up", Pasi 27 rows): C3/19 on oneself pays
  MP/AG, broadcasts the 0x19 animation and absorbs (10 + dex/50 + energy/200)% of monster
  hits for 60 + energy/40 s; each absorption costs mana, committed atomically with the HP
  loss (dataserver received-damage accepts an optional `mana`), and expiry sends the 1B
  cancel. Deliberate corrections of source bugs (docs/COMBAT.md): only the caster can be
  shielded (the source lets anyone through when two players have no party), refused casts
  are free, low mana pays at least 1 and there is no 16-bit wrap. Focused shared-audio tests
  and TypeScript pass. Completed task cadence:8/10.

- M6 Multi Arrow native test: an elf with a worn crossbow and bolts casts C3/1E and hits
  through C3/1D over the socket; one bolt is spent and persisted. The test found that the
  dataserver spell-cost refused every cast by an elf holding ammunition
  (missing_ammunition_charge); casts now spend no ammunition, plain attacks still must.
  Focused shared-audio tests and TypeScript pass. Completed task cadence:7/10.

- M6 skill-weapon equipment: a native socket test (knight with a worn skill weapon, C3/19
  skill 19) found that the dataserver refused every equipment effect with the skill bit in
  spell/combat cost, received damage, potions, repair and equipped drops; those guards now
  accept the bit (it only grants a skill) and the dataserver price table reuses the shared
  weapon-skill rule. The live test also checks that the granted skill is never stored.
  Focused shared-audio tests and TypeScript pass. Completed task cadence:6/10.

- M6 sword-skill damage fix: skills 19-23 now multiply the normal hit by
  (200 + energy/10)/100 (energy/30 for Magic Gladiators) after its minimum, as the source
  gObjAttack does; the first activation had omitted it. Spin Attack has no area effect in the
  source (single 0x19 target). Focused shared-audio tests and TypeScript pass. Completed
  task cadence:5/10.

- M6 Elf Multi Arrow (24): the crossbow's granted skill now casts through C3/1E (5 MP) and
  each C3/1D target is a normal ranged hit that spends one arrow and wears the weapon, as
  the source calls gObjAttack per target. Elves are admitted to the shared spell-cost path
  (other elf skills stay inactive). Worn items with the skill bit no longer void the combat
  profile (the bit only grants a skill). Per-shot speed serials are approximated by the
  shared attack speed gate. Focused shared-audio tests and TypeScript pass. Completed task
  cadence:4/10.

- M6 weapon skills: worn weapons with the skill bit (byte 1 bit 7) now add the source
  skills to a computed (never stored) skill list, so Knights/Magic Gladiators get
  Earth Cut..Cross Sword (19-23, source CItem::Convert Option1 table, class-gated) and the
  list is resent on equip/unequip and login; casting checks the same list in both
  services. Shield (18), crossbow (24) and Dinorant (49) rows exist in the rule but
  their casts stay inactive. Weapon skills occupy the highest free list positions (a
  deliberate difference from the source) so scroll learning is unaffected. Focused
  shared-audio tests and TypeScript pass. Completed task cadence:3/10.

- M6 Knight/Magic Gladiator sword skills 19-23 (Earth Cut, Stab, Upper Cut, Spin Attack,
  Cross Sword): C3/19 targeted casts use the normal physical hit (source
  AT_SKILL_SWORD1..5), pay MP once, wear weapon slot 0/1 and send the 0x19 animation with
  a knockback.
  Focused shared-audio tests and TypeScript pass. Completed task cadence:2/10.

- M6 Evil Spirits: encrypted C3/1E casts now pay MP atomically and notify viewers,
  and C3/1D hits (five per cast within 8s) damage viewport monsters with normal magic
  rules; scroll488 learns and joins Pasi (21 of29). Focused shared-audio checks and
  TypeScript pass. Other directional skills remain pending (docs/COMBAT.md).
  Full regression 11c43ba passed 470/470; completed task cadence:0/10.

- M6 gates: C3/1C nonzero requests now warp between maps from
  config/gates/Gate.json (83 named source rows) with CheckGateLevel/
  gObjMoveGate refusals, Atlans/Icarus item rules, source GetGate destination
  RNG, encrypted 1C reply, F3/12 travel gate, peer viewport rebuild and
  durable map/XY. Focused shared-audio checks (996 compiled GetGate states, five
  world cases, native encrypted live flow) and TypeScript pass, zero OOM.
  Teleport skill/Mass Teleport, /move, Devil Square and Blood Castle gates stay
  pending (docs/GATES.md). Completed task cadence:8/10.

- M6 Teleport: C3/1C MoveNumber 0 now casts skill 6 for Wizard/Soul Master with
  source area checks before learning/cost, atomic MP/AG, encrypted 0x19/1C replies,
  viewport rebuild and durable position; scroll485 learns and joins Pasi (20 of29).
  Focused shared-audio checks and TypeScript pass. Completed task cadence:9/10.

- M6 Poison1: owned targeted Wizard/Soul Master/MG casts now check poison
  resistance before accuracy, skip RNG for active poison and apply the 20-call
  status only after atomic MP/AG/staff cost, never refreshing it across waits.
  Scroll480 learns atomically and joins Pasi (19 of29 stock rows). Focused
  shared-audio tests (poison live/lifecycle, spell core with1200 compiled poison
  states, scroll/Pasi/commerce/spell-cost SQL) and TypeScript pass, zero OOM.
  No new scalar/table/schema or reference edits. Physical Windows animation and
  other skills/effects remain pending. Completed task cadence:7/10.

- M6 prepared ordinary monster poison: owner-only20-call lifecycle now applies
  seven source float32 HP losses, pauses cold through its final call, shares
  status attacker attribution with Ice and joins normal kill contributions.
  No synthetic monster damage packet or immediate reward. Six focused poison
  checks include6144 compiled states, normal kill EXP sharing/player ID reuse,
  native late viewport/quiet pulses/20-then30 cancellation/respawn/departure/
  resource conservation. Forty-nine targeted tests including adjacent cold,
  Ice/spell and kill/drop checks, plus TypeScript pass under shared audio,
  zero OOM. No scalar/table/schema or reference edits. Logs: ignored
  .local/poison-*.log and audio receipts. Poison1 cast/resistance/scroll activation
  and physical animation acceptance remain pending. Completed task cadence:6/10.

- M6 Ice7: owned targeted Wizard/Soul Master/MG casts now check cold resistance
  before accuracy, skip resistance RNG for existing cold and commit MP/AG/staff
  wear before applying the effect. No refresh across pending costs; resistance
  and existing cold still allow damage. Scroll486 learns atomically and joins
  Pasi (18 of29 stock rows). Forty-seven focused shared-audio tests and TypeScript
  pass, zero OOM:1200 compiled Ice effect/damage states, nine owner lifecycle
  cases, SQL rollback/replay/races, native lost-cost/peer/no-refresh/expiry/reentry,
  Pasi buy/learn/staff wear,840 learning and1240 price source states. No new
  scalar/table/schema or reference edits. Logs: ignored .local/ice-*.log and
  audio receipts. Physical Windows casting and other skills/effects remain
  pending.

- M6 prepared ordinary monster cold: owner-only ten-call status now supplies
  source700/910ms movement, AI deadline+800, aligned viewport flag2 and plain
  expiry1B. No refresh; caster departure, corpses, AI-off lifecycle and fresh
  respawn/reused IDs are fenced. Six focused cold tests include2048 compiled
  source states and native two-viewer/late-entry/departure/respawn/resource
  conservation. Forty-seven targeted tests including adjacent path/AI/respawn,
  knockback and spells, plus TypeScript pass under shared audio, zero OOM.
  No scalar/table/schema or reference edits. Logs: ignored .local/cold-*.log and
  audio receipts. Ice7 now uses this lifecycle; physical animation acceptance
  remains pending.

- M6 Lightning3: owned targeted Wizard/Soul Master/MG casts now use source
  thunder resistance before accuracy and queue delayed message2 after atomic
  MP/AG/staff cost. Resistance clears effect success without cancelling damage;
  accuracy misses can still push. Plain scroll482 learns atomically and joins
  Pasi stock (17 active rows of29). Thirty-two focused shared-audio tests and
  TypeScript pass, zero OOM: compiled effect/damage RNG parity, SQL rollback/
  replay/races, native lost-cost two-viewer/late-entry push and buy/learn/staff
  cast/reentry. No new scalar/table/schema or reference edits. Logs: ignored
  .local/lightning-*.log and audio receipts. Physical Windows animation and
  other skill/effect producers remain pending.

- M6 prepared monster knockback2: shared ten-slot queue now retains source
  replacement-without-delay and150ms displacement, dynamic stand occupancy,
  plain11 and monster path/TX/TY semantics. Worker tokens are fenced across
  out-and-back pushes. Eight focused audio checks include5120 compiled spring
  states/3000 mixed queue operations, lifecycle/path/stand cases and native
  two-viewer/late-entry/full-queue/resource conservation. Adjacent attacked/
  stagger, motion/respawn/combat/reward/spell checks and TypeScript pass, zero
  OOM. No setting, table, SQL/schema or reference edits. Logs: ignored
  .local/knockback-_.log/.local/monster-knockback_.log and audio receipts.
  Lightning now uses this dispatch path; other producers and physical animation
  acceptance remain pending.

- M5/M6 Pasi254/shop2: source Lorencia NPC at118,113 now offers13 equipment
  rows and plain Meteor/Fireball/Power Wave scrolls, preserving all29 source
  row footprints. Scroll fixed BuyMoney and combined staff durability feed
  atomic commerce/serial ownership and existing wear/repair. Seven focused audio
  checks include1144 compiled price/96 staff source states, original Windows
  resource prices, SQL rollback/replay/races and native buy/learn/staff equip/
  cast/wear/sale/reentry with lost replies. Adjacent NPC/commerce/equipment/
  repair/learning/combat and TypeScript checks pass, zero OOM. No new scalar,
  table, migration or reference edits. Logs: ignored .local/scroll-commerce*.log/
  .local/pasi*.log and audio receipts. Other scrolls/effects and physical UI
  acceptance remain pending.

- M6 ordinary scroll learning: encrypted26 now teaches Meteorite2/Fire Ball4/
  Power Wave11 from plain15/1,15/3,15/10 with atomic Inventory/MagicList and027
  receipt/revision. Existing JSON tables own class/requirement policy; no scalar
  switch, migration or reference edits. Six focused audio checks include504
  compiled literal source states, SQL rollback/replay/races and serial audits,
  native three-scroll learning/cast, duplicate refusal and lost-reply reentry.
  Other scrolls/orbs/grades and physical UI acceptance remain pending. Logs:
  ignored .local/scroll-*.log/.local/learn-scroll.log and audio receipts.
  Full regression:11c43ba —470/470 tests (two audio halves), TypeScript, Compose and
  Prettier pass under sequential audio jobs, zero OOM. Earlier d6e62ae: 393/393.

- M6 ordinary attack/spell speed detection: source shared counters, strict
  penalty/kick boundaries and DWORD wrap now gate animation and durable costs.
  Five validated GameServer .env scalars preserve DarksTeam defaults (ignore0/
  kick0). Six focused audio checks include1413 compiled literal source states,
  world-owner ammo/unarmed/MP admission, actual encrypted mixed TCP requests,
  coalesced kick fencing, lost-cost retry and durable reentry. Adjacent PvE,
  spell and combat-profile checks, TypeScript and Compose pass; no OOM.
  Logs: ignored .local/attack-speed-*.log and .local/checks/ audio receipts.
  Invalid-area kicking, other skill handlers/client speed reporting and physical
  Windows acceptance remain pending.

- M6 owned targeted Wizard/MG spells2/4/11/17: encrypted native19, source damage/
  staff wear and atomic MP/AG costs now share revision/UUID receipts. Twelve focused
  audio checks include2370 compiled source states, SQL rollback/replay/races and
  native all-four-spell/peer/reentry/lost-reply/lethal level-up flows. Own lethal
  EXP preserves captured MP; accuracy misses retain rest and skip attacked0.
  Lethal stagger4 retains shared queue capacity before death1. Operator-owned
  Skill.json preserves45 rows; both services validate read-only snapshots.
  Targeted JSON, progression/reset, attacked/stagger, motion/respawn, combat profile,
  TypeScript and Compose checks pass. Logs: ignored .local/final-spell-_.log and
  adjacent final-_.log receipts, all audio with zero OOM.
  Other handlers/learning/effects and physical Windows acceptance remain pending.

- M6 ordinary monster drops: validated .env activation1 now loads source common/
  excellent pools and dispatches corpse message1 after800ms on the shared ten-slot
  queue, even with roaming off. EXP-derived signed32 Money and first top-hit owner
  feed atomic item/Zen awards. Sixteen focused audio checks include2500 compiled
  queue operations,1000 source Money sums, live population loading and actual TCP
  ordinary/excellent/Zen/burst kills, lost EXP/award/pickup replies and reentry/
  serial audits. Slow EXP holds the corpse outside the ground FIFO; replacement/
  shutdown/selection reuse are fenced. Adjacent PvE/AI, ground award/Zen, logging,
  TypeScript and Compose checks pass. COMBAT.md records event/quest/box-opening
  exclusions and .env scope.

- M6 durable generated-item award: private mixed item/Zen batches atomically
  reserve serials, normalize item10, index ground ownership and cache one bounded
  generation receipt. Six focused audio checks cover SQL rollback/replay/fencing,
  blocked/full serial attempts, two lost replies, nested input freeze, malformed
  reply reconciliation and native encrypted pickup/reentry. Both service codecs
  match10400 compiled source cases; TypeScript and adjacent Zen checks pass.
  Ordinary message1 now consumes this API; event/quest producers remain pending.

- M6 monster-drop core preparation: common1000-row and excellent256-attempt/76-row
  lists plus ordinary/excellent/Zen resolution match1732 compiled source cases.
  Four focused audio checks include a bounded rejected RNG; TypeScript passes.
  COMBAT.md records zero durability, secondary-class rerolls and source scope.
  The ordinary producer now consumes these helpers; event/quest overrides remain pending.

- M6 durable ground Zen:035 adds currency payloads and bounded per-source
  generation receipts. Native9-byte20 and encrypted22/FE support atomic full-bag
  capped pickup; creation/pickup retries, restart and expiry preserve ownership.
  Eight focused audio checks plus targeted ground/serial/migration/lethal checks
  pass. Source ZenDurationTime30 uses .env through DataServer. Normal monster
  drop selection/message1 is active; ITEMS.md/COMBAT.md explain
  the private creation scope and source prerequisites.

- M6 ordinary lethal integration: one received-damage transaction/receipt commits
  HP/armor, EXP, carried/previously loaded warehouse Zen and an optional ground
  item. Source RNG freezes on the world/session owner, with read-only preparation
  and same-owner snapshot recovery after a committed disconnect. Ten lethal,
  three full-source, ground/combat/respawn/warehouse focused audio checks and
  TypeScript pass. COMBAT.md documents packet order, item/event scope and the
  headless client's unsolicited23 limitation. Existing opt-in0 remains.

- M6 ordinary manual ground drop/pickup: migration034 and a single bounded world
  owner move inventory/ground/index/receipts atomically, preserving all10 item
  bytes and serials. Native20/21/22/23/25, owner grace, unexpired restart recovery
  and expiry are active within ITEMS.md scope. Fifteen focused audio checks
  (eight ground, seven AI), targeted inventory/serial/migration checks and
  TypeScript/Compose pass. Ordinary death production is active below; event/quest producers remain pending.

- M6 ordinary attacked0/escape: nonmiss hits and minimum hits now share the
  ten-slot source queue with stagger4, after durable costs/identity checks.
  Literal case0/CheckWall2 conditions and emotion2 signed-goal escape feed the
  existing bounded path owner. Thirty focused audio checks include1000 compiled
  handler/raster states and600 BaseAct states, plus actual native hit/chase/escape.
  Twenty-four adjacent motion/respawn/combat checks and TypeScript pass. Source
  quirks, activation and excluded summon/event paths: COMBAT.md/MONSTERS.md.

- M6 resting108/109/110: source peer action/late12 posture and fifth-second
  ordinary HP/MP recovery now run on selected queues. Both vitals commit before
  source26/27; full-resource cycles avoid SQL/API work. Nineteen focused audio
  checks include800 compiled source states, SQL rollback/replay/races, native
  paused counter/reentry and combined natural/rest/potion15th-second ordering.
  Twenty-three adjacent recovery checks and TypeScript pass. COMBAT.md records
  the source11 preservation rule and UI/bonus/corpse limitations.

- M6 mana potions452..454: source immediate MP math and one quantity decrement
  commit atomically via use-potion; selected queues validate replies before
  native27 then2A/28 with release flag1. Five focused audio checks include603
  compiled source states, SQL rollback/races/replay and actual encrypted native
  partial/last/refused use plus lost-reply recovery/reconnect. HP potions448..451
  add transient FillLife and durable once-per-second recovery. Ten combined
  potion checks cover800 HP/603 MP compiled source states, SQL-only-HP writes,
  replacement/reentry/death boundaries and real native deferred healing.
  Activation and explicit corpse-vital limitation: COMBAT.md.

- M0: independent service packages/containers, bounded audio checks and
  Husky/lint-staged/Prettier. Small local commits; references stay read-only.
- Operator configuration: validated .env starting points/Zen and per-class
  point rates8/8/8/10 follow DarksTeam Common.ini. New heroes persist configured
  points/Zen; selected entry packets use authenticated point-policy metadata.
  GameServer version/serial overrides participate in actual login checks.
  MaxLevel400 and EXP400 feed active normal PvE awards; drop threshold70 now feeds ordinary itemRate comparisons
  after800ms message1. The ordinary combat and durable EXP scopes are described below. Basic stats stay in code.
  config/shops, maps and eventitembags contain operator-owned copies; terrain
  is ignored by Git. Safe bounded config:import never overwrites existing edits.
  Compose mounts the corresponding folders read-only. Four game-config tests
  cover limits, identity overrides, byte-exact import/no overwrite, active custom
  shops/terrain, SQL creation and real encrypted admission/rejection. Details:
  CONFIGURATION.md. No hot reload, persistent hero edits or deployment is claimed.
- M1: ConnectServer hello/list/selection, bounded framing/socket lifecycle.
  Realm availability/load remains operator-configured.
- M2: 23 per-table baseline migrations preserve 23 tables/199 public columns;
  Knex catalog/transaction/binary tests on PostgreSQL18.6. Migration025 adds
  owner-bound session leases;026 adds character generations/revisions and an
  ASCII case-insensitive unique character-name index. Legacy names are unchanged.
  Website SQL-expression/collation/procedure gaps remain in DATABASE.md.
- M3: AuthServer + encrypted GameServer login, exact password comparison,
  canonical accounts, concurrent-login exclusion, renew/release, expiry/restart
  and disconnect compensation.
- M4 entry milestone works: DataServer character list/create/select/options,
  actual Lorencia terrain admission, nearby two-player visibility, basic validated
  movement, periodic position checkpoints, switch/disconnect/reconnect. Old
  generations/revisions cannot overwrite a new selection. Creation supports Wizard/Knight/MG in Lorencia and Elf in Noria
  (level1, configurable starting Zen; Energy Ball only on Wizard).
  Base stats and starter equipment follow the supplied DefaultClassType SQL.
- Basic-class creation: native base selectors0/1/2/3 persist Class0/16/32/48.
  Knight starts with28/20/25/10 and110HP/20MP; Elf22/25/20/15 and80HP/30MP.
  Noria(180,117) is unblocked in supplied Terrain4.att, inside the source
  gRegenRect[3]. This is a fixed creation point, not the source's random
  low-level login repositioning. Existing saved positions remain authoritative.
  Entry packet life/maxLife/mana/maxMana offsets26/28/30/32 are corrected; the
  old swapped middle words were hidden by Wizard's equal initial HP and MP.
  The characters task covers transaction rollback, case-insensitive name races,
  concurrent five-slot admission, unsupported/evolved and locked-MG rejection, actual client
  creation/roster/stats/skills/switching, Elf Noria movement and durable reconnect.
  The headless session uses its existing movementMapAvailable callback for loaded
  maps0/3. This is TCP acceptance; browser rendering for these classes remains unverified.
  MG unlocks at an owned listed character's current level>=220, rechecked in
  the create transaction with row locks. Its base stats are26/26/26/26,110HP/60MP.
  Four characters tests cover source item-byte/serial metadata parity,219 refusal, exact220 acceptance, foreign/corrupt
  roster/orphan-level exclusion, concurrent creation and revocation after a
  qualifying level drops. NativeSession sees a fixture level220 roster, unlocks
  MG, creates it and enters Lorencia with matching stats, starter gear and empty skills.
  The MG creation acceptance seeds its qualifying levels only in temporary tests;
  ordinary PvE leveling is active separately below.
  No migration, persistent account changes or reference client edits.
- Starter equipment: Knight Small Axe(slot0,dur18); Elf Arrows(slot0,qty255)
  and Short Bow(slot1,dur20); MG Short Sword(slot0,dur22) and Round Shield
  (slot1,dur22). Wizard has no starter gear. All item10 bytes match the source
  SQL except allocated serials on equipment; arrows retain source serial0.
  Creation, roster assignment and serial reservations commit/roll back together
  using028, with no new migration. Concurrent/duplicate/failed creates leave
  no extra serial reservations. Actual NativeSession receives the equipment;
  Knight can unequip/re-equip its axe while preserving all10 bytes. Existing
  heroes are unchanged. This verifies the supplied source template and current
  DarksTeam item metadata, not defaults inside the customized Windows DB backup.
- Real-client acceptance: NativeSession tests exercise creation, entry, two-player
  movement, switch and durable reconnect, including a periodic client check.
  Chromium UI test used the existing web client's compiled build f46194af5cdcfc98,
  real gateway, all four local services and temporary PostgreSQL: discovery ->
  login -> create BrowserDW -> select -> rendered Lorencia(182,128), no page errors.
  Screenshot/report: ignored .local/world-browser/lorencia.png and report.json.
  The client/reference repositories were not edited.
- Movement/preview regression fix: ACK destinations no longer overwrite current
  XY. Timed routes and validated mid-route starts replace whole-future-path budget
  charging; position11 reports are validated, not answered with a future endpoint.
  Naked/equipped wings use the actual standard97d+99i client layout; no DB items
  are added or removed. Movement tests cover redirects, long paths, carried speed
  debt and walls. Real Chromium build99603988b731e381 observed a physical click,
  walking animation, arrival at(181,130), one10 ACK and no11 corrections/page errors.
  The fixed GameServer image was built and only that container recreated; startup
  and source hashes were checked against this checkout. Other services/data kept.
- Compatibility references include the original Windows client at
  /home/zdev/Downloads/DarksTeam 97d99i Client. Its Local/item.bmd is byte-identical
  to the web resource; the bounded items audit confirms all326 server definitions
  and the same389 footprint conflict. This verifies resource data, not main.exe
  runtime behavior. Missing web features do not limit server scope.
- M5 partial:326 DarksTeam definitions and13 eight-column shops parsed.
  All server definitions exist in the client's377-item catalog; definition389
  has a footprint mismatch. Inventory mutations involving that inventory fail
  closed until aligned. Buy/sell now supports the verified Potion Girl slice below.
  Native C3/24 bag moves and ordinary equipment0..6 persist all10 bytes per item;
  per-selection revisions and a one-receipt idempotency cache live in private
  migration027. Lease/character row locks, same-ID lost-response retries, stale
  generation/revision rejection, SQL-failure rollback and no-loss byte conservation
  are verified. Peers receive25; denied equips preserve the connection and item.
  Skill/excellent worn gear and worn7..11 remain refused pending actual effects.
  Chromium build144ba0a38501a20b performed real UI bag move+Skull Staff equip
  against temporary PostgreSQL, no page errors. Report/screenshot:
  .local/inventory-browser/. Persistent account/items were not modified.
  Server-source/client-display requirement differences remain in ITEMS.md.
- M5 bag potion/ammo merges: plain definitions448..456 merge up to3; bolts135
  and arrows143 up to255, partially or fully, with both quantities protected by
  the existing transaction/revision/receipt.
  Twelve focused inventory-stacks tests cover byte/quantity conservation, full
  targets and mismatches, SQL rollback, concurrent replay, a lost commit reply,
  exact native24/28/2a ordering and actual encrypted TCP reconnect. Money and
  serial state remain unchanged. Partial merges commit despite24/FF. Current
  web placement preflight blocks occupied destinations: real encoder/socket
  tests pass; browser drag/drop merging remains pending. No client edits.
- M5 base vault item transfers: authenticated DataServer vault/vault-move APIs
  provide paired Inventory/Items transfers and source withdrawal fees under
  lease/epoch, shared inventory revision and SHA256 vault snapshot checks.
  Supports bag12..75↔base vault0..119 and internal vault rearrangement, empty
  destinations, gear0..11 and plain potions14/0..8. Withdrawals leave a positive
  remainder in the paying wallet; retries cannot charge twice. No serial minting.
  Migration029 adds ASCII case-insensitive warehouse AccountID uniqueness without changing public
  column names/types; existing duplicate rows stop migration, with data retained.
  Four vault tests verify geometry/bytes/fees, stale/reused requests, HTTP races,
  account ownership, SQL rollback of both containers/balances/receipt, inactive
  bank preservation and non-destructive rejection of duplicate legacy rows.
  GameServer admits source Vault Keepers240 on maps0/2/3/4, with map/PK/distance
  and60-second conversation checks. Native30/02,list31,balance81,lock83 open the
  base vault;24 confirms persisted item moves,82 closes. Three more vault tests
  verify golden packets, admission gates, exact private-peer deltas, actual client
  held-item deposit/rearrange/withdrawal and reconnect. Both paying wallets and a
  lost post-commit withdrawal response are covered; retries use one UUID and charge once.
  Talk30/item move24 use source-required C3/Enc2 and an independent server serial,
  fixing plain-ACK held-state retention. No new migration or reference edits.
  `/vault N` selects banks under the supported policy below; swaps/merges remain unsupported. Chromium build0747c4b155810c0c performed physical Vault Keeper hover/click,
  UI item and Zen deposit/withdrawal with matching PostgreSQL item10 bytes and
  Zen1000→999 after item withdrawal,799/200 after depositing200,998/0 after
  withdrawing200 with its fee,
  then Escape/82 close with no page errors. Artifacts: .local/vault-browser/.
  Browser tests snapshot compiled assets locally to survive concurrent client
  rebuilds. No persistent account changes or deployment is claimed.
- M5 vault Zen: native C1/81 mode0 deposit/mode1 withdrawal and private vault-money
  API. Amounts1..100,000,000; deposit bank cap100,000,000; withdrawal carried cap
  2,000,000,000 before fee. Fee is paid after the transfer with a positive
  remainder in its paying wallet, or the whole operation refuses. Shared027
  revisions/snapshots/receipt protect item and money operations; currency writes
  only Character.Money/warehouse.Money. Five vault-money tests cover limits,
  conservation, SQL rollback, no item-column writes, stale/changed/reused requests,
  competing revisions and actual client flows with both fee wallets. Lost
  post-commit withdrawal HTTP replies retry one UUID and charge once. Negative
  signed amounts and insufficient-fee requests refuse without disconnecting or
  changing balances; closed-vault transfers never enter persistence. Native
  reconnect and item movement after a money transfer retain the confirmed state.
  The physical browser-vault flow also uses both original amount dialogs. No new
  migration, persistent account changes or reference client edits.
- M5 vault PIN: C3/83 unlock/set/remove uses legacy warehouse.pw, native result
  codes and source personal-number validation for management. Locked base vaults
  permit deposit/rearrangement; DataServer independently gates withdrawals with
  a lease-token/PIN-bound proof. Opening/closing/selecting revokes the grant.
  Migration 030 adds only private lease authority and per-account attempt/replay
  state. Five wrong PIN/personal attempts block for 5 minutes, revoke authority
  and disconnect. Counters survive reconnect/restart; successful real unlock
  clears them. Counted failures advance the shared revision so a delayed retry
  cannot count again after another attempt. HMAC protects sensitive request
  fingerprints; no PIN/personal fields enter replies/logs/private cached results.
  Six vault-password tests cover replay, stale grants, reset limits, expiry,
  atomic PIN/proof rollback, surcharge and actual client set/remove/unlock plus
  fifth-failure disconnect. Protected fees add level*2 before rounding.
  Chromium build e52bea42c5125d3c used the physical PIN keypad, item/Zen transfers
  and Escape close, matching SQL and protected level1 fees (1000→998→798/200→996/0),
  no page errors. Artifacts: .local/vault-password-browser/. Set/remove web UI
  remains unfinished; its backend is tested with original encrypted packets.
- M5 shop slice: Lorencia Potion Girl from MonsterSetBase.txt, native NPC13
  visibility/removal, C3 talk30 and stock31, buy32/sale33, final money BE22FE/LE33.
  Shop5 offers14 plain potion entries plus its four additional+4 armor pieces;
  other stock/NPCs remain pending. Serialized Blacksmith stock is covered below. Distance/map/PK/active
  interface/expiry are checked by GameServer. DataServer computes prices and
  placement, row-locks Inventory+Money and commits with the shared027 revision
  and same-request receipt. Whole-batch shop merges follow gObjSearchItem:
  first matching positive plain stack with total<=3, otherwise insert the whole
  purchase (including custom20-unit batches); no partial spread across stacks.
  A committed merge sends2a(flag0), balance22FE then32/FF. No new public identifiers
  or migrations. Tests cover full bags, nonmatching/flagged stacks, whole-batch
  refusal, opaque-byte preservation, replay/concurrency, SQL rollback and actual
  NativeSession lost-response retry plus merged quantity after reconnect.
  Price parity against original Windows data, stale generations and
  cross-operation receipt reuse are also checked under audio.
  Chromium build11e121ed9212edbb performed physical NPC/shop UI clicks: purchase,
  merges1->2->3 in one slot, full-stack sale (Zen1000->917->834->751->834), with
  matching PostgreSQL state and no page errors. Hero position/money were seeded only in the temporary fixture DB.
  Screenshot/report: .local/commerce-browser/. Runtime images/deployment of this
  shop change remain pending; normal docker:up builds current sources.
- M6 population slice:175 monster definitions/all28 source columns and2156 spawn
  rows now have operator-owned JSON files mounted read-only into GameServer.
  Validated .env Enable1 and source HP reduction0 feed normal spawns on loaded
  maps; events/BC/DS and dormant classes remain inactive. Source range/radius
  placement, including two-stage section2 BYTE jitter, is retained. Failed source
  placements are omitted/counted, not placed in walls (about2.9k live/39 pending
  in one sampled run). Existing C2/13/C1/14 gives real monster view membership;
  400-row capacity removes displaced creatures before adds, with255-row batches.
  Twelve focused audio tests cover complete JSON/source parity, terrain, invalid
  data, Compose, golden decoder bytes, dense-view boundary and actual native
  Spider appearance/reentry. TypeScript passes. Details/limits: MONSTERS.md.
  Monster damage is opt-in below; skills/effects and event/quest drop overrides remain pending; ordinary PvE
  damage/death/EXP is active below. No browser/deployment claim.
- Unified spawn configuration: active merchant/vault NPCs now consume validated
  section0 of config/monsters/Spawns.json, preserving source IDs/order/shops and
  exact viewport bytes. Operator relocation is active even with monsters off;
  missing/invalid JSON refuses and original MonsterSetBase.txt is never a runtime
  fallback. Twenty-five focused npc-json checks verify source parity, malformed/
  duplicate rows, snapshot semantics, JSON-only relocation with real native shop
  purchase and affected monster/config/commerce/ammo/vault paths; TypeScript passes.
  Unsupported NPC/event roles remain pending. Guide: MONSTERS.md.
- Item definitions now load from operator-owned config/items/Item.json with all
  326 rows/all parsed source fields preserved. DataServer uses an explicit read-only
  mount and never falls back to original item text. config:import creates missing
  JSON and retains operator edits. Strict regular-file/UTF-8/size/schema validation,
  active changed shop prices and source parity are covered by focused item-json
  checks, with equipment/repair/ammo/configuration slices and TypeScript. This
  resource conversion prepares combat data; combat is not activated by the table.
- Shops/bags now use commented JSON:13 shops/292 rows and12 bags/205 rows,
  preserving values, order, duplicate weights and exact shop stock bytes/prices.
  DataServer loads only shop JSON; GameServer bag tables are validated resources
  with event execution still pending. Each file names its shop/bag in _comment,
  each row names its item; comments do not affect gameplay. config:validate checks
  fields/bounds/references/files and reports the bad path/row/field. config:import
  converts source text while retaining existing JSON. Twenty-three focused audio
  checks include NativeSession commerce/ammo, complete source parity and error
  cases. TypeScript/config preflight pass. Original files stay read-only.
- M6 normal monster targeting/chase is active under the existing AI switch:
  source-derived polygon, stable20 selected-actor slots, strict nearest range,
  ordinary idle/angry/delay decisions and source chase positions/delays. Bounded
  path workers recheck target coordinates/identity/life/GM status; selection loss
  cancels a route with native11. Player stand endpoints now join reservations.
  Thirty focused audio checks include600 actual C++ decision comparisons,
  1089 source polygon cells, queue/identity boundaries and a real native TCP chase;
  TypeScript passes. Attack readiness now feeds the separate ordinary-damage opt-in
  below. Normal player respawn and ordinary attacked0/escape are active;
  monster spells and remaining event/knockback reactions are pending.
  Exact scope and source/runtime limitations: MONSTERS.md.
- M6 normal monster respawn is active: strict DWORD regenTime*1000+1000,
  stored source spawn placement, full HP,14-before13 and new object identities
  fencing old paths/attacks/contributions. Failed placement retries after the
  full interval without reviving or reannouncing the corpse. Special43 retains
  source random maps0/2/3; event/NPC/summon lifecycles stay inactive. The source
  5000ms AI gate retains the last decision clock instead of restarting at birth.
  Thirty-one focused audio checks include300 compiled source placement/RNG cases,
  actual respawn races/cleanup and native TCP repeated kills with durable levels;
  TypeScript passes. Details/limits: MONSTERS.md. Monster spells,
  skills/effects and event/quest drops remain M6 work.
- M6 ordinary PvE is active: direct native C1/15 admission, peer animation,
  atomic ammo/wear before HP/death, per-item transient wear debt,40-row damage
  contributions and durable EXP/level/points/vitals before native F3/05+C3/16.
  Shared revisions/exact retries prevent double charging/rewards; target and
  selected-epoch identity fences prevent reuse. Other contributors use their own
  bounded session queues without cross-await. Corpse removal follows source
  regenTime*1000+1000; normal monster respawn is active above. Eleven focused audio checks include
  800 compiled source EXP comparisons, lifecycle/race/refusal boundaries and two
  actual native TCP participants both damaging/leveling, lost ammo/EXP replies,
  arrow exhaustion and durable reconnect. Source signed cap, BYTE level-point
  display and unsupported skill/effect/knockback limits remain in COMBAT.md.
- M6 durable experience API: selected/locked/shared027 awards now atomically
  update EXP, at most one level, configured points and base vital refill. Source
  surplus discard, zero/cap behavior and DWORD wrap are retained. MaxLevel is
  explicitly forwarded/validated in DataServer. All32 EXP bits round-trip signed
  legacy SQL int and unsigned selection/reset/native entry without schema changes.
  Twenty-one focused audio checks include504 compiled source-body comparisons,
  concurrent retries/shared-revision races, HTTP, SQL rollback, high-bit EXP
  NativeSession reentry and affected reset/grandreset/configuration. TypeScript
  passes. The source350/Linux400 curve extension is labeled, not DarksTeam binary
  acceptance. Ordinary monster contribution calculation/live dispatch now consumes
  this API below. Details: COMBAT.md.
- M6 durable combat costs: authenticated combat-cost now atomically applies
  at most1 ammo and1 hand-durability decrement with selected lease/epoch,
  inventory SHA256, shared027 revision/receipt and exact retry behavior. Last
  ammo clears its complete record; weapons/serial/opaque bytes remain conserved.
  Pure source hand/counter helpers preserve strict564/780/1050 thresholds and
  WORD wrap. Six focused audio checks include1000 compiled CItem comparisons,
  HTTP, eight retries, stale/reused requests, races and SQL rollback without
  Zen/serial minting. TypeScript/reference checks pass. Live ordinary dispatch and
  item-identity counters are active below; details in COMBAT.md.
- M6 normal-hit arithmetic and packet contracts are source-verified: accuracy,
  rare low-accuracy hits, critical hand maxima, dual-wield sum, wear eligibility
  and literal level/10 minimum. Six focused audio checks compare1200 cases/RNG
  counts to compiled read-only source, plus native request/receipt vectors and
  C3 EXP sequence/cipher round-trips; TypeScript passes. The outgoing sender now
  encrypts kill EXP16. Source12-bit client damage display/16-bit EXP receipt
  limits are recorded in COMBAT.md. The ordinary attack path below now consumes
  these primitives; full combat remains partial.
- M6 ordinary combat profiles now use a service-owned GameServer Item.json
  snapshot. Source class/hand/level/luck/additional/wear, shields, complete sets,
  dual wield, speed and ammo bonuses are derived/cached by the world; hero changes
  invalidate the cache and stale actors refuse. Source threshold .env fields are
  validated/forwarded. Seven core checks compare551 deterministic loadouts to
  compiled read-only CItem/UserCalc functions; affected character/shop/monster
  slices also pass (20 focused checks total), plus TypeScript. Source float32
  threshold boundaries are retained. COMBAT.md documents scope: no active attack,
  HP/death/reward path or full unsupported worn-effect implementation yet.
- M6 normal roaming now uses bounded worker_threads for source greedy/backtracking
  paths. The owner revalidates async routes and advances current coordinates at
  active-source400/520ms strict boundaries, one step per tick; endpoint packets
  and mid-route viewports are real protocol bytes. Validated .env switches/budgets,
  round-robin decisions, bounded queue/deadline and awaited worker shutdown are
  active. Seventeen focused checks include602 C++ header path comparisons, real
  workers, stale/dead/replaced actor rejection, reservations, timing, Compose and
  actual NativeSession movement without durable hero changes. TypeScript passes.
  The reference's undefined backtracking read is bounded explicitly; no Windows/
  browser animation or load acceptance is claimed. Details: MONSTERS.md.
- M6 received-damage foundation: authenticated internal API atomically persists
  source float32 HP subtraction and optional ordinary shield/armor durability
  with selected lease/epoch, expected HP/hash, shared027 revision and UUID receipt.
  Replay, lost committed response, races, GM/stale/effect refusal, SQL rollback,
  exact bytes and unchanged serial ownership are checked. Armor helpers retain
  source seven-slot selection, class factors, WORD wrap and strict69 threshold;
  1000 compiled armor cases pass. The C++ harness class array now uses source BYTE
  storage. Nine focused received-damage/armor/weapon tests, seven affected profile
  tests and TypeScript pass under shared audio. No new schema/config switch.
  The ordinary monster attack opt-in below now consumes this foundation.
  Normal player respawn is active below; ordinary death penalties are integrated below. Details: COMBAT.md.
- M6 ordinary monster attacks: MU_MONSTER_ATTACKS_ENABLED defaults0;1 with AI
  enabled activates attackType0, excluding source always-casting classes. Intents
  use bounded target session queues, one in-flight attack per monster, current
  identity/life/GM/map/view/safe/wall/range checks and the shared inventory revision.
  Source monster accuracy/minimum/signed-short level casts, armor RNG/wear and
  target reaction flag feed atomic HP/armor persistence. Exact reply validation
  and immutable lost-response retry precede2A/damage15 or death17. Dead routes/
  gameplay stop; new observers do not create dying players. Character selection
  atomically applies source1HP/MP floors, including SQL rollback. Twenty-two
  focused combat checks plus20 adjacent PvE/chase/entry checks and TypeScript pass
  under audio;1200 cases use actual compiled monster-hit source. Two-player native
  TCP verifies breaking armor, private damage/public death, replay and SQL1HP
  reconnect. Death penalties and monster spells are pending, so damage
  remains opt-in. No persistent DB/reference edits or deployment. COMBAT.md.
- M6 normal player respawn: source strict DWORD elapsed>5000 and GetMapPos town
  placement now run on the bounded selected session queue. Normal maps0..8/10,
  original rectangle/fallback behavior with blocked/missing-destination refusal;
  guild/event resurrection remains pending. Authenticated respawn API restores
  persisted base HP/MP and town position with inventory hash, shared revision,
  UUID receipt and newer position revision. It revokes vault proof and fences old
  checkpoints atomically. GameServer validates exact replies, removes old corpse
  before recreation and sends encrypted native24-byte F3/04. Sixteen focused
  checks include400 actual C++ placements, SQL rollback/replay/races and a real
  two-player native lost-response revival, movement and durable reconnect;
  twenty adjacent PvE/chase/entry checks and TypeScript pass under shared audio.
  Ordinary EXP/Zen/item death penalties are integrated; monster damage remains opt-in0 by default.
  No new schema/setting, persistent DB or reference changes. Details: COMBAT.md.
- M6 physical monster hit-stagger: positive ordinary hits>=5 now roll source
  rand()%26, queue message4 after durable costs and current target checks, then
  apply strict100ms DWORD dispatch and source emotion3/count1/400ms decisions.
  First-free ten-entry queues drop overflow and bind actual monster identities;
  replaced/dead targets and disabled AI cannot inherit work. No extra packet,
  teleport or forced route cancellation. Thirty-one focused checks include600
  actual C++ queue/dispatch/handler operations, every15-bit modulo outcome,
  clocks, stale IDs/cost waits and existing PvE/AI/native flows; TypeScript passes
  under audio. Ordinary attacked0/escape is active above; summon/event reactions,
  spells and intrinsic weapon effects remain pending. No new setting/schema/reference edit. COMBAT.md.
- M6 natural MP/AG recovery: validated GameServer MU_MANA_REGEN_ENABLED defaults1.
  Every third source second tick applies float32 maxMP*0.037 and class/safe AG
  rules on the bounded session queue; no catch-up or duplicate in-flight cycle.
  Actor AG starts at half-max, is transient and now remains current in F3/04.
  MP uses atomic selected-epoch/revision/UUID persistence and exact reply checks
  before native27; AG-only/full cycles issue no DB/API work. Pool-local REAL
  parsing restores the actual float32 bits from PostgreSQL text, fixing fractional
  MP replay without schema/data changes. Thirteen focused checks include800 actual
  C++ float-bit cases, SQL rollback/replay/races and native lost-response MP,
  AG-only/full suppression and reconnect. Fifteen received-damage/progression/
  profile checks and TypeScript pass under shared audio. No accessory/passive HP, other consumables,
  bonus/buff effects or AG-consuming skills yet. Source/scope: COMBAT.md.
- Command configuration: Linux .env retains every AddCommand/VaultCommand field
  and source default/grouping, with GameServer-owned Syntax variables and DataServer
  Enable/policy variables. Blank/missing syntax uses source defaults; source trailing
  spaces normalize, invalid/duplicate names fail startup and usage follows the active
  token. AddCommand has one shared Enable. Vault adds OnlyForGM/OnlyForVIPs/MinResets/
  RequiredCredits; credits are minimum eligibility only and stay unchanged. MaxVaults
  is canonical, with MAX_BANK retained as a fallback alias. No runtime INI files.
  Eleven focused audio command-config tests cover custom/fallback names, disabled groups,
  native TCP, all Vault eligibility fields, Compose forwarding and legacy max alias.
  /reset syntax is active through the supported reset contract below.
- Reset/grandreset JSON configuration: operator-owned config/commands files retain
  all 29/31 source columns and normal/VIP defaults as named objects. DataServer
  validates/freezes both before DB/listener startup; Compose mounts them read-only.
  Strict types/unknown fields/ranges, bounded UTF-8 input and missing-file refusal
  have no .dat fallback. Six focused reset-config checks cover source-column value
  parity, operator edits, invalid rules/resources, startup ordering and Compose.
  Both commands execute their supported subsets below; ambiguous formula IDs5/6
  and destructive/item policies remain pending. Other event/text
  .dat tables migrate incrementally to JSON when their systems are implemented.
- Reset command: native chat /reset (configurable syntax) invokes authenticated
  DataServer reset persistence. Validated .env Enable; JSON unique class/current
  range match, normal/active VIP tier, level/Zen checks, formulas0..4/7 and credits.
  Resets increment, level/EXP return to1/0, optional base stats and unbuffed maxima
  reset without healing; items/skills/quests/position/grandresets are preserved.
  PK follows the opt-in rule below.
  Ambiguous rules, formulas5/6, item/clear policies and overflow refuse. Finite max
  conservatively caps the resulting count. SQL/027 receipt/revision, credit bonus
  and fee are atomic, with same-ID retry and no new migration. The actor is removed,
  position flushed and selection released before notice/real F1/02 kind1; same
  account session returns to roster/reentry. Nine focused audio checks include
  rollback/concurrency/HTTP and actual Wizard/Knight TCP with lost-response retry,
  custom syntax, NPC refusal and persisted base stats/points/Zen after reentry.
  Details/limits: RESET.md. No physical UI, Windows-binary parity or deployment claim.
- Grandreset command: independent .env Enable/Syntax with source defaults1 and
  /grandreset; JSON normal/VIP level and requiredResets gates. Unique class/current
  GrandResets range; prices/points use the resulting GrandResets. Owner-approved
  deduction preserves excess resets (51−50=1,55−50=5). GrandResets, reset deduction,
  fee, stat/point outcome, credit bonus and027 receipt commit atomically via the
  shared reset implementation. Cross-operation receipt reuse refuses. Defaults
  award1000 credits and replace points with0. Same native cleanup/roster/reentry;
  lost HTTP response retries the same UUID. Twenty focused audio checks cover
  grandreset, affected reset and shared command syntax; TypeScript passes. Native
  Wizard/Elf flows verify custom syntax, NPC refusal, reset disabled/grandreset
  enabled and persisted reentry after response loss. Supported limits: RESET.md.
- Reset/grandreset PK option: clearPlayerKills1 writes public PkLevel3/PkCount0/
  PkTime0 atomically with counters, Zen, points/credits and027 receipt; default0
  preserves nullable/signed legacy PK. Every refusal and SQL rollback preserves
  prior PK. Snapshots fence replay after an external PK edit. Native normal reset
  and grandreset TCP flows verify PK6→3 through real roster/reentry and F3/03
  offset44 after a lost committed HTTP response. Twenty-five focused reset-pk
  checks include normal/VIP, no-op/clear flags, nullable/signed fields, malformed
  reply rejection, rollback/concurrent replay and worn/bag inventory prerequisites;
  TypeScript passes under audio. Source trace/limits: RESET.md. Original JSON
  defaults/resources are unchanged; standalone PK-clear is implemented below.
- Reset/grandreset inventory option: selected tier clearInventory0 preserves,
  1 clears worn0..11,2 clears all76 slots. Prerequisites run before clearing;
  missing/unknown/malformed catalog data and unresolved389 refuse. Inventory,
  counters, fees, PK/rewards and027 receipt are atomic. Existing031 locations
  disappear for deleted items while028 serial reservations persist. Same-ID retry
  compares resulting bytes; GameServer validates exact clear ranges. Twenty-four
  focused reset-inventory tests cover both commands/modes, rollback/location
  integrity, no-catalog/unknown-item refusal and real native roster/reentry after
  lost HTTP response. TypeScript passes under audio. Source/defaults stay0;
  item requirements and ambiguous formulas remain pending. Details: RESET.md.
- Standalone PKClearCommand: .env retains Enable/MinLevel/Price/ZenFormula/GM/VIP/
  Syntax defaults1/100/100000/0/0/0/pkclear. Selected-epoch API atomically writes
  fee and PK3/0/0 with027 receipt; replay/competing IDs/SQL rollback are checked.
  World actor stays selected; source c107f308<ID>03 is sent to owner/visible peers
  after commit, final money and notice. Server PK restrictions change immediately.
  Current NativeSession treats F3/08 as opaque: visual PK needs normal reentry,
  whose F3/03 confirms3. No client edits/fake UI state. Eleven focused audio checks
  include formulas/gates/limits, HTTP auth, concurrency/rollback, two-player TCP,
  lost committed response, peer packet and real vault access/reentry. TypeScript
  passes; details and source trace: PK-CLEAR.md. No deployment claim.
- Stat-add commands: `/addstr`, `/addagi`, `/addvit`, `/addene` consume owned free
  points atomically with fixed Zen cost and027 receipt/revision. Validated .env
  enable/min-level/price/max-points/max-stat/GM/VIP policy is DataServer-owned and
  forwarded by Compose. Defaults1/50/100000/1000/32767/0/0 follow supplied config.
  GM uses source CtlCode bit8; VIP uses unexpired Character VIP under DB clock.
  Source class growth updates unbuffed maxima without healing. Actor state changes
  after commit; source MSG25 tells users to relog for displayed stats. No bulk
  stat packet or65k schema change is claimed. The separate native one-point
  button is implemented below.
  Eight focused audio tests cover conservation, cap/roles, real SQL VIP expiry/GM
  revocation, rollback/replay/races, Compose wiring and actual Wizard/Elf commands
  plus reconnect and shared revision with `/vault`. Physical chat command UI and
  upgraded Windows runtime remain unverified. No new migration or persistent edits.
- Native stat button: direct C1/F3/06/stat0..3 now spends exactly one free point
  through authenticated allocate-stat with selected epoch, shared revision and
  UUID receipt. No Zen fee or AddCommand eligibility gates; existing MU_MAX_STAT
  and signed32767 cap remain. Source float32 VIT/ENE maxima increments preserve
  current vitals. GameServer checks exact deltas, refreshes the combat profile
  and sends plain ten-byte F3/06/maxBP; no bulk command notice/fee is substituted.
  Thirteen focused checks include800 actual source calls, caps, SQL rollback/
  concurrency/replay/auth and native Wizard/Elf buttons with a lost committed
  response, fractional MP, profile update and real switch/reentry. Bulk command
  checks and TypeScript pass under shared audio. No new setting/schema, persistent
  DB or reference edits. Protocol/source scope: COMBAT.md.
- M5 vault command: `/vault N` uses selected identity and a closed NPC interface.
  Validated .env enable/min-level/Zen-price/max-bank settings are DataServer-owned
  and explicitly forwarded by Compose (defaults1/1/100000/3). Atomic logical-bank
  save/load, fee, epoch, PIN revocation and027 receipt prevent lost-response double
  payment. Same-bank is free; actual changes may leave zero Zen. Banks1..max select;
  persisted bank0 remains accessible. Seven focused audio vault-select tests cover
  policy, rollback/races/replay, missing storage, actual Compose forwarding, native
  packets, window refusal, item transfer after selection and durable reconnect.
  Reference UI blocks command prefixes: tests use real rolling codec/notice decoder,
  with no fabricated client state or reference edits. All VaultCommand eligibility
  gates are now active as described below. Physical command UI and Windows command
  parity remain unverified.
- M5 selected-bank access: Vault Keeper handles persisted MultiVault0..10 through
  authoritative Items, preserving all ItemsNN snapshots and the stored selector.
  NativeSession banks0/1/3/10 cover both fee wallets, item roundtrip, lost committed
  reply, logical ownership and reconnect with stale snapshot bytes unchanged.
  Private033 bank epochs bind vault hashes and PIN proof-v2; selector change-and-
  back or warehouse recreation cannot revive old authority/receipts. No-op writes
  preserve the epoch; failed selector transactions roll it back. The trigger does
  not touch leases, retaining lock order. Account-owned attempt limits remain.
  Old proof-v1 grants require fresh unlock. `/vault N` selection is implemented
  below; physical multi-vault UI remains unverified. No persistent migration or
  operator bank edit.
- M5 serial locations: private031/032 track valid item10 serials in every Character
  inventory and logical warehouse banks0..10. Items is active MultiVault storage;
  its ItemsNN snapshot has no separate live owner, following the website contract.
  All12 physical blobs retain validation and permanent reservations. SQL triggers keep location/reservation writes
  atomic with blobs; deferred uniqueness permits transfers and refuses clones
  at commit. Ordinary SQL imports reserve serials permanently. Migration rejects
  existing duplicates/unsupported encodings without changing their bytes/history.
  Eight audio location/audit tests cover migration rollback/backfill, both transfer
  write orders, all banks, concurrent SQL clones, money/blob rollback, rename/delete,
  unsigned serials, active snapshot aliases, selector-only revalidation,032 upgrade
  of original031 metadata and read-only preflight before031. npm run items:audit uses
  explicit PGHOST/.env connections, bounded examples and no migrations/repairs.
  All72 item-persistence regressions pass; native shop/vault flows assert exact
  ownership after purchase/moves/transfers/reconnect/sale. Fresh031 handles aliases
  immediately;032 upgrades installed physical indexes without public blob changes.
  Public199-column schema
  remains unchanged. Position/money-only writes do not rebuild locations. Privileged trigger bypass/TRUNCATE requires
  explicit reconciliation. No persistent migration/deployment is claimed.
- M5 equipment repair: native34 single/all at Blacksmith or inventory mode at
  level50; source price/wear/rounding and positive Zen remainder. DataServer
  locks and atomically commits durability/balance with027 revision/receipt;
  lost HTTP replies retry one UUID. Only durability bytes change, no serial
  allocation or migration. Four audio repair tests cover golden prices, partial
  batches, concurrent replay/revision races, foreign/stale requests, SQL rollback,
  exact2a/34 packets and NativeSession reconnect plus both repair modes. Source
  constants retain their reference values. Physical repair UI, combat wear and
  skill/excellent worn effects remain unverified/unimplemented. No reference
  edits, persistent account changes or deployment is claimed.
- M5 Noria Craftsman: source NPC243 at(195,124), shop9, offers17 supported
  entries (Silk armor, bows/crossbows, Fairy Shield, plain arrows/bolts).
  Orb use/casts remain pending; unsupported stock retains its grid footprints.
  Plain level0 ammo buys allocate a separate bag cell, never auto-merge; manual
  bag merges retain their255 cap. Full arrows cost70/sell23, bolts100/sell33.
  Partial sales follow source quantity pricing AND sale wear; arrows127 sell8
  versus client display11. Prices for all17 full-quantity/durability entries
  match Windows resource-backed display. No serials are allocated for ammo.
  Seven ammo-commerce tests cover510 quantity prices, flags/limits, full bags,
  row-lock/revision races, replay/rollback, exact packets and Noria reconnect
  after buy and sale. The unfinished web client's NPC guard excludes243:
  TCP acceptance uses real public encoders/decoders without fabricated pending
  UI state; browser Craftsman interaction remains unverified. No migration,
  reference edits, persistent account changes or deployment is claimed.
- M5 equipment slice: Lorencia Blacksmith251 at(116,141), shop0's16 entries:
  five Leather+9/Luck armor pieces, seven swords and four shields. Plain/skill/luck
  pricing/max durability follows CItem::Value/ItemGetDurability, with original
  Windows display parity checked for all offered stock at full/half/zero wear.
  CItem::Convert membership clears invalid shop skill requests on Short Sword,
  Rapier, Round Shield and Horn Shield. Stored impossible flags refuse sale,
  preserving bytes. Skill orbs/ammo remain refused. Purchases find a full rectangular bag fit.
  Migration028 adds a private serial reservation ledger/noncycling sequence;
  imports existing Character.Inventory and all12 warehouse item columns without
  changing their bytes or the199 public columns. Honors old ItemCount and the
  website's1..2147483647 bound. SQL public."WZ_GetItemSerial"() shares allocation
  with DataServer; the website adapter must port its EXEC call. No website edits.
  The ledger prevents managed serial reissue, including after sale;031 adds
  committed-location uniqueness and reserves serials on ordinary later SQL imports.
  Preexisting clones stop031 without automatic repair.
  Bounded equipment/database tests verify backfill/encoding rollback, concurrency,
  replay, SQL rollback, exhausted range and exact public schema. NativeSession
  buys armor, Scimitar/skill and normalized Short Sword after a lost commit reply,
  moves all10 bytes, reconnects and sells them. Chromium buildb78f496da900d162
  performed physical Blacksmith/stock clicks, matched the displayed price, bought
  Scimitar+9/Skill/Luck and confirmed its valuable sale; DB money/items/serial
  matched, no page errors. Artifacts: .local/equipment-browser/. Combat/skill
  casts and persistent deployment of028 remain pending.
- M5 additional/excellent trade: additional1..4 and all six excellent bits use
  source price/encoding rules; excellent adds25 price levels and15 durability,
  additional high bit64 is separate. Prices cannot wrap uint32. Additional5..7
  refuse. Excellent shop rows require explicit nonzero durability because the
  upgraded default is not verified from the7-column base Shop.cpp. No reference
  shop or persistent account is edited. Temporary excellent/+16 tests cover
  concurrent replay, SQL rollback, exact bytes, serial, bag move and reconnect;
  excellent/skill worn effects remain refused. No new migration.
  The11520-case comparison records57 buy configurations and95 sale states with
  100-Zen gaps from literal C++ versus client float32 fractions. Source prices
  remain authoritative; examples/limitations are in ITEMS.md. Actual offered
  stock matches displayed buy/full-wear sale prices.
  Chromium build05d53346a3b4031a performed real Potion Girl additional armor
  buy/sell with matching tooltip/DB/serial and no page errors. Artifacts:
  .local/options-browser/. Excellent browser display/casts remain unverified.
- Compose game profile includes AuthServer, DataServer and one GameServer;
  explicit dev-account command never replaces an existing account/password.
  Local persistent PostgreSQL18 container initialized and healthy (512MiB/1CPU),
  all25 migrations applied. Private ignored .env prepared. Account provisioning
  is available via npm run dev:account; no credentials are committed. The owner
  previously started all services and verified login manually. At M5 completion,
  Compose currently has no running project containers. Migration027 and the item
  services are verified in isolated tests; persistent deployment/acceptance is
  pending. Updated auth/data/game/migrator images were built successfully without
  starting the stopped stack. The next normal up runs pending migrations.
- Interactive Docker launchers: docker/up.sh, down.sh, build.sh and menu.sh,
  plus npm docker commands. All use the game profile; target selection, literal
  argument passing, env preservation and normal volume retention are checked with
  a fake Docker executable under audio. No real build/start/stop is claimed.
- Observability: per-service JSON stdout events with LOG_LEVEL=info/debug/warn/error;
  safe context allowlist, no passwords/tokens/bodies/raw SQL errors. Dozzle v8
  adapted from uptime-app, localhost8089/dozzle with current-project filter.
  All container logs rotate at10MB x3. Bounded logger/Compose checks cover
  redaction, level filtering, localhost binding and alternate project names;
  Dozzle is running healthy and its UI appears in the owner's manual test.

The hero-entry target is achieved. M6 now includes ordinary PvE chase/combat,
normal player/monster death-respawn and ordinary HP/MP recovery, within the
activation scopes above. This is not yet a complete playable DarksTeam replacement:
monster spells, player skills/effects, event/quest overrides, trade and remaining
events/commands still require implementation. Unknown gameplay requests disconnect
explicitly. Process crashes may lose the most recent unacknowledged position
checkpoint (up to about one second under healthy I/O); implemented critical
inventory, commerce and vault mutations commit before success replies.

Next: resolve the recorded price-precision/default-durability compatibility gaps,
expand equipment/skill effects,
remaining reset/grandreset rule parity and atomic trade using the committed serial location index. Expand bonus equipment effects using verified data. M6 adds the active world.
All tests, Chromium and temporary DB processes use the shared audio cgroup;
no temporary test stack is left running. No production/site database is touched.

Testing cadence (owner instruction): task-only checks during implementation;
full regression after about10 completed roadmap tasks, not commits or M6 percent.
Last broad baseline:d6e62ae — all101 service/tool test files covered exactly once,
393/393 tests passed, zero failed/skipped/cancelled. TypeScript, Compose and full
Prettier check passed. Full command remains npm run test:regression; it now uses
two sequential shared-audio jobs with identical15GB/swap0/25% CPU limits and
unchanged160s watchdog/180s cgroup runtime per job. Manifest equality/coverage
checks prevent missing or repeated files. Two focused discovery/partition checks
and nine vault checks pass; vault C3 evidence includes encrypted22/FE fee packets.
Receipts:113.0s/83.1s (196.1s aggregate), peak617.8MB, zero OOM. Logs: ignored
.local/m6-scrolls-regression-full.log and .local/checks/regression-1/2-*.json;
matching file manifests are adjacent. No containers or persistent DB edits.
Completed since baseline:6/10 — Pasi/active scroll commerce with source staff
durability integration, prepared delayed monster knockback2 dispatch, and
Lightning resistance/cost/knockback with scroll learning/commerce, and prepared
ordinary monster cold lifecycle/motion/transport, and Ice7 resistance/no-refresh/
atomic cost with scroll learning/commerce, and prepared poison lifecycle/
priority/contribution/transport. The completed cycle sincebcdf7f4 (289 tests/77 files)
covered resting recovery, attacked0/escape, manual ground transfers, atomic lethal
penalties, ground Zen, generated item awards, delayed ordinary monster drops,
targeted Wizard spells, shared attack/spell speed detection and ordinary scroll
learning. Further work uses focused checks until the next ten-task boundary.
/reset and /grandreset execute their documented supported subsets. Remaining
ambiguous formula/item requirement policies stay planned. Original .dat references stay
read-only.

M8 load acceptance requirement:200–300 simultaneous protocol players with real
login/selection and mixed gameplay, response/resource measurements and durable
state audits. See LOAD-TEST.md. This is a recorded requirement, not an implemented
harness or a verified capacity result. Task cadence is6/10 after the clean393-test regression.
