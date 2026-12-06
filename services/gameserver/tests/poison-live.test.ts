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
      if (account === "Audio")
        await f
          .db("Character")
          .where("Name", "PoisonHero")
          .update({ MagicList: Buffer.from([1, 0, 0, ...Array(57).fill(255)]), Energy: 100, Mana: 200, MaxMana: 200 });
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
test(
  "encrypted Poison commits once after a lost reply, rejects refresh, publishes late viewport, quiet pulses and plain expiry, then persists MP on reentry",
  { timeout: 30000 },
  async () => {
    const sim = fixture(),
      f = await worldFixture({ world: sim.world, dropSpellCostReplies: 1 }),
      clients: any[] = [];
    try {
      const connect = await clientFactory(f, sim, clients),
        c = await connect(true),
        own: { p: Buffer; s: number | null }[] = [],
        recv = c.receive.bind(c),
        { poisonRequest } = await source("/packages/protocol/src/skill-cast.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        profile = await readBundledLoginProfile(clientRoot);
      c.receive = (p: Uint8Array, s: number | null) => {
        own.push({ p: Buffer.from(p), s });
        recv(p, s);
      };
      const cast = async (mana: number) => {
        c.send(poisonRequest(512, c.outgoingSequence, profile));
        c.outgoingSequence = (c.outgoingSequence + 1) & 255;
        await until(() => c.snapshot().entry.mana === mana, "Poison MP commit missing");
      };
      await cast(158);
      assert.equal(sim.monster.viewState, 1);
      assert.ok(sim.monster.life < 500);
      const afterCast = sim.monster.life;
      assert.equal(f.spellCostAttempts.length, 2);
      assert.deepEqual(f.spellCostAttempts[0], f.spellCostAttempts[1]);
      assert.equal(own.filter(({ p }) => p[2] === 0x19)[0]!.p[6]! & 128, 128);
      const peer = await connect(true, "Other"),
        other: { p: Buffer; s: number | null }[] = [],
        peerRecv = peer.receive.bind(peer);
      assert.equal(peer.snapshot().creatures.find((m: any) => m.id === 512).rawEffects, 1);
      peer.receive = (p: Uint8Array, s: number | null) => {
        other.push({ p: Buffer.from(p), s });
        peerRecv(p, s);
      };
      for (let second = 1; second <= 18; second++) {
        sim.time(second * 1000);
        sim.world.tick();
      }
      await cast(116);
      assert.equal(own.filter(({ p }) => p[2] === 0x19).at(-1)!.p[6]! & 128, 0);
      await until(() => other.some(({ p }) => p[2] === 0x19), "peer Poison animation missing");
      assert.equal(other.filter(({ p }) => p[2] === 0x19).at(-1)!.p[6]! & 128, 0);
      for (const rows of [own, other])
        assert.ok(
          rows.filter(({ p }) => p[2] === 0x19).every(({ s }) => Number.isInteger(s)),
          "cast19 remains encrypted",
        );
      assert.ok(sim.monster.life < afterCast, "second cast still damages; poison pulses continue");
      sim.time(19000);
      sim.world.tick();
      assert.equal(sim.monster.viewState, 1);
      sim.time(20000);
      sim.world.tick();
      await until(
        () => own.some(({ p }) => p[2] === 0x1b) && other.some(({ p }) => p[2] === 0x1b),
        "Poison expiry missing",
      );
      for (const packets of [own, other])
        assert.deepEqual(
          packets.filter(({ p }) => p[2] === 0x1b).map(({ p, s }) => [p.toString("hex"), s]),
          [["c1061b010200", null]],
        );
      assert.equal(sim.monster.viewState, 0);
      c.disconnect();
      await until(
        () => ![...sim.world.actors.values()].some((a) => a.hero.Name === "PoisonHero"),
        "caster leave missing",
      );
      const again = await connect();
      assert.equal(again.snapshot().entry.mana, 116);
      assert.equal(again.snapshot().creatures.find((m: any) => m.id === 512).rawEffects, 0);
      assert.equal((await f.db("Character").where("Name", "PoisonHero").first()).Mana, 116);
      assert.equal((await auditItemLocations(f.db)).ok, true);
    } finally {
      clients.forEach((c) => c.disconnect());
      await f.close();
    }
  },
);
