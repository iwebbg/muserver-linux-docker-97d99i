import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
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
      c.createCharacter(account === "Audio" ? "PoisonHero" : "Observer", 0);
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
  "prepared poison+Ice reach late native viewport; silent monster pulses preserve resources, expire1B before cold and fence respawn",
  { timeout: 30000 },
  async () => {
    const sim = fixture(1000),
      f = await worldFixture({ world: sim.world, dropFirstCombatCostReply: true }),
      clients: any[] = [];
    try {
      const connect = await clientFactory(f, sim, clients),
        c = await connect(true),
        own: { p: Buffer; s: number | null }[] = [],
        recv = c.receive.bind(c),
        caster = [...sim.world.actors.values()][0]!,
        before = await f.db("Character").where("Name", "PoisonHero").first();
      c.receive = (p: Uint8Array, s: number | null) => {
        own.push({ p: Buffer.from(p), s });
        recv(p, s);
      };
      assert.equal(sim.world.monsterPoison({ ...sim.monster }, caster), false);
      assert.equal(sim.world.monsterPoison(sim.monster, { ...caster }), false);
      assert.equal(sim.world.monsterPoison(sim.monster, caster), true);
      assert.equal(sim.world.monsterCold(sim.monster, caster), true);
      const peer = await connect(true, "Other"),
        other: { p: Buffer; s: number | null }[] = [],
        peerRecv = peer.receive.bind(peer);
      assert.equal(peer.snapshot().creatures.find((m: any) => m.id === 512).rawEffects, 3);
      peer.receive = (p: Uint8Array, s: number | null) => {
        other.push({ p: Buffer.from(p), s });
        peerRecv(p, s);
      };
      for (let second = 1; second <= 19; second++) {
        sim.time(second * 1000);
        sim.world.tick();
      }
      assert.equal(sim.world.monsterPoison(sim.monster, caster), false, "repeat does not refresh");
      assert.equal(own.filter(({ p }) => p[2] === 0x1b).length, 0);
      sim.time(20000);
      sim.world.tick();
      await until(
        () => own.some(({ p }) => p[2] === 0x1b) && other.some(({ p }) => p[2] === 0x1b),
        "poison cancel missing",
      );
      assert.equal(sim.monster.life, 810);
      assert.equal(sim.monster.viewState, 2);
      assert.equal(sim.world.monsterColdActive(sim.monster), true);
      for (const rows of [own, other]) {
        assert.deepEqual(
          rows.filter(({ p }) => p[2] === 0x1b).map(({ p, s }) => [p.toString("hex"), s]),
          [["c1061b010200", null]],
        );
        assert.equal(
          rows.filter(({ p }) => [0x15, 0x17, 0x19, 0xf3].includes(p[2]!)).length,
          0,
          "ordinary monster poison never fabricates damage/cast/death/HP packets",
        );
      }
      assert.equal(f.combatCostAttempts.length, 0);
      assert.equal(f.spellCostAttempts.length, 0);
      assert.deepEqual(resourcesOf(await f.db("Character").where("Name", "PoisonHero").first()), resourcesOf(before));
      c.disconnect();
      await until(() => !sim.world.actors.has(caster.id), "caster departure missing");
      for (let second = 21; second <= 29; second++) {
        sim.time(second * 1000);
        sim.world.tick();
      }
      assert.equal(sim.monster.viewState, 2);
      sim.time(30000);
      sim.world.tick();
      await until(() => other.filter(({ p }) => p[2] === 0x1b).length === 2, "cold priority expiry missing");
      assert.deepEqual(
        other.filter(({ p }) => p[2] === 0x1b).map(({ p, s }) => [p.toString("hex"), s]),
        [
          ["c1061b010200", null],
          ["c1061b070200", null],
        ],
      );
      const observer = [...sim.world.actors.values()][0]!;
      assert.equal(sim.world.monsterPoison(sim.monster, observer), true);
      assert.equal(sim.world.monsterCold(sim.monster, observer), true);
      sim.monster.life = 0;
      sim.world.combat.deaths.set(sim.monster, 30000);
      sim.time(32001);
      sim.world.tick();
      const reborn = sim.world.monsters.get(512)!;
      assert.notEqual(reborn, sim.monster);
      assert.equal(reborn.viewState, 0);
      const prior = other.filter(({ p }) => p[2] === 0x1b).length;
      for (let second = 33; second <= 65; second++) {
        sim.time(second * 1000);
        sim.world.tick();
      }
      assert.equal(reborn.life, 1000);
      assert.equal(other.filter(({ p }) => p[2] === 0x1b).length, prior);
      assert.equal(sim.world.monsterPoison(reborn, observer), true);
      peer.disconnect();
      await until(() => !sim.world.actors.has(observer.id), "poison owner departure missing");
      sim.time(66000);
      sim.world.tick();
      sim.time(67000);
      sim.world.tick();
      assert.equal(reborn.life, 970, "poison HP continues after caster disconnect without transferring credit");
      for (let second = 68; second <= 85; second++) {
        sim.time(second * 1000);
        sim.world.tick();
      }
      assert.equal(reborn.life, 810);
      assert.equal(reborn.viewState, 0);
      assert.equal((await auditItemLocations(f.db)).ok, true);
    } finally {
      clients.forEach((c) => c.disconnect());
      await f.close();
    }
  },
);
