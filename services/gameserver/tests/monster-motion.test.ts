import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { MonsterMotion } from "../src/monster-motion.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { readMonsterResources, type Monster } from "../src/monsters.ts";
import { World } from "../src/world.ts";
import { characterTemplate } from "../../dataserver/src/character-template.ts";
import type { Actor } from "../src/world.ts";
import type { PathCell } from "../src/monster-path.ts";
import type { MonsterPathRequest } from "../src/monster-path-pool.ts";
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
function harness(options: { decisions?: number; random?: () => number } = {}) {
  let now = 0,
    closed = false;
  const requests: { request: MonsterPathRequest; resolve: (path: readonly PathCell[] | null) => void }[] = [],
    terrain = Buffer.alloc(65536),
    m = monster(),
    monsters = new Map([[m.id, m]]),
    packets: { id: number; end: PathCell; direction: number }[] = [];
  const motion = new MonsterMotion(
    new Map([[0, terrain]]),
    readSimulationSettings({ MU_MONSTER_AI_DECISIONS_PER_TICK: String(options.decisions ?? 64) }),
    () => now,
    options.random ?? (() => 9 / 32768),
    (m, end, direction) => packets.push({ id: m.id, end, direction }),
    () => ({
      failed: false,
      submit(request) {
        return new Promise((resolve) => requests.push({ request, resolve }));
      },
      async close() {
        closed = true;
      },
    }),
  );
  return {
    motion,
    m,
    monsters,
    requests,
    packets,
    terrain,
    setNow(value: number) {
      now = value;
    },
    get closed() {
      return closed;
    },
    async accept(path: readonly PathCell[] | null, index = 0) {
      requests[index]!.resolve(path);
      await Promise.resolve();
    },
  };
}
test("simulation env is bounded, explicit and rejects blank/malformed values", () => {
  assert.deepEqual(readSimulationSettings(), { enabled: true, workers: 2, queueLimit: 128, decisionsPerTick: 64 });
  for (const [key, values] of Object.entries({
    MU_MONSTER_AI_ENABLED: ["", "2", "true"],
    MU_SIMULATION_WORKERS: ["0", "5", "1.5"],
    MU_SIMULATION_QUEUE_LIMIT: ["0", "1025"],
    MU_MONSTER_AI_DECISIONS_PER_TICK: ["0", "1025"],
  }))
    for (const value of values) assert.throws(() => readSimulationSettings({ [key]: value }), new RegExp(key));
});
test("owner advances one step only after strict400/520ms boundaries, independent of definition speed", async () => {
  const h = harness();
  try {
    h.motion.tick(h.monsters);
    assert.equal(h.requests.length, 1);
    await h.accept([
      { x: 100, y: 100 },
      { x: 101, y: 100 },
      { x: 102, y: 101 },
      { x: 103, y: 101 },
      { x: 104, y: 101 },
    ]);
    assert.deepEqual(h.packets, [{ id: 512, end: { x: 104, y: 101 }, direction: 3 }]);
    assert.equal(h.m.x, 100);
    h.setNow(400);
    h.motion.tick(h.monsters);
    assert.equal(h.m.x, 100);
    h.setNow(401);
    h.motion.tick(h.monsters);
    assert.equal(h.m.x, 101);
    h.setNow(921);
    h.motion.tick(h.monsters);
    assert.equal(h.m.x, 101);
    h.setNow(922);
    h.motion.tick(h.monsters);
    assert.equal(h.m.x, 102);
    assert.equal(h.m.direction, 4);
    h.setNow(10000);
    h.motion.tick(h.monsters);
    assert.equal(h.m.x, 103);
    assert.equal(h.m.life, 120);
    assert.deepEqual(h.motion.target(h.m), { x: 104, y: 101 });
    h.setNow(10401);
    h.motion.tick(h.monsters);
    assert.equal(h.m.x, 104);
    assert.equal(h.motion.target(h.m), undefined);
  } finally {
    await h.motion.close();
    assert.equal(h.closed, true);
  }
});
test("round robin decision budget serves every actor; stale replacement/death/relocation/shutdown results cannot move it", async () => {
  const h = harness({ decisions: 1 });
  try {
    h.monsters.set(513, monster(513, 110, 110));
    h.monsters.set(514, monster(514, 120, 120));
    for (let i = 0; i < 3; i++) h.motion.tick(h.monsters);
    assert.deepEqual(
      h.requests.map((r) => r.request.sx),
      [100, 110, 120],
    );
    h.monsters.set(512, monster());
    await h.accept([
      { x: 100, y: 100 },
      { x: 101, y: 100 },
    ]);
    assert.equal(h.packets.length, 0);
    h.monsters.get(513)!.life = 0;
    await h.accept(
      [
        { x: 110, y: 110 },
        { x: 111, y: 110 },
      ],
      1,
    );
    assert.equal(h.packets.length, 0);
    h.monsters.get(514)!.x = 121;
    await h.accept(
      [
        { x: 120, y: 120 },
        { x: 121, y: 120 },
      ],
      2,
    );
    assert.equal(h.packets.length, 0);
    h.motion.tick(h.monsters);
    const next = h.requests.length - 1;
    await h.motion.close();
    await h.accept(
      [
        { x: 100, y: 100 },
        { x: 101, y: 100 },
      ],
      next,
    );
    assert.equal(h.packets.length, 0);
  } finally {
    await h.motion.close();
  }
});
test("owner refuses malformed, blocked or newly reserved paths and preserves source partial routes", async () => {
  for (const path of [
    [
      { x: 100, y: 100 },
      { x: 103, y: 100 },
    ],
    [
      { x: 100, y: 100 },
      { x: 101, y: 100 },
    ],
    [
      { x: 100, y: 100 },
      { x: 256, y: 100 },
    ],
  ]) {
    const h = harness();
    try {
      h.terrain[101 + 100 * 256] = 8;
      h.motion.tick(h.monsters);
      await h.accept(path);
      assert.equal(h.packets.length, 0);
    } finally {
      await h.motion.close();
    }
  }
  const h = harness();
  try {
    h.monsters.set(513, monster(513, 110, 110));
    h.motion.tick(h.monsters);
    await h.accept(
      [
        { x: 110, y: 110 },
        { x: 109, y: 109 },
        { x: 108, y: 108 },
      ],
      1,
    );
    await h.accept([
      { x: 100, y: 100 },
      { x: 101, y: 101 },
      { x: 102, y: 102 },
      { x: 103, y: 103 },
      { x: 104, y: 104 },
      { x: 105, y: 105 },
      { x: 106, y: 106 },
      { x: 107, y: 107 },
      { x: 108, y: 108 },
    ]);
    assert.equal(h.packets.length, 1, "new endpoint reservation invalidates the older snapshot");
  } finally {
    await h.motion.close();
  }
  const partial = harness();
  try {
    partial.motion.tick(partial.monsters);
    await partial.accept([
      { x: 100, y: 100 },
      { x: 101, y: 100 },
    ]);
    assert.equal(partial.packets[0]!.end.x, 101);
  } finally {
    await partial.motion.close();
  }
});
test("safe/blocked target cells, distance leash, rest, dormant attribute and disabled AI never dispatch", async () => {
  for (const mode of ["safe", "blocked", "distance", "attribute", "rest", "disabled"]) {
    const h = harness({ random: mode === "rest" ? () => 0 : () => 9 / 32768 });
    try {
      if (mode === "safe") h.terrain.fill(1);
      if (mode === "blocked") h.terrain.fill(8);
      if (mode === "distance") h.monsters.set(512, { ...h.m, spawn: { ...h.m.spawn, distance: 0 } });
      if (mode === "attribute") h.monsters.set(512, { ...h.m, attributes: { ...h.m.attributes, attribute: 0 } });
      if (mode === "disabled") {
        const motion = new MonsterMotion(
          new Map([[0, h.terrain]]),
          readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }),
          () => 0,
          () => {
            throw Error("must not roll");
          },
          () => {},
        );
        motion.tick(h.monsters);
        await motion.close();
        continue;
      }
      h.motion.tick(h.monsters);
      assert.equal(h.requests.length, 0, mode);
    } finally {
      await h.motion.close();
    }
  }
});
test(
  "World uses real workers and emits native movement/current-target viewport bytes without teleporting actors",
  { timeout: 10000 },
  async () => {
    let now = 0;
    const world = new World(
        new Map([[0, Buffer.alloc(65536)]]),
        () => now,
        undefined,
        readSimulationSettings({ MU_SIMULATION_WORKERS: "1" }),
        () => 9 / 32768,
      ),
      m = monster(),
      owner = actor(4800, 100),
      far = actor(4801, 200),
      packets: Buffer[] = [];
    owner.send = (packet) => packets.push(Buffer.from(packet));
    world.monsters.set(m.id, m);
    world.add(owner);
    world.add(far);
    packets.length = 0;
    try {
      world.tick();
      const deadline = Date.now() + 5000;
      while (!packets.some((p) => p[2] === 0x10)) {
        assert.ok(Date.now() < deadline, "worker move deadline");
        await new Promise((yes) => setTimeout(yes, 10));
      }
      assert.equal(packets.find((p) => p[2] === 0x10)!.toString("hex"), "c108100200666640");
      assert.equal(m.x, 100);
      assert.equal(owner.hero.Money, 100);
      const entrant = actor(4802, 100),
        entry: Buffer[] = [];
      entrant.send = (p) => entry.push(p);
      world.add(entrant);
      const create = entry.find((p) => p[0] === 0xc2 && p[3] === 0x13)!;
      assert.deepEqual([...create.subarray(11, 15)], [100, 100, 102, 102]);
      now = 520;
      world.tick();
      assert.equal(m.x, 100);
      now = 521;
      world.tick();
      assert.deepEqual([m.x, m.y], [101, 101]);
      now = 10000;
      world.tick();
      assert.deepEqual([m.x, m.y], [102, 102]);
      assert.equal(m.life, 120);
    } finally {
      await world.close();
    }
  },
);

