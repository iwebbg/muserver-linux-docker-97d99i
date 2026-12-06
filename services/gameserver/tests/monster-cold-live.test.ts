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
  let now = 0;
  const terrain = Buffer.alloc(65536),
    world = new World(
      new Map([[0, terrain]]),
      () => now,
      undefined,
      readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }),
      () => 0,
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
        attribute: 0,
        level: 30,
        defense: 0,
        blocking: 0,
        magicDefense: 1000000,
        moveRange: 0,
        regenTime: 1,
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
  return {
    world,
    monster,
    terrain,
    time: (value: number) => {
      now = value;
    },
  };
}

async function clientFactory(f: any, sim: ReturnType<typeof fixture>, clients: any[]) {
  const { NativeSession } = await source("/apps/desktop/session.ts"),
    { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
    profile = await readBundledLoginProfile(clientRoot);
  return async (create = false, account = "Audio") => {
    const c = new NativeSession(
      { host: "127.0.0.1", port: f.csPort },
      profile,
      () => {},
      (s: string) => Buffer.from(s, "ascii"),
      undefined,
      undefined,
      sim.terrain,
    );
    clients.push(c);
    await c.refresh();
    await c.chooseServer(0);
    await until(() => c.snapshot().phase === "login", "login missing");
    c.login(account, "TestPass");
    await until(() => c.snapshot().phase === "characters", "roster missing");
    if (create) {
      c.createCharacter(account === "Audio" ? "ColdHero" : "Observer", 0);
      await until(() => c.snapshot().characters.length === 1, "create missing");
    }
    c.chooseCharacter(0);
    await until(
      () =>
        c.snapshot().phase === "selected" &&
        c.snapshot().creatures?.some((m: any) => m.id === 512) &&
        c.snapshot().inventory !== null,
      "monster viewport missing",
    );
    return c;
  };
}
const resourcesOf = (row: any) =>
  Object.fromEntries(
    [
      "Inventory",
      "MagicList",
      "Life",
      "MaxLife",
      "Mana",
      "MaxMana",
      "Money",
      "Experience",
      "cLevel",
      "LevelUpPoint",
    ].map((key) => [key, row[key]]),
  );
test(
  "prepared cold survives caster departure, reaches late native viewport and cancels plain1B once for both viewers without resource costs",
  { timeout: 30000 },
  async () => {
    const sim = fixture(),
      f = await worldFixture({ world: sim.world, dropFirstCombatCostReply: true }),
      clients: any[] = [];
    try {
      const connect = await clientFactory(f, sim, clients),
        c = await connect(true),
        own: { p: Buffer; s: number | null }[] = [],
        recv = c.receive.bind(c);
      c.receive = (p: Uint8Array, s: number | null) => {
        own.push({ p: Buffer.from(p), s });
        recv(p, s);
      };
      const caster = [...sim.world.actors.values()][0]!,
        before = await f.db("Character").where("Name", "ColdHero").first();
      assert.equal(sim.world.monsterCold({ ...sim.monster }, caster), false);
      assert.equal(sim.world.monsterCold(sim.monster, { ...caster }), false);
      assert.equal(sim.world.monsterCold(sim.monster, caster), true);
      const peer = await connect(true, "Other"),
        other: { p: Buffer; s: number | null }[] = [],
        peerRecv = peer.receive.bind(peer);
      assert.equal(peer.snapshot().creatures.find((m: any) => m.id === 512).rawEffects, 2);
      peer.receive = (p: Uint8Array, s: number | null) => {
        other.push({ p: Buffer.from(p), s });
        peerRecv(p, s);
      };
      for (let second = 1; second <= 9; second++) {
        sim.time(second * 1000);
        sim.world.tick();
      }
      assert.equal(sim.world.monsterCold(sim.monster, caster), false, "repeat application must not refresh");
      sim.time(9999);
      sim.world.tick();
      assert.equal(own.filter(({ p }) => p[2] === 0x1b).length, 0);
      sim.time(10000);
      sim.world.tick();
      await until(
        () => own.some(({ p }) => p[2] === 0x1b) && other.some(({ p }) => p[2] === 0x1b),
        "cold expiry missing",
      );
      for (const packets of [own, other])
        assert.deepEqual(
          packets.filter(({ p }) => p[2] === 0x1b).map(({ p, s }) => [p.toString("hex"), s]),
          [["c1061b070200", null]],
        );
      assert.equal(sim.monster.viewState, 0);
      assert.deepEqual([sim.monster.x, sim.monster.y, sim.monster.life], [183, 128, 500]);
      assert.equal(f.combatCostAttempts.length, 0);
      assert.equal(f.spellCostAttempts.length, 0);
      assert.deepEqual(resourcesOf(await f.db("Character").where("Name", "ColdHero").first()), resourcesOf(before));
      peer.disconnect();
      await until(() => ![...sim.world.actors.values()].some((a) => a.hero.Name === "Observer"), "peer leave missing");
      const late = await connect(false, "Other");
      assert.equal(late.snapshot().creatures.find((m: any) => m.id === 512).rawEffects, 0);
      const afterRespawn: Buffer[] = [],
        lateRecv = late.receive.bind(late);
      late.receive = (p: Uint8Array, s: number | null) => {
        afterRespawn.push(Buffer.from(p));
        lateRecv(p, s);
      };
      assert.equal(sim.world.monsterCold(sim.monster, caster), true);
      c.disconnect();
      await until(() => !sim.world.actors.has(caster.id), "caster departure missing");
      for (let second = 11; second <= 20; second++) {
        sim.time(second * 1000);
        sim.world.tick();
      }
      assert.equal(sim.monster.viewState, 0, "status duration does not require the caster to remain online");
      await until(() => afterRespawn.filter((p) => p[2] === 0x1b).length === 1, "departure expiry missing");
      afterRespawn.length = 0;
      const observer = [...sim.world.actors.values()].find((a) => a.hero.Name === "Observer")!,
        old = sim.monster;
      assert.equal(sim.world.monsterCold(old, observer), true);
      old.life = 0;
      sim.world.combat.deaths.set(old, 20000);
      sim.time(22000);
      sim.world.tick();
      assert.equal(sim.world.monsters.get(512), old);
      sim.time(22001);
      sim.world.tick();
      const reborn = sim.world.monsters.get(512)!;
      assert.notEqual(reborn, old);
      assert.equal(reborn.viewState, 0, "fresh monster must not inherit the spread cold viewport bit");
      assert.equal(sim.world.monsterCold(old, observer), false);
      for (let second = 23; second <= 33; second++) {
        sim.time(second * 1000);
        sim.world.tick();
      }
      await new Promise((yes) => setImmediate(yes));
      assert.equal(
        afterRespawn.filter((p) => p[2] === 0x1b).length,
        0,
        "old status cannot cancel on a reused monster ID",
      );
      assert.equal((await auditItemLocations(f.db)).ok, true);
    } finally {
      clients.forEach((c) => c.disconnect());
      await f.close();
    }
  },
);
