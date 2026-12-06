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
      readSimulationSettings(),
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
  return {
    world,
    monster,
    terrain,
    time: (value: number) => {
      now = value;
    },
  };
}

async function clientFactory(f: any, sim: ReturnType<typeof fixture>, clients: any[], lightning = false) {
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
      c.createCharacter(account === "Audio" ? "PushHero" : "Observer", 0);
      await until(() => c.snapshot().characters.length === 1, "create missing");
    }
    if (create && lightning && account === "Audio")
      await f
        .db("Character")
        .where("Name", "PushHero")
        .update({ MagicList: Buffer.from([3, 0, 0, ...Array(57).fill(255)]) });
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
for (const lightning of [false, true])
  test(
    `${lightning ? "encrypted Lightning" : "prepared world"} message2 emits plain11 after strict150ms to both native viewers; late reentry sees authoritative XY without resource mutation beyond the cast`,
    { timeout: 30000 },
    async () => {
      const sim = fixture(),
        f = await worldFixture({
          world: sim.world,
          dropFirstCombatCostReply: true,
          dropSpellCostReplies: lightning ? 1 : 0,
        }),
        clients: any[] = [];
      try {
        const connect = await clientFactory(f, sim, clients, lightning),
          c = await connect(true),
          peer = await connect(true, "Other"),
          own: { p: Buffer; s: number | null }[] = [],
          other: { p: Buffer; s: number | null }[] = [],
          recv = c.receive.bind(c),
          peerRecv = peer.receive.bind(peer);
        c.receive = (p: Uint8Array, s: number | null) => {
          own.push({ p: Buffer.from(p), s });
          recv(p, s);
        };
        peer.receive = (p: Uint8Array, s: number | null) => {
          other.push({ p: Buffer.from(p), s });
          peerRecv(p, s);
        };
        c.idleDirection(1);
        await until(() => own.some(({ p }) => p[2] === 0x18 && p[5] === 1), "real native direction marker missing");
        own.length = 0;
        other.length = 0;
        const caster = [...sim.world.actors.values()].find((a) => a.hero.Name === "PushHero")!,
          before = await f.db("Character").where("Name", "PushHero").first();
        assert.equal(sim.world.monsterKnockback({ ...sim.monster }, caster), false);
        assert.equal(sim.world.monsterKnockback(sim.monster, { ...caster }), false);
        if (lightning) {
          const { lightningRequest } = await source("/packages/protocol/src/skill-cast.ts"),
            { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
            profile = await readBundledLoginProfile(clientRoot);
          c.send(lightningRequest(512, c.outgoingSequence, profile));
          c.outgoingSequence = (c.outgoingSequence + 1) & 255;
          await until(() => own.some(({ p }) => p[2] === 0x27), "Lightning commit missing");
          assert.equal(own.filter(({ p }) => p[2] === 0x19).length, 1);
          assert.deepEqual(f.spellCostAttempts[0], f.spellCostAttempts[1]);
        } else assert.equal(sim.world.monsterKnockback(sim.monster, caster), true);
        sim.time(150);
        sim.world.tick();
        assert.deepEqual([sim.monster.x, sim.monster.y], [183, 128]);
        assert.equal(own.filter(({ p }) => p[2] === 0x11).length, 0);
        sim.time(151);
        sim.world.tick();
        await until(
          () => own.some(({ p }) => p[2] === 0x11) && other.some(({ p }) => p[2] === 0x11),
          "plain monster push packets missing",
        );
        for (const packets of [own, other])
          assert.deepEqual(
            packets.filter(({ p }) => p[2] === 0x11).map(({ p, s }) => [p.toString("hex"), s]),
            [["c107110200b781", null]],
          );
        assert.deepEqual([sim.monster.x, sim.monster.y, sim.monster.life], [183, 129, lightning ? 480 : 500]);
        assert.equal(f.combatCostAttempts.length, 0);
        assert.equal(f.spellCostAttempts.length, lightning ? 2 : 0);
        assert.deepEqual(resourcesOf(await f.db("Character").where("Name", "PushHero").first()), {
          ...resourcesOf(before),
          Mana: lightning ? 45 : before.Mana,
        });
        peer.disconnect();
        await until(
          () => ![...sim.world.actors.values()].some((a) => a.hero.Name === "Observer"),
          "peer leave missing",
        );
        const late = await connect(false, "Other"),
          seen = late.snapshot().creatures.find((m: any) => m.id === 512);
        assert.deepEqual([seen.x, seen.y, seen.targetX, seen.targetY], [183, 129, 183, 129]);
        assert.equal((await auditItemLocations(f.db)).ok, true);
      } finally {
        clients.forEach((c) => c.disconnect());
        await f.close();
      }
    },
  );
test(
  "native full message2 queue replaces its first slot without delay and sends ten bounded corrections for eleven owner requests",
  { timeout: 30000 },
  async () => {
    const sim = fixture(),
      f = await worldFixture({ world: sim.world }),
      clients: any[] = [];
    try {
      const connect = await clientFactory(f, sim, clients),
        c = await connect(true),
        packets: Buffer[] = [],
        recv = c.receive.bind(c);
      c.receive = (p: Uint8Array, s: number | null) => {
        packets.push(Buffer.from(p));
        recv(p, s);
      };
      c.idleDirection(1);
      await until(() => packets.some((p) => p[2] === 0x18 && p[5] === 1), "direction marker missing");
      packets.length = 0;
      const caster = [...sim.world.actors.values()][0]!;
      for (let i = 0; i < 11; i++) assert.equal(sim.world.monsterKnockback(sim.monster, caster), true);
      sim.time(0);
      sim.world.tick();
      assert.deepEqual([sim.monster.x, sim.monster.y], [183, 128]);
      sim.time(1);
      sim.world.tick();
      await until(
        () => packets.filter((p) => p[2] === 0x11).length === 1,
        "replacement did not use immediate source deadline",
      );
      assert.deepEqual([sim.monster.x, sim.monster.y], [183, 129]);
      sim.time(150);
      sim.world.tick();
      assert.deepEqual([sim.monster.x, sim.monster.y], [183, 129]);
      sim.time(151);
      sim.world.tick();
      await until(
        () => packets.filter((p) => p[2] === 0x11).length === 10,
        "remaining bounded queue corrections missing",
      );
      assert.deepEqual([sim.monster.x, sim.monster.y], [183, 138]);
      assert.equal(sim.monster.life, 500);
      assert.deepEqual(
        packets.filter((p) => p[2] === 0x11).map((p) => p.readUInt16BE(3)),
        Array(10).fill(512),
      );
      assert.equal(c.snapshot().entry.mana, 60);
      assert.equal(c.snapshot().entry.life, 60);
    } finally {
      clients.forEach((c) => c.disconnect());
      await f.close();
    }
  },
);