test(
  "NativeSession decodes moving monster endpoint over real TCP while the owner advances current XY",
  { timeout: 20000 },
  async () => {
    const { worldFixture, source, clientRoot, until } = await import("./world-fixture.ts"),
      { Sessions } = await import("../../authserver/src/sessions.ts"),
      { Characters } = await import("../../dataserver/src/characters.ts"),
      { randomUUID } = await import("node:crypto");
    let now = 0;
    const world = new World(
      new Map([[0, Buffer.alloc(65536)]]),
      () => now,
      undefined,
      readSimulationSettings({ MU_SIMULATION_WORKERS: "1" }),
      () => 9 / 32768,
    );
    let f: Awaited<ReturnType<typeof worldFixture>> | undefined, client: any;
    try {
      f = await worldFixture({ world });
      const sessions = new Sessions(f.db, f.secret),
        store = new Characters(f.db),
        owner = randomUUID(),
        connection = randomUUID(),
        login = await sessions.login({
          account: "Audio",
          password: "TestPass",
          owner,
          connection,
          ip: "127.0.0.1",
          server: "RoamingSetup",
        });
      if (login.result !== 1) throw Error("setup login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "RoamHero", classCode: 0 });
      const before = await f.db("Character").first();
      await sessions.release(lease);
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts");
      client = new NativeSession(
        { host: "127.0.0.1", port: f.csPort },
        await readBundledLoginProfile(clientRoot),
        () => {},
        (name: string) => Buffer.from(name, "ascii"),
      );
      await client.refresh();
      await client.chooseServer(0);
      await until(() => client.snapshot().phase === "login", "login ready");
      client.login("Audio", "TestPass");
      await until(() => client.snapshot().phase === "characters", "roster");
      client.chooseCharacter(0);
      await until(() => client.snapshot().phase === "selected", "entry");
      const m = monster(512, 181, 128);
      world.monsters.set(m.id, m);
      await until(
        () => client.snapshot().creatureMovements?.some((move: any) => move.id === 512),
        "native monster movement",
      );
      const move = client.snapshot().creatureMovements.find((move: any) => move.id === 512);
      assert.deepEqual([move.x, move.y], [183, 130]);
      assert.deepEqual([m.x, m.y], [181, 128]);
      now = 521;
      await until(() => m.x === 182, "first owner step");
      assert.equal(m.y, 129);
      now = 1042;
      await until(() => m.x === 183, "second owner step");
      assert.equal(m.y, 130);
      const after = await f.db("Character").first();
      for (const key of ["Inventory", "Money", "Experience", "cLevel"]) assert.deepEqual(after[key], before[key]);
    } finally {
      client?.disconnect();
      await f?.close();
      await world.close();
    }
  },
);
