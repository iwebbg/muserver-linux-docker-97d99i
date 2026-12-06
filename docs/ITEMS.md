# Item/inventory compatibility

Read-only DarksTeam sources: Data/lang/kor/item(Kor).txt and shop0..12.txt.
The parser follows zzzitem.cpp OpenItemScript: six numeric prefix columns, quoted
name and group-specific fields. All13 shops use eight columns, including excellent.
Current files contain326 definitions; the client's item.bmd has377. All326 server
definitions exist in the client. A dimension mismatch remains at definition389
(12/5, Satan Wings2); changing reference files is outside this repository's scope.

The bounded items task checks real files, validates the eighth shop field and
compares dimensions with the actual client resource reader. Item definitions now use operator-owned JSON as described below; no original
binary or account is imported into Git.

The original Windows reference is /home/zdev/Downloads/DarksTeam 97d99i Client.
Its Data/Local/item.bmd contains377 entries and is byte-identical to the web
client's corresponding resource (32772 bytes, SHA256
9f8f00eb20a04c176a263f4cc6587ec70b47e1747329c1fba0e35a99557d975e).
The items task independently compares the server catalog against that Windows
table: all326 definitions exist and389 is the only footprint conflict. Thus the
conflict is also present against original Windows data; it is not evidence of a
web-client parser divergence. Data/Item/item.bmd is a different28160-byte resource
and must not be fed to the Local item-table decoder. This audit validates data,
not execution of main.exe or DarksTeam server formulas. The web client is under
development; missing features there do not restrict the server roadmap.

Inventory persistence uses the existing Character.Inventory bytea,76 slots of10
bytes. Private migration027 adds a per-selection revision and one bounded cached
operation receipt to mu_runtime.session_leases. No public identifiers change.
The lease/account/status/character are locked in the existing order; an operation
checks the selected generation, source wire bytes, revision and complete grid,
then commits before the GameServer sends item mutation receipts. Same-ID retries return the
committed outcome; stale revisions/epochs or changed payloads cannot replay it.
A lost HTTP response is retried once with the same operation ID. Position saves
write only position columns and cannot overwrite inventory. Every moved byte,
including serial/reserved bytes, is preserved; no item is minted by this API.

Implemented: empty-destination bag moves, including overlap with the moved item's
old footprint; ordinary worn0..6 equip/unequip with slot/class/evolution/stat and
two-hand checks from zzzitem.cpp/UserInventory.cpp. The client sends encrypted
C3/24; replies use9-byte24 and nearby players receive9-byte25 gear updates.
The first slice refuses skill-bearing or excellent worn gear and worn7..11 until
all their server effects exist. Bonus gear can still move within the bag. Plain bag-to-bag potion merges are implemented below.
Swaps, stack splitting, repair/use/drop and trade remain future work.
Base vault item transfers are implemented below.
Inventories containing389 are not mutated while its footprint mismatch remains.
Unknown definitions, overlapping/out-of-bounds grids or duplicate valid serials
are refused. Migration028 reserves minted/imported serials; migration031 tracks their global
locations and rejects committed duplicates. Existing clones stop migration
without automatic repair. See the location tracking section below.

The inventory task checks row-lock races, same-ID replay, stale epoch/revision,
post-write SQL-trigger failure rollback, raw-byte conservation and a lost reply
AFTER commit. The real NativeSession then moves/equips/unequips over TCP+HTTP,
a peer receives gear changes, a denied stat check preserves the connection, and
reconnect reads the committed items. Fixtures seed only temporary databases.

Requirement arithmetic deliberately follows the supplied C++ server source,
including integer division before the x3 base multiplier and +4 Strength per
additional-option unit. The client's display calculation truncates later and
uses +5 per unit; e.g. Skull Staff+0 displays27 Strength while the C++ rule is26.
This is a confirmed server-source/client-display difference, not proven parity
with the upgraded DarksTeam binary. A joint compatibility decision remains open;
client tooltip numbers are not used to authorize a server transaction.

Commerce first slice: real Lorencia Potion Girl (definition253) at(127,86),
MonsterSetBase.txt section0; user.cpp gObjSetMonster maps her to shop5. GameServer
sends native C2/13 NPC viewport records, checks same map, distance<=5 on each axis,
PkLevel<=4, a live conversation and60-second expiry before accepting C3/32 or33.
Close31, disconnect and a new character selection cannot retain an open interface.
Potion Girl, Blacksmith, Noria Craftsman and Lorencia Pasi are active; other
shops/NPCs await their implemented behavior.

DataServer offers shop5's14 plain potions and four additional+4 armor entries. It
packs the full source list with CShop::InsertItem's8x15 row-major algorithm before
filtering unsupported stock, preserving source stock origins. Purchase/sale of
plain14/0..8 items uses CItem::Value from common/zzzitem.cpp: truncate(Value²*10/12),
multiply by quantity (durability byte), divide by3 for a sale, then independently
round each amount down to100 for>=1000 or10 for>=100. Price parity is checked
against the client display function using original Windows Local/item.bmd for
all8 available potion definitions and quantities1/3/20/255. This proves only that
slice, not general equipment/excellent pricing or upgraded binary execution.

Buys first search plain, positive-quantity bag stacks in ascending slot order,
following UserInventory.cpp gObjSearchItem and ProtocolNpc.cpp CGBuyRequestRecv:
the WHOLE purchase must fit into one same-definition stack with total<=3. Only
the destination quantity byte changes; opaque item bytes are preserved. There is
no partial distribution across stacks. If none fits, the full purchased batch is
inserted in a free bag cell; the configured20-unit DarksTeam batches remain20,
not normalized/split to3. Matching flagged/option-bearing potions remains refused
by this plain-potion scope. A full grid can still accept a fitting whole merge;
otherwise no space/insufficient balance/unsupported stock refuses without a debit. Sales remove the entire plain potion entry and credit final Zen,
capped at2,000,000,000 per supplied user.h gObjMoneyAddCapped. Serialized ordinary equipment is minted only through the migration028 allocator. Character.Inventory and Money, the shared inventory revision and the
bounded idempotency receipt commit in one Knex transaction. The digest includes
operation kind; retries also check current inventory and money. No legacy table/column identifiers change; migration028 adds private serial state and the compatibility function. The authenticated internal stock
and commerce APIs trust GameServer for NPC proximity/conversation admission;
DataServer independently fences the account/selection/revision and computes all
prices/placement from its own catalog. Client prices or destinations are ignored.

The commerce task checks exact packet bytes, original terrain/spawn admission,
price parity, full bags, unsupported gear, Zen cap, SQL-trigger rollback,
concurrent requests, stale selections, cross-operation receipt reuse and the
actual encrypted NativeSession flow. A lost HTTP reply after purchase commit is
retried with the same UUID; reconnect retains the resulting items and balance.

