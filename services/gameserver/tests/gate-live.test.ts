import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { World } from "../src/world.ts";
import { readGates } from "../src/gates.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
import { auditItemLocations } from "../../dataserver/src/items/audit.ts";
test(
  "encrypted gate request moves Lorencia to Dungeon, waits for F3/12, shows the traveller to peers and persists the map on reentry",
  { timeout: 30000 },
  async () => {
    const terrain = new Map([0, 1].map((map) => [map, Buffer.alloc(65536)])),
      world = new World(terrain, undefined, undefined, readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }));
    world.enableGates(await readGates("config/gates"), () => 0);
    const f = await worldFixture({ world }),
      clients: any[] = [];
    try {
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        { gateTeleportRequest } = await source("/packages/protocol/src/teleport.ts"),
        { mapTransferAcknowledgement } = await source("/packages/protocol/src/map-travel.ts"),
        profile = await readBundledLoginProfile(clientRoot),
        connect = async (account: string, name: string, map: number, x: number, y: number, create = true) => {
          const c = new NativeSession(
            { host: "127.0.0.1", port: f.csPort },
            profile,
            () => {},
            (s: string) => Buffer.from(s, "ascii"),
            undefined,
            undefined,
            terrain.get(0),
          );
          clients.push(c);
          const rows: { p: Buffer; s: number | null }[] = [],
            recv = c.receive.bind(c);
          c.receive = (p: Uint8Array, s: number | null) => {
            rows.push({ p: Buffer.from(p), s });
            recv(p, s);
          };
          await c.refresh();
          await c.chooseServer(0);
          await until(() => c.snapshot().phase === "login", "login missing");
          c.login(account, "TestPass");
          await until(() => c.snapshot().phase === "characters", "roster missing");
          if (create) {
            c.createCharacter(name, 0);
            await until(() => c.snapshot().characters.length === 1, "create missing");
            await f.db("Character").where("Name", name).update({ MapNumber: map, MapPosX: x, MapPosY: y, cLevel: 50 });
          }
          c.chooseCharacter(0);
          await until(
            () => c.snapshot().phase === "selected" && c.snapshot().inventory !== null,
            name + " entry missing",
          );
          return { c, rows };
        },
        dungeon = await connect("Other", "Observer", 1, 108, 247),
        mover = await connect("Audio", "GateHero", 0, 122, 232);
      mover.c.send(gateTeleportRequest(1, mover.c.outgoingSequence, profile));
      mover.c.outgoingSequence = (mover.c.outgoingSequence + 1) & 255;
      await until(() => mover.rows.some(({ p }) => p[2] === 0x1c), "gate reply missing");
      const reply = mover.rows.find(({ p }) => p[2] === 0x1c)!;
      assert.equal(reply.p.toString("hex"), "c108" + "1c" + "01" + "01" + "6b" + "f7" + "01");
      assert.ok(Number.isInteger(reply.s), "gate reply is encrypted C3");
      // The native session acknowledges automatically; a repeated F3/12 must be harmless.
      mover.c.send(mapTransferAcknowledgement(profile.rolling));
      await until(
        () => dungeon.rows.some(({ p }) => p[3] === 0x12 && p.includes(Buffer.from("GateHero"))),
        "peer viewport missing",
      );
      assert.ok(mover.rows.some(({ p }) => p[3] === 0x12 && p.includes(Buffer.from("Observer"))));
      mover.c.disconnect();
      await until(() => ![...world.actors.values()].some((a) => a.hero.Name === "GateHero"), "leave missing");
      const row = await f.db("Character").where("Name", "GateHero").first();
      assert.deepEqual([row.MapNumber, row.MapPosX, row.MapPosY], [1, 107, 247]);
      const again = await connect("Audio", "GateHero", 1, 107, 247, false);
      assert.equal(again.c.snapshot().entry.map ?? 1, 1);
      assert.equal((await auditItemLocations(f.db)).ok, true);
    } finally {
      clients.forEach((c) => c.disconnect());
      await f.close();
    }
  },
);
