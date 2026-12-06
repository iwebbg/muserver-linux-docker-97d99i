import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { PartyBook, partyLevelGapOk, maxPartyMembers } from "../src/party.ts";
const member = (name: string) => ({ name });
test("a party fills slots in order, refuses duplicates, strangers' parties and a sixth member", () => {
  const book = new PartyBook<{ name: string }>(),
    [a, b, c, d, e, f] = ["a", "b", "c", "d", "e", "f"].map(member) as [
      { name: string },
      { name: string },
      { name: string },
      { name: string },
      { name: string },
      { name: string },
    ],
    party = book.create(a)!;
  assert.equal(book.create(a), null, "one party per member");
  assert.deepEqual(book.add(party, b), { ok: true, slot: 1 });
  assert.deepEqual(book.add(party, b), { ok: false, reason: "duplicate" });
  for (const m of [c, d, e]) assert.equal(book.add(party, m).ok, true);
  assert.equal(maxPartyMembers, 5);
  assert.deepEqual(book.add(party, f), { ok: false, reason: "full" });
  const other = book.create(f)!;
  assert.deepEqual(book.add(other, b), { ok: false, reason: "in_party" });
  assert.equal(book.slotOf(d), 3);
  assert.equal(book.isLeader(a), true);
  assert.equal(book.isLeader(b), false);
  assert.deepEqual(book.members(party), [a, b, c, d, e]);
});
test("removing a member frees its slot, the leader or the second-to-last member ends the party", () => {
  const book = new PartyBook<{ name: string }>(),
    [a, b, c, d] = ["a", "b", "c", "d"].map(member) as [
      { name: string },
      { name: string },
      { name: string },
      { name: string },
    ],
    party = book.create(a)!;
  for (const m of [b, c, d]) book.add(party, m);
  assert.deepEqual(book.remove(party, 2), { removed: [c], disbanded: false });
  assert.equal(book.partyOf(c), undefined);
  assert.deepEqual(book.add(party, c), { ok: true, slot: 2 }, "the freed slot is reused first");
  assert.deepEqual(book.remove(party, 0).disbanded, true, "removing the leader dissolves it");
  assert.equal(book.size, 0);
  for (const m of [a, b, c, d]) assert.equal(book.partyOf(m), undefined);
  const pair = book.create(a)!;
  book.add(pair, b);
  const left = book.leave(b);
  assert.equal(left.disbanded, true, "two members: either leaving ends it");
  assert.deepEqual(
    left.removed.sort((x, y) => x.name.localeCompare(y.name)),
    [a, b],
  );
  assert.deepEqual(book.leave(a), { removed: [], disbanded: false, party: null });
  assert.deepEqual(book.remove(pair, 0), { removed: [], disbanded: false }, "a dead party accepts nothing");
  assert.deepEqual(book.remove(party, 9), { removed: [], disbanded: false });
});
test("the level gap gate uses live levels of the whole party (130 either way)", () => {
  assert.equal(partyLevelGapOk([100], 230), true);
  assert.equal(partyLevelGapOk([100], 231), false);
  assert.equal(partyLevelGapOk([200, 150], 70), true, "200 - 70 = 130");
  assert.equal(partyLevelGapOk([200, 150], 69), false);
  assert.equal(partyLevelGapOk([10, 140], 141), false, "the lowest member counts too");
  assert.equal(partyLevelGapOk([], 10), false);
  assert.equal(partyLevelGapOk([0], 10), false);
});