Merged purchases share the same transaction/revision/replay receipt as ordinary
buys. GameServer emits quantity2a(flag0), final balance22FE, then purchase32/FF:
FF denotes no NEW item and does not mean the transaction failed. SQL rollback,
concurrent replay and lost post-commit HTTP response tests include this path;
NativeSession reconnect verifies the merged quantity and balance. This uses supplied server-source behavior, not a
claim that the customized Windows GameServer binary was executed.

Equipment slice: Lorencia Blacksmith (definition251, shop0) at(116,141) offers
16 source entries: five Leather+9/Luck armor pieces, seven swords and four
shields. Source slots are preserved; skill orbs remain omitted. Plain/skill/luck
equipment groups0..11 at levels0..11 uses CItem::Value and ItemGetDurability.
Plain level0 ammo now uses the separate pricing rule below. Additional1..4 and all six
excellent bits now have source-derived trade prices; additional5..7 are refused. For all16 offered entries, buy/sell values match the original Windows
metadata-backed display at full/half/zero durability. Rectangular bag placement
checks the whole footprint. This does not claim parity for unoffered custom gear.

CItem::Convert normalizes a shop's skill request by item/class membership. Short
Sword1, Rapier2, Round Shield192 and Horn Shield193 lose the requested skill bit;
Scimitar4/Falchion7 use21, Blade5 uses22, Gladius6/Legendary Sword11 use20, and
Buckler196/Skull Shield198 use18 (Include/public.h). The same constructor maps
other reviewed weapons to19/23 and bows to24. Only new shop stock is normalized:
selling an already stored item with an impossible skill flag refuses rather than
rewriting its bytes. Prices apply the one-hand80% factor for groups0..6, then
add150% for a valid skill (250% total), then luck25%, then sale wear/rounding.
Skill/excellent worn gear remains refused until server effects/cast eligibility
exist. Purchase or possession is not a grant of a learned or usable skill.

DataServer allocates the serial only after successful placement/funds checks,
inside the existing Knex item/money/receipt transaction. Legacy bytes3..6 are
UInt32BE, matching the website's ItemCodec97d99i pack('CCCNC*'); bytes8/9 start0.
A lost HTTP reply replays the committed blob/serial without allocating again.
Sales leave reservations in the ledger. Migration031 indexes durable locations
and reserves newly imported valid serials on ordinary SQL INSERT/UPDATE. Its
deferred unique constraint rejects clones at commit. All creators must still
share the allocator; privileged trigger bypass is outside these guarantees.

The equipment task covers original price/durability parity, allocator concurrency,
permanent reservations after sale, transaction rollback, initial import of all
vault columns and inventory, retained public schema, unknown encoding refusal,
old counter high-water and exhaustion without wrap. Actual NativeSession buys
Leather+9/Luck, Scimitar+9/Skill/Luck and normalized Short Sword through Blacksmith
after a dropped post-commit response, moves complete10-byte records, reconnects
and sells them. The browser-equipment task uses physical Blacksmith/stock clicks,
checks the actual price tooltip, buys Scimitar+9/Skill/Luck, accepts the native
valuable-sale dialog and checks committed Inventory/Money plus the retained
serial reservation. Buildb78f496da900d162 completed without page errors;
.local/equipment-browser/ contains report.json, lorencia.png and sale-confirmation.png.
The web/Windows reference files were not edited; main.exe was not executed.

Additional/excellent trade slice follows CItem::Value/Convert and
DSProtocol.cpp vault/inventory decoding: additional=(flags&3)+((byte7&64)>>4),
excellent=byte7&63; definition-high128 is separate. Excellent adds25 price levels
and15 max durability. Additional adds60/140/280/560% after skill then luck;
each excellent bit doubles the resulting gold. Durability uses only the low6
excellent bits: additional+16 alone does not gain15 durability. uint32 overflow
refuses instead of wrapping a price. Serial/money/receipt remain one transaction.
Excellent/skill worn effects are still refused; normal additional equip rules
are unchanged, and combat remains pending. Neither trade nor possession grants
implemented combat bonuses.

The original7-column Shop.cpp has no excellent argument. Until the upgraded
loader's excellent default is verified, an excellent8-column shop record must
set an explicit nonzero durability within the verified maximum; zero/default
excellent rows are not offered. No excellent stock is added to reference files.
Tests use an explicit53-durability Scimitar+9/Skill/Luck/+16/all6 excellent bits
only in a temporary catalog/database. It survives same-ID retries, byte-exact
bag moves and reconnect; failed sale SQL rolls back all money/items/receipts.

Price precision is an OPEN compatibility difference, as with stat requirements:
the supplied C++ fractions14/10,28/10,56/10 differ from the client's original
float32 constants1.4f,2.8f,5.6f. Server authorization follows the literal C++
formula. A four-item matrix (Scimitar, Buckler, Pad Helm, Dark Phoenix Armor),
three levels, additional0..4, all64 excellent masks and three wear states covers
11520 comparisons. It records57 distinct buy configurations and95 sale states
with100-Zen display differences. Regression example: Scimitar+9/Skill/Luck,
additional2/excellent63/full durability costs135029700 on server versus135029600
in the reference client display; source sale45009900 versus display45009800.
All real currently offered stock retains matching buy/full-wear sale prices.
This is not verified execution/parity of the customized Windows GameServer.

Chromium build05d53346a3b4031a completed real Potion Girl/stock clicks, matched
the actual price tooltip, bought and sold the original Dark Phoenix Armor+4
entry and checked PostgreSQL money/items/retained serial, with no page errors.
Artifacts: .local/options-browser/report.json, purchased.png and lorencia.png.
The browser acceptance is additional armor; excellent acceptance is NativeSession
plus isolated PostgreSQL, not a claim about a browser excellent tooltip.

## Noria Craftsman and ammo commerce

user.cpp gObjSetMonster maps NPC243 to shop9. MonsterSetBase.txt places Craftsman
on map3 at(195,124), direction2. Its17 admitted entries retain source anchors:
five Silk armor pieces, nine bows/crossbows, Fairy Shield, arrows143 and bolts135.
The existing equipment rules price/serialize the15 gear entries. Orbs remain
omitted until their use/skill effects are implemented. The current web client's
ordinaryNpcShop guard excludes243, so this is native TCP acceptance; no browser
Craftsman interaction or Windows executable execution is claimed.

