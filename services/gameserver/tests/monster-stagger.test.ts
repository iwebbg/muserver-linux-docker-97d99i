import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { MonsterStaggers, monsterStaggerRoll } from "../src/monster-stagger.ts";
import { buildMonsterStaggerReference } from "./monster-stagger-reference.ts";
import { readMonsterResources, type Monster } from "../src/monsters.ts";
import { MonsterMotion } from "../src/monster-motion.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { characterTemplate } from "../../dataserver/src/character-template.ts";
import type { Actor } from "../src/world.ts";
import { World } from "../src/world.ts";
import { readItemDefinitions } from "../src/items/definitions.ts";
const attrs = (await readMonsterResources("config/monsters")).definitions.get(0)!;
function monster(): Monster {
  return {
    id: 512,
    definition: 0,
    attributes: {
      ...attrs,
      level: 1,
      damageMin: 1,
      damageMax: 1,
      defense: 0,
      blocking: 0,
      attackRating: 65535,
      attackType: 0,
      attackRange: 1,
      viewRange: 12,
      attackSpeed: 500,
      moveRange: 0,
    },
    spawn: { section: 0, definition: 0, map: 0, distance: 0, x: 101, y: 100, direction: 7 },
    map: 0,
    x: 101,
    y: 100,
    direction: 7,
    life: 100,
    maxLife: 100,
  };
}
function actor(): Actor {
  const h = characterTemplate(16)!;
  return {
    id: 4800,
    account: "Audio",
    epoch: "epoch",
    revision: 0,
    visible: new Set(),
    send() {},
    disconnect() {},
    combatCost: async () => true,
    awardExperience() {},
    hero: {
      ...h,
      Name: "HitHero",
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
      Inventory: h.Inventory.toString("hex"),
      MagicList: h.MagicList.toString("hex"),
      Quest: "ff".repeat(50),
    },
  };
}
test("monster hit-stagger uses damage>=5 and one raw15-bit modulo26 draw", () => {
  let draws = 0;
  assert.equal(
    monsterStaggerRoll(4, () => {
      draws++;
      return 0;
    }),
    false,
  );
  assert.equal(draws, 0);
  for (let raw = 0; raw < 32768; raw++)
    assert.equal(
      monsterStaggerRoll(5, () => raw),
      raw % 26 === 0,
    );
  for (const value of [-1, 32768, NaN, 0.5]) assert.throws(() => monsterStaggerRoll(5, () => value), /random/);
});
test(
  "message4 queue matches compiled source add/dispatch/handler across600 operations including capacity and DWORD wrap",
  { timeout: 30000 },
  async () => {
    const temp = await mkdtemp(join(tmpdir(), "mu-stagger-"));
    try {
      const binary = await buildMonsterStaggerReference(temp),
        queue = new MonsterStaggers(),
        monster = {},
        operations: { op: number; now: number }[] = [];
      for (let i = 0; i < 15; i++) operations.push({ op: 0, now: 0 });
      operations.push({ op: 1, now: 100 }, { op: 1, now: 101 });
      let seed = 5117;
      for (let i = operations.length; i < 600; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        operations.push({ op: seed % 3 === 0 ? 1 : 0, now: (i > 500 ? 0xffffff80 + (i - 500) * 5 : i * 17) >>> 0 });
      }
      let occupied = 0,
        applied = 0,
        emotion = 0,
        count = 0;
      const expected: string[] = [];
      for (const { op, now } of operations) {
        if (op === 0) {
          if (queue.add(monster, now)) occupied++;
        } else
          queue.drain(monster, now, () => {
            applied++;
            occupied--;
            emotion = 3;
            count = 1;
          });
        expected.push([occupied, applied, emotion, count].join(" "));
      }
      const run = spawnSync(binary, [], {
        input: [operations.length, ...operations.map((v) => v.op + " " + v.now)].join("\n") + "\n",
        encoding: "utf8",
        timeout: 10000,
        maxBuffer: 1048576,
      });
      assert.ifError(run.error);
      assert.equal(run.status, 0, run.stderr);
      const lines = run.stdout.trim().split("\n");
      assert.equal(lines.length, expected.length);
      lines.forEach((v, i) => assert.equal(v, expected[i], JSON.stringify(operations[i])));
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  },
);
test("motion keeps source100ms message delay and400ms stagger decisions without wearing/teleporting the monster", async () => {
  let now = 0,
    attacks = 0;
  const m = monster(),
    a = actor(),
    actors = new Map([[a.id, a]]),
    monsters = new Map([[m.id, m]]),
    motion = new MonsterMotion(
      new Map([[0, Buffer.alloc(65536)]]),
      readSimulationSettings(),
      () => now,
      () => 0,
      () => {},
      undefined,
      actors,
      () => [],
      () => {},
      () => attacks++,
    );
  try {
    motion.tick(monsters);
    now = 500;
    motion.tick(monsters);
    assert.equal(attacks, 1);
    motion.stagger(m);
    now = 600;
    motion.tick(monsters);
    assert.equal(attacks, 1);
    now = 601;
    motion.tick(monsters);
    assert.equal(attacks, 1);
    now = 1000;
    motion.tick(monsters);
    now = 1400;
    motion.tick(monsters);
    assert.equal(attacks, 1);
    now = 1800;
    motion.tick(monsters);
    assert.equal(attacks, 1);
    now = 2300;
    motion.tick(monsters);
    assert.equal(attacks, 2);
    assert.equal(m.x, 101);
    assert.equal(m.life, 100);
  } finally {
    await motion.close();
  }
});
test("old monster messages cannot stagger a replacement ID and disabled AI never acquires pending messages", async () => {
  let now = 0,
    attacks = 0;
  const m = monster(),
    a = actor(),
    monsters = new Map([[m.id, m]]),
    actors = new Map([[a.id, a]]),
    motion = new MonsterMotion(
      new Map([[0, Buffer.alloc(65536)]]),
      readSimulationSettings(),
      () => now,
      () => 0,
      () => {},
      undefined,
      actors,
      () => [],
      () => {},
      () => attacks++,
    );
  try {
    motion.tick(monsters);
    motion.stagger(m);
    const next = { ...m };
    monsters.set(512, next);
    now = 101;
    motion.tick(monsters);
    now = 601;
    motion.tick(monsters);
    assert.equal(attacks, 1);
  } finally {
    await motion.close();
  }
  const disabled = new MonsterMotion(
    new Map(),
    readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }),
    () => 0,
    () => 0,
    () => {},
  );
  disabled.stagger(m);
  await disabled.close();
});
test("live PvE queues a stagger only after accepted positive hit costs and never for failed or replaced targets", async () => {
  let combatRaw = 0;
  const items = await readItemDefinitions("config/items"),
    world = new World(
      new Map([[0, Buffer.alloc(65536)]]),
      () => 0,
      undefined,
      readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }),
      undefined,
      items,
      undefined,
      () => combatRaw,
    ),
    a = actor(),
    m = monster();
  a.hero.Strength = 100;
  world.monsters.set(512, m);
  world.add(a);
  let staggered = 0,
    attacked = 0;
  const order: number[] = [];
  world.monsterAttacked = () => {
    attacked++;
    order.push(0);
  };
  world.monsterStagger = () => {
    staggered++;
    order.push(4);
  };
  try {
    await world.combat.attack(a, 512, 3);
    assert.equal(staggered, 1);
    assert.equal(attacked, 1);
    assert.deepEqual(order, [0, 4]);
    assert.ok(m.life < 100);
    // Give the plain weapon1 durability and enough attack defense to demand wear.
    const bytes = Buffer.from(a.hero.Inventory, "hex");
    bytes[2] = 1;
    a.hero.Inventory = bytes.toString("hex");
    a.hero.Strength = 32767;
    const costTarget = { ...m, life: 10000, maxLife: 10000, attributes: { ...m.attributes, defense: 1000 } };
    world.monsters.set(512, costTarget);
    let charged = 0;
    a.combatCost = async () => {
      charged++;
      return false;
    };
    await world.combat.attack(a, 512, 3);
    assert.equal(charged, 1);
    assert.equal(costTarget.life, 10000);
    assert.equal(staggered, 1);
    assert.equal(attacked, 1);
    let done: (accepted: boolean) => void = () => {};
    a.combatCost = () => {
      charged++;
      return new Promise<boolean>((yes) => (done = yes));
    };
    const pending = world.combat.attack(a, 512, 3),
      replacement = { ...costTarget };
    world.monsters.set(512, replacement);
    done(true);
    await pending;
    assert.equal(charged, 2);
    assert.equal(replacement.life, 10000);
    assert.equal(staggered, 1);
    assert.equal(attacked, 1);
    const highDefense = { ...replacement, attributes: { ...m.attributes, defense: 100000 } };
    world.monsters.set(512, highDefense);
    // Defense-suppressed source minimum1 neither wears a weapon nor staggers.
    await world.combat.attack(a, 512, 3);
    assert.equal(charged, 2);
    assert.equal(staggered, 1);
    assert.equal(attacked, 2, "minimum1 still queues attacked0");
    combatRaw = 3;
    const miss = { ...highDefense, attributes: { ...m.attributes, blocking: 2147483647 } };
    world.monsters.set(512, miss);
    const life = miss.life;
    await world.combat.attack(a, 512, 3);
    assert.equal(miss.life, life);
    assert.equal(attacked, 2, "source accuracy miss returns before attacked0");
    assert.deepEqual(order, [0, 4, 0]);
  } finally {
    await world.close();
  }
});
