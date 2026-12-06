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
    assert.equal(packets.filter((p) => p[2] === 0x19).length, 0, "1D hits send no 0x19 animation");
    a.hero.Class = 0;
    await w.combat.cast(a, id, 183, 128, 0);
    assert.equal(a.hero.Mana, 300 - skills.get(id)!.mana, "wizards cannot cast it");
    await w.close();
  });
