import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { readItemCatalog } from "../src/items/catalog.ts";
import { repairPrice, repairInventory } from "../src/items/repair.ts";
import { equipmentDurability } from "../src/items/equipment-price.ts";
const root = "/home/zdev/Downloads/muserver 97d+99i/Data";
test("source repair prices, level gate, positive remainder and byte conservation", async () => {
  const catalog = await readItemCatalog(root),
    kris = catalog.definitions.get(0)!,
    maximum = equipmentDurability(kris, 0)!;
  // Kris: buy240, third80, repair3*sqrt(80)*sqrt(sqrt(80))*wear+1.
  assert.equal(repairPrice(kris, 0, 0, maximum, 0), 0);
  assert.equal(repairPrice(kris, 0, 0, 1, 0), 70);
  assert.equal(repairPrice(kris, 0, 0, 1, 1), 80);
  assert.equal(repairPrice(kris, 0, 0, 0, 0), 30);
  assert.equal(repairPrice(kris, 0, 0, maximum + 1, 0), null);
  assert.equal(repairPrice(catalog.definitions.get(143)!, 0, 0, 1, 0), null);
  const cost = repairPrice(kris, 0, 0, 1, 0)!;
  const bytes = Buffer.alloc(760, 255);
  bytes.set([0, 0, 1, 0, 0, 0, 42, 0, 17, 18], 120);
  assert.equal(repairInventory(bytes, 100000, catalog, 49, 12, 1).reason, "repair_level");
  assert.equal(repairInventory(bytes, cost, catalog, 1, 12, 0).ok, false);
  const repaired = repairInventory(bytes, cost + 1, catalog, 1, 12, 0);
  assert.equal(repaired.Money, 1);
  assert.deepEqual(repaired.repairs, [{ slot: 12, durability: maximum, money: 1 }]);
  const expected = Buffer.from(bytes);
  expected[122] = maximum;
  assert.equal(repaired.Inventory, expected.toString("hex"));
  const batch = Buffer.from(bytes);
  batch.set([0, 0, 1, 0, 0, 0, 43, 0, 19, 20], 130);
  const partial = repairInventory(batch, cost + 1, catalog, 50, 255, 0);
  assert.equal(partial.repairs.length, 1);
  assert.equal(Buffer.from(partial.Inventory, "hex")[132], 1);
  assert.equal(repairInventory(Buffer.from(repaired.Inventory, "hex"), 100000, catalog, 1, 12, 0).ok, false);
});
