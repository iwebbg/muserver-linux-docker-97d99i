import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseMoveSystem, readMoveSystem } from "../src/config/move-system.ts";
test("the DarksTeam move table loads whole with its source rows", async () => {
  const table = await readMoveSystem();
  assert.equal(table.size, 24);
  assert.deepEqual(
    { ...table.get("stadium")! },
    {
      name: "stadium",
      map: 6,
      x: 62,
      y: 119,
      x2: 64,
      y2: 119,
      minLevel: 200,
      price: 5000,
      minResets: 0,
      minGrandResets: 0,
      vipOnly: 0,
    },
  );
  assert.equal(table.get("icarus2")!.price, 15000);
  assert.equal(table.get("davias4")!.minLevel, 50);
  assert.ok(Object.isFrozen(table.get("lorencia")));
  assert.deepEqual([table.get("davias2")!.y, table.get("davias2")!.y2], [27, 24], "corners keep their source order");
});
test("a malformed move table is refused", () => {
  const row = {
    name: "a",
    map: 0,
    x: 1,
    y: 1,
    x2: 2,
    y2: 2,
    minLevel: 1,
    price: 0,
    minResets: 0,
    minGrandResets: 0,
    vipOnly: 0,
  };
  assert.equal(parseMoveSystem({ destinations: [row] }).size, 1);
  for (const bad of [
    {},
    { destinations: [{ ...row, name: "A" }] },
    { destinations: [row, row] },
    { destinations: [{ ...row, map: 17 }] },
    { destinations: [{ ...row, y2: 256 }] },
    { destinations: [{ ...row, price: -1 }] },
    { destinations: [{ ...row, minLevel: 0 }] },
    { destinations: [{ ...row, vipOnly: 2 }] },
    { destinations: [{ ...row, name: undefined }] },
  ])
    assert.throws(() => parseMoveSystem(bad), /Invalid/);
});
test("the move command parses names, applies the riding/wing rules, picks a walkable cell and words its refusals", async () => {
  const { moveCommand, moveRefusal, moveCell, moveChargeMessage } = await import("../src/move-command.ts"),
    { readMessages } = await import("../src/config/messages.ts"),
    table = await readMoveSystem(),
    m = await readMessages();
  assert.equal(moveCommand("/move Noria", "/move", table).kind, "move");
  assert.equal(moveCommand("/move", "/move", table).kind, "usage");
  assert.equal(moveCommand("/move nowhere", "/move", table).kind, "usage");
  assert.equal(moveCommand("/move noria extra", "/move", table).kind, "usage");
  assert.equal(moveCommand("/moves", "/move", table).kind, "unsupported");
  const bag = (items: Record<number, number>) => {
    const b = Buffer.alloc(760, 255);
    for (const [slot, id] of Object.entries(items))
      b.set([id & 255, 0, 20, 0, 0, 0, 0, (id >> 1) & 128, 17, 29], Number(slot) * 10);
    return b.toString("hex");
  };
  assert.equal(moveRefusal(bag({}), 0), 0);
  assert.equal(moveRefusal(bag({ 8: 13 * 32 + 3 }), 7), 197, "Dinorant to Atlans");
  assert.equal(moveRefusal(bag({}), 10), 198, "Icarus needs wings or a Dinorant");
  assert.equal(moveRefusal(bag({ 8: 13 * 32 + 2, 7: 12 * 32 + 1 }), 10), 200, "Uniria to Icarus has its own text");
  assert.equal(moveRefusal(bag({ 7: 12 * 32 + 1 }), 10), 0, "wings pass");
  assert.equal(moveRefusal(bag({ 8: 13 * 32 + 3 }), 10), 0, "a Dinorant passes");
  assert.equal(moveRefusal(bag({ 8: 13 * 32 + 2, 7: 12 * 32 }), 10), 197, "Uniria is refused");
  assert.equal(moveRefusal(bag({ 9: 13 * 32 + 10 }), 0), 199, "a transformation ring");
  const rect = { map: 2, x: 23, y: 27, x2: 27, y2: 24 };
  assert.deepEqual(
    moveCell(
      rect,
      () => true,
      () => 0,
    ),
    { x: 23, y: 24 },
  );
  assert.deepEqual(
    moveCell(
      rect,
      (_, x, y) => x === 26 && y === 25,
      () => 0,
    ),
    { x: 26, y: 25 },
    "falls back to a scan",
  );
  assert.equal(
    moveCell(
      rect,
      () => false,
      () => 0,
    ),
    null,
  );
  assert.equal(moveChargeMessage("level", m, 200), "You must be at least level 200 to use the move command.");
  assert.equal(moveChargeMessage("money", m, 5000), "You need 5000 zen to use the move command.");
  assert.equal(moveChargeMessage("resets", m, 2), "You must have at least 2 resets to move there.");
  assert.equal(moveChargeMessage("grand_resets", m, 1), "You must have at least 1 grand resets to move there.");
  assert.equal(moveChargeMessage("vip", m, null), "Only VIP players can warp there using move command.");
});