zzzitem.cpp CItem::Value prices arrows/bolts by quantity/255, starting at70/100
for level0. Values use float32 quantity division, then truncate; sell starts at
one third and applies the source60% wear discount before normal rounding.
The client display exempts ammo from sale wear:127 arrows buy34/sell8 on the
server, display sale11. Full stacks match70/23 and100/33. This records a source
versus client difference, not a reason to silently change authorization prices.
Only plain level0,1..255 quantity, nonserialized1x1 ammo with source durability255
and no fixed-price override is admitted. Upgraded/modified ammo stays refused.

ProtocolNpc.cpp CGItemBuyRequest only auto-merges potions14/0..8: every ammo
purchase needs its own free bag cell, even if a partial stack exists. It uses
ordinary32 plus22FE; full bags refuse without debit. Sale removes the whole
bag stack and returns33 with final money. Source-worn ammo prices are accepted
by the supported ordinary shops0/5/9. Purchase/sale retains027 revision/replay
and SQL transactions; ammo never allocates a serial. The ammo-commerce task
checks all510 positive quantity prices, full-stock Windows metadata parity,
flags, full bags, preserved bytes, rollback/races/replay and actual encrypted
Craftsman requests with lost commit replies. NativeSession reconnect loads the
committed items/money; public packet codecs verify30/31/32/33 without pretending
that unsupported UI actions ran. Reference files are unchanged.

## Bag potion/ammo merges

C3/24 bag-to-bag moves merge matching plain level0 potion definitions448..456
(14/0..8), up to target quantity3; bolts135 (4/7) and arrows143 (4/15) cap at255.
UserInventory.cpp gObjInventoryMoveItem explicitly selects these two limits.
Both items must have positive quantities, no options, a1x1 catalog footprint
and no serial requirement. Transfer the maximum
that fits; preserve a partial source or clear all10 source bytes when consumed.
Surviving items retain every other byte. Full targets, other item types, modified
potions/ammo, worn stacks, swaps and stack splitting are not supported by this
path. Money and the serial ledger are unchanged. Shop purchases keep their separate
whole-batch placement rule.

The same row locks, revision and retry receipt protect both stack updates.
Partial merges commit despite a24/FF receipt, followed by source and target2a;
full merges send source28,24 echoing original source item4, then target2a.
See PROTOCOL.md for source-derived vectors. The inventory-stacks task checks
108 source/target quantity combinations across potions/bolts/arrows, opaque
bytes, mismatches/full targets, SQL rollback,
concurrent requests and lost post-commit replies. Actual encrypted NativeSession
requests verify both packet sequences and durable reconnect, then a normal move.
The current web client's placement preflight refuses occupied destinations, so
these TCP tests use its real encoder/socket directly. Browser drag/drop merging
is not accepted yet; reference client files remain unchanged.

## Starter equipment

New characters use the supplied WZ_CreateCharacter.sql DefaultClassType entries:
Wizard none; Knight Small Axe(slot0,dur18); Elf Arrows(slot0,qty255) and Short
Bow(slot1,dur20); MG Short Sword(slot0,dur22) and Round Shield(slot1,dur22).
These are base-source SQL defaults, checked against current DarksTeam catalog
serial metadata; customized Windows DB backup defaults are not inferred.
Equipment serial0 placeholders are replaced using028; each item gets its own
reservation in the same transaction as Character insertion and roster assignment.
All other bytes, including theFFFF reserved tail, are preserved. Arrows are
nonserialized and retain their original255 quantity. No items are retroactively
granted to existing heroes. Starting Zen/free points are operator settings
(default0), applied only at creation.

The characters task compares all four template inventories byte-for-byte to the
read-only SQL reference. It checks rollback leaves no item/serial reservation,
concurrent/duplicate creation cannot mint extra gear, NativeSession receives all
starter items, and Knight axe unequip/re-equip preserves all10 bytes and serial.
Combat, arrow consumption, ammo stacking and browser rendering remain unverified.

## Base warehouse persistence

DataServer exposes authenticated internal vault and vault-move operations for
selected-character leases. GameServer connects them to source Vault Keepers240
on maps0/2/3/4 and checks map/PK/distance<=5 axes plus a60-second conversation
before transfers. Native packets open, move and close the already selected vault. DataServer
reads validate the complete active grid and synchronize carried money.

The vault task includes actual NativeSession held-item deposit, internal
rearrangement and withdrawal, close/reopen and durable reconnect. It loses the
first HTTP reply AFTER withdrawal commit and verifies same-UUID retry, one fee,
one final ACK and unchanged item10 bytes/serial. Both carried and vault-funded
fees are covered. Before open and after close, transfers refuse before any
persistence call. GameServer verifies exact blobs and balance deltas before ACK.

Supported: pw0/null or numeric PIN1..9999, DbVersion1, already stored MultiVault0..10,
authoritative active warehouse.Items
(120x10 bytes,8x15 grid) and Character.Inventory bag12..75. Missing vault rows
initialize empty under the account lease; existing null/zero-length Items mean
empty, other wrong lengths refuse. Items00..Items10 remain untouched. Only
gear groups0..11 and plain potions14/0..8 can transfer; no worn slots, quest or
accessory slice, swaps or stack merging. Zen deposit/withdrawal is supported below.
Invalid grids/definitions, duplicate valid serials across both containers and
the unresolved389 footprint refuse without item changes. Item10 bytes and
serials move unchanged; no serial allocation occurs.

Withdrawals follow Gamemain.cpp GetWarehouseUsedHowMuch and ProtocolItem.cpp:
truncate level*level*0.1*0.4, minimum1, round down to10 from100 and100 from1000.
Pay from carried Zen if a strictly positive remainder remains; otherwise from
vault Zen if its remainder is positive; otherwise refuse. E.g. level100 fee400:
400 carried/400 vault refuses,401/0 becomes1/0,400/401 becomes400/1. Deposit
and internal vault rearrangement have no fee. Protected vaults add level*2 to
the truncated base fee before minimum/rounding, even after successful unlock.

The transaction locks account/status/lease, selected Character, then warehouse.
The shared027 revision/receipt uses a distinct vault-move payload hash; a separate
vaultHash binds normalized Items/Money plus DbVersion/pw/MultiVault and033 bank epoch. Retries verify
current blobs/balances/snapshot before replay. Both blobs, both balances and the
receipt commit together, with no deferred disconnect inventory save. Migration029
enforces one ASCII case-insensitive canonical AccountID row; it stops on legacy duplicates and
never chooses/deletes a duplicate. Migration031 additionally enforces global
serial ownership across all banks; native `/vault N` selects banks under the documented supported policy. The bounded vault task covers row-locked replay,
competing HTTP requests, rollback after the second container write, stale
snapshots, source bytes, geometry, fee boundaries and inactive-bank preservation.

