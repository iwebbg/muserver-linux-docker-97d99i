import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { playerRespawnPosition, playerRespawnDue } from "../src/player-respawn.ts";
import { respawnReply } from "../src/combat-replies.ts";
import { readMonsterCombatSettings } from "../src/config/monster-combat.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { readItemDefinitions } from "../src/items/definitions.ts";
import { readMonsterResources, type Monster } from "../src/monsters.ts";
import { World, type Actor } from "../src/world.ts";
import type { Hero } from "../src/character-packets.ts";
import { characterTemplate } from "../../dataserver/src/character-template.ts";
import { Characters } from "../../dataserver/src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { buildPlayerRespawnReference } from "./player-respawn-reference.ts";
import { source, clientRoot, until, worldFixture } from "./world-fixture.ts";
function hero(): Hero {
  const h = characterTemplate(16)!;
  return {
    ...h,
    Name: "RebornHero",
    Class: 16,
    cLevel: 1,
    Experience: 2147483648,
    LevelUpPoint: 0,
    Money: 1234,
    Life: 0,
    MaxLife: 110,
    Mana: 0,
    MaxMana: 20,
    MapNumber: 1,
    MapPosX: 100,
    MapPosY: 100,
    MapDir: 7,
    PkLevel: 3,
    CtlCode: 0,
    DbVersion: 1,
    Inventory: h.Inventory.toString("hex"),
    MagicList: h.MagicList.toString("hex"),
    Quest: "ff".repeat(50),
  };
}
test("player regen uses strict DWORD5000ms and normal map placement gates", () => {
  assert.equal(playerRespawnDue(5100, 100), false);
  assert.equal(playerRespawnDue(5101, 100), true);
  assert.equal(playerRespawnDue(4001, 0xfffffc18), true);
  const terrain = new Map(Array.from({ length: 11 }, (_, map) => [map, Buffer.alloc(65536)]));
  assert.deepEqual(
    playerRespawnPosition(1, 100, 100, 7, terrain, () => 0),
    { map: 0, x: 130, y: 116, direction: 7 },
  );
  assert.deepEqual(
    playerRespawnPosition(10, 100, 100, 7, terrain, () => 0),
    { map: 2, x: 197, y: 35, direction: 7 },
  );
  assert.equal(playerRespawnPosition(9, 100, 100, 7, terrain), null);
  assert.equal(playerRespawnPosition(11, 100, 100, 7, terrain), null);
  assert.equal(playerRespawnPosition(3, 100, 100, 7, new Map()), null);
  assert.throws(() => playerRespawnPosition(0, 100, 100, 7, terrain, () => 32768), /random/);
});
test(
  "player placement and RNG consumption match400 compiled original GetMapPos cases",
  { timeout: 30000 },
  async () => {
    const temp = await mkdtemp(join(tmpdir(), "mu-player-respawn-"));
    try {
      const binary = await buildPlayerRespawnReference(temp);
      let seed = 49321;
      const rand = () => {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          return seed >>> 17;
        },
        cases: { input: string; expected: string }[] = [];
      for (let i = 0; i < 400; i++) {
        const map = i % 9,
          mode = i % 3,
          raw = Array.from({ length: 100 }, rand),
          terrain = Buffer.alloc(65536);
        for (let y = 0; y < 256; y++)
          for (let x = 0; x < 256; x++)
            terrain[x + y * 256] = mode === 0 ? 0 : mode === 1 ? 4 : (x + y) % 3 === 0 ? 8 : 1;
        let draws = 0;
        const actual = playerRespawnPosition(
          map,
          10,
          10,
          7,
          new Map([
            [map, terrain],
            [0, terrain],
          ]),
          () => raw[draws++]!,
        );
        assert.equal(actual === null, mode === 1);
        cases.push({
          input: [map === 1 ? 0 : map, 10, 10, mode, ...raw].join(" "),
          expected: [actual?.x ?? 10, actual?.y ?? 10, draws].join(" "),
        });
      }
      const run = spawnSync(binary, [], {
        input: [cases.length, ...cases.map((c) => c.input)].join("\n") + "\n",
        encoding: "utf8",
        timeout: 10000,
        maxBuffer: 1048576,
      });
      assert.ifError(run.error);
      assert.equal(run.status, 0, run.stderr);
      const lines = run.stdout.trim().split("\n");
      assert.equal(lines.length, cases.length);
      lines.forEach((v, i) => assert.equal(v, cases[i]!.expected, cases[i]!.input));
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  },
);
test("respawn packet preserves source24-byte alignment, unsigned EXP bits and strict committed state", async () => {
  const h = hero(),
    position = { map: 0, x: 130, y: 116, direction: 7 },
    reply = {
      ok: true,
      revision: 1,
      positionRevision: 1,
      Inventory: h.Inventory,
      Experience: h.Experience,
      Money: h.Money,
      Life: 110,
      MaxLife: 110,
      Mana: 20,
      MaxMana: 20,
      MapNumber: 0,
      MapPosX: 130,
      MapPosY: 116,
      MapDir: 7,
      levelRules: { startingLevelUpPoints: 0, pointsPerLevel: 8 },
    };
  const { packet } = respawnReply(h, reply, 0, position, 1),
    { decodeCharacterRevival } = await source("/packages/protocol/src/character-revival.ts");
  assert.equal(packet.length, 24);
  assert.equal(packet.subarray(0, 12).toString("hex"), "c118f304827400076e001400");
  assert.equal(packet.readUInt16LE(14), 0);
  assert.equal(packet.readUInt32LE(16), 2147483648);
  assert.equal(packet.readUInt32LE(20), 1234);
  const decoded = decodeCharacterRevival(packet);
  assert.equal(decoded.life, 110);
  assert.equal(decoded.ability, 12);
  assert.equal(respawnReply(h, reply, 0, position, 1, 7).packet.readUInt16LE(12), 7);
  assert.equal(decoded.map, 0);
  assert.equal(decoded.experience, 2147483648);
  for (const edit of [
    { revision: 2 },
    { positionRevision: 2 },
    { Life: 109 },
    { MapPosX: 131 },
    { Experience: 0 },
    { Inventory: "ff".repeat(760) },
    { Money: 1235 },
  ])
    assert.throws(() => respawnReply(h, { ...reply, ...edit }, 0, position, 1));
  assert.throws(() => respawnReply({ ...h, Life: 1 }, reply, 0, position, 1));
});
test("world queues one due player respawn and removes an old corpse before announcing revived player", async () => {
  let now = 0,
    resolve: () => void = () => {},
    count = 0;
  const world = new World(
      new Map([
        [0, Buffer.alloc(65536)],
        [1, Buffer.alloc(65536)],
      ]),
      () => now,
      undefined,
      readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }),
      undefined,
      new Map(),
      undefined,
      undefined,
      () => 0,
    ),
    packets: Buffer[] = [],
    a: Actor = {
      id: 4800,
      account: "Audio",
      epoch: randomUUID(),
      hero: { ...hero(), Life: 110, MapNumber: 0, MapPosX: 130, MapPosY: 116 },
      revision: 0,
      visible: new Set(),
      send: (p) => packets.push(p),
      disconnect() {},
      respawn: () => {
        count++;
        return new Promise<void>((yes) => (resolve = yes));
      },
    },
    peerPackets: Buffer[] = [],
    peer = {
      ...a,
      id: 4801,
      hero: { ...a.hero, Name: "PeerHero" },
      visible: new Set<number>(),
      send: (p: Buffer) => peerPackets.push(p),
    };
  world.add(a);
  world.add(peer);
  a.hero.Life = 0;
  world.playerDied(a);
  try {
    now = 5000;
    world.tick();
    assert.equal(count, 0);
    now = 5001;
    world.tick();
    assert.equal(count, 1);
    world.tick();
    assert.equal(count, 1);
    assert.deepEqual(world.respawnPosition(a), { map: 0, x: 130, y: 116, direction: 7 });
    world.playerRevived(
      a,
      { ...a.hero, Life: 110, Mana: 20 },
      1,
      Buffer.from([0xc1, 24, 0xf3, 4, ...Array(20).fill(0)]),
    );
    resolve();
    await new Promise((yes) => setImmediate(yes));
    world.tick();
    assert.equal(count, 1);
    const removed = peerPackets.findIndex((p) => p.toString("hex") === "c106140112c0"),
      created = peerPackets.findIndex((p, i) => i > removed && p[0] === 0xc2 && p[3] === 0x12);
    assert.ok(removed >= 0 && created > removed);
    assert.equal(world.respawnPosition(a), null);
  } finally {
    resolve();
    await world.close();
  }
});
test(
  "native encrypted player respawn replays one committed relocation and resumes movement/reconnect",
  { timeout: 30000 },
  async () => {
    const items = await readItemDefinitions("config/items"),
      attrs = (await readMonsterResources("config/monsters")).definitions.get(0)!;
    let now = 0,
      draws = 0;
    const raw = [32767, 0, 2, 1],
      world = new World(
        new Map([[0, Buffer.alloc(65536)]]),
        () => now,
        undefined,
        readSimulationSettings(),
        () => 0,
        items,
        undefined,
        () => raw[draws++ % 4]!,
        () => 0,
        readMonsterCombatSettings({ MU_MONSTER_ATTACKS_ENABLED: "1" }),
      ),
      f = await worldFixture({ world, dropFirstRespawnReply: true }),
      clients: any[] = [];
    try {
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        profile = await readBundledLoginProfile(clientRoot),
        sessions = new Sessions(f.db, f.secret),
        store = new Characters(f.db);
      for (const [account, name, x, y] of [
        ["Audio", "RebornHero", 100, 100],
        ["Other", "PeerHero", 115, 110],
      ] as const) {
        const owner = randomUUID(),
          connection = randomUUID(),
          login = await sessions.login({
            account,
            password: "TestPass",
            owner,
            connection,
            ip: "127.0.0.1",
            server: "Seed",
          });
        if (login.result !== 1) throw Error("seed login failed");
        const lease = { account: login.account, owner, connection, token: login.token };
        await store.create({ ...lease, name, classCode: 16 });
        await f.db("Character").where("Name", name).update({ MapNumber: 0, MapPosX: x, MapPosY: y, Money: 1234 });
        await sessions.release(lease);
      }
      async function connect(account: string) {
        const c = new NativeSession(
          { host: "127.0.0.1", port: f.csPort },
          profile,
          () => {},
          (s: string) => Buffer.from(s, "ascii"),
        );
        clients.push(c);
        await c.refresh();
        await c.chooseServer(0);
        await until(() => c.snapshot().phase === "login", "login missing");
        c.login(account, "TestPass");
        await until(() => c.snapshot().phase === "characters", "roster missing");
        c.chooseCharacter(0);
        await until(() => c.snapshot().phase === "selected", "entry missing");
        return c;
      }
      const client = await connect("Audio"),
        peer = await connect("Other"),
        packets: { p: Buffer; sequence: number | null }[] = [],
        peerPackets: Buffer[] = [];
      const receive = client.receive.bind(client);
      client.receive = (p: Uint8Array, s: number | null) => {
        packets.push({ p: Buffer.from(p), sequence: s });
        receive(p, s);
      };
      const receivePeer = peer.receive.bind(peer);
      peer.receive = (p: Uint8Array, s: number | null) => {
        peerPackets.push(Buffer.from(p));
        receivePeer(p, s);
      };
      const m: Monster = {
        id: 512,
        definition: 0,
        attributes: {
          ...attrs,
          level: 1,
          damageMin: 200,
          damageMax: 200,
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
      world.monsters.set(512, m);
      world.tick();
      now = 500;
      world.tick();
      await until(() => packets.some(({ p }) => p[2] === 0x17), "death missing");
      world.monsters.clear();
      const actor = [...world.actors.values()].find((a) => a.account === "Audio")!,
        row = () => f.db("Character").where("Name", "RebornHero").first(),
        dead = await row();
      assert.equal(dead.Life, 0);
      const serials = await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial");
      now = 5500;
      world.tick();
      await new Promise((yes) => setTimeout(yes, 60));
      assert.equal(f.respawnAttempts.length, 0);
      now = 5501;
      world.tick();
      await until(() => client.snapshot().revival?.event === 1, "native revival missing");
      const restored = await row(),
        revival = packets.find(({ p }) => p[2] === 0xf3 && p[3] === 4)!;
      assert.equal(revival.sequence, 0, "F3/04 must use the encrypted server sequence");
      assert.equal(revival.p.length, 24);
      assert.equal(restored.Life, 110);
      assert.equal(restored.Mana, 20);
      assert.equal(restored.MapPosX, 130);
      assert.equal(restored.MapPosY, 116);
      assert.equal(actor.hero.Life, 110);
      assert.equal(client.snapshot().entry.life, 110);
      assert.equal(client.snapshot().position.x, 130);
      assert.equal(dead.Money, 1222);
      assert.equal(restored.Money, dead.Money);
      assert.deepEqual(restored.Inventory, dead.Inventory);
      assert.equal(f.respawnAttempts.length, 2);
      assert.deepEqual(f.respawnAttempts[0], f.respawnAttempts[1]);
      assert.equal(packets.filter(({ p }) => p[2] === 0xf3 && p[3] === 4).length, 1);
      const removed = peerPackets.findIndex((p) => p.toString("hex") === "c106140112c0"),
        created = peerPackets.findIndex((p, i) => i > removed && p[0] === 0xc2 && p[3] === 0x12);
      assert.ok(removed >= 0 && created > removed);
      client.requestMovement([
        { x: 130, y: 116 },
        { x: 131, y: 116 },
      ]);
      await until(() => packets.some(({ p }) => p[2] === 0x10), "post-respawn move missing");
      now = 5901;
      world.tick();
      await until(() => actor.hero.MapPosX === 131, "post-respawn movement did not advance");
      client.disconnect();
      await until(() => !world.actors.has(actor.id), "actor remains");
      await until(
        async () => !(await f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first()),
        "lease remains",
      );
      const reconnect = await connect("Audio");
      assert.equal(reconnect.snapshot().entry.x, 131);
      assert.equal(reconnect.snapshot().entry.life, 110);
      assert.deepEqual(await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial"), serials);
    } finally {
      clients.forEach((c) => c.disconnect());
      await f.close();
    }
  },
);
