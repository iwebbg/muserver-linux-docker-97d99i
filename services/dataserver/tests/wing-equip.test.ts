import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { worldFixture } from "../../gameserver/tests/world-fixture.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { Characters } from "../src/characters.ts";
import { wingBonus } from "../src/items/wing-bonus.ts";
import { usePotion, potionLife, potionMana } from "../src/items/potion.ts";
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
  for (const bit of [1, 2, 4, 0x23])
    assert.equal(equip(testItem(387, 6, 0, bit)).ok, true, `second-generation bit ${bit} is supported`);
  for (const bit of [8, 16])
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
  testItem(387, 10, 0, 8).copy(flagged, 70);
  assert.equal(
    moveInventory(flagged, catalog, stats, 7, 12, wireItem(flagged.subarray(70, 80))).reason,
    "unsupported_equipment_effects",
  );
  assert.equal(plainWingItem({ bytes: testItem(390, 1, 0, 0x20), metadata: { id: 390 } }), true);
  assert.equal(plainWingItem({ bytes: testItem(386, 1, 0, 0x20), metadata: { id: 386 } }), false);
});

test(
  "a worn wing's max life/mana bits add 50 + 5 * level, and the move clamps Life/Mana when the cap falls",
  { timeout: 30000 },
  async () => {
    assert.deepEqual(
      wingBonus(
        testItem(387, 1, 2 << 3, 3).length === 10
          ? Buffer.concat([Buffer.alloc(70, 255), testItem(387, 1, 2 << 3, 3), Buffer.alloc(680, 255)])
          : Buffer.alloc(0),
      ),
      { life: 60, mana: 60 },
    );
    {
      const catalog = await readItemCatalog("/home/zdev/Downloads/muserver 97d+99i/Data"),
        winged = Buffer.alloc(760, 255);
      testItem(387, 5, 0, 3).copy(winged, 70);
      const potions = (id: number) => {
        const bytes = Buffer.from(winged);
        testItem(id, 0).copy(bytes, 120);
        bytes[123] = bytes[124] = bytes[125] = bytes[126] = 0;
        bytes[122] = 3;
        bytes[127] = id >= 256 ? 128 : 0;
        return bytes;
      };
      const hero = { Class: 33, Life: 50, Mana: 10, MaxLife: 100, MaxMana: 100, cLevel: 300 };
      const life = usePotion(potions(448), hero, catalog, 12),
        mana = usePotion(potions(452), hero, catalog, 12),
        value = (id: number) => catalog.definitions.get(id)!.value;
      assert.equal(life.ok, true);
      assert.equal(life.fillLife, potionLife(150, 300, 448, value(448)), "the life potion fills against 100 + 50");
      assert.equal(mana.ok, true);
      assert.equal(mana.Mana, potionMana(10, 150, 300, 452, value(452)), "the mana potion caps at 100 + 50");
    }
    const none = Buffer.alloc(760, 255);
    assert.deepEqual(wingBonus(none), { life: 0, mana: 0 });
    const f = await worldFixture();
    try {
      const store = new Characters(f.db, await readItemCatalog("/home/zdev/Downloads/muserver 97d+99i/Data")),
        sessions = new Sessions(f.db, f.secret),
        owner = randomUUID(),
        connection = randomUUID(),
        login = await sessions.login({
          account: "Audio",
          password: "TestPass",
          owner,
          connection,
          ip: "127.0.0.1",
          server: "Wing",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "WingElf", classCode: 32 });
      const wing = testItem(387, 77, 2 << 3, 3),
        inventory = Buffer.alloc(760, 255);
      wing.copy(inventory, 120);
      await f
        .db("Character")
        .where("Name", "WingElf")
        .update({ Class: 33, cLevel: 300, Life: 100, MaxLife: 100, Mana: 80, MaxMana: 80, Inventory: inventory });
      const selected = await store.select({ ...lease, name: "WingElf" }),
        row = () => f.db("Character").where("Name", "WingElf").first();
      const move = (source: number, destination: number, revision: number) =>
        store.move({
          ...lease,
          name: "WingElf",
          epoch: selected.epoch,
          request: randomUUID(),
          revision,
          source,
          destination,
          item: wireItem(
            Buffer.from((source === 12 ? inventory : worn).subarray(source * 10, source * 10 + 10)),
          ).toString("hex"),
        });
      const worn = Buffer.alloc(760, 255);
      wing.copy(worn, 70);
      const equipped = await move(12, 7, 0);
      assert.equal(equipped.ok, true);
      assert.deepEqual([equipped.Life, equipped.Mana], [100, 80], "the cap rose: nothing to clamp");
      await f.db("Character").where("Name", "WingElf").update({ Life: 150, Mana: 130 });
      const removed = await move(7, 12, 1);
      assert.equal(removed.ok, true);
      assert.deepEqual([removed.Life, removed.Mana], [100, 80], "Life/Mana fall to the plain maximum");
      assert.deepEqual([(await row()).Life, (await row()).Mana], [100, 80], "durably");
    } finally {
      await f.close();
    }
  },
);
