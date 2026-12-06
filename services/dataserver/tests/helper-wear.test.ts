import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { readItemCatalog } from "../src/items/catalog.ts";
import { wireItem, moveInventory } from "../src/items/inventory.ts";
test("a plain Guardian Angel, Satan, Unilia or Dinorant moves between the bag and the helper slot only", async () => {
  const catalog = await readItemCatalog("/home/zdev/Downloads/muserver 97d+99i/Data"),
    wearer = { Class: 16, Strength: 1000, Dexterity: 1000 },
    move = (data: Buffer, source: number, dest: number) =>
      moveInventory(data, catalog, wearer, source, dest, wireItem(data.subarray(source * 10, source * 10 + 10)));
  for (const id of [416, 417, 418, 419]) {
    const bytes = Buffer.alloc(760, 255);
    bytes.set([id & 255, 0, 255, 0, 0, 0, 0, 128, 0, 0], 120);
    const worn = move(bytes, 12, 8);
    assert.equal(worn.ok, true, String(id));
    const inventory = Buffer.from(worn.Inventory, "hex");
    assert.equal(inventory[80], id & 255);
    assert.deepEqual(inventory.subarray(120, 130), Buffer.alloc(10, 255));
    assert.equal(move(bytes, 12, 7).ok, false, "pets fit only the helper slot");
    assert.equal(move(bytes, 12, 9).ok, false);
    assert.equal(move(bytes, 12, 0).ok, false);
    const back = move(inventory, 8, 20);
    assert.equal(back.ok, true, "unequip");
    assert.deepEqual(Buffer.from(back.Inventory, "hex").subarray(20 * 10, 20 * 10 + 10), bytes.subarray(120, 130));
    for (const [offset, mask] of [
      [121, 3],
      [121, 4],
      [127, 1],
      [127, 64],
    ] as const) {
      const bad = Buffer.from(bytes);
      bad[offset]! |= mask;
      assert.equal(move(bad, 12, 8).ok, false, `option bit ${offset}/${mask}`);
    }
  }
  const sword = Buffer.alloc(760, 255);
  sword.set([0, 0, 20, 0, 0, 0, 0, 0, 0, 0], 120);
  assert.equal(move(sword, 12, 8).ok, false, "weapons never fit the helper slot");
});
