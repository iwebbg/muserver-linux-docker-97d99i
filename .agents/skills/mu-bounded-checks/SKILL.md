---
name: mu-bounded-checks
description: Run focused tests, compilers or service checks for this repository under the shared audio cgroup profile.
---

Use `node tools/testing/limited-check.mjs <task>`. The runner must acquire the
shared audio lease used by the web client and verify kernel limits before work:
RAM <=15 decimal GB, swap0, CPU <=25% logical host capacity, bounded process count
and runtime. Child tests independently verify the live lease and cgroup.
If the runner cannot enforce limits, stop dependent checks and report the exact
failure; never run an unrestricted fallback. Do not delete foreign/stale locks.
Docker daemon containers do not inherit the launching process cgroup: use a
verified container parent/budget or an in-scope PostgreSQL process instead.
Run focused behavioral checks, preserve resource receipts under ignored .local/,
and report tests separately from live client/website acceptance.
