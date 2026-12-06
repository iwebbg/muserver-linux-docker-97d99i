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
  assert.equal(m.text(231, 100), "Bonus drop: +100%", "%% is a literal percent sign");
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
test("vault refusals use the DarksTeam texts with the policy value the DataServer names", async () => {
  const { vaultCommandMessage } = await import("../src/vault-command.ts"),
    m = await readMessages();
  assert.equal(vaultCommandMessage("disabled", 0, m), "Vault command is currently disabled.");
  assert.equal(vaultCommandMessage("level", 0, m, 100), "You must be at least level 100 to use the vault command.");
  assert.equal(vaultCommandMessage("money", 0, m, 100000), "You need 100000 zen to use the vault command.");
  assert.equal(vaultCommandMessage("gm", 0, m), "Only Game Masters can use the vault command.");
  assert.equal(vaultCommandMessage("resets", 0, m, 3), "You must have at least 3 resets to use the vault command.");
  assert.equal(vaultCommandMessage("credits", 0, m, 7), "You need 7 credits to use the vault command.");
  assert.equal(vaultCommandMessage("bank_limit", 0, m), "Usage: /vault <number>.");
  assert.equal(vaultCommandMessage("selected", 4, m), "You have opened vault number 4.");
  assert.throws(() => vaultCommandMessage("level", 0, m), /limit/);
});
test("add command refusals use the DarksTeam texts, telling a reached stat limit from an exceeded one", async () => {
  const { statCommandMessage } = await import("../src/stat-command.ts"),
    m = await readMessages();
  assert.equal(statCommandMessage("disabled", m), "Add command is currently disabled.");
  assert.equal(statCommandMessage("level", m, 0, 50), "You must be at least level 50 to use the add command.");
  assert.equal(statCommandMessage("money", m, 0, 100000), "You need 100000 zen to use the add command.");
  assert.equal(statCommandMessage("gm", m), "Only Game Masters can use the add command.");
  assert.equal(statCommandMessage("amount", m), "You cannot add so much points at once.");
  assert.equal(statCommandMessage("stat_limit", m, 1, 32767, 32767), "You have reached the maximum points on Agility.");
  assert.equal(
    statCommandMessage("stat_limit", m, 2, 32767, 100),
    "You will exceed the limit of 32767 points on Vitality.",
  );
  assert.equal(statCommandMessage("added", m), "Points added successfully, relog to refresh your stats.");
});
test("pkclear refusals use the DarksTeam texts with the policy value the DataServer names", async () => {
  const { pkClearMessage } = await import("../src/pk-clear.ts"),
    m = await readMessages();
  assert.equal(pkClearMessage("disabled", m), "PKClear command is currently disabled.");
  assert.equal(pkClearMessage("level", m, 100), "You must be at least level 100 to use the pkclear command.");
  assert.equal(pkClearMessage("money", m, 300000), "You need 300000 zen to use the pkclear command.");
  assert.equal(pkClearMessage("gm", m), "Only Game Masters can use the pkclear command.");
  assert.equal(pkClearMessage("no_kills", m), "You dont have any kills.");
  assert.equal(pkClearMessage("cleared", m), "You have been successfully cleared.");
  assert.throws(() => pkClearMessage("money", m), /limit/);
});
test("reset and grandreset refusals use the DarksTeam texts and the policy value the DataServer names", async () => {
  const { resetCommandMessage } = await import("../src/reset-command.ts"),
    m = await readMessages();
  assert.equal(resetCommandMessage("disabled", m), "Reset command is currently disabled.");
  assert.equal(resetCommandMessage("level", m, false, 400), "You must be at least level 400 to reset.");
  assert.equal(resetCommandMessage("money", m, false, 5000000), "You need 5000000 zen to reset.");
  assert.equal(resetCommandMessage("reset_limit", m), "You have reached the maximum possible resets.");
  assert.equal(resetCommandMessage("equipment", m), "Please remove your equipment first.");
  assert.equal(resetCommandMessage("no_rule", m), "You cannot reset right now.");
  assert.equal(resetCommandMessage("reset", m), "You have been successfully resetted.");
  assert.equal(resetCommandMessage("item", m), "You dont have the required item to reset.");
  assert.equal(m.text(310, 2, "Jewel of Bless"), "You need 2xJewel of Bless.");
  assert.equal(resetCommandMessage("disabled", m, true), "Grand Reset command is currently disabled.");
  assert.equal(resetCommandMessage("resets", m, true, 10), "You must have at least 10 resets.");
  assert.equal(resetCommandMessage("money", m, true, 9), "You need 9 zen to make a grand reset.");
  assert.equal(resetCommandMessage("inventory", m, true), "Please empty your inventory.");
  assert.equal(resetCommandMessage("numeric_limit", m, true), "You cannot grand reset right now.");
  assert.throws(() => resetCommandMessage("level", m, true), /limit/);
});
test("the time command reads its settings, tells UTC or local time with the DarksTeam texts and takes no arguments", async () => {
  const { readTimeCommandSettings, timeCommand, timeCommandMessage } = await import("../src/time-command.ts"),
    m = await readMessages(),
    now = new Date(Date.UTC(2026, 11, 6, 9, 5, 7));
  assert.deepEqual({ ...readTimeCommandSettings({}) }, { enabled: true, type: 0, onlyForVips: false });
  assert.equal(timeCommandMessage(readTimeCommandSettings({}), m, now), "The server time is: 09:05, 06.12.26");
  assert.match(
    timeCommandMessage(readTimeCommandSettings({ MU_TIME_COMMAND_TYPE: "1" }), m, now),
    /^The local time is: \d\d:\d\d, \d\d\.\d\d\.26$/,
  );
  assert.equal(
    timeCommandMessage(readTimeCommandSettings({ MU_TIME_COMMAND_ENABLED: "0" }), m, now),
    "Time command is currently disabled.",
  );
  for (const bad of ["", "2", "on", " 1"])
    assert.throws(() => readTimeCommandSettings({ MU_TIME_COMMAND_TYPE: bad }), /MU_TIME_COMMAND_TYPE/);
  assert.deepEqual(
    ["/time", "/time x", "/timer", "/Time"].map((t) => timeCommand(t)),
    ["time", "usage", "unsupported", "unsupported"],
  );
});
