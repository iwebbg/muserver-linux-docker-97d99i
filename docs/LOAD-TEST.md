# M8 protocol load acceptance

Owner-requested final acceptance:200–300 simultaneous simulated players exercising
implemented gameplay through real public protocol sessions. This is planned work;
no capacity or300-player stability result is claimed yet.

## Harness and workload

Use distinct fixture accounts/heroes and real discovery, encrypted login,
selection and TCP game packets. Consume replies and assert protocol/state outcomes;
a connected socket or a successful write is not a successful player action.
All reference files and clients stay read-only. Use an isolated temporary database,
never persistent player accounts, the website database or public servers.

Ramp through25,50,100,200 and300 selected players. Exercise both players spread
across available maps and a dense group sharing viewports. Include an idle baseline
and concurrent movement, turn/chat, NPC/shop, inventory/equipment, vault/PIN/money,
trade, combat/skills, pickup/drops, death/respawn, commands and party/guild/event
workloads as their implementations land. Record unsupported paths explicitly;
the final full-game acceptance must not silently omit them. Use realistic bounded
action rates and independent seeded schedules, not only synchronized packet bursts.

Add reconnect waves, abrupt socket closure, fragmented/coalesced input, slow
readers and bounded invalid requests. Exercise lost internal replies and controlled
service restart separately, checking durable acknowledgements and recovery.
Malformed-client cases must not dominate the ordinary gameplay capacity run.

## Measurements and correctness

Collect actual active-player count, action attempts/success/refusal/error counts,
response latency p50/p95/p99, disconnect reasons, world tick/event-loop lag,
worker queue depth/refusals/deadlines, CPU/RAM trend, socket output queues and
PostgreSQL pool waits/transaction failures/deadlocks. Keep load-generator CPU/RAM
visible so a saturated generator cannot masquerade as server capacity.

Audit final sessions, balances, inventories, serial locations, trade ownership and
progression against expected outcomes. No duplicate/lost acknowledged transfers,
negative balances, overlapping ownership, stale-session writes, unexpected crashes,
OOMs or unhandled errors are acceptable. Expected policy refusals are distinct
from infrastructure failures. Define and document numeric latency/tick/memory
acceptance thresholds before the measured final run; do not choose them afterward
to match observed results.

Use a sustained mixed workload (target60 minutes after ramp), plus shorter targeted
burst/restart scenarios. Save a reproducible report with commit/config hashes,
seed, workload distribution, actual player counts, durations, metrics and resource
receipts. Avoid credentials and raw private packets in committed reports.

## Resource bounds and acceptance limits

Every generator, service, worker and temporary database process must run through
the shared audio runner under its live verified lease:15 decimal GB aggregate
RAM, swap0,25% host logical CPU capacity. A Docker client does not constrain
daemon-launched containers; use in-scope service processes or an independently
verified container parent that enforces the same aggregate budget. No unrestricted
fallback is allowed.

Results describe this measured hardware/resource profile and workload, not an
unqualified production player limit. Protocol load acceptance complements original
Windows/client rendering and website acceptance; those remain separate M8 checks.
