# Gates and map travel

Status: active for nonzero C3/1C gate requests and skill 6 Teleport (MoveNumber 0).
Mass Teleport remains pending; /move is active (config/commands/MoveSystem.json). Data: config/gates/Gate.json (83 source rows).

Source: Gate.cpp CGate::CheckGateLevel/GetGate, UserGate.cpp gObjMoveGate/
gObjMoveGateFail, ProtocolAttack.cpp CGTeleportRecv, user.cpp RegenOk states.

Flow (World.moveGate):

- CheckGateLevel: gate must exist, the character must be on the gate's map, meet the
  entrance level (Magic Gladiator uses trunc(level/3)*2) and be within five tiles of
  the rectangle; cells of the current path reachable within two 200 ms source steps
  count. Failure clears the viewport and replies C1/1C with the current position.
- gObjMoveGate: Devil Square gates 58..61 stay silently unavailable (no invitation
  system yet). Atlans refuses Uniria/Dinorant; Icarus needs wings 12/0..12/6 or
  Dinorant and refuses Uniria and transformation rings. Destination level, open
  NPC/vault dialogs, dead characters, a second gate before F3/12 and unplaceable
  destinations fail like gObjMoveGateFail: the character stays, the viewport is
  cleared, 1C carries the current position and the actor waits for F3/12.
- Success: GetGate chooses the destination cell with rand(); like the source, its
  ten-try blocked-cell test reads Map 0 attributes (source passes mapNumber=0), and
  the tenth draw is kept. The hero map/XY/direction change, the route resets, peers
  at the origin receive the normal departure, and the reply is encrypted C3/1C
  [gate, map, x, y, direction] (the client decodes this variant only when encrypted).
- Until F3/12 arrives the traveller is hidden from others, receives no viewport,
  and movement/position/targets/merchants are ignored (source RegenOk). F3/12 is
  idempotent. Position and map persist through the existing revision checkpoint and
  leave save.

Deviation: a gate destination that is blocked or on an unloaded map refuses instead
of placing the character on it. Server text notices for level/Atlans/Icarus
refusals (Message.txt 702/1117/1604) are not sent: the localized strings are not
supplied. Blood Castle item dropping, summon cleanup on Icarus and the 10-second
teleport push protection await those systems.

Evidence: gate.test.ts compiles the actual GetGate for all 83 rows (996 states
including blocked cells and RNG draw counts); gate-travel.test.ts covers success,
refusals, Magic Gladiator, Devil Square, Atlans/Icarus and path slack; gate-live.test.ts
uses the native session with encrypted request/reply, peer viewport and reentry.
Physical Windows acceptance remains pending.

## Skill 6 Teleport

Source: CGTeleportRecv MoveNumber 0, gObjCheckTeleportArea, gObjMagicManaUse/BPUse,
gObjTeleportMagicUse. Plain scroll 485 (energy 88) learns atomically and joins Pasi
(20 of 29 rows, buy 6100/sell 2000); only Wizard/Soul Master may cast. Order:
destination within 8 tiles, map <= 16, destination attribute exactly 0 and caster
tile not safe; refusal replies encrypted C3/1C [0, map, x, y, dir] with the old
position and spends nothing. Unlearned or unaffordable casts are silent (the owner
only receives the MP/AG packet). Otherwise the existing atomic MP/AG endpoint is
charged (staff wear not applied), the encrypted 0x19 animation [6, caster, caster]
is broadcast at the old viewport, the actor moves, its own viewport is rebuilt and
peers receive normal departure/arrival. A move, death or disconnect during the SQL
wait keeps the committed cost but skips the teleport. Blood Castle gate limits,
Teleport/transformation interlocks and the post-teleport movement lock are pending.
Evidence: teleport-skill.test.ts (three world cases and native encrypted lost-reply
cast/refusal/persistence) plus the 1176 scroll-learning and 1336 price source states.
