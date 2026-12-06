import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseMessages, readMessages } from "../src/config/messages.ts";
test("the DarksTeam message table loads whole and fills its placeholders in order", async () => {
  const m = await readMessages();
  assert.equal(m.text(1), "Post command is currently disabled.");
  assert.equal(m.text(116, 100), "You must be at least level 100 to use the vault command.");
  assert.equal(m.text(81, 9, 5, 1, 2, 26), "The server time is: 09:05, 01.02.26");
  assert.equal(m.text(42, "Someone"), "Someone is offline or doesnt exist.");
  assert.equal(m.text(199), "You cannot move while transformed.");
  assert.throws(() => m.text(1000), /Unknown/);
  assert.throws(() => m.text(116), /Bad message/, "a missing argument");
  assert.throws(() => m.text(1, 5), /Bad message/, "an extra argument");
  assert.throws(() => m.text(116, "x"), /Bad message/, "the wrong kind");
});
test("a malformed table is refused", () => {
  for (const bad of [
    {},
    { messages: [] },
    {
      messages: [
        { id: 1, text: "ok" },
        { id: 1, text: "dup" },
      ],
    },
    { messages: [{ id: 0, text: "ok" }] },
    { messages: [{ id: 1, text: "é" }] },
    { messages: [{ id: 1, text: "x".repeat(121) }] },
  ])
    assert.throws(() => parseMessages(bad), /Invalid/);
});
