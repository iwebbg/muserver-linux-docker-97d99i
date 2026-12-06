import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { World, type Actor } from "../src/world.ts";
import { readSkillDefinitions } from "../src/skills/definitions.ts";
import { readItemDefinitions } from "../src/items/definitions.ts";
import { readMonsterResources, type Monster } from "../src/monsters.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { readMonsterCombatSettings } from "../src/config/monster-combat.ts";
import { spellVitals } from "../src/spell-cost.ts";
import { absorbWithManaShield, manaShieldEffect, readManaShieldSettings } from "../src/mana-shield.ts";
import { characterTemplate } from "../../dataserver/src/character-template.ts";
const items = await readItemDefinitions("config/items"),
  skills = await readSkillDefinitions(),
  attrs = (await readMonsterResources("config/monsters")).definitions.get(0)!;
function hero(Class = 0) {
  const base = characterTemplate(Class)!;
  return {
    ...base,
    Name: "ShieldHero",
    Class,
    cLevel: 100,
    Experience: 0,
    LevelUpPoint: 0,
    Money: 0,
    Life: 100000,
    MaxLife: 100000,
    Energy: 400,
    Dexterity: 100,
    Mana: 1000,
    MaxMana: 1000,
    MapNumber: 0,
    MapPosX: 100,
    MapPosY: 100,
    MapDir: 3,
    PkLevel: 3,
    CtlCode: 0,
    DbVersion: 1,
    Inventory: Buffer.alloc(760, 255).toString("hex"),
    MagicList: Buffer.from([16, 0, 0, ...Array(57).fill(255)]).toString("hex"),
    Quest: "ff".repeat(50),
  };
}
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
function fixture() {
  let now = 0;
  const world = new World(
      new Map([[0, Buffer.alloc(65536)]]),
      () => now,
      undefined,
      readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }),
      () => 0,
      items,
      undefined,
      () => 30000,
      undefined,
      readMonsterCombatSettings({ MU_MONSTER_ATTACKS_ENABLED: "1" }),
      undefined,
      skills,
    ),
    mk = (id: number, name: string, x: number) => {
      const packets: Buffer[] = [],
        hits: any[] = [],
        a: Actor = {
          id,
          account: name,
          epoch: randomUUID(),
          hero: { ...hero(), Name: name, MapPosX: x },
          revision: 0,
          visible: new Set(),
          send: (p) => packets.push(Buffer.from(p)),
          disconnect() {},
        };
      a.spellCost = async (cost) => {
        const r = spellVitals({ ...a.hero, MagicList: world.magicList(a) }, a.ability ?? 0, skills.get(cost.skill)!);
        a.hero.Mana = r.Mana;
        a.ability = r.Ability;
        return r.ok;
      };
      a.receivedDamage = async (hit) => {
        hits.push(hit);
        a.hero.Life -= hit.damage;
        if (hit.mana !== undefined) a.hero.Mana = hit.mana;
        return true;
      };
      return Object.assign(a, { packets, hits });
    };
  const owner = mk(4800, "Owner", 100),
    peer = mk(4801, "Peer", 99);
  world.monsters.set(512, monster());
  world.add(owner);
  world.add(peer);
  world.tick();
  return { world, owner, peer, time: (v: number) => (now = v) };
}
test("Mana Shield effect and absorption follow the source formulas with the corrected low-mana and wrap rules", () => {
  assert.deepEqual(manaShieldEffect({ Dexterity: 100, Energy: 400 }), { percent: 14, seconds: 70 });
  const dt = readManaShieldSettings({
    MU_MANA_SHIELD_AGILITY_DIVISOR: "80",
    MU_MANA_SHIELD_START_SECONDS: "10",
    MU_MANA_SHIELD_DURATION_DIVISOR: "100",
  });
  assert.deepEqual(
    manaShieldEffect({ Dexterity: 160, Energy: 400 }, dt),
    { percent: 10 + 2 + 2, seconds: 14 },
    "operator formula",
  );
  assert.deepEqual(
    manaShieldEffect({ Dexterity: 65535, Energy: 65535 }, readManaShieldSettings({ MU_MANA_SHIELD_MAX_PERCENT: "40" })),
    { percent: 40, seconds: 60 + 1638 },
    "the percent is capped",
  );
  assert.deepEqual(
    { ...readManaShieldSettings({}) },
    { agilityDivisor: 50, energyDivisor: 200, startSeconds: 60, durationDivisor: 40, maxPercent: 100 },
  );
  for (const [name, value] of [
    ["MU_MANA_SHIELD_AGILITY_DIVISOR", "0"],
    ["MU_MANA_SHIELD_MAX_PERCENT", "101"],
    ["MU_MANA_SHIELD_START_SECONDS", "x"],
  ])
    assert.throws(() => readManaShieldSettings({ [name!]: value }), new RegExp(name!));
  assert.deepEqual(absorbWithManaShield(14, 1000, 2000), { damage: 2000 - 280, mana: 980 });
  assert.deepEqual(absorbWithManaShield(14, 70000, 100), { damage: 86, mana: 68600 }, "no 16-bit wrap");
  assert.deepEqual(absorbWithManaShield(14, 50, 100), { damage: 86, mana: 49 }, "below 100 mana still costs 1");
  assert.equal(absorbWithManaShield(14, 1, 100), null, "a shield that cannot pay does nothing");
  assert.equal(absorbWithManaShield(14, 0, 100), null);
  assert.equal(absorbWithManaShield(0, 1000, 100), null);
});
test("Mana Shield casts only on oneself, absorbs monster hits with committed mana and cancels at expiry", async () => {
  const f = fixture(),
    { world, owner, peer } = f;
  await world.combat.manaShield(owner, peer.id);
  assert.equal(owner.hero.Mana, 1000, "another player (even without a party) is refused for free");

  await world.combat.monsterAttack(world.monsters.get(512)!, owner);
  const plain = owner.hits.at(-1);
  assert.ok(plain.damage > 100 && plain.mana === undefined);
  await world.combat.manaShield(owner, owner.id);
  const cost = skills.get(16)!.mana;
  assert.equal(owner.hero.Mana, 1000 - cost);
  for (const a of [owner, peer])
    assert.ok(
      a.packets.some((p) => p[2] === 0x19 && p[3] === 16),
      "animation broadcast",
    );
  await world.combat.monsterAttack(world.monsters.get(512)!, owner);
  const shielded = owner.hits.at(-1);
  assert.equal(shielded.damage, plain.damage - Math.trunc((plain.damage * 14) / 100));
  assert.equal(shielded.mana, owner.hero.Mana, "mana is committed with the damage");
  assert.ok(shielded.mana < 1000 - cost);
  f.time(69999);
  world.tick();
  assert.equal(owner.packets.filter((p) => p[2] === 0x1b).length, 0);
  f.time(70001);
  world.tick();
  for (const a of [owner, peer])
    assert.deepEqual(
      a.packets.filter((p) => p[2] === 0x1b).map((p) => [...p]),
      [[0xc1, 6, 0x1b, 16, 0x12, 0xc0]],
    );
  await world.combat.monsterAttack(world.monsters.get(512)!, owner);
  assert.equal(owner.hits.at(-1).mana, undefined, "no shield after expiry");
  await world.close();
});
test("Mana Shield is refused without the skill, with a knight, and dropped on death", async () => {
  const f = fixture(),
    { world, owner } = f;
  owner.hero.MagicList = Buffer.alloc(60, 255).toString("hex");
  await world.combat.manaShield(owner, owner.id);
  assert.equal(owner.hero.Mana, 1000, "unlearned skill is silent and free");
  owner.hero.MagicList = Buffer.from([16, 0, 0, ...Array(57).fill(255)]).toString("hex");
  owner.hero.Class = 16;
  await world.combat.manaShield(owner, owner.id);
  assert.equal(owner.hero.Mana, 1000, "class gate is free");
  owner.hero.Class = 0;
  await world.combat.manaShield(owner, owner.id);
  assert.ok(owner.hero.Mana < 1000);
  world.playerDied(owner);
  owner.hero.Life = 100000;
  f.time(0);
  await world.combat.monsterAttack(world.monsters.get(512)!, owner);
  assert.ok(
    owner.hits.every((h) => h.mana === undefined),
    "a dead character keeps no shield",
  );
  await world.close();
});
test("elf Defense and Attack buffs affect only the caster for 60 s and cancel at expiry", async () => {
  const { resolveNormalHit } = await import("../src/normal-combat.ts"),
    f = fixture(),
    { world, owner, peer } = f;
  owner.hero.Class = 32;
  owner.hero.Energy = 400;
  owner.hero.MagicList = Buffer.from([27, 0, 0, 28, 0, 0, ...Array(54).fill(255)]).toString("hex");
  await world.combat.monsterAttack(world.monsters.get(512)!, owner);
  const plain = owner.hits.at(-1).damage;
  await world.combat.elfBuff(owner, 27, peer.id);
  assert.equal(owner.hero.Mana, 1000, "another player is refused for free");
  await world.combat.elfBuff(owner, 27, owner.id);
  await world.combat.elfBuff(owner, 28, owner.id);
  for (const a of [owner, peer])
    assert.deepEqual(
      a.packets.filter((p) => p[2] === 0x19 && p[3]! >= 27).map((p) => p[3]),
      [27, 28],
    );
  await world.combat.monsterAttack(world.monsters.get(512)!, owner);
  assert.equal(plain - owner.hits.at(-1).damage, 52, "(0+1)*2 + 400/8 defense");
  const profile = world.combatProfile(owner)!,
    base = resolveNormalHit(profile, 100, { defense: 0, blocking: 0 }, () => 0),
    boosted = resolveNormalHit(profile, 100, { defense: 0, blocking: 0 }, () => 0, 60);
  assert.equal(boosted.damage - base.damage, 60, "(0+1)*3 + 400/7 attack");
  f.time(59999);
  world.tick();
  assert.equal(owner.packets.filter((p) => p[2] === 0x1b).length, 0);
  f.time(60001);
  world.tick();
  for (const a of [owner, peer])
    assert.deepEqual(
      a.packets.filter((p) => p[2] === 0x1b).map((p) => p[3]),
      [27, 28],
    );
  await world.combat.monsterAttack(world.monsters.get(512)!, owner);
  assert.equal(owner.hits.at(-1).damage, plain, "no defense bonus after expiry");
  await world.close();
});
test("skill 18 Defense needs a worn skill-bit shield, halves monster hits for 4 s and broadcasts action 18", async () => {
  const { blockingPacket } = await import("../src/spell-combat.ts"),
    f = fixture(),
    { world, owner, peer } = f,
    shield = (bit: boolean) => {
      const bytes = Buffer.alloc(760, 255);
      bytes.set([6 * 32 + 5, bit ? 128 : 0, 30, 0, 0, 0, 1, 0, 0, 0], 10);
      owner.hero.Inventory = bytes.toString("hex");
    };
  assert.deepEqual([...blockingPacket(4800, 3)], [0xc1, 7, 0x18, 0x12, 0xc0, 3, 18]);
  owner.hero.Class = 16;
  owner.hero.MagicList = Buffer.alloc(60, 255).toString("hex");
  shield(false);
  await world.combat.monsterAttack(world.monsters.get(512)!, owner);
  const plain = owner.hits.at(-1).damage;
  assert.ok(plain > 100);
  await world.combat.block(owner);
  assert.equal(owner.hero.Mana, 1000, "no skill bit: no skill, free refusal");
  shield(true);
  assert.ok(world.magicList(owner).includes(18), "the shield grants Defense");
  await world.combat.block(owner);
  assert.equal(owner.hero.Mana, 1000 - skills.get(18)!.mana);
  assert.deepEqual(
    peer.packets.filter((p) => p[2] === 0x18 && p[6] === 18).map((p) => [...p]),
    [[0xc1, 7, 0x18, 0x12, 0xc0, 3, 18]],
  );
  assert.equal(
    owner.packets.filter((p) => p[2] === 0x18 && p[6] === 18).length,
    0,
    "GCActionSend reaches only the viewport",
  );
  await world.combat.monsterAttack(world.monsters.get(512)!, owner);
  const halved = owner.hits.at(-1).damage;
  assert.ok(Math.abs(halved - plain / 2) <= 1 && halved < plain);
  f.time(4001);
  world.tick();
  await world.combat.monsterAttack(world.monsters.get(512)!, owner);
  assert.equal(owner.hits.at(-1).damage, plain, "back to full damage after 4 s");
  owner.hero.Class = 0;
  await world.combat.block(owner);
  assert.equal(owner.hero.Mana, 1000 - skills.get(18)!.mana, "wizards cannot use it");
  await world.close();
});
test("a Guardian Angel with durability keeps 80% of monster hits above 1; Satan, Unilia and a spent Angel do not reduce them", async () => {
  const f = fixture(),
    { world, owner } = f,
    wear = (definition: number, durability: number) => {
      const bytes = Buffer.alloc(760, 255);
      bytes.set([definition & 255, 0, durability, 0, 0, 0, 0, definition > 255 ? 128 : 0, 0, 0], 80);
      owner.hero.Inventory = bytes.toString("hex");
    };
  await world.combat.monsterAttack(world.monsters.get(512)!, owner);
  const plain = owner.hits.at(-1).damage;
  assert.ok(plain > 100);
  wear(416, 20);
  await world.combat.monsterAttack(world.monsters.get(512)!, owner);
  assert.equal(owner.hits.at(-1).damage, Math.trunc(Math.fround(Math.fround(plain * 8) / 10)));
  for (const [id, durability] of [
    [417, 20],
    [418, 20],
    [419, 20],
    [416, 0],
  ] as const) {
    wear(id, durability);
    await world.combat.monsterAttack(world.monsters.get(512)!, owner);
    assert.equal(owner.hits.at(-1).damage, plain, `${id}/${durability}`);
  }
  await world.close();
});
test("a Horn of Unilia with durability suppresses the reaction flag of monster hits", async () => {
  const f = fixture(),
    { world, owner } = f,
    wear = (definition: number, durability: number) => {
      const bytes = Buffer.alloc(760, 255);
      bytes.set([definition & 255, 0, durability, 0, 0, 0, 0, definition > 255 ? 128 : 0, 0, 0], 80);
      owner.hero.Inventory = bytes.toString("hex");
    },
    reaction = async () => {
      owner.packets.length = 0;
      await world.combat.monsterAttack(world.monsters.get(512)!, owner);
      return (owner.packets.find((p) => p[2] === 0x15)![3]! & 128) !== 0;
    };
  assert.equal(await reaction(), true, "the fixture roll 30000 is a multiple of 4");
  wear(418, 10);
  assert.equal(await reaction(), false);
  wear(418, 0);
  assert.equal(await reaction(), true, "a spent Unilia protects nothing");
  wear(419, 10);
  assert.equal(await reaction(), true, "other pets keep the reaction");
  await world.close();
});
test("Mana Shield can be cast on a visible party member, who pays the absorption and gets the cancel", async () => {
  const f = fixture(),
    { world, owner, peer } = f;
  world.parties.request(owner, peer.id);
  world.parties.answer(peer, true, owner.id);
  assert.equal(world.parties.sameParty(owner, peer), true);
  peer.hero.MapPosX = 101;
  peer.hero.MapPosY = 101;
  world.tick();
  await world.combat.monsterAttack(world.monsters.get(512)!, peer);
  const plain = peer.hits.at(-1);
  await world.combat.manaShield(owner, peer.id);
  assert.equal(owner.hero.Mana, 1000 - skills.get(16)!.mana, "the caster pays the cost");
  assert.equal(owner.packets.filter((p) => p[2] === 0x19 && p[3] === 16).length, 1, "caster hears it once");
  assert.equal(peer.packets.filter((p) => p[2] === 0x19 && p[3] === 16).length, 1, "receiver hears it once");
  await world.combat.monsterAttack(world.monsters.get(512)!, peer);
  assert.equal(peer.hits.at(-1).damage, plain.damage - Math.trunc((plain.damage * 14) / 100));
  assert.equal(peer.hits.at(-1).mana, peer.hero.Mana, "the receiver's mana pays");
  await world.combat.monsterAttack(world.monsters.get(512)!, owner);
  assert.equal(owner.hits.at(-1).mana, undefined, "the caster is not shielded by casting on a member");
  f.time(70001);
  world.tick();
  assert.equal(peer.packets.filter((p) => p[2] === 0x1b).length, 1);
  await world.close();
});
test("elf Defense and Attack can be cast on a visible party member with the 10% class adjustment", async () => {
  const f = fixture(),
    { world, owner, peer } = f;
  owner.hero.Class = 32;
  owner.hero.Energy = 400;
  owner.hero.MagicList = Buffer.from([27, 0, 0, 28, 0, 0, ...Array(54).fill(255)]).toString("hex");
  world.parties.request(owner, peer.id);
  world.parties.answer(peer, true, owner.id);
  peer.hero.MapPosX = 101;
  peer.hero.MapPosY = 101;
  world.tick();
  await world.combat.monsterAttack(world.monsters.get(512)!, peer);
  const plain = peer.hits.at(-1).damage;
  await world.combat.elfBuff(owner, 27, peer.id);
  await world.combat.elfBuff(owner, 28, peer.id);
  assert.equal(owner.hero.Mana, 1000 - skills.get(27)!.mana - skills.get(28)!.mana, "the caster pays");
  for (const a of [owner, peer])
    assert.deepEqual(
      a.packets.filter((p) => p[2] === 0x19 && p[3]! >= 27).map((p) => p[3]),
      [27, 28],
      "each side hears each cast once",
    );
  await world.combat.monsterAttack(world.monsters.get(512)!, peer);
  assert.equal(plain - peer.hits.at(-1).damage, 46, "wizard receiver: 52 minus 10%, truncated");
  f.time(60001);
  world.tick();
  assert.deepEqual(
    peer.packets.filter((p) => p[2] === 0x1b).map((p) => p[3]),
    [27, 28],
  );
  await world.close();
});
test("Heal can be cast on a visible party member, who gets the Life on its own connection while the caster pays", async () => {
  const f = fixture(),
    { world, owner, peer } = f,
    gains: number[] = [];
  owner.hero.Class = 32;
  owner.hero.Energy = 400;
  owner.hero.MagicList = Buffer.from([26, 0, 0, ...Array(57).fill(255)]).toString("hex");
  peer.hero.Life = 50000;
  peer.healed = async (heal) => {
    gains.push(heal);
    peer.hero.Life += heal;
    return true;
  };
  await world.combat.heal(owner, peer.id);
  assert.deepEqual(gains, [], "a stranger outside the party is refused without cost");
  assert.equal(owner.hero.Mana, 1000);
  world.parties.request(owner, peer.id);
  world.parties.answer(peer, true, owner.id);
  world.tick();
  await world.combat.heal(owner, peer.id);
  assert.deepEqual(gains, [5 + 80], "(level 0 + 1) * 5 + energy 400 / 5");
  assert.equal(owner.hero.Mana, 1000 - skills.get(26)!.mana, "the caster pays the mana");
  for (const a of [owner, peer])
    assert.equal(a.packets.filter((p) => p[2] === 0x19 && p[3] === 26).length, 1, "each side hears the cast once");
  peer.hero.Life = 0;
  await world.combat.heal(owner, peer.id);
  assert.equal(gains.length, 1, "a dead member cannot be healed");
  await world.close();
});
