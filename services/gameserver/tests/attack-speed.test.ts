import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { readAttackSpeedSettings } from "../src/config/attack-speed.ts";
import { checkAttackSpeed, initialAttackSpeedState, type AttackSpeedState } from "../src/attack-speed.ts";
import { buildAttackSpeedReference } from "./attack-speed-reference.ts";
const defaults = readAttackSpeedSettings();
test("DarksTeam scalar defaults match supplied configuration and reject invalid values", async () => {
  assert.deepEqual(defaults, {
    ignorePackets: false,
    hackCheckCount: 3,
    penalty: 3,
    kickEnabled: false,
    kickCount: 15,
  });
  const text = await readFile("/home/zdev/Downloads/muserver 97d+99i/Data/commonserver.cfg", "utf8");
  const fields = {
    MU_IS_IGNORE_PACKET_HACK_DETECT: ["IsIgnorePacketHackDetect", 0],
    MU_HACK_CHECK_COUNT: ["HackCheckCount", 3],
    MU_SPEED_HACK_PENALTY: ["SpeedHackPenalty", 3],
    MU_IS_KICK_DETEC_HACK_COUNT_LIMIT: ["IsKickDetecHackCountLimit", 0],
    MU_DETECTED_HACK_KICK_COUNT: ["DetectedHackKickCount", 15],
  } as const;
  for (const [key, [field, value]] of Object.entries(fields)) {
    assert.equal(Number(new RegExp(`^${field} = (\\d+)`, "m").exec(text)?.[1]), value);
    const max = key.includes("IS_") ? 1 : 2147483647;
    for (const invalid of ["", " ", "-1", "1.5", "NaN", "1e2", String(max + 1)])
      assert.throws(() => readAttackSpeedSettings({ [key]: invalid }), new RegExp(key));
    assert.doesNotThrow(() => readAttackSpeedSettings({ [key]: "0" }));
    assert.doesNotThrow(() => readAttackSpeedSettings({ [key]: String(max) }));
  }
  assert.equal(Object.isFrozen(defaults), true);
});
test(
  "literal physical/skill source bodies match boundary states, uint32 ticks and shared mixed sequences",
  { timeout: 30000 },
  async () => {
    const directory = await mkdtemp(join(tmpdir(), "mu-speed-source-"));
    try {
      const binary = await buildAttackSpeedReference(directory),
        input: number[][] = [],
        expected: number[][] = [];
      function compare(
        state: AttackSpeedState,
        settings: typeof defaults,
        now: number,
        threshold: number,
        weapon: boolean,
        spell: boolean,
      ) {
        input.push([
          +spell,
          Math.trunc(now) >>> 0,
          threshold,
          +weapon,
          settings.hackCheckCount,
          settings.penalty,
          +settings.kickEnabled,
          settings.kickCount,
          +settings.ignorePackets,
          state.last,
          state.sum,
          state.count,
          state.kicks,
          state.penalty,
        ]);
        const result = checkAttackSpeed(state, settings, now, threshold, weapon, spell);
        expected.push([
          ["allow", "ignore", "kick"].indexOf(result),
          state.last,
          state.sum,
          state.count,
          state.kicks,
          state.penalty,
        ]);
      }
      for (const spell of [false, true])
        for (const weapon of [false, true])
          for (const ignorePackets of [false, true])
            for (const kickEnabled of [false, true])
              for (const elapsed of [0, 1, 199, 200, 201, 0x7fffffff, 0x80000000, 0xffffffff])
                for (const count of [2, 3, 0xffffffff]) {
                  const state = { last: 0xfffffff0, sum: 0xfffffffe, count, kicks: 15, penalty: 2 };
                  compare(
                    state,
                    { ...defaults, ignorePackets, kickEnabled },
                    (state.last + elapsed) >>> 0,
                    200,
                    weapon,
                    spell,
                  );
                }
      for (const ignorePackets of [false, true])
        for (const kickEnabled of [false, true]) {
          const state = initialAttackSpeedState(),
            settings = { ...defaults, ignorePackets, kickEnabled };
          for (let i = 0, now = 10000; i < 256; i++) {
            now += [0, 1, 100, 800, 801, 200][i % 6]!;
            compare(state, settings, now, 800, i % 5 !== 0, i % 2 === 0);
          }
        }
      // Distinct assignment-before-kick order, signed kick overflow, zero policy.
      for (const spell of [false, true])
        for (const kicks of [15, 2147483647])
          compare(
            { last: 100, sum: 0, count: 3, kicks, penalty: 1 },
            { ...defaults, kickEnabled: true, ignorePackets: true },
            101,
            800,
            true,
            spell,
          );
      compare(
        initialAttackSpeedState(),
        { ...defaults, hackCheckCount: 0, penalty: 0, kickCount: 0, kickEnabled: true },
        1,
        800,
        true,
        false,
      );
      const output = spawnSync(binary, [], {
        input: input.length + "\n" + input.map((row) => row.join(" ")).join("\n") + "\n",
        encoding: "utf8",
        timeout: 10000,
      });
      assert.equal(output.status, 0, output.stderr);
      const actual = output.stdout
        .trim()
        .split("\n")
        .map((line) => line.split(" ").map(Number));
      assert.deepEqual(actual, expected);
      assert.equal(expected.length, 1413);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  },
);
test("penalty drains across slow and unarmed attacks, while same-ms input resets only the streak", () => {
  const settings = { ...defaults, ignorePackets: true, hackCheckCount: 0 },
    s = initialAttackSpeedState();
  assert.equal(checkAttackSpeed(s, settings, 10000, 800, true, false), "allow");
  assert.equal(checkAttackSpeed(s, settings, 10001, 800, true, true), "ignore");
  assert.equal(s.penalty, 2);
  assert.equal(checkAttackSpeed(s, settings, 10001, 800, true, false), "ignore");
  assert.equal(s.count, 0);
  assert.equal(s.kicks, 1);
  assert.equal(checkAttackSpeed(s, settings, 20000, 800, false, false), "ignore");
  assert.equal(checkAttackSpeed(s, settings, 20001, 800, false, false), "allow");
  assert.equal(s.kicks, 1);
  const empty = initialAttackSpeedState();
  assert.deepEqual(empty, { last: 0, count: 0, sum: 0, kicks: 0, penalty: 0 });
});

test("world owner gates ammo, animations and hits; unowned/invalid targets skip detection while insufficient MP still counts", async () => {
  const { World } = await import("../src/world.ts"),
    { readItemDefinitions } = await import("../src/items/definitions.ts"),
    { readSkillDefinitions } = await import("../src/skills/definitions.ts"),
    { readMonsterResources } = await import("../src/monsters.ts"),
    { readSimulationSettings } = await import("../src/config/simulation.ts");
  const items = await readItemDefinitions("config/items"),
    skills = await readSkillDefinitions(),
    resources = await readMonsterResources("config/monsters");
  let now = 10000,
    cost = 0,
    closed = 0;
  const world = new World(
    new Map([[0, Buffer.alloc(65536)]]),
    () => now,
    undefined,
    readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }),
    undefined,
    items,
    undefined,
    () => 0,
    undefined,
    undefined,
    undefined,
    skills,
    { ...defaults, hackCheckCount: 0, ignorePackets: true },
  );
  const packets: Buffer[] = [],
    magic = Buffer.alloc(60, 255),
    inventory = Buffer.alloc(760, 255);
  // Ordinary Elf Short Bow/arrows profile, charged even on misses.
  Buffer.from("8f000a0000000000ffff", "hex").copy(inventory);
  Buffer.from("8000140000000100ffff", "hex").copy(inventory, 10);
  const actor: import("../src/world.ts").Actor = {
    id: 4800,
    account: "Audio",
    epoch: "epoch",
    revision: 0,
    visible: new Set(),
    hero: {
      Name: "Hero",
      Class: 32,
      cLevel: 1,
      LevelUpPoint: 0,
      Experience: 0,
      Strength: 22,
      Dexterity: 25,
      Vitality: 20,
      Energy: 15,
      Inventory: inventory.toString("hex"),
      MagicList: magic.toString("hex"),
      Quest: Buffer.alloc(50, 255).toString("hex"),
      Money: 0,
      Life: 80,
      MaxLife: 80,
      Mana: 30,
      MaxMana: 30,
      MapNumber: 0,
      MapPosX: 100,
      MapPosY: 100,
      MapDir: 3,
      PkLevel: 3,
      CtlCode: 0,
      DbVersion: 1,
    },
    send: (p) => {
      packets.push(Buffer.from(p));
    },
    disconnect: () => {
      closed++;
    },
    combatCost: async () => {
      cost++;
      return true;
    },
    awardExperience: () => {},
    spellCost: async () => {
      cost++;
      return true;
    },
  };
  const monster: import("../src/monsters.ts").Monster = {
    id: 0,
    definition: 0,
    attributes: { ...resources.definitions.get(0)!, defense: 0, blocking: 0 },
    spawn: { section: 0, definition: 0, map: 0, distance: 0, x: 101, y: 100, direction: 3 },
    map: 0,
    x: 101,
    y: 100,
    direction: 3,
    life: 10000,
    maxLife: 10000,
  };
  world.monsters.set(0, monster);
  world.add(actor);
  try {
    await world.combat.attack(actor, 0, 3);
    assert.equal(cost, 1);
    const hp = monster.life;
    packets.length = 0;
    actor.rest = 108;
    now++;
    await world.combat.attack(actor, 0, 4);
    assert.equal(cost, 1);
    assert.equal(monster.life, hp);
    assert.equal(packets.length, 0);
    assert.equal(actor.rest, 108);
    assert.equal(actor.hero.MapDir, 3);
    // New actor/selection reusing the numeric ID receives independent state.
    world.remove(actor);
    const wizard = {
      ...actor,
      hero: { ...actor.hero, Class: 0, Inventory: Buffer.alloc(760, 255).toString("hex"), Mana: 0 },
      rest: undefined,
    };
    world.add(wizard);
    now = 20000;
    await world.combat.spell(wizard, 17, 0); // Unowned does not update last.
    now++;
    magic.set([17, 0, 0]);
    wizard.hero.MagicList = magic.toString("hex");
    await world.combat.spell(wizard, 17, 4800); // Invalid target does not update last.
    await world.combat.spell(wizard, 17, 0); // Owned but no MP DOES update last.
    assert.equal(cost, 1);
    now++;
    wizard.hero.Mana = 30;
    await world.combat.spell(wizard, 17, 0);
    assert.equal(cost, 1, "insufficient MP input participated in speed detection before refill");
    // Unarmed normal requests reset the streak, but must drain outstanding penalty.
    now = 30000;
    await world.combat.attack(wizard, 0, 3);
    now = 40000;
    await world.combat.attack(wizard, 0, 3);
    const before = monster.life;
    now++;
    await world.combat.attack(wizard, 0, 3);
    assert.ok(monster.life < before, "unarmed normal attack does not trigger a fast-input penalty");
    assert.equal(closed, 0);
  } finally {
    await world.close();
  }
});
