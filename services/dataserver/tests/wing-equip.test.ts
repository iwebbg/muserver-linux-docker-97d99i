import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { readItemCatalog } from "../src/items/catalog.ts";
import { wireItem, moveInventory } from "../src/items/inventory.ts";
import { plainWingItem } from "../src/items/helper.ts";
import { testItem } from "./item-fixtures.ts";
test("wings equip into the wing slot by class and character level; options outside the supported set are refused", async () => {
  const catalog = await readItemCatalog("/home/zdev/Downloads/muserver 97d+99i/Data"),
    stats = { Class: 33, Strength: 10, Dexterity: 10, cLevel: 300 };
  const bag = (item: Buffer) => {
    const bytes = Buffer.alloc(760, 255);
    item.copy(bytes, 120);
    return bytes;
  };
  const equip = (item: Buffer, wearer = stats) => {
    const data = bag(item);
    return moveInventory(data, catalog, wearer, 12, 7, wireItem(data.subarray(120, 130)));
  };
  const fairy2 = testItem(387, 1);
  const worn = equip(fairy2);
  assert.equal(worn.ok, true, "Fairy Wings 2 on a Muse Elf of level 300");
  assert.deepEqual(Buffer.from(worn.Inventory, "hex").subarray(70, 80), fairy2, "the wing lands in slot 7");
  assert.equal(equip(fairy2, { ...stats, cLevel: 214 }).reason, "equipment_requirements", "level 215 required");
  assert.equal(equip(fairy2, { ...stats, cLevel: 215 }).ok, true);
  assert.equal(equip(fairy2, { ...stats, Class: 32 }).reason, "equipment_requirements", "second class only");
  assert.equal(equip(fairy2, { ...stats, Class: 17 }).reason, "equipment_requirements", "an elf wing, not a knight's");
  assert.equal(equip(testItem(384, 2), { ...stats, Class: 32, cLevel: 179 }).reason, "equipment_requirements");
  assert.equal(
    equip(testItem(384, 2), { ...stats, Class: 32, cLevel: 180 }).ok,
    true,
    "12/0 for an elf from level 180",
  );
  assert.equal(equip(testItem(390, 3), { ...stats, Class: 48 }).ok, true, "MG wings for a Magic Gladiator");
  assert.equal(equip(testItem(388, 4), stats).reason, "equipment_requirements", "Heaven Wings 2 are not for elves");
  assert.equal(equip(testItem(387, 5, 0, 0x20)).ok, true, "the 0x20 option selector is supported");
  for (const bit of [1, 2, 4, 8, 16])
    assert.equal(equip(testItem(387, 6, 0, bit)).reason, "equipment_requirements", `bit ${bit} is refused`);
  assert.equal(equip(testItem(384, 7, 0, 0x20)).reason, "equipment_requirements", "0x20 means nothing on 12/0");
  assert.equal(equip(testItem(387, 8, 128)).reason, "equipment_requirements", "a wing with a skill bit");
  assert.equal(equip(testItem(391, 9)).reason, "equipment_requirements", "12/7 is not a wing");
  // taking the wing off returns it to the bag
  const wearing = Buffer.alloc(760, 255);
  fairy2.copy(wearing, 70);
  const off = moveInventory(wearing, catalog, stats, 7, 12, wireItem(fairy2));
  assert.equal(off.ok, true);
  assert.deepEqual(Buffer.from(off.Inventory, "hex").subarray(120, 130), fairy2);
  const flagged = Buffer.alloc(760, 255);
  testItem(387, 10, 0, 1).copy(flagged, 70);
  assert.equal(
    moveInventory(flagged, catalog, stats, 7, 12, wireItem(flagged.subarray(70, 80))).reason,
    "unsupported_equipment_effects",
  );
  assert.equal(plainWingItem({ bytes: testItem(390, 1, 0, 0x20), metadata: { id: 390 } }), true);
  assert.equal(plainWingItem({ bytes: testItem(386, 1, 0, 0x20), metadata: { id: 386 } }), false);
});
