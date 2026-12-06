import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { World, type Actor } from "../src/world.ts";
import { readSkillDefinitions } from "../src/skills/definitions.ts";
import { readItemDefinitions } from "../src/items/definitions.ts";
import { readMonsterResources, type Monster } from "../src/monsters.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { readMonsterDropSettings } from "../src/config/monster-drops.ts";
import { spellVitals } from "../src/spell-cost.ts";
import { characterTemplate } from "../../dataserver/src/character-template.ts";
const items = await readItemDefinitions("config/items"),
  skills = await readSkillDefinitions(),
  resources = await readMonsterResources("config/monsters");
function caster(): Actor {
  const base = characterTemplate(16)!;
  return {
    id: 4800,
    account: "Audio",
    epoch: randomUUID(),
    revision: 0,
    visible: new Set(),
    send() {},
    disconnect() {},
    awardExperience() {},
    hero: {
      ...base,
      Name: "SpellHero",
      Class: 16,
      cLevel: 1,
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
function monster(hp: number): Monster {
  return {
    id: 512,
    definition: 0,
    attributes: {
      ...resources.definitions.get(0)!,
      level: 30,
      defense: 0,
      blocking: 0,
      magicDefense: 0,
      moveRange: 0,
      regenTime: 60,
      maxItemLevel: 4,
    },
    spawn: { section: 0, definition: 0, map: 0, distance: 0, x: 183, y: 128, direction: 0 },
    map: 0,
    x: 183,
    y: 128,
    direction: 0,
    life: hp,
    maxLife: hp,
  };
}
function charge(actor: Actor) {
  return async (cost: { skill: number }) => {
    const r = spellVitals(
      { ...actor.hero, MagicList: Buffer.from(actor.hero.MagicList, "hex") },
      actor.ability ?? 0,
      skills.get(cost.skill)!,
    );
    actor.hero.Mana = r.Mana;
    actor.ability = r.Ability;
    return r.ok;
  };
}

function world(draw = () => 0, clock = () => 0) {
  return new World(
    new Map([[0, Buffer.alloc(65536)]]),
    clock,
    undefined,
    readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }),
    undefined,
    items,
    undefined,
    draw,
    undefined,
    undefined,
    undefined,
    skills,
  );
}
function prepared(w: World, learned = true) {
  const a = caster(),
    packets: Buffer[] = [];
  a.hero.Mana = 300;
  a.hero.MagicList = Buffer.from([learned ? 20 : 17, 0, 0, ...Array(57).fill(255)]).toString("hex");
  a.send = (p) => {
    packets.push(Buffer.from(p));
  };
  a.spellCost = charge(a);
  a.combatCost = async () => true;
  return { a, packets, disconnects: [] as number[] };
}

/** Melee 1E/1D skills: [skill, orb, class, energy, percent expected for that energy]. */
const melee: [number, number, number, number, number][] = [
  [42, 396, 17, 100, 250],
  [43, 403, 17, 100, 240],
  [52, 401, 32, 7, 250],
  [55, 400, 48, 90, 233],
];
for (const [id, orb, heroClass, energy, percent] of melee)
  test(`melee skill ${id}: orb ${orb} teaches it, 1E pays MP once and each 1D target takes ${percent}% of the normal hit`, async () => {
    const { skillDamage } = await import("../src/spell-combat.ts"),
      { resolveNormalHit } = await import("../src/normal-combat.ts"),
      { learnedSkillId } = await import("../src/skills/learning.ts"),
      w = world(),
      { a, packets } = prepared(w);
    assert.equal(learnedSkillId(orb), id);
    assert.equal(skillDamage(id, 33, energy, heroClass), Math.trunc((33 * percent) / 100));
    a.hero.Class = heroClass;
    a.hero.Energy = energy;
    a.hero.MagicList = Buffer.from([id, 0, 0, ...Array(57).fill(255)]).toString("hex");
    const first = monster(100000),
      second = { ...monster(100000), id: 513, x: 184, spawn: { ...monster(1).spawn, x: 184 } };
    w.monsters.set(512, first);
    w.monsters.set(513, second);
    w.add(a);
    a.ability = 200;
    const normal = resolveNormalHit(w.combatProfile(a)!, a.hero.cLevel, first.attributes, () => 0);
    await w.combat.cast(a, id, 183, 128, 0);
    assert.equal(a.hero.Mana, 300 - skills.get(id)!.mana);
    await w.combat.beattack(a, id, [512, 513]);
    const expected = skillDamage(id, normal.damage, energy, heroClass);
    assert.ok(normal.damage > 0 && expected > normal.damage);
    assert.equal(100000 - first.life, expected);
    assert.equal(100000 - second.life, expected);
    assert.equal(
      packets.filter((p) => p[2] === 0x19).length,
      id === 55 ? 2 : 0,
      "only Fire Slash announces its defense drop",
    );
    a.hero.Class = 0;
    await w.combat.cast(a, id, 183, 128, 0);
    assert.equal(a.hero.Mana, 300 - skills.get(id)!.mana, "wizards cannot cast it");
    await w.close();
  });
test("Fire Slash lowers monster defense by 10% for 10 s on a 45% roll made before the hit, renewed by repeats", async () => {
  let now = 0,
    roll = 0;
  const w = world(
      () => roll,
      () => now,
    ),
    { a, packets } = prepared(w),
    base = monster(100000),
    m = { ...base, attributes: { ...base.attributes, defense: 95 } };
  a.hero.Class = 48;
  a.hero.Energy = 90;
  a.hero.MagicList = Buffer.from([55, 0, 0, ...Array(57).fill(255)]).toString("hex");
  w.monsters.set(512, m);
  w.add(a);
  a.ability = 200;
  const defense = () => (w.combat as unknown as { targetOf(m: Monster): { defense: number } }).targetOf(m).defense;
  assert.equal(defense(), 95);
  roll = 45;
  await w.combat.cast(a, 55, 183, 128, 0);
  await w.combat.beattack(a, 55, [512]);
  assert.equal(defense(), 95, "a 45 roll fails the resistance check");
  assert.equal(packets.filter((p) => p[2] === 0x19).length, 0);
  roll = 44;
  await w.combat.beattack(a, 55, [512]);
  assert.equal(defense(), 86, "95 - trunc(95*10/100)");
  assert.equal(m.viewState! & 0x40, 0x40, "late viewers see the source state bit");
  const animation = packets.filter((p) => p[2] === 0x19);
  assert.equal(animation.length, 1);
  assert.equal(animation[0]![3], 55);
  now = 9999;
  w.combat.tickShields();
  assert.equal(defense(), 86);
  now = 10000;
  w.combat.tickShields();
  assert.equal(defense(), 95, "expired");
  assert.equal(m.viewState! & 0x40, 0, "bit cleared at expiry");
  roll = 0;
  await w.combat.cast(a, 55, 183, 128, 0);
  await w.combat.beattack(a, 55, [512]);
  assert.equal(defense(), 86);
  const next = { ...m };
  w.combat.resetMonster(m, next);
  assert.equal(next.viewState! & 0x40, 0, "a respawned monster starts clean");
  assert.equal(defense(), 95, "the old object no longer counts");
  await w.close();
});
test("the dataserver spell-cost allowlist accepts every skill the gameserver can cast", async () => {
  const { readFile } = await import("node:fs/promises"),
    { durationSpells, targetedSpells } = await import("../src/spell-combat.ts"),
    source = await readFile("services/dataserver/src/characters.ts", "utf8"),
    list = /!\[([\d,\s]+)\]\.includes\(input\.skill\)/.exec(source)?.[1]?.split(",").map(Number).filter(Boolean);
  assert.ok(list);
  for (const id of [...durationSpells, ...targetedSpells].filter((id) => id !== 15))
    assert.ok(list.includes(id), `dataserver spell-cost must accept skill ${id}`);
});
test("Ice Age (51, orb 402): a 0x19 cast on a monster pays MP once and lands twice the normal ranged hit with its animation", async () => {
  const { skillDamage } = await import("../src/spell-combat.ts"),
    { resolveNormalHit } = await import("../src/normal-combat.ts"),
    { learnedSkillId } = await import("../src/skills/learning.ts"),
    w = world(),
    { a, packets } = prepared(w);
  assert.equal(learnedSkillId(402), 51);
  a.hero.Class = 33;
  a.hero.Energy = 100;
  a.hero.MagicList = Buffer.from([51, 0, 0, ...Array(57).fill(255)]).toString("hex");
  const m = monster(100000);
  w.monsters.set(512, m);
  w.add(a);
  a.ability = 200;
  const normal = resolveNormalHit(w.combatProfile(a)!, a.hero.cLevel, m.attributes, () => 0);
  await w.combat.spell(a, 51, 512);
  assert.equal(a.hero.Mana, 300 - skills.get(51)!.mana);
  assert.ok(normal.damage > 0);
  assert.equal(100000 - m.life, skillDamage(51, normal.damage, 100, 33));
  assert.equal(100000 - m.life, normal.damage * 2);
  assert.equal(packets.filter((p) => p[2] === 0x19 && p[3] === 51).length, 1);
  a.hero.Class = 32;
  await w.combat.spell(a, 51, 512);
  assert.equal(a.hero.Mana, 300 - skills.get(51)!.mana, "only Muse Elves may cast it");
  await w.close();
});
test("Ice Age holds a monster on a 40% roll for 7 hits or 7 seconds, once at a time, with a 1B cancel at release", async () => {
  let now = 0,
    roll = 39;
  const w = world(
      () => roll,
      () => now,
    ),
    { a, packets } = prepared(w),
    m = monster(1000000);
  a.hero.Class = 33;
  a.hero.Energy = 100;
  a.hero.MagicList = Buffer.from([51, 0, 0, ...Array(57).fill(255)]).toString("hex");
  w.monsters.set(512, m);
  w.add(a);
  a.ability = 2000;
  a.hero.Mana = 3000;
  const held = () => w.monsterHardenActive(m),
    cancels = () => packets.filter((p) => p[2] === 0x1b && p[3] === 51).length;
  roll = 40;
  await w.combat.spell(a, 51, 512);
  assert.equal(held(), false, "a 40 roll fails the check");
  assert.equal(m.viewState ?? 0, 0);
  roll = 39;
  await w.combat.spell(a, 51, 512);
  assert.equal(held(), true);
  assert.equal(m.viewState! & 0x20, 0x20);
  assert.equal(packets.filter((p) => p[2] === 0x19 && p[3] === 51 && (p[6]! & 128) !== 0).length, 1, "success bit");
  for (let hit = 0; hit < 5; hit++) await w.combat.spell(a, 51, 512);
  assert.equal(held(), true, "six hits so far: the first applied it and consumed one use");
  assert.equal(cancels(), 0);
  await w.combat.spell(a, 51, 512);
  assert.equal(held(), false, "seventh hit releases");
  assert.equal(cancels(), 1);
  assert.equal(m.viewState! & 0x20, 0);
  await w.combat.spell(a, 51, 512);
  assert.equal(held(), true, "can be held again after release");
  now = 6999;
  w.tick();
  assert.equal(held(), true);
  now = 7000;
  w.tick();
  assert.equal(held(), false, "released by time");
  assert.equal(cancels(), 2);
  await w.close();
});
test("Fury of Light (47, orb 397) multiplies the hit only while a Dinorant (225) or Uniria (210) is worn", async () => {
  const { skillDamage } = await import("../src/spell-combat.ts"),
    { resolveNormalHit } = await import("../src/normal-combat.ts"),
    { learnedSkillId } = await import("../src/skills/learning.ts");
  assert.equal(learnedSkillId(397), 47);
  assert.equal(skillDamage(47, 100, 60, 17, 13 * 32 + 3), 231);
  assert.equal(skillDamage(47, 100, 60, 49, 13 * 32 + 2), 212, "Magic Gladiators use energy/30");
  assert.equal(skillDamage(47, 100, 60, 17), 100, "unmounted: the source applies no multiplier");
  for (const [helper, percent] of [
    [419, 225 + 10],
    [418, 210 + 10],
    [-1, 100],
  ] as const) {
    const w = world(),
      { a } = prepared(w);
    a.hero.Class = 17;
    a.hero.Energy = 100;
    a.hero.MagicList = Buffer.from([47, 0, 0, ...Array(57).fill(255)]).toString("hex");
    const bytes = Buffer.alloc(760, 255);
    if (helper >= 0) bytes.set([helper & 255, 0, 0, 0, 0, 0, 0, helper > 255 ? 128 : 0, 0, 0], 80);
    a.hero.Inventory = bytes.toString("hex");
    const m = monster(100000);
    w.monsters.set(512, m);
    w.add(a);
    a.ability = 200;
    const normal = resolveNormalHit(w.combatProfile(a)!, a.hero.cLevel, m.attributes, () => 0);
    await w.combat.cast(a, 47, 183, 128, 0);
    await w.combat.beattack(a, 47, [512]);
    assert.ok(normal.damage > 0);
    assert.equal(100000 - m.life, Math.trunc((normal.damage * percent) / 100));
    await w.close();
  }
});
test("Spit Fire (49) comes only from a worn Dinorant and lands the sword-style multiplier without knockback", async () => {
  const { skillDamage } = await import("../src/spell-combat.ts"),
    { resolveNormalHit } = await import("../src/normal-combat.ts"),
    w = world(),
    { a, packets } = prepared(w);
  a.hero.Class = 16;
  a.hero.Energy = 100;
  a.hero.MagicList = Buffer.alloc(60, 255).toString("hex");
  a.ability = 200;
  a.spellCost = async (cost) => {
    const r = spellVitals({ ...a.hero, MagicList: w.magicList(a) }, a.ability ?? 0, skills.get(cost.skill)!);
    a.hero.Mana = r.Mana;
    a.ability = r.Ability;
    return r.ok;
  };
  const bytes = Buffer.alloc(760, 255);
  a.hero.Inventory = bytes.toString("hex");
  const m = monster(100000);
  w.monsters.set(512, m);
  w.add(a);
  await w.combat.spell(a, 49, 512);
  assert.equal(m.life, 100000, "not owned without the mount");
  bytes.set([419 & 255, 0, 255, 0, 0, 0, 0, 128, 0, 0], 80);
  a.hero.Inventory = bytes.toString("hex");
  assert.ok(w.magicList(a).includes(49), "the Dinorant grants Spit Fire");
  const normal = resolveNormalHit(w.combatProfile(a)!, a.hero.cLevel, m.attributes, () => 0);
  await w.combat.spell(a, 49, 512);
  assert.equal(a.hero.Mana, 300 - skills.get(49)!.mana);
  assert.ok(normal.damage > 0);
  assert.equal(100000 - m.life, skillDamage(49, normal.damage, 100, 16));
  assert.equal(skillDamage(49, 100, 100, 16), 240);
  assert.equal(packets.filter((p) => p[2] === 0x19 && p[3] === 49).length, 1);
  await w.close();
});
