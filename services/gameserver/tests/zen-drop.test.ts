import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseZenDrops, readZenDrops, rollZenDrops } from "../src/config/zen-drops.ts";
const row = (extra: object = {}) => ({
  minZen: 1000,
  maxZen: 2000,
  dropMap: null,
  exceptMap: null,
  monster: null,
  minLevel: null,
  maxLevel: null,
  rate: 500,
  ...extra,
});
const draws =
  (...values: number[]) =>
  () =>
    values.shift() ?? 0;
test("the shipped table keeps the DarksTeam row and rows validate", async () => {
  const shipped = await readZenDrops();
  assert.deepEqual(
    shipped.map((r) => [r.minZen, r.maxZen, r.dropMap, r.monster, r.rate]),
    [[5000000, 10000000, 10, 77, 10]],
  );
  for (const bad of [
    row({ minZen: 0 }),
    row({ minZen: 3000 }),
    row({ rate: 1001 }),
    row({ dropMap: 256 }),
    row({ minLevel: 9, maxLevel: 8 }),
    row({ monster: -1 }),
    "x",
  ])
    assert.throws(() => parseZenDrops({ rules: [bad] }), /zen drop/);
  assert.throws(() => parseZenDrops({}), /zen drop/);
});
test("rows filter by map, monster and level and roll rate/1000 with a uniform amount", () => {
  const monster = { definition: 77, level: 60, map: 10 };
  const rules = parseZenDrops({ rules: [row({ dropMap: 10, monster: 77, minLevel: 50, maxLevel: 70 })] });
  assert.deepEqual(rollZenDrops(rules, monster, draws(499, 1234)), [1000 + (1234 % 1001)]);
  assert.deepEqual(rollZenDrops(rules, monster, draws(500, 5)), [], "rate is out of 1000");
  for (const other of [{ map: 9 }, { definition: 76 }, { level: 49 }, { level: 71 }])
    assert.deepEqual(rollZenDrops(rules, { ...monster, ...other }, draws(0, 0)), []);
  assert.deepEqual(rollZenDrops(parseZenDrops({ rules: [row({ exceptMap: 10 })] }), monster, draws(0, 0)), []);
  assert.deepEqual(rollZenDrops(parseZenDrops({ rules: [row({ rate: 0 })] }), monster, draws(0, 0)), []);
  const two = parseZenDrops({ rules: [row({ minZen: 7, maxZen: 7 }), row({ minZen: 9, maxZen: 9 })] });
  assert.deepEqual(rollZenDrops(two, monster, draws(0, 0)), [7, 9], "independent rows; a fixed amount takes no draw");
});
