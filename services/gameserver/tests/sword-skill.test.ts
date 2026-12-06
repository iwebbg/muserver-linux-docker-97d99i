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

for (const id of [19, 20, 21, 22, 23])
  test(`knight sword skill ${id} uses the normal hit, pays MP once and sends the 0x19 animation with a knockback`, async () => {
    const w = world(),
      { a, packets } = prepared(w),
      mana = skills.get(id)!.mana;
    a.hero.MagicList = Buffer.from([id, 0, 0, ...Array(57).fill(255)]).toString("hex");
    const m = monster(100000);
    w.monsters.set(512, m);
    w.add(a);
    await w.combat.spell(a, id, 512);
    assert.equal(a.hero.Mana, 300 - mana);
    assert.ok(m.life < 100000);
    const animation = packets.filter((p) => p[2] === 0x19);
    assert.equal(animation.length, 1);
    assert.equal(animation[0]![3], id);
    await w.close();
  });
test("knight sword skills are refused for unlearned skills and wizards", async () => {
  const w = world(),
    { a, packets } = prepared(w),
    m = monster(1000);
  w.monsters.set(512, m);
  w.add(a);
  a.hero.MagicList = Buffer.from([20, 0, 0, ...Array(57).fill(255)]).toString("hex");
  await w.combat.spell(a, 21, 512);
  assert.equal(m.life, 1000);
  assert.equal(packets.filter((p) => p[2] === 0x19).length, 0);
  assert.equal(a.hero.Mana, 300);
  a.hero.Class = 0;
  await w.combat.spell(a, 20, 512);
  assert.equal(m.life, 1000, "class gate");
  await w.close();
});
test("worn weapons with the skill bit add source skills to a computed MagicList and unequipping removes them", async () => {
  const { weaponSkill } = await import("../src/weapon-skills.ts"),
    w = world(),
    { a } = prepared(w);
  a.hero.MagicList = Buffer.alloc(60, 255).toString("hex");
  const put = (slot: number, definition: number, bit: boolean) => {
    const bytes = Buffer.from(a.hero.Inventory, "hex");
    bytes.fill(255, slot * 10, slot * 10 + 10);
    bytes.set([definition & 255, bit ? 128 : 0, 0, 0, 0, 0, 0, definition > 255 ? 128 : 0, 0, 0], slot * 10);
    bytes[slot * 10 + 3] = 255;
    a.hero.Inventory = bytes.toString("hex");
  };
  const listed = () => Array.from({ length: 20 }, (_, i) => w.magicList(a)[i * 3]).filter((v) => v !== 255);
  assert.deepEqual(listed(), []);
  put(0, 4, true);
  assert.deepEqual(listed(), [21], "item (0,4) grants Upper Cut");
  put(0, 4, false);
  assert.deepEqual(listed(), [], "no skill bit, no skill");
  put(0, 12, true);
  assert.deepEqual(listed(), [19]);
  assert.equal(a.hero.MagicList, Buffer.alloc(60, 255).toString("hex"), "the stored list is never changed");
  assert.equal(Buffer.from(w.magicList(a))[19 * 3], 19, "weapon skills use the highest free list position");
  a.hero.Class = 0;
  assert.deepEqual(listed(), [], "class gate");
  assert.equal(weaponSkill(13 * 32 + 3, [0, 1, 0, 0], false), 49, "Dinorant always grants its skill");
  assert.equal(weaponSkill(64 + 5, [0, 1, 0, 1], true), 23);
  assert.equal(weaponSkill(4 * 32, [0, 0, 1, 0], true), 24);
  assert.equal(weaponSkill(4 * 32 + 7, [0, 0, 1, 0], true), null);
  assert.equal(weaponSkill(18, [0, 0, 0, 1], true), 23);
  await w.close();
});
test("the dataserver weapon-skill overlay is the same source-derived rule", async () => {
  const { readFile } = await import("node:fs/promises");
  assert.equal(
    await readFile("services/gameserver/src/weapon-skills.ts", "utf8"),
    await readFile("services/dataserver/src/weapon-skills.ts", "utf8").then((t) => t.replace(/^/, "")),
  );
});
