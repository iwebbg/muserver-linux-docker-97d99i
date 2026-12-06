import { DEFAULT_CAL_CHARACTER, parseCalCharacter, readCalCharacter } from "../src/config/cal-character.ts";
import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { characterTemplate } from "../../dataserver/src/character-template.ts";
import { readItemDefinitions, parseItemDefinitions } from "../src/items/definitions.ts";
import { readItemDefinitions as dataDefinitions } from "../../dataserver/src/items/definition-json.ts";
import { readCombatSettings } from "../src/config/combat.ts";
import { combatItem, deriveCombatProfile, wornHelper } from "../src/combat-profile.ts";
import type { Hero } from "../src/character-packets.ts";
import { World, type Actor } from "../src/world.ts";
import { buildCombatReference } from "./combat-reference.ts";
const definitions = await readItemDefinitions("config/items"),
  settings = readCombatSettings();
function hero(Class = 0): Hero {
  const base = characterTemplate(Class)!;
  return {
    ...base,
    Class,
    Name: "HitHero",
    cLevel: 1,
    LevelUpPoint: 0,
    Experience: 0,
    Money: 100,
    PkLevel: 3,
    CtlCode: 0,
    DbVersion: 1,
    MapNumber: 0,
    MapDir: 0,
    MapPosX: 100,
    MapPosY: 100,
    Inventory: Buffer.alloc(760, 255).toString("hex"),
    MagicList: base.MagicList.toString("hex"),
    Quest: "ff".repeat(50),
  };
}
function equip(h: Hero, slot: number, id: number, level = 0, durability = 50, luck = 0, additional = 0) {
  const bytes = Buffer.from(h.Inventory, "hex"),
    at = slot * 10;
  bytes.fill(0, at, at + 10);
  bytes[at] = id & 255;
  bytes[at + 1] = (level << 3) | (luck << 2) | (additional & 3);
  bytes[at + 2] = durability;
  bytes[at + 7] = (id >= 256 ? 128 : 0) | (additional >= 4 ? 64 : 0);
  h.Inventory = bytes.toString("hex");
  return h;
}
function actor(h = hero()): Actor {
  return {
    id: 4800,
    hero: h,
    account: "Audio",
    epoch: "epoch",
    revision: 0,
    visible: new Set(),
    send() {},
    disconnect() {},
  };
}
test("GameServer reads the same326 frozen named definitions and comment-neutral projection as DataServer", async () => {
  assert.deepEqual([...definitions], [...(await dataDefinitions("config/items"))]);
  const document = JSON.parse(await readFile("config/items/Item.json", "utf8"));
  document._comment = "Changed";
  document.items[0]._comment = "Only a label";
  assert.deepEqual([...parseItemDefinitions(document)], [...definitions]);
  for (const bad of [
    { ...document, typo: 1 },
    { ...document, items: [{ ...document.items[0], typo: 1 }] },
    { ...document, items: [document.items[0], document.items[0]] },
  ])
    assert.throws(() => parseItemDefinitions(bad), /Item.json/);
});
test("source combat env defaults, numeric bounds and float32 decrement are validated", () => {
  assert.deepEqual(settings, {
    calc: DEFAULT_CAL_CHARACTER,
    attackSpeedTimeLimit: 800,
    minimumAttackSpeedTime: 200,
    decTimePerAttackSpeed: Math.fround(5.33),
  });
  for (const [key, values] of Object.entries({
    MU_ATTACK_SPEED_TIME_LIMIT: ["", "0", "60001", "1.5"],
    MU_MINIMUM_ATTACK_SPEED_TIME: ["0", "-1", "60001"],
    MU_DEC_TIME_PER_ATTACK_SPEED: ["", "-1", "NaN", "1e2", "1001", "5.33333"],
  }))
    for (const value of values) assert.throws(() => readCombatSettings({ [key]: value }), new RegExp(key));
  const fast = hero(16);
  fast.Dexterity = 10000;
  assert.equal(deriveCombatProfile(fast, definitions, settings)!.detectionIntervalMs, 200);
});
test("ordinary profile preserves class bases, additional/luck, broken gear, shields and separate hand rolls", () => {
  const knight = hero(16),
    plain = deriveCombatProfile(knight, definitions, settings)!;
  assert.deepEqual([plain.rightMin, plain.rightMax, plain.defense, plain.blocking, plain.attackRate], [4, 7, 3, 6, 42]);
  assert.equal(plain.weaponInHand, false);
  equip(knight, 0, 0, 0, 50, 1, 4);
  const withKris = deriveCombatProfile(knight, definitions, settings)!;
  assert.equal(withKris.criticalPercent, 4);
  assert.equal(withKris.rightMin, 4 + definitions.get(0)!.damageMin + 16);
  assert.equal(withKris.attackHand, "right");
  equip(knight, 1, 32, 0, 50);
  const dual = deriveCombatProfile(knight, definitions, settings)!;
  assert.equal(dual.attackHand, "both");
  assert.equal(dual.rightMin, Math.trunc((withKris.rightMin * 55) / 100));
  equip(knight, 1, 192, 0, 50, 0, 2);
  const shield = deriveCombatProfile(knight, definitions, settings)!;
  assert.ok(shield.blocking > plain.blocking);
  assert.equal(shield.attackHand, "right");
  equip(knight, 0, 0, 0, 0, 1, 4);
  const broken = deriveCombatProfile(knight, definitions, settings)!;
  assert.equal(broken.rightMin, plain.rightMin);
  assert.equal(broken.criticalPercent, 0);
  assert.ok(Object.isFrozen(shield));
  assert.ok(Object.isFrozen(shield.items));
  assert.ok(shield.items.filter(Boolean).every(Object.isFrozen));
});
test("combat profiles refuse unsupported worn effects, unknown definitions and out-of-width stats", () => {
  for (const mode of ["excellent", "accessory", "unknown", "stat", "additional", "slot"]) {
    const h = hero(16);
    equip(h, 0, 0);
    const data = Buffer.from(h.Inventory, "hex");
    if (mode === "excellent") data[7]! |= 1;
    if (mode === "accessory") equip(h, 7, 391); // a non-wing 12/x item in the wing slot stays unsupported
    if (mode === "unknown") data[0] = Array.from({ length: 224 }, (_, id) => id).find((id) => !definitions.has(id))!;
    if (mode === "stat") h.Strength = 32768;
    if (mode === "additional") {
      data[1]! |= 3;
      data[7]! |= 64;
    }
    if (mode === "slot") equip(h, 2, 0);
    if (!["accessory", "slot"].includes(mode)) h.Inventory = data.toString("hex");
    assert.equal(deriveCombatProfile(h, definitions, settings), null, mode);
  }
});
test("second-generation wings pick their additional option by the 0x20 bit and refuse the other excellent bits", () => {
  const base = () => {
      const h = hero(16);
      h.Strength = 400;
      h.Energy = 400;
      h.Dexterity = 100;
      return h;
    },
    worn = (id: number, additional: number, flags = 0) => {
      const h = equip(base(), 7, id, 0, 255, 0, additional),
        data = Buffer.from(h.Inventory, "hex");
      data[77]! |= flags;
      h.Inventory = data.toString("hex");
      return deriveCombatProfile(h, definitions, settings);
    },
    plain = deriveCombatProfile(base(), definitions, settings)!;
  const damage = (p: NonNullable<typeof plain>) => p.rightMax - plain.rightMax,
    magic = (p: NonNullable<typeof plain>) => p.magicMax - plain.magicMax;
  // [id, option without 0x20, option with 0x20]
  for (const [id, off, on] of [
    [387, "damage", "regeneration"],
    [388, "regeneration", "magic"],
    [389, "regeneration", "damage"],
    [390, "magic", "damage"],
  ] as const)
    for (const [flags, option] of [
      [0, off],
      [0x20, on],
    ] as const) {
      const p = worn(id, 2, flags)!;
      assert.ok(p, `${id} ${flags}`);
      assert.deepEqual(
        [damage(p), magic(p)],
        [option === "damage" ? 8 : 0, option === "magic" ? 8 : 0],
        `${id} ${flags}`,
      );
    }
  assert.ok(worn(387, 0)!.defense > plain.defense, "the wing's defense counts");
  for (const flags of [8, 16])
    assert.equal(worn(387, 0, flags), null, `second-generation bit ${flags} is not supported`);
  assert.ok(worn(387, 0, 4), "+1% damage bit is accepted (no effect in the source)");
  assert.deepEqual([worn(387, 0, 1)!.addLife, worn(387, 0, 1)!.addMana], [50, 0]);
  assert.deepEqual([worn(388, 0, 3)!.addLife, worn(388, 0, 3)!.addMana], [50, 50]);
  assert.deepEqual([plain.addLife, plain.addMana], [0, 0]);
  const high = equip(base(), 7, 390, 4, 255);
  const data = Buffer.from(high.Inventory, "hex");
  data[77]! |= 2;
  high.Inventory = data.toString("hex");
  const p4 = deriveCombatProfile(high, definitions, settings)!;
  assert.deepEqual([p4.addLife, p4.addMana], [0, 70], "50 + 5 * 4 mana only");
  assert.equal(worn(384, 0, 0x20), null, "0x20 is meaningless on a first-generation wing and refused");
});
test("first-generation wings add defense and their damage or magic option; other wings and options are refused", () => {
  const base = (Class: number) => {
      const h = hero(Class);
      h.Strength = 400;
      h.Energy = 400;
      h.Dexterity = 100;
      return h;
    },
    plain = deriveCombatProfile(base(16), definitions, settings)!;
  const fairy = deriveCombatProfile(equip(base(16), 7, 384, 3, 255), definitions, settings)!;
  assert.equal(
    fairy.defense - plain.defense,
    Math.trunc((25 + 19) / 2) - Math.trunc(25 / 2),
    "Fairy Wings +3: 10 + 3*3 added before the halving",
  );
  assert.equal(fairy.rightMax, plain.rightMax, "12/0 has no combat option");
  const heaven = deriveCombatProfile(equip(base(16), 7, 385, 0, 255, 0, 2), definitions, settings)!;
  assert.deepEqual(
    [heaven.magicMin - plain.magicMin, heaven.magicMax - plain.magicMax],
    [8, 8],
    "12/1 +2 option = +8 magic",
  );
  assert.equal(heaven.rightMax, plain.rightMax);
  const satan = deriveCombatProfile(equip(base(16), 7, 386, 0, 255, 0, 3), definitions, settings)!;
  assert.deepEqual(
    [satan.rightMin - plain.rightMin, satan.rightMax - plain.rightMax, satan.leftMax - plain.leftMax],
    [12, 12, 12],
    "12/2 +3 option = +12 damage on both hands",
  );
  assert.equal(satan.magicMax, plain.magicMax);
  const luck = deriveCombatProfile(equip(base(16), 7, 384, 0, 255, 1), definitions, settings)!;
  assert.equal(luck.criticalPercent - plain.criticalPercent, 4, "a lucky wing adds the critical chance");
  const broken = deriveCombatProfile(equip(base(16), 7, 386, 0, 0, 0, 3), definitions, settings)!;
  assert.equal(broken.rightMax, plain.rightMax, "a broken wing adds no option");
  for (const id of [391, 392])
    assert.equal(deriveCombatProfile(equip(base(16), 7, id), definitions, settings), null, `${id} stays unsupported`);
  const excellent = base(16);
  equip(excellent, 7, 384, 0, 255);
  const data = Buffer.from(excellent.Inventory, "hex");
  data[77]! |= 1;
  excellent.Inventory = data.toString("hex");
  assert.equal(deriveCombatProfile(excellent, definitions, settings), null, "excellent bits stay unsupported");
});
test("a plain pet or mount in the helper slot is admitted without changing any combat value; options refuse it", () => {
  const h = hero(16);
  equip(h, 0, 0);
  const plain = deriveCombatProfile(h, definitions, settings)!;
  for (const id of [416, 417, 418, 419]) {
    const mounted = hero(16);
    equip(mounted, 0, 0);
    equip(mounted, 8, id);
    const profile = deriveCombatProfile(mounted, definitions, settings)!;
    assert.ok(profile, String(id));
    assert.deepEqual({ ...profile, items: [] }, { ...plain, items: [] }, "no stat changes from the helper itself");
    assert.deepEqual(wornHelper(Buffer.from(mounted.Inventory, "hex"))?.definition, id);
    const data = Buffer.from(mounted.Inventory, "hex");
    data[87]! |= 1; // excellent option
    mounted.Inventory = data.toString("hex");
    assert.equal(deriveCombatProfile(mounted, definitions, settings), null, "excellent helpers stay unsupported");
  }
  assert.equal(wornHelper(Buffer.alloc(760, 255)), null);
});
test("the weapon skill bit grants a skill only and leaves every combat value unchanged", () => {
  const h = hero(16);
  equip(h, 0, 0);
  const plain = deriveCombatProfile(h, definitions, settings)!,
    data = Buffer.from(h.Inventory, "hex");
  data[1]! |= 128;
  h.Inventory = data.toString("hex");
  const skilled = deriveCombatProfile(h, definitions, settings)!;
  assert.equal(skilled.rightMin, plain.rightMin);
  assert.equal(skilled.rightMax, plain.rightMax);
  assert.equal(skilled.criticalPercent, plain.criticalPercent);
});
test(
  "all ordinary combat fields match actual CItem and UserCalc source bodies across deterministic loadouts",
  { timeout: 30000 },
  async () => {
    const temp = await mkdtemp(join(tmpdir(), "mu-combat-reference-"));
    try {
      const { binary, attributeFields } = await buildCombatReference(temp);
      const attributes = [...definitions.values()].map((item) => {
        const p: Record<string, number> = {
          Durability: item.durability + (item.group <= 5 ? item.magicDurability : 0),
          Serial: Number(item.serial),
          OptionFlag: Number(item.option),
          TwoHand: Number(item.twoHanded),
          Value: item.value,
          AttackSpeed: item.speed,
          DamageMin: item.damageMin,
          DamageMax: item.damageMax,
          SuccessfulBlocking: item.blocking,
          Defense: item.defense,
          MagicDefense: item.magicDefense,
          WalkSpeed: item.walkSpeed,
          Level: item.level,
          RequireStrength: item.strength,
          RequireDexterity: item.agility,
          RequireEnergy: item.energy,
          RequireLevel: item.requiredLevel,
        };
        return [
          item.id,
          ...attributeFields.map((f) => p[f] ?? 0),
          ...Array.from({ length: 4 }, (_, i) => item.classes[i] ?? 0),
          ...Array.from({ length: 4 }, (_, i) => item.resistances[i] ?? 0),
        ].join(" ");
      });
      let seed = 341297;
      const random = () => {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          return seed / 4294967296;
        },
        roll = (n: number) => Math.floor(random() * n),
        cases: Hero[] = [];
      for (let i = 0; i < 500; i++) {
        const h = hero([0, 16, 32, 48][roll(4)]!);
        h.cLevel = 1 + roll(400);
        h.Strength = 18 + roll(20000);
        h.Dexterity = 18 + roll(20000);
        h.Energy = 18 + roll(20000);
        for (let slot = 0; slot < 7; slot++)
          if (random() < 0.8) {
            const group = slot < 2 ? roll(7) : slot + 5,
              pool = [...definitions.values()].filter((item) => item.group === group && item.id !== 255);
            const item = pool[roll(pool.length)]!;
            equip(h, slot, item.id, roll(12), roll(80), roll(2), roll(5));
          }
        cases.push(h);
      }
      for (const Class of [0, 16, 32, 48])
        for (const index of [0, 15, 20])
          for (const level of [0, 10, 11]) {
            const h = hero(Class);
            for (let slot = Class === 48 ? 3 : 2; slot < 7; slot++) {
              const id = (slot + 5) * 32 + index;
              if (definitions.has(id)) equip(h, slot, id, level, 0, 1, 4);
            }
            cases.push(h);
          }
      for (const [Class, left, right] of [
        [32, 128, 143],
        [32, 145, 143],
        [32, 135, 136],
        [32, 135, 144],
        [16, 0, 32],
      ] as const)
        for (const level of [0, 1, 2]) {
          const h = hero(Class);
          h.Dexterity = 10001;
          equip(h, 0, right, level);
          equip(h, 1, left, level);
          cases.push(h);
        }
      const expected = cases.map((h) => {
        const p = deriveCombatProfile(h, definitions, settings);
        assert.ok(p);
        return [
          p.rightMin,
          p.rightMax,
          p.leftMin,
          p.leftMax,
          p.magicMin,
          p.magicMax,
          p.defense,
          p.blocking,
          p.attackSpeed,
          p.magicSpeed,
          p.criticalPercent,
          p.legacyAttackRating,
          p.detectionIntervalMs,
          Number(p.weaponInHand),
        ].join(" ");
      });
      const input =
        [
          attributes.length,
          ...attributes,
          cases.length,
          ...cases.map((h) => {
            const values = [h.Class >> 4, h.cLevel, h.Strength, h.Dexterity, h.Energy, 800, 200, 5.33],
              data = Buffer.from(h.Inventory, "hex");
            for (let slot = 0; slot < 12; slot++) {
              const b = data.subarray(slot * 10, slot * 10 + 10),
                id = b[0]! | ((b[7]! & 128) << 1);
              values.push(
                id === 511 ? -1 : id,
                (b[1]! >> 3) & 15,
                b[2]!,
                (b[1]! >> 2) & 1,
                (b[1]! & 3) + (b[7]! & 64 ? 4 : 0),
              );
            }
            return values.join(" ");
          }),
        ].join("\n") + "\n";
      const run = spawnSync(binary, [], { input, encoding: "utf8", timeout: 10000, maxBuffer: 1048576 });
      assert.ifError(run.error);
      assert.equal(run.status, 0, run.stderr);
      const lines = run.stdout.trim().split("\n");
      assert.equal(lines.length, cases.length);
      lines.forEach((line, i) =>
        assert.equal(expected[i], line, `fixture${i} class${cases[i]!.Class}: ${cases[i]!.Inventory.slice(0, 140)}`),
      );
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  },
);
test("world caches the immutable profile and refreshes it after actual hero/inventory changes, fencing stale actors", async () => {
  const world = new World(new Map([[0, Buffer.alloc(65536)]]), undefined, undefined, undefined, undefined, definitions),
    a = actor(hero(16));
  try {
    world.add(a);
    const before = world.combatProfile(a)!;
    assert.equal(world.combatProfile(a), before);
    equip(a.hero, 0, 0);
    const armed = world.combatProfile(a)!;
    assert.notEqual(armed, before);
    assert.ok(armed.rightMax > before.rightMax);
    a.hero.Strength += 7;
    assert.notEqual(world.combatProfile(a)!.rightMax, armed.rightMax);
    const old = world.combatProfile(a);
    a.hero.Inventory = "ff".repeat(760);
    assert.notEqual(world.combatProfile(a), old);
    world.remove(a);
    assert.throws(() => world.combatProfile(a), /Stale combat actor/);
  } finally {
    await world.close();
  }
});
test("GameServer item JSON snapshot and source threshold env are explicitly mounted/forwarded", async () => {
  const result = spawnSync(
    "docker",
    ["compose", "--env-file", "/dev/null", "--profile", "game", "config", "--format", "json"],
    {
      encoding: "utf8",
      timeout: 10000,
      env: {
        ...process.env,
        POSTGRES_PASSWORD: "combat-config",
        MU_ATTACK_SPEED_TIME_LIMIT: "900",
        MU_MINIMUM_ATTACK_SPEED_TIME: "250",
        MU_DEC_TIME_PER_ATTACK_SPEED: "4.25",
      },
    },
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  const config = JSON.parse(result.stdout),
    game = config.services["game-server"];
  assert.equal(game.environment.MU_ITEMS_DIR, "/config/items");
  assert.ok(
    game.volumes.some((v: any) => v.target === "/config/items" && v.source === resolve("config/items") && v.read_only),
  );
  for (const [key, value] of Object.entries({
    MU_ATTACK_SPEED_TIME_LIMIT: "900",
    MU_MINIMUM_ATTACK_SPEED_TIME: "250",
    MU_DEC_TIME_PER_ATTACK_SPEED: "4.25",
  })) {
    assert.equal(game.environment[key], value);
    assert.equal(config.services["data-server"].environment[key], undefined);
  }
  const temp = await mkdtemp(join(tmpdir(), "mu-game-item-"));
  try {
    await assert.rejects(
      World.load(
        "/home/zdev/Downloads/muserver 97d+99i/Data",
        undefined,
        undefined,
        undefined,
        "config/monsters",
        undefined,
        temp,
      ),
      /ENOENT/,
    );
    await writeFile(join(temp, "Item.json"), "{}");
    await assert.rejects(
      World.load(
        "/home/zdev/Downloads/muserver 97d+99i/Data",
        undefined,
        undefined,
        undefined,
        "config/monsters",
        undefined,
        temp,
      ),
      /Item.json/,
    );
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
test("CalCharacter.json: the shipped table keeps the source divisors, rows are validated and the speed divisors apply", async () => {
  const shipped = await readCalCharacter("config/commands");
  assert.deepEqual(shipped, DEFAULT_CAL_CHARACTER, "shipped values equal the source constants");
  const table = JSON.parse(
    JSON.stringify({ classes: shipped.map((c, i) => ({ class: ["Wizard", "Knight", "Elf", "Gladiator"][i], ...c })) }),
  );
  assert.deepEqual(parseCalCharacter(table), shipped);
  for (const bad of [
    { classes: table.classes.slice(1) },
    { classes: [{ ...table.classes[0], attackSpeedAgi: 0 }, ...table.classes.slice(1)] },
    {
      classes: [
        { ...table.classes[0], damage: { ...table.classes[0].damage, minLeft: 1.5 } },
        ...table.classes.slice(1),
      ],
    },
    { classes: [table.classes[0], table.classes[0], table.classes[2], table.classes[3]] },
  ])
    assert.throws(() => parseCalCharacter(bad), /CalCharacter/);
  const wizard = hero(0);
  wizard.Dexterity = 600;
  const base = deriveCombatProfile(wizard, definitions, settings)!;
  assert.equal(base.attackSpeed, Math.trunc(600 / 20));
  assert.equal(base.magicSpeed, Math.trunc(600 / 15));
  const tuned = {
    ...table,
    classes: [{ ...table.classes[0], attackSpeedAgi: 10, magicSpeedAgi: 30 }, ...table.classes.slice(1)],
  };
  const fast = deriveCombatProfile(wizard, definitions, readCombatSettings({}, parseCalCharacter(tuned)))!;
  assert.equal(fast.attackSpeed, 60);
  assert.equal(fast.magicSpeed, 20);
});
test("CalCharacter.json blocking and defense divisors change the player profile", () => {
  const rows = (change: object) => ({
      classes: DEFAULT_CAL_CHARACTER.map((c, i) => ({
        class: ["Wizard", "Knight", "Elf", "Gladiator"][i],
        ...c,
        ...(i === 0 ? change : {}),
      })),
    }),
    wizard = hero(0);
  wizard.Dexterity = 400;
  const base = deriveCombatProfile(wizard, definitions, settings)!,
    tuned = deriveCombatProfile(
      wizard,
      definitions,
      readCombatSettings({}, parseCalCharacter(rows({ blockingAgi: 4, defenseAgi: 8 }))),
    )!;
  assert.equal(tuned.blocking - base.blocking, Math.trunc(400 / 4) - Math.trunc(400 / 3));
  assert.ok(tuned.defense < base.defense, "a larger defense divisor lowers the defense");
});
test("CalCharacter.json damage divisors change the physical min/max of each hand", () => {
  const table = (change: object) => ({
      classes: DEFAULT_CAL_CHARACTER.map((c, i) => ({
        class: ["Wizard", "Knight", "Elf", "Gladiator"][i],
        ...c,
        ...(i === 1 ? change : {}),
      })),
    }),
    knight = hero(16);
  knight.Strength = 400;
  const base = deriveCombatProfile(knight, definitions, settings)!,
    tuned = deriveCombatProfile(
      knight,
      definitions,
      readCombatSettings(
        {},
        parseCalCharacter(
          table({
            damage: { minRight: 5, maxRight: 2, minLeft: 7, maxLeft: 4 },
            bowDamage: DEFAULT_CAL_CHARACTER[1].bowDamage,
          }),
        ),
      ),
    )!;
  assert.equal(tuned.rightMin - base.rightMin, Math.trunc(400 / 5) - Math.trunc(400 / 7));
  assert.equal(tuned.rightMax - base.rightMax, Math.trunc(400 / 2) - Math.trunc(400 / 4));
  assert.equal(tuned.leftMin, base.leftMin, "the left hand keeps its own divisors");
  assert.equal(tuned.leftMax, base.leftMax);
});
test("CalCharacter.json magic damage divisors change the Energy based min and max", () => {
  const wizard = hero(0);
  wizard.Energy = 900;
  const row = { ...DEFAULT_CAL_CHARACTER[0], magicMinEne: 6, magicMaxEne: 3 },
    tuned = deriveCombatProfile(
      wizard,
      definitions,
      readCombatSettings(
        {},
        parseCalCharacter({
          classes: DEFAULT_CAL_CHARACTER.map((c, i) => ({
            class: ["Wizard", "Knight", "Elf", "Gladiator"][i],
            ...(i === 0 ? row : c),
          })),
        }),
      ),
    )!,
    base = deriveCombatProfile(wizard, definitions, settings)!;
  assert.equal(tuned.magicMin - base.magicMin, Math.trunc(900 / 6) - Math.trunc(900 / 9));
  assert.equal(tuned.magicMax - base.magicMax, Math.trunc(900 / 3) - Math.trunc(900 / 4));
});
