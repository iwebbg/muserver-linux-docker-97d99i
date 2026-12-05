import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { MonsterRespawn, monsterRespawnDelay, monsterRespawnDue } from "../src/monster-respawn.ts";
import { readMonsterResources, type Monster } from "../src/monsters.ts";
import { characterTemplate } from "../../dataserver/src/character-template.ts";
import type { Actor } from "../src/world.ts";
import { World } from "../src/world.ts";
import { MonsterMotion } from "../src/monster-motion.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { readItemDefinitions } from "../src/items/definitions.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
const attributes = (await readMonsterResources("config/monsters")).definitions.get(0)!;
function monster(): Monster {
  return {
    id: 512,
    definition: 0,
    attributes: { ...attributes, regenTime: 1, defense: 0, blocking: 0, level: 1 },
    spawn: { section: 0, definition: 0, map: 0, distance: 5, x: 101, y: 100, direction: 3 },
    map: 0,
    x: 101,
    y: 100,
    direction: 3,
    life: 100,
    maxLife: 100,
  };
}
function harness(m = monster(), random = () => 0) {
  let now = 0,
    place = true;
  const monsters = new Map([[m.id, m]]),
    deaths = new WeakMap<Monster, number>(),
    removed: Monster[] = [],
    created: Monster[] = [];
  const life = new MonsterRespawn(
    {
      monsters,
      deaths,
      clock: () => now,
      canPlace: () => place,
      availableMap: () => true,
      removeView: (m) => removed.push(m),
      created: (_, m) => created.push(m),
    },
    random,
  );
  return {
    life,
    monsters,
    deaths,
    removed,
    created,
    time: (n: number) => {
      now = n;
    },
    blocked: () => {
      place = false;
    },
    unblocked: () => {
      place = true;
    },
  };
}
test("respawn uses strict DWORD death delay and fresh identities, failure retries full interval", () => {
  const m = monster(),
    h = harness(m);
  m.life = 0;
  h.deaths.set(m, 0);
  h.time(2000.9);
  h.life.tick();
  assert.equal(h.created.length, 0);
  h.time(2001);
  h.blocked();
  h.life.tick();
  assert.equal(h.removed.length, 1);
  assert.equal(h.monsters.get(512), m);
  h.unblocked();
  h.time(4001);
  h.life.tick();
  assert.equal(h.created.length, 0);
  h.time(4002);
  h.life.tick();
  const next = h.monsters.get(512)!;
  assert.notEqual(next, m);
  assert.equal(next.life, 100);
  assert.equal(next.maxLife, 100);
  assert.equal(next.direction, m.direction);
  assert.equal(h.created.length, 1);
  assert.equal(h.deaths.has(next), false);
  h.time(50000);
  h.life.tick();
  assert.equal(h.created.length, 1);
  assert.equal(monsterRespawnDue(m, 0x1000007d0, 0x100000000), false);
  assert.equal(monsterRespawnDue(m, 0x7d1, 0), true);
  assert.equal(monsterRespawnDue(m, 0x10, 0xfffff000), true);
  assert.equal(monsterRespawnDelay({ ...m, attributes: { ...m.attributes, regenTime: 2147483647 } }), 0);
});
test("dormant/event/NPC/summon lifecycles do not accidentally activate", () => {
  for (const edited of [
    { definition: 44 },
    { definition: 53 },
    { definition: 78 },
    { definition: 200 },
    { map: 9 },
    { map: 11 },
    { spawn: { ...monster().spawn, section: 3 } },
    { attributes: { ...attributes, attribute: 100 } },
  ]) {
    const m = { ...monster(), ...edited, life: 0 },
      h = harness(m);
    h.deaths.set(m, 0);
    h.time(100000);
    h.life.tick();
    assert.equal(h.created.length, 0);
    assert.equal(h.monsters.get(m.id), m);
  }
  const m = { ...monster(), life: 0 },
    h = harness(m);
  h.time(100000);
  h.life.tick();
  assert.equal(h.created.length, 0, "untracked deaths do not synthesize a timer");
});
test("special43 does not fall back to another map and invalid raw randomness refuses", () => {
  const m = { ...monster(), definition: 43, life: 0 },
    monsters = new Map([[512, m]]),
    deaths = new WeakMap<Monster, number>();
  deaths.set(m, 0);
  let removed = 0,
    placed = 0;
  const host = {
    monsters,
    deaths,
    clock: () => 2001,
    canPlace: () => {
      placed++;
      return true;
    },
    availableMap: () => false,
    removeView: () => {
      removed++;
    },
    created: () => {
      throw Error("unexpected respawn");
    },
  };
  new MonsterRespawn(host, () => 1).tick();
  assert.equal(monsters.get(512), m);
  assert.equal(placed, 0);
  assert.equal(removed, 1);
  for (const raw of [-1, 32768, NaN, 0.5]) assert.throws(() => new MonsterRespawn(host, () => raw).tick(), /random/);
});
test(
  "GetPosition/box43 respawn positions and RNG order match300 actual C++ source cases",
  { timeout: 30000 },
  async () => {
    const { buildRespawnReference } = await import("./respawn-reference.ts"),
      temp = await mkdtemp(join(tmpdir(), "mu-respawn-"));
    try {
      const binary = await buildRespawnReference(temp),
        inputs: string[] = [],
        expected: string[] = [];
      for (let i = 0; i < 300; i++) {
        const section = i % 3,
          Class = i % 5 === 0 ? 43 : 0,
          x = section === 2 ? 1 : 100,
          y = section === 2 ? 254 : 100,
          endX = 100 + (i % 11) - 3,
          endY = 100 + (i % 7) - 3,
          mode = Math.trunc(i / 3) % 3,
          initial = i + 123;
        let seed = initial,
          draws = 0;
        const random = () => {
          draws++;
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          return seed >>> 17;
        };
        const m = {
            ...monster(),
            definition: Class,
            life: 0,
            spawn: { ...monster().spawn, section, x, y, endX, endY, count: 1 },
          },
          h = harness(m, random);
        // Fixed source positions are accepted directly; Linux still requires an available valid cell.
        const canPlace = (_map: number, x: number, y: number, fixed: boolean) =>
          fixed || (x >= 0 && x <= 255 && y >= 0 && y <= 255 && mode !== 1 && (mode !== 2 || (x + y) % 3 !== 0));
        let removed = 0,
          next: Monster | undefined;
        const life = new MonsterRespawn(
          {
            monsters: h.monsters,
            deaths: h.deaths,
            clock: () => 2001,
            canPlace,
            availableMap: () => true,
            removeView: () => {
              removed++;
            },
            created: (_, m) => {
              next = m;
            },
          },
          random,
        );
        h.deaths.set(m, 0);
        life.tick();
        inputs.push([Class, section, x, y, endX, endY, mode, initial].join(" "));
        // Failed source43 stores its attempted map even while dead; that internal
        // dead-map change is not announced by the immutable Linux corpse.
        expected.push(
          [
            next ? 1 : 0,
            next?.map ??
              (Class === 43
                ? (() => {
                    let s = (Math.imul(initial, 1664525) + 1013904223) >>> 0;
                    return [0, 2, 3][(s >>> 17) % 3];
                  })()
                : m.map),
            next?.x ?? m.x,
            next?.y ?? m.y,
            draws,
            5000,
            removed,
          ].join(" "),
        );
      }
      const run = spawnSync(binary, [], {
        input: `${inputs.length}\n${inputs.join("\n")}\n`,
        encoding: "utf8",
        timeout: 5000,
      });
      assert.equal(run.status, 0, run.stderr);
      assert.deepEqual(run.stdout.trim().split("\n"), expected);
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  },
);
test("respawn preserves the source last-AI-action clock instead of adding5s after a long death", async () => {
  let now = 1000,
    draws = 0;
  const m = monster(),
    motion = new MonsterMotion(
      new Map([[0, Buffer.alloc(65536)]]),
      readSimulationSettings(),
      () => now,
      () => {
        draws++;
        return 0;
      },
      () => {},
    ),
    monsters = new Map([[512, m]]);
  motion.tick(monsters);
  assert.equal(draws, 1);
  m.life = 0;
  motion.tick(monsters);
  const next = { ...m, life: 100 };
  monsters.set(512, next);
  now = 3001;
  motion.respawn(m, next);
  motion.tick(monsters);
  assert.equal(draws, 1);
  now = 5999;
  motion.tick(monsters);
  assert.equal(draws, 1);
  now = 6000;
  motion.tick(monsters);
  assert.equal(draws, 2);
  next.life = 0;
  motion.tick(monsters);
  const again = { ...next, life: 100 };
  monsters.set(512, again);
  now = 20000;
  motion.respawn(next, again);
  motion.tick(monsters);
  assert.equal(draws, 3, "the original5s clock already elapsed while dead");
  await motion.close();
});
test("failed world placement removes the corpse once and never recreates it during the retry delay", async () => {
  let now = 100;
  const terrain = Buffer.alloc(65536),
    world = new World(
      new Map([[0, terrain]]),
      () => now,
      undefined,
      readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }),
    );
  const base = characterTemplate(0)!,
    packets: Buffer[] = [],
    m = monster();
  world.monsters.set(512, m);
  const actor: Actor = {
    id: 4800,
    account: "Audio",
    epoch: "fixture",
    revision: 0,
    visible: new Set(),
    send: (p) => packets.push(p),
    disconnect: () => {},
    hero: {
      ...base,
      Name: "RespawnOne",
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
      Inventory: base.Inventory.toString("hex"),
      MagicList: base.MagicList.toString("hex"),
      Quest: "ff".repeat(50),
    },
  };
  try {
    world.add(actor);
    assert.equal(packets.length, 1);
    m.life = 0;
    world.combat.deaths.set(m, now);
    terrain[100 * 256 + 101] = 4;
    now = 2101;
    world.tick();
    assert.equal(world.monsters.get(512), m);
    assert.deepEqual(packets.map((p) => p.toString("hex")).slice(1), ["c10614010200"]);
    terrain[100 * 256 + 101] = 0;
    now = 4101;
    world.tick();
    assert.equal(packets.length, 2);
    now = 4102;
    world.tick();
    assert.equal(packets.length, 3);
    assert.equal(packets[2]![3], 0x13);
    assert.notEqual(world.monsters.get(512), m);
    assert.equal(world.monsters.get(512)!.life, 100);
  } finally {
    await world.close();
  }
});
test(
  "actual native TCP client observes kill, exact14-before13 respawn and a second durable kill with reused ID",
  { timeout: 20000 },
  async () => {
    let now = 100;
    const terrain = Buffer.alloc(65536),
      world = new World(
        new Map([[0, terrain]]),
        () => now,
        undefined,
        readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }),
        undefined,
        await readItemDefinitions("config/items"),
        undefined,
        () => 0,
        () => 0,
      );
    const m = { ...monster(), life: 1, maxLife: 1 };
    world.monsters.set(512, m);
    const f = await worldFixture({ world }),
      clients: any[] = [];
    try {
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        { normalAttackRequest } = await source("/packages/protocol/src/normal-attack.ts"),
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
      client.createCharacter("RegenHero", 1);
      await until(() => client.snapshot().characters.length === 1, "create missing");
      await f.db("Character").where("Name", "RegenHero").update({ MapPosX: 100, MapPosY: 100 });
      client.chooseCharacter(0);
      await until(
        () => client.snapshot().phase === "selected" && client.snapshot().creatures.some((c: any) => c.id === 512),
        "monster missing",
      );
      const packets: Buffer[] = [],
        receive = client.receive.bind(client);
      client.receive = (p: Uint8Array, s: number | null) => {
        packets.push(Buffer.from(p));
        receive(p, s);
      };
      client.send(normalAttackRequest(512, 3, profile));
      await until(() => packets.some((p) => p[2] === 0x16), "kill missing");
      assert.equal((await f.db("Character").where("Name", "RegenHero").first()).cLevel, 2);
      now = 2100;
      world.tick();
      assert.equal(world.monsters.get(512), m);
      const before = packets.length;
      now = 2101;
      world.tick();
      await until(() => packets.slice(before).some((p) => p[0] === 0xc2 && p[3] === 0x13), "respawn missing");
      assert.equal(packets[before]!.toString("hex"), "c10614010200");
      assert.equal(packets[before + 1]!.toString("hex"), "c200111301820000000000656465643000");
      assert.notEqual(world.monsters.get(512), m);
      assert.equal(world.monsters.get(512)!.life, 1);
      client.send(normalAttackRequest(512, 3, profile));
      await until(() => packets.filter((p) => p[2] === 0x16).length === 2, "second kill missing");
      assert.equal((await f.db("Character").where("Name", "RegenHero").first()).cLevel, 3);
      assert.equal(packets.filter((p) => p[2] === 0x17).length, 2);
      assert.equal(client.snapshot().phase, "selected");
    } finally {
      clients.forEach((c) => c.disconnect());
      await f.close();
    }
  },
);