Source-marked talk30 and item move24 responses are now C3-encrypted with Enc2
and a separate wrapping server sequence. This lets the client release its
tracked held item after each accepted24; logical plain vectors alone do not
exercise that provenance. Close82 returns immediately for already committed
transfers, with no deferred inventory/vault rewrite. Invalid/unadmitted Zen
transfer81 gets result0 and keeps confirmed balances. PIN operations are described below; `/vault N` selection uses the supported command policy below.

Browser-vault acceptance used compiled build0747c4b155810c0c and the real gateway:
physical keeper hover/click, native inventory hold/drop into vault and back,
PostgreSQL item10 equality, a1-Zen level1 item fee (1000→999), money dialogs
depositing200 (799 carried/200 bank) and withdrawing200 with a1-Zen fee
(998/0), then Escape/82 close.
No page errors. Temporary fixture seeds position, items and money only in the
isolated DB. Artifacts: .local/vault-browser/report.json, deposited.png and
lorencia.png. Browser static assets are copied into ignored artifacts with a
stable manifest/index check, so a concurrent reference-client rebuild cannot
replace its loaded modules mid-test. References remain read-only.

## Vault Zen transfers

ProtocolWarehouse.cpp CGWarehouseMoneyInOut admits mode0/1 only through the open,
loaded warehouse. GameServer additionally checks the live keeper's map, distance,
PK and conversation expiry. Amount is signed LE32 on the request; invalid,
negative, zero or over100,000,000 refuses without changing confirmed balances.
Deposit requires enough carried Zen and bank+amount<=100,000,000, with no fee.
Withdrawal requires enough stored Zen and carried+amount<=2,000,000,000 BEFORE
fee deduction, following the source overflow fix; it does not clamp away excess.

After withdrawal, charge GetWarehouseUsedHowMuch from carried funds if its
remainder is positive, otherwise from remaining bank funds with positive
remainder. If neither can pay, refuse the entire transfer. Level100 examples:
500/500 withdrawing500 becomes600/0 (fee400);0/1000 withdrawing100 becomes100/500;
0/400 withdrawing100 refuses and stays0/400. Existing imported banks above the
deposit cap can still withdraw within per-request bounds. Protected banks require authorization to withdraw and include the surcharge.

Private vault-money uses the same account/character/warehouse lock order and
027 revision/cache as items, with an operation-specific hash. Same-UUID internal
HTTP retries verify current inventory, wallets and vault snapshot before replay.
Only the two Money columns update; neither item blob nor inactive bank columns
is rewritten. Both wallet changes and the receipt commit/roll back together.
A genuine new MU request is a new operation; the native protocol has no client
transaction ID, so idempotency here covers the internal HTTP retry. No migration.

The vault-money task checks source limits/conservation, SQL failure after the
second wallet write, item-column write guards, competing/stale revisions,
changed payloads and cross-operation reuse. Real NativeSession deposit/withdrawal
covers both fee wallets, negative raw requests, fee-refund failures, lost
post-commit replies, closed-window refusal, item moves afterward and reconnect.
The browser-vault task physically uses the original Deposit/Withdraw amount
dialogs,200 Zen each, and compares final balances and unchanged item blobs to SQL.

## Vault PIN and authorization

ProtocolWarehouse.cpp GCWarehouseRecivePassword accepts C3/16/83 with mode0
unlock,1 set/change,2 remove, signed numeric PIN_LE16 and ten personal bytes.
Management follows user.cpp gObjTaiwanJoominCheck: compare the first9 submitted
bytes against MEMB_INFO.sno__numb positions2..10 (zero-based slice1..10); the
tenth submitted byte is ignored. This is the provided source rule, not the
other character-deletion identity rules. Runtime accepts the existing ASCII13
identity subset and numeric PIN0..9999; zero remains unprotected, including a
set0000 operation. No public identifier is renamed or re-encoded.

Native states:0 unprotected,1 protected/unauthorized,12 protected/authorized;
10 wrong PIN,11 set attempted while protected/unauthorized,13 wrong personal
number. Set/change needs an unprotected or already-authorized bank and the
personal check. Remove uses the personal check and can recover a locked bank.
The same code is returned for a blocked credential attempt without testing it.

Opening/closing the vault, character selection and a fresh login revoke PIN
authority. Migration033 additionally fences bank-selector changes and warehouse
recreation with a private per-account UUID epoch. DataServer stores a token-keyed proof of the current numeric PIN and bank epoch
in private session state; external PIN/selector changes make the proof unusable. Protected
banks may receive items/Zen and rearrange items while locked; item/Zen withdrawal
requires a matching proof at transaction time. Protected fee is truncated
level²*0.1*0.4 plus level*2, then minimum1 and source rounding; level1 costs2,
level100 costs600. Removing the PIN restores ordinary fee rules.

Migration 030 adds mu_runtime.vault_security keyed by canonical account and a
private lease proof. Five wrong PIN/personal checks start a5-minute cooldown,
revoke any current grant and request disconnect. The account row survives
lease deletion and service restart; PostgreSQL clock controls expiry. A real
successful PIN unlock clears failures; no-op unlock cannot reset personal-code
guess counts. Credential retries use a token-keyed HMAC digest and bounded
last-result cache without PIN/personal values. Counted failures also advance
the shared027 revision: delayed requests whose cached result was superseded
reject before counting again. Same-UUID retry of the latest attempt returns
its existing result; stale successful grants cannot be replayed after relock.
PIN/proof/counter changes commit atomically, preserving wallets and item blobs.

The vault-password task checks source states, protected fees, rollback, replay,
late attempts, cross-generation rejection, cooldown across reconnect/factory
restart and threshold revocation. Actual NativeSession unlock, failed PIN,
protected withdrawal, relock and original raw set/remove C3 frames are covered.
The web client currently implements unlock only: browser-vault-password clicks
its original keypad and then transfers items/Zen, with matching PostgreSQL
state and no page errors. Builde52bea42c5125d3c artifacts are under
.local/vault-password-browser/ (pin-keypad.png, deposited.png, lorencia.png, report.json).

## Equipment repair

The repair helper follows ProtocolNpc.cpp GetNeedMoneyItemDurRepaire and
zzzitem.cpp CalRepairRate: rounded buy/3, float32 square-root wear formula,
broken-item factor0.4, inventory-mode surcharge5%, then source rounding.
The ordinary equipment0..11 slice excludes ammo and unimplemented worn effects.
Inventory mode requires level50; each repaired item must leave positive Zen.
Repair-all processes ascending slots and skips unaffordable/unsupported items.
Only durability bytes change; serials and opaque bytes are retained. The repair
check covers golden Kris prices70/80/broken30, fee boundaries and partial batches.
DataServer's authenticated repair API commits Inventory/Money and the existing027
revision/receipt together under the lease and character locks. Same-ID retries
verify the current inventory/balance; changed payloads, stale epochs/revisions
and cross-operation reuse refuse. SQL failure rolls back both fields and receipt;
repair neither allocates nor releases serials. No migration is required.

