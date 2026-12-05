import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  parseMonsterDefinitions,
  parseMonsterSpawns,
  readMonsterResources,
  spawnMonsters,
  monsterPacket,
  monsterNumberFields,
} from "../src/monsters.ts";
import { readMonsterSettings } from "../src/config/monsters.ts";
import { World, type Actor } from "../src/world.ts";
import { characterTemplate } from "../../dataserver/src/character-template.ts";
import { Characters } from "../../dataserver/src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
const root = "/home/zdev/Downloads/muserver 97d+99i/Data",
  directory = "config/monsters";
const defaults = readMonsterSettings();
async function resources() {
  return readMonsterResources(directory);
}
function actor(x = 100, y = 100): Actor {
  const base = characterTemplate(0)!;
  return {
    id: 4800,
    account: "Audio",
    epoch: randomUUID(),
    revision: 0,
    visible: new Set(),
    disconnect() {},
    send() {},
    hero: {
      ...base,
      Name: "MobHero",
      cLevel: 1,
      LevelUpPoint: 0,
      Experience: 0,
      Money: 0,
      PkLevel: 3,
      CtlCode: 0,
      DbVersion: 1,
      MapDir: 0,
      MapPosX: x,
      MapPosY: y,
      Inventory: base.Inventory.toString("hex"),
      MagicList: base.MagicList.toString("hex"),
      Quest: "ff".repeat(50),
    },
  };
}
test("operator JSON retains all175 definitions/28 source columns and2156 spawn rows losslessly", async () => {
  const data = await resources(),
    rows = JSON.parse(await readFile(join(directory, "Monster.json"), "utf8"));
  const lines = (await readFile(join(root, "Monster.txt")))
    .toString("latin1")
    .split(/\r?\n/)
    .map((s) => s.split("//")[0]!.trim())
    .filter((s) => s && s !== "end");
  assert.equal(data.definitions.size, 175);
  assert.equal(data.spawns.length, 2156);
  assert.equal(rows.length, lines.length);
  for (let i = 0; i < rows.length; i++) {
    const tokens = lines[i]!.match(/"[^"]*"|\S+/g)!,
      values = tokens.map((token, j) => (j === 2 ? token.slice(1, -1) : Number(token))),
      row = rows[i];
    const numeric = monsterNumberFields.map((key) => row[key]);
    numeric.splice(2, 0, row.name);
    assert.deepEqual([...numeric, ...row.resistances], values);
    assert.equal(values.length, 28);
    assert.ok(
      Object.isFrozen(data.definitions.get(row.id)) && Object.isFrozen(data.definitions.get(row.id)!.resistances),
    );
  }
  let section: number | null = null,
    index = 0;
  for (const raw of (await readFile(join(root, "MonsterSetBase.txt"), "ascii")).split(/\r?\n/)) {
    const line = raw.split("//")[0]!.trim();
    if (!line) continue;
    if (section === null) {
      section = Number(line);
      continue;
    }
    if (line === "end") {
      section = null;
      continue;
    }
    const row = data.spawns[index++]!,
      expected = line.split(/\s+/).map(Number),
      actual = [row.definition, row.map, row.distance, row.x, row.y];
    if (section === 1 || section === 3) actual.push(row.endX!, row.endY!);
    actual.push(row.direction);
    if (section === 1 || section === 3) actual.push(row.count!);
    assert.ok(row.section === section);
    assert.deepEqual(actual, expected);
  }
  assert.equal(index, data.spawns.length);
});
test("monster settings/JSON reject malformed fields, duplicate definitions and invalid files without legacy fallback", async () => {
  assert.deepEqual(defaults, { enabled: true, hpReductionPercent: 0 });
  for (const [name, high] of [
    ["MU_MONSTERS_ENABLED", "2"],
    ["MU_MONSTER_HP_REDUCTION_PERCENT", "101"],
  ])
    for (const value of ["", "-1", "1.5", "NaN", high]) assert.throws(() => readMonsterSettings({ [name!]: value! }));
  const rows = JSON.parse(await readFile(join(directory, "Monster.json"), "utf8"));
  assert.throws(() => parseMonsterDefinitions([rows[0], rows[0]]));
  for (const patch of [
    { unknown: 1 },
    { hp: -1 },
    { id: 256 },
    { resistances: [0] },
    { hp: "120" },
    { name: "bad\nname" },
  ])
    assert.throws(() => parseMonsterDefinitions([{ ...rows[0], ...patch }]));
  const base = {
    section: 1,
    definition: 0,
    map: 0,
    distance: 30,
    x: 10,
    y: 10,
    endX: 20,
    endY: 20,
    direction: -1,
    count: 2,
  };
  for (const patch of [{ count: 0 }, { x: 256 }, { section: 5 }, { direction: -2 }, { unknown: 1 }])
    assert.throws(() => parseMonsterSpawns([{ ...base, ...patch }]));
  const temp = await mkdtemp(join(tmpdir(), "mu-monsters-"));
  try {
    await assert.rejects(readMonsterResources(temp), /ENOENT/);
    await writeFile(join(temp, "Monster.json"), Buffer.alloc(1048577, 32));
    await assert.rejects(readMonsterResources(temp), /Invalid monster/);
    await writeFile(join(temp, "Monster.json"), "{bad-json-secret}");
    await assert.rejects(readMonsterResources(temp), (e: Error) => !e.message.includes("secret"));
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
test("source placement preserves half-open ranges, section2 two-stage BYTE jitter, event gates and float32 HP reduction", async () => {
  const data = await resources(),
    common = { definition: 0, map: 0, distance: 30, x: 10, y: 20, direction: -1 };
  const make = (spawns: unknown, hpReductionPercent = 0, random = () => 0) =>
    spawnMonsters(
      { ...data, spawns: parseMonsterSpawns(spawns) },
      { enabled: true, hpReductionPercent },
      () => true,
      () => true,
      random,
    );
  const ranged = make([{ ...common, section: 1, endX: 13, endY: 23, count: 2 }], 0, () => 0.999);
  assert.deepEqual(
    ranged.map((m) => [m.x, m.y, m.direction]),
    [
      [12, 22, 7],
      [12, 22, 7],
    ],
  );
  assert.equal(ranged[0]!.life, 120);
  assert.notEqual(ranged[0]!.id, ranged[1]!.id);
  assert.deepEqual(
    make([{ ...common, section: 2 }]).map((m) => [m.x, m.y]),
    [[4, 14]],
  );
  assert.deepEqual(
    make([{ ...common, section: 2, x: 0, y: 0 }]).map((m) => [m.x, m.y]),
    [[250, 250]],
  );
  assert.equal(make([{ ...common, section: 0 }], 25)[0]!.life, 90);
  assert.equal(make([{ ...common, section: 0 }], 100).length, 0);
  assert.equal(
    make([
      { ...common, section: 3, endX: 20, endY: 30, count: 2 },
      { ...common, section: 0, definition: 44 },
      { ...common, section: 0, map: 9 },
      { ...common, section: 0, map: 11 },
    ]).length,
    0,
  );
  assert.throws(
    () =>
      spawnMonsters(
        { ...data, spawns: parseMonsterSpawns([{ ...common, section: 1, endX: 20, endY: 30, count: 1 }]) },
        defaults,
        () => false,
        () => true,
        () => 0,
      ),
    /Cannot place/,
  );
});
test("actual terrain population excludes safe/blocked random cells, retains source stats and has bounded unique IDs", async () => {
  const world = await World.load(root, undefined, undefined, defaults, directory);
  assert.ok(world.monsters.size > 0);
  assert.ok(world.monsters.size <= 4200);
  assert.equal(new Set([...world.monsters.keys()]).size, world.monsters.size);
  const terrainByMap = new Map<number, Buffer>();
  for (const m of world.monsters.values()) {
    assert.ok(world.valid(m.map, m.x, m.y));
    assert.ok(m.id >= 512 && m.id < 4800);
    if (!terrainByMap.has(m.map)) terrainByMap.set(m.map, await readFile(join(root, `Terrain${m.map + 1}.att`)));
    const terrain = terrainByMap.get(m.map)!;
    if (m.spawn.section !== 0) assert.equal(terrain[3 + m.y * 256 + m.x]! & 13, 0);
    assert.equal(m.life, m.attributes.hp);
    assert.notEqual(m.map, 9);
    assert.ok(m.map < 11);
  }
  assert.equal(
    (await World.load(root, undefined, undefined, { ...defaults, enabled: false }, directory)).monsters.size,
    0,
  );
  console.log(`normal monsters on loaded maps: ${world.monsters.size}; unplaced:${world.unplacedMonsterSpawns.length}`);
});
test("monster create/removal packets use the existing native decoder and never masquerade as merchants", async () => {
  const data = await resources(),
    mob = spawnMonsters(
      {
        ...data,
        spawns: parseMonsterSpawns([{ section: 0, definition: 3, map: 0, distance: 0, x: 100, y: 100, direction: 2 }]),
      },
      defaults,
      () => true,
      () => true,
    )[0]!;
  assert.equal(monsterPacket([mob]).toString("hex"), "c200111301820003000000646464642000");
  const { decodeViewportCreatures, decodeViewportRemoval } = await source("/packages/protocol/src/viewport.ts");
  const terrain = Buffer.alloc(65536),
    world = new World(new Map([[0, terrain]])),
    current = actor(),
    packets: Buffer[] = [];
  current.send = (p) => packets.push(p);
  world.monsters.set(mob.id, mob);
  world.add(current);
  const decoded = decodeViewportCreatures(packets.find((p) => p[3] === 0x13)!);
  assert.equal(decoded[0].id, mob.id);
  assert.equal(decoded[0].definition, 3);
  assert.equal(world.merchant(current, mob.id), null);
  packets.length = 0;
  mob.x = 130;
  world.tick();
  assert.deepEqual(decodeViewportRemoval(packets.find((p) => p[2] === 0x14)!), [mob.id]);
  assert.throws(() => monsterPacket(Array(256).fill(mob)), /count limit/);
});
test("a full400-creature viewport removes displaced monsters before adding a merchant and clears the last removal", async () => {
  const data = await resources(),
    base = spawnMonsters(
      {
        ...data,
        spawns: parseMonsterSpawns([{ section: 0, definition: 3, map: 0, distance: 0, x: 100, y: 100, direction: 2 }]),
      },
      defaults,
      () => true,
      () => true,
    )[0]!,
    world = new World(new Map([[0, Buffer.alloc(65536)]])),
    current = actor(),
    packets: Buffer[] = [];
  for (let i = 0; i < 400; i++) world.monsters.set(512 + i, { ...base, id: 512 + i });
  world.merchants.set(1, { id: 1, definition: 253, map: 0, x: 116, y: 100, direction: 2, shop: 5 });
  const { decodeViewportCreatures, decodeViewportRemoval } = await source("/packages/protocol/src/viewport.ts"),
    visible = new Set<number>();
  current.send = (p) => packets.push(p);
  world.add(current);
  const consume = () => {
    for (const packet of packets) {
      if (packet[0] === 0xc1 && packet[2] === 0x14) for (const id of decodeViewportRemoval(packet)) visible.delete(id);
      if (packet[0] === 0xc2 && packet[3] === 0x13)
        for (const row of decodeViewportCreatures(packet)) visible.add(row.id);
      assert.ok(visible.size <= 400, "wire order must never temporarily overflow the client budget");
    }
    packets.length = 0;
  };
  consume();
  assert.equal(visible.size, 400);
  world.merchants.get(1)!.x = 115;
  world.tick();
  consume();
  assert.ok(visible.has(1));
  assert.equal(visible.size, 400);
  assert.ok(!visible.has(911));
  world.monsters.clear();
  world.tick();
  consume();
  assert.deepEqual([...visible], [1]);
});
test("Compose enables monsters only in GameServer with read-only operator JSON", () => {
  const out = spawnSync(
    "docker",
    ["compose", "--env-file", "/dev/null", "--profile", "game", "config", "--format", "json"],
    {
      encoding: "utf8",
      timeout: 10000,
      env: {
        ...process.env,
        POSTGRES_PASSWORD: "monster-config-test",
        MU_MONSTER_AI_ENABLED: "0",
        MU_SIMULATION_WORKERS: "3",
        MU_SIMULATION_QUEUE_LIMIT: "77",
        MU_MONSTER_AI_DECISIONS_PER_TICK: "17",
        MU_MONSTERS_ENABLED: "1",
        MU_MONSTER_HP_REDUCTION_PERCENT: "25",
      },
    },
  );
  assert.ifError(out.error);
  assert.equal(out.status, 0);
  const config = JSON.parse(out.stdout),
    game = config.services["game-server"];
  assert.equal(game.environment.MU_MONSTERS_ENABLED, "1");
  for (const [key, value] of Object.entries({
    MU_MONSTER_AI_ENABLED: "0",
    MU_SIMULATION_WORKERS: "3",
    MU_SIMULATION_QUEUE_LIMIT: "77",
    MU_MONSTER_AI_DECISIONS_PER_TICK: "17",
  })) {
    assert.equal(game.environment[key], value);
    assert.equal(config.services["data-server"].environment[key], undefined);
  }
  assert.equal(game.environment.MU_MONSTER_HP_REDUCTION_PERCENT, "25");
  assert.equal(config.services["data-server"].environment.MU_MONSTERS_ENABLED, undefined);
  assert.ok(
    game.volumes.some((v: any) => v.target === "/config/monsters" && v.source === resolve(directory) && v.read_only),
  );
});
test(
  "NativeSession receives a real monster viewport from operator JSON and reconnects without item/hero mutation",
  { timeout: 20000 },
  async () => {
    const temp = await mkdtemp(join(tmpdir(), "mu-monster-tcp-"));
    let f: Awaited<ReturnType<typeof worldFixture>> | undefined, client: any;
    try {
      await writeFile(join(temp, "Monster.json"), await readFile(join(directory, "Monster.json")));
      await writeFile(
        join(temp, "Spawns.json"),
        JSON.stringify([{ section: 0, definition: 3, map: 0, distance: 0, x: 181, y: 128, direction: 2 }]),
      );
      f = await worldFixture({ monsterSettings: defaults, monstersDirectory: temp });
      const store = new Characters(f.db),
        sessions = new Sessions(f.db, f.secret),
        owner = randomUUID(),
        connection = randomUUID(),
        login = await sessions.login({
          account: "Audio",
          password: "TestPass",
          owner,
          connection,
          ip: "127.0.0.1",
          server: "MonsterSetup",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "MobHero", classCode: 0 });
      const before = await f.db("Character").first();
      await sessions.release(lease);
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        profile = await readBundledLoginProfile(clientRoot);
      client = new NativeSession(
        { host: "127.0.0.1", port: f.csPort },
        profile,
        () => {},
        (name: string) => Buffer.from(name, "ascii"),
      );
      await client.refresh();
      await client.chooseServer(0);
      await until(() => client.snapshot().phase === "login", "login ready");
      client.login("Audio", "TestPass");
      await until(() => client.snapshot().phase === "characters", "roster ready");
      client.chooseCharacter(0);
      await until(
        () =>
          client.snapshot().phase === "selected" && client.snapshot().creatures?.some((m: any) => m.definition === 3),
        "monster viewport missing",
      );
      const monster = client.snapshot().creatures.find((m: any) => m.definition === 3);
      assert.equal(monster.id, 512);
      assert.equal(monster.x, 181);
      assert.equal(monster.y, 128);
      client.switchCharacter();
      await until(() => client.snapshot().phase === "characters", "switch roster");
      client.chooseCharacter(0);
      await until(
        () =>
          client.snapshot().phase === "selected" &&
          client.snapshot().creatures?.some((m: any) => m.definition === 3 && m.id === 512),
        "monster reentry missing",
      );
      const after = await f.db("Character").first();
      assert.deepEqual(after.Inventory, before.Inventory);
      assert.equal(after.Money, before.Money);
      assert.equal(after.Experience, before.Experience);
    } finally {
      client?.disconnect();
      await f?.close();
      await rm(temp, { recursive: true, force: true });
    }
  },
);
