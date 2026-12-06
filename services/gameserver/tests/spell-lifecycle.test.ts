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
test("accuracy miss spends spell resources but returns before source attacked0/rest reset; damage precedes cast19 then27", async () => {
  const world = new World(
      new Map([[0, Buffer.alloc(65536)]]),
      () => 0,
      undefined,
      readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }),
      undefined,
      items,
      undefined,
      () => 3,
      undefined,
      undefined,
      undefined,
      skills,
    ),
    a = caster(),
    m = monster(100),
    packets: Buffer[] = [];
  let attacked = 0;
  try {
    const cpp = await readFile(
        "/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer/gameserver/GameServer/Source/UserAttack.cpp",
        "utf8",
      ),
      start = cpp.indexOf("BOOL gObjAttack("),
      miss = cpp.indexOf("if( bMiss )", start),
      early = cpp.indexOf("return FALSE;", miss),
      message = cpp.indexOf("gObjAddMsgSendDelay(lpTargetObj, 0", start),
      rest = cpp.indexOf("lpObj->m_Rest = 0;", start);
    assert.ok(start >= 0 && miss > start && early > miss && early < message && message < rest);
    world.monsters.set(512, { ...m, attributes: { ...m.attributes, blocking: 2147483647 } });
    world.add(a);
    a.rest = 108;
    a.send = (p) => packets.push(p);
    a.spellCost = charge(a);
    world.monsterAttacked = () => {
      attacked++;
    };
    await world.combat.spell(a, 17, 512);
    assert.equal(attacked, 0);
    assert.equal(a.rest, 108);
    assert.equal(a.hero.Mana, 59);
    assert.equal(world.monsters.get(512)!.life, 100);
    assert.deepEqual(
      packets.map((p) => p[2]),
      [0x15, 0x19, 0x27],
    );
    assert.equal(packets[0]![5], 0x20);
    await world.combat.spell(a, 4, 512);
    assert.equal(a.hero.Mana, 59, "unowned supported skill cannot consume MP");
    assert.equal(packets.length, 3);
  } finally {
    await world.close();
  }
});
test("lethal stagger occupies shared slot before death1; eight pending attacked messages can suppress the drop", async () => {
  let now = 0,
    seed = 33661;
  const world = new World(
      new Map([[0, Buffer.alloc(65536)]]),
      () => now,
      undefined,
      readSimulationSettings(),
      undefined,
      items,
      undefined,
      () => 0,
      undefined,
      undefined,
      undefined,
      skills,
    ),
    a = caster(),
    m = monster(1),
    requests: any[] = [];
  try {
    const cpp = await readFile(
        "/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer/gameserver/GameServer/Source/UserAttack.cpp",
        "utf8",
      ),
      start = cpp.indexOf("BOOL gObjAttack("),
      hp = cpp.indexOf("lpTargetObj->Life -= AttackDamage;", start),
      stagger = cpp.indexOf("gObjAddMsgSendDelay(lpTargetObj, 4", hp),
      death = cpp.indexOf("gObjLifeCheck(lpTargetObj, lpObj", stagger);
    assert.ok(start >= 0 && hp > start && stagger > hp && death > stagger);
    world.monsters.set(512, m);
    world.enableMonsterDrops(new Map([[0, m.attributes]]), readMonsterDropSettings(), () => {
      seed = (Math.imul(seed, 214013) + 2531011) >>> 0;
      return (seed >>> 16) & 32767;
    });
    await world.ground.start(async (path, body) => {
      if (path === "ground-claim") return { revision: 0, now: 0, items: [] };
      requests.push(body);
      throw Error("death1 should not fit");
    }, randomUUID());
    world.add(a);
    a.spellCost = charge(a);
    for (let n = 0; n < 8; n++) world.monsterAttacked(m, a);
    await world.combat.spell(a, 17, 512);
    assert.equal(m.life, 0);
    now = 801;
    world.tick();
    await new Promise((yes) => setImmediate(yes));
    assert.equal(requests.length, 0);
  } finally {
    await world.close();
  }
});

