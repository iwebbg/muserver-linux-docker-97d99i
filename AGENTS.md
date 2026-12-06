# MU server rebuild

Scope: native Linux TypeScript/Node.js server, PostgreSQL, separate Compose services.
Use this repository only for edits; C++ server, Downloads DarksTeam, web client and
Laravel site are read-only references. Owner authorizes autonomous implementation
and small local commits per completed step; no push is requested.

Read ROADMAP.md and docs/STATUS.md before continuing. Use relevant project skills
under .agents/skills. Keep documentation concise: current status and evidence,
not per-change narratives. Mark partial stages honestly; socket tests do not
prove full client/game compatibility.

Preserve exact legacy table AND column names/case, binary sizes and externally
visible semantics. Primary schema reference is the website's 97d99i fixture,
not the older base-server schema. PostgreSQL uses quoted mixed-case identifiers.
No automatic snake_case renames, destructive migrations or website edits.

Tests, compilers, benchmarks and service test processes must run through
`node tools/testing/limited-check.mjs <task>` using ONLY the shared audio profile:
15 decimal GB aggregate RAM, swap0, 25% host logical CPU capacity. Verify actual
cgroup limits and live shared lease before launching work. Fail closed; do not
use Docker daemon-launched containers as a way around the test-process budget.
Do not change another project's runner or remove another owner's lock.
Run only focused task tests during implementation. Run the full regression after
roughly ten completed roadmap tasks (not ten commits); track the count in
docs/STATUS.md. This cadence is the owner's instruction from the current session.

The web client is unfinished; missing features there are not server limitations.
Use the supplied C++ source and original Windows client at
`/home/zdev/Downloads/DarksTeam 97d99i Client` as additional read-only references.
Do not infer executable behavior solely from resource tables.

Protocol: binary TCP framing, fixed-width arithmetic and byte order come from
reference code/client. Fragmented/coalesced TCP input is normal. Bound buffers,
connections and output queues. Reject malformed/unsupported packets explicitly.
Game state has one authoritative owner; transactions protect durable transfers.
Keep credentials and private logs out of Git. Do not copy reference EXEs/DLLs.

Service boundaries: runtime code/config/tests/dependencies/Dockerfile live under
services/connectserver, services/dataserver, services/authserver or services/gameserver. Root owns only development tools,
Compose and documentation. No runtime source imports between service directories.
Each service has its own package lock and build context; install through the
bounded root runner. GameServer uses one process; the simulation stage will add worker_threads,
not load-balanced replicas. Mutable state has one authoritative owner.

Prettier uses the web client's rules. Keep the Husky pre-commit hook enabled;
it runs lint-staged through the shared audio runner. Use npm run format or
npm run format:check. Generated schema reference/locks remain formatter-ignored.
The bounded install task sets up Husky explicitly despite --ignore-scripts.

Operator-adjustable gameplay policy belongs in validated .env settings, forwarded
explicitly by Compose and documented in .env.example/docs/CONFIGURATION.md.
Keep large resource tables in config/shops, config/maps and config/eventitembags.
Owner clarification: multi-row DarksTeam reset/grandreset rules use operator-owned
config/commands/ResetSystem.json and GrandResetSystem.json when implemented.
Use arrays of objects with named fields preserving source values and semantics,
not positional arrays. Original .dat files are references; no runtime .dat parser
is needed for these rules. Apply the same incremental conversion to event and
other text .dat configuration tables when their systems are implemented; retain
unimplemented resource formats until then. Do not embed the rule tables in .env.
Document editable host paths, read-only container mounts and activation status;
original reference files remain read-only. Command Enable/Syntax and simple
scalar settings still use .env.
New tuning options need tests and honest activation status; do not silently
hardcode them in gameplay logic. Base class/reference constants may stay in code.
Do not port bugs from the original source: implement the correct behavior and record each correction
and each deliberately retained quirk in docs/SOURCE_BUG_FIXES.md for the final review.
