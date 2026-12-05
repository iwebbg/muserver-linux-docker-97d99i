import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { resolveMonsterHit, ordinaryMonsterAttack } from "../src/monster-combat.ts";
import { readMonsterCombatSettings } from "../src/config/monster-combat.ts";
import { receivedDamageReply } from "../src/combat-replies.ts";
import { validateHero, type Hero } from "../src/character-packets.ts";
import { World, type Actor } from "../src/world.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { readItemDefinitions } from "../src/items/definitions.ts";
import { readMonsterResources, type Monster } from "../src/monsters.ts";
import { characterTemplate } from "../../dataserver/src/character-template.ts";
import { buildNormalHitReference } from "./normal-hit-reference.ts";
import { Characters } from "../../dataserver/src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
const items = await readItemDefinitions("config/items"),
  attrs = (await readMonsterResources("config/monsters")).definitions.get(0)!;
function monster(): Monster {
  return {
    id: 512,
    definition: 0,
    attributes: {
      ...attrs,
      level: 1,
      damageMin: 2000,
      damageMax: 2000,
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
function hero() {
  const h = characterTemplate(16)!;
  return {
    ...h,
    Name: "DamageHero",
    Class: 16,
    cLevel: 1,
    Experience: 0,
    LevelUpPoint: 0,
    Money: 1234,
    Life: 10000,
    MaxLife: 12035,
    Vitality: 4000,
    Mana: 20,
    MaxMana: 20,
    MapNumber: 0,
    MapPosX: 100,
    MapPosY: 100,
    MapDir: 3,
    PkLevel: 3,
    CtlCode: 0,
    DbVersion: 1,
    Inventory: Buffer.alloc(760, 255).toString("hex"),
    MagicList: h.MagicList.toString("hex"),
    Quest: "ff".repeat(50),
  };
}
function fixture(random = () => 0) {
  let now = 0;
  const terrain = Buffer.alloc(65536),
    world = new World(
      new Map([[0, terrain]]),
      () => now,
      undefined,
      readSimulationSettings(),
      () => 0,
      items,
      undefined,
      random,
      undefined,
      readMonsterCombatSettings({ MU_MONSTER_ATTACKS_ENABLED: "1" }),
    );
  const packets: Buffer[] = [],
    a: Actor = {
      id: 4800,
      account: "Audio",
      epoch: randomUUID(),
      hero: hero(),
      revision: 0,
      visible: new Set(),
      send: (p) => packets.push(Buffer.from(p)),
      disconnect() {},
    };
  world.monsters.set(512, monster());
  world.add(a);
  return { world, a, packets, terrain, time: (v: number) => (now = v) };
}
test("monster combat settings are strict, opt-in and forwarded only to GameServer", async () => {
  assert.equal(readMonsterCombatSettings().enabled, false);
  assert.equal(readMonsterCombatSettings({ MU_MONSTER_ATTACKS_ENABLED: "1" }).enabled, true);
  for (const value of ["", " ", "2", "true", "01"])
    assert.throws(() => readMonsterCombatSettings({ MU_MONSTER_ATTACKS_ENABLED: value }), /MU_MONSTER_ATTACKS_ENABLED/);
  const compose = await readFile("compose.yaml", "utf8"),
    main = await readFile("services/gameserver/src/main.ts", "utf8");
  assert.equal(compose.match(/MU_MONSTER_ATTACKS_ENABLED:/g)?.length, 1);
  assert.match(compose, /MU_MONSTER_ATTACKS_ENABLED: \$\{MU_MONSTER_ATTACKS_ENABLED-0\}/);
  assert.match(main, /readMonsterCombatSettings\(process.env\)/);
  for (const id of [66, 73, 77, 89, 95, 112, 118, 124, 130])
    assert.equal(ordinaryMonsterAttack({ ...monster(), definition: id }), false);
  for (const attackType of [1, 50, 100, 103])
    assert.equal(ordinaryMonsterAttack({ ...monster(), attributes: { ...attrs, attackType } }), false);
});
test(
  "monster accuracy, damage and RNG consumption match1200 actual compiled source cases",
  { timeout: 30000 },
  async () => {
    const temp = await mkdtemp(join(tmpdir(), "mu-monster-hit-"));
    try {
      const binary = await buildNormalHitReference(temp, true);
      let seed = 53424;
      const rand = () => {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          return seed >>> 17;
        },
        cases: { input: string; expected: string }[] = [];
      for (let i = 0; i < 1200; i++) {
        const m = {
            level: 1 + (rand() % 400) + (i % 2 === 0 ? 65536 : 0),
            damageMin: rand() % 10000,
            damageMax: 0,
            attackRating: 1 + rand(),
          },
          t = { defense: rand() % 10000, blocking: rand() };
        m.damageMax = m.damageMin + (rand() % 1000);
        const raw = Array.from({ length: 16 }, rand);
        let draws = 0;
        const result = resolveMonsterHit(m, t, () => raw[draws++]!);
        cases.push({
          input: [m.level, m.damageMin, m.damageMax, m.attackRating, t.defense, t.blocking, ...raw].join(" "),
          expected: [result.damage, result.flags, draws].join(" "),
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
    const m = { level: 1, damageMin: 2, damageMax: 2, attackRating: 5 };
    assert.deepEqual(
      resolveMonsterHit(m, { defense: 0, blocking: 6 }, () => 3),
      { damage: 0, flags: 32 },
    );
    assert.deepEqual(
      resolveMonsterHit(m, { defense: 0, blocking: 6 }, () => 2),
      { damage: 0, flags: 0 },
    );
    assert.equal(resolveMonsterHit(m, { defense: 3, blocking: 0 }, () => 0).damage, 1);
    for (const value of [-1, 32768, NaN, 0.5])
      assert.throws(() => resolveMonsterHit(m, { defense: 0, blocking: 0 }, () => value), /random/);
    assert.throws(() => resolveMonsterHit({ ...m, attackRating: 0 }, { defense: 0, blocking: 0 }), /state/);
    assert.throws(() => resolveMonsterHit({ ...m, level: 32768 }, { defense: 0, blocking: 0 }), /state/);
  },
);
test("received-damage egress permits only the exact committed HP and durability bytes", () => {
  const h = hero(),
    bytes = Buffer.from(h.Inventory, "hex");
  bytes.fill(0, 20, 30);
  bytes[20] = 224;
  bytes[22] = 2;
  h.Inventory = bytes.toString("hex");
  const next = Buffer.from(bytes);
  next[22] = 1;
  const hit = { damage: 20, wear: 2 },
    reply = {
      ok: true,
      revision: 1,
      Life: 9980,
      damage: 20,
      Inventory: next.toString("hex"),
      changes: [{ slot: 2, durability: 1 }],
    };
  assert.equal(receivedDamageReply(h, reply, 0, hit).packets[0]!.toString("hex"), "c1062a020100");
  for (const edit of [
    { revision: 2 },
    { Life: 9999 },
    { damage: 21 },
    { Inventory: h.Inventory },
    { changes: [] },
    { changes: [{ slot: 1, durability: 1 }] },
  ])
    assert.throws(() => receivedDamageReply(h, { ...reply, ...edit }, 0, hit));
  const refused = { ok: false, revision: 0, Life: h.Life, damage: 0, Inventory: h.Inventory, changes: [] };
  assert.equal(receivedDamageReply(h, refused, 0, hit).packets.length, 0);
  assert.throws(() => receivedDamageReply(h, { ...refused, Life: 0 }, 0, hit));
});
test("world rejects stale/dead/safe/walled/GM/out-of-range and magic attacks before any durable hit", async () => {
  const f = fixture(() => 32767),
    m = f.world.monsters.get(512)!;
  let charged = 0;
  f.a.receivedDamage = async () => {
    charged++;
    return true;
  };
  try {
    for (const edit of [
      { definition: 66 },
      { attributes: { ...m.attributes, attackType: 103 } },
      { life: 0 },
      { map: 3 },
      { x: 116 },
    ]) {
      const bad = { ...m, ...edit };
      f.world.monsters.set(512, bad);
      f.world.tick();
      await f.world.combat.monsterAttack(bad, f.a);
    }
    f.world.monsters.set(512, m);
    f.world.tick();
    f.a.hero.CtlCode = 8;
    await f.world.combat.monsterAttack(m, f.a);
    f.a.hero.CtlCode = 0;
    f.a.hero.Life = 0;
    await f.world.combat.monsterAttack(m, f.a);
    f.a.hero.Life = 10000;
    for (const at of [100 + 100 * 256, 101 + 100 * 256]) {
      f.terrain[at] = 1;
      await f.world.combat.monsterAttack(m, f.a);
      f.terrain[at] = 4;
      await f.world.combat.monsterAttack(m, f.a);
      f.terrain[at] = 0;
    }
    await f.world.combat.monsterAttack({ ...m }, f.a);
    await f.world.combat.monsterAttack(m, { ...f.a });
    assert.equal(charged, 0);
    await f.world.combat.monsterAttack(m, f.a);
    assert.equal(charged, 1);
  } finally {
    await f.world.close();
  }
});
test("AI readiness coalesces in-flight monster attacks and misses never spend an inventory revision", async () => {
  const f = fixture(() => 0),
    m = f.world.monsters.get(512)!;
  let resolve: () => void = () => {},
    count = 0;
  f.a.monsterAttack = () => {
    count++;
    return new Promise<void>((yes) => (resolve = yes));
  };
  try {
    f.world.tick();
    f.time(500);
    f.world.tick();
    assert.equal(count, 1);
    f.time(1000);
    f.world.tick();
    assert.equal(count, 1);
    resolve();
    await new Promise((yes) => setImmediate(yes));
    f.time(1500);
    f.world.tick();
    assert.equal(count, 2);
    resolve();
    let charged = 0;
    f.a.receivedDamage = async () => {
      charged++;
      return true;
    };
    await f.world.combat.monsterAttack(m, f.a);
    assert.equal(charged, 0);
    assert.ok(f.packets.some((p) => p.toString("hex") === "c1071512c02000"));
  } finally {
    await f.world.close();
  }
});
test("ordinary hit rolls armor before the source25% target reaction and death only after durable HP", async () => {
  let draws = 0;
  const raw = [32767, 0, 0, 0],
    f = fixture(() => raw[draws++]!),
    m = f.world.monsters.get(512)!;
  f.a.receivedDamage = async (hit) => {
    assert.equal(draws, 4);
    f.a.hero.Life -= hit.damage;
    return true;
  };
  try {
    await f.world.combat.monsterAttack(m, f.a);
    const p = f.packets.find((p) => p[2] === 0x15)!;
    assert.ok(p);
    assert.equal(p[3]! & 128, 128);
    assert.equal(p.readUInt16BE(3) & 32767, 4800);
    assert.equal(draws, 4);
    assert.equal(f.packets.filter((p) => p[2] === 0x17).length, 0);
  } finally {
    await f.world.close();
  }
});
test("dead player routes stop and new observers do not create an already dying character", async () => {
  const f = fixture();
  try {
    const oldPackets: Buffer[] = [],
      old = {
        ...f.a,
        id: 4801,
        hero: { ...hero(), Name: "OldPeer" },
        visible: new Set<number>(),
        send: (p: Buffer) => oldPackets.push(p),
      };
    f.world.add(old);
    assert.ok(old.visible.has(4800));
    f.a.hero.Life = 0;
    f.world.playerDied(f.a);
    const newPackets: Buffer[] = [],
      fresh = {
        ...old,
        id: 4802,
        hero: { ...hero(), Name: "NewPeer" },
        visible: new Set<number>(),
        send: (p: Buffer) => newPackets.push(p),
      };
    f.world.add(fresh);
    assert.equal(fresh.visible.has(4800), false);
    assert.equal(old.visible.has(4800), true);
    assert.equal(oldPackets.filter((p) => p[2] === 0x17).length, 1);
  } finally {
    await f.world.close();
  }
});
test("queued intents revalidate replacement identities and a refused durable hit sends no damage", async () => {
  const f = fixture(() => 32767),
    m = f.world.monsters.get(512)!;
  let charged = 0;
  f.a.receivedDamage = async () => {
    charged++;
    return false;
  };
  try {
    const queued: Monster[] = [];
    f.a.monsterAttack = (target) => {
      queued.push(target);
    };
    f.world.combat.scheduleMonsterAttack(m, f.a);
    f.world.monsters.set(512, { ...m });
    await f.world.combat.monsterAttack(queued[0]!, f.a);
    assert.equal(charged, 0);
    f.world.monsters.set(512, m);
    await f.world.combat.monsterAttack(m, f.a);
    assert.equal(charged, 1);
    assert.equal(f.a.hero.Life, 10000);
    assert.equal(f.packets.filter((p) => p[2] === 0x15 || p[2] === 0x17).length, 0);
    let done: () => void = () => {};
    f.a.receivedDamage = () =>
      new Promise<boolean>(
        (yes) =>
          (done = () => {
            f.a.hero.Life = 0;
            yes(true);
          }),
      );
    const pending = f.world.combat.monsterAttack(m, f.a);
    f.world.remove(f.a);
    const replacement = { ...f.a, hero: hero() };
    f.world.add(replacement);
    done();
    await pending;
    assert.equal(replacement.hero.Life, 10000);
    assert.equal(f.packets.filter((p) => p[2] === 0x17).length, 0);
  } finally {
    await f.world.close();
  }
});
test(
  "character admission floors sub-one Life/Mana durably and rolls back lease on SQL failure",
  { timeout: 30000 },
  async () => {
    const f = await worldFixture();
    try {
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
          server: "Floor",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "FloorHero", classCode: 16 });
      await f.db("Character").where("Name", "FloorHero").update({ Life: 0.5, Mana: 0 });
      await f.db.raw(
        "CREATE FUNCTION public.reject_floor() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected floor failure'; END; $$",
      );
      await f.db.raw(
        'CREATE TRIGGER reject_floor AFTER UPDATE OF "Life" ON "Character" FOR EACH ROW EXECUTE FUNCTION public.reject_floor()',
      );
      await assert.rejects(store.select({ ...lease, name: "FloorHero" }), { code: "P0001" });
      const old = await f.db("Character").where("Name", "FloorHero").first();
      assert.equal(old.Life, 0.5);
      assert.equal(old.Mana, 0);
      assert.equal(
        (await f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first())
          .character_name,
        null,
      );
      await f.db.raw('DROP TRIGGER reject_floor ON "Character"');
      await f.db.raw("DROP FUNCTION public.reject_floor()");
      const selected = await store.select({ ...lease, name: "FloorHero" });
      assert.equal(validateHero(selected.hero as Hero).Life, 1);
      assert.equal(validateHero(selected.hero as Hero).Mana, 1);
      const row = await f.db("Character").where("Name", "FloorHero").first();
      assert.equal(row.Life, 1);
      assert.equal(row.Mana, 1);
      assert.deepEqual(row.Inventory, old.Inventory);
      assert.equal(row.Money, old.Money);
    } finally {
      await f.close();
    }
  },
);
test(
  "native monster attacks commit HP/armor once after lost reply, notify peers and allow source1HP reentry",
  { timeout: 30000 },
  async () => {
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
        undefined,
        readMonsterCombatSettings({ MU_MONSTER_ATTACKS_ENABLED: "1" }),
      ),
      f = await worldFixture({ world, dropFirstReceivedDamageReply: true }),
      clients: any[] = [];
    try {
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        profile = await readBundledLoginProfile(clientRoot),
        sessions = new Sessions(f.db, f.secret),
        store = new Characters(f.db),
        bytes = Buffer.alloc(760, 255);
      bytes.fill(0, 20, 30);
      bytes[20] = 224;
      bytes[22] = 2;
      bytes.writeUInt32BE(42, 23);
      for (const [account, name] of [
        ["Audio", "DamageHero"],
        ["Other", "PeerHero"],
      ]) {
        const owner = randomUUID(),
          connection = randomUUID(),
          login = await sessions.login({
            account: account!,
            password: "TestPass",
            owner,
            connection,
            ip: "127.0.0.1",
            server: "Seed",
          });
        if (login.result !== 1) throw Error("seed login failed");
        const lease = { account: login.account, owner, connection, token: login.token };
        await store.create({ ...lease, name: name!, classCode: 16 });
        await f
          .db("Character")
          .where("Name", name)
          .update({
            Life: 10000,
            MaxLife: 12035,
            Vitality: 4000,
            Mana: 20,
            MaxMana: 20,
            Inventory: account === "Audio" ? bytes : Buffer.alloc(760, 255),
            MapNumber: 0,
            MapPosX: 100,
            MapPosY: 100,
          });
        await sessions.release(lease);
      }
      async function connect(account: string) {
        const client = new NativeSession(
          { host: "127.0.0.1", port: f.csPort },
          profile,
          () => {},
          (s: string) => Buffer.from(s, "ascii"),
        );
        clients.push(client);
        await client.refresh();
        await client.chooseServer(0);
        await until(() => client.snapshot().phase === "login", "login missing");
        client.login(account, "TestPass");
        await until(() => client.snapshot().phase === "characters", "roster missing");
        client.chooseCharacter(0);
        await until(() => client.snapshot().phase === "selected", "entry missing");
        return client;
      }
      const client = await connect("Audio"),
        peer = await connect("Other"),
        packets: Buffer[] = [],
        peerPackets: Buffer[] = [];
      for (const [c, out] of [
        [client, packets],
        [peer, peerPackets],
      ] as const) {
        const receive = c.receive.bind(c);
        c.receive = (p: Uint8Array, s: number | null) => {
          out.push(Buffer.from(p));
          receive(p, s);
        };
      }
      assert.equal(client.snapshot().entry.life, 10000);
      const m = monster();
      world.monsters.set(512, m);
      world.tick();
      now = 500;
      world.tick();
      await until(() => packets.some((p) => p[2] === 0x15), "damage reply missing");
      const row = () => f.db("Character").where("Name", "DamageHero").first(),
        first = await row(),
        actor = [...world.actors.values()].find((a) => a.account === "Audio")!;
      assert.ok(first.Life < 10000);
      assert.equal(first.Life, actor.hero.Life);
      assert.equal(first.Inventory[22], 1);
      assert.equal(packets.filter((p) => p[2] === 0x2a).length, 1);
      assert.ok(peerPackets.some((p) => p.toString("hex") === "c1071802000764"));
      assert.equal(peerPackets.filter((p) => p[2] === 0x15).length, 0);
      const tries = f.receivedDamageAttempts;
      assert.equal(tries.length, 2);
      assert.deepEqual(tries[0], tries[1]);
      const serials = await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial");
      // Refreshed profile sees armor breaking; no debt reset on durability changes.
      now = 1000;
      world.tick();
      await until(async () => (await row()).Inventory[22] === 0, "second armor decrement missing");
      await until(() => packets.filter((p) => p[2] === 0x15).length === 2, "second hit missing");
      assert.equal(Buffer.from(actor.hero.Inventory, "hex")[22], 0);
      const lethal = { ...m, attributes: { ...m.attributes, damageMin: 30000, damageMax: 30000 } };
      world.monsters.set(512, lethal);
      world.tick();
      now = 1500;
      world.tick();
      await until(() => packets.some((p) => p[2] === 0x17), "death missing");
      assert.equal(actor.hero.Life, 0);
      assert.equal((await row()).Life, 0);
      assert.equal(packets.filter((p) => p[2] === 0x17).length, 1);
      assert.equal(peerPackets.filter((p) => p[2] === 0x17).length, 1);
      assert.equal(packets.filter((p) => p[2] === 0x15).length, 2, "lethal source result is death17, not damage15");
      const pos = [actor.hero.MapPosX, actor.hero.MapPosY];
      world.setPosition(actor, Buffer.from([0xc1, 5, 0x11, 101, 100]));
      assert.deepEqual([actor.hero.MapPosX, actor.hero.MapPosY], pos);
      now = 2500;
      world.tick();
      assert.equal(packets.filter((p) => p[2] === 0x17).length, 1);
      world.monsters.clear();
      client.disconnect();
      await until(() => !world.actors.has(actor.id), "dead actor remains");
      await until(
        async () => !(await f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first()),
        "lease remains",
      );
      const reconnect = await connect("Audio"),
        restored = await row();
      assert.equal(restored.Life, 1);
      assert.equal(reconnect.snapshot().entry.life, 1);
      assert.equal(restored.Inventory[22], 0);
      assert.deepEqual(await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial"), serials);
    } finally {
      clients.forEach((c) => c.disconnect());
      await f.close();
    }
  },
);
