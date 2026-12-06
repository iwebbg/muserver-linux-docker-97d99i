import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { MonsterMotion } from "../src/monster-motion.ts";
import { MonsterMessages } from "../src/monster-messages.ts";
import { monsterBackSpring } from "../src/monster-knockback.ts";
import { buildKnockbackReference } from "./monster-knockback-reference.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { readMonsterResources, type Monster } from "../src/monsters.ts";
import { characterTemplate } from "../../dataserver/src/character-template.ts";
import type { Actor } from "../src/world.ts";
import type { MonsterPathRequest } from "../src/monster-path-pool.ts";
import type { PathCell } from "../src/monster-path.ts";
const attributes = (await readMonsterResources("config/monsters")).definitions.get(0)!;
function monster(id = 512, x = 100, y = 100): Monster {
  return {
    id,
    definition: 0,
    attributes: { ...attributes, moveRange: 2, moveSpeed: 9999 },
    spawn: { section: 0, definition: 0, map: 0, distance: 10, x, y, direction: 3 },
    map: 0,
    x,
    y,
    direction: 3,
    life: 120,
    maxLife: 120,
  };
}
function actor(id: number, x: number): Actor {
  const base = characterTemplate(0)!;
  return {
    id,
    account: "Audio",
    epoch: "epoch",
    revision: 0,
    visible: new Set(),
    send() {},
    disconnect() {},
    hero: {
      ...base,
      Name: `Hero${id}`,
      cLevel: 1,
      LevelUpPoint: 0,
      Experience: 0,
      Money: 100,
      PkLevel: 3,
      CtlCode: 0,
      DbVersion: 1,
      MapNumber: 0,
      MapDir: 0,
      MapPosX: x,
      MapPosY: 100,
      Inventory: base.Inventory.toString("hex"),
      MagicList: base.MagicList.toString("hex"),
      Quest: "ff".repeat(50),
    },
  };
}

