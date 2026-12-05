import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readItemCatalog } from "../src/items/catalog.ts";
import { equipmentPrice } from "../src/items/equipment-price.ts";
import { ammoPrice, commerce, shopStock, MAX_ZEN } from "../src/items/commerce.ts";
import { testItem } from "./item-fixtures.ts";
import { worldFixture, source } from "../../gameserver/tests/world-fixture.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { Characters } from "../src/characters.ts";
const root = "/home/zdev/Downloads/muserver 97d+99i/Data";
test("source ammo quantity prices, sale wear and Windows display differences", async () => {
  const catalog = await readItemCatalog(root),
    { readInventoryMetadata } = await source("/apps/desktop/inventory-assets.ts"),
    { itemPrice } = await source("/packages/game/src/item-price.ts"),
    original = await readInventoryMetadata("/home/zdev/Downloads/DarksTeam 97d99i Client");
  let differences = 0;
  for (const id of [135, 143]) {
    const metadata = catalog.definitions.get(id)!,
      peer = original.find((m: any) => m.definition === id);
    for (let quantity = 1; quantity <= 255; quantity++) {
      const price = ammoPrice(metadata, 0, 0, quantity)!;
      const gold = Math.trunc(((id === 143 ? 70 : 100) * quantity) / 255),
        baseSale = Math.trunc(gold / 3),
        expectedSale = baseSale - Math.trunc(baseSale * 0.6 * Math.fround(1 - Math.fround(quantity / 255)));
      assert.equal(price.sell, expectedSale);
      assert.equal(
        price.buy,
        itemPrice({ definition: id, level: 0, flags: 0, options: 0, durability: quantity }, peer, "buy"),
      );
      const displayed = itemPrice(
        { definition: id, level: 0, flags: 0, options: 0, durability: quantity },
        peer,
        "sell",
      );
      assert.ok(price.sell <= displayed);
      if (price.sell !== displayed) differences++;
    }
    for (const [flags, options, quantity] of [
      [8, 0, 255],
      [128, 0, 255],
      [4, 0, 255],
      [0, 1, 255],
      [0, 128, 255],
      [0, 0, 0],
      [0, 0, 256],
      [0, 0, 1.5],
    ])
      assert.equal(ammoPrice(metadata, flags!, options!, quantity!), null);
    assert.equal(ammoPrice({ ...metadata, serial: true }, 0, 0, 255), null);
    assert.equal(ammoPrice({ ...metadata, durability: 254 }, 0, 0, 255), null);
    assert.equal(ammoPrice({ ...metadata, price: 1000 }, 0, 0, 255), null);
  }
  assert.ok(differences > 0);
  assert.deepEqual(ammoPrice(catalog.definitions.get(143)!, 0, 0, 127), { buy: 34, sell: 8 });
  assert.deepEqual(ammoPrice(catalog.definitions.get(143)!, 0, 0, 255), { buy: 70, sell: 23 });
  assert.deepEqual(ammoPrice(catalog.definitions.get(135)!, 0, 0, 255), { buy: 100, sell: 33 });
});
test("Craftsman stock retains anchors, ammo buys never auto-merge and sales preserve unrelated bytes", async () => {
  const catalog = await readItemCatalog(root),
    stock = shopStock(catalog, 9);
  assert.equal(stock.length, 17);
  const { readInventoryMetadata } = await source("/apps/desktop/inventory-assets.ts"),
    { itemPrice } = await source("/packages/game/src/item-price.ts"),
    original = await readInventoryMetadata("/home/zdev/Downloads/DarksTeam 97d99i Client");
  for (const row of stock) {
    const id = row.bytes[0]! | ((row.bytes[7]! & 128) << 1),
      metadata = catalog.definitions.get(id)!,
      price =
        ammoPrice(metadata, row.bytes[1]!, row.bytes[7]!, row.bytes[2]!) ??
        equipmentPrice(metadata, row.bytes[1]!, row.bytes[7]!, row.bytes[2]!)!;
    for (const mode of ["buy", "sell"] as const)
      assert.equal(
        price[mode],
        itemPrice(
          {
            definition: id,
            level: (row.bytes[1]! >> 3) & 15,
            flags: row.bytes[1]!,
            options: row.bytes[7]!,
            durability: row.bytes[2]!,
          },
          original.find((m: any) => m.definition === id),
          mode,
        ),
        `stock ${id} ${mode}`,
      );
  }

  for (const id of [135, 143]) {
    const row = stock.find((s) => s.bytes[0] === id)!;
    assert.ok(row);
    assert.equal(row.bytes[2], 255);
    const before = Buffer.alloc(760, 255),
      old = testItem(id, 0);
    old[2] = 1;
    old.copy(before, 120);
    const bought = commerce(before, 1000, catalog, 9, "buy", row.slot),
      after = Buffer.from(bought.Inventory, "hex");
    assert.equal(bought.ok, true);
    assert.equal(bought.slot, 13);
    assert.equal(bought.quantityUpdate, null);
    assert.deepEqual(after.subarray(120, 130), old);
    assert.equal(after[132], 255);
    assert.equal(after.readUInt32BE(133), 0);
    const sold = commerce(after, bought.Money, catalog, 9, "sell", 13);
    assert.equal(sold.Money, 1000 - row.buy + (id === 143 ? 23 : 33));
    assert.equal(sold.Inventory, before.toString("hex"));
    assert.equal(commerce(after, MAX_ZEN, catalog, 5, "sell", 13).Money, MAX_ZEN);
    assert.equal(commerce(before, row.buy - 1, catalog, 9, "buy", row.slot).reason, "insufficient_money");
    const full = Buffer.alloc(760, 255);
    for (let slot = 12; slot < 76; slot++) old.copy(full, slot * 10);
    assert.equal(commerce(full, 1000, catalog, 9, "buy", row.slot).reason, "inventory_full");
    const changed = Buffer.from(after);
    changed[131] = 8;
    assert.equal(commerce(changed, 1000, catalog, 9, "sell", 13).reason, "unsupported_price");
  }
});
for (const definition of [135, 143])
  test(`ammo${definition} money/item/replay rollback and revision races`, async () => {
    const f = await worldFixture();
    try {
      const catalog = await readItemCatalog(root),
        store = new Characters(f.db, catalog),
        sessions = new Sessions(f.db, f.secret),
        owner = randomUUID(),
        connection = randomUUID(),
        login = await sessions.login({
          account: "Audio",
          password: "TestPass",
          owner,
          connection,
          ip: "127.0.0.1",
          server: "Ammo",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "AmmoHero", classCode: 0 });
      const selected = await store.select({ ...lease, name: "AmmoHero" }),
        stock = shopStock(catalog, 9).find((s) => s.bytes[0] === definition)!;
      await f.db("Character").where("Name", "AmmoHero").update({ Money: 1000 });
      const request = {
          ...lease,
          name: "AmmoHero",
          epoch: selected.epoch,
          request: randomUUID(),
          revision: 0,
          shop: 9,
          kind: "buy" as const,
          slot: stock.slot,
        },
        row = () => f.db("Character").where("Name", "AmmoHero").first(),
        state = () => f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first();
      const copies = await Promise.all(Array.from({ length: 8 }, () => store.commerce(request)));
      assert.ok(copies.every((r) => r.ok && r.revision === 1 && r.Money === 1000 - stock.buy));
      const before = await row();
      await assert.rejects(store.commerce({ ...request, request: randomUUID() }), { status: 409 });
      const sale = { ...request, request: randomUUID(), revision: 1, kind: "sell" as const, slot: 12 };
      await f.db.raw(
        "CREATE FUNCTION public.reject_ammo() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected'; END; $$",
      );
      await f.db.raw(
        'CREATE TRIGGER reject_ammo AFTER UPDATE OF "Inventory" ON "Character" FOR EACH ROW EXECUTE FUNCTION public.reject_ammo()',
      );
      await assert.rejects(store.commerce(sale), { code: "P0001" });
      assert.deepEqual((await row()).Inventory, before.Inventory);
      assert.equal((await row()).Money, before.Money);
      assert.equal((await state()).item_operation_id, request.request);
      await f.db.raw('DROP TRIGGER reject_ammo ON "Character"');
      await f.db.raw("DROP FUNCTION public.reject_ammo()");
      const race = await Promise.allSettled([sale, { ...sale, request: randomUUID() }].map((r) => store.commerce(r)));
      assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
      assert.deepEqual((await row()).Inventory, Buffer.alloc(760, 255));
      assert.equal((await row()).Money, before.Money + (definition === 143 ? 23 : 33));
      assert.equal((await state()).inventory_revision, 2);
      assert.equal((await f.db.withSchema("mu_runtime").table("item_serials").count("* as n"))[0]!.n, "0");
    } finally {
      await f.close();
    }
  });
