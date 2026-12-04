import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { worldFixture } from "../../gameserver/tests/world-fixture.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { Characters } from "../src/characters.ts";
import { readItemCatalog } from "../src/items/catalog.ts";
import { wireItem, storedInventory, moveInventory } from "../src/items/inventory.ts";
import { testInventory, testItem } from "./item-fixtures.ts";
test("item conservation, rectangles, class/stat/two-hand restrictions and unsupported effect refusals", async () => {
  const catalog = await readItemCatalog("/home/zdev/Downloads/muserver 97d+99i/Data"),
    bytes = testInventory(),
    stats = { Class: 0, Strength: 1000, Dexterity: 1000 };
  const move = (data: Buffer, source: number, dest: number, wearer = stats) =>
    moveInventory(data, catalog, wearer, source, dest, wireItem(data.subarray(source * 10, source * 10 + 10)));
  assert.equal(move(bytes, 12, 20).ok, true, "The moved item may overlap its own former footprint");
  assert.equal(move(bytes, 12, 16).reason, "occupied_destination");
  assert.equal(move(bytes, 12, 75).reason, "grid_bounds");
  const moved = move(bytes, 12, 13);
  assert.equal(moved.ok, true);
  const next = Buffer.from(moved.Inventory, "hex");
  assert.deepEqual(next.subarray(130, 140), bytes.subarray(120, 130));
  assert.deepEqual(next.subarray(120, 130), Buffer.alloc(10, 255));
  assert.equal(
    move(next, 16, 21).reason,
    "occupied_destination",
    "Covered cells have no item anchor but remain occupied",
  );
  assert.equal(move(bytes, 12, 0, { ...stats, Strength: 18 }).reason, "equipment_requirements");
  assert.equal(move(bytes, 12, 0, { ...stats, Class: 16 }).reason, "equipment_requirements");
  assert.equal(move(bytes, 12, 2).reason, "equipment_requirements");
  assert.equal(move(bytes, 12, 0, { ...stats, Strength: 25 }).ok, false);
  assert.equal(move(bytes, 12, 0, { ...stats, Strength: 26 }).ok, true);
  const additional = Buffer.from(bytes);
  additional[121] = 1;
  assert.equal(move(additional, 12, 0, { ...stats, Strength: 29 }).ok, false);
  assert.equal(move(additional, 12, 0, { ...stats, Strength: 30 }).ok, true);
  assert.equal(move(bytes, 12, 0).ok, true);
  assert.equal(move(bytes, 44, 2).ok, true);
  const two = Buffer.alloc(760, 255);
  testItem(161, 1).copy(two, 120);
  testItem(192, 2).copy(two, 10);
  assert.equal(move(two, 12, 0).reason, "equipment_requirements");
  const skill = Buffer.from(bytes);
  skill[121] = 128;
  assert.equal(move(skill, 12, 0).reason, "equipment_requirements");
  assert.equal(move(skill, 12, 13).ok, true);
  const excellent = Buffer.from(bytes);
  excellent[127]! |= 1;
  assert.equal(move(excellent, 12, 0).reason, "equipment_requirements");
  assert.equal(move(excellent, 12, 13).ok, true);
  const duplicate = Buffer.from(bytes);
  testItem(0, 0x11223344).copy(duplicate, 180);
  assert.equal(move(duplicate, 12, 13).reason, "invalid_inventory");
  const wing = Buffer.alloc(760, 255);
  testItem(389, 3).copy(wing, 120);
  assert.equal(move(wing, 12, 15).reason, "unresolved_client_footprint");
  assert.deepEqual(
    storedInventory(next, catalog)
      .map((i) => i.bytes.toString("hex"))
      .sort(),
    storedInventory(bytes, catalog)
      .map((i) => i.bytes.toString("hex"))
      .sort(),
  );
});
test(
  "durable moves are atomic, idempotent and fenced by selection/revision on PostgreSQL",
  { timeout: 15000 },
  async () => {
    const f = await worldFixture();
    try {
      const catalog = await readItemCatalog("/home/zdev/Downloads/muserver 97d+99i/Data"),
        store = new Characters(f.db, catalog),
        sessions = new Sessions(f.db, f.secret),
        owner = randomUUID(),
        connection = randomUUID();
      const login = await sessions.login({
        account: "Audio",
        password: "TestPass",
        owner,
        connection,
        ip: "127.0.0.1",
        server: "ItemsTest",
      });
      assert.equal(login.result, 1);
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "ItemHero", classCode: 0 });
      const selection = await store.select({ ...lease, name: "ItemHero" }),
        base = { ...lease, name: "ItemHero", epoch: selection.epoch },
        initial = testInventory();
      await f.db("Character").where("Name", "ItemHero").update({ Inventory: initial, Strength: 1000, Dexterity: 1000 });
      const row = () => f.db("Character").where("Name", "ItemHero").first(),
        state = () => f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first();
      const request = {
        ...base,
        request: randomUUID(),
        revision: 0,
        source: 12,
        destination: 13,
        item: wireItem(initial.subarray(120, 130)).toString("hex"),
      };
      const duplicates = await Promise.all(Array.from({ length: 8 }, () => store.move(request)));
      assert.ok(duplicates.every((r) => r.ok && r.revision === 1));
      assert.equal((await state()).inventory_revision, 1);
      assert.deepEqual((await row()).Inventory.subarray(130, 140), initial.subarray(120, 130));
      await assert.rejects(store.move({ ...request, destination: 14 }), { status: 409 });
      const competing = await Promise.allSettled(
        [14, 15].map((destination) =>
          store.move({ ...request, request: randomUUID(), revision: 1, source: 13, destination }),
        ),
      );
      assert.equal(competing.filter((r) => r.status === "fulfilled").length, 1);
      assert.equal((await state()).inventory_revision, 2);
      const before = (await row()).Inventory,
        current = storedInventory(before, catalog).find((i) => i.definition === 160)!;
      const next = {
        ...base,
        request: randomUUID(),
        revision: 2,
        source: current.slot,
        destination: 12,
        item: wireItem(current.bytes).toString("hex"),
      };
      await assert.rejects(store.move({ ...next, epoch: randomUUID() }), { status: 403 });
      await f.db.raw(
        `CREATE FUNCTION public.reject_item_change() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected inventory write failure'; END; $$`,
      );
      await f.db.raw(
        `CREATE TRIGGER reject_item_change AFTER UPDATE OF "Inventory" ON "Character" FOR EACH ROW EXECUTE FUNCTION public.reject_item_change()`,
      );
      await assert.rejects(store.move(next), { code: "P0001" });
      assert.deepEqual((await row()).Inventory, before);
      assert.equal((await state()).inventory_revision, 2);
      await f.db.raw('DROP TRIGGER reject_item_change ON "Character"');
      await f.db.raw("DROP FUNCTION public.reject_item_change()");
      const after = await store.move(next);
      assert.equal(after.ok, true);
      assert.equal(after.revision, 3);
      assert.equal((await state()).inventory_revision, 3);
      await sessions.login({
        account: "Audio",
        password: "TestPass",
        owner,
        connection,
        ip: "127.0.0.1",
        server: "ItemsTest",
      });
      assert.equal((await state()).inventory_revision, 3, "Same-owner auth retry must retain inventory generation");
      const item = (await row()).Inventory.subarray(120, 130);
      const equip = await store.move({
        ...base,
        request: randomUUID(),
        revision: 3,
        source: 12,
        destination: 0,
        item: wireItem(item).toString("hex"),
      });
      assert.equal(equip.ok, true);
      assert.deepEqual((await row()).Inventory.subarray(0, 10), initial.subarray(120, 130));
      assert.equal(storedInventory((await row()).Inventory, catalog).length, 3);
      assert.deepEqual(
        storedInventory((await row()).Inventory, catalog)
          .map((i) => i.bytes.toString("hex"))
          .sort(),
        storedInventory(initial, catalog)
          .map((i) => i.bytes.toString("hex"))
          .sort(),
      );
    } finally {
      await f.close();
    }
  },
);
