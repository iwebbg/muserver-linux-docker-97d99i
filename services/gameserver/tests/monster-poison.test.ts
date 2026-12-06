import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { MonsterPoison, poisonVitals, poisonCancelPacket } from "../src/monster-poison.ts";
import { MonsterCold } from "../src/monster-cold.ts";
import { readMonsterResources, type Monster } from "../src/monsters.ts";
import { World, type Actor } from "../src/world.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { readItemDefinitions } from "../src/items/definitions.ts";
import { readSkillDefinitions } from "../src/skills/definitions.ts";
import { characterTemplate } from "../../dataserver/src/character-template.ts";
import { monsterExperience } from "../src/monster-experience.ts";
import { buildPoisonReference } from "./monster-poison-reference.ts";
import { source } from "./world-fixture.ts";
const attributes = (await readMonsterResources("config/monsters")).definitions.get(0)!;
function monster(life = 1000): Monster {
  return {
    id: 512,
    definition: 0,
    attributes,
    spawn: { section: 0, definition: 0, map: 0, distance: 0, x: 100, y: 100, direction: 3 },
    map: 0,
    x: 100,
    y: 100,
    direction: 3,
    life,
    maxLife: life,
  };
}
const actor = (id: number) => ({ id }) as Actor;
const bits = (n: number) => {
  const bytes = Buffer.alloc(4);
  bytes.writeFloatLE(n);
  return bytes.readUInt32LE();
};
test(
  "poison/cold application, shared attacker, priority and float32 pulses match6144 compiled source states; monster tick emits no damage packet",
  { timeout: 30000 },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), "mu-poison-"));
    try {
      const binary = await buildPoisonReference(dir),
        input: number[][] = [],
        expected: number[][] = [];
      for (const life of [0.5, 1, 33, 34, 100, 1000, 16777215, 2147483647])
        for (const flags of [0, 2, 128, 255])
          for (const coldAt of [-1, 0, 3, 7, 19, 21]) {
            const m = monster(Math.fround(life)),
              rows = new Map([[512, m]]),
              a = actor(0),
              b = actor(1),
              poison = new MonsterPoison(0),
              cold = new MonsterCold(0),
              sums = [0, 0];
            m.viewState = flags;
            poison.apply(m, a);
            input.push([life, flags, coldAt]);
            for (let step = 0; step < 32; step++) {
              if (step === coldAt && cold.apply(m)) poison.attribute(m, b);
              if (step < 20 && step % 5 === 0) poison.apply(m, a);
              let cancelled = 0;
              const paused = poison.tick(
                rows,
                (step + 1) * 1000,
                (_, a, d) => {
                  sums[a.id]! += d;
                },
                (_, p) => {
                  cancelled = p[3]!;
                },
              );
              cold.tick(
                rows,
                (step + 1) * 1000,
                (_, p) => {
                  cancelled = p[3]!;
                },
                paused,
              );
              expected.push([bits(m.life), m.viewState!, +poison.active(m), +cold.active(m), ...sums, cancelled]);
            }
            poison.close();
            cold.close();
          }
      const run = spawnSync(binary, [], {
        input: input.length + "\n" + input.map((row) => row.join(" ")).join("\n") + "\n",
        encoding: "utf8",
        timeout: 5000,
        maxBuffer: 2 * 1024 * 1024,
      });
      assert.equal(run.status, 0, run.stderr);
      assert.deepEqual(
        run.stdout
          .trim()
          .split("\n")
          .map((line) => line.split(" ").map(Number)),
        expected,
      );
      assert.equal(expected.length, 6144);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
);
test("poison has seven pulses at2/5/8/11/14/17/20, no refresh/catch-up, corpse cleanup, DWORD wrap and identity/reset/close fences", () => {
  const m = monster(),
    rows = new Map([[512, m]]),
    a = actor(0),
    poison = new MonsterPoison(0xfffffe0c),
    damage: number[] = [],
    packets: string[] = [];
  const tick = (now: number) =>
    poison.tick(
      rows,
      now,
      (_monster, _attacker, d) => damage.push(d),
      (_, p) => packets.push(p.toString("hex")),
    );
  assert.equal(poison.apply(m, a), true);
  tick(499);
  tick(500);
  assert.equal(damage.length, 0);
  tick(100000);
  assert.deepEqual(damage, [30]);
  assert.equal(poison.apply(m, a), false);
  for (let call = 3; call <= 20; call++) tick(100000 + (call - 2) * 1000);
  assert.deepEqual(damage, [30, 29, 28, 27, 26, 25, 25]);
  assert.deepEqual(packets, ["c1061b010200"]);
  assert.equal(poison.active(m), false);
  assert.equal(m.life, 810);
  poison.apply(m, a);
  m.life = 0;
  for (let n = 1; n <= 20; n++) tick(118000 + n * 1000);
  assert.equal(m.life, 0);
  assert.equal(damage.length, 7);
  assert.equal(packets.length, 2);
  assert.equal(poison.apply(m, a), false);
  m.life = 100;
  poison.apply(m, a);
  const next = { ...m };
  rows.set(512, next);
  tick(138001);
  assert.equal(poison.active(m), false);
  assert.equal(poison.active(next), false);
  poison.reset(m, next);
  assert.equal(next.viewState, 0);
  poison.apply(next, a);
  poison.close();
  tick(200000);
  assert.equal(packets.length, 2);
  assert.equal(poison.apply(next, a), false);
});
test("poison float32 boundaries never kill a positive ordinary target and native cancel uses full targetBE", async () => {
  for (const life of [0.25, 1, 33, 34, 999.5, 16777215, 2147483647]) assert.ok(poisonVitals(life).life > 0);
  assert.deepEqual(poisonVitals(0), { life: 0, damage: 1 });
  for (const n of [-1, NaN, Infinity, 2147483649]) assert.throws(() => poisonVitals(n));
  const { decodeSkillRemoval } = await source("/packages/protocol/src/skill-cast.ts");
  assert.deepEqual(decodeSkillRemoval(poisonCancelPacket(512)), { definition: 1, target: 512 });
  for (const n of [-1, 5600, 0.5]) assert.throws(() => poisonCancelPacket(n));
});