GameServer accepts rolling C1/5/34 Position/Requestpos (and decoded C3).
Mode0 currently requires an open, unexpired nearby Blacksmith conversation;
mode1 requires level50 and a closed NPC interface. The DataServer independently
checks the persisted level for mode1. The source constants are protocol/gameplay
reference rules, not newly introduced operator policy. Repair-all commits one
batch, then emits source-order receipts for all occupied slots: successful
2a(slot,durability,flag0) then padded34(balance_LE32), otherwise34(0).
A single refused/no-op repair sends34(0), preserving the connection and money.
Packet example: c1062a0c1400 c1083400a2030000 for slot12/durability20/balance930.

Four repair tests cover source prices/bytes, positive remainder, partial batches,
level gates, SQL rollback, eight-way replay, revision races/foreign accounts and
exact packet vectors. NativeSession uses actual rolling34 requests and the
public repair decoder: Blacksmith single/all, level49 refusal and level50
inventory success, post-commit lost HTTP response with one UUID, and durable
reconnect. Fixtures seed wear/level only in temporary PostgreSQL. This is native
TCP acceptance; physical repair UI and customized Windows runtime pricing remain
unverified. Skill/excellent worn effects and combat wear remain pending.

## Global serial locations

Migration031 adds only private item_locations plus functions/triggers. Each valid
item10 serial1..4294967294 has one committed location: Character/Name/slot0..75
or warehouse/AccountID/bank/slot0..119. Warehouse banks are logical0..10:
Items is the active MultiVault bank; inactive bankN uses ItemsNN. The selected
bank's ItemsNN is a snapshot, not another live container. This follows the
read-only website's SqlServer97d99iItemStorageRepository::mapVaults and market
escrow repository's storageColumn, not execution of the upgraded Windows binary.
Zero/FFFFFFFF serials and empty-definition511 slots are untracked. This is a
serial invariant, not validation of item definitions, footprints or combat effects.

INSERT/DELETE and relevant UPDATE operations maintain locations in the same SQL
transaction as the legacy blob. New SQL imports reserve serials permanently;
sale/deletion removes a location but retains its reservation. Deferred serial
uniqueness permits source/destination writes in either order during a transfer,
then rejects any duplicate remaining at commit, including concurrent SQL clones.
Position and money-only updates do not refresh locations. Existing public table
and column names/types, item bytes and binary lengths remain unchanged.

Migration takes write-blocking table locks, scans every inventory and all12 vault
columns, and refuses preexisting clones or unsupported nonempty encoding/size.
Failure rolls back DDL/history and retains all original blobs. Null/zero-length
containers and correctly sized all-FF containers remain accepted. Live nonempty
blobs require DbVersion1 and their full760/1200-byte encoding. Repairs/conversions
of imported data require a separate explicit decision; none runs automatically.
DataServer startup requires031. Database owners can bypass triggers or mutate
private tables; arbitrary privileged maintenance is outside this guarantee.
Migration032 upgrades original031 physical indexes to this logical mapping and
adds MultiVault-only updates to the warehouse trigger. Fresh031 uses the same
mapping so legacy active snapshot aliases cannot block reaching032. Reindexing
changes only private locations: every original blob, balance, PIN, selector and
permanent reservation remains unchanged. A genuine duplicate between live banks
or characters still fails transactionally. All12 physical blobs are validated and
reserved, including the stale active snapshot; only live containers own locations.
Eight item-locations/audit tests cover migration rollback/backfill, all banks,
both transfer write orders, rename/deletion, permanent reservations, unchanged
position writes, concurrent clone rollback, unsigned serials, active snapshot
aliases, selector-only revalidation and upgrade of original031 metadata.

`npm run items:audit` provides a read-only preflight before031: it counts every
live serial clone/invalid blob and reports up to20 examples per list. The report's
active_snapshots count identifies excluded live-ownership aliases. It queries only
the legacy blobs and does not apply migrations or fix items. Explicit connection
settings live in .env; see CONFIGURATION.md. Two audit tests cover pre031 clones,
malformed/old encodings, inactive-bank locations, complete counts with capped
output and the CLI's exit2, preserving item bytes/history/reservations. Native
shop/vault acceptance also checks exact private locations after purchase, bag
move, deposit/rearrangement/withdrawal, reconnect and sale; sold serials retain
reservations with no live location. The audit was tested only on temporary DBs.

## Access to an already selected bank

Vault Keeper admission now accepts existing MultiVault0..10, always reading and
writing Items. It preserves every ItemsNN snapshot byte, shared Money/pw and the
selector. This implements the website's active-storage contract; `/vault N` adds the
supported policy documented below. Customized Windows command execution/parity
remains unverified. No operator bank change or persistent data edit runs.

Private migration033 creates one UUID bank epoch per canonical warehouse account.
SQL INSERT/DELETE or a real selector/account change rotate it transactionally;
no-op selector, item, money or PIN writes preserve it. Vault hashes and PIN HMAC
proofs include the epoch, fencing old grants/receipts even after selection changes
back to the same bank or the warehouse is deleted and recreated with identical
public fields. Existing proof-v1 grants need fresh unlock. Wrong-PIN counters
remain account-owned across banks. The trigger never writes session leases,
retaining lease→Character→warehouse lock order. Selector failure rolls back epoch
changes with the public row; the prior valid receipt still replays.

NativeSession tests cover banks0/1/3/10, a deliberately stale active snapshot,
item deposit/rearrange/withdrawal, both fee wallets, lost post-commit HTTP response
and reconnect. Logical serial ownership follows the selected bank; all snapshot
bytes remain unchanged. The epoch test covers old grant/receipt refusal after
change-and-back, fresh unlock, no-op/rollback preservation and warehouse recreation.
These are temporary-DB/native tests, without physical multi-vault UI acceptance.

## Vault selection command

