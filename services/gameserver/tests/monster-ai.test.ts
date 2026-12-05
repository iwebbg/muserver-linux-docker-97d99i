import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  MonsterPerception,
  monsterSees,
  nearestMonsterEnemy,
  monsterChasePosition,
  monsterLineClear,
  monsterMind,
  decideMonster,
  type MonsterMind,
} from "../src/monster-ai.ts";
import { readMonsterResources, type Monster } from "../src/monsters.ts";
import { characterTemplate } from "../../dataserver/src/character-template.ts";
import { World, type Actor } from "../src/world.ts";
import { MonsterMotion } from "../src/monster-motion.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { monsterPath } from "../src/monster-path.ts";
import { source, clientRoot, until, worldFixture } from "./world-fixture.ts";
import { buildMonsterAiReference } from "./monster-ai-reference.ts";
const attributes = (await readMonsterResources("config/monsters")).definitions.get(0)!;
function monster(): Monster {
  return {
    id: 512,
    definition: 0,
    attributes: { ...attributes, attackRange: 1, viewRange: 12, attackType: 0, moveRange: 2 },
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
  const h = characterTemplate(0)!;
  return {
    id,
    account: "Audio",
    epoch: String(id),
    revision: 0,
    visible: new Set(),
    send() {},
    disconnect() {},
    hero: {
      ...h,
      Name: `Hero${id}`,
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
test("nearest enemy uses strict floored distance, source frustum, stable20 slots and selected identities", () => {
  const m = monster(),
    perception = new MonsterPerception(),
    actors = new Map<number, Actor>();
  for (let i = 0; i < 21; i++) {
    const a = actor(4800 + i, 101, 100);
    actors.set(a.id, a);
  }
  let view = perception.refresh(m, actors);
  assert.equal(view.length, 20);
  assert.equal(nearestMonsterEnemy(m, view), actors.get(4800));
  const old = actors.get(4800)!;
  actors.delete(4800);
  const replacement = actor(4800, 102, 100);
  actors.set(4800, replacement);
  view = perception.refresh(m, actors);
  assert.equal(view[0], replacement);
  assert.ok(!view.includes(old));
  const a = actor(1, 105, 100);
  assert.equal(nearestMonsterEnemy({ ...m, attributes: { ...m.attributes, viewRange: 5 } }, [a]), null);
  a.hero.CtlCode = 8;
  assert.equal(nearestMonsterEnemy(m, [a]), null);
  a.hero.CtlCode = 0;
  a.hero.Life = 0;
  assert.equal(nearestMonsterEnemy(m, [a]), null);
  assert.equal(monsterSees(m, actor(1, 115, 100)), false);
  assert.equal(monsterSees(m, actor(1, 95, 100)), true);
});
test("chase uses attackType range bonus and seven fallback neighbors; walls check bit4", () => {
  const m = monster(),
    a = actor();
  assert.deepEqual(
    monsterChasePosition(m, a, () => 0),
    { x: 104, y: 100 },
  );
  assert.deepEqual(
    monsterChasePosition({ ...m, attributes: { ...m.attributes, attackType: 100 } }, a, () => 0),
    { x: 102, y: 100 },
  );
  assert.deepEqual(
    monsterChasePosition(m, a, (x, y) => (x === 104 && y === 100 ? 2 : 0)),
    { x: 106, y: 100 },
  );
  assert.equal(
    monsterChasePosition(m, a, () => 4),
    null,
  );
  const terrain = Buffer.alloc(65536);
  terrain[100 + 100 * 256] = 8;
  assert.equal(monsterLineClear(terrain, m, { x: 105, y: 100 }), true);
  terrain[103 + 100 * 256] = 4;
  assert.equal(monsterLineClear(terrain, m, { x: 105, y: 100 }), false);
});
test("normal decision state and RNG counts match600 compiled source BaseAct cases", { timeout: 30000 }, async () => {
  const temp = await mkdtemp(join(tmpdir(), "mu-ai-"));
  try {
    const binary = await buildMonsterAiReference(temp),
      inputs: string[] = [],
      expected: string[] = [];
    for (let i = 0; i < 600; i++) {
      const emotion = ([0, 1, 2, 3] as const)[i % 4]!,
        count = i % 35,
        target = emotion === 0 ? -1 : 1,
        delay = [400, 500, 1000][i % 3]!,
        attackRange = i % 4,
        attackType = i % 7 === 0 ? 100 : 0,
        moveRange = i % 4,
        distance = i % 10,
        viewRange = 3 + (i % 12),
        mode = Math.trunc(i / 3) % 4,
        initial = i + 777,
        attack = i % 5 === 0;
      const m = {
        ...monster(),
        spawn: { ...monster().spawn, distance },
        attributes: { ...attributes, attackRange, attackType, moveRange, viewRange, attackSpeed: 1000 },
      };
      const players = [actor(1, 102 + (i % 8), 100 + (i % 3)), actor(2, 98, 101), actor(3, 105, 105)];
      players[2]!.hero.CtlCode = i % 2 ? 8 : 0;
      const mind: MonsterMind = { enemy: target < 0 ? null : players[target - 1]!, emotion, count, delay, attack };
      let seed = initial,
        draws = 0;
      const roll = (size: number) => {
        draws++;
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return (seed >>> 17) % size;
      };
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
                : 0;
      }
      const decision = decideMonster(
        m,
        mind,
        players,
        { x: 100, y: 100 },
        (x, y) => terrain[x + y * 256] ?? 4,
        (to) => monsterLineClear(terrain, m, to),
        roll,
      );
      inputs.push(
        [
          emotion,
          count,
          target,
          delay,
          attackRange,
          attackType,
          moveRange,
          distance,
          viewRange,
          mode,
          initial,
          Number(attack),
          ...players.flatMap((a) => [a.hero.MapPosX, a.hero.MapPosY, 1, a.hero.CtlCode & 8 ? 2 : 0]),
        ].join(" "),
      );
      expected.push(
        [
          mind.emotion,
          mind.count,
          mind.enemy?.id ?? -1,
          mind.delay,
          decision.destination ? 1 : 0,
          decision.destination?.x ?? 100,
          decision.destination?.y ?? 100,
          Number(!!mind.attack),
          draws,
        ].join(" "),
      );
    }
    const run = spawnSync(binary, [], {
      input: `${inputs.length}\n${inputs.join("\n")}\n`,
      encoding: "utf8",
      timeout: 5000,
      maxBuffer: 1048576,
    });
    assert.equal(run.status, 0, run.stderr);
    const lines = run.stdout.trim().split("\n");
    assert.equal(lines.shift(), "vertices -16 0 0 16 9 -1 1 -9");
    let bitmap = "view ";
    for (let y = 84; y <= 116; y++)
      for (let x = 84; x <= 116; x++) bitmap += monsterSees(monster(), actor(1, x, y)) ? "1" : "0";
    assert.equal(lines.shift(), bitmap, "source polygon across1089 cells");
    assert.equal(lines.length, expected.length);
    lines.forEach((s, i) => assert.equal(s, expected[i], `case${i}: ${inputs[i]}`));
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

function chaseHarness() {
  let now = 0;
  const terrain = Buffer.alloc(65536),
    m = monster(),
    a = actor(),
    actors = new Map([[a.id, a]]),
    monsters = new Map([[m.id, m]]),
    requests: { request: any; resolve: (path: any) => void }[] = [],
    moves: any[] = [],
    stops: Monster[] = [];
  const motion = new MonsterMotion(
    new Map([[0, terrain]]),
    readSimulationSettings(),
    () => now,
    () => 0,
    (m, end, direction) => moves.push({ m, end, direction }),
    () => ({
      failed: false,
      submit: (request) => new Promise((resolve) => requests.push({ request, resolve })),
      close: async () => {},
    }),
    actors,
    () => [a.hero.MapPosX + a.hero.MapPosY * 256],
    (m) => stops.push(m),
  );
  return {
    motion,
    m,
    a,
    actors,
    monsters,
    requests,
    moves,
    stops,
    terrain,
    tick: (time: number) => {
      now = time;
      motion.tick(monsters);
    },
    accept: async (index = 0) => {
      const { request: r, resolve } = requests[index]!;
      resolve(
        monsterPath(
          { x: r.sx, y: r.sy },
          { x: r.tx, y: r.ty },
          (x, y) => terrain[x + y * 256]! > 1 || r.occupied.includes(x + y * 256),
        ),
      );
      await Promise.resolve();
    },
  };
}
test("chase uses bounded worker paths beyond a zero spawn leash and cancels an active route on selected ID reuse", async () => {
  const h = chaseHarness();
  try {
    h.tick(0);
    assert.equal(h.requests.length, 0);
    h.tick(499);
    assert.equal(h.requests.length, 0);
    h.tick(500);
    assert.equal(h.requests.length, 1);
    assert.deepEqual([h.requests[0]!.request.tx, h.requests[0]!.request.ty], [104, 100]);
    await h.accept();
    assert.equal(h.moves.length, 1);
    assert.equal(h.m.x, 100);
    h.tick(900);
    assert.equal(h.m.x, 100);
    h.tick(901);
    assert.equal(h.m.x, 101);
    h.actors.set(h.a.id, actor(h.a.id, 110, 100));
    h.tick(902);
    assert.equal(h.stops.length, 1);
    assert.equal(h.motion.target(h.m), undefined);
    h.tick(1200);
    assert.equal(h.m.x, 101, "reused ID cannot inherit the old path");
  } finally {
    await h.motion.close();
  }
});
test("moving, disconnected, dead or newly GM targets reject a pending path reply", async () => {
  for (const mode of ["moving", "disconnect", "dead", "gm"]) {
    const h = chaseHarness();
    try {
      h.tick(0);
      h.tick(500);
      assert.equal(h.requests.length, 1);
      if (mode === "moving") h.a.hero.MapPosX++;
      if (mode === "disconnect") h.actors.delete(h.a.id);
      if (mode === "dead") h.a.hero.Life = 0;
      if (mode === "gm") h.a.hero.CtlCode = 8;
      await h.accept();
      assert.equal(h.moves.length, 0, mode);
      assert.equal(h.m.x, 100);
    } finally {
      await h.motion.close();
    }
  }
});
test("safe target in attack range clears readiness, walls preserve the previous delay and acquisition respects dead/GM filters", () => {
  const m = monster(),
    a = actor(1, 101, 100),
    mind = { ...monsterMind(), enemy: a, emotion: 1 as const, count: 30 };
  const result = decideMonster(
    m,
    mind,
    [a],
    m,
    () => 1,
    () => true,
    () => 0,
  );
  assert.equal(result.ready, undefined);
  assert.equal(mind.enemy, null);
  assert.equal(mind.delay, m.attributes.attackSpeed);
  const blocked = { ...monsterMind(), enemy: a, emotion: 1 as const, count: 30 };
  assert.deepEqual(
    decideMonster(
      m,
      blocked,
      [a],
      m,
      () => 0,
      () => false,
      () => 0,
    ),
    {},
  );
  assert.equal(blocked.delay, 500);
});
test(
  "real TCP session sees source chase endpoint without a fabricated monster damage acknowledgement",
  { timeout: 15000 },
  async () => {
    let now = 100;
    const terrain = Buffer.alloc(65536),
      world = new World(
        new Map([[0, terrain]]),
        () => now,
        undefined,
        readSimulationSettings({ MU_SIMULATION_WORKERS: "1" }),
        () => 0,
      ),
      m = monster();
    world.monsters.set(m.id, m);
    const f = await worldFixture({ world }),
      clients: any[] = [];
    try {
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        profile = await readBundledLoginProfile(clientRoot);
      const client = new NativeSession(
        { host: "127.0.0.1", port: f.csPort },
        profile,
        () => {},
        (name: string) => Buffer.from(name, "ascii"),
      );
      clients.push(client);
      await client.refresh();
      await client.chooseServer(0);
      await until(() => client.snapshot().phase === "login", "login missing");
      client.login("Audio", "TestPass");
      await until(() => client.snapshot().phase === "characters", "roster missing");
      client.createCharacter("ChaseHero", 0);
      await until(() => client.snapshot().characters.length === 1, "create missing");
      await f.db("Character").where("Name", "ChaseHero").update({ MapPosX: 105, MapPosY: 100 });
      client.chooseCharacter(0);
      await until(() => client.snapshot().phase === "selected", "entry missing");
      const watcher = new NativeSession(
        { host: "127.0.0.1", port: f.csPort },
        profile,
        () => {},
        (name: string) => Buffer.from(name, "ascii"),
      );
      clients.push(watcher);
      await watcher.refresh();
      await watcher.chooseServer(0);
      await until(() => watcher.snapshot().phase === "login", "watcher login missing");
      watcher.login("Other", "TestPass");
      await until(() => watcher.snapshot().phase === "characters", "watcher roster missing");
      watcher.createCharacter("ChaseWatch", 0);
      await until(() => watcher.snapshot().characters.length === 1, "watcher create missing");
      await f.db("Character").where("Name", "ChaseWatch").update({ MapPosX: 99, MapPosY: 99, CtlCode: 8 });
      watcher.chooseCharacter(0);
      await until(() => watcher.snapshot().phase === "selected", "watcher entry missing");
      const observed: Buffer[] = [],
        watchReceive = watcher.receive.bind(watcher);
      watcher.receive = (p: Uint8Array, s: number | null) => {
        observed.push(Buffer.from(p));
        watchReceive(p, s);
      };
      const packets: Buffer[] = [],
        receive = client.receive.bind(client);
      client.receive = (p: Uint8Array, s: number | null) => {
        packets.push(Buffer.from(p));
        receive(p, s);
      };
      now = 600;
      world.tick();
      now = 1100;
      world.tick();
      await until(() => packets.some((p) => p[2] === 0x10), "chase endpoint missing");
      assert.equal(packets.find((p) => p[2] === 0x10)!.toString("hex"), "c108100200686430");
      assert.equal(m.x, 100);
      now = 1501;
      world.tick();
      assert.equal(m.x, 101);
      assert.equal(client.snapshot().lastMovement.id, 512);
      assert.equal(
        packets.some((p) => p[2] === 0x15 || p[2] === 0x17),
        false,
      );
      const row = await f.db("Character").where("Name", "ChaseHero").first();
      assert.equal(row.Life, 60);
      assert.equal(row.Experience, 0);
      assert.equal(client.snapshot().phase, "selected");
      client.disconnect();
      await until(() => ![...world.actors.values()].some((a) => a.account === "Audio"), "target still selected");
      now = 1502;
      world.tick();
      await until(() => observed.some((p) => p[2] === 0x11), "observer stop correction missing");
      assert.equal(observed.find((p) => p[2] === 0x11)!.toString("hex"), "c1071102006564");
      assert.equal(watcher.snapshot().phase, "selected");
    } finally {
      clients.forEach((c) => c.disconnect());
      await f.close();
    }
  },
);
