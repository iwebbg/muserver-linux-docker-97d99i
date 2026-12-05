# PK clear command

`/pkclear` takes no arguments and keeps the selected hero in the world. The
following `.env` fields retain DTData/Commands.ini PKClearCommand defaults and
are explicitly forwarded by Compose:

| Source field | .env                            | Default  |
| ------------ | ------------------------------- | -------- |
| Enable       | MU_PK_CLEAR_COMMAND_ENABLED     | 1        |
| MinLevel     | MU_PK_CLEAR_COMMAND_MIN_LEVEL   | 100      |
| Price        | MU_PK_CLEAR_COMMAND_PRICE       | 100000   |
| ZenFormula   | MU_PK_CLEAR_COMMAND_ZEN_FORMULA | 0        |
| OnlyForGM    | MU_PK_CLEAR_COMMAND_ONLY_GM     | 0        |
| OnlyForVIPs  | MU_PK_CLEAR_COMMAND_ONLY_VIP    | 0        |
| Syntax       | MU_PK_CLEAR_COMMAND_SYNTAX      | /pkclear |

DataServer owns all numeric policy; GameServer owns Syntax. Recreate the owning
service after edits. Numeric blanks/invalid values fail startup. Syntax uses the
same missing/blank fallback, trailing-space normalization and collision validation
as other commands. Usage notices show the active token.

A killer has current PkLevel>3. Neutral/hero states refuse without charge, matching
the website's PreviewCharacterPkClear. MinLevel, GM CtlCode bit8 and active
IsVip1/future VipExpirationTime gates use locked SQL state and PostgreSQL's clock.
Both GM/VIP requirements apply when both are enabled. NPC windows must be closed.
A forged chat sender cannot choose a different hero.

ZenFormula0 charges Price,1 charges Price × current PkLevel,2 charges Price ×
max(1, current PkCount). The count floor follows the website's PkClearPriceMode,
including null/zero/negative imported counts; it cannot turn a positive base fee
into free/negative Zen. Price is0..2000000000; the computed charge must also fit
that range. Exact funds may reach0. Overflow or insufficient money refuses before
writes. This records the source-comment/website-supported contract rather than
claiming execution of the upgraded Windows binary.

Authenticated POST /characters/pk-clear requires the selected lease epoch,
request UUID and shared inventory revision. Money and PkLevel/PkCount/PkTime3/0/0
commit with the existing027 receipt/revision. Same-ID retries compare digest,
current revision, inventory and money/PK snapshot, then return the cached result.
Competing, changed, stale or cross-operation reuse refuses. SQL failures roll back
fee, PK and receipt. No new migration, credit write, stat/reset change, item-byte
write or serial allocation occurs. Signed/null legacy PkCount/PkTime stay intact
on refusal; successful cleanup writes0.

After confirmed persistence GameServer validates the response, updates its actor,
sends final money22FE and source F3/08, then MSG31-style notice0D. World broadcasts
F3/08 to the actor and currently visible players only. Source trace:
protocol.cpp GCPkLevelSend, protocol.h PMSG_PKLEVEL; C1/plain output,7 bytes,
actor ID big-endian and one PK byte. Golden actor4800/level3: `c107f30812c003`.
The actor stays selected and server-side PK restrictions (such as vault access)
use its new PK immediately. No invented disconnect or relog packet is used.

The read-only NativeSession currently keeps F3/08 opaque, so its displayed own/
peer PK is stale until normal reentry/viewport construction. The server still
sends the source-required packet; the unfinished web client is not edited to
fake acceptance. Real reentry F3/03 offset44 exposes persisted PK3. Physical
Windows main.exe handling and browser visual acceptance remain unverified.

`node tools/testing/limited-check.mjs pk-clear` runs10 focused checks under audio:
source defaults/invalid settings, three Zen formulas, GM/VIP/clock gates,
non-killer/free/exact-price/overflow cases, SQL rollback, eight-way replay,
competing IDs and HTTP authorization. Native two-player TCP verifies custom syntax,
source packet bytes for owner/peer, one charge after a lost committed HTTP reply,
server actor continuity, vault access after clearing and real relog PK3. Shared
command-config checks cover syntax defaults/collisions. Only temporary databases
are mutated; no deployment or persistent account changes are claimed.