for (const mode of ["hit", "resisted", "miss", "denied", "stale", "lethal"] as const)
  test(`Lightning ${mode}: resistance precedes accuracy; message2 follows committed cost and precedes attacked0`, async () => {
    const draws: number[] = [],
      events: string[] = [],
      packets: Buffer[] = [];
    const world = new World(
      new Map([[0, Buffer.alloc(65536)]]),
      () => 0,
      undefined,
      readSimulationSettings(),
      undefined,
      items,
      undefined,
      () => {
        const value = draws.length === 0 && mode === "resisted" ? 1 : mode === "miss" && draws.length > 0 ? 3 : 0;
        draws.push(value);
        return value;
      },
      undefined,
      undefined,
      undefined,
      skills,
    );
    const a = caster(),
      base = monster(mode === "lethal" ? 1 : 100),
      m: Monster = {
        ...base,
        attributes: {
          ...base.attributes,
          resistances: [0, 0, 1, 0],
          ...(mode === "miss" ? { blocking: 2147483647 } : {}),
        },
      };
    a.hero.MagicList = Buffer.from([3, 0, 0, ...Array(57).fill(255)]).toString("hex");
    a.send = (p) => {
      if ([0x19, 0x27].includes(p[2]!)) packets.push(p);
    };
    a.rest = 108;
    let release!: () => void;
    const gate = new Promise<void>((yes) => {
      release = yes;
    });
    a.spellCost = async (cost) => {
      events.push("cost");
      await gate;
      if (mode === "denied") return false;
      return charge(a)(cost);
    };
    world.monsterKnockback = () => {
      events.push("push");
      return true;
    };
    world.monsterAttacked = () => {
      events.push("attacked");
      return true;
    };
    try {
      world.monsters.set(512, m);
      world.add(a);
      const cast = world.combat.spell(a, 3, 512);
      assert.deepEqual(events, ["cost"]);
      assert.equal(draws.length, mode === "miss" ? 2 : 5);
      if (mode === "stale") world.monsters.set(512, { ...m });
      release();
      await cast;
      if (mode === "denied" || mode === "stale") {
        assert.deepEqual(events, ["cost"]);
        assert.equal(m.life, 100);
      } else {
        assert.deepEqual(events, [
          "cost",
          ...(mode === "resisted" ? [] : ["push"]),
          ...(mode === "miss" ? [] : ["attacked"]),
        ]);
        const animation = packets.find((p) => p[2] === 0x19)!;
        assert.equal(animation.toString("hex"), mode === "resisted" ? "c108190312c00200" : "c108190312c08200");
        assert.equal(a.rest, mode === "miss" ? 108 : undefined);
        assert.equal(m.life < 100, mode !== "miss");
      }
      assert.equal(a.hero.Mana, mode === "denied" ? 60 : 45);
    } finally {
      release();
      await world.close();
    }
  });

for (const mode of ["hit", "resisted", "miss", "denied", "stale", "lethal", "active", "race", "expired"] as const)
  test(`Ice ${mode}: cold RNG precedes accuracy; status follows cost without refresh across waits`, async () => {
    let now = 0;
    const draws: number[] = [],
      packets: Buffer[] = [],
      world = new World(
        new Map([[0, Buffer.alloc(65536)]]),
        () => now,
        undefined,
        readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }),
        undefined,
        items,
        undefined,
        () => {
          const value = draws.length === 0 && mode === "resisted" ? 1 : mode === "miss" && draws.length > 0 ? 3 : 0;
          draws.push(value);
          return value;
        },
        undefined,
        undefined,
        undefined,
        skills,
      ),
      a = caster(),
      base = monster(mode === "lethal" ? 1 : 100),
      m: Monster = {
        ...base,
        attributes: {
          ...base.attributes,
          resistances: [1, 0, 0, 0],
          ...(mode === "miss" ? { blocking: 2147483647 } : {}),
        },
      };
    a.hero.MagicList = Buffer.from([7, 0, 0, ...Array(57).fill(255)]).toString("hex");
    a.send = (p) => {
      packets.push(p);
    };
    a.rest = 108;
    let release!: () => void;
    const gate = new Promise<void>((yes) => {
      release = yes;
    });
    a.spellCost = async (cost) => {
      await gate;
      return mode === "denied" ? false : charge(a)(cost);
    };
    try {
      world.monsters.set(512, m);
      world.add(a);
      if (mode === "active" || mode === "expired") assert.equal(world.monsterCold(m, a), true);
      const cast = world.combat.spell(a, 7, 512);
      assert.equal(a.hero.Mana, 60);
      assert.equal(world.monsterColdActive(m), mode === "active" || mode === "expired");
      assert.equal(draws.length, mode === "miss" ? 2 : mode === "active" || mode === "expired" ? 4 : 5);
      if (mode === "stale") world.monsters.set(512, { ...m });
      if (mode === "race") assert.equal(world.monsterCold(m, a), true);
      if (mode === "race" || mode === "active" || mode === "expired")
        for (let second = 1; second <= (mode === "expired" ? 10 : 8); second++) {
          now = second * 1000;
          world.tick();
        }
      release();
      await cast;
      if (mode === "denied" || mode === "stale") {
        assert.equal(packets.filter((p) => p[2] === 0x19).length, 0);
        assert.equal(m.viewState ?? 0, 0);
        assert.equal(m.life, 100);
      } else {
        const success = !["resisted", "active", "race", "expired"].includes(mode),
          animation = packets.find((p) => p[2] === 0x19)!;
        assert.equal(animation.toString("hex"), success ? "c108190712c08200" : "c108190712c00200");
        assert.equal(m.viewState ?? 0, mode === "resisted" || mode === "expired" ? 0 : 2);
        assert.equal(m.life < 100, mode !== "miss");
        assert.equal(a.rest, mode === "miss" ? 108 : undefined);
        if (mode === "active" || mode === "race") {
          now = 9000;
          world.tick();
          assert.equal(world.monsterColdActive(m), true);
          now = 10000;
          world.tick();
          assert.equal(world.monsterColdActive(m), false, "cast did not refresh the original ten calls");
        }
      }
      assert.equal(a.hero.Mana, mode === "denied" ? 60 : 22);
    } finally {
      release();
      await world.close();
    }
  });

