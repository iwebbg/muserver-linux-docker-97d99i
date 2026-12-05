# Character entry protocol

Read-only C++ references are under Source/MuServer in MU-0.97d-Full; client
references are in muonline-client-97d-99i/packages/protocol/src and
apps/desktop/session.ts. Internal HTTP APIs are new; external layouts retain MU.

| Packet            | Source and implementation                                                                                                                         |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| F3/00 roster      | DSProtocol.cpp JGCharacterListRequest; client character-list decoder; C1 5+26*n, native padding, eleven-byte native client CharSet for DbVersion1 |
| F3/01 creation    | NativeSession characterCreateRequest/decode result; C1 result44 bytes, real DB transaction precedes success                                       |
| F3/03 admission   | JGGetCharacterInfo; client world-body decoder, 52-byte layout, little-endian stats/EXP/zen                                                        |
| F3/10 inventory   | DB items10 bytes -> network4 bytes plus slot; C2 header6                                                                                          |
| F3/11 skills      | DB triples -> network slot/skill/level triples; C1 header5                                                                                        |
| F3/30 options     | NativeSession characterOptionsRequest; options persisted before close acknowledgement                                                             |
| 12/14 visibility  | Client viewport-body decoder; C2 player rows32 bytes and C1 removal                                                                               |
| 10/11 movement    | NativeSession movementRequest and world-body; packed path, authoritative ACK/correction                                                           |
| F1/02 switch/exit | Client character-switch decoder; flush/leave before acknowledgement                                                                               |

Base stats follow DefaultClassType, UserCalc.cpp gObjSetBP, StatMng and the
server EXP table. Equipment stat effects and combat are not implemented.

Compact vectors for the tested naked DW:

- Naked DW CharSet: `00 ff ff ff ff ff 00 00 00 f8 00` (no wings/helper).
- Empty roster: `c1 05 f3 00 00`.
- Character-list request: logical `c1 04 f3 00` before rolling XOR.
- Select AudioHero: logical `c1 0e f3 03 41 75 64 69 6f 48 65 72 6f 00`.
- Entry prefix at Lorencia(182,128): `c1 34 f3 03 b6 80 00 00`.
  Level1 EXP0, nextEXP100, stats18/18/15/30, life/mana60, zen0.
- Empty inventory: `c2 00 06 f3 10 00`.
- Energy Ball skill17: `c1 08 f3 11 01 00 11 01`.
- Actor4800 movement to(183,128), direction3: `c1 08 10 12 c0 b7 80 30`.
- Switch acknowledgement: `c1 05 f1 02 01`.

TCP framing, encryption and rolling XOR are applied by the existing protocol
layer. Outbound packets here are plain C1/C2, accepted by the actual client.
Periodic client-check packets keep the session live; full anti-cheat validation
and faithful timed world simulation remain future work.

Movement10 ACKs carry the future endpoint, never a current-position commit.
Current XY follows the validated route over time. Replacement starts and client11
position reports are validated against that route with carried time/reachability
checks; neither blindly writes an arbitrary client coordinate. Sources:
ProtocolMove.cpp MoveCheckClientPos/CGPositionSetRecv and user.cpp path stepping.
Wrongly using future XY as current caused legitimate mid-route clicks to receive11
corrections, which the client renders as a separate position-correction phase.

Inventory24: decrypted request11 bytes: C1/0B/24/source-location/source-slot/
item4/destination-location/destination-slot. Only location0 is currently admitted.
Example empty-destination Skull Staff12->13 (flags0,durability20,options0): logical
`c1 0b 24 00 0c a0 00 14 00 00 0d`, sent through rolling XOR+C3 with a sequence.
Reply `c1 09 24 00 0d a0 00 14 00`; refusal `c1 09 24 ff 00 00 00 00 00`.
Peer equipment25 for actor4800, right-hand Skull Staff+0:
`c1 09 25 12 c0 a0 00 14 00`. Its right-weapon level nibble follows the actual
client's raw-level interpretation; body-slot levels use the compressed table.
References: ProtocolItem.cpp GCItemMoveResultSend/GCEquipmentChange and actual
client inventory-move.ts/equipment-change.ts. ACK success follows a DB commit;
network bytes never replace the opaque serial/reserved bytes in persisted items.