function caster(id: number): Actor {
  const base = characterTemplate(0)!;
  return {
    id,
    account: "Audio",
    epoch: "epoch",
    revision: 0,
    visible: new Set(),
    send() {},
    disconnect() {},
    awardExperience() {},
    spellCost: async () => true,
    hero: {
      ...base,
      Name: `Hero${id}`,
      cLevel: 1,
      LevelUpPoint: 0,
      Experience: 0,
      Money: 0,
      PkLevel: 3,
      CtlCode: 0,
      DbVersion: 1,
      MapNumber: 0,
      MapPosX: 100,
      MapPosY: 100,
      MapDir: 3,
      Inventory: Buffer.alloc(760, 255).toString("hex"),
      MagicList: base.MagicList.toString("hex"),
      Quest: "ff".repeat(50),
    },
  };
}
test("poison damage joins the normal kill ledger; successful Ice changes source shared attribution without MP/wear/stagger or tick packets", async () => {
  let now = 0;
  const items = await readItemDefinitions("config/items"),
    skills = await readSkillDefinitions(),
    world = new World(
      new Map([[0, Buffer.alloc(65536)]]),
      () => now,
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
    a = caster(4800),
    b = caster(4801),
    base = monster(),
    m: Monster = { ...base, attributes: { ...base.attributes, level: 30, defense: 0, blocking: 0, regenTime: 60 } },
    packets: Buffer[] = [],
    awards: { id: number; experience: number }[] = [];
  b.hero.Energy = 30000;
  try {
    world.monsters.set(512, m);
    world.add(a);
    world.add(b);
    packets.length = 0;
    for (const c of [a, b]) {
      c.send = (p) => {
        packets.push(p);
      };
      c.awardExperience = (award) => {
        awards.push({ id: c.id, experience: award.experience });
      };
    }
    a.rest = 108;
    assert.equal(world.monsterPoison(m, a), true);
    now = 1000;
    world.tick();
    now = 2000;
    world.tick();
    assert.equal(m.life, 970);
    assert.equal(world.monsterCold(m, b), true);
    for (let second = 3; second <= 5; second++) {
      now = second * 1000;
      world.tick();
    }
    assert.equal(m.life, 941);
    assert.equal(packets.length, 0);
    assert.equal(a.rest, 108);
    assert.equal(a.hero.Mana, 60);
    assert.equal(awards.length, 0);
    await world.combat.spell(b, 17, 512);
    assert.equal(m.life, 0);
    assert.deepEqual(
      awards.sort((x, y) => x.id - y.id),
      [
        { id: 4800, experience: monsterExperience(1, 30, 0, 30, 1000, 400, () => 0) },
        { id: 4801, experience: monsterExperience(1, 30, 0, 1000, 1000, 400, () => 0) },
      ],
    );
    for (let second = 6; second <= 30; second++) {
      now = second * 1000;
      world.tick();
    }
    assert.equal(awards.length, 2, "corpse pulses never recreate a settled ledger or issue extra rewards");
    assert.equal(m.life, 0);
    assert.equal(m.viewState, 0);
  } finally {
    await world.close();
  }
});
test("disconnected/reused caster identity cannot receive poison contribution or replace the live target", async () => {
  let now = 0;
  const items = await readItemDefinitions("config/items"),
    skills = await readSkillDefinitions(),
    world = new World(
      new Map([[0, Buffer.alloc(65536)]]),
      () => now,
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
    old = caster(4800),
    replacement = caster(4800),
    killer = caster(4801),
    base = monster(),
    m: Monster = { ...base, attributes: { ...base.attributes, level: 30, defense: 0, blocking: 0 } },
    awards: { id: number; experience: number }[] = [];
  killer.hero.Energy = 30000;
  for (const c of [replacement, killer])
    c.awardExperience = (award) => {
      awards.push({ id: c.id, experience: award.experience });
    };
  try {
    world.monsters.set(512, m);
    world.add(old);
    assert.equal(world.monsterPoison(m, old), true);
    world.remove(old);
    world.add(replacement);
    world.add(killer);
    now = 1000;
    world.tick();
    now = 2000;
    world.tick();
    assert.equal(m.life, 970);
    assert.equal(world.monsterPoison({ ...m }, replacement), false);
    assert.equal(world.monsterPoison(m, { ...replacement }), false);
    assert.equal(world.monsterPoison(m, replacement), false, "repeat does not replace the status owner");
    await world.combat.spell(killer, 17, 512);
    assert.equal(awards.length, 1);
    assert.equal(awards[0]!.id, 4801);
    assert.ok(awards[0]!.experience > 0);
  } finally {
    await world.close();
  }
});
