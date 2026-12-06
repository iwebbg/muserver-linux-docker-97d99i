# Server configuration

Operator settings live in root `.env`; `.env.example` is the documented template.
Docker Compose passes only the relevant values to each service. Invalid numeric
values stop startup before opening a listener. Blank numeric values are errors.
Settings are immutable for one process lifetime: recreate the relevant services
after editing. Hot reload and online administrative changes are future work.
No database/table/column rename or rewrite of existing heroes is involved.

| Variable                                                                                                                                                 | Default                                                 | Range / effect                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MU_STARTING_LEVEL_UP_POINTS                                                                                                                              | 0                                                       | 0..65535; free points on NEW heroes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| MU_STARTING_ZEN                                                                                                                                          | 0                                                       | 0..2000000000; Zen on NEW heroes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| MU_WIZARD_POINTS_PER_LEVEL                                                                                                                               | 8                                                       | 0..255                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| MU_KNIGHT_POINTS_PER_LEVEL                                                                                                                               | 8                                                       | 0..255                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| MU_ELF_POINTS_PER_LEVEL                                                                                                                                  | 8                                                       | 0..255                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| MU_GLADIATOR_POINTS_PER_LEVEL                                                                                                                            | 10                                                      | 0..255                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| MU_MAX_LEVEL                                                                                                                                             | 400                                                     | 1..400; active progression cap                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| MU_EXPERIENCE_RATE                                                                                                                                       | 400                                                     | 0..100000; normal kill EXP multiplier, not percent                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| MU_ITEM_DROP_PERCENT                                                                                                                                     | 70                                                      | 0..100; active ordinary ItemDropPer threshold                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| MU_TIME_COMMAND_ENABLED / _TYPE / _SYNTAX                                                                                                                | 1 / 0 / /time                                           | active /time (DTData Commands.ini [TimeCommand]): Enable 0/1, Type 0 server UTC time or 1 server local time, Syntax; OnlyForVIPs: see ONLY_FOR_VIPS; the day.month.year order of MSG81/82 is unconfirmed                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| MU_MOVE_COMMAND_SYNTAX                                                                                                                                   | /move                                                   | active `/move <name>`; destinations, levels, prices, reset gates and VIP flags are rows of config/commands/MoveSystem.json (read-only mount /config/commands, recreate GameServer to apply)                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| MU_ONLINE_COMMAND_ENABLED / _MIN_LEVEL / _PRICE / _ONLY_FOR_GM / _SYNTAX                                                                                 | 1 / 1 / 100000 / 0 / /online                            | active `/online` (Commands.ini [OnlineCommand]); the price is debited through the fenced DataServer `command-charge`; replies MSG99..103 (players are the online characters that are not Game Masters; the source's counting rule and the order of its refusals are unconfirmed). Game Masters are rows of config/commands/GMSystem.json (read-only mount /config/commands, empty by default, recreate GameServer to apply); OnlyForVIPs: see ONLY_FOR_VIPS                                                                                                                                                                                  |
| MU_CLEAR_INVENTORY_COMMAND_ENABLED / _MIN_LEVEL / _PRICE / _ONLY_FOR_GM / _MIN_RESETS / _REQUIRED_CREDITS / _SYNTAX                                      | 1 / 1 / 100000 / 0 / 0 / 0 / /clearinventory            | active `/clearinventory` (Commands.ini [ClearInventory]); one fenced DataServer transaction debits the price and empties the 64 bag slots (12..75; worn items stay - the source's scope is unconfirmed); MSG104..110; REQUIRED_CREDITS is a MEMB_CREDITS threshold; OnlyForVIPs: see ONLY_FOR_VIPS                                                                                                                                                                                                                                                                                                                                           |
| MU_RESETSKILLS_COMMAND_ENABLED / _MIN_LEVEL / _PRICE / _ONLY_FOR_GM / _SYNTAX                                                                            | 1 / 1 / 10000000 / 0 / /resetskills                     | active `/resetskills` (Commands.ini [ResetSkillsCommand]); one fenced DataServer transaction debits the price and restores the class template MagicList (learned skills are lost, scrolls are not refunded); MSG320-325, "no skills" (MSG324) is checked before any charge. The client may keep showing the old skill list until the next login (the refresh packet is sent, its effect on the original client is unverified); OnlyForVIPs: see ONLY_FOR_VIPS                                                                                                                                                                                |
| MU_POST_COMMAND_ENABLED / _MIN_LEVEL / _PRICE / _ONLY_FOR_GM / _MIN_RESETS / _REQUIRED_CREDITS / _COLOR / _DELAY / _SYNTAX                               | 1 / 50 / 100000 / 0 / 0 / 0 / 0 / 0 / /post             | active `/post <text>` (Commands.ini [PostCommand]): one fenced `command-charge` takes the price, then the line goes to every online character; MSG1..10. COLOR 0 whisper-style, 1 `~` party, 2 `@` guild, 3 blue notice (mapping unconfirmed); DELAY is seconds between posts per connection (MSG9/10); a character with Character.BanPost set is refused before the price (MSG7). A Game Master is a character with CtlCode bit 8 or an active GMSystem.json row; OnlyForVIPs: see ONLY_FOR_VIPS                                                                                                                                            |
| MU_BUY_COMMAND_* / MU_SELL_COMMAND_* (ENABLED, MIN_LEVEL, PRICE, ONLY_FOR_GM, MIN_RESETS, REQUIRED_CREDITS, COLOR, SYNTAX)                               | 1 / 50 / 100000 / 0 / 0 / 0 / 2 (sell 1) / /buy (/sell) | active `/buy <text>` and `/sell <text>` (Commands.ini [BuyCommand]/[SellCommand], MSG85..98): the /post line and charge without delay or ban check; Color mapping as /post (unconfirmed); OnlyForVIPs: see ONLY_FOR_VIPS                                                                                                                                                                                                                                                                                                                                                                                                                     |
| MU_BANPOST_COMMAND_ENABLED / _SYNTAX, MU_UNBANPOST_COMMAND_ENABLED / _SYNTAX                                                                             | 1 / /banpost, 1 / /unbanpost                            | active `/banpost <name>` and `/unbanpost <name>` (MSG158..166): a Game Master whose config/commands/GMSystem.json row has the banpost/unbanpost permission sets Character.BanPost durably (the name may be offline; an unknown name answers "No such character.")                                                                                                                                                                                                                                                                                                                                                                            |
| MU_VIP_ENABLED / _MIN_LEVEL / _ZEN / _DURATION_DAYS / _BONUS_EXP / _REQUIRED_CREDITS / _MIN_RESETS / _MIN_GRAND_RESETS / _TYPE, MU_BUYVIP_COMMAND_SYNTAX | 1 / 50 / 50000000 / 7 / 100 / 0 / 0 / 0 / 0, /buyvip    | active VipSystem.ini: `/buyvip` is one fenced DataServer transaction (the DataServer owns the numbers) that debits the zen and sets Character.IsVip / VipExpirationTime to now + days (MSG220..229, bonus MSG230 and expiry MSG232 on success; an active VIP is refused with MSG221/222; REQUIRED_CREDITS is a threshold). An active VIP's own experience uses MU_EXPERIENCE_RATE + BONUS_EXP (read as the "+%dx" of MSG230); the monster's money keeps the plain rate. Entry notices MSG233 (active) and MSG263 (expired once, then IsVip is cleared). TYPE 1 (per account) is refused. The date text is dd.mm.yyyy hh:mm UTC (unconfirmed) |
| MU_TIME_COMMAND_ / MU_ONLINE_COMMAND_ / MU_CLEAR_INVENTORY_COMMAND_ / MU_POST_COMMAND_ / MU_BUY_COMMAND_ / MU_SELL_COMMAND_ `ONLY_FOR_VIPS`              | 0                                                       | OnlyForVIPs: 1 allows only a character with an active VIP (MSG234); /online, /clearinventory, /post, /buy and /sell check it in the DataServer charge                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| MU_TRADE_DISABLED_MAPS                                                                                                                                   | empty                                                   | comma list of map numbers (0..16) where trade is off; active, replaces DTData/TradeSystem.ini EnableTradeIn<map>=0 (0 Lorencia, 1 Dungeon, 2 Devias, 3 Noria, 4 Lost Tower, 5 Exile, 6 Stadium, 7 Atlans, 8 Tarkan, 10 Icarus; map 9 is always off). The requester gets the DarksTeam notice "Trading is disabled in <map>!" (MSG264..273); map 9 stays silent.                                                                                                                                                                                                                                                                              |
| MU_PARTY_EXP_{2..5}_PLAYERS / MU_PARTY_SET_EXP_{2..5}_PLAYERS                                                                                            | 120,150,170,190 / 120,200,230,260                       | 0..1000; active party experience percent for 2..5 members near the monster (DTData/Party.ini PartyExp*/SetPartyExp*); SET applies when the party holds Wizard, Knight and Elf lines. Devil Square percents ([DevilSquarePartyExp]) are not offered until that event runs.                                                                                                                                                                                                                                                                                                                                                                    |
| MU_MONSTER_DROPS_ENABLED                                                                                                                                 | 1                                                       | 0/1; ordinary delayed kill producer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| MU_DEVIL_SQUARE_COMMON_MATERIALS_ENABLED                                                                                                                 | 1                                                       | 0/1; source common-pool material eligibility                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| MU_DEVIL_SQUARE_EYE_DROP_RATE                                                                                                                            | 3                                                       | 1..2147483647; common-pool eye denominator                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| MU_DEVIL_SQUARE_KEY_DROP_RATE                                                                                                                            | 3                                                       | 1..2147483647; common-pool key denominator                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| MU_VAULT_COMMAND_ENABLED                                                                                                                                 | 1                                                       | 0/1; enable `/vault N`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| MU_VAULT_COMMAND_MIN_LEVEL                                                                                                                               | 1                                                       | 1..400; command minimum level                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| MU_VAULT_COMMAND_PRICE                                                                                                                                   | 100000                                                  | 0..2000000000; Zen per actual bank change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| MU_VAULT_COMMAND_MAX_VAULTS                                                                                                                              | 3                                                       | 1..10; highest selectable bank                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| MU_VAULT_COMMAND_ONLY_GM                                                                                                                                 | 0                                                       | 0/1; DarksTeam OnlyForGM                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| MU_VAULT_COMMAND_ONLY_VIP                                                                                                                                | 0                                                       | 0/1; DarksTeam OnlyForVIPs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| MU_VAULT_COMMAND_MIN_RESETS                                                                                                                              | 0                                                       | 0..2147483647; DarksTeam MinResets                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| MU_VAULT_COMMAND_REQUIRED_CREDITS                                                                                                                        | 0                                                       | 0..2147483647; minimum credits, preserved                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| MU_GRAND_RESET_COMMAND_ENABLED                                                                                                                           | 1                                                       | 0/1; enable the supported `/grandreset` command                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| MU_RESET_COMMAND_ENABLED                                                                                                                                 | 1                                                       | 0/1; enable the supported `/reset` command                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| MU_ADD_COMMAND_ENABLED                                                                                                                                   | 1                                                       | 0/1; enable the four `/add*` commands                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| MU_ADD_COMMAND_MIN_LEVEL                                                                                                                                 | 50                                                      | 1..400; allocation command minimum level                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| MU_ADD_COMMAND_PRICE                                                                                                                                     | 100000                                                  | 0..2000000000; Zen per successful command                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| MU_ADD_COMMAND_MAX_POINTS                                                                                                                                | 1000                                                    | 1..32767; maximum points consumed per command                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| MU_MAX_STAT                                                                                                                                              | 32767                                                   | 1..32767; `/add*` and native stat-button cap                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| MU_ADD_COMMAND_ONLY_GM                                                                                                                                   | 0                                                       | 0/1; require Character.CtlCode bit8                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| MU_ADD_COMMAND_ONLY_VIP                                                                                                                                  | 0                                                       | 0/1; require active, unexpired character VIP                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| MU_CLIENT_VERSION                                                                                                                                        | empty                                                   | d.dd.dd; e.g. 0.97.04                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| MU_CLIENT_SERIAL                                                                                                                                         | empty                                                   | exactly16 printable ASCII bytes, no spaces                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

Defaults come from the supplied DTData/Common.ini Character/Level/PointsPerLevel
and Data/commonserver.cfg AddExperience/ItemDropPer. They are configuration
references, not evidence that the upgraded Windows binary was executed.
The durable EXP/level-up API now consumes MaxLevel and the configured point rates.
Normal PvE kill awards consume MU_EXPERIENCE_RATE and persist through this API.
Ordinary kill drops consume MU_ITEM_DROP_PERCENT when MU_MONSTER_DROPS_ENABLED=1;
event/quest overrides remain pending. The threshold is compared with
rand()%max(1,monster.itemRate), so70 is not an unconditional70% chance.
Per-class points feed both durable awards and the entry packet's expected point
baseline via authenticated DataServer metadata. Source signed/high-level and
wire display limits are documented in COMBAT.md. Quest bonuses remain source-defined.
The base protocol still supports levels1..400. A lower configured progression
cap does not lock existing higher-level heroes out of the game.

Starting Zen/free points apply only at creation. Changing them does not grant
points or money to existing characters. Entry baseline accounting uses current
policy, including starting free points; changing policy for already leveled
characters may change the reported extra-point baseline, without rewriting SQL.
Base class attributes/HP/MP, their growth coefficients, starter gear and the
source MG creation threshold220 remain code/data defaults. Source-specific
constants and binary layout sizes are not operator tuning options.

Version/serial overrides participate in real greeting/login validation. Empty
values retain the legacy commonloc.cfg fields; providing both removes that file
dependency. Dec1/Enc2 keys remain external and are never copied into Git. This
server setting does not patch the client: its version/serial must match. Never
print the entire environment in startup logs.

## Resource folders

Before first Compose startup on a fresh checkout:

```sh
# Set MU_SERVER_DATA_DIR and secrets in .env first.
npm run config:import
npm run docker:up -- all
```

The importer converts legacy item/shop/event bag/skill text to named JSON and copies
terrain into config/ without replacing existing edits. Terrain stays ignored by
Git. Item.json, shop0..12.json and eventitembag.json/2..12.json are reviewable
operator files; original text files are read-only import/reference inputs.

| Host files                              | Consumer and activation                                                       |
| --------------------------------------- | ----------------------------------------------------------------------------- |
| config/items/Item.json                  | DataServer/GameServer /config/items, item definitions/combat profiles         |
| config/shops/shop0..12.json             | DataServer /config/shops, active stock for implemented merchants              |
| config/eventitembags/eventitembag*.json | GameServer /config/eventitembags mount; validated tables, event drops pending |
| config/skills/Skill.json                | DataServer/GameServer /config/skills, four targeted Wizard/MG spells          |
| config/gates/Gate.json                  | GameServer /config/gates (MU_GATES_DIR), 83 named gate rows, active warps     |
| config/maps/Terrain*.att                | GameServer /config/maps, active terrain                                       |

Compose mounts these folders read-only. Recreate DataServer and GameServer after
item edits; recreate DataServer after shop-only edits.
Each item/shop/bag JSON document starts with a descriptive `_comment` and an `items` array;
every supplied item has a name annotation in `_comment`. These optional comments
are validated strings and have no gameplay effect. Use named fields, not numeric
columns; details and limits: [ITEMS.md](ITEMS.md).

Before restarting after edits, run `npm run config:validate`. It checks all326
item definitions,13 shops,12 bags and45 skills for JSON/schema errors, unknown fields,
integer bounds, row limits and item references; errors identify the file and row/
field. The command is read-only and runs through audio. A valid table does not
activate an unimplemented item effect, merchant or event. DataServer also validates
items/shops at startup; bag validation is an explicit preflight until event/drop
implementation. There is no runtime item/shop text fallback. The external source
folder still supplies protocol identity and cryptographic keys. Terrain keeps its
binary format; no original client/server files are changed.

Add new operator-adjustable gameplay rules through validated `.env` settings,
with Compose forwarding, `.env.example`, tests and documented activation status.
Keep large item/terrain/shop/event tables in their corresponding folders. Multi-row
command rule tables follow the file-based policy below. Do not
advertise unimplemented systems as enabled configuration switches.

Pasi NPC254/shop2 is active in Lorencia. Existing config/shops/shop2.json owns
stock, config/monsters/Spawns.json owns location, and config/items/Item.json owns
scroll price (source raw BuyMoney) and staff durability/magicDurability. Default
stock offers13 equipment rows plus the five active scrolls15/1,15/2,15/3,15/6,15/10;
unsupported rows retain their grid space. Scroll prices must be positive for
this commerce slice; .env gains no extra scalar or switch. Recreate DataServer
for stock/prices, GameServer for NPC changes, both services for item metadata.
Existing read-only mounts apply; original files remain references. Source pricing,
activation and native evidence: [ITEMS.md](ITEMS.md#lorencia-pasi-and-active-scroll-commerce).

## Natural MP/AG recovery

MU_MANA_REGEN_ENABLED defaults1 and accepts only0/1. GameServer validates it
before startup and Compose forwards it explicitly there. Recreate GameServer
after editing. Every third source second tick restores3.7% of unbuffed maxMP and
source class/safe-zone AG increments, with no catch-up burst. Ordinary supported
profiles only; accessory HP, rings, pets and buff effects remain pending. Current
AG is transient and starts at half of its base maximum on each selection. MP
commits before its native27 packet; AG-only recovery needs no SQL/API request.
The setting does not alter potion consumption or source resting recovery.
Native resting108/109/110 restores ordinary HP/MP by3% every fifth resting
second, including when MU_MANA_REGEN_ENABLED=0. Those are source mechanics,
with no extra tuning flag. Bonus/passive equipment remains inactive.
Source, packet ordering and exact admission/evidence: COMBAT.md.

Ordinary attacked0 targeting/escape also follows MU_MONSTER_AI_ENABLED. It uses
existing Monster.json attribute2 immunity and source100ms/800ms/three-cell
mechanics, with no new scalar setting. Nonmiss attacked0 messages share capacity
with stagger4. It does not enable monster damage, summons or event AI. Source
quirks, packet/queue contracts and evidence: COMBAT.md and MONSTERS.md.

Lightning3 delayed monster knockback2 follows MU_MONSTER_AI_ENABLED. Existing
Monster.json resistances[2] supplies BYTE thunder resistance: zero uses no RNG;
otherwise raw rand()%(resistance+1)==0 permits the effect. Resistance clears
the cast success bit and prevents knockback; damage and MP/AG/staff costs remain.
Disabling AI suppresses displacement while ordinary spell combat stays active.
Source150ms/shared-slot/
stand/path mechanics require no new scalar or JSON table. Recreate GameServer
for simulation setting changes. Scope and transport evidence: COMBAT.md.

Ice7 ordinary monster cold also uses the existing simulation owner. Its
DelayLevel300 movement addition and DelayActionTime800 AI addition are source
constants; no new .env scalar or JSON field is added. MU_MONSTER_AI_ENABLED=0
stops motion/decisions while the global cold expiry pulse and cancel1B still run.
Monster.json resistances[0] supplies BYTE cold resistance. An already-cold
target skips that RNG and keeps its remaining count. Cold0 uses no draw;
otherwise raw rand()%(resistance+1)==0 permits cold. Resistance or existing
cold clears only the cast success bit: damage/MP/AG/staff wear remain. Source and
native transport scope: [COMBAT.md](COMBAT.md#ordinary-monster-cold).

Prepared ordinary monster poison uses the same global one-second lifecycle,
including with MU_MONSTER_AI_ENABLED=0. Source20 calls, seven periodic3% losses
and poison-before-cold priority are base mechanics with no new .env scalar or
JSON field. Poison1 cast/resistance and scroll480 learning/commerce are active with no new
scalar; existing Skill.json/Item.json/shop2 rows supply their data. Owner-only source/
transport scope: [COMBAT.md](COMBAT.md#prepared-ordinary-monster-poison).

## Monster population

GameServer loads operator-owned `config/monsters/Monster.json` and `Spawns.json`
through a read-only `/config/monsters` mount. MU_MONSTERS_ENABLED defaults1 and
MU_MONSTER_HP_REDUCTION_PERCENT defaults0 (source MonsterHp reduction0..100).
Recreate GameServer after edits. Normal spawn/viewport visibility and roaming
are active. Monster.json regenTime now controls normal respawn; details in
MONSTERS.md. MU_MONSTER_AI_ENABLED=1 enables roaming and normal chase; workers2 (1..4), queue128
(1..1024) and round-robin actor budget64 per tick (1..1024) use
MU_SIMULATION_WORKERS, MU_SIMULATION_QUEUE_LIMIT and
MU_MONSTER_AI_DECISIONS_PER_TICK. Blank/invalid values refuse startup.
MU_MONSTER_ATTACKS_ENABLED=0 is a strict0/1 opt-in forwarded only to GameServer.
Set1 and recreate GameServer to activate ordinary attackType0 monster damage,
HP/armor persistence and native death packets. AI must also be enabled. It defaults
off as an opt-in while broader combat/client acceptance remains incomplete. Ordinary
death EXP/carried/previously loaded warehouse Zen and eligible item loss are now
atomic with lethal HP/armor under that opt-in (COMBAT.md). Normal automatic
player respawn is now active for ordinary deaths on supported non-event maps.
A dead player may also leave/reenter with the source character-load HP1 floor.
Monster spells/nonzero attackType, other skills/effects and event/quest drops remain pending. Ordinary PvE attacks,
normal monster respawn and
durable kill progression are active (COMBAT.md). The same Spawns.json also owns active
merchant NPCs even with monsters disabled; no legacy spawn-file fallback. All
fields, source parity, event gates,
unplaced spawn reporting and activation limits: [MONSTERS.md](MONSTERS.md).

## Item serial preflight

`npm run items:audit` runs a read-only scan through the shared audio runner.
Set an explicit reachable `PGHOST` in `.env`; there is no audit host fallback.
Optional `PGPORT=5432`, `PGDATABASE=MuOnline`, `PGUSER=mu_owner` use those defaults.
`PGPASSWORD` overrides the existing `POSTGRES_PASSWORD`. These are connection
settings for the audit command; Compose continues to supply service connections.
The command does not start PostgreSQL or run migrations/repairs. Its queries use
one read-only repeatable snapshot with a10-second statement timeout.

The report counts duplicate valid serials and invalid item encodings/sizes across
all Character inventories and logical warehouse banks0..10. All12 physical
warehouse columns receive encoding/size checks; the active ItemsNN snapshot is
excluded from live ownership and counted as active_snapshots. Items belongs to
MultiVault; inactive bankN uses ItemsNN (website storage contract).
Each example list caps at20 records; aggregate counts cover the complete scan.
Locations include account/character, column and slot, with no raw blobs/passwords.
Exit0 means no detected issues,2 means data needs review,1 means the audit could
not complete. It works before migration031; reported conflicts stop031/032 without
modifying their item bytes. A clean snapshot does not lock out later writers;
031 performs its own locked validation. Privileged index drift is not audited.

Vault Keeper access honors an account's already persisted MultiVault0..10 and
uses authoritative Items, preserving all snapshot columns. This is account state,
not an operator tuning value. `/vault N` changes it through the validated command
settings above, forwarded explicitly only to DataServer. Recreate DataServer to
apply edits. The NPC window must be closed; N is1..MU_VAULT_COMMAND_MAX_VAULTS.
Already-selected banks are free; an actual change may spend the exact carried
balance to zero. Bank0 remains readable if persisted, but `/vault 0` refuses.
Lowering the command limit does not block existing selected-bank access.
VaultCommand GM/VIP/reset/credit eligibility fields are active, with the original
zero defaults. RequiredCredits is the source-commented minimum: credits are
checked under row lock and remain unchanged. Ambiguous case-variant credit rows
refuse without repair. GM/VIP semantics follow the stat-add policy below. Migration033 binds PIN grants and receipts to a private
bank epoch; applying it requires a fresh unlock for old proof-v1 authorizations.
Editing .env alone does not rewrite warehouse selectors or existing item bytes.

## Stat-add command policy

`/addstr N`, `/addagi N`, `/addvit N`, `/addene N` consume existing free points
from Character.LevelUpPoint, with a fixed Zen charge per successful command.
Defaults match the supported DTData/Commands.ini AddCommand fields. DataServer
validates all seven settings before startup; Compose forwards them explicitly
only there. Recreate DataServer after edits. Gameplay level-ups use the ordinary PvE path; these commands consume existing
points and do not bypass ownership. NPC windows must be
closed. N must be a positive decimal integer without leading zeros. Insufficient
points/funds or cap violations refuse the entire request, without partial adds.
Exact-price funds may reach zero; zero price is supported.

GM means CtlCode bit8 from supplied user.cpp; names and chat sender bytes confer
no privileges. VIP means Character.IsVip1 and VipExpirationTime greater than the
PostgreSQL clock, matching the website's character VIP representation. When both
gates are enabled both must pass. MU_MAX_STAT can restrict allocation below32767;
it does not rewrite existing stats or lock higher-stat characters out of login.
The legacy public stat columns stay signed smallint:65535 mode is unsupported.

Source MSG25 requires relog to refresh displayed attributes/free points. The
server updates its actor after the durable commit, sends final money22FE and
notice0D, and leaves client attributes to the next normal entry packet. Current
Life/Mana are preserved; unbuffed maxima use source class growth, without gear/
combat bonus implementation. Native HP/MP entry fields retain their legacy WORD
layout; no upgraded high-stat display/65k binary fix is claimed. This does not
send a bulk stat-button reply. The separate native one-point button is active
through `/characters/allocate-stat`: it spends one owned point without Zen fees
or AddCommand Enable/min-level/GM/VIP gates. It honors the existing MU_MAX_STAT
cap, preserves current HP/MP and updates only the appropriate maximum. No new
setting is needed; see COMBAT.md for protocol/SQL evidence.

## DarksTeam command field mapping through .env

The active AddCommand and VaultCommand groups retain their DarksTeam fields,
defaults and grouping through Linux environment variables. No runtime INI file,
Windows dependency, INI importer or extra per-stat enable flag is used. AddCommand
has one shared Enable for all four Syntax fields. Unimplemented command groups
are not thereby enabled. The supported /reset command contract is in RESET.md.

| DarksTeam field              | .env name                         | Default     |
| ---------------------------- | --------------------------------- | ----------- |
| AddCommand.Enable            | MU_ADD_COMMAND_ENABLED            | 1           |
| AddCommand.MinLevel          | MU_ADD_COMMAND_MIN_LEVEL          | 50          |
| AddCommand.Price             | MU_ADD_COMMAND_PRICE              | 100000      |
| AddCommand.MaxPointsForAdd   | MU_ADD_COMMAND_MAX_POINTS         | 1000        |
| AddCommand.OnlyForGM         | MU_ADD_COMMAND_ONLY_GM            | 0           |
| AddCommand.OnlyForVIPs       | MU_ADD_COMMAND_ONLY_VIP           | 0           |
| AddCommand.AddStrSyntax      | MU_ADD_STR_SYNTAX                 | /addstr     |
| AddCommand.AddAgiSyntax      | MU_ADD_AGI_SYNTAX                 | /addagi     |
| AddCommand.AddVitSyntax      | MU_ADD_VIT_SYNTAX                 | /addvit     |
| AddCommand.AddEneSyntax      | MU_ADD_ENE_SYNTAX                 | /addene     |
| VaultCommand.Enable          | MU_VAULT_COMMAND_ENABLED          | 1           |
| VaultCommand.MinLevel        | MU_VAULT_COMMAND_MIN_LEVEL        | 1           |
| VaultCommand.Price           | MU_VAULT_COMMAND_PRICE            | 100000      |
| VaultCommand.OnlyForGM       | MU_VAULT_COMMAND_ONLY_GM          | 0           |
| VaultCommand.MinResets       | MU_VAULT_COMMAND_MIN_RESETS       | 0           |
| VaultCommand.RequiredCredits | MU_VAULT_COMMAND_REQUIRED_CREDITS | 0           |
| VaultCommand.MaxVaults       | MU_VAULT_COMMAND_MAX_VAULTS       | 3           |
| VaultCommand.OnlyForVIPs     | MU_VAULT_COMMAND_ONLY_VIP         | 0           |
| VaultCommand.Syntax          | MU_VAULT_COMMAND_SYNTAX           | /vault      |
| ResetCommand.Enable          | MU_RESET_COMMAND_ENABLED          | 1           |
| ResetCommand.Syntax          | MU_RESET_COMMAND_SYNTAX           | /reset      |
| PKClearCommand.Enable        | MU_PK_CLEAR_COMMAND_ENABLED       | 1           |
| PKClearCommand.MinLevel      | MU_PK_CLEAR_COMMAND_MIN_LEVEL     | 100         |
| PKClearCommand.Price         | MU_PK_CLEAR_COMMAND_PRICE         | 100000      |
| PKClearCommand.ZenFormula    | MU_PK_CLEAR_COMMAND_ZEN_FORMULA   | 0           |
| PKClearCommand.OnlyForGM     | MU_PK_CLEAR_COMMAND_ONLY_GM       | 0           |
| PKClearCommand.OnlyForVIPs   | MU_PK_CLEAR_COMMAND_ONLY_VIP      | 0           |
| PKClearCommand.Syntax        | MU_PK_CLEAR_COMMAND_SYNTAX        | /pkclear    |
| GrandResetCommand.Enable     | MU_GRAND_RESET_COMMAND_ENABLED    | 1           |
| GrandResetCommand.Syntax     | MU_GRAND_RESET_COMMAND_SYNTAX     | /grandreset |

Standalone PKClearCommand fields map 1:1 through `.env`; defaults and formulas,
activation, transaction semantics and client limitations: [PK-CLEAR.md](PK-CLEAR.md).

Syntax variables are GameServer-owned; policy/Enable variables are DataServer-owned.
Compose forwards each explicitly. Recreate the corresponding service after edits.
Missing, empty or ASCII-space-only syntax falls back to the original name. Source
trailing argument spaces are accepted and removed; `/str ` behaves as `/str N`.
A token is slash + ASCII letter + up to23 letters/digits/underscores. Matching
uses its configured case. Case-insensitive duplicate tokens, embedded spaces,
control bytes, invalid names and excessive lengths stop startup. Usage notices
always show the active name. Renaming a command leaves its Enable/eligibility
checks intact; disabled commands refuse even through a custom token.

Missing numeric/boolean settings retain their original defaults. Empty or invalid
numeric/Enable values stop startup. MU_VAULT_COMMAND_MAX_BANK remains an older
compatibility alias when MAX_VAULTS is absent; the canonical field wins if both
are provided. No setting changes passwords, stored stats or warehouse contents
by itself. This is configuration parity for the implemented command groups,
not verified execution of the upgraded Windows binary or full DarksTeam feature
parity. Reset/grandreset JSON loading is described below; both commands execute
their supported contracts documented in RESET.md.

## Reset/grandreset JSON rule tables

Command Enable/Syntax and simple scalar settings use `.env`. Multi-row DarksTeam
reset/grandreset rules use separate JSON files containing arrays of objects with
named fields. Preserve source values, rule order and verified semantics when
mapping the original columns. Positional numeric arrays would retain the same
column-counting problem as the original tables. Do not embed these tables in
`.env`; Docker Compose and shell quoting would make editing harder.

Edit `config/commands/ResetSystem.json` and `config/commands/GrandResetSystem.json`
on the host. Compose mounts the directory read-only into DataServer at
`/config/commands` and sets its internal `MU_COMMANDS_DIR` to that path. Recreate
DataServer after editing. Direct launches can set `MU_COMMANDS_DIR` explicitly;
the default is `/config/commands`. GameServer does not load these tables.

DataServer validates both files before opening the database or listener. Missing,
invalid or oversized files stop startup; there is no fallback to `.dat` or hidden
default rules. Each file is a UTF-8 JSON array with 0..1000 rows and a maximum
size of 1 MiB. An empty array contains no rules. Unknown/missing fields, strings
in numeric fields, booleans in numeric flags and invalid ranges are errors.
Loaded objects are immutable snapshots. Rule order is preserved. Original
`DTData/ResetSystem.dat` and `DTData/GrandResetSystem.dat` remain read-only
references; all 29/31 source columns map to the named fields below. The checked-in
rows match their original defaults. `config:import` does not replace these JSON
files. JSON has no comments; use this field guide when editing.

| JSON field                                                  | Source meaning / accepted values                                                  |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `classCode`                                                 | -1 all; 0 DW, 1 SM, 16 DK, 17 BK, 32 Elf, 33 Muse Elf, 48 MG                      |
| `minResets`, `maxResets`                                    | Reset table only; -1 sentinel or 0..2147483647; ordered when both are nonnegative |
| `minGrandResets`, `maxGrandResets`                          | Grandreset table only; same bounds as reset range                                 |
| `normal`, `vip`                                             | Separate tier objects; every field below is required in both                      |
| `normal.minLevel`, `vip.minLevel`                           | 1..400                                                                            |
| `normal.requiredResets`, `vip.requiredResets`               | Grandreset only; 0..2147483647                                                    |
| `normal.price`, `vip.price`                                 | 0..2000000000 Zen                                                                 |
| `normal.priceFormula`, `vip.priceFormula`                   | Source IDs 0 fixed, 1 multiplied by reset/grandreset count                        |
| `normal.resetStats`, `vip.resetStats`                       | Source numeric flags 0/1                                                          |
| `normal.bonusPoints`, `vip.bonusPoints`                     | 0..2147483647                                                                     |
| `normal.bonusPointsFormula`, `vip.bonusPointsFormula`       | Source IDs 0..7; both commands execute0..4/7 and refuse5/6                        |
| `normal.bonusCredits`, `vip.bonusCredits`                   | 0..2147483647                                                                     |
| `normal.requireEmptyInventory`, `vip.requireEmptyInventory` | 0 no check, 1 remove equipment, 2 empty inventory                                 |
| `normal.clearInventory`, `vip.clearInventory`               | 0 preserve, 1 clear equipment, 2 clear whole inventory                            |
| `normal.requireItem`, `vip.requireItem`                     | Source numeric flags 0/1; enabling either requires positive `requiredItem.count`  |
| `requiredItem.group`, `requiredItem.index`                  | 0..15 and 0..31                                                                   |
| `requiredItem.name`                                         | 1..64 printable ASCII characters; source descriptive name                         |
| `requiredItem.level`                                        | 0..15                                                                             |
| `requiredItem.count`                                        | 0..2147483647; zero allowed when neither tier requires an item                    |
| `clearPlayerKills`                                          | 0 preserves PK; 1 atomically sets PkLevel3/PkCount0/PkTime0                       |

For example, change `normal.price` in the reset file to change that tier's
reset fee after recreating DataServer. Keep `vip.price` as an independent value. `requiredItem` describes the
shared item requirement; each tier's `requireItem` flag controls applicability.

Reset/grandreset execution now consumes the respective table through the supported contract in
[RESET.md](RESET.md): Enable/syntax, unique matching rule, active VIP tier,
minimum level, formulas0..4/7, pricing, point/credit rewards, optional base-stat
reset, empty-inventory prerequisites and clearInventory modes0/1/2. Mode1 clears
worn slots0..11; mode2 clears all76 slots. Item validation and serial reservations
remain enforced (RESET.md). Ambiguous matches, formula5/6 and item requirements
refuse before mutation. Optional clearPlayerKills1
clears PK to3/0/0 in the same transaction;0 preserves nullable/signed legacy PK.
The finite maximum
also caps the resulting reset count; this conservative boundary is documented.
Native WORD/SQL limits are enforced before writes. Grandreset also requires and
subtracts exactly the selected tier's requiredResets, preserving any surplus
(owner-confirmed51−50=1). Its formulas use the resulting GrandResets count. Enable
and Syntax are independent for the two commands. No hot reload is implemented.

Event and other text `.dat` configuration tables will likewise move to named JSON
objects when their systems are implemented. Their existing resource formats
remain in place until the consuming feature and its validation are added.

## Combat profile settings

GameServer derives ordinary-equipment combat attributes from Item.json. Source
commonserver.cfg threshold fields use MU_ATTACK_SPEED_TIME_LIMIT=800ms,
MU_MINIMUM_ATTACK_SPEED_TIME=200ms and MU_DEC_TIME_PER_ATTACK_SPEED=5.33.
Integer fields accept1..60000; the decrement accepts0..1000 with up to4 decimal
places and uses float32. Blank/invalid values refuse startup. These configure the
computed speed-hack detection threshold used by active normal PvE/targeted spell
detection. Five GameServer-only settings map commonserver.cfg policy:

| Source field              | .env name                         | DarksTeam default |
| ------------------------- | --------------------------------- | ----------------- |
| IsIgnorePacketHackDetect  | MU_IS_IGNORE_PACKET_HACK_DETECT   | 0                 |
| HackCheckCount            | MU_HACK_CHECK_COUNT               | 3                 |
| SpeedHackPenalty          | MU_SPEED_HACK_PENALTY             | 3                 |
| IsKickDetecHackCountLimit | MU_IS_KICK_DETEC_HACK_COUNT_LIMIT | 0                 |
| DetectedHackKickCount     | MU_DETECTED_HACK_KICK_COUNT       | 15                |

Flags accept0/1; counts/penalty accept integers0..2147483647. Empty, whitespace,
negative, fractional and overflowing values stop startup. Compose explicitly
forwards all five only to GameServer. Edit .env and recreate GameServer; no hot
reload, table or migration is involved. Source spelling Detec is retained.

Ignore1 discards requests while decrementing positive penalties; kick-enable1
closes the socket when the cumulative detection count strictly exceeds the
kick-count limit, independently of ignore. Defaults0/0 impose no attack cooldown.
A zero HackCheckCount detects the first fast interval; penalty0 suppresses no
packets; kick-count0 closes on the first detection if kicking is enabled. Shared
normal/spell counters, source weapon/nonzero-interval rules, existing stricter
safe/view admission and unimplemented handler boundaries: [COMBAT.md](COMBAT.md).

The internal received-damage API and armor wear helpers use the same Item.json
snapshot and source constants. The opt-in monster attack path consumes both;
activation and exact limitations are documented above and in COMBAT.md.

## Durable EXP policy

MU_MAX_LEVEL is also forwarded to DataServer and validated1..400 there. Its
private experience-award API grants at most one level per award, discards surplus
to the old threshold, applies the configured per-class points and refills base
vitals on a level-up. Normal PvE kill awards now call this API; ordinary drops are active separately below. The same32 EXP bits round-trip the legacy signed SQL int and unsigned game
wire representation. Base-source350/current Linux400 range distinction and
compatibility limits are documented in [COMBAT.md](COMBAT.md).

Ordinary HP/mana potions448..454 consume the active config/items/Item.json value
field through source recovery math, with no extra environment toggle. The
source HP15/30/40/50 and MP20/30/40 rates are base mechanics. Plain level0 bag
stacks are supported; other consumables remain inactive. HP FillLife recovery
runs independently of MU_MANA_REGEN_ENABLED, with no additional toggle.
Scope and protocol evidence: COMBAT.md.

## Ground item ownership grace

MU_LOOTING_TIME_SECONDS defaults3, accepts integer0..3600 and is forwarded only
to DataServer. Blank/invalid values refuse startup. Edit .env and recreate
DataServer to change the grace for newly dropped ordinary reserved items;0
removes it. Existing absolute deadlines are preserved. Manually dropped plain potions14/0..10 and
ammo4/7,4/15 are unreserved. The private generated-item award applies the
provided top-hit owner grace to all ordinary item types, including potions/ammo;
ordinary monster production is active under MU_MONSTER_DROPS_ENABLED. The source ordinary two-minute lifetime and300 map
slots are base mechanics. No new JSON table is needed; config/items/Item.json
continues to supply item definitions/geometry independently to both services.
Migration034 is required before service restart. Durable ordinary manual
transfers and ordinary death drops are active; ordinary monster production is active; party exceptions and event/quest overrides remain pending.
Native ground Zen pickup and its private creation path are active (ITEMS.md). Exact item scope, protocol and restart behavior: ITEMS.md.

MU_ZEN_DURATION_SECONDS defaults30 (source ZenDurationTime), accepts integer0..3600
and is explicitly forwarded only to DataServer. Empty/invalid input refuses
startup. Edit .env and recreate DataServer to change newly generated ground Zen
lifetimes;0 permits immediate expiry on a later tick. Apply migration035 before
recreating both services. Native Zen pickup/durable creation and ordinary kill production are active.
MU_ITEM_DROP_PERCENT controls the ordinary item branch; source money/burst
branches remain independent. The source24-bit viewport/full32-bit
pickup distinction, capacity/replay semantics and evidence are in ITEMS.md.

## Ordinary monster-drop activation

MU_MONSTER_DROPS_ENABLED=1 is forwarded only to GameServer and controls ordinary
item/excellent/Zen kill production. It is independent of AI roaming and the
monster-attack opt-in. Change .env and recreate GameServer; no hot reload or
migration is added beyond the existing034/035 ground prerequisites. Item.json
and Monster.json remain the editable named tables at their existing read-only
container mounts; common/excellent pools are derived runtime state.

MU_DEVIL_SQUARE_COMMON_MATERIALS_ENABLED corresponds to the source common-list
DevilSquareEvent eligibility gate; it does not open the event. Eye/key rates
likewise affect common-list construction only. The excellent warehouse pool
keeps its separate source behavior, including eye/key candidates when that gate
is0. Each setting is validated even with drops disabled. Exact event/class scope,
800ms/queue/slow-SQL behavior and native acceptance are in COMBAT.md. Ordinary
monster ground items use top-hit grace even for potions/ammo; manual potion/ammo
drops keep their unreserved rule. Quest/event overrides and box opening remain
pending.

## Targeted spell JSON table

Edit host config/skills/Skill.json and recreate DataServer and GameServer together.
Compose mounts config/skills read-only at /config/skills in both services and sets
internal MU_SKILLS_DIR to that directory. Direct launches may set it explicitly.
No hot reload or new scalar switch is introduced; costs/damage belong in the table.
config:import creates the file only when absent and preserves operator edits.
config:validate and both service startup readers validate the table independently.

The document contains optional bounded _comment and a skills array of1..255 named
objects. IDs are unique0..254 and starter17 is required. Each row has id, name
(1..49 characters, no controls), requiredLevel/range (0..255), damage
(0..1431655765), mana/abilityCost (0..65535), energyRate (0..2147483647), and
classRequirements with wizard/knight/elf/gladiator values0..2. All numeric fields
are integers. Class0 disallows,1 allows base/evolved,2 allows first evolution.
Unknown/missing fields, duplicate IDs and documents above1MiB refuse. Optional
_comment fields do not affect gameplay or the canonical cross-service fingerprint.

Only targeted2/3/4/7/11/17 have active cast handlers, for already-owned Wizard/MG skills.
Damage, mana, abilityCost and classRequirements are active there. Ordinary plain
scrolls15/1,15/2,15/3,15/6,15/10 now teach2/3/4/7/11 atomically through encrypted item-use26.
Their Skill.json requiredLevel/energyRate compute the source Energy requirement;
requiredLevel is not a separate hero-level check. Both skill and Item.json class
rules apply; scroll Item.json strength/agility/level feed item requirements.
Other scrolls/orbs/grades remain inactive. Editing tables does not grant skills
by itself; successful use consumes an owned scroll. No new .env switch or table
is needed. Recreate both services after either table changes; no hot reload.
Range and other rows preserve source data for later handlers; they do not add a
server cast radius. Original client metadata
still controls its input preflight. Existing admission may reject unrepresentable
damage or unsupported profiles even with schema-valid values. See COMBAT.md for
source arithmetic, atomic costs, packet order and remaining scope.

## Experience tables (config/experience)

| File (host path, read-only mount `/config/experience`, `MU_EXPERIENCE_DIR`) | Source                                                                                                                                        | Status                                       |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| config/experience/ExpSystem.json                                            | DTData/ExpSystem.ini: map rectangle (inclusive) `bonusExp`, first match per player                                                            | active for monster experience; default all 0 |
| config/experience/DynamicExpSystem.json                                     | DTData/DynamicExpSystem.txt: level/reset ranges (`null` = the source's -1) and `experience`; `enabled` = Common.ini [DynamicExpSystem] Enable | active when `enabled` is 1; default 0        |

Assumptions (the source is in a closed DLL): a matching dynamic row replaces `MU_EXPERIENCE_RATE`; the map bonus and the
VIP bonus (`MU_VIP_BONUS_EXP`) are added to the resulting rate; the player's own position, level and resets at kill time
decide (resets are read at entry; a reset closes the session). The monster's money keeps the dynamic/base rate without
bonuses. Tested through the table logic only, not with a real client.

## Marry, /gmove and /moveall

| Setting                                                                                                                                                                 | Default                                                             | Status                                                             |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------ |
| MU_MARRY_COMMAND_ENABLED / _MIN_LEVEL / _PRICE / _MAP / _HUSBAND_X / _HUSBAND_Y / _WIFE_X / _WIFE_Y / _REQUIRE_HEART / _ONLY_FOR_VIPS / _SYNTAX, MU_MARRY_ACCEPT_SYNTAX | 1 / 100 / 10000 / 2 / 209 / 16 / 210 / 16 / 1 / 0 / /marry, /accept | active: /marry and /accept                                         |
| MU_MOVEALL_COMMAND_ENABLED / _SYNTAX, MU_GMOVE_COMMAND_ENABLED / _SYNTAX                                                                                                | 1 / /moveall, 1 / /gmove                                            | active; needs a `moveall` = 1 row in config/commands/GMSystem.json |

/marry `<name>` checks level, zen, marital status, gender, Heart of Love, partner zen/level and both players' spots
(Messages.ini MSG40..MSG77), the partner then has 10 s for /accept; the DataServer debits both players and sets
Character.IsMarried/MarryName in one fenced transaction. Not implemented: /divorce, /marrystatus, /tracemarry,
/getmarry, AllowOnlineMarry, AllowTraceMarry, BlockedTraceMaps, TraceCooldown. Assumptions (closed DLL): Elves are the
wife and every other class the husband; the Heart of Love is item 14/11 level 3 and is only checked, not consumed;
both players pay the price. /gmove and /moveall skip dead or travelling players and apply no event-map rules; /gmove
uses the `moveall` GMSystem permission (the table has no separate column). The accept command is `/accept` as in
Commands.ini [MarryCommand] AcceptSyntax.

## /charinfo

MU_CHARINFO_COMMAND_ENABLED / _SHOW_RESETS / _SHOW_GRAND_RESETS / _SHOW_MARRY / _SHOW_VIP_STATUS / _SYNTAX (1 / 1 / 1 / 1 / 1 / /charinfo): active; shows
the entry-time resets, grand resets, spouse and VIP expiry of the caller (MSG237..MSG243).

## /divorce, /marrystatus, /tracemarry

MU_MARRY_COMMAND_ALLOW_ONLINE_MARRY / _ALLOW_TRACE_MARRY / _BLOCKED_TRACE_MAPS / _TRACE_COOLDOWN (1 / 1 / empty / 5 s), MU_MARRY_DIVORCE_SYNTAX / _STATUS_SYNTAX /
_TRACE_SYNTAX (/divorce, /marrystatus, /tracemarry): active. /divorce clears IsMarried/MarryName on both rows in one DataServer transaction (the spouse
may be offline); /marrystatus shows the spouse and whether they are online; /tracemarry warps next to the online spouse after the cooldown, refused in
blocked maps (MSG316). Not implemented: /getmarry (no source semantics), the trace level check (MSG50/319) and the event-map refusal (MSG48/49).
A refused status (AllowOnlineMarry = 0) uses MSG114 (assumption).

## /banchar, /unbanchar

MU_BANCHAR_COMMAND_ENABLED / _SYNTAX, MU_UNBANCHAR_COMMAND_ENABLED / _SYNTAX (1 / /banchar, 1 / /unbanchar): active for Game Masters with the banchar / unbanchar
column in config/commands/GMSystem.json; the blocked bit (Character.CtlCode & 1) is set or cleared durably and an online target is disconnected.

## /exit

MU_EXIT_COMMAND_ENABLED / _TYPE / _ONLY_FOR_VIPS / _SYNTAX (1 / 0 / 0 / /exit): active. TYPE 0 closes the connection after 5 seconds (the state is saved by the
normal connection close), 1 at once; refused with MSG84 while dead, travelling or inside an NPC window (assumption: the source conditions are in the DLL).

## Entry notices

MU_CONNECT_NOTICE (empty = none), MU_GM_NOTICE_ENABLED (1): active. Every entering player sees the connect notice and, while MU_VIP_ENABLED is 1 and no VIP is
active, the /buyvip hint (MSG236); a Game Master with a GMSystem.json row sees the row's expiry (MSG262, day.month.year), an expired row shows MSG311, and a Game
Master's entry is announced to everyone (MSG260) while MU_GM_NOTICE_ENABLED is 1. The original ConnectNotice default (a DarksTeam advertisement) is not shipped.

## MU_MAX_ONLINE

MU_MAX_ONLINE (100; 0 = unlimited): active. Counts logged-in GameServer connections; the next login gets the client's server-full reply (result 4) before the AuthServer is asked.
The ini default of 100 is below the M8 200-300 player load requirement, so raise it for load tests.

## News system (config/messages/NewsSystem.json)

Host path config/messages/NewsSystem.json (read-only mount `/config/messages`, MU_MESSAGES_DIR): `enabled` (0), `repeatMinutes` (30), `sections[].lines[]`. Active: every
repeatMinutes the next section's lines are shown to all players as notices; the section rotation is an assumption. Shipped disabled because the original lines advertise DarksTeam.

## MU_MAX_ZEN_IN_VAULT

MU_MAX_ZEN_IN_VAULT (100000000, 1..2000000000): active in DataServer and GameServer. It is the most Zen a vault holds and the most one vault transfer moves (the source uses one
constant for both). The trade-window Zen limit is a separate constant and is unchanged.

## AllowKillersToMove / AllowKillersToUseShops

MU_ALLOW_KILLERS_TO_MOVE / MU_ALLOW_KILLERS_TO_USE_SHOPS (0 / 0): active. With 0 a murderer (PK level 6 or more, the level the existing /move check used) is refused by /move (MSG201 instead of the
generic MSG194) and /tracemarry, and `World.merchant` (source: PK level above 4) refuses it for NPC shops and the vault (the flag lifts that). Covered by a unit test of the merchant gate.

## ZenDropSystem (config/monsters/ZenDropSystem.json)

Host path config/monsters/ZenDropSystem.json (read-only mount `/config/monsters`, MU_MONSTERS_DIR): rows with `minZen`, `maxZen`, `dropMap`, `exceptMap`, `monster`, `minLevel`, `maxLevel`, `rate`
(null = the source's -1; `monster` is the definition number; levels are the monster level; rate is out of 1000). Active for ordinary monster kills: each matching row rolls independently
(assumption) and drops a uniform amount between minZen and maxZen as an extra Zen pile at the monster, through the same delayed, fenced ground award as other drops. The shipped file keeps the
one original row. Unit tested; no live kill test of an extra pile.

## Character.ini per-class stat limits

Host path config/commands/CharacterStatLimits.json (read-only mount `/config/commands`, MU_COMMANDS_DIR, DataServer): one row per class code (0, 1, 16, 17, 32, 33, 48) with `Strength`, `Dexterity`,
`Vitality`, `Energy`. Active for point allocation and /addstr, /addagi, /addvit, /addene: the cap of a stat is the class row bounded by MU_MAX_STAT (a class without a row uses MU_MAX_STAT).
The shipped rows keep the original 32767. The 'limit' of a stat_limit refusal is that cap. Unit tested; no live client test.

## Potion percents and usage delay (Common.ini [Heal] / [Mana])

MU_POTION_APPLE_PERCENT / _SMALL_LIFE_PERCENT / _MEDIUM_LIFE_PERCENT / _LARGE_LIFE_PERCENT (15 / 30 / 40 / 50), MU_POTION_SMALL_MANA_PERCENT / _MEDIUM_MANA_PERCENT / _LARGE_MANA_PERCENT
(20 / 30 / 40) and MU_POTION_HEAL_DELAY_MS / MU_POTION_MANA_DELAY_MS (150 / 150, 0 = none): active in DataServer and GameServer (same variables). The defaults for the percents are the 97d source
values that the bit-exact potion tests were built from; DarksTeam's Common.ini ships apple 10, small 20, medium 30, large 40 (set those to match it). A potion used inside the delay is refused
with MSG277 / MSG278 (remaining milliseconds) and consumes nothing; the delay is tracked per connection and kind.

## Mana Shield formula (Common.ini [ManaShield])

MU_MANA_SHIELD_AGILITY_DIVISOR / _ENERGY_DIVISOR / _START_SECONDS / _DURATION_DIVISOR / _MAX_PERCENT (50 / 200 / 60 / 40 / 100): active for the Wizard Mana Shield. The ini names
(AgilityPercent, EnergyPercent, StartTime, DurationPointsPerSecond, MaximumPercentage) match the source's constants 200, 60 and 40, so they are read as the divisors of the source formula
(assumption); the 50 for Dexterity is the source value while DarksTeam's ini ships 80.

MU_EXCELLENT_DROP_MIN_OPTIONS / MU_EXCELLENT_DROP_MAX_OPTIONS (0 / 0): active for excellent monster drops. 0/0 keeps the source NewOptionRand; otherwise the count of distinct option bits is uniform in [min, max] (1-6, min <= max). DarksTeam's ini ships 1/2 but that is not the default, to keep the source roll.

MU_ANTI_AFK_ENABLED / _CHECK_MINUTES / _APPLY_TO_VIPS / _MAX_WARNINGS / _SHOW_WARNINGS / _ACTION (0 / 1 / 1 / 3 / 1 / 0): active Anti-AFK (Common.ini [AntiAfk]), disabled by default. Assumptions (the original AFK source is not available): "AFK" = the connection sent no in-game packet (the keep-alive does not count) since the previous check; AfkSafeZones.json rows (map, x1, y1, x2, y2) are areas where AFK is allowed and are never checked; the shipped file is the DarksTeam table, which covers maps 0-11 completely, so enabling the feature has no effect until an operator narrows or empties the rows (edit config/commands/AfkSafeZones.json, read-only mount, recreate GameServer). A check that finds input or a safe zone clears the warnings; MSG312+313 per warning, MSG314 + warp to Lorencia (a walkable town cell) or MSG315 + disconnect at MAX_WARNINGS.

config/commands/CalCharacter.json (DTData/CalCharacter.ini; read-only mount /config/commands, recreate GameServer to apply): one row per class (Wizard, Knight, Elf, Gladiator, applying to the whole class line) with named integer divisors 1..1000. The shipped values are the 97d source constants; DarksTeam's ini differs only in the Wizard and Gladiator blocking divisor (4 instead of 3) - set it to take the DarksTeam value. Activation: attackSpeedAgi, magicSpeedAgi, blockingAgi, defenseAgi, damage and bowDamage active (damage = the class stat without a bow: Strength, or Strength+Agility for the Elf line; bowDamage = Agility with a bow; the DarksTeam Elf_Bow_* and Elf_No_Bow_* rows map to the Elf row's bowDamage and damage); magicMinEne and magicMaxEne are active (Energy divisors of the minimum and maximum magic damage). Every field is applied.

config/monsters/ItemDropRate.json (DTData/ItemDropRate.txt; read-only mount /config/monsters, recreate GameServer to apply): 65 DarksTeam rows as named fields (group, index, minLevel, maxLevel, skill, luck, add, excellent 0/1/63, minMonsterLevel, maxMonsterLevel, dropMap, exceptMap, monster, rate out of 1000; null = the source's -1). Active: every matching row of a killed monster rolls its own rate/1000 chance, independently of the ordinary drop and of the other rows (assumption), and drops one extra item pile at the monster. Level is uniform in [minLevel, maxLevel]; "add" gives +4/+8/+12 with equal chance (assumption); excellent 1 uses the random excellent roll (MU_EXCELLENT_DROP_*_OPTIONS), 63 sets every option; the durability is the source ItemGetDurability. The start-up fails if a row names an item missing from config/items. The Box of Kundun monster (43) gets no extra items.

MU_EVENT_MANAGER_ENABLED (0) / MU_HAPPY_HOUR_ENABLED / _DURATION / _BONUS_EXP / _BONUS_DROP (1 / 60 / 400 / 10) with config/events/EventManager.json (DTData/EventManager.dat as named fields; read-only mount /config/events, recreate GameServer to apply): active Happy Hour (event 0). The manager checks the local clock (container TZ) every second; a row whose day of month, week day (1 = Monday .. 7 = Sunday, an assumption), month, year, hour and minute match starts the event for DURATION minutes (a running event is not extended). While it runs BONUS_EXP is added to every player's experience rate and BONUS_DROP to the item drop percent (assumption: both are additive like the VIP and map bonuses); MSG297/298 announce the start with the resulting rate and drop percent and MSG299 the end. The "starting in N minute(s)" pre-announcements (MSG296) are not sent: their lead time is not known. Events 2-4 (Sky Event, Lucky Jewels, Lucky Mixes) are parsed but not implemented. DarksTeam ships the manager enabled; the default here is off.

MU_PARTY_BONUS_ENABLED / _DURATION / _EXP_PERCENT (1 / 30 / 10): active Party Bonus (event 1 of EventManager.json, needs MU_EVENT_MANAGER_ENABLED=1). While it runs EXP_PERCENT is added to the experience rate of each player who is in a party (assumption: additive to the rate like the VIP bonus, applied per member also in the shared party experience); MSG301/302 announce it and MSG303 ends it (MSG300 "starting in N minute(s)" is not sent).

## NPC buffers (config/commands/NPCBuffers.json)

Host path config/commands/NPCBuffers.json (DTData/NPCBuffers.dat as 48 named rows; read-only mount `/config/commands`, MU_COMMANDS_DIR, recreate GameServer to apply): `npc` (monster definition), `type`
(1 Swell of Life, 2 Mana Shield, 3 Elf Orb of Defense, 4 Elf Orb of Damage), `map`, `x`, `y`, `direction`, `price` (Zen), `vipOnly`, `minLevel`/`maxLevel`, `minResets`/`maxResets`,
`minGrandResets`/`maxGrandResets` (0 = no limit for max*) and `message`. Activation: every row is spawned as an NPC in the viewport (merchant ids continue after the shop/vault NPCs; a cell shared with
another NPC refuses start-up). The `message` greeting is loaded and validated but not displayed (the original display rule is unknown). An empty `rows` array disables the feature.

Talking to a buffer NPC (C3/30, within the usual 5 cells): the conditions are checked in the order VIP (MSG244), level (245/246), resets (247/248), grand resets (249/250) - the order is an assumption -
then an already-running effect is refused (MSG252/254/256/258) without a charge, then `price` Zen is debited in the DataServer's fenced command charge (MSG251 when short; the minimum gates are re-checked
there) and the effect is applied with MSG253/255/257/259. Active type: 2 Mana Shield (the Wizard formula and MU_MANA_SHIELD_* settings with the player's own Dexterity/Energy; assumption: the NPC buff is
the self-cast of the skill). Types 3 and 4 (Elf Orb of Defense/Damage; the NPC rows 'Greater Defense/Damage' share them) give the skill 27/28 value at skill level 0 with the player's own Energy and the same Wizard/Knight class adjustment for 60 seconds (assumption: same duration as the skill, level 0 because the NPC has no skill level). Type 1 (Swell of Life) is refused silently without a charge: it needs a transient maximum-Life bonus that DataServer potion/heal/rest calculations do not share with the GameServer yet, and the [SwellOfLife] formula is not documented. Live tested with a native client (refusals, payment, repeat, poor player).

## DecreaseElfArrows (Common.ini [Other])

MU_DECREASE_ELF_ARROWS (1): GameServer. 1 is the source behavior (every Elf bow/crossbow attack, including a miss, spends one arrow through the fenced durable cost); 0 skips that cost, so the
arrows stay in the quiver but are still required to shoot (assumption: DarksTeam's 0 does not lift the requirement). Unit tested at the attack level with the durable cost counted.

## /drop (Commands.ini [DropCommand], GM)

MU_DROP_COMMAND_ENABLED / _SYNTAX (1 / /drop): `/drop GROUP ID LEVEL SKILL LUCK ADD EXC` (MSG153-157). Only a Game Master (CtlCode 8 or a GMSystem.json row) whose row has `drop` = 1 may use it; others get MSG154/MSG157.
The item (group 0..15, id 0..31, level 0..15, skill/luck 0/1, add 0..7, excellent bits 0..63; unknown items or out-of-range numbers answer the MSG155 usage) is created through the normal serial
ground-award path at the Game Master's feet with no looting owner, and MSG156 confirms. Assumptions: ADD is the item option level (+4 per step, 0..7); the usual Convert rules still drop flags the item cannot
carry; the durability is the monster drop's base durability. The highest monster slot (4799) is the durable reward source of these drops (a world with a monster in that slot refuses the command).

## Gate level notice (MSG319)

No setting. When a gate request is refused because the destination gate's level requirement is higher than the player's level (Magic Gladiators use two thirds), the player now also gets MSG319 "You must be
at least level %d to teleport there." with that level before the usual refusal reply. Assumption: DarksTeam sends MSG319 for the destination gate level of C3/1C gate requests (the text names no other
trigger); the other refusals stay silent as in the base source. Unit tested.

## Vault-open refusal (MSG122)

No setting. A command that needs a free window (/vault N, /reset, /grandreset, /addstr.., /pkclear, /resetskills, /clearinventory, /move, /marry, /divorce) typed while the vault window is open now answers
MSG122 "Close your vault first."; with another NPC window open the previous "Close your NPC window first." stays. Assumption: MSG122 (listed between the /vault usage and the "opened vault" texts)
is this refusal. Covered by the updated reset, grand reset, add-stat, PK clear and vault-select tests.

## /move Uniria refusal (MSG200)

No setting. /move to Icarus while riding Uniria now answers MSG200 "You cannot move there while riding uniria." (it was MSG197); Atlans keeps MSG197 "riding" for Uniria and Dinorant. Assumption: MSG200's
wording is specific to Uniria, and Icarus is the only map that refuses Uniria alone. Unit tested.

## Non-VIP entry notice (MSG235)

No setting (it follows MU_VIP_ENABLED like the hint). A non-VIP player entering the game while the VIP system is enabled now gets MSG235 "You are currently not a vip member." followed by the existing
MSG236 "- Use /buyvip ...". Assumption: MSG235 and MSG236 are consecutive lines of one notice (the hyphen continues the first). An expired VIP keeps MSG263 only. Covered by the entry-notice live test.

## Reset credits notice (MSG318)

No setting. After a successful /reset or /grandreset whose rule gives `bonusCredits`, the player gets MSG318 "%d credits has been added to your account." with the credits that reset added (DataServer reply
field `creditsAdded`, the difference of the account balance; the notice follows the success text and precedes the return to character selection). Assumption: MSG318 is that notice; no other source of
credits (Sky Event, quests) exists yet. Covered by the DataServer reset test and the native /rebirth live test.

## /setlevel and /setzen (Commands.ini, GM)

MU_SETLEVEL_COMMAND_ENABLED / _SYNTAX and MU_SETZEN_COMMAND_ENABLED / _SYNTAX (1 / /setlevel, 1 / /setzen): `/setlevel <name> <level>` (1..400) and `/setzen <name> <zen>` (0..2000000000), as the owner described.
Only a Game Master (CtlCode 8 or a GMSystem.json row) whose row has setlevel / setzen = 1. DarksTeam Messages.ini has no texts for these two commands, so the notices are plain English. The change is a durable
DataServer write (name may be offline). /setlevel also sets Experience to the start of that level; stats, free points and vitals stay as they are (assumption). An online target is disconnected after the
write and re-enters with the stored values (assumption: its live copy is not edited). Live tested with a native client.

## /evo (Commands.ini [EvoCommand])

MU_EVO_COMMAND_ENABLED / _MIN_LEVEL / _PRICE / _ONLY_FOR_GM / _ONLY_FOR_VIPS / _MIN_RESETS / _REQUIRED_CREDITS / _SYNTAX (1 / 150 / 100000 / 0 / 0 / 0 / 0 / /evo, the DarksTeam values). As described by the owner,
`/evo` changes the class to its second form for the fee: Dark Wizard 0 -> Soul Master 1, Dark Knight 16 -> Blade Knight 17, Fairy Elf 32 -> Muse Elf 33, in one fenced DataServer transaction with the
Zen debit. Messages MSG184-192: disabled, level, Zen, GM only, resets, credits, MSG190 for Magic Gladiators (no second class), MSG191 for an already evolved class, MSG192 on success. Assumptions: only the
Class changes (stats, skills and quest bytes are kept), and the player is returned to character selection like after a reset so the client reloads the new class. Live tested with a native client.

## /reload (Commands.ini [ReloadCommand], GM)

MU_RELOAD_COMMAND_ENABLED / _SYNTAX (1 / /reload): `/reload 1` (or `monsters`), `/reload 2` (`shops`), `/reload 3` (`tables`); no argument prints MSG179/180. Game Masters with the `reload` permission only
(MSG177/178/183). Every file is read and validated first; an invalid file leaves the running state unchanged and the player is told so.

- 1 Monsters (MSG181): Monster.json and Spawns.json are read again and the whole population is replaced by fresh monsters (full life, spawn position); viewers get the delete packets and see the new ones. Assumption:
  a reload resets all monsters. Not reloaded: NPC shop/vault spawns, and the kill-reward lists built at start-up (restart for those).
- 2 Shops (MSG182): DataServer re-reads shop0..12.json (config/shops); stock sold afterwards is the new one.
- 3 Tables (addition, English text): config/monsters ItemDropRate.json and ZenDropSystem.json and config/experience tables.
  Not reloadable without a restart: every `.env` setting, the other JSON tables (gates, moves, GM list, resets, NPC buffers, events) and item/skill definitions. Live tested for permissions, monsters (object replaced, life
  restored), shops (reply) and tables (hook); no test shows changed shop stock.
