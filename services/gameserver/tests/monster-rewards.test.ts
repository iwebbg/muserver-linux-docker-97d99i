import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { readMonsterDropSettings } from "../src/config/monster-drops.ts";
import { monsterDropMoney } from "../src/monster-experience.ts";
import { MonsterMessages } from "../src/monster-messages.ts";
import { buildMonsterDeathReference } from "./monster-death-reference.ts";
import { World, type Actor } from "../src/world.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { readGameplaySettings } from "../src/config/gameplay.ts";
import { readItemDefinitions } from "../src/items/definitions.ts";
import { readMonsterResources, type Monster } from "../src/monsters.ts";
import { characterTemplate } from "../../dataserver/src/character-template.ts";
import { until, worldFixture, source, clientRoot } from "./world-fixture.ts";
import { auditItemLocations } from "../../dataserver/src/items/audit.ts";
const items = await readItemDefinitions("config/items"),
  resources = await readMonsterResources("config/monsters");
function monster(hp = 1): Monster {
  return {
    id: 512,
    definition: 0,
    attributes: {
      ...resources.definitions.get(0)!,
      level: 30,
      defense: 0,
      blocking: 0,
      regenTime: 0,
      itemRate: 1,
      moneyRate: 1,
      maxItemLevel: 11,
      moveRange: 0,
    },
    spawn: { section: 0, definition: 0, map: 0, distance: 0, x: 182, y: 128, direction: 0 },
    map: 0,
    x: 182,
    y: 128,
    direction: 0,
    life: hp,
    maxLife: hp,
  };
}
function actor(id = 4800, name = "LootHero"): Actor {
  const base = characterTemplate(16)!;
  return {
    id,
    account: id === 4800 ? "Audio" : "Other",
    epoch: randomUUID(),
    revision: 0,
    visible: new Set(),
    send() {},
    disconnect() {},
    combatCost: async () => true,
    awardExperience() {},
    hero: {
      ...base,
      Name: name,
      cLevel: 1,
      Class: 16,
      LevelUpPoint: 0,
      Experience: 0,
      Money: 0,
      PkLevel: 3,
      CtlCode: 0,
      DbVersion: 1,
      MapNumber: 0,
      MapPosX: 182,
      MapPosY: 128,
      MapDir: 0,
      Inventory: Buffer.alloc(760, 255).toString("hex"),
      MagicList: base.MagicList.toString("hex"),
      Quest: "ff".repeat(50),
    },
  };
}
function fixture(percent = 0, hp = 1, ai = false, enabled = true, definition = 0) {
  let now = 0,
    seed = 89434,
    roll = () => {
      seed = (Math.imul(seed, 214013) + 2531011) >>> 0;
      return (seed >>> 16) & 32767;
    };
  const world = new World(
      new Map([[0, Buffer.alloc(65536)]]),
      () => now,
      readGameplaySettings({ MU_EXPERIENCE_RATE: "1", MU_ITEM_DROP_PERCENT: String(percent) }),
      readSimulationSettings({ MU_MONSTER_AI_ENABLED: ai ? "1" : "0" }),
      undefined,
      items,
      undefined,
      () => 0,
    ),
    m = { ...monster(hp), definition };
  world.monsters.set(m.id, m);
  world.enableMonsterDrops(
    new Map([[0, m.attributes]]),
    readMonsterDropSettings({ MU_MONSTER_DROPS_ENABLED: enabled ? "1" : "0" }),
    () => roll(),
  );
  roll = () => 0;
  return {
    world,
    m,
    time: (n: number) => {
      now = n;
    },
    rng: (r: () => number) => {
      roll = r;
    },
  };
}
test("ordinary drop settings validate .env scalars and Compose forwards each exactly once", async () => {
  assert.deepEqual(readMonsterDropSettings(), { enabled: true, devilSquareEnabled: true, eyesRate: 3, keyRate: 3 });
  for (const name of [
    "MU_MONSTER_DROPS_ENABLED",
    "MU_DEVIL_SQUARE_COMMON_MATERIALS_ENABLED",
    "MU_DEVIL_SQUARE_EYE_DROP_RATE",
    "MU_DEVIL_SQUARE_KEY_DROP_RATE",
  ]) {
    for (const value of ["", "-1", "1.5", "NaN"]) assert.throws(() => readMonsterDropSettings({ [name]: value }));
    const text = await readFile("compose.yaml", "utf8");
    assert.equal(text.match(new RegExp(name + ":", "g"))?.length, 1);
  }
  assert.deepEqual(
    readMonsterDropSettings({
      MU_MONSTER_DROPS_ENABLED: "0",
      MU_DEVIL_SQUARE_COMMON_MATERIALS_ENABLED: "0",
      MU_DEVIL_SQUARE_EYE_DROP_RATE: "1",
      MU_DEVIL_SQUARE_KEY_DROP_RATE: "2147483647",
    }),
    { enabled: false, devilSquareEnabled: false, eyesRate: 1, keyRate: 2147483647 },
  );
  assert.throws(() => readMonsterDropSettings({ MU_DEVIL_SQUARE_COMMON_MATERIALS_ENABLED: "2" }));
  assert.throws(() => readMonsterDropSettings({ MU_MONSTER_DROPS_ENABLED: "2" }));
  assert.throws(() => readMonsterDropSettings({ MU_DEVIL_SQUARE_EYE_DROP_RATE: "0" }));
  assert.throws(() => readMonsterDropSettings({ MU_DEVIL_SQUARE_KEY_DROP_RATE: "2147483648" }));
});
test(
  "shared0/4/1 queue and corpse dispatch match actual source capacity/deadlines/DWORD wrap across2500 operations",
  { timeout: 30000 },
  async () => {
    const temp = await mkdtemp(join(tmpdir(), "mu-death-reference-"));
    try {
      const binary = await buildMonsterDeathReference(temp),
        bus = new MonsterMessages(),
        m = {},
        a = actor(),
        ops: number[][] = [],
        expected: string[] = [],
        applied: number[] = [];
      let drops = 0,
        seed = 5561,
        now = 0;
      for (let i = 0; i < 2500; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const op = i < 12 ? 2 : i === 12 ? 3 : seed % 4;
        now =
          i < 12
            ? 0
            : i === 12
              ? 800
              : i === 13
                ? 801
                : i < 24
                  ? now + 101
                  : i === 24
                    ? 0xfffffff0
                    : i < 35
                      ? (now + 101) >>> 0
                      : (now + (seed % 900)) >>> 0;
        ops.push([op, now]);
        if (op === 0) bus.attacked(m, a, now);
        else if (op === 1) bus.add(m, now);
        else if (op === 2) bus.died(m, a, now);
        else
          bus.drain(m, now, (msg) => {
            applied.push(msg.code);
            if (msg.code === 1) drops++;
          });
        expected.push([drops, drops ? 500 : 0, ...applied].join(" "));
      }
      const run = spawnSync(binary, [], {
        input: [ops.length, ...ops.map((x) => x.join(" "))].join("\n") + "\n",
        encoding: "utf8",
        timeout: 5000,
        maxBuffer: 16 * 1024 * 1024,
      });
      assert.equal(run.status, 0, run.stderr || String(run.error));
      assert.deepEqual(run.stdout.trim().split("\n"), expected);
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  },
);
test(
  "death1 rolls at801ms while AI is off, waits EXP outside ground FIFO, holds respawn then advances generation",
  { timeout: 30000 },
  async () => {
    const f = fixture(),
      a = actor(),
      awards: any[] = [],
      requests: any[] = [];
    let release = () => {};
    const held = new Promise<void>((yes) => {
      release = yes;
    });
    a.awardExperience = (award) => {
      awards.push(award);
      return held;
    };
    try {
      await f.world.ground.start(async (path, body: any) => {
        if (path === "ground-claim") return { revision: 0, now: 0, items: [] };
        requests.push(structuredClone(body));
        return { revision: 0, results: body.drops.map(() => null) };
      }, randomUUID());
      f.world.add(a);
      const attack = f.world.combat.attack(a, f.m.id, 0);
      await new Promise((yes) => setImmediate(yes));
      assert.equal(f.m.life, 0);
      assert.equal(awards.length, 1);
      let draws = 0;
      f.rng(() => {
        draws++;
        return 0;
      });
      f.time(800);
      f.world.tick();
      assert.equal(draws, 0);
      f.time(801);
      f.world.tick();
      assert.equal(draws, 4);
      assert.equal(requests.length, 0);
      assert.equal(await f.world.ground.run(async () => true), true, "EXP wait does not occupy ground FIFO");
      f.time(5000);
      f.world.tick();
      assert.equal(f.world.monsters.get(512), f.m, "pending EXP cannot revive a replacement identity");
      release();
      await attack;
      await until(() => requests.length === 1, "settled reward missing");
      assert.equal(requests[0].drops[0].money, awards[0].experience + 7);
      f.world.tick();
      const next = f.world.monsters.get(512)!;
      assert.notEqual(next, f.m);
      a.awardExperience = (award) => {
        awards.push(award);
      };
      await f.world.combat.attack(a, next.id, 0);
      f.time(5800);
      f.world.tick();
      assert.equal(requests.length, 1);
      f.time(5801);
      f.world.tick();
      await until(() => requests.length === 2, "next reward missing");
      assert.equal(requests[1].generation, 2);
      assert.notEqual(requests[0].request, requests[1].request);
      assert.equal(draws, 8, "respawn keeps candidate pools without rebuilding them");
    } finally {
      release();
      await f.world.close();
    }
  },
);
test(
  "top-damage reservation keeps first-row ties and contribution identity rather than last hitter",
  { timeout: 30000 },
  async () => {
    const f = fixture(100, 100),
      a = actor(),
      b = actor(4801, "OtherHero"),
      requests: any[] = [];
    try {
      await f.world.ground.start(async (path, body: any) => {
        if (path === "ground-claim") return { revision: 0, now: 0, items: [] };
        requests.push(body);
        return { revision: 0, results: body.drops.map(() => null) };
      }, randomUUID());
      f.world.add(a);
      f.world.add(b);
      await f.world.combat.attack(a, 512, 0);
      assert.ok(f.m.life > 0);
      f.m.life = 1;
      await f.world.combat.attack(b, 512, 0);
      f.time(801);
      f.world.tick();
      await until(() => requests.length === 1, "item award missing");
      assert.deepEqual(requests[0].drops[0].looter, { account: "Audio", name: "LootHero" });
      assert.ok(requests[0].drops[0].item);
    } finally {
      await f.world.close();
    }
  },
);

for (const kind of ["item", "excellent", "zen"] as const)
  test(
    `native kill produces delayed ${kind}, commits once after lost award/pickup replies and survives restart`,
    { timeout: 30000 },
    async () => {
      const sim = fixture(kind === "zen" ? 0 : 100),
        f = await worldFixture({
          world: sim.world,
          dropItemAwardReplies: 2,
          dropFirstGroundReply: "pickup",
          dropFirstExperienceReply: true,
        }),
        clients: any[] = [];
      try {
        const { NativeSession } = await source("/apps/desktop/session.ts"),
          { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
          { normalAttackRequest } = await source("/packages/protocol/src/normal-attack.ts"),
          profile = await readBundledLoginProfile(clientRoot);
        async function connect(create = false) {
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
          c.login("Audio", "TestPass");
          await until(() => c.snapshot().phase === "characters", "roster missing");
          if (create) {
            c.createCharacter("LootHero", 1);
            await until(() => c.snapshot().characters.length === 1, "create missing");
          }
          c.chooseCharacter(0);
          await until(() => c.snapshot().phase === "selected" && c.snapshot().inventory !== null, "entry missing");
          return c;
        }
        const c = await connect(true),
          packets: { p: Buffer; s: number | null }[] = [],
          recv = c.receive.bind(c);
        c.receive = (p: Uint8Array, s: number | null) => {
          packets.push({ p: Buffer.from(p), s });
          recv(p, s);
        };
        // Fixed source rolls: the Zen case also exercises the independent four-pile branch.
        const rolls = kind === "item" ? [] : [0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1];
        sim.rng(() => (kind === "excellent" ? 1 : (rolls.shift() ?? 0)));
        c.send(normalAttackRequest(512, 0, profile));
        await until(() => packets.some(({ p }) => p[2] === 0x16), "kill EXP missing");
        assert.equal(sim.m.life, 0);
        sim.time(800);
        sim.world.tick();
        assert.equal(f.itemAwardAttempts.length, 0);
        assert.equal(c.snapshot().groundItems.length, 0);
        sim.time(801);
        sim.world.tick();
        const count = kind === "item" ? 1 : 5;
        await until(() => c.snapshot().groundItems.length === count, "kill ground spawn missing");
        assert.equal(f.itemAwardAttempts.length, 2);
        assert.deepEqual(f.itemAwardAttempts[0], f.itemAwardAttempts[1]);
        assert.ok(
          packets.findIndex(({ p }) => p[2] === 0x17) < packets.findIndex(({ p }) => p[0] === 0xc2 && p[3] === 0x20),
        );
        assert.ok(
          packets.findIndex(({ p }) => p[2] === 0x16) < packets.findIndex(({ p }) => p[0] === 0xc2 && p[3] === 0x20),
        );
        const rows = await f.db.withSchema("mu_runtime").table("ground_items").orderBy("slot"),
          reservations = await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial");
        if (kind !== "zen") {
          assert.equal(rows[0].owner_name, "LootHero");
          assert.ok(Buffer.isBuffer(rows[0].item));
        }
        if (kind === "excellent") assert.ok((rows[0].item[7] & 63) > 0, rows[0].item.toString("hex"));
        if (kind === "zen") {
          assert.deepEqual(
            rows.map((row) => row.money),
            [107, 100, 100, 100, 100],
          );
          assert.deepEqual(
            rows.slice(1).map((row) => [row.x, row.y]),
            Array(4).fill([181, 127]),
          );
        }
        for (const [at, row] of rows.entries()) {
          c.pickupItem(row.slot);
          await until(
            () =>
              c.snapshot().itemPickup?.pending === false && c.snapshot().groundItems.length === rows.length - at - 1,
            "kill reward pickup missing",
          );
          const current = await f.db("Character").where("Name", "LootHero").first();
          if (kind !== "zen" && at === 0) {
            const slot = packets.filter(({ p }) => p[2] === 0x22).at(-1)!.p[3]!;
            assert.deepEqual(current.Inventory.subarray(slot * 10, slot * 10 + 10), row.item);
          }
          assert.equal((await auditItemLocations(f.db)).ok, true);
        }
        assert.deepEqual(f.groundTransferAttempts[0], f.groundTransferAttempts[1]);
        const saved = await f.db("Character").where("Name", "LootHero").first();
        assert.equal(saved.Money, kind === "item" ? 0 : kind === "excellent" ? 400 : 507);
        await f.restartGame(
          new World(
            new Map([[0, Buffer.alloc(65536)]]),
            () => 801,
            undefined,
            readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }),
            undefined,
            items,
          ),
        );
        await connect();
        const after = await f.db("Character").where("Name", "LootHero").first();
        assert.deepEqual(after.Inventory, saved.Inventory);
        assert.equal(after.Money, saved.Money);
        assert.deepEqual(await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial"), reservations);
        assert.equal((await f.db.withSchema("mu_runtime").table("ground_items")).length, 0);
        assert.equal((await auditItemLocations(f.db)).ok, true);
      } finally {
        clients.forEach((c) => c.disconnect());
        await f.close();
      }
    },
  );

test(
  "full shared queue drops message1 without reserving or holding respawn; the next death can produce normally",
  { timeout: 30000 },
  async () => {
    const f = fixture(0, 1, true),
      a = actor(),
      requests: any[] = [];
    try {
      await f.world.ground.start(async (path, body: any) => {
        if (path === "ground-claim") return { revision: 0, now: 0, items: [] };
        requests.push(body);
        return { revision: 0, results: body.drops.map(() => null) };
      }, randomUUID());
      f.world.add(a);
      for (let n = 0; n < 10; n++) f.world.monsterAttacked(f.m, a);
      await f.world.combat.attack(a, 512, 0);
      f.time(801);
      f.world.tick();
      await new Promise((yes) => setImmediate(yes));
      assert.equal(requests.length, 0);
      f.time(1001);
      f.world.tick();
      const next = f.world.monsters.get(512)!;
      assert.notEqual(next, f.m);
      await f.world.combat.attack(a, 512, 0);
      f.time(1802);
      f.world.tick();
      await until(() => requests.length === 1, "unblocked next death missing");
      assert.equal(requests[0].generation, 1);
    } finally {
      await f.world.close();
    }
  },
);
test(
  "disabled ordinary producer preserves EXP and respawn without drop RNG or private awards",
  { timeout: 30000 },
  async () => {
    const f = fixture(100, 1, false, false),
      a = actor(),
      awards: any[] = [],
      requests: any[] = [];
    a.awardExperience = (award) => {
      awards.push(award);
    };
    try {
      await f.world.ground.start(async (path, body) => {
        if (path === "ground-claim") return { revision: 0, now: 0, items: [] };
        requests.push(body);
        throw Error("unexpected disabled writer");
      }, randomUUID());
      f.rng(() => {
        throw Error("unexpected disabled RNG");
      });
      f.world.add(a);
      await f.world.combat.attack(a, 512, 0);
      f.time(801);
      f.world.tick();
      assert.equal(awards.length, 1);
      assert.equal(requests.length, 0);
      f.time(1001);
      f.world.tick();
      assert.notEqual(f.world.monsters.get(512), f.m);
    } finally {
      await f.world.close();
    }
  },
);
for (const mode of ["replacement", "shutdown"])
  test(`a ${mode} while EXP settles cannot publish an old monster's frozen reward`, { timeout: 30000 }, async () => {
    const f = fixture(100),
      a = actor(),
      requests: any[] = [];
    let release = () => {};
    const ready = new Promise<void>((yes) => {
      release = yes;
    });
    a.awardExperience = () => ready;
    try {
      await f.world.ground.start(async (path, body) => {
        if (path === "ground-claim") return { revision: 0, now: 0, items: [] };
        requests.push(body);
        throw Error("stale award");
      }, randomUUID());
      f.world.add(a);
      const pending = f.world.combat.attack(a, 512, 0);
      await new Promise((yes) => setImmediate(yes));
      f.time(801);
      f.world.tick();
      if (mode === "replacement") f.world.monsters.set(512, { ...f.m, life: 1 });
      else await f.world.close();
      release();
      await pending;
      await new Promise((yes) => setImmediate(yes));
      assert.equal(requests.length, 0);
    } finally {
      release();
      await f.world.close();
    }
  });
test(
  "reused player ID/selection does not inherit the original top hitter's reservation",
  { timeout: 30000 },
  async () => {
    const f = fixture(100),
      a = actor(),
      requests: any[] = [];
    try {
      await f.world.ground.start(async (path, body: any) => {
        if (path === "ground-claim") return { revision: 0, now: 0, items: [] };
        requests.push(body);
        return { revision: 0, results: body.drops.map(() => null) };
      }, randomUUID());
      f.world.add(a);
      await f.world.combat.attack(a, 512, 0);
      f.world.remove(a);
      f.world.add(actor(4800, "NewHero"));
      f.time(801);
      f.world.tick();
      await until(() => requests.length === 1, "unreserved original reward missing");
      assert.equal(requests[0].drops[0].looter, null);
    } finally {
      await f.world.close();
    }
  },
);
test(
  "World.load prepares real ordinary population pools and delayed production before service admission",
  { timeout: 30000 },
  async () => {
    const world = await World.load(
        "/home/zdev/Downloads/muserver 97d+99i/Data",
        undefined,
        readGameplaySettings(),
        undefined,
        "config/monsters",
        readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }),
      ),
      requests: any[] = [];
    try {
      await world.ground.start(async (path, body: any) => {
        if (path === "ground-claim") return { revision: 0, now: 0, items: [] };
        requests.push(body);
        return { revision: 0, results: body.drops.map(() => null) };
      }, randomUUID());
      const m = [...world.monsters.values()].find((m) => m.definition === 0)!;
      assert.ok(m);
      const a = actor();
      a.hero.MapNumber = m.map;
      a.hero.MapPosX = m.x;
      a.hero.MapPosY = m.y;
      world.add(a);
      m.life = 0;
      world.monsterDied(m, a, [{ actor: a, damage: m.maxLife }], 100, Promise.resolve());
      await new Promise((yes) => setTimeout(yes, 850));
      world.tick();
      await until(() => requests.length === 1, "loaded population drop owner missing");
      assert.equal(requests[0].source, m.id);
    } finally {
      await world.close();
    }
  },
);

