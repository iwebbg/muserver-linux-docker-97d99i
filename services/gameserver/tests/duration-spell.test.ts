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
  const base = characterTemplate(0)!;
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
      Class: 0,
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
  a.hero.MagicList = Buffer.from([learned ? 9 : 17, 0, 0, ...Array(57).fill(255)]).toString("hex");
  a.send = (p) => {
    packets.push(Buffer.from(p));
  };
  a.spellCost = charge(a);
  a.combatCost = async () => true;
  return { a, packets, disconnects: [] as number[] };
}
test("Evil Spirits cast pays once, notifies owner and viewers, then each cast accepts five 1D packets within 8s", async () => {
  let now = 0;
  const w = world(
      () => 0,
      () => now,
    ),
    { a, packets } = prepared(w),
    peer = caster(),
    peerPackets: Buffer[] = [];
  peer.id = 4801;
  peer.hero.Name = "Peer";
  peer.send = (p) => {
    peerPackets.push(Buffer.from(p));
  };
  const first = monster(1000),
    second = { ...monster(1000), id: 513, x: 184, spawn: { ...monster(1).spawn, x: 184 } };
  w.monsters.set(512, first);
  w.monsters.set(513, second);
  w.add(a);
  w.add(peer);
  await w.combat.beattack(a, 9, [512]);
  assert.equal(first.life, 1000, "a 1D packet without a cast is ignored");
  await w.combat.cast(a, 9, 183, 128, 64);
  const notice = "c1091e09" + "12c0" + "b780" + "40";
  assert.deepEqual(
    packets.filter((p) => p[2] === 0x1e).map((p) => p.toString("hex")),
    [notice],
  );
  assert.deepEqual(
    peerPackets.filter((p) => p[2] === 0x1e).map((p) => p.toString("hex")),
    [notice],
  );
  assert.equal(a.hero.Mana, 210);
  await w.combat.beattack(a, 9, [512, 513]);
  assert.ok(first.life < 1000 && second.life < 1000);
  const life = first.life;
  for (let i = 0; i < 4; i++) await w.combat.beattack(a, 9, [512]);
  assert.ok(first.life < life, "five packets are accepted");
  const sixth = first.life;
  await w.combat.beattack(a, 9, [512]);
  assert.equal(first.life, sixth, "the sixth packet is ignored");
  await w.combat.cast(a, 9, 183, 128, 64);
  now = 8001;
  await w.combat.beattack(a, 9, [512]);
  assert.equal(first.life, sixth, "a cast older than 8s no longer authorizes hits");
  await w.close();
});
test("Evil Spirits refusals: unlearned, short MP, duplicate targets, wrong class and dead actors", async () => {
  const w = world(),
    { a, packets } = prepared(w, false);
  const m = monster(1000);
  w.monsters.set(512, m);
  w.add(a);
  await w.combat.cast(a, 9, 183, 128, 0);
  assert.equal(packets.filter((p) => p[2] === 0x1e).length, 0, "unlearned skill is silent");
  a.hero.MagicList = Buffer.from([9, 0, 0, ...Array(57).fill(255)]).toString("hex");
  a.hero.Mana = 89;
  await w.combat.cast(a, 9, 183, 128, 0);
  assert.equal(packets.filter((p) => p[2] === 0x1e).length, 0);
  assert.equal(packets.filter((p) => p[2] === 0x27).length, 0, "source sends no reply when MP is short");
  a.hero.Mana = 300;
  await w.combat.cast(a, 5, 183, 128, 0);
  await w.combat.cast(a, 9, 183, 128, 0);
  let kicked = 0;
  a.disconnect = () => {
    kicked++;
  };
  await w.combat.beattack(a, 9, [512, 512]);
  assert.equal(kicked, 1);
  assert.equal(m.life, 1000, "a repeated target hits nothing");
  const knight = prepared(w).a;
  knight.id = 4802;
  knight.hero.Name = "Knight";
  knight.hero.Class = 16;
  knight.disconnect = () => {
    kicked++;
  };
  w.add(knight);
  await w.combat.beattack(knight, 9, [512]);
  assert.equal(kicked, 2, "class forbidden for the skill disconnects");
  await assert.rejects(w.combat.beattack(a, 9, []), /target count/);
  a.hero.Life = 0;
  await w.combat.beattack(a, 9, [512]);
  assert.equal(m.life, 1000);
  await w.close();
});
for (const id of [5, 8, 10, 12, 13, 14])
  test(`directional skill ${id} uses the same 1E cast and 1D hit rules, and an unlisted skill stays refused`, async () => {
    const w = world(),
      { a, packets } = prepared(w),
      m = monster(5000);
    a.hero.Mana = 1000;
    a.hero.MagicList = Buffer.from([id, 0, 0, 6, 0, 0, ...Array(54).fill(255)]).toString("hex");
    w.monsters.set(512, m);
    w.add(a);
    await w.combat.cast(a, id, 183, 128, 7);
    const mana = a.hero.Mana;
    assert.equal(packets.filter((p) => p[2] === 0x1e && p[3] === id).length, 1);
    await w.combat.beattack(a, id, [512]);
    assert.ok(m.life < 5000);
    const life = m.life;
    await w.combat.cast(a, 6, 183, 128, 7);
    await w.combat.beattack(a, 6, [512]);
    assert.equal(a.hero.Mana, mana, "Teleport is not a directional 1E/1D skill");
    assert.equal(m.life, life);
    await w.close();
  });
