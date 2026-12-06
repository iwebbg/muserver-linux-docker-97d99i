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
