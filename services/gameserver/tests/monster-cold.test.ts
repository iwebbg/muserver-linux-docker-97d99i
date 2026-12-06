import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { MonsterCold, monsterMoveDuration, coldCancelPacket } from "../src/monster-cold.ts";
import { readMonsterResources, monsterPacket, type Monster } from "../src/monsters.ts";
import { MonsterMotion } from "../src/monster-motion.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { buildColdReference } from "./monster-cold-reference.ts";
import { source } from "./world-fixture.ts";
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
test(
  "admitted cold application, no-refresh, expiry and movement match2048 compiled source states",
  { timeout: 30000 },
  async () => {
    const temp = await mkdtemp(join(tmpdir(), "mu-cold-"));
    try {
      const binary = await buildColdReference(temp),
        input: number[][] = [],
        expected: number[][] = [];
      for (const flags of [0, 1, 2, 3, 4, 8, 128, 255])
        for (let pulses = 0; pulses < 32; pulses++)
          for (let direction = 0; direction < 8; direction++) {
            const m = monster(),
              cold = new MonsterCold(0),
              monsters = new Map([[m.id, m]]);
            m.viewState = flags;
            assert.equal(cold.apply(m), true);
            let cancels = 0;
            for (let p = 1; p <= pulses; p++)
              cold.tick(monsters, p * 1000, () => {
                cancels++;
              });
            const active = cold.active(m),
              flagsAfter = m.viewState!,
              second = cold.apply(m);
            input.push([flags, pulses, direction]);
            expected.push([
              flagsAfter,
              active ? 800 : 0,
              +active,
              monsterMoveDuration(direction, active),
              cancels,
              +second,
            ]);
            cold.close();
          }
      const run = spawnSync(binary, [], {
        input: input.length + "\n" + input.map((row) => row.join(" ")).join("\n") + "\n",
        encoding: "utf8",
        timeout: 5000,
      });
      assert.equal(run.status, 0, run.stderr);
      assert.deepEqual(
        run.stdout
          .trim()
          .split("\n")
          .map((line) => line.split(" ").map(Number)),
        expected,
      );
      assert.equal(input.length, 2048);
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  },
);
test("global cold pulse is DWORD-safe, one call per second, no catch-up; dead connected monsters expire, replacement and reset are fenced", () => {
  const m = monster(),
    rows = new Map([[512, m]]),
    cold = new MonsterCold(0xfffffe0c),
    packets: string[] = [];
  const tick = (now: number) => cold.tick(rows, now, (_, p) => packets.push(p.toString("hex")));
  assert.equal(cold.apply(m), true);
  tick(499); // unsigned elapsed999
  tick(500); // elapsed1000
  assert.equal(cold.apply(m), false);
  tick(100000); // one call, not99
  m.life = 0;
  for (let p = 1; p <= 7; p++) tick(100000 + p * 1000);
  assert.equal(cold.active(m), true);
  tick(108000);
  assert.equal(cold.active(m), false);
  assert.deepEqual(packets, ["c1061b070200"]);
  assert.equal(cold.apply(m), false);
  m.life = 100;
  cold.apply(m);
  const next = { ...m };
  rows.set(512, next);
  tick(108001); // prune even without a new pulse
  assert.equal(cold.active(m), false);
  assert.equal(cold.active(next), false);
  cold.reset(m, next);
  assert.equal(next.viewState, 0);
  cold.apply(next);
  cold.close();
  assert.equal(cold.active(next), false);
  assert.equal(cold.apply(next), false);
  tick(200000);
  assert.equal(packets.length, 1);
});
test("cold viewport uses source aligned WORD at record+4 and cancel1B full network target; unchanged native decoders accept both", async () => {
  const m = monster(),
    cold = new MonsterCold(0),
    { decodeViewportCreatures } = await source("/packages/protocol/src/viewport.ts"),
    { decodeSkillRemoval } = await source("/packages/protocol/src/skill-cast.ts");
  cold.apply(m);
  const packet = monsterPacket([m]);
  assert.equal(packet.toString("hex"), "c200111301820000000200646464643000");
  assert.equal(decodeViewportCreatures(packet)[0].rawEffects, 2);
  assert.deepEqual(decodeSkillRemoval(coldCancelPacket(512)), { definition: 7, target: 512 });
  for (const id of [-1, 5600, 1.5]) assert.throws(() => coldCancelPacket(id));
  cold.close();
});
function motionHarness() {
  let now = 0;
  const m = monster(),
    monsters = new Map([[512, m]]),
    cold = new MonsterCold(0),
    jobs: { resolve: (path: { x: number; y: number }[] | null) => void }[] = [];
  const motion = new MonsterMotion(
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
    undefined,
    undefined,
    undefined,
    (m) => cold.active(m),
  );
  return {
    m,
    monsters,
    cold,
    motion,
    jobs,
    time(value: number) {
      now = value;
    },
  };
}
test("cold changes an accepted in-flight path to strict700/910ms; expiry restores400 without resetting its route or step clock", async () => {
  const h = motionHarness();
  try {
    h.motion.tick(h.monsters);
    h.jobs[0]!.resolve([
      { x: 100, y: 100 },
      { x: 101, y: 100 },
      { x: 102, y: 101 },
      { x: 103, y: 101 },
      { x: 104, y: 101 },
    ]);
    await Promise.resolve();
    h.cold.apply(h.m);
    h.time(700);
    h.motion.tick(h.monsters);
    assert.equal(h.m.x, 100);
    h.time(701);
    h.motion.tick(h.monsters);
    assert.equal(h.m.x, 101);
    h.time(1611);
    h.motion.tick(h.monsters);
    assert.equal(h.m.x, 101);
    h.time(1612);
    h.motion.tick(h.monsters);
    assert.equal(h.m.x, 102);
    for (let p = 1; p <= 9; p++) h.cold.tick(h.monsters, p * 1000, () => {});
    h.time(9500);
    h.motion.tick(h.monsters);
    assert.equal(h.m.x, 103);
    h.cold.tick(h.monsters, 10000, () => {});
    h.time(10000);
    h.motion.tick(h.monsters);
    assert.equal(h.m.x, 104);
  } finally {
    h.cold.close();
    await h.motion.close();
  }
});
test("cold adds800 to the current AI deadline, no stack or refresh; clearing it makes an already due decision eligible", async () => {
  const h = motionHarness();
  try {
    h.cold.apply(h.m);
    h.time(0);
    h.motion.tick(h.monsters);
    assert.equal(h.jobs.length, 0);
    h.time(799);
    h.motion.tick(h.monsters);
    assert.equal(h.jobs.length, 0);
    h.time(800);
    h.motion.tick(h.monsters);
    assert.equal(h.jobs.length, 1);
    h.jobs[0]!.resolve(null);
    await Promise.resolve();
    assert.equal(h.cold.apply(h.m), false);
    h.time(1599);
    h.motion.tick(h.monsters);
    assert.equal(h.jobs.length, 1);
    h.cold.reset(h.m, h.m);
    h.time(1600);
    h.motion.tick(h.monsters);
    assert.equal(h.jobs.length, 2);
  } finally {
    h.cold.close();
    await h.motion.close();
  }
});