Shop slice references: Source/ProtocolNpc.cpp CGTalkRequestRecv, CGBuyRequestRecv,
CGSellRequestRecv; Source/Shop.cpp CShop::InsertItem; Source/UserViewport.cpp
monster/NPC create records. Receivers: viewport.ts, npc-talk.ts,
shop-purchase.ts and shop-sale.ts in the read-only client's protocol package.
Lorencia Potion Girl only; authoritative GameServer proximity/conversation gate.
Logical C1/5/30 actorBE, C1/4/32 stock origin and C1/4/33 bag origin arrive through
rolling XOR + shared-sequence C3. Close is direct C1/3/31. Responses after commit:

- Talk: `c1 08 30 00 00 00 00 00`.
- Stock slot0 small heal quantity1: `c2 00 0b 31 00 01 00 c1 00 01 80`.
- Buy into bag12: `c1 08 32 0c c1 00 01 80`.
- Refused/no-new-item: `c1 08 32 ff 00 00 00 00`.
- Sale final balance0x12345678: `c1 08 33 01 78 56 34 12` (LE32).
- Purchase balance0x12345678: `c1 08 22 fe 12 34 56 78` (BE32).

NPC13 uses C2 header5 and12-byte records: actorBE/spawn flag, definition byte,
reserved byte, effectsLE16, XY, targetXY, direction high nibble, reserved byte.
IDs1..100 are separate from player IDs4800+. NPCs share viewport removal14.
Whole-batch potion merges use UserInventory.cpp gObjSearchItem (one existing
plain bag stack, total<=3, ascending slot order), not partial distribution.
protocol.cpp GCItemDurSend and client item-status.ts decodeItemDurability agree:
`c1 06 2a 0c 03 00` sets bag12 quantity3 with flag0. After DB commit, GameServer
sends2a, then22FE, then32/FF. The FF32 is successful no-new-item in this case;
quantity2a and final balance carry the effects. Custom20-unit shop stock stays
an unsplit new item when no whole merge fits.

Blacksmith skill/luck stock uses the existing31/32/33 packets. Reference:
common/zzzitem.cpp CItem::Convert Option1 and Source/Shop.cpp InsertItem; skill
IDs18..24 from Include/public.h. The skill column is normalized by native item
membership before stock/prices are sent. Four-byte examples at+9/Luck:

- Short Sword1: `01 4c 24 00` (requested skill cleared).
- Scimitar4: `04 cc 26 00` (valid skill21 retained).
- Round Shield192: `c0 4c 24 00` (requested blocking cleared).
- Scimitar purchase into bag12: `c1 08 32 0c 04 cc 26 00`.

The client consumes these through decodeShopItems/decodeShopPurchase. Serial
bytes remain server/DB-only and survive moves/reconnects. No weapon-cast reply
or learned skill is fabricated by purchase; worn skill items remain refused
until their authoritative server effects exist.

Additional/excellent uses the same item4 representation. DSProtocol.cpp decoding
extracts additional low2 bits from byte1 and +4 from byte7 bit64; only byte7 low6
bits are excellent, and bit128 carries the definition high bit. Golden example:
Scimitar+9/Skill/Luck/additional4/excellent63/durability53 is `04 cc 35 7f`;
buy into bag12 is `c1 08 32 0c 04 cc 35 7f`. Inventory persistence retains all10
bytes including serial. This is a trade receipt, not a learned/combat skill grant.

Noria Craftsman243 uses the existing shop30/31/32/33 protocol and shop9.
Viewport at(195,124), direction2, fixture index1:
`c2 00 11 13 01 80 01 f3 00 00 00 c3 7c c3 7c 20 00`.
Purchase255 arrows into bag13: `c1 08 22 fe 00 00 03 a2` (1000→930),
then `c1 08 32 0d 8f 00 ff 00`. Sale gives953:
`c1 08 33 01 b9 03 00 00`. Bolts purchase gives900, sale933.
Ammo purchases do not emit2a or merge into existing stacks. Real request packets
use the shared C3 rolling/encryption sequence; these examples are decoded replies.

