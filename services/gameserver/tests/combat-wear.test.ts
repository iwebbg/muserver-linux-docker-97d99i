import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { combatItem, deriveCombatProfile } from "../src/combat-profile.ts";
import { readItemDefinitions } from "../src/items/definitions.ts";
import { readCombatSettings } from "../src/config/combat.ts";
import { normalWearSlot, weaponWearStep } from "../src/combat-wear.ts";
import { buildCombatReference } from "./combat-reference.ts";
import type { Hero } from "../src/character-packets.ts";
const definitions = await readItemDefinitions("config/items");
function item(id: number, level = 0, durability = 50, additional = 0) {
  const bytes = Buffer.from([
    id & 255,
    (level << 3) | (additional & 3),
    durability,
    0,
    0,
    0,
    0,
    (id >= 256 ? 128 : 0) | (additional >= 4 ? 64 : 0),
    0,
    0,
  ]);
  const row = combatItem(bytes, definitions.get(id)!);
  assert.ok(row);
  return row;
}
function profile(right: number, left: number, Class = 16) {
  const bytes = Buffer.alloc(760, 255);
  for (const [slot, id] of [
    [0, right],
    [1, left],
  ] as const)
    if (id >= 0) {
      bytes.fill(0, slot * 10, slot * 10 + 10);
      bytes[slot * 10] = id & 255;
      bytes[slot * 10 + 2] = 50;
      bytes[slot * 10 + 7] = id >= 256 ? 128 : 0;
    }
  const result = deriveCombatProfile(
    { Class, cLevel: 1, Strength: 28, Dexterity: 20, Energy: 10, Inventory: bytes.toString("hex") } as Hero,
    definitions,
    readCombatSettings(),
  );
  assert.ok(result);
  return result;
}
test("normal weapon selection follows the source hands/dual RNG and preserves the4/17 wear omission", () => {
  assert.equal(
    normalWearSlot(profile(0, 32), 16, () => 0),
    1,
  );
  assert.equal(
    normalWearSlot(profile(0, 32), 16, () => 1),
    0,
  );
  assert.equal(
    normalWearSlot(profile(143, 128, 32), 32, () => {
      throw Error("no draw");
    }),
    1,
  );
  assert.equal(
    normalWearSlot(profile(136, 135, 32), 32, () => 0),
    0,
  );
  assert.equal(
    normalWearSlot(profile(160, -1, 0), 0, () => 0),
    0,
  );
  assert.equal(
    normalWearSlot(profile(143, 145, 32), 32, () => 0),
    null,
  );
  assert.equal(
    normalWearSlot(profile(-1, 32), 16, () => 0),
    null,
  );
  assert.throws(() => normalWearSlot(profile(0, 32), 16, () => 32768), /random/);
});
test("transient wear counters wrap as WORD, cross strict thresholds and lose excess on a single decrement", () => {
  const synthetic = { ...item(0), magic: 2, additionalDamage: 0 };
  assert.deepEqual(weaponWearStep(synthetic, 50, 564, 0), { counter: 564, wear: false });
  assert.deepEqual(weaponWearStep(synthetic, 50, 564, 2), { counter: 0, wear: true });
  assert.deepEqual(weaponWearStep(synthetic, 0, 564, 200), { counter: 564, wear: false });
  assert.deepEqual(weaponWearStep(synthetic, 50, 65530, 20), { counter: 7, wear: false });
  for (const [id, threshold] of [
    [128, 780],
    [160, 1050],
  ]) {
    const row = { ...item(id!), magic: 2, level: 0, additionalDamage: 0, additionalMagic: 0 };
    assert.deepEqual(weaponWearStep(row, 50, threshold!, 0), { counter: threshold, wear: false });
    assert.equal(weaponWearStep(row, 50, threshold!, 3).wear, true);
  }
  assert.throws(() => weaponWearStep(synthetic, 256, 0, 0));
  assert.throws(() => weaponWearStep(synthetic, 1, 65536, 0));
});
test(
  "normal/bow/staff wear counter and durability match actual compiled CItem functions across1000 cases",
  { timeout: 30000 },
  async () => {
    const temp = await mkdtemp(join(tmpdir(), "mu-weapon-wear-"));
    try {
      const { binary, attributeFields } = await buildCombatReference(temp, "wear"),
        pool = [...definitions.values()].filter((r) => r.group <= 5 && r.id !== 135 && r.id !== 143);
      const attributes = pool.map((row) => {
        const p: Record<string, number> = {
          Durability: row.durability + row.magicDurability,
          Serial: Number(row.serial),
          OptionFlag: Number(row.option),
          TwoHand: Number(row.twoHanded),
          Value: row.value,
          AttackSpeed: row.speed,
          DamageMin: row.damageMin,
          DamageMax: row.damageMax,
          SuccessfulBlocking: row.blocking,
          Defense: row.defense,
          MagicDefense: row.magicDefense,
          WalkSpeed: row.walkSpeed,
          Level: row.level,
          RequireStrength: row.strength,
          RequireDexterity: row.agility,
          RequireEnergy: row.energy,
          RequireLevel: row.requiredLevel,
        };
        return [
          row.id,
          ...attributeFields.map((f) => p[f] ?? 0),
          ...Array.from({ length: 4 }, (_, i) => row.classes[i] ?? 0),
          0,
          0,
          0,
          0,
        ].join(" ");
      });
      let seed = 414241;
      const random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed >>> 16;
      };
      const cases = [] as { input: string; expected: string }[];
      for (let n = 0; n < 1000; n++) {
        const row = pool[random() % pool.length]!,
          level = random() % 12,
          durability = random() % 256,
          counter = random(),
          defense = random(),
          additional = random() % 5,
          result = weaponWearStep(item(row.id, level, durability, additional), durability, counter, defense);
        cases.push({
          input: [row.id, level, durability, counter, defense, additional].join(" "),
          expected: [result.counter, Number(result.wear), durability - (result.wear ? 1 : 0)].join(" "),
        });
      }
      const run = spawnSync(binary, [], {
        input: [attributes.length, ...attributes, cases.length, ...cases.map((c) => c.input)].join("\n") + "\n",
        encoding: "utf8",
        timeout: 10000,
        maxBuffer: 1048576,
      });
      assert.ifError(run.error);
      assert.equal(run.status, 0, run.stderr);
      const lines = run.stdout.trim().split("\n");
      assert.equal(lines.length, cases.length);
      lines.forEach((line, i) => assert.equal(line, cases[i]!.expected, `wear${i} ${cases[i]!.input}`));
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  },
);
