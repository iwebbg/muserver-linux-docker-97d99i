import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { partyExperience } from "../src/monster-experience.ts";
const member = (level: number, heroClass = 0, map = 0) => ({ level, heroClass, map });
test("party experience follows gObjExpParty percent, level scaling and integer order", () => {
  const two = partyExperience([member(100), member(50, 16)], 100, 60, 1, () => 0);
  assert.deepEqual(two, { money: 980, experiences: [784, 392] });
  const set = partyExperience([member(100), member(100, 16), member(100, 32)], 100, 100, 1, () => 0);
  assert.deepEqual(set.experiences, [1953, 1953, 1953], "wizard + knight + elf set bonus (200%)");
  const plain = partyExperience([member(100), member(100), member(100)], 100, 100, 1, () => 0);
  assert.deepEqual(plain.experiences, [1465, 1465, 1465], "150% without the set");
  assert.equal(partyExperience([member(100)], 100, 100, 1, () => 0).experiences[0], 3650, "alone: single formula");
  assert.equal(partyExperience([member(100, 0, 12)], 100, 100, 1, () => 0).experiences[0], 2190, "maps 11-16: 60%");
  assert.equal(partyExperience([member(100), member(100)], 100, 100, 2, () => 0).money, 5860, "rate scales money");
});
test("party experience draws one random number and refuses unsupported input", () => {
  let draws = 0;
  partyExperience([member(10), member(10)], 10, 30, 1, () => (draws++, 7));
  assert.equal(draws, 1);
  assert.throws(() => partyExperience([], 1, 1, 1), /Unsupported/);
  assert.throws(() => partyExperience(Array(6).fill(member(1)), 1, 1, 1), /Unsupported/);
  assert.throws(() => partyExperience([member(0)], 1, 1, 1), /Unsupported/);
  assert.throws(() => partyExperience([member(1)], 1, 1, 1, () => 40000), /random/);
});
test("party experience percents come from the operator policy", () => {
  const percents = { plain: [100, 100, 100, 100], set: [100, 100, 100, 500] };
  const plain = partyExperience([member(100), member(100), member(100)], 100, 100, 1, () => 0, percents);
  assert.deepEqual(plain.experiences, [976, 976, 976], "100% instead of 150%");
  const set = partyExperience(
    [member(100), member(100, 16), member(100, 32), member(100), member(100)],
    100,
    100,
    1,
    () => 0,
    percents,
  );
  assert.deepEqual(
    set.experiences,
    [2930, 2930, 2930, 2930, 2930],
    "five-member set uses the SET table (500%: each member gets the whole share)",
  );
});