Authenticated vault-select persistence validates selection/revision/UUID and its
own parsed command policy: enabled1, minimum level1, Zen price100000, banks1..3
(defaults from the supported DTData/Commands.ini VaultCommand subset).
The website's active-storage contract defines the transfer: snapshot current
Items to ItemsNN for the old bank, load the destination ItemsNN into Items, and
change MultiVault. The destination snapshot and unrelated columns remain intact;
null/zero-length target means an empty bank. Money/pw remain shared across banks.
Logical items and serials are conserved; discarded stale snapshot reservations
remain permanent. All writes, fee,033 epoch, cleared PIN grant and027 receipt
commit together. Same-ID HTTP retries pay once; same-bank selection is free and
does not rotate the epoch/revision. Exact-price balances may reach zero.
Seven focused vault-select tests cover policy, complete bytes, fees/replay, stale
requests, SQL rollback, competing revisions, absent-storage initialization, actual
Compose env forwarding, native framing and encrypted-session acceptance. Denied
commands leave an absent warehouse absent; an eligible selection initializes it.

Native C1/00 carries name10 + ASCII command + NUL, rolling encoded, using
ProtocolChat.cpp PChatProc framing. The supplied name has no authority. The
selected actor sends `/vault N`; malformed arguments get usage and other chat
gets an explicit unsupported notice without a state change. GameServer requires
a closed NPC interface before calling persistence. Replies use source
GCServerMsgStringSend C1/0D/type1/NUL and final22FE money when changed; golden
notice OK=c1070d014f4b00. No new public packet format is invented.

NativeSession tests send actual rolling commands with the public codec and
observe the real0D decoder: switch to bank2, same-bank no-charge, lost HTTP reply
with one UUID, open-window refusal, item withdrawal using the new revision,
switch back and durable reconnect with exact item/serial ownership. The client
currently rejects command prefixes in its ordinary chat UI, so no reference UI
state is fabricated or edited. Physical command entry remains unverified.
Default policy is enabled/level1/price100000/max-bank3; .env controls each field.
Strict N=1..max excludes bank0 and leading zeros. Same-bank is a free no-op;
new bank changes may leave zero carried Zen. Source config/messages and website
storage semantics support this reconstruction; literal Windows command runtime
behavior is not claimed. VaultCommand's original GM/VIP/min-resets/minimum-credits
fields are active; credits are eligibility only, without debit. Configuration
names/defaults and syntax mapping are documented in CONFIGURATION.md.

## Stat-add commands

Add-stats persistence consumes existing LevelUpPoint and a fixed per-command Zen
price. Defaults follow DTData/Commands.ini AddCommand: enabled1, minimum level50,
price100000, maximum1000 points per request, GM/VIP gates0. Common.ini's disabled
65kMaxStats agrees with the legacy signed smallint bound32767; MU_MAX_STAT may
lower that cap but never widen/rename public columns. No free points are minted.

DataServer checks account/selection/revision, locks Character and atomically saves
the four base attributes, remaining points, Money and unbuffed maxima with027's
request receipt. Same-ID HTTP retries cannot allocate/pay twice; changed payloads,
foreign/stale selections and competing revisions refuse. Inventory/skills/serials
remain unchanged. Source user.cpp gObjSetCharacter/common/classdef.cpp determine
base HP/MP maxima; current Life/Mana stay unchanged (no heal). Unsupported health
states whose current HP/MP exceed the new base maxima refuse. Combat/gear bonuses remain
separate work. GM uses source CtlCode bit8; VIP uses Character.IsVip1 with future
VipExpirationTime, matching the website's character VIP contract and DB clock.
Eight focused add-stats tests cover class growth, point conservation, policy,
smallint caps, real SQL GM revocation/VIP expiry, eight-way replay, stale requests,
SQL rollback, revision races, native parsing/reply conservation, Compose forwarding
and Wizard/Elf TCP acceptance. The commands use the existing bounded rolling
C1/00 name10/text/NUL route; sender names have no authority. NPC windows must be
closed. Success sends final22FE money when changed plus source notice0D.

DarksTeam MSG25 requires relog to refresh displayed stats. World actor attributes,
points and base maxima update only after commit; the client gets no invented bulk
F3/06 reply. NativeSession tests execute all four commands after a lost post-commit
HTTP response, verify one UUID/one spend, insufficient-point/window refusals,
shared revision use with `/vault`, and reconnect with exact attributes, remaining
points, HP/MP maxima and unchanged current health/inventory/skills. Reference chat
UI rejects command prefixes, so tests use its actual rolling codec and notice
receiver without fabricated state or client edits. Physical command entry and
upgraded DarksTeam command runtime parity remain unverified. Legacy entry WORD
HP/MP limits remain; separate one-point buttons and combat effects are pending.

Command syntax is parsed from validated GameServer .env values. Missing/blank
syntax retains the DarksTeam name; source trailing spaces normalize. Usage
responses follow the configured token, and disabled groups still refuse custom
names. AddCommand retains one Enable for four aliases. Vault policy mirrors all
its source fields, including GM bit8, unexpired character VIP, MinResets and
RequiredCredits. Credit checks lock the case-folded canonical row and never
change its amount. Ambiguous rows fail closed. MaxVaults replaces the earlier
MAX_BANK spelling while preserving it as a fallback alias. The command-config
suite adds actual custom-name TCP and disabled-group checks; no runtime INI is
introduced and no /reset rule implementation is claimed by reserving its Syntax.

## Active named item definitions

DataServer and GameServer load `config/items/Item.json` instead of the original
item script. GameServer uses it for the ordinary combat profile described in
[COMBAT.md](COMBAT.md).
The document has a descriptive `_comment` header and an `items` array; every
item has its name in `_comment`. These optional strings are ignored by gameplay,
validated as text and removed from the runtime projection. The326 ordered named objects retain every parsed source value: id/group/index,
width/height, serial/option/drop, name, level, damageMin/damageMax, speed,
durability/magicDurability, defense/magicDefense, blocking/walkSpeed,
strength/agility/energy/requiredLevel, price/value, classes/resistances and
source-derived twoHanded. Arrays retain class/resistance order. No source rule,
price or stat formula is changed by converting the table.

Edit the host JSON and recreate DataServer and GameServer. Compose mounts the directory
read-only at /config/items with internal MU_ITEMS_DIR. Direct launches must
provide that directory explicitly if running outside the repository. The
readItemCatalog API's third argument chooses the JSON folder; its default is
config/items. There is no runtime item-script fallback. Missing JSON, unknown
fields, duplicate/inconsistent IDs, malformed types/arrays or unreadable/bounded
UTF-8 fail startup. Files must be regular and <=1MiB; objects/arrays are copied
and frozen. Shop references still must resolve against this loaded snapshot.

`npm run config:import` can create Item.json from the original text when the
JSON is missing, preserving any existing operator file. The legacy parseItems
function is retained only for this explicit import and reference tests. Original
files remain read-only. Source names use the existing EUC-KR decode when importing;
JSON itself is UTF-8. Runtime reads no original item text. Client item.bmd remains
an independent reference; changing footprints does not imply client acceptance.

