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
function fixture(hp = 500) {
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
    costs = new Map(costRows.map((row: any) => [row.definition, row])),
    speed = new Map(itemRows.map((row: any) => [row.definition, row]));
  return async (create = false, all = false, staff = false, account = "Audio") => {
    const name = account === "Audio" ? "SpellHero" : "Observer";
    const c = new NativeSession(
      { host: "127.0.0.1", port: f.csPort },
      profile,
      () => {},
      (s: string) => Buffer.from(s, "ascii"),
      costs,
      speed,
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
      const update: any = {};
      if (all) {
        const magic = Buffer.alloc(60, 255);
        [17, 4, 11, 2].forEach((id, slot) => magic.set([id, 0, 0], slot * 3));
        update.MagicList = magic;
      }
      if (staff) {
        const inventory = Buffer.alloc(760, 255);
        Buffer.from([160, 0, 10, 0, 10, 174, 97, 0, 17, 29]).copy(inventory);
        Object.assign(update, { Inventory: inventory, Strength: 30 });
      }
      if (Object.keys(update).length) await f.db("Character").where("Name", name).update(update);
    }
    c.chooseCharacter(0);
    await until(
      () =>
        c.snapshot().phase === "selected" &&
        c.snapshot().inventory !== null &&
        c.snapshot().creatures?.some((m: any) => m.id === 512) &&
        c.snapshot().speeds !== null,
      "entry missing",
    );
    return c;
  };
}
test(
  "all four native targeted spells atomically spend MP/staff wear, animate through C3/19 and persist reentry after a lost cost reply",
  { timeout: 30000 },
  async () => {
    const sim = fixture(),
      f = await worldFixture({ world: sim.world, dropSpellCostReplies: 1 }),
      clients: any[] = [];
    try {
      const connect = await clientFactory(f, sim.terrain, clients),
        c = await connect(true, true, true),
        before = await f.db("Character").where("Name", "SpellHero").first(),
        packets: { p: Buffer; s: number | null }[] = [],
        recv = c.receive.bind(c);
      c.receive = (p: Uint8Array, s: number | null) => {
        packets.push({ p: Buffer.from(p), s });
        recv(p, s);
      };
      const observer = await connect(true, false, false, "Other"),
        peer: { p: Buffer; s: number | null }[] = [],
        peerReceive = observer.receive.bind(observer);
      observer.receive = (p: Uint8Array, s: number | null) => {
        peer.push({ p: Buffer.from(p), s });
        peerReceive(p, s);
      };
      let mana = 60,
        hp = 500;
      for (const [slot, id] of [17, 4, 11, 2].entries()) {
        packets.length = 0;
        c.castAtMonster(slot, 512);
        await until(
          () => c.snapshot().targetSkill?.pending === false && c.snapshot().entry.mana === mana - skills.get(id)!.mana,
          "cast missing",
        );
        mana -= skills.get(id)!.mana;
        assert.ok(sim.monster.life < hp);
        hp = sim.monster.life;
        const row = await f.db("Character").where("Name", "SpellHero").first();
        assert.equal(row.Mana, mana);
        assert.equal(row.Inventory[2], 9 - slot);
        assert.deepEqual(row.Inventory.subarray(3, 10), before.Inventory.subarray(3, 10));
        const wear = packets.findIndex(({ p }) => p[2] === 0x2a),
          cast = packets.findIndex(({ p }) => p[2] === 0x19),
          damage = packets.findIndex(({ p }) => p[2] === 0x15),
          resource = packets.findIndex(({ p }) => p[2] === 0x27);
        assert.ok(wear >= 0 && wear < cast && cast < damage && damage < resource);
        assert.equal(typeof packets[cast]!.s, "number");
        assert.equal(packets[cast]!.p[3], id);
        assert.equal((await auditItemLocations(f.db)).ok, true);
        if (slot < 3) await new Promise((yes) => setTimeout(yes, 320));
      }
      assert.deepEqual(f.spellCostAttempts[0], f.spellCostAttempts[1]);
      assert.equal(f.spellCostAttempts.length, 5);
      await until(() => peer.filter(({ p }) => p[2] === 0x19).length === 4, "peer spell animation missing");
      assert.deepEqual(
        peer.filter(({ p }) => p[2] === 0x19).map(({ p, s }) => [p[3], typeof s]),
        [17, 4, 11, 2].map((id) => [id, "number"]),
      );
      assert.equal(peer.filter(({ p }) => p[2] === 0x27).length, 0, "caster MP updates are private");
      const saved = await f.db("Character").where("Name", "SpellHero").first();
      await f.restartGame(fixture().world);
      const again = await connect();
      assert.equal(again.snapshot().entry.mana, mana);
      assert.deepEqual((await f.db("Character").where("Name", "SpellHero").first()).Inventory, saved.Inventory);
    } finally {
      clients.forEach((c) => c.disconnect());
      await f.close();
    }
  },
);
test(
  "native lethal Energy Ball preserves the pre-level-up MP result and sends27 after death/EXP",
  { timeout: 30000 },
  async () => {
    const sim = fixture(1),
      f = await worldFixture({ world: sim.world, dropSpellCostReplies: 1, dropFirstExperienceReply: true }),
      clients: any[] = [];
    try {
      const connect = await clientFactory(f, sim.terrain, clients),
        c = await connect(true),
        packets: { p: Buffer; s: number | null }[] = [],
        recv = c.receive.bind(c);
      c.receive = (p: Uint8Array, s: number | null) => {
        packets.push({ p: Buffer.from(p), s });
        recv(p, s);
      };
      c.castAtMonster(0, 512);
      await until(
        () =>
          c.snapshot().characters.find((row: any) => row.slot === c.snapshot().selectedSlot)?.level === 2 &&
          c.snapshot().entry.mana === 59,
        "lethal spell level-up missing",
      );
      const row = await f.db("Character").where("Name", "SpellHero").first();
      assert.equal(row.cLevel, 2);
      assert.equal(row.MaxMana, 62);
      assert.equal(row.Mana, 59);
      assert.equal(sim.monster.life, 0);
      const ops = packets.map(({ p }) => p[2]);
      assert.ok(
        ops.indexOf(0x19) < ops.indexOf(0x17) &&
          ops.indexOf(0x17) < ops.indexOf(0x16) &&
          ops.indexOf(0x16) < ops.indexOf(0x27),
      );
      assert.deepEqual(f.spellCostAttempts[0], f.spellCostAttempts[1]);
      assert.equal(f.experienceAttempts.length, 2);
      assert.deepEqual(f.experienceAttempts[0], f.experienceAttempts[1]);
      await f.restartGame(fixture().world);
      const again = await connect();
      assert.equal(again.snapshot().entry.mana, 59);
    } finally {
      clients.forEach((c) => c.disconnect());
      await f.close();
    }
  },
);
test(
  "two lost cast-cost replies debit once without uncommitted damage; reconnect restores authoritative MP/staff",
  { timeout: 30000 },
  async () => {
    const sim = fixture(),
      f = await worldFixture({ world: sim.world, dropSpellCostReplies: 2 }),
      clients: any[] = [];
    try {
      const connect = await clientFactory(f, sim.terrain, clients),
        c = await connect(true, false, true);
      c.castAtMonster(0, 512);
      await until(
        async () =>
          sim.world.actors.size === 0 &&
          (await f.db("MEMB_STAT").where("memb___id", "Audio").first()).ConnectStat === 0,
        "ambiguous cast disconnect missing",
      );
      assert.equal(sim.monster.life, 500);
      assert.equal(f.spellCostAttempts.length, 2);
      assert.deepEqual(f.spellCostAttempts[0], f.spellCostAttempts[1]);
      const row = await f.db("Character").where("Name", "SpellHero").first();
      assert.equal(row.Mana, 59);
      assert.equal(row.Inventory[2], 9);
      const again = await connect();
      assert.equal(again.snapshot().entry.mana, 59);
      again.castAtMonster(0, 512);
      await until(
        () => again.snapshot().targetSkill?.pending === false && again.snapshot().entry.mana === 58,
        "retry after reconnect missing",
      );
      assert.ok(sim.monster.life < 500);
      assert.equal((await f.db("Character").where("Name", "SpellHero").first()).Inventory[2], 8);
      assert.equal((await auditItemLocations(f.db)).ok, true);
    } finally {
      clients.forEach((c) => c.disconnect());
      await f.close();
    }
  },
);
