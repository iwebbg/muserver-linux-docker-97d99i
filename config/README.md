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
- `eventitembags/`: original eventitembag*.txt, organized for M6/M7. Event rewards
  are not implemented; placing/editing these files does not enable drops yet.

Do not put executables, protocol keys, accounts or credentials here. Protocol
keys and item definitions remain in the external read-only `MU_SERVER_DATA_DIR`.
Base class stats/starter items remain in DataServer's character-template.ts.
Changes require recreating the owning service. This is startup configuration,
not hot reload. Numeric policy settings and client identity belong in `.env`;
see docs/CONFIGURATION.md and `.env.example`.
