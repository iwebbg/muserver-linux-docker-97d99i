import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { MonsterHarden } from "../src/monster-harden.ts";
import { readMonsterResources, type Monster } from "../src/monsters.ts";
import { MonsterMotion } from "../src/monster-motion.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
const attributes = (await readMonsterResources("config/monsters")).definitions.get(0)!;
function monster(): Monster {
  return {
    id: 512,
    definition: 0,
    attributes: { ...attributes, moveRange: 2, moveSpeed: 9999 },
    spawn: { section: 0, definition: 0, map: 0, distance: 5, x: 100, y: 100, direction: 3 },
    map: 0,
    x: 100,
    y: 100,
    direction: 3,
    life: 100,
    maxLife: 100,
  };
}
test("hold lasts seven landed hits or seven seconds, is not refreshed and resets on respawn", () => {
  const h = new MonsterHarden(),
    m = monster(),
    cancels: Buffer[] = [],
    cancel = (_: Monster, p: Buffer) => cancels.push(p),
    rows = new Map([[512, m]]);
  assert.equal(h.apply(m, 0), true);
  assert.equal(h.apply(m, 10), false, "no refresh while held");
  assert.equal(m.viewState, 0x20);
  for (let n = 0; n < 6; n++) h.hit(m, cancel);
  assert.equal(h.active(m), true);
  h.hit(m, cancel);
  assert.equal(h.active(m), false);
  assert.deepEqual(
    cancels.map((p) => p.toString("hex")),
    ["c1061b330200"],
  );
  assert.equal(m.viewState, 0);
  h.apply(m, 100);
  h.tick(rows, 7099, cancel);
  assert.equal(h.active(m), true);
  h.tick(rows, 7100, cancel);
  assert.equal(h.active(m), false);
  assert.equal(cancels.length, 2);
  h.apply(m, 8000);
  const next = { ...m };
  rows.set(512, next);
  h.tick(rows, 8001, cancel);
  assert.equal(h.active(m), false, "a replaced monster object is pruned");
  h.reset(m, next);
  assert.equal(next.viewState, 0);
  m.life = 0;
  assert.equal(h.apply(m, 9000), false, "dead monsters are not held");
  h.close();
  assert.equal(h.apply(next, 9000), false);
});
test("a held monster drops its route (position resent) and plans no new movement, then resumes", async () => {
  let now = 0,
    held = false;
  const m = monster(),
    monsters = new Map([[512, m]]),
    positioned: number[] = [],
    jobs: { resolve: (path: { x: number; y: number }[] | null) => void }[] = [],
    motion = new MonsterMotion(
      new Map([[0, Buffer.alloc(65536)]]),
      readSimulationSettings(),
      () => now,
      () => 9 / 32768,
      () => {},
      () => ({
        failed: false,
        submit() {
          return new Promise((resolve) => jobs.push({ resolve }));
        },
        async close() {},
      }),
      undefined,
      undefined,
      (monster) => positioned.push(monster.id),
      undefined,
      undefined,
      undefined,
      () => held,
    );
  try {
    motion.tick(monsters);
    jobs[0]!.resolve([
      { x: 100, y: 100 },
      { x: 101, y: 100 },
      { x: 102, y: 100 },
    ]);
    await Promise.resolve();
    now = 401;
    held = true;
    motion.tick(monsters);
    assert.equal(m.x, 100, "no step while held");
    assert.deepEqual(positioned, [512], "gObjSetPosition resends the position");
    const planned = jobs.length;
    now = 5000;
    motion.tick(monsters);
    assert.equal(jobs.length, planned, "no new route is requested while held");
    held = false;
    now = 6000;
    motion.tick(monsters);
    assert.ok(jobs.length > planned, "movement planning resumes after release");
  } finally {
    await motion.close();
  }
});
