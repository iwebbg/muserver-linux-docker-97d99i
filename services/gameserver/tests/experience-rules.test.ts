import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { readExperienceRules, parseExperienceRules } from "../src/config/experience.ts";
const at = (level: number, resets: number, map = 0, x = 10, y = 10) => ({ level, resets, map, x, y });
test("the shipped tables match the DarksTeam defaults and the rules pick the first matching row", async () => {
  const rules = await readExperienceRules();
  assert.equal(rules.mapBonuses.length, 12);
  assert.equal(rules.dynamicEnabled, false);
  assert.equal(rules.baseRate(400, at(100, 0)), 400, "disabled keeps the rate");
  assert.equal(rules.mapBonus(at(100, 0)), 0);
  const on = parseExperienceRules(
    { rules: [{ map: 2, x1: 10, y1: 20, x2: 30, y2: 40, bonusExp: 25 }] },
    {
      enabled: 1,
      rules: [
        { minLevel: 1, maxLevel: 350, minResets: 0, maxResets: 10, experience: 80 },
        { minLevel: 1, maxLevel: 350, minResets: 31, maxResets: null, experience: 50 },
        { minLevel: null, maxLevel: null, minResets: null, maxResets: null, experience: 5 },
      ],
    },
  );
  assert.equal(on.baseRate(400, at(350, 10)), 80);
  assert.equal(on.baseRate(400, at(351, 10)), 5, "falls to the open row");
  assert.equal(on.baseRate(400, at(1, 999)), 50, "-1 is no check");
  assert.equal(on.baseRate(400, at(1, 11)), 5);
  assert.equal(on.mapBonus(at(1, 0, 2, 10, 20)), 25, "corners are inside");
  assert.equal(on.mapBonus(at(1, 0, 2, 30, 40)), 25);
  assert.equal(on.mapBonus(at(1, 0, 2, 31, 40)), 0);
  assert.equal(on.mapBonus(at(1, 0, 3, 10, 20)), 0);
  const ok = { enabled: 0, rules: [] };
  for (const bad of [
    { rules: [{ map: 0, x1: 5, y1: 0, x2: 4, y2: 0, bonusExp: 0 }] },
    { rules: [{ map: 0, x1: 0, y1: 0, x2: 256, y2: 0, bonusExp: 0 }] },
    { rules: [{ map: 0, x1: 0, y1: 0, x2: 0, y2: 0, bonusExp: -1 }] },
    {},
  ])
    assert.throws(() => parseExperienceRules(bad, ok), /experience system/i);
  for (const bad of [
    { enabled: 2, rules: [] },
    { enabled: 1, rules: [{ minLevel: 5, maxLevel: 4, minResets: null, maxResets: null, experience: 1 }] },
    { enabled: 1, rules: [{ minLevel: 1, maxLevel: 4, minResets: 0, maxResets: null, experience: -1 }] },
  ])
    assert.throws(() => parseExperienceRules({ rules: [] }, bad), /dynamic experience/i);
});
