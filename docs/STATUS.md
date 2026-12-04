# Current status

- M0: independent service packages/containers, bounded audio checks and
  Husky/lint-staged/Prettier. Small local commits; references stay read-only.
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
  generations/revisions cannot overwrite a new selection. Creation supports DW
  only (level1, empty inventory, Energy Ball); other templates remain pending.
- Real-client acceptance: NativeSession tests exercise creation, entry, two-player
  movement, switch and durable reconnect, including a periodic client check.
  Chromium UI test used the existing web client's compiled build f46194af5cdcfc98,
  real gateway, all four local services and temporary PostgreSQL: discovery ->
  login -> create BrowserDW -> select -> rendered Lorencia(182,128), no page errors.
  Screenshot/report: ignored .local/world-browser/lorencia.png and report.json.
  The client/reference repositories were not edited.
- Compose game profile includes AuthServer, DataServer and one GameServer;
  explicit dev-account command never replaces an existing account/password.
  Local persistent PostgreSQL18 container initialized and healthy (512MiB/1CPU),
  all25 migrations applied. Private ignored .env prepared. Account provisioning
  is available via npm run dev:account; no credentials are committed. Only the DB
  is running after provisioning; other service/container acceptance is pending.
- Interactive Docker launchers: docker/up.sh, down.sh, build.sh and menu.sh,
  plus npm docker commands. All use the game profile; target selection, literal
  argument passing, env preservation and normal volume retention are checked with
  a fake Docker executable under audio. No real build/start/stop is claimed.
- Observability: per-service JSON stdout events with LOG_LEVEL=info/debug/warn/error;
  safe context allowlist, no passwords/tokens/bodies/raw SQL errors. Dozzle v8
  adapted from uptime-app, localhost8089/dozzle with current-project filter.
  All container logs rotate at10MB x3. Bounded logger/Compose checks cover
  redaction, level filtering, localhost binding and alternate project names;
  actual Dozzle container/UI startup remains unverified.

The requested hero-entry target is achieved. This is not yet a complete playable
DarksTeam replacement: timed simulation/worker_threads, NPCs/monsters, combat,
shops/items/vault/trade/events/commands and other character creation templates
remain. Unknown gameplay requests disconnect explicitly. Process crashes may
lose the most recent unacknowledged position checkpoint (up to about one second
under healthy I/O); critical item/currency persistence is future work.

Next: M5 item definitions and inventory/equipment persistence/operations; expand
creation templates using verified original data. M6 adds the active world.
All tests, Chromium and temporary DB processes use the shared audio cgroup;
no temporary test stack is left running; the persistent development PostgreSQL
container is running. No production/site database is touched.