test(
  "class43 keeps the source Box of Luck early return without ordinary or burst RNG",
  { timeout: 30000 },
  async () => {
    const f = fixture(100, 1, false, true, 43),
      a = actor(),
      requests: any[] = [];
    try {
      await f.world.ground.start(async (path, body: any) => {
        if (path === "ground-claim") return { revision: 0, now: 0, items: [] };
        requests.push(body);
        return { revision: 0, results: body.drops.map(() => null) };
      }, randomUUID());
      f.rng(() => {
        throw Error("Box of Luck must not consume drop RNG");
      });
      f.world.add(a);
      await f.world.combat.attack(a, 512, 0);
      f.time(801);
      f.world.tick();
      await until(() => requests.length === 1, "box source branch missing");
      assert.equal(requests[0].drops.length, 1);
      assert.deepEqual(requests[0].drops[0].item, {
        definition: 459,
        level: 0,
        durability: 255,
        skill: 0,
        luck: 0,
        option: 0,
        excellent: 0,
      });
    } finally {
      await f.world.close();
    }
  },
);

test(
  "monster Money positive EXP sum matches the actual division body across1000 signed32 cases",
  { timeout: 30000 },
  async () => {
    const temp = await mkdtemp(join(tmpdir(), "mu-monster-money-"));
    try {
      const binary = await buildMonsterDeathReference(temp, "money"),
        cases: number[][] = [[], [2147483647, 2147483647], Array(40).fill(2147483647), [0, -1, -2147483648]];
      let seed = 4441;
      while (cases.length < 1000) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const n = seed % 41;
        cases.push(
          Array.from({ length: n }, () => {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            return seed | 0;
          }),
        );
      }
      const run = spawnSync(binary, [], {
        input: [cases.length, ...cases.map((row) => [row.length, ...row].join(" "))].join("\n") + "\n",
        encoding: "utf8",
        timeout: 5000,
      });
      assert.equal(run.status, 0, run.stderr || String(run.error));
      assert.deepEqual(run.stdout.trim().split("\n").map(Number), cases.map(monsterDropMoney));
      for (const values of [Array(41).fill(1), [NaN], [2147483648], [-2147483649], [1.5]])
        assert.throws(() => monsterDropMoney(values));
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  },
);
test(
  "another contributor's slow session settles outside the killer queue and preserves frozen Money",
  { timeout: 30000 },
  async () => {
    const f = fixture(0, 100),
      a = actor(),
      b = actor(4801, "OtherHero"),
      awards: any[] = [],
      requests: any[] = [];
    let release = () => {};
    const ready = new Promise<void>((yes) => {
      release = yes;
    });
    a.awardExperience = (award) => {
      awards.push(award);
      return ready;
    };
    b.awardExperience = (award) => {
      awards.push(award);
    };
    try {
      await f.world.ground.start(async (path, body: any) => {
        if (path === "ground-claim") return { revision: 0, now: 0, items: [] };
        requests.push(body);
        return { revision: 0, results: body.drops.map(() => null) };
      }, randomUUID());
      f.world.add(a);
      f.world.add(b);
      await f.world.combat.attack(a, 512, 0);
      f.m.life = 1;
      await f.world.combat.attack(b, 512, 0);
      assert.equal(awards.length, 2, "killer does not await a different session");
      a.hero.cLevel = 400;
      b.hero.cLevel = 400;
      f.time(801);
      f.world.tick();
      assert.equal(requests.length, 0);
      assert.equal(await f.world.ground.run(async () => true), true);
      release();
      await until(() => requests.length === 1, "other contributor settlement missing");
      assert.equal(requests[0].drops[0].money, monsterDropMoney(awards.map((row) => row.experience)) + 7);
    } finally {
      release();
      await f.world.close();
    }
  },
);
async function kill(configure: (f: ReturnType<typeof fixture>, a: Actor) => void) {
  const f = fixture(0, 1, true),
    a = actor(),
    awards: any[] = [],
    requests: any[] = [];
  a.awardExperience = (award) => {
    awards.push(award);
  };
  try {
    await f.world.ground.start(async (path, body: any) => {
      if (path === "ground-claim") return { revision: 0, now: 0, items: [] };
      requests.push(body);
      return { revision: 0, results: body.drops.map(() => null) };
    }, randomUUID());
    configure(f, a);
    f.world.add(a);
    await f.world.combat.attack(a, 512, 0);
    f.time(801);
    f.world.tick();
    await until(() => requests.length === 1 && awards.length === 1, "kill reward missing");
    return { awards, requests, f, a };
  } finally {
    await f.world.close();
  }
}
test("ZenDropSystem rows add independent extra Zen piles to a real ordinary kill", { timeout: 30000 }, async () => {
  const { parseZenDrops } = await import("../src/config/zen-drops.ts");
  const row = (extra: object = {}) => ({
    minZen: 5000,
    maxZen: 5000,
    dropMap: 0,
    exceptMap: null,
    monster: 0,
    minLevel: null,
    maxLevel: null,
    rate: 1000,
    ...extra,
  });
  const plain = await kill(() => {}),
    base = plain.requests[0].drops.map((d: any) => d.money ?? 0).sort();
  const withZen = await kill((f) => {
    f.world.zenDrops = parseZenDrops({ rules: [row(), row({ minZen: 7000, maxZen: 7000 }), row({ dropMap: 3 })] });
  });
  const piles = withZen.requests[0].drops.filter((d: any) => d.money === 5000 || d.money === 7000);
  assert.deepEqual(piles.map((d: any) => d.money).sort(), [5000, 7000], "two matching rows, the map-3 row is skipped");
  for (const pile of piles) assert.deepEqual([pile.map, pile.x, pile.y], [0, 182, 128], "dropped at the monster");
  assert.equal(withZen.requests[0].drops.length, plain.requests[0].drops.length + 2);
  assert.deepEqual(
    withZen.requests[0].drops
      .map((d: any) => d.money ?? 0)
      .filter((m: number) => m !== 5000 && m !== 7000)
      .sort(),
    base,
    "the ordinary drop is unchanged",
  );
  const none = await kill((f) => {
    f.world.zenDrops = parseZenDrops({ rules: [row({ rate: 0 }), row({ exceptMap: 0 }), row({ monster: 1 })] });
  });
  assert.equal(none.requests[0].drops.length, plain.requests[0].drops.length);
});
test("ItemDropRate rows add extra item piles to a real ordinary kill", { timeout: 30000 }, async () => {
  const { parseItemDrops } = await import("../src/config/item-drops.ts"),
    row = (extra: object = {}) => ({
      group: 14,
      index: 13,
      minLevel: 0,
      maxLevel: 0,
      skill: 0,
      luck: 0,
      add: 0,
      excellent: 0,
      minMonsterLevel: null,
      maxMonsterLevel: null,
      dropMap: 0,
      exceptMap: null,
      monster: 0,
      rate: 1000,
      ...extra,
    });
  const plain = await kill(() => {}),
    withItems = await kill((f) => {
      f.world.itemDrops = parseItemDrops({
        rules: [row(), row({ group: 14, index: 14 }), row({ dropMap: 3 }), row({ rate: 0 }), row({ monster: 1 })],
      });
    }),
    extra = withItems.requests[0].drops.filter((d: any) => d.item && [461, 462].includes(d.item.definition));
  assert.deepEqual(extra.map((d: any) => d.item.definition).sort(), [461, 462], "two matching rows");
  for (const pile of extra) assert.deepEqual([pile.map, pile.x, pile.y], [0, 182, 128], "dropped at the monster");
  assert.equal(withItems.requests[0].drops.length, plain.requests[0].drops.length + 2);
});
test("Party Bonus raises only the experience of a player who is in a party", { timeout: 30000 }, async () => {
  const { EventManager } = await import("../src/event-manager.ts"),
    { readEventSettings, parseEventSchedule } = await import("../src/config/events.ts"),
    running = () => {
      const m = new EventManager(
        readEventSettings(
          { MU_EVENT_MANAGER_ENABLED: "1", MU_PARTY_BONUS_EXP_PERCENT: "25" },
          parseEventSchedule({
            events: [{ event: 1, dayOfMonth: null, dayOfWeek: null, month: null, year: null, hour: 12, minute: 0 }],
          }),
        ),
      );
      m.tick(new Date(2026, 5, 1, 12, 0, 0));
      assert.equal(m.partyBonus, 25);
      return m;
    };
  const plain = await kill(() => {}),
    soloEvent = await kill((f) => {
      f.world.events = running();
    }),
    partyPlain = await kill((f, a) => {
      f.world.parties.book.create(a);
    }),
    partyEvent = await kill((f, a) => {
      f.world.events = running();
      f.world.parties.book.create(a);
    });
  assert.equal(soloEvent.awards[0].experience, plain.awards[0].experience, "not in a party: no bonus");
  assert.ok(
    partyEvent.awards[0].experience > partyPlain.awards[0].experience,
    `in a party: ${partyEvent.awards[0].experience} > ${partyPlain.awards[0].experience}`,
  );
});
test(
  "DynamicExpSystem, ExpSystem map bonus and VIP bonus set the experience of a real kill",
  { timeout: 30000 },
  async () => {
    const { parseExperienceRules } = await import("../src/config/experience.ts"),
      { monsterExperience } = await import("../src/monster-experience.ts");
    const expected = (award: any, rate: number, bonus = 0) =>
      monsterExperience(1, 30, 0, award.damage, 1, rate, () => 0, bonus);
    const none = await kill(() => {}),
      baseRate = 1;
    assert.equal(none.awards[0].experience, expected(none.awards[0], baseRate));
    const exp = (map: number, dynamic: object) =>
      parseExperienceRules(
        { rules: [{ map, x1: 0, y1: 0, x2: 255, y2: 255, bonusExp: 4 }] },
        { enabled: 1, rules: [dynamic] },
      );
    const bracket = { minLevel: 1, maxLevel: 10, minResets: 0, maxResets: 5, experience: 3 };
    const dynamic = await kill((f) => {
      f.world.experienceRules = exp(0, bracket);
    });
    assert.equal(
      dynamic.awards[0].experience,
      expected(dynamic.awards[0], 3, 4),
      "the bracket replaces the rate, the map bonus adds",
    );
    const missed = await kill((f) => {
      f.world.experienceRules = exp(5, bracket);
    });
    assert.equal(missed.awards[0].experience, expected(missed.awards[0], 3), "another map: no bonus");
    const resets = await kill((f, a) => {
      f.world.experienceRules = exp(0, bracket);
      a.resets = 6;
    });
    assert.equal(
      resets.awards[0].experience,
      expected(resets.awards[0], 1, 4),
      "outside the reset range the global rate stays",
    );
    const vip = await kill((f, a) => {
      f.world.experienceRules = exp(0, bracket);
      a.vipUntil = Math.trunc(Date.now() / 1000) + 3600;
    });
    assert.equal(vip.awards[0].experience, expected(vip.awards[0], 3, 4 + 100), "VIP adds its bonus on top");
  },
);