The items-json target checks exact326-row/all-field source parity, malformed
schemas/UTF-8/size/FIFO rejection, active operator price changes, snapshot isolation,
missing-path failure, import preservation and Compose mounting. Existing equipment,
repair/ammo, client metadata and configuration slices verify affected behavior.
This prepares the shared combat resource; it does not activate damage or skills.

## JSON shops and event item bags

Shops now load only `config/shops/shop0.json` through `shop12.json`. Each document
has `_comment` naming its shop/NPC and `items` with named group, index, level,
durability, skill, luck, option and excellent. Every item has a descriptive
`_comment` containing its catalog name and configured level. Comments are optional
text <=2048 UTF-8 bytes and do not alter gameplay. Unknown fields fail, so a typo
is not silently ignored. Rows retain exact source order and duplicates; this
preserves shop slots and bag selection weights.

Shop field bounds: group0..15, index0..31, level0..15, durability0..255,
skill/luck0..1, option0..7, excellent0..63, at most120 rows. All references must
exist in Item.json. These structural bounds do not expand the currently supported
commerce/equipment effects. DataServer snapshots the validated JSON; source text
is not a fallback. Only the previously implemented merchants are activated;
shop11/12 identify vault/chaos special interfaces, not newly enabled retailers.

Bags now use `config/eventitembags/eventitembag.json` and `eventitembag2.json`
through `eventitembag12.json`; there is no bag1 in the supplied set. Named fields
are group, index, level, skill, excellent and option, with the same bounds except
excellent0..1 and at most100 rows (source MAX_ITEMBAG). The old header calls its
fifth column luck; CItemBag::LoadItem uses op2 to split normal/excellent pools.
The JSON therefore names it excellent. It is not a six-bit shop mask or a promise
of a luck bonus. The header identifies the bag/event/source role; item comments
identify each entry. All205 rows and their order are retained from the previous
operator-owned tables. This migration adds validation, not event reward execution.

Validate edits with `npm run config:validate` under audio. It loads the actual
runtime item/shop readers and GameServer's future bag resource reader; checks all
required files/references and refuses malformed JSON, unknown fields, wrong types,
misspelled JSON filenames, out-of-range values and oversized/nonregular files.
Errors include the file and row/field. Bags remain inactive in gameplay until the
corresponding events/drop paths are implemented. The checked-in text copies were
replaced, while external originals remain untouched. config:import converts text
only as an explicit import and always retains existing JSON, including comments.

The resource-json target passes23 focused checks: complete13-shop/12-bag source
parity, exact stock bytes/prices, comment neutrality, duplicate preservation,
operator edits/snapshot behavior, no text fallback, malformed inputs, CLI success/
failure, import preservation and real NativeSession buy/sell/ammo flows. Separate
TypeScript and full-config preflight checks pass under audio. This is not a full
regression or event/Windows executable acceptance.

## Durable ordinary ground transfers

Selected living heroes can drop ordinary gear groups0..11 up to+4 and plain
level0 potions14/0..10, then pick it into the first fitting bag cells12..75.
No stack merging occurs: the corresponding source pickup branch is commented
out. Worn drops are restricted to ordinary supported slots0..6 without skill;
bag gear may retain skill/luck/additional bytes. Ordinary bag orbs, jewelry,
scrolls, feathers/fruits and BC/DS materials/invitations also transfer as stored
items without activating their use/effects. Excellent/protected valuables, wings,
helpers13/0..3, Archangel13/19, quest14/23..26 and box-opening remain refused.
Definition389 still blocks ambiguous inventory geometry. All10 stored bytes,
including serial and opaque tails, move unchanged; no new serial is minted.

Source references: GameServer/Source/ProtocolItem.cpp CGItemDropRequest and
CGItemGetRequest, MapClass.cpp ItemDrop/ItemGive, MapItem.cpp DropCreateItem,
UserViewport.cpp ground create/destroy and gObjCheckViewport. These establish
300 slots per map, source cursor advancement, blocked bits4/8, pickup Chebyshev
radius2, ordinary two-minute lifetime and the source clipped frustum. Dropping
has no added distance restriction. Gear keeps its dropping account/name's
LootingTime grace; plain potions and ammo4/7,4/15 have no grace. Party exceptions,
Zen ground transfers are described below; ordinary monster drops are active; event/quest overrides remain pending. Ordinary
death production uses this ledger in the atomic lethal transaction (COMBAT.md).

Native C3 requests23/22 commit before replies. Drop sends plain23, worn25 to
owner/peers, then C2/20 with fresh-ID high bit. Pickup sends encrypted22 with
bag slot/item4 before C2/21 removal; failure sends encrypted22FF. Late/restart
admission omits the fresh bit; slot reuse removes the previous UUID before
creating the replacement. Example apple: fresh20=c2000d20018000b680c0000280,
pickup22=c108220cc0000280, removal21=c2000721010000.

The single GameServer world serializes transfers/expiry in a bounded128 queue
inside selected-session ordering. Startup claims the private durable ledger
before admission and restores unexpired items. PostgreSQL owner fencing rejects
older world writers after a new claim; this does not add replica support.
Inventory/ground/index/revision/last receipt commit together. One identical RPC
retry recovers a lost reply. Expiry runs through the same owner, removes physical
locations and keeps permanent serial reservations. Restoring unexpired items
across GameServer restarts is a Linux durability guarantee beyond the source's
volatile map array. There is no automatic privileged-data repair.

The ground-items audio target now passes10 ground checks plus7 adjacent AI checks:
SQL rollback on drop/pickup,300-slot refusal, replay/races/owner fencing/audit,
byte vectors/FIFO/slot reuse and actual NativeSession owner-grace, encrypted
pickup, lost replies, restart and expiry. This is native TCP acceptance; original
Windows gameplay/rendering acceptance remains separate.

## Durable Zen ground path

Migration035 adds an optional private ground_items.money payload; currency rows
have item=NULL, positive source signed32 money up to2147483647, no owner grace and no item
serial/location. Public legacy fields and inventory sizes remain unchanged.
MU_ZEN_DURATION_SECONDS=30 is validated0..3600 and forwarded only to DataServer,
matching source commonserver.cfg ZenDurationTime. It affects new currency rows;
old deadlines remain unchanged. Apply035 before recreating both services.