test(
  "literal gObjBackSpring matches5120 direction/reversal/terrain/border states and preserves monster paths/direction",
  { timeout: 30000 },
  async () => {
    const temp = await mkdtemp(join(tmpdir(), "mu-spring-"));
    try {
      const binary = await buildKnockbackReference(temp, "spring"),
        input: number[][] = [],
        expected: number[][] = [];
      for (const [x, y] of [
        [100, 100],
        [0, 0],
        [255, 255],
        [0, 255],
        [255, 0],
      ])
        for (let direction = 0; direction < 8; direction++)
          for (const raw of [0, 1, 2, 32767])
            for (let attr = 0; attr < 32; attr++) {
              const to = monsterBackSpring(
                { x: x!, y: y! },
                direction,
                () => attr,
                () => raw % 3,
              );
              input.push([x!, y!, direction, raw, attr]);
              expected.push([to ? 1 : 0, to?.x ?? x!, to?.y ?? y!, 7, to ? 0 : 42, 3, 123, 1, to ? 1 : 0]);
            }
      const out = spawnSync(binary, [], {
        input: input.length + "\n" + input.map((row) => row.join(" ")).join("\n") + "\n",
        encoding: "utf8",
        timeout: 10000,
      });
      assert.equal(out.status, 0, out.stderr);
      assert.deepEqual(
        out.stdout
          .trim()
          .split("\n")
          .map((line) => line.split(" ").map(Number)),
        expected,
      );
      assert.equal(expected.length, 5120);
      for (const direction of [-1, 8, 1.5])
        assert.throws(() =>
          monsterBackSpring(
            { x: 100, y: 100 },
            direction,
            () => 0,
            () => 0,
          ),
        );
      for (const roll of [-1, 3, NaN])
        assert.throws(() =>
          monsterBackSpring(
            { x: 100, y: 100 },
            0,
            () => 0,
            () => roll,
          ),
        );
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  },
);
test(
  "shared0/4/1/2 queue matches3000 literal source operations, replacement-without-delay, strict deadlines and DWORD wrap",
  { timeout: 30000 },
  async () => {
    const temp = await mkdtemp(join(tmpdir(), "mu-knockback-queue-"));
    try {
      const binary = await buildKnockbackReference(temp, "queue"),
        queue = new MonsterMessages(),
        m = {},
        a = actor(4800, 60),
        ops: { op: number; now: number }[] = [];
      for (let i = 0; i < 10; i++) ops.push({ op: 3, now: 0 });
      for (const op of [0, 1, 2, 3, 4]) ops.push({ op, now: 0 });
      for (const now of [1, 100, 150, 151, 800, 801]) ops.push({ op: 4, now });
      let seed = 4391;
      while (ops.length < 3000) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        ops.push({
          op: seed % 5,
          now: (ops.length > 2600 ? 0xffffff80 + (ops.length - 2600) * 7 : ops.length * 13) >>> 0,
        });
      }
      const expected: string[] = [];
      for (const { op, now } of ops) {
        const events: number[] = [];
        if (op === 0) queue.attacked(m, a, now);
        else if (op === 1) queue.add(m, now);
        else if (op === 2) queue.died(m, a, now);
        else if (op === 3) queue.knockback(m, a, now);
        else queue.drain(m, now, (message) => events.push(message.code));
        expected.push([events.length, ...events].join(" "));
      }
      const out = spawnSync(binary, [], {
        input: ops.length + "\n" + ops.map((row) => `${row.op} ${row.now}`).join("\n") + "\n",
        encoding: "utf8",
        timeout: 10000,
      });
      assert.equal(out.status, 0, out.stderr);
      assert.deepEqual(out.stdout.trim().split("\n"), expected);
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  },
);
function harness({ moving = false, random = () => 9 / 32768, map = 0, playerStand = () => [] as number[] } = {}) {
  let now = 0;
  const baseMonster = monster(),
    m = {
      ...baseMonster,
      map,
      attributes: moving ? baseMonster.attributes : { ...baseMonster.attributes, attribute: 0, moveRange: 0 },
    },
    a = actor(4800, 60),
    terrain = Buffer.alloc(65536),
    actors = new Map([[a.id, a]]),
    monsters = new Map([[m.id, m]]),
    packets: { x: number; y: number }[] = [],
    routes: PathCell[] = [],
    requests: { request: MonsterPathRequest; resolve: (path: readonly PathCell[] | null) => void }[] = [];
  a.hero.MapNumber = map;
  a.hero.MapPosY = 60;
  a.hero.MapDir = 7;
  const motion = new MonsterMotion(
    new Map([[map, terrain]]),
    readSimulationSettings(),
    () => now,
    random,
    (_m, end) => routes.push(end),
    () => ({
      failed: false,
      submit(request) {
        return new Promise((resolve) => requests.push({ request, resolve }));
      },
      async close() {},
    }),
    actors,
    () => playerStand(),
    (mob) => packets.push({ x: mob.x, y: mob.y }),
  );
  return {
    m,
    a,
    actors,
    monsters,
    terrain,
    motion,
    packets,
    routes,
    requests,
    time: (v: number) => {
      now = v;
    },
    accept: async (path: readonly PathCell[]) => {
      requests[0]!.resolve(path);
      await Promise.resolve();
    },
  };
}
test("motion applies2 after strict150ms using current caster direction and dynamic stand/safe/wall checks", async () => {
  const h = harness();
  try {
    h.motion.tick(h.monsters);
    assert.equal(h.motion.knockback(h.m, h.a), true);
    h.time(150);
    h.motion.tick(h.monsters);
    assert.equal(h.packets.length, 0);
    h.a.hero.MapDir = 1;
    h.time(151);
    h.motion.tick(h.monsters);
    assert.deepEqual(h.packets, [{ x: 100, y: 101 }]);
    assert.equal(h.m.direction, 3);
    assert.equal(h.m.life, 120);
    assert.deepEqual(h.motion.target(h.m), { x: 100, y: 101 });
    for (const flag of [1, 2, 4, 8]) {
      h.terrain[100 + 102 * 256] = flag;
      h.motion.knockback(h.m, h.a);
      h.time(302 + flag * 200);
      h.motion.tick(h.monsters);
      assert.equal(h.packets.length, 1);
    }
  } finally {
    await h.motion.close();
  }
  const crowded = harness({ random: () => 1 / 32768, playerStand: () => [101 + 100 * 256] });
  crowded.a.hero.MapDir = 3;
  try {
    crowded.motion.tick(crowded.monsters);
    crowded.motion.knockback(crowded.m, crowded.a);
    crowded.time(151);
    crowded.motion.tick(crowded.monsters);
    assert.equal(crowded.packets.length, 0);
  } finally {
    await crowded.motion.close();
  }
});
test("message2 updates the shared stand layer so a later monster cannot enter the new occupied tile", async () => {
  const h = harness({ random: () => 1 / 32768 }),
    baseOther = monster(513, 102, 100),
    other = { ...baseOther, attributes: { ...baseOther.attributes, attribute: 0 } },
    b = actor(4801, 60);
  b.hero.MapPosY = 60;
  b.hero.MapDir = 7;
  h.a.hero.MapDir = 3;
  h.actors.set(b.id, b);
  h.monsters.set(other.id, other);
  try {
    h.motion.tick(h.monsters);
    h.motion.knockback(h.m, h.a);
    h.motion.knockback(other, b);
    h.time(151);
    h.motion.tick(h.monsters);
    assert.deepEqual([h.m.x, other.x], [101, 102]);
    assert.deepEqual(h.packets, [{ x: 101, y: 100 }]);
  } finally {
    await h.motion.close();
  }
});
test("push retains accepted path, stored direction/400ms clock and TX stand; a pending path from the previous origin is discarded", async () => {
  const h = harness({ moving: true });
  try {
    h.motion.tick(h.monsters);
    assert.equal(h.requests.length, 1);
    await h.accept([
      { x: 100, y: 100 },
      { x: 100, y: 99 },
      { x: 100, y: 98 },
    ]);
    assert.equal(h.routes.length, 1);
    h.motion.knockback(h.m, h.a);
    h.time(151);
    h.motion.tick(h.monsters);
    assert.deepEqual([h.m.x, h.m.y, h.m.direction], [101, 100, 1]);
    assert.deepEqual(h.motion.target(h.m), { x: 101, y: 100 });
    h.time(400);
    h.motion.tick(h.monsters);
    assert.deepEqual([h.m.x, h.m.y], [101, 100]);
    h.time(401);
    h.motion.tick(h.monsters);
    assert.deepEqual(
      [h.m.x, h.m.y, h.m.direction],
      [100, 99, 1],
      "absolute stored waypoint follows its original cardinal speed, even when displaced diagonally",
    );
    assert.deepEqual(h.motion.target(h.m), { x: 101, y: 100 });
  } finally {
    await h.motion.close();
  }
  const pending = harness({ moving: true });
  try {
    pending.motion.tick(pending.monsters);
    pending.motion.knockback(pending.m, pending.a);
    pending.time(151);
    pending.motion.tick(pending.monsters);
    pending.a.hero.MapDir = 3;
    pending.motion.knockback(pending.m, pending.a);
    pending.time(302);
    pending.motion.tick(pending.monsters);
    assert.deepEqual([pending.m.x, pending.m.y], [100, 100]);
    await pending.accept([
      { x: 100, y: 100 },
      { x: 100, y: 99 },
    ]);
    assert.equal(
      pending.routes.length,
      0,
      "a push out and back must fence the old worker token even when XY matches again",
    );
  } finally {
    await pending.motion.close();
  }
});
test("stale actors/monster incarnations, corpses, event maps, closed and disabled owners never apply a queued push", async () => {
  for (const mode of ["actor", "actor-dead", "actor-map", "monster", "corpse", "event"]) {
    const h = harness({ map: mode === "event" ? 11 : 0 });
    try {
      h.motion.tick(h.monsters);
      h.motion.knockback(h.m, h.a);
      if (mode === "actor") h.actors.set(h.a.id, { ...h.a });
      if (mode === "actor-dead") h.a.hero.Life = 0;
      if (mode === "actor-map") h.a.hero.MapNumber = 3;
      if (mode === "monster") h.monsters.set(h.m.id, { ...h.m });
      if (mode === "corpse") h.m.life = 0;
      h.time(151);
      h.motion.tick(h.monsters);
      assert.equal(h.packets.length, 0, mode);
    } finally {
      await h.motion.close();
    }
  }
  const active = harness();
  try {
    assert.equal(active.motion.knockback({ ...active.m, definition: 100 }, active.a), false);
    assert.equal(
      active.motion.knockback({ ...active.m, attributes: { ...active.m.attributes, attribute: 100 } }, active.a),
      false,
    );
    assert.equal(active.motion.knockback({ ...active.m, life: 0 }, active.a), false);
  } finally {
    await active.motion.close();
  }
  const h = harness();
  await h.motion.close();
  assert.equal(h.motion.knockback(h.m, h.a), false);
  const disabled = new MonsterMotion(
    new Map(),
    readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }),
    () => 0,
    () => 0,
    () => {},
  );
  assert.equal(disabled.knockback(monster(), actor(4800, 60)), false);
  await disabled.close();
});