for (const mode of ["hit", "resisted", "miss", "denied", "stale", "lethal", "active", "race", "expired"] as const)
  test(`Poison ${mode}: poison RNG precedes accuracy; status follows cost without refresh across waits`, async () => {
    let now = 0;
    const draws: number[] = [],
      packets: Buffer[] = [],
      world = new World(
        new Map([[0, Buffer.alloc(65536)]]),
        () => now,
        undefined,
        readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }),
        undefined,
        items,
        undefined,
        () => {
          const value = draws.length === 0 && mode === "resisted" ? 1 : mode === "miss" && draws.length > 0 ? 3 : 0;
          draws.push(value);
          return value;
        },
        undefined,
        undefined,
        undefined,
        skills,
      ),
      a = caster(),
      base = monster(mode === "lethal" ? 1 : 100),
      m: Monster = {
        ...base,
        attributes: {
          ...base.attributes,
          resistances: [0, 1, 0, 0],
          ...(mode === "miss" ? { blocking: 2147483647 } : {}),
        },
      };
    a.hero.MagicList = Buffer.from([1, 0, 0, ...Array(57).fill(255)]).toString("hex");
    a.send = (p) => {
      packets.push(p);
    };
    a.rest = 108;
    let release!: () => void;
    const gate = new Promise<void>((yes) => {
      release = yes;
    });
    a.spellCost = async (cost) => {
      await gate;
      return mode === "denied" ? false : charge(a)(cost);
    };
    try {
      world.monsters.set(512, m);
      world.add(a);
      if (mode === "active" || mode === "expired") assert.equal(world.monsterPoison(m, a), true);
      const cast = world.combat.spell(a, 1, 512);
      assert.equal(a.hero.Mana, 60);
      assert.equal(world.monsterPoisonActive(m), mode === "active" || mode === "expired");
      assert.equal(draws.length, mode === "miss" ? 2 : mode === "active" || mode === "expired" ? 4 : 5);
      if (mode === "stale") world.monsters.set(512, { ...m });
      if (mode === "race") assert.equal(world.monsterPoison(m, a), true);
      if (mode === "race" || mode === "active" || mode === "expired")
        for (let second = 1; second <= (mode === "expired" ? 20 : 18); second++) {
          now = second * 1000;
          world.tick();
        }
      release();
      await cast;
      if (mode === "denied" || mode === "stale") {
        assert.equal(packets.filter((p) => p[2] === 0x19).length, 0);
        assert.equal(m.viewState ?? 0, 0);
        assert.equal(m.life, 100);
      } else {
        const success = !["resisted", "active", "race", "expired"].includes(mode),
          animation = packets.find((p) => p[2] === 0x19)!;
        assert.equal(animation.toString("hex"), success ? "c108190112c08200" : "c108190112c00200");
        assert.equal(m.viewState ?? 0, mode === "resisted" || mode === "expired" ? 0 : 1);
        assert.equal(m.life < 100, mode !== "miss");
        assert.equal(a.rest, mode === "miss" ? 108 : undefined);
        if (mode === "active" || mode === "race") {
          now = 19000;
          world.tick();
          assert.equal(world.monsterPoisonActive(m), true);
          now = 20000;
          world.tick();
          assert.equal(world.monsterPoisonActive(m), false, "cast did not refresh the original twenty calls");
        }
      }
      assert.equal(a.hero.Mana, mode === "denied" ? 60 : 18);
    } finally {
      release();
      await world.close();
    }
  });