Bag potion/ammo merges follow UserInventory.cpp gObjInventoryMoveItem and
ProtocolItem.cpp CGInventoryItemMove. Example Small Healing Potion449, source12
and target13:2+2 becomes1+3 and commits with these ordered packets:
`c1 09 24 ff 00 00 00 00 00`, `c1 06 2a 0c 01 00`,
`c1 06 2a 0d 03 00`. The partial24/FF is not a transaction failure.
For1+2 becoming0+3: `c1 05 28 0c 00`,
`c1 09 24 00 0d c1 00 01 80`, `c1 06 2a 0d 03 00`.
The full merge deletes source before24, whose item4 is the ORIGINAL source
quantity1, not final target quantity3. Quantity2a uses flag0. GameServer validates
the complete committed byte delta before sending this sequence.

Plain bolts135 and arrows143 use the same flow with a255 limit. For arrows at
source12/target13,2+254 becomes1+255: `c1 09 24 ff 00 00 00 00 00`,
`c1 06 2a 0c 01 00`, `c1 06 2a 0d ff 00`. For1+254 becoming0+255:
`c1 05 28 0c 00`, `c1 09 24 00 0d 8f 00 01 00`,
`c1 06 2a 0d ff 00`. Bolts use definition byte87 instead of8f.

Basic creation accepts exact wire selectors00/10/20/30 (Wizard/Knight/Elf/MG);
evolved selectors remain refused. MG30 requires an owned roster character at
level>=220. DataServer rechecks this from locked stored rows at creation, rather
than trusting the client roster. Reference DataServer Sources/DSProtocol.cpp
sets Magumsa at220; ProtocolAccount.cpp refuses locked MG creation. References: ProtocolAccount.cpp
CGPCharacterCreate class check; DataServer Source/WZ_CreateCharacter.sql
DefaultClassType base stats; user.cpp gObjSetCharacter chooses Noria for Elf,
MapClass.cpp gRegenRect[3] defines its spawn rectangle. The rebuild currently
uses a fixed Noria creation point and preserves saved positions on reconnect.
Logical ElfThree create: `c1 0f f3 01 45 6c 66 54 68 72 65 65 00 00 20`
before rolling encoding. Noria entry prefix: `c1 34 f3 03 b4 75 03 00`.
Source/protocol.h PMSG_CHARMAPJOINRESULT and the original-client-derived
map-entry.ts use LE16 life/maxLife/mana/maxMana at26/28/30/32.
Knight's initial resource bytes are `6e 00 6e 00 14 00 14 00`; Elf's are
`50 00 50 00 1e 00 1e 00`. Only Wizard's initial skills list contains17;
Knight/Elf send empty `c1 05 f3 11 00`. Creation ACK remains44 bytes and follows
the atomic Character/AccountCharacter commit, including starter serial reservations.

MG MagicGlad logical create: `c1 0f f3 01 4d 61 67 69 63 47 6c 61 64 00 30`.
DefaultClassType class48:26/26/26/26,110HP/60MP, no initial skills. Entry resource
bytes are `6e 00 6e 00 3c 00 3c 00`. Its creation point uses Lorencia like Knight.

DefaultClassType starter inventory uses item10 DbVersion1 data; serials are
allocated through028 in the create transaction. F3/10 item4 receipts:
Knight `c2 00 0b f3 10 01 00 20 00 12 00`;
Elf `c2 00 10 f3 10 02 00 8f 00 ff 00 01 80 00 14 00`;
MG `c2 00 10 f3 10 02 00 01 00 16 00 01 c0 00 16 00`.
Opaque serial/reserved bytes remain server-side; source reserved bytes8/9 areFFFF.
Arrows retain serial0/quantity255, with no consumption behavior; plain bag ammo merges cap at255.

Warehouse native integration references: ProtocolNpc.cpp
GCUserWarehouseSend uses kind0 C2/31 records like shops; talk30 result2 identifies
the vault. Inventory move24 uses source/destination locations0 and2. A move
into warehouse returns result2, into bag result0, preserving the original item4.
Logical Skull Staff bag12→vault0 request:
`c1 0b 24 00 0c a0 00 14 00 02 00`; expected receipt:
`c1 09 24 02 00 a0 00 14 00`. Vault0→bag12 request:
`c1 0b 24 02 00 a0 00 14 00 00 0c`; receipt:
`c1 09 24 00 0c a0 00 14 00`, followed by the appropriate final money packet
when a withdrawal fee is charged. Warehouse close uses C1/3/82. GameServer now
dispatches these frames to the authenticated persistence API after live NPC gates.
All C1/24 and C1/30 examples here are LOGICAL decrypted vectors; on the wire the
server wraps them as C3 using Enc2.dat, matching PMHCE_BYTE.

