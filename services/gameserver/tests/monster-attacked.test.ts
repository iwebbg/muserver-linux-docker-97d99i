import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { attackedMonster, monsterAttackedWall } from "../src/monster-attacked.ts";
import { MonsterMessages } from "../src/monster-messages.ts";
import { monsterMind, decideMonster, type MonsterMind } from "../src/monster-ai.ts";
import { MonsterMotion } from "../src/monster-motion.ts";
import { World, type Actor } from "../src/world.ts";
import { readMonsterResources, type Monster } from "../src/monsters.ts";
import { readItemDefinitions } from "../src/items/definitions.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { monsterPath } from "../src/monster-path.ts";
import { characterTemplate } from "../../dataserver/src/character-template.ts";
import { source, clientRoot, until, worldFixture } from "./world-fixture.ts";
import { buildMonsterAttackedReference } from "./monster-attacked-reference.ts";
const attributes = (await readMonsterResources("config/monsters")).definitions.get(0)!;
function monster(): Monster {
  return {
    id: 512,
    definition: 0,
    attributes: {
      ...attributes,
      attribute: 1,
      attackType: 0,
      attackRange: 1,
      moveRange: 0,
      viewRange: 12,
      attackSpeed: 500,
      blocking: 0,
      defense: 0,
    },
    spawn: { section: 0, definition: 0, map: 0, distance: 0, x: 100, y: 100, direction: 3 },
    map: 0,
    x: 100,
    y: 100,
    direction: 3,
    life: 100,
    maxLife: 100,
  };
}
function actor(id = 4800, x = 105, y = 100): Actor {
  const h = characterTemplate(16)!;
  return {
    id,
    account: "Audio",
    epoch: String(id),
    revision: 0,
    visible: new Set(),
    send() {},
    disconnect() {},
    combatCost: async () => true,
    awardExperience() {},
    hero: {
      ...h,
      Name: "HitKnight",
      cLevel: 1,
      LevelUpPoint: 0,
      Experience: 0,
      Money: 0,
      PkLevel: 3,
      CtlCode: 0,
      DbVersion: 1,
      MapNumber: 0,
      MapPosX: x,
      MapPosY: y,
      MapDir: 3,
      Inventory: h.Inventory.toString("hex"),
      MagicList: h.MagicList.toString("hex"),
      Quest: "ff".repeat(50),
    },
  };
}
test(
  "ordinary attacked handler and CheckWall2 match1000 compiled source cases including -1 recall truthiness and RNG counts",
  { timeout: 30000 },
  async () => {
    const temp = await mkdtemp(join(tmpdir(), "mu-attacked-"));
    try {
      const binary = await buildMonsterAttackedReference(temp),
        inputs: string[] = [],
        expected: string[] = [];
      for (let i = 0; i < 1000; i++) {
        const base = monster(),
          a = actor(1, 100 + (i % 9), 100 + (i % 3)),
          old = actor(2, 98, 101),
          attribute = i % 13 === 0 ? 0 : i % 3 === 0 ? 2 : 1,
          emotion = (i % 4) as 0 | 1 | 2 | 3,
          moving = i % 5 < 2,
          attack = i % 7 < 3,
          mode = Math.trunc(i / 7) % 5;
        const m: Monster = {
          ...base,
          attributes: { ...base.attributes, attribute, attackRange: i % 4, attackType: i % 11 === 0 ? 100 : 0 },
          life: i % 19 === 0 ? 16777219 : i % 3 === 0 ? 49 : 50,
          maxLife: i % 19 === 0 ? 33554440 : i % 2 === 0 ? 100 : 101,
        };
        a.hero.Life = i % 17 === 0 ? 0 : 110;
        const target = i % 2 === 0 || attack ? 2 : -1,
          mind: MonsterMind = { enemy: target === 2 ? old : null, emotion, count: i % 12, delay: 500, attack };
        const terrain = Buffer.alloc(65536);
        for (let n = 0; n < 65536; n++) {
          const x = n % 256,
            y = n >>> 8;
          terrain[n] =
            mode === 1 && (x + y) % 7 === 0
              ? 4
              : mode === 2 && (x + y) % 5 === 0
                ? 2
                : mode === 3 && (x + y) % 11 === 0
                  ? 1
                  : mode === 4 && (x + y) % 3 === 0
                    ? 6
                    : 0;
        }
        let seed = i + 791,
          draws = 0;
        const roll = (size: number) => {
          draws++;
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          return (seed >>> 17) % size;
        };
        attackedMonster(
          m,
          mind,
          a,
          moving,
          (x, y) => terrain[x + y * 256]!,
          (target) => monsterAttackedWall(terrain, m, { x: target.hero.MapPosX, y: target.hero.MapPosY }),
          roll,
        );
        inputs.push(
          [
            attribute,
            emotion,
            i % 12,
            target,
            Number(attack),
            Number(moving),
            m.life,
            m.maxLife,
            m.attributes.attackRange,
            m.attributes.attackType,
            a.hero.MapPosX,
            a.hero.MapPosY,
            Number(a.hero.Life > 0),
            mode,
            i + 791,
          ].join(" "),
        );
        expected.push(
          [
            mind.emotion,
            mind.count,
            mind.enemy?.id ?? -1,
            Number(mind.attack),
            draws,
            monsterAttackedWall(terrain, m, { x: a.hero.MapPosX, y: a.hero.MapPosY }),
          ].join(" "),
        );
      }
      const run = spawnSync(binary, [], {
        input: [inputs.length, ...inputs].join("\n") + "\n",
        encoding: "utf8",
        timeout: 10000,
      });
      assert.equal(run.status, 0, run.stderr);
      const lines = run.stdout.trim().split("\n");
      assert.equal(lines.length, expected.length);
      lines.forEach((v, i) => assert.equal(v, expected[i], inputs[i]));
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  },
);
test("attacked0 and stagger4 share ten first-free slots with strict100ms, stable dispatch and literal DWORD wrap", () => {
  const q = new MonsterMessages(),
    m = {},
    a = actor(),
    seen: number[] = [];
  for (let i = 0; i < 5; i++) {
    assert.equal(q.attacked(m, a, 0), true);
    assert.equal(q.add(m, 0), true);
  }
  assert.equal(q.attacked(m, a, 0), false);
  assert.equal(q.add(m, 0), false);
  q.drain(m, 100, (x) => seen.push(x.code));
  assert.equal(seen.length, 0);
  q.drain(m, 101, (x) => seen.push(x.code));
  assert.deepEqual(seen, [0, 4, 0, 4, 0, 4, 0, 4, 0, 4]);
  assert.equal(q.attacked(m, a, 200), true);
  const replacement = {};
  q.drain(replacement, 301, (x) => seen.push(x.code));
  assert.equal(seen.length, 10);
  q.attacked(replacement, a, 0xffffffd0);
  q.drain(replacement, 0xffffffd0, (x) => seen.push(x.code));
  assert.equal(seen.length, 11);
});
test("escape uses signed-short accumulated MTX/MTY,800ms and all three source count decisions, without a moveRange gate", () => {
  const m = monster(),
    a = actor(),
    mind: MonsterMind = { ...monsterMind(), emotion: 2, count: 2, enemy: a };
  let goal = { x: 100, y: 100 };
  for (const [x, count, emotion] of [
    [97, 1, 2],
    [94, 0, 2],
    [91, 0, 0],
  ]) {
    const decision = decideMonster(
      m,
      mind,
      [a],
      m,
      () => 4,
      () => false,
      () => {
        throw Error("escape draws no RNG");
      },
      goal,
    );
    assert.deepEqual(decision.destination, { x, y: 100 });
    assert.equal(mind.delay, 800);
    assert.equal(mind.count, count);
    assert.equal(mind.emotion, emotion);
    goal = decision.destination!;
  }
  mind.emotion = 2;
  mind.count = 1;
  assert.equal(
    decideMonster(
      m,
      mind,
      [a],
      m,
      () => 0,
      () => true,
      () => 0,
      { x: -32767, y: 100 },
    ).destination!.x,
    32766,
  );
});
test("motion dispatches a moving low-life attacked message after100ms, preserves the route and then requests an actual escape path", async () => {
  let now = 0,
    draws = 0;
  const m = monster(),
    a = actor(),
    actors = new Map([[a.id, a]]),
    monsters = new Map([[m.id, m]]),
    moves: { x: number; y: number }[] = [],
    requests: any[] = [];
  m.life = 49;
  const motion = new MonsterMotion(
    new Map([[0, Buffer.alloc(65536)]]),
    readSimulationSettings(),
    () => now,
    () => {
      draws++;
      return 0;
    },
    (_, end) => moves.push(end),
    () => ({
      failed: false,
      submit: async (r) => {
        requests.push(r);
        return monsterPath({ x: r.sx, y: r.sy }, { x: r.tx, y: r.ty }, () => false);
      },
      close: async () => {},
    }),
    actors,
  );
  try {
    motion.tick(monsters);
    now = 500;
    motion.tick(monsters);
    await new Promise((yes) => setImmediate(yes));
    assert.deepEqual(moves, [{ x: 104, y: 100 }]);
    motion.attacked(m, a);
    now = 600;
    motion.tick(monsters);
    assert.equal(draws, 1);
    now = 601;
    motion.tick(monsters);
    assert.equal(draws, 2);
    assert.equal(m.x, 100);
    assert.equal(moves.length, 1);
    for (const t of [901, 1302, 1703, 2104]) {
      now = t;
      motion.tick(monsters);
      await new Promise((yes) => setImmediate(yes));
    }
    assert.equal(m.x, 104);
    assert.deepEqual(moves.at(-1), { x: 101, y: 100 });
    assert.equal(requests.length, 2);
  } finally {
    await motion.close();
  }
});
test("dispatch rejects a departed/replaced sender and disabled AI never allocates its attacked work", async () => {
  for (const disabled of [false, true]) {
    let now = 0,
      draws = 0;
    const m = monster(),
      a = actor(),
      actors = new Map([[a.id, a]]),
      monsters = new Map([[m.id, m]]),
      motion = new MonsterMotion(
        new Map([[0, Buffer.alloc(65536)]]),
        readSimulationSettings({ MU_MONSTER_AI_ENABLED: disabled ? "0" : "1" }),
        () => now,
        () => {
          draws++;
          return 0;
        },
        () => {},
        undefined,
        actors,
      );
    try {
      motion.tick(monsters);
      motion.attacked(m, a);
      actors.set(a.id, { ...a, epoch: "replacement" });
      now = 101;
      motion.tick(monsters);
      assert.equal(draws, disabled ? 0 : 1);
    } finally {
      await motion.close();
    }
  }
});
test(
  "public native hit during a chase yields a delayed escape10 with no fake teleport, extra HP loss or actor changes",
  { timeout: 30000 },
  async () => {
    let now = 0;
    const items = await readItemDefinitions("config/items"),
      base = monster(),
      m: Monster = { ...base, x: 177, y: 128, life: 40, spawn: { ...base.spawn, x: 177, y: 128 } };
    const world = new World(
        new Map([[0, Buffer.alloc(65536)]]),
        () => now,
        undefined,
        readSimulationSettings(),
        () => 0,
        items,
        undefined,
        () => 1,
      ),
      f = await worldFixture({ world });
    let c: any;
    try {
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        profile = await readBundledLoginProfile(clientRoot),
        { normalAttackRequest } = await source("/packages/protocol/src/normal-attack.ts");
      c = new NativeSession(
        { host: "127.0.0.1", port: f.csPort },
        profile,
        () => {},
        (s: string) => Buffer.from(s, "ascii"),
      );
      await c.refresh();
      await c.chooseServer(0);
      await until(() => c.snapshot().phase === "login", "login missing");
      c.login("Audio", "TestPass");
      await until(() => c.snapshot().phase === "characters", "roster missing");
      c.createCharacter("RunKnight", 1);
      await until(() => c.snapshot().characters.length === 1, "create missing");
      c.chooseCharacter(0);
      await until(() => c.snapshot().phase === "selected", "entry missing");
      const packets: Buffer[] = [],
        receive = c.receive.bind(c);
      c.receive = (p: Uint8Array, s: number | null) => {
        if ([0x10, 0x11, 0x15, 0x17].includes(p[2]!)) packets.push(Buffer.from(p));
        receive(p, s);
      };
      world.monsters.set(m.id, m);
      world.tick();
      now = 500;
      world.tick();
      await until(() => packets.some((p) => p[2] === 0x10 && p[5] === 181), "chase missing");
      c.send(normalAttackRequest(m.id, 3, profile));
      await until(() => m.life < 40, "native hit missing");
      const life = m.life;
      now = 600;
      world.tick();
      now = 601;
      world.tick();
      for (const t of [901, 1302, 1703, 2104]) {
        now = t;
        world.tick();
        await new Promise((yes) => setImmediate(yes));
      }
      await until(() => packets.some((p) => p[2] === 0x10 && p[5] === 178), "source escape missing");
      assert.equal(m.x, 181);
      assert.equal(m.life, life);
      assert.ok(life > 0);
      assert.equal(packets.filter((p) => (p[2] === 0x11 || p[2] === 0x17) && p.readUInt16BE(3) === m.id).length, 0);
      assert.equal((await f.db("Character").where("Name", "RunKnight").first()).Life, 110);
    } finally {
      c?.disconnect();
      await f.close();
    }
  },
);

test("a late roaming worker cannot install a route after attacked0 acquired a new target", async () => {
  let now = 0,
    resolve: (path: any) => void = () => {},
    moves = 0;
  const m = monster(),
    a = actor(),
    actors = new Map<number, Actor>(),
    monsters = new Map([[m.id, m]]),
    roamer = { ...m, attributes: { ...m.attributes, moveRange: 2 }, spawn: { ...m.spawn, distance: 10 } };
  monsters.set(m.id, roamer);
  const motion = new MonsterMotion(
    new Map([[0, Buffer.alloc(65536)]]),
    readSimulationSettings(),
    () => now,
    () => 1 / 32768,
    () => moves++,
    () => ({ failed: false, submit: () => new Promise((yes) => (resolve = yes)), close: async () => {} }),
    actors,
  );
  try {
    motion.tick(monsters);
    actors.set(a.id, a);
    motion.attacked(roamer, a);
    now = 101;
    motion.tick(monsters);
    resolve([
      { x: 100, y: 100 },
      { x: 99, y: 100 },
    ]);
    await new Promise((yes) => setImmediate(yes));
    assert.equal(moves, 0);
    assert.equal(motion.target(roamer), undefined);
  } finally {
    await motion.close();
  }
});

test("an accumulated escape goal beyond the map is retained but never submitted to a worker", async () => {
  let now = 0;
  const m = monster();
  m.x = 1;
  m.life = 49;
  const a = actor(4800, 6, 100),
    actors = new Map([[a.id, a]]),
    monsters = new Map([[m.id, m]]),
    requests: any[] = [];
  const motion = new MonsterMotion(
    new Map([[0, Buffer.alloc(65536)]]),
    readSimulationSettings(),
    () => now,
    () => 0,
    () => {},
    () => ({
      failed: false,
      submit: async (r) => {
        assert.ok(r.tx >= 0 && r.tx <= 255);
        requests.push(r);
        return monsterPath({ x: r.sx, y: r.sy }, { x: r.tx, y: r.ty }, () => false);
      },
      close: async () => {},
    }),
    actors,
  );
  try {
    motion.tick(monsters);
    now = 500;
    motion.tick(monsters);
    await new Promise((yes) => setImmediate(yes));
    motion.attacked(m, a);
    now = 601;
    motion.tick(monsters);
    for (const t of [901, 1302, 1703, 2104, 2505, 2906, 3307, 4107]) {
      now = t;
      motion.tick(monsters);
      await new Promise((yes) => setImmediate(yes));
    }
    assert.equal(m.x, 2);
    assert.equal(requests.length, 2);
    assert.equal(motion.target(m), undefined);
  } finally {
    await motion.close();
  }
});

test("ordinary attacked dispatch cannot activate unsupported summon or trap AI", async () => {
  for (const scope of ["summon", "trap"]) {
    let now = 0,
      draws = 0;
    const base = monster(),
      m: Monster = {
        ...base,
        definition: scope === "trap" ? 100 : base.definition,
        attributes: { ...base.attributes, attribute: scope === "summon" ? 100 : 1 },
      },
      a = actor(4800, 101, 100),
      actors = new Map([[a.id, a]]),
      monsters = new Map([[m.id, m]]),
      motion = new MonsterMotion(
        new Map([[0, Buffer.alloc(65536)]]),
        readSimulationSettings(),
        () => now,
        () => {
          draws++;
          return 0;
        },
        () => {},
        undefined,
        actors,
      );
    try {
      motion.tick(monsters);
      motion.attacked(m, a);
      now = 101;
      motion.tick(monsters);
      assert.equal(draws, 0);
    } finally {
      await motion.close();
    }
  }
});
