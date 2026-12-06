import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { readItemDefinitions } from "../src/items/definitions.ts";
import { parseItemDrops, readItemDrops, rollItemDrops, validateItemDrops } from "../src/config/item-drops.ts";
const items = await readItemDefinitions("config/items"),
  row = (change: object = {}) => ({
    group: 14,
    index: 13,
    minLevel: 0,
    maxLevel: 0,
    skill: 0,
    luck: 0,
    add: 0,
    excellent: 0,
    minMonsterLevel: null,
    maxMonsterLevel: null,
    dropMap: null,
    exceptMap: null,
    monster: null,
    rate: 1000,
    ...change,
  }),
  monster = { definition: 3, level: 30, map: 0 },
  sequence = (...values: number[]) => {
    let i = 0;
    return () => {
      if (i >= values.length) throw Error("unexpected RNG");
      return values[i++]!;
    };
  };
test("the shipped ItemDropRate.json is the DarksTeam table and names defined items", async () => {
  const rules = validateItemDrops(await readItemDrops("config/monsters"), items);
  assert.equal(rules.length, 65);
  assert.deepEqual(
    rules[0],
    row({
      group: 0,
      index: 0,
      maxLevel: 11,
      skill: 1,
      luck: 1,
      add: 1,
      excellent: 1,
      minMonsterLevel: 0,
      maxMonsterLevel: 150,
      rate: 5,
    }),
  );
  assert.deepEqual(rules[1], row({ group: 14, index: 11, minMonsterLevel: 5, dropMap: 0, rate: 8 }));
});
test("rows are validated", () => {
  assert.throws(() => parseItemDrops({}), /item drop/i);
  for (const bad of [
    row({ group: 16 }),
    row({ minLevel: 5, maxLevel: 4 }),
    row({ excellent: 2 }),
    row({ rate: 1001 }),
    row({ dropMap: -1 }),
    row({ minMonsterLevel: 9, maxMonsterLevel: 3 }),
    row({ add: 2 }),
  ])
    assert.throws(() => parseItemDrops({ rules: [bad] }), /item drop row/i);
  assert.throws(
    () => validateItemDrops(parseItemDrops({ rules: [row({ group: 15, index: 31 })] }), items),
    /unknown item/,
  );
});
test("a row drops by its rate, map, monster and monster level filters", () => {
  const one = (change: object, m = monster, rolls = [0]) =>
    rollItemDrops(parseItemDrops({ rules: [row(change)] }), m, items, sequence(...rolls));
  assert.equal(one({}).length, 1);
  assert.equal(one({ rate: 5 }, monster, [5]).length, 0, "roll 5 of 5/1000 misses");
  assert.equal(one({ rate: 5 }, monster, [4]).length, 1);
  assert.equal(one({ rate: 0 }, monster, []).length, 0);
  assert.equal(one({ dropMap: 1 }, monster, []).length, 0);
  assert.equal(one({ exceptMap: 0 }, monster, []).length, 0);
  assert.equal(one({ monster: 4 }, monster, []).length, 0);
  assert.equal(one({ minMonsterLevel: 31 }, monster, []).length, 0);
  assert.equal(one({ maxMonsterLevel: 29 }, monster, []).length, 0);
  assert.equal(one({ monster: 3, dropMap: 0, minMonsterLevel: 30, maxMonsterLevel: 30 }).length, 1);
});
test("level, add and excellent options of a dropped item", () => {
  const [item] = rollItemDrops(
    parseItemDrops({
      rules: [row({ group: 0, index: 0, minLevel: 2, maxLevel: 5, skill: 1, luck: 1, add: 1, excellent: 63 })],
    }),
    monster,
    items,
    sequence(0, 7, 5), // chance, level 2 + 7 % 4, add 1 + 5 % 3
  )!;
  assert.equal(item!.definition, 0);
  assert.equal(item!.level, 5);
  assert.deepEqual([item!.skill, item!.luck, item!.option, item!.excellent], [1, 1, 3, 63]);
  assert.ok(item!.durability > 0 && item!.durability <= 255);
  const [random] = rollItemDrops(
    parseItemDrops({ rules: [row({ group: 0, index: 0, excellent: 1 })] }),
    monster,
    items,
    sequence(0, 0, 0, 0), // chance, then NewOptionRand with no extra option
    { min: 2, max: 2 },
  );
  assert.equal(
    random!.excellent.toString(2).replace(/0/g, "").length,
    2,
    "MU_EXCELLENT_DROP_*_OPTIONS applies to ItemDropRate rows",
  );
});