Source crypto: Gamemain.cpp loads Dec1 for incoming and Enc2 for outgoing;
giocp.cpp DataSend replaces the short packet size with the independent server
serial and encrypts opcode/body with SimpleModulus8→11 blocks. No outgoing
rolling XOR. Each connection starts serial0 and wraps after255; plaintext frames
do not consume it. protocol.ts encodeServerC3 implements bounded short packets.
Tests roundtrip serials0/1/254/255 with the real client's Dec2 decoder and verify
sequential C3 provenance across actual held-item moves; incoming C3 serials remain separate.

Warehouse open order, logical decoded vectors:
`c1 08 30 02 00 00 00 00`, empty `c2 00 06 31 00 00`,
`c1 0c 81 01 00 00 00 00 e8 03 00 00` for vault0/carried1000,
`c1 04 83 00` for unlocked. With level100 fee400, withdrawing to bag12 sends
`c1 09 24 00 0c a0 00 14 00`, then carried600 `c1 08 22 fe 00 00 02 58`.
If carried400/vault1000 instead pays the fee from vault:
`c1 0c 81 01 58 02 00 00 90 01 00 00`. PMSG_MONEY field order is vault then
carried LE32; carried22FE is BE32. Close response is plain `c1 03 82`. Invalid/unadmitted
money transfer requests receive plain `c1 0c 81 00 00 00 00 00 00 00 00 00`;
result0 leaves both previously confirmed client balances unchanged.

Zen transfer81: ProtocolWarehouse.cpp CGWarehouseMoneyInOut/PMSG_MONEY and
native warehouse.ts. Requests are direct rolling-XOR C1/8/81/mode/amountLE32,
without C3 sequence consumption. Read the amount as signed int32, matching
source Money; e.g. FFFFFFFF refuses as-1. Logical deposit500:
`c1 08 81 00 f4 01 00 00`; from carried1000/vault0 its final receipt is
`c1 0c 81 01 f4 01 00 00 f4 01 00 00`.

At level100, withdraw500 from500/500:
`c1 08 81 01 f4 01 00 00` → fee receipt `c1 08 22 fe 00 00 02 58`,
then final `c1 0c 81 01 00 00 00 00 58 02 00 00`.
Withdraw100 from0/1000 instead pays its400 fee from vault and emits
`c1 0c 81 01 f4 01 00 00 64 00 00 00` twice, matching the source's fee
branch plus final81. Both packets carry the same final state; there is one
transaction/fee. Failed operations send81/result0 with ignored zero DWORDs.
GameServer updates its wallet/snapshot/revision cache after atomic DataServer
commit and before these packets; no optimistic addition or disconnect-time money save.

Vault PIN references: ProtocolWarehouse.cpp GCWarehouseRecivePassword /
GCWarehouseStateSend, user.cpp gObjTaiwanJoominCheck, client warehouse.ts.
Logical request16 bytes: C1/10/83/mode/PIN_LE16/personal10; rolling-XOR+C3 on wire,
sharing the incoming encrypted serial. Unlock1234: `c1 10 83 00 d2 04` plus10
zero bytes. The PIN is a number; leading zeroes are presentation. Set/remove
use modes1/2 and the source-specific personal check, with no credential echo.
Plain replies `c1 04 83 01` locked, `c1 04 83 0c` authorized,
`c1 04 83 0a` wrong PIN, `c1 04 83 0b` already protected/locked,
`c1 04 83 0d` personal/blocked failure, `c1 04 83 00` unprotected.
Lock metadata never replaces item lists or balances. On fifth wrong credential,
reply83 precedes graceful socket end; persistent account cooldown remains.
Locked-vault item/Zen withdrawals refuse without mutation, while deposit and
internal rearrangement remain allowed. Protected fee surcharge follows stored
PW presence, not whether the current connection has unlocked it.
