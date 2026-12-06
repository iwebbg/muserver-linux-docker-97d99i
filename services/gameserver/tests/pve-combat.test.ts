import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { World, type Actor } from "../src/world.ts";
import type { Hero } from "../src/character-packets.ts";
import { readItemDefinitions } from "../src/items/definitions.ts";
import { readMonsterResources, type Monster } from "../src/monsters.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { resolveNormalHit } from "../src/normal-combat.ts";
import { combatCostReply, experienceReply } from "../src/combat-replies.ts";
import { Characters } from "../../dataserver/src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
const items = await readItemDefinitions("config/items"),
  resources = await readMonsterResources("config/monsters");
function hero(name = "HeroOne"): Hero {
  return {
    Name: name,
    Class: 16,
    cLevel: 1,
    LevelUpPoint: 0,
    Experience: 0,
    Strength: 28,
    Dexterity: 20,
    Vitality: 25,
    Energy: 10,
    Inventory: Buffer.alloc(760, 255).toString("hex"),
    MagicList: Buffer.alloc(60, 255).toString("hex"),
    Quest: Buffer.alloc(50, 255).toString("hex"),
    Money: 0,
    Life: 110,
    MaxLife: 110,
    Mana: 20,
    MaxMana: 20,
    MapNumber: 0,
    MapPosX: 100,
    MapPosY: 100,
    MapDir: 3,
    PkLevel: 3,
    CtlCode: 0,
    DbVersion: 1,
  };
}
function monster(id = 0, life = 100): Monster {
  return {
    id,
    definition: 0,
    attributes: { ...resources.definitions.get(0)!, level: 1, defense: 0, blocking: 0, regenTime: 1 },
    spawn: { section: 0, definition: 0, map: 0, distance: 0, x: 101, y: 100, direction: 3 },
    map: 0,
    x: 101,
    y: 100,
    direction: 3,
    life,
    maxLife: life,
  };
}
function fixture(random = () => 0) {
  let now = 100;
  const terrain = Buffer.alloc(65536),
    world = new World(
      new Map([
        [0, terrain],
        [3, terrain],
      ]),
      () => now,
      undefined,
      readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }),
      undefined,
      items,
      undefined,
      random,
    );
  function actor(id = 4800, h = hero()) {
    const packets: Buffer[] = [],
      awards: any[] = [],
      a: Actor = {
        id,
        hero: h,
        account: h.Name,
        epoch: randomUUID(),
        revision: 0,
        visible: new Set(),
        send: (p) => packets.push(Buffer.from(p)),
        disconnect: () => {},
        combatCost: async () => true,
        awardExperience: (award, immediate) => {
          awards.push({ ...award, immediate });
        },
      };
    world.add(a);
    return { a, packets, awards };
  }
  return {
    world,
    terrain,
    actor,
    time: (value: number) => {
      now = value;
    },
  };
}
test("normal PvE validates map/view/safe/trap/dead identities and broadcasts death once with source corpse lifetime", async () => {
  const f = fixture(),
    m = monster(0, 1);
  f.world.monsters.set(0, m);
  const a = f.actor(),
    b = f.actor(4801, hero("HeroTwo"));
  try {
    a.a.rest = 108;
    f.terrain[100 * 256 + 100] = 1;
    await f.world.combat.attack(a.a, 0, 3);
    assert.equal(m.life, 1);
    assert.equal(a.a.rest, 108, "refused attack retains rest");
    f.terrain[100 * 256 + 100] = 0;
    await f.world.combat.attack(a.a, 4801, 3);
    assert.equal(b.a.hero.Life, 110);
    await f.world.combat.attack(a.a, 0, 3);
    assert.equal(m.life, 0);
    assert.equal(a.a.rest, undefined, "accepted attacker stops resting");
    assert.equal(a.awards.length, 1);
    assert.equal(b.awards.length, 0);
    assert.equal(a.awards[0].experience, 800);
    assert.equal(a.awards[0].immediate, true);
    assert.equal(a.packets.filter((p) => p[2] === 0x17).length, 1);
    assert.equal(b.packets.filter((p) => p[2] === 0x17).length, 1);
    assert.equal(a.packets.filter((p) => p[2] === 0x18).length, 0, "do not echo own attack animation");
    assert.ok(b.packets.some((p) => p.toString("hex") === "c1071812c00364"));
    await f.world.combat.attack(a.a, 0, 3);
    assert.equal(a.awards.length, 1);
    f.time(2100);
    f.world.tick();
    assert.equal(a.packets.filter((p) => p[2] === 0x14).length, 0);
    f.time(2101);
    f.world.tick();
    assert.equal(a.packets.filter((p) => p[2] === 0x14).length, 1);
  } finally {
    await f.world.close();
  }
});
test("PvE refuses out-of-view, other-map, trap and blocked targets but admits the source viewport radius", async () => {
  const f = fixture(),
    a = f.actor();
  try {
    for (const edited of [{ x: 116 }, { map: 3 }, { definition: 100 }]) {
      const target = { ...monster(), ...edited };
      f.world.monsters.set(0, target);
      f.world.tick();
      await f.world.combat.attack(a.a, 0, 3);
      assert.equal(target.life, 100);
    }
    const target = { ...monster(), x: 115 };
    f.world.monsters.set(0, target);
    f.world.tick();
    f.terrain[100 * 256 + 115] = 4;
    await f.world.combat.attack(a.a, 0, 3);
    assert.equal(target.life, 100);
    f.terrain[100 * 256 + 115] = 0;
    await f.world.combat.attack(a.a, 0, 3);
    assert.ok(target.life < 100, "source viewport admission is not a new melee-distance rule");
    const before = target.life;
    a.a.hero.Life = 0;
    await f.world.combat.attack(a.a, 0, 3);
    assert.equal(target.life, before);
  } finally {
    await f.world.close();
  }
});
test("durable ammunition admission fences concurrent death and reused target IDs, including miss costs", async () => {
  const f = fixture(),
    m = monster(0, 1);
  f.world.monsters.set(0, m);
  const inv = Buffer.alloc(760, 255);
  Buffer.from("8f00010000000000ffff", "hex").copy(inv, 0);
  Buffer.from("8000140000000100ffff", "hex").copy(inv, 10);
  const elf = { ...hero(), Class: 32, Strength: 22, Dexterity: 25, Inventory: inv.toString("hex") };
  const a = f.actor(4800, elf),
    b = f.actor(4801, hero("HeroTwo"));
  let finish: (value: boolean) => void = () => {},
    charged = 0;
  a.a.combatCost = async () => {
    charged++;
    return new Promise<boolean>((yes) => {
      finish = yes;
    });
  };
  try {
    const waiting = f.world.combat.attack(a.a, 0, 3);
    assert.equal(charged, 1);
    assert.equal(m.life, 1);
    await f.world.combat.attack(b.a, 0, 3);
    f.time(2101);
    f.world.tick();
    const replacement = f.world.monsters.get(0)!;
    assert.notEqual(replacement, m);
    finish(true);
    await waiting;
    assert.equal(replacement.life, 1);
    assert.equal(a.awards.length, 0);
    assert.equal(b.awards.length, 1);
    // Admission refusal must not mutate HP; source misses still spend ammo.
    a.a.combatCost = async () => false;
    a.a.rest = 109;
    await f.world.combat.attack(a.a, 0, 3);
    assert.equal(replacement.life, 1);
    assert.equal(a.a.rest, 109, "refused durable cost retains rest");
    const miss = { ...replacement, attributes: { ...replacement.attributes, blocking: 2147483647 } };
    f.world.monsters.set(0, miss);
    a.a.combatCost = async () => {
      charged++;
      return true;
    };
    // raw0 passes the rare3% low-accuracy gate; force an ordinary miss via raw3.
    const missFixture = fixture(() => 3),
      target = { ...monster(0, 100), attributes: { ...monster().attributes, blocking: 2147483647 } };
    missFixture.world.monsters.set(0, target);
    const shooter = missFixture.actor(4800, elf);
    let missCosts = 0;
    shooter.a.combatCost = async () => {
      missCosts++;
      return true;
    };
    shooter.a.rest = 110;
    await missFixture.world.combat.attack(shooter.a, 0, 3);
    assert.equal(shooter.a.rest, 110, "source accuracy miss returns before the rest reset");
    assert.equal(missCosts, 1);
    assert.equal(target.life, 100);
    assert.ok(shooter.packets.some((p) => p.toString("hex") === "c1071500002000"));
    await missFixture.world.close();
  } finally {
    await f.world.close();
  }
});
test("DecreaseElfArrows=0 lets an Elf shoot without spending an arrow", async () => {
  const f = fixture(),
    m = monster(0, 100000);
  f.world.monsters.set(0, m);
  const inv = Buffer.alloc(760, 255);
  Buffer.from("8f00010000000000ffff", "hex").copy(inv, 0);
  Buffer.from("8000140000000100ffff", "hex").copy(inv, 10);
  const a = f.actor(4800, { ...hero(), Class: 32, Strength: 22, Dexterity: 25, Inventory: inv.toString("hex") });
  let charged = 0;
  a.a.combatCost = async () => {
    charged++;
    return true;
  };
  try {
    await f.world.combat.attack(a.a, 0, 3);
    assert.equal(charged, 1, "the default spends the arrow");
    f.world.decreaseElfArrows = false;
    f.time(5000);
    await f.world.combat.attack(a.a, 0, 3);
    assert.equal(charged, 1, "no durable arrow cost with the flag off");
  } finally {
    await f.world.close();
  }
});
test("weapon wear counters survive repair and equipment-to-bag moves until the exact source threshold", async () => {
  const f = fixture(),
    bytes = Buffer.alloc(760, 255);
  Buffer.from("2000110000000100ffff", "hex").copy(bytes, 0);
  const a = f.actor(4800, { ...hero(), Strength: 1000, Inventory: bytes.toString("hex") });
  const m = { ...monster(0, 100000), attributes: { ...monster().attributes, defense: 100 } };
  f.world.monsters.set(0, m);
  f.world.tick();
  let costs = 0;
  a.a.combatCost = async (cost) => {
    assert.equal(cost.ammo, false);
    assert.equal(cost.wear, 0);
    costs++;
    const inv = Buffer.from(a.a.hero.Inventory, "hex");
    inv[2]!--;
    a.a.hero.Inventory = inv.toString("hex");
    return true;
  };
  try {
    // Small Axe original min1 gives divisor1 and counter gain200: strict>564
    // wears on attack3. Moving the serialized weapon must not reset that2-hit debt.
    for (let i = 0; i < 2; i++) await f.world.combat.attack(a.a, 0, 3);
    assert.equal(costs, 0);
    const bag = Buffer.from(a.a.hero.Inventory, "hex");
    bag.copy(bag, 120, 0, 10);
    bag.fill(255, 0, 10);
    a.a.hero.Inventory = bag.toString("hex");
    await f.world.combat.attack(a.a, 0, 3);
    bag.copy(bag, 0, 120, 130);
    bag.fill(255, 120, 130);
    bag[2] = 18;
    a.a.hero.Inventory = bag.toString("hex");
    await f.world.combat.attack(a.a, 0, 3);
    assert.equal(costs, 1);
    assert.equal(Buffer.from(a.a.hero.Inventory, "hex")[2], 17);
    for (let i = 0; i < 2; i++) await f.world.combat.attack(a.a, 0, 3);
    assert.equal(costs, 1);
    await f.world.combat.attack(a.a, 0, 3);
    assert.equal(costs, 2);
  } finally {
    await f.world.close();
  }
});
test("a selected epoch removed before death cannot receive an old contributor's award", async () => {
  const f = fixture(),
    m = { ...monster(0, 100), attributes: { ...monster().attributes, level: 10 } };
  f.world.monsters.set(0, m);
  const a = f.actor(),
    b = f.actor(4801, hero("HeroTwo"));
  try {
    await f.world.combat.attack(a.a, 0, 3);
    f.world.remove(a.a);
    const replacement = f.actor(4800, hero("NewOwner"));
    m.life = 1;
    await f.world.combat.attack(b.a, 0, 3);
    assert.equal(a.awards.length, 0);
    assert.equal(replacement.awards.length, 0);
    assert.equal(b.awards.length, 1);
  } finally {
    await f.world.close();
  }
});
test("commit validators preserve every unrelated item byte and reject uncommitted EXP mutation", () => {
  const h = hero(),
    bytes = Buffer.from(h.Inventory, "hex");
  Buffer.from("8f00010000000000ffff", "hex").copy(bytes, 0);
  h.Inventory = bytes.toString("hex");
  const after = Buffer.from(bytes);
  after.fill(255, 0, 10);
  const result = {
    ok: true,
    revision: 1,
    Inventory: after.toString("hex"),
    changes: [{ slot: 0, durability: 0, removed: true }],
  };
  assert.deepEqual(
    combatCostReply(h, result, 0, { ammo: true, wear: null }).packets.map((p) => p.toString("hex")),
    ["c1062a000000", "c105280000"],
  );
  assert.throws(
    () =>
      combatCostReply(h, { ...result, Inventory: "00" + after.toString("hex").slice(2) }, 0, {
        ammo: true,
        wear: null,
      }),
    /delta/,
  );
  assert.throws(
    () =>
      experienceReply(h, { ...h, ok: false, leveled: false, gained: 0, revision: 0, Experience: 1 }, 0, {
        target: 0,
        experience: 800,
        damage: 2,
      }),
    /mutation/,
  );
});
test("level-up packet preserves source BYTE point cast inside WORD layout and native decoder fields", async () => {
  const h = { ...hero(), LevelUpPoint: 256 },
    result = {
      ...h,
      cLevel: 2,
      Experience: 100,
      LevelUpPoint: 264,
      Life: 112,
      MaxLife: 112,
      Mana: 20.5,
      MaxMana: 20.5,
      ok: true,
      leveled: true,
      gained: 800,
      revision: 1,
      levelRules: { startingLevelUpPoints: 0, pointsPerLevel: 8 },
    };
  const { next, packets } = experienceReply(h, result, 0, { target: 0, experience: 800, damage: 5 });
  const { decodeLevelUp } = await source("/packages/protocol/src/level-up.ts");
  assert.equal(next.LevelUpPoint, 264);
  assert.deepEqual(decodeLevelUp(packets[0]), {
    level: 2,
    points: 8,
    maxLife: 112,
    maxMana: 20,
    maxAbility: 25,
    extraPoints: 256,
    maxExtraPoints: 2,
  });
  assert.equal(packets[1]!.toString("hex"), "c10916000003200005");
});
for (const lost of ["combat-cost", "experience"] as const)
  test(
    `actual TCP PvE contribution EXP, ammo exhaustion, native level-up and durable reconnect after lost ${lost} reply`,
    { timeout: 30000 },
    async () => {
      const sim = fixture(),
        f = await worldFixture({
          world: sim.world,
          dropFirstCombatCostReply: lost === "combat-cost",
          dropFirstExperienceReply: lost === "experience",
        }),
        clients: any[] = [];
      try {
        const sessions = new Sessions(f.db, f.secret),
          store = new Characters(f.db),
          { NativeSession } = await source("/apps/desktop/session.ts"),
          { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
          { normalAttackRequest } = await source("/packages/protocol/src/normal-attack.ts"),
          profile = await readBundledLoginProfile(clientRoot);
        for (const [account, name, Class] of [
          ["Audio", "ArcherOne", 32],
          ["Other", "KnightTwo", 16],
        ] as const) {
          const owner = randomUUID(),
            connection = randomUUID(),
            login = await sessions.login({
              account,
              password: "TestPass",
              owner,
              connection,
              ip: "127.0.0.1",
              server: "PveSetup",
            });
          if (login.result !== 1) throw Error("setup login failed");
          const lease = { account: login.account, owner, connection, token: login.token };
          await store.create({ ...lease, name, classCode: Class });
          await f.db("Character").where("Name", name).update({ MapNumber: 0, MapPosX: 100, MapPosY: 100 });
          if (Class === 32) {
            const row = await f.db("Character").where("Name", name).first(),
              bytes = Buffer.from(row.Inventory);
            bytes[2] = 2;
            await f.db("Character").where("Name", name).update({ Inventory: bytes });
          }
          await sessions.release(lease);
        }
        let m = { ...monster(0, 100), attributes: { ...monster().attributes, level: 10 } };
        f.world.monsters.set(0, m);
        async function connect(account: string) {
          const client = new NativeSession(
            { host: "127.0.0.1", port: f.csPort },
            profile,
            () => {},
            (name: string) => Buffer.from(name, "ascii"),
          );
          clients.push(client);
          await client.refresh();
          await client.chooseServer(0);
          await until(() => client.snapshot().phase === "login", "login not ready");
          client.login(account, "TestPass");
          await until(() => client.snapshot().phase === "characters", "roster not ready");
          client.chooseCharacter(0);
          await until(() => client.snapshot().phase === "selected", "entry not ready");
          return client;
        }
        const archer = await connect("Audio"),
          knight = await connect("Other"),
          packets: Buffer[] = [],
          otherPackets: Buffer[] = [];
        for (const [client, captured] of [
          [archer, packets],
          [knight, otherPackets],
        ] as const) {
          const receive = client.receive.bind(client);
          client.receive = (packet: Uint8Array, sequence: number | null) => {
            captured.push(Buffer.from(packet));
            receive(packet, sequence);
          };
        }
        const actor = [...f.world.actors.values()].find((a) => a.account === "Audio")!,
          damage = resolveNormalHit(f.world.combatProfile(actor)!, 1, m.attributes, () => 0).damage;
        assert.ok(damage > 0);
        const knightActor = [...f.world.actors.values()].find((a) => a.account === "Other")!;
        const knightDamage = resolveNormalHit(f.world.combatProfile(knightActor)!, 1, m.attributes, () => 0).damage;
        m = { ...m, life: damage * 2 + knightDamage, maxLife: damage * 2 + knightDamage };
        f.world.monsters.set(0, m);
        knight.send(normalAttackRequest(0, 3, profile));
        await until(() => m.life === damage * 2, "other contributor hit missing");
        // Two source-minimum shots exhaust the two persisted arrows.
        archer.send(normalAttackRequest(0, 3, profile));
        await until(() => m.life === damage, "first shot missing");
        archer.send(normalAttackRequest(0, 3, profile));
        await until(
          async () => (await f.db("Character").where("Name", "ArcherOne").first()).cLevel === 2,
          "kill progression missing",
        );
        await until(() => packets.some((p) => p[2] === 0x16), "encrypted kill receipt missing");
        assert.equal(m.life, 0);
        assert.ok(
          packets.some((p) => p.toString("hex") === "c105280000"),
          "last arrow removes slot0",
        );
        const removedAt = packets.findIndex((p) => p.toString("hex") === "c105280000");
        assert.ok(removedAt > 0);
        assert.equal(packets[removedAt - 1]!.toString("hex"), "c1062a000000");
        assert.ok(packets.some((p) => p[2] === 0xf3 && p[3] === 5 && p.length === 18));
        assert.equal(packets.filter((p) => p[2] === 0x17).length, 1);
        assert.equal(otherPackets.filter((p) => p[2] === 0x17).length, 1);
        const persisted = await f.db("Character").where("Name", "ArcherOne").first();
        assert.equal(persisted.LevelUpPoint, 8);
        assert.equal(persisted.Experience, 100);
        assert.equal(persisted.Money, 0);
        assert.ok(persisted.Inventory.subarray(0, 10).equals(Buffer.alloc(10, 255)));
        const attempts = lost === "combat-cost" ? f.combatCostAttempts : f.experienceAttempts;
        assert.ok(attempts.length >= 2);
        const replay = attempts.find((a, i) =>
          attempts.some((b, j) => i !== j && a.request === b.request && a.revision === b.revision),
        );
        assert.ok(replay, "lost response must replay the same immutable request");
        // A replacement monster must survive an attack with no remaining arrows.
        const next = monster(1, 100);
        f.world.monsters.set(1, next);
        f.world.tick();
        const start = f.combatCostAttempts.length;
        archer.send(normalAttackRequest(1, 3, profile));
        await until(() => f.combatCostAttempts.length > start, "no-ammo refusal missing");
        await until(
          async () =>
            (await f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first())
              ?.item_operation_result?.reason === "no_ammunition",
          "no-ammo refusal not finished",
        );
        await until(() => archer.snapshot().phase === "selected", "refusal disconnected player");
        assert.equal(next.life, 100);
        archer.disconnect();
        await until(() => ![...f.world.actors.values()].some((a) => a.account === "Audio"), "old actor remains");
        await until(
          async () =>
            !(await f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first()),
          "lease remains",
        );
        const reconnect = await connect("Audio");
        assert.equal(reconnect.snapshot().entry.experience, 100);
        assert.equal(reconnect.snapshot().entry.points, 8);
        // The non-killer receives a queued durable contribution award, without
        // awaiting another session from the killer's receive queue.
        await until(() => otherPackets.some((p) => p[2] === 0x16), "other contributor reward missing");
        const knightRow = await f.db("Character").where("Name", "KnightTwo").first();
        assert.equal(knightRow.Experience, 100);
        assert.equal(knightRow.cLevel, 2);
        assert.equal(knightRow.LevelUpPoint, 8);
        assert.equal(otherPackets.find((p) => p[2] === 0x16)!.readUInt16BE(7), 0);
        assert.equal(knight.snapshot().phase, "selected");
      } finally {
        clients.forEach((c) => c.disconnect());
        await f.close();
      }
    },
  );
test("a party member's kill shares the experience with the whole party near the monster", async () => {
  const f = fixture(),
    m = monster(0, 1);
  f.world.monsters.set(0, m);
  const a = f.actor(),
    b = f.actor(4801, hero("HeroTwo")),
    far = f.actor(4802, hero("HeroFar"));
  far.a.hero.MapPosX = 250;
  far.a.hero.MapPosY = 250;
  try {
    f.world.sync(a.a);
    f.world.sync(b.a);
    f.world.parties.request(a.a, b.a.id);
    f.world.parties.answer(b.a, true, a.a.id);
    assert.equal(f.world.parties.sameParty(a.a, b.a), true);
    await f.world.combat.attack(a.a, 0, 3);
    assert.equal(m.life, 0);
    assert.equal(a.awards.length, 1);
    assert.equal(b.awards.length, 1, "the member who never hit still gets experience");
    assert.equal(far.awards.length, 0);
    assert.equal(a.awards[0].experience + b.awards[0].experience > 0, true);
    assert.equal(b.awards[0].damage, 0);
  } finally {
    await f.world.close();
  }
});
test("a worn Satan adds 30% for 3 Life and a Dinorant 15% for 1 Life per hit, refusing a cost the owner would not survive", async () => {
  const f = fixture(),
    a = f.actor(),
    costs: number[] = [];
  a.a.hero.Strength = 400;
  a.a.helperCost = async (cost) => {
    costs.push(cost);
    a.a.hero.Life -= cost;
    return true;
  };
  const wear = (id: number, durability: number) => {
    const bytes = Buffer.alloc(760, 255);
    bytes.set([id & 255, 0, durability, 0, 0, 0x44, 0x55, (id >> 1) & 128, 17, 29], 80);
    a.a.hero.Inventory = bytes.toString("hex");
  };
  const hit = async () => {
    const m = monster(0, 100000);
    f.world.monsters.set(0, m);
    f.world.tick();
    await f.world.combat.attack(a.a, 0, 3);
    return 100000 - m.life;
  };
  try {
    const plain = await hit();
    assert.ok(plain > 20);
    assert.deepEqual(costs, []);
    wear(417, 10);
    assert.equal(await hit(), Math.trunc((plain * 130) / 100));
    assert.deepEqual(costs, [3]);
    wear(419, 10);
    assert.equal(await hit(), Math.trunc((plain * 115) / 100));
    assert.deepEqual(costs, [3, 1]);
    wear(417, 0);
    assert.equal(await hit(), plain, "a spent Satan has no effect");
    wear(418, 10);
    assert.equal(await hit(), plain, "Unilia has no attack bonus");
    wear(417, 10);
    a.a.hero.Life = 3;
    assert.equal(await hit(), plain, "a cost that would leave 0 Life gives no bonus and costs nothing");
    assert.deepEqual(costs, [3, 1]);
    assert.equal(a.a.hero.Life, 3);
  } finally {
    await f.world.close();
  }
});
