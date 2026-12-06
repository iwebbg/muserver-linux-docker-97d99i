import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { World } from "../src/world.ts";
import { readSkillDefinitions } from "../src/skills/definitions.ts";
import { readItemDefinitions } from "../src/items/definitions.ts";
import { readMonsterResources, type Monster } from "../src/monsters.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
import { auditItemLocations } from "../../dataserver/src/items/audit.ts";
const items = await readItemDefinitions("config/items"),
  skills = await readSkillDefinitions(),
  resources = await readMonsterResources("config/monsters");
function fixture(hp = 5000) {
  const terrain = Buffer.alloc(65536),
    world = new World(
      new Map([[0, terrain]]),
      () => 0,
      undefined,
      readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }),
      undefined,
      items,
      undefined,
      () => 0,
      undefined,
      undefined,
      undefined,
      skills,
    ),
    monster: Monster = {
      id: 512,
      definition: 0,
      attributes: {
        ...resources.definitions.get(0)!,
        level: 30,
        defense: 0,
        blocking: 0,
        magicDefense: 1000000,
        moveRange: 0,
        regenTime: 60,
      },
      spawn: { section: 0, definition: 0, map: 0, distance: 0, x: 183, y: 128, direction: 0 },
      map: 0,
      x: 183,
      y: 128,
      direction: 0,
      life: hp,
      maxLife: hp,
    };
  world.monsters.set(512, monster);
  return { world, monster, terrain };
}
async function clientFactory(f: any, terrain: Buffer, clients: any[]) {
  const { NativeSession } = await source("/apps/desktop/session.ts"),
    { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
    { readSkillMetadata, readInventoryMetadata } = await source("/apps/desktop/inventory-assets.ts"),
    profile = await readBundledLoginProfile(clientRoot),
    costRows = await readSkillMetadata(join(clientRoot, "assets/client")),
    itemRows = await readInventoryMetadata(join(clientRoot, "assets/client")),
    { potionUseRequest } = await source("/packages/protocol/src/item-use.ts");
  async function connect(create = false, account = "Audio") {
    const name = account === "Audio" ? "ScrollHero" : "Observer",
      c = new NativeSession(
        { host: "127.0.0.1", port: f.csPort },
        profile,
        () => {},
        (s: string) => Buffer.from(s, "ascii"),
        new Map(costRows.map((row: any) => [row.definition, row])),
        new Map(itemRows.map((row: any) => [row.definition, row])),
        terrain,
      );
    clients.push(c);
    await c.refresh();
    await c.chooseServer(0);
    await until(() => c.snapshot().phase === "login", "login missing");
    c.login(account, "TestPass");
    await until(() => c.snapshot().phase === "characters", "roster missing");
    if (create) {
      c.createCharacter(name, 0);
      await until(() => c.snapshot().characters.length === 1, "create missing");
      if (account === "Audio") {
        const bytes = Buffer.alloc(760, 255);
        [481, 483, 490, 483].forEach((def, offset) =>
          Buffer.from([def & 255, 0, 0, 0, 0, 0x33, offset + 1, 128, 17, 29]).copy(bytes, (12 + offset) * 10),
        );
        await f.db("Character").where("Name", name).update({ Inventory: bytes, Energy: 104 });
      }
    }
    c.chooseCharacter(0);
    await until(
      () =>
        c.snapshot().phase === "selected" &&
        c.snapshot().inventory !== null &&
        c.snapshot().creatures?.some((m: any) => m.id === 512) &&
        c.snapshot().skills !== null &&
        c.snapshot().speeds !== null,
      "entry missing",
    );
    return c;
  }
  return {
    connect,
    use: (c: any, slot: number) => {
      c.send(potionUseRequest(slot, c.outgoingSequence, profile));
      c.outgoingSequence = (c.outgoingSequence + 1) & 255;
    },
  };
}
test(
  "native encrypted scroll use teaches three skills durably before deletion, preserves peers and enables an actual learned cast after a lost reply",
  { timeout: 30000 },
  async () => {
    const sim = fixture(),
      f = await worldFixture({ world: sim.world, dropScrollReplies: 1 }),
      clients: any[] = [];
    try {
      const { connect, use } = await clientFactory(f, sim.terrain, clients),
        c = await connect(true),
        peer = await connect(true, "Other"),
        packets: Buffer[] = [],
        peerPackets: Buffer[] = [],
        recv = c.receive.bind(c),
        peerRecv = peer.receive.bind(peer);
      c.receive = (p: Uint8Array, s: number | null) => {
        packets.push(Buffer.from(p));
        recv(p, s);
      };
      peer.receive = (p: Uint8Array, s: number | null) => {
        peerPackets.push(Buffer.from(p));
        peerRecv(p, s);
      };
      const before = await f.db("Character").where("Name", "ScrollHero").first();
      for (const [offset, id] of [2, 4, 11].entries()) {
        packets.length = 0;
        use(c, 12 + offset);
        await until(
          () =>
            c.snapshot().skills.some((s: any) => s.definition === id) &&
            !c.snapshot().inventory.some((i: any) => i.slot === 12 + offset),
          "learned skill/deletion missing",
        );
        assert.deepEqual(
          packets.filter((p) => p[2] === 0xf3 || p[2] === 0x28).map((p) => p.toString("hex")),
          [
            Buffer.from([0xc1, 8, 0xf3, 0x11, 0xfe, offset + 1, id, 0]).toString("hex"),
            Buffer.from([0xc1, 5, 0x28, 12 + offset, 1]).toString("hex"),
          ],
        );
      }
      assert.deepEqual(f.scrollAttempts[0], f.scrollAttempts[1]);
      assert.equal(f.scrollAttempts.length, 4);
      const row = await f.db("Character").where("Name", "ScrollHero").first(),
        expectedInv = Buffer.from(before.Inventory),
        expectedMagic = Buffer.from(before.MagicList);
      expectedInv.fill(255, 120, 150);
      [2, 4, 11].forEach((id, i) => expectedMagic.set([id, 0, 0], (i + 1) * 3));
      assert.deepEqual(row, { ...before, Inventory: expectedInv, MagicList: expectedMagic });
      assert.equal((await auditItemLocations(f.db)).ok, true);
      assert.equal(
        peerPackets.filter((p) => p[2] === 0xf3 || p[2] === 0x28).length,
        0,
        "learning packets remain private",
      );
      packets.length = 0;
      use(c, 15);
      await until(() => packets.some((p) => p.toString("hex") === "c10528ff01"), "duplicate refusal missing");
      assert.deepEqual(await f.db("Character").where("Name", "ScrollHero").first(), row);
      c.castAtMonster(2, 512);
      await until(
        () => c.snapshot().entry.mana === 57 && c.snapshot().targetSkill?.pending === false,
        "newly learned Fire Ball cast missing",
      );
      assert.ok(sim.monster.life < 5000);
      c.disconnect();
      await until(
        () => ![...sim.world.actors.values()].some((a) => a.hero.Name === "ScrollHero"),
        "disconnect cleanup missing",
      );
      const again = await connect();
      assert.deepEqual(
        again.snapshot().skills.map((s: any) => s.definition),
        [17, 2, 4, 11],
      );
      assert.equal(again.snapshot().entry.mana, 57);
      assert.equal(again.snapshot().inventory.length, 1);
    } finally {
      clients.forEach((c) => c.disconnect());
      await f.close();
    }
  },
);
test(
  "two lost learning replies close the session without a cosmetic success; reconnect recovers one learned skill and one consumed serial",
  { timeout: 30000 },
  async () => {
    const sim = fixture(),
      f = await worldFixture({ world: sim.world, dropScrollReplies: 2 }),
      clients: any[] = [];
    try {
      const { connect, use } = await clientFactory(f, sim.terrain, clients),
        c = await connect(true),
        packets: Buffer[] = [],
        recv = c.receive.bind(c);
      c.receive = (p: Uint8Array, s: number | null) => {
        packets.push(Buffer.from(p));
        recv(p, s);
      };
      use(c, 13);
      await until(
        () => ![...sim.world.actors.values()].some((a) => a.hero.Name === "ScrollHero"),
        "ambiguous learning disconnect missing",
      );
      assert.equal(packets.filter((p) => p[2] === 0xf3 || p[2] === 0x28).length, 0);
      assert.equal(f.scrollAttempts.length, 2);
      assert.deepEqual(f.scrollAttempts[0], f.scrollAttempts[1]);
      const again = await connect();
      assert.deepEqual(
        again.snapshot().skills.map((s: any) => s.definition),
        [17, 4],
      );
      assert.equal(again.snapshot().inventory.length, 3);
      assert.equal(
        again.snapshot().inventory.some((i: any) => i.slot === 13),
        false,
      );
      assert.equal((await auditItemLocations(f.db)).ok, true);
    } finally {
      clients.forEach((c) => c.disconnect());
      await f.close();
    }
  },
);
