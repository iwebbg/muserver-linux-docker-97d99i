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
import { armorWearSlot, armorWearStep } from "../src/combat-wear.ts";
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
test("armor selection draws one of seven positions without rerolling empty hands", () => {
  const p = profile(0, 192);
  for (let n = 0; n < 32768; n++)
    assert.equal(
      armorWearSlot(p, () => n),
      n % 7 === 1 ? 1 : null,
    );
  assert.throws(() => armorWearSlot(p, () => 32768), /random/);
});
test("armor counters preserve strict69, broken items and WORD wrap", () => {
  const row = definitions.get(192)!,
    gear = item(192),
    divisor = row.defense * 5;
  assert.deepEqual(armorWearStep(gear, row, 50, 69, divisor - 1), { counter: 69, wear: false });
  assert.deepEqual(armorWearStep(gear, row, 50, 69, divisor), { counter: 0, wear: true });
  assert.deepEqual(armorWearStep(gear, row, 0, 69, divisor), { counter: 69, wear: false });
  assert.deepEqual(armorWearStep(gear, row, 50, 65535, divisor), { counter: 0, wear: false });
  assert.deepEqual(armorWearStep({ ...gear, level: 11 }, { ...row, defense: 0 }, 50, 69, 10000), {
    counter: 69,
    wear: false,
  });
  assert.throws(() => armorWearStep(gear, row, 256, 0, 1));
  assert.throws(() => armorWearStep(gear, row, 50, 65536, 1));
});
test(
  "armor/shield wear counter and durability match actual compiled CItem functions across1000 cases",
  { timeout: 30000 },
  async () => {
    const temp = await mkdtemp(join(tmpdir(), "mu-armor-wear-"));
    try {
      const { binary, attributeFields } = await buildCombatReference(temp, "armor"),
        pool = [...definitions.values()].filter((r) => r.group >= 6 && r.group <= 11);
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
          result = armorWearStep(item(row.id, level, durability, additional), row, durability, counter, defense);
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