Source MapClass.cpp MoneyItemDrop and UserViewport.cpp use a9-byte Zen row in
C2/20 (ordinary items use8): ID_BE,XY,CF,amount[16..23],amount[8..15],80,
amount[0..7]. Mixed frames advance each row's actual size. For amount0x12345678,
the displayed ground amount is the source low24 bits0x345678; pickup still uses
the full stored value. Source ProtocolItem.cpp CGItemGetRequest replies with
C3/22/FE plus final balance BE32 before C2/21. The source capped money helper
limits the carried balance to2 billion, consumes the entire pile even at cap,
and never needs a bag cell or writes Inventory. Example normalized pickup:
c10822fe12345678. This is separate from dropping carried Zen, which is not added.

The private owner-only ground-award-zen API supplies a bounded16-attempt batch
alongside the mixed monster-drop producer. It preserves source300-slot partial
capacity and cursor advancement, records blocked/full attempts, and commits
rows/revision/receipt together. At most4800 latest source-slot receipts exist;
monotonic generation+UUID/digest rejects old or conflicting replays. A new world
claim clears prior-owner receipts while preserving unexpired piles and fencing
old writes. The GS cache is equally bounded, freezes the complete request and
reconciles ambiguous outcomes with same-owner snapshots. A receipt proves an
earlier creation; replay never recreates picked/expired currency. No public game
packet or player command can create a pile.

Eight focused audio checks cover strict config/Compose forwarding, source wire
vectors through unchanged native decoders, SQL rollback/replay/fencing, nullable
payload constraints, partial/full capacity, unchanged serials, full-inventory
pickup, cap/races, lost creation and pickup replies, two lost creation replies,
restart and expiry. NativeSession can pick privately seeded currency through its
real encrypted request/latch, without client edits. Ordinary monster kills now use the mixed writer after800ms message1 with
source common/excellent selection and EXP-derived Money (COMBAT.md).

Generated valuables may now be picked into the bag independently of manual-drop
eligibility: jewels, helpers, excellent and +5 items preserve all10 bytes and the
existing serial. They do not gain unsupported equipment effects. Quest471..474,
Archangel435 and unresolved389 geometry remain refused. Generated item10 has a
source-verified helper and atomic serial award (COMBAT.md); the normal kill
dispatcher is active under MU_MONSTER_DROPS_ENABLED. Native pickup evidence
includes both explicit ground fixtures and actual TCP kills, lost replies and
service restart/reentry.

Private ground-award-items extends the same16-attempt world batch to generated
item requests and Zen. Definitions/options/serial policy are revalidated on both
services; item rows use the ordinary120s lifetime and optional top-hit account/
name grace, including generated potions/ammo. Zen remains unreserved. The serial
allocator, ground row, location index, cursor/revision and generation receipt
commit together. Serial attempts on blocked/full maps keep one permanent
reservation; replay does not reserve again. SQL rollback removes reservations
but permits sequence gaps. Only the world-owned monster producer calls this API; no public create command exists.
Six focused audio checks include concurrent replay, late SQL failure, two lost
award replies/reconciliation, batch identity validation and actual native pickup
of privately awarded excellent+5 gear and currency with reconnect/audits.

Ordinary kill production is enabled by MU_MONSTER_DROPS_ENABLED=1. The source
800ms message shares ten slots with attacked0/stagger4 and dispatches on corpses
even with AI off. Common/excellent/Zen/four-pile selection and the class43 box
branch now feed the durable mixed award. Sixteen producer checks include actual
native ordinary/excellent/Zen kill pickups, two lost creation replies plus lost
EXP/pickup replies, and durable reentry/audits. Event/quest overrides and box
opening remain pending; full activation/identity/latency scope is in COMBAT.md.

## Lorencia Pasi and active scroll commerce

Source user.cpp gObjSetMonster maps NPC254 to shop2; the existing Spawns.json
places Pasi at Lorencia(118,113), direction3. Native C2/13 and encrypted talk30
use that real NPC role. Existing map/distance<=5/PK<=4/window-expiry checks apply.
No fixed runtime object ID is promised: supported merchants keep spawn order.

Pasi now offers26 of shop2's29 rows: five Pad armor pieces, four staffs, four
shields and thirteen active plain scrolls. All29 rows retain their source grid
footprints, including unoffered scrolls. Round Shield's invalid skill request
keeps the existing native conversion; other worn skill effects remain refused.
Only Poison Scroll15/0 (480), Teleport15/5 (485), Flame15/4 (484), Twister15/7 (487), Evil Spirits15/8 (488), Hell Fire15/9 (489), Blast15/12 (492), Inferno15/13 (493), Meteor Scroll15/1 (481), Lightning15/2 (482), Fireball15/3 (483),
Ice15/6 (486), Power Wave15/10 (490) are offered
and sold. Other scrolls/orbs/options/grades remain inactive. These thirteen can also
be sold to the other active ordinary shops, matching the generic source shop path.

CItem::Value's positive BuyMoney branch returns before wear. Item.json price is
that raw field: independently round buy and raw-price/3 sale, without a zero-
durability discount. Default buy/sell Zen: Meteor10900/3600, Fireball300/100,
Power Wave1100/380, Lightning2900/990, Ice17500/5800. Durability0 is valid; each scroll is one serialized1x2 item,
never a stack. Plain flags0/options128 and a positive fixed price1..2147483647
are required. Zero/missing fixed prices are outside the reviewed price slice;
no fallback formula is guessed. Exact funds may reach zero; sales retain the
existing carried-Zen cap and permanent serial reservations.

Staff stock/pricing/repair now uses OpenItemScript's Durability+MagicDurability
before ItemGetDurability, matching the active combat profile and generated-item
codec. Source Skull Staff+9 maximum is34. This enables its existing equipment,
spell wear and repair paths without changing owned item bytes/maxima in SQL.
No other new equipment effect or migration is introduced.

Edit existing host config/shops/shop2.json for stock, Item.json for metadata/raw
fixed prices and Spawns.json for location. Existing read-only mounts and service
recreation apply; no new .env switch or table. Unsupported rows remain holes.
Purchases/sales reuse atomic027 receipts,028 serial reservations and031 locations.
Native32/33 and balance22 follow the durable commit; a lost reply retries once
with the same UUID. Skill learning remains the separate atomic item-use26 path.

Seven focused audio checks include1144 compiled literal BuyMoney states,96
compiled source staff maxima, original Windows resource prices for all16 rows,
bag geometry/custom-price/SQL rollback/replay/race/serial checks, NPC gates and
real native purchase -> learn -> staff equip -> Fire Ball -> wear -> sale ->
reentry with lost commerce and learning replies. The browser/Windows physical
shop/learning UI is not independently accepted. Logs: ignored
.local/scroll-commerce*.log/.local/pasi*.log and audio receipts. Adjacent NPC,
commerce/equipment/repair, learning/combat checks and TypeScript pass.
