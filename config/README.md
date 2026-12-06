# Operator resources

Run `npm run config:import` once after setting `MU_SERVER_DATA_DIR` in `.env`.
The bounded importer copies supported files from the original Data folder into
these folders and **never replaces an existing file**. To import from a different
source, set `MU_CONFIG_SOURCE` for that command. Original sources stay read-only.

- `shops/`: shop0..12.txt, eight-column DarksTeam format. DataServer reads these
  copies in Compose (checked-in text uses LF line endings). Implemented NPCs currently open shops0/5/9; other files are
  retained for later NPC support. Preserve source rectangular grid anchors.
- `maps/`: Terrain1..12.att, used by GameServer in Compose. Binary files are
  ignored by Git; import them on every new checkout. Custom terrain edits belong
  here, including modified Stadium. Missing/invalid main terrain prevents start.
- `monsters/`: Monster.json/Spawns.json retain175 definitions and2156 source rows
  as named JSON. GameServer also reads active merchant/vault NPC rows here. Normal
  monster visibility is active; AI/combat/events
  remain pending. Edit directly and recreate GameServer; config:import does not
  replace these files. Field guide and placement limits: docs/MONSTERS.md.
- `gates/`: Gate.json holds the 83 gate.txt rows as named fields (flag, map, start/end
  rectangle, target gate, direction, minimum level). GameServer reads it through a
  read-only mount (MU_GATES_DIR); edit directly and recreate GameServer. Activation:
  nonzero C3/1C gate requests (docs/GATES.md).
- `commands/`: ResetSystem.json and GrandResetSystem.json contain named reset
  rules matching the original .dat defaults. DataServer loads/validates both at
  startup via a read-only mount. Reset/grandreset execute their supported subsets
  (docs/RESET.md). Edit these
  JSON files directly; config:import does not generate or overwrite them. Field
  guide: docs/CONFIGURATION.md.
- `commands/MoveSystem.json`: the 24 `/move` destinations of DarksTeam MoveSystem.dat as named fields;
  GameServer reads it through the same read-only mount. `messages/Messages.json` holds the DarksTeam command
  message texts (MSG1..MSG329, MU_MESSAGES_DIR). Edit directly and recreate GameServer.
- `eventitembags/`: original eventitembag*.txt, organized for M6/M7. Event rewards
  are not implemented; placing/editing these files does not enable drops yet.

Do not put executables, protocol keys, accounts or credentials here. Protocol
keys and item definitions remain in the external read-only `MU_SERVER_DATA_DIR`.
Base class stats/starter items remain in DataServer's character-template.ts.
Changes require recreating the owning service. This is startup configuration,
not hot reload. Numeric policy settings and client identity belong in `.env`;
see docs/CONFIGURATION.md and `.env.example`.

Event and other text .dat rule tables migrate to JSON when their consuming
systems are implemented. Existing resources retain their formats until then.

- `experience/`: ExpSystem.json (map rectangle bonus) and DynamicExpSystem.json (level/reset rate replacement, `enabled`
  = Common.ini [DynamicExpSystem] Enable, default 0) as named fields. GameServer reads them through a read-only mount
  (MU_EXPERIENCE_DIR); edit directly and recreate GameServer. Active for monster experience; semantics are assumptions
  (docs/CONFIGURATION.md).
