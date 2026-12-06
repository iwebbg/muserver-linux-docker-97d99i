import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { worldFixture, source } from "../../gameserver/tests/world-fixture.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { Characters } from "../src/characters.ts";
import { readItemCatalog } from "../src/items/catalog.ts";
import { commerce, potionPrice, shopStock, MAX_ZEN } from "../src/items/commerce.ts";
import { testInventory, testItem } from "./item-fixtures.ts";
const root = "/home/zdev/Downloads/muserver 97d+99i/Data";
test("source-derived potion prices match Windows resource-backed display, stock anchors and inventory conservation", async () => {
  const catalog = await readItemCatalog(root),
    { readInventoryMetadata } = await source("/apps/desktop/inventory-assets.ts"),
    { itemPrice } = await source("/packages/game/src/item-price.ts"),
    metadata = await readInventoryMetadata("/home/zdev/Downloads/DarksTeam 97d99i Client");
  for (const id of [448, 449, 450, 451, 452, 453, 454, 456])
    for (const quantity of [1, 3, 20, 255]) {
      const p = potionPrice(catalog.definitions.get(id)!, 0, 128, quantity)!;
      for (const mode of ["buy", "sell"] as const)
        assert.equal(
          p[mode],
          itemPrice(
            { definition: id, level: 0, flags: 0, options: 128, durability: quantity },
            metadata.find((m: any) => m.definition === id),
            mode,
          ),
        );
    }
  assert.deepEqual(potionPrice(catalog.definitions.get(449)!, 0, 128, 1), { buy: 83, sell: 27 });
  assert.deepEqual(potionPrice(catalog.definitions.get(449)!, 0, 128, 3), { buy: 240, sell: 83 });
  const stock = shopStock(catalog, 5);
  assert.equal(stock.length, 18);
  assert.deepEqual(
    stock.slice(0, 14).map((i) => i.slot),
    Array.from({ length: 14 }, (_, i) => i),
  );
  assert.equal(stock[7]!.bytes[2], 20);
  const initial = testInventory(),
    buy = commerce(initial, 1000, catalog, 5, "buy", 0);
  assert.equal(buy.ok, true);
  assert.equal(buy.slot, 13, "Skull Staff covers12/20/28; first available potion cell is13");
  assert.equal(buy.Money, 917);
  const next = Buffer.from(buy.Inventory, "hex");
  assert.deepEqual(next.subarray(120, 130), initial.subarray(120, 130));
  assert.deepEqual(next.subarray(140), initial.subarray(140));
  assert.deepEqual(next.subarray(160), initial.subarray(160));
  const sold = commerce(next, buy.Money, catalog, 5, "sell", 13);
  assert.equal(sold.Money, 944);
  assert.equal(sold.Inventory, initial.toString("hex"));
  assert.equal(commerce(initial, 82, catalog, 5, "buy", 0).reason, "insufficient_money");
  assert.equal(commerce(initial, 1000, catalog, 5, "buy", 119).reason, "unsupported_stock");
  const inactive = Buffer.from(initial);
  testItem(494, 0x01020304).copy(inactive, 600);
  assert.equal(
    commerce(inactive, 1000, catalog, 5, "sell", 60).reason,
    "unsupported_price",
    "Mass Teleport Scroll is inactive",
  );
  assert.equal(commerce(initial, 1000, catalog, 5, "sell", 0).ok, false);
  const full = Buffer.alloc(760, 255);
  for (let slot = 12; slot < 76; slot++) testItem(449, 0).copy(full, slot * 10);
  const refused = commerce(full, 1000, catalog, 5, "buy", 0);
  assert.equal(refused.reason, "inventory_full");
  assert.equal(refused.Money, 1000);
  assert.equal(refused.Inventory, full.toString("hex"));
  assert.equal(commerce(full, MAX_ZEN, catalog, 5, "sell", 12).Money, MAX_ZEN);
  assert.equal(potionPrice(catalog.definitions.get(449)!, 8, 128, 1), null);
  assert.equal(potionPrice(catalog.definitions.get(449)!, 0, 129, 1), null);
  assert.equal(potionPrice(catalog.definitions.get(449)!, 0, 128, 0), null);
});
test(
  "PostgreSQL atomically commits money/items, replay receipts, revision races and rollback",
  { timeout: 20000 },
  async () => {
    const f = await worldFixture();
    try {
      const catalog = await readItemCatalog(root),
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
        server: "CommerceFixture",
      });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "ShopHero", classCode: 0 });
      const selected = await store.select({ ...lease, name: "ShopHero" }),
        base = { ...lease, name: "ShopHero", epoch: selected.epoch };
      await f.db("Character").where("Name", "ShopHero").update({ Money: 1000 });
      const row = () => f.db("Character").where("Name", "ShopHero").first(),
        state = () => f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first();
      const request = { ...base, request: randomUUID(), revision: 0, shop: 5, kind: "buy" as const, slot: 0 };
      const replies = await Promise.all(Array.from({ length: 8 }, () => store.commerce(request)));
      assert.ok(replies.every((r) => r.ok && r.revision === 1 && r.Money === 917 && r.slot === 12));
      assert.equal((await row()).Money, 917);
      assert.equal((await state()).inventory_revision, 1);
      await assert.rejects(store.commerce({ ...request, kind: "sell", slot: 12 }), { status: 409 });
      await assert.rejects(store.commerce({ ...request, request: randomUUID() }), { status: 409 });
      await assert.rejects(store.commerce({ ...request, epoch: randomUUID() }), { status: 403 });
      await assert.rejects(
        store.move({ ...base, request: request.request, revision: 0, source: 12, destination: 13, item: "c1000180" }),
        { status: 409 },
      );
      const before = await row();
      await f.db.raw(
        "CREATE FUNCTION public.reject_commerce() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected commerce failure'; END; $$",
      );
      await f.db.raw(
        'CREATE TRIGGER reject_commerce AFTER UPDATE OF "Inventory" ON "Character" FOR EACH ROW EXECUTE FUNCTION public.reject_commerce()',
      );
      const sale = { ...request, request: randomUUID(), revision: 1, kind: "sell" as const, slot: 12 };
      await assert.rejects(store.commerce(sale), { code: "P0001" });
      assert.equal((await row()).Money, before.Money);
      assert.deepEqual((await row()).Inventory, before.Inventory);
      assert.equal((await state()).inventory_revision, 1);
      assert.equal((await state()).item_operation_id, request.request);
      await f.db.raw('DROP TRIGGER reject_commerce ON "Character"');
      await f.db.raw("DROP FUNCTION public.reject_commerce()");
      const races = await Promise.allSettled(
        [sale, { ...request, revision: 1, request: randomUUID() }].map((r) => store.commerce(r)),
      );
      assert.equal(races.filter((r) => r.status === "fulfilled").length, 1);
      assert.equal((await state()).inventory_revision, 2);
      // Position snapshots cannot overwrite money or items.
      const saved = await row();
      await store.save({ ...base, revision: 1, x: 182, y: 128, map: 0, direction: 0 });
      assert.equal((await row()).Money, saved.Money);
      assert.deepEqual((await row()).Inventory, saved.Inventory);
      await store.leave(base);
      const again = await store.select({ ...lease, name: "ShopHero" });
      await assert.rejects(store.commerce({ ...request, revision: 0 }), { status: 403 });
      assert.notEqual(again.epoch, base.epoch);
    } finally {
      await f.close();
    }
  },
);

test("whole-batch shop merges choose the first fitting plain bag stack and preserve every other byte", async () => {
  const catalog = await readItemCatalog(root);
  function inventory(rows: [number, number, number, number?][]) {
    const bytes = Buffer.alloc(760, 255);
    for (const [slot, id, quantity, flags = 0] of rows) {
      const item = testItem(id, 0, flags);
      item[2] = quantity;
      item.copy(bytes, slot * 10);
    }
    return bytes;
  }
  const bytes = inventory([
      [12, 449, 3],
      [13, 449, 2],
      [14, 449, 1],
      [15, 450, 1],
    ]),
    merged = commerce(bytes, 1000, catalog, 5, "buy", 0),
    expected = Buffer.from(bytes);
  expected[132] = 3;
  assert.equal(merged.ok, true);
  assert.equal(merged.slot, 255, "Native32/FF means no NEW item, even on a committed merge");
  assert.deepEqual(merged.quantityUpdate, { slot: 13, quantity: 3 });
  assert.equal(merged.Money, 917);
  assert.equal(merged.Inventory, expected.toString("hex"));
  const full = inventory(Array.from({ length: 64 }, (_, i) => [i + 12, 449, i === 38 ? 2 : 3]));
  const fullMerge = commerce(full, 1000, catalog, 5, "buy", 0);
  assert.equal(fullMerge.ok, true);
  assert.deepEqual(fullMerge.quantityUpdate, { slot: 50, quantity: 3 });
  const tooPoor = commerce(full, 82, catalog, 5, "buy", 0);
  assert.equal(tooPoor.ok, false);
  assert.equal(tooPoor.Inventory, full.toString("hex"));
  assert.equal(tooPoor.Money, 82);
  const nowFull = Buffer.from(fullMerge.Inventory, "hex"),
    noSpace = commerce(nowFull, 1000, catalog, 5, "buy", 0);
  assert.equal(noSpace.reason, "inventory_full");
  assert.equal(noSpace.Inventory, nowFull.toString("hex"));
  assert.equal(noSpace.Money, 1000);
  const partial = inventory([
      [12, 456, 2],
      [13, 456, 1],
    ]),
    batch = commerce(partial, 1000, catalog, 5, "buy", 13);
  assert.equal(batch.ok, true);
  assert.equal(batch.slot, 14);
  assert.equal(batch.quantityUpdate, null, "Cannot split3 across spare capacity1+2");
  const placed = Buffer.from(batch.Inventory, "hex");
  assert.deepEqual(placed.subarray(120, 140), partial.subarray(120, 140));
  assert.equal(placed[142], 3);
  const fragmented = inventory(Array.from({ length: 64 }, (_, i) => [i + 12, 456, i === 0 ? 2 : i === 1 ? 1 : 3]));
  const cannotSplit = commerce(fragmented, 1000, catalog, 5, "buy", 13);
  assert.equal(cannotSplit.reason, "inventory_full");
  assert.equal(cannotSplit.Inventory, fragmented.toString("hex"));
  assert.equal(cannotSplit.Money, 1000);
  const custom = commerce(bytes, 10000, catalog, 5, "buy", 7);
  assert.equal(custom.ok, true);
  assert.equal(custom.quantityUpdate, null);
  assert.equal(Buffer.from(custom.Inventory, "hex")[custom.slot * 10 + 2], 20);
  const altered = inventory([[12, 449, 1, 8]]),
    safe = commerce(altered, 1000, catalog, 5, "buy", 0);
  assert.equal(safe.slot, 13, "Unverified upgraded potions are never merged or normalized");
  assert.deepEqual(Buffer.from(safe.Inventory, "hex").subarray(120, 130), altered.subarray(120, 130));
});
test(
  "merged purchases replay exactly once, fence competing revisions and roll back quantity with money",
  { timeout: 15000 },
  async () => {
    const f = await worldFixture();
    try {
      const catalog = await readItemCatalog(root),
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
        server: "MergeFixture",
      });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "MergeHero", classCode: 0 });
      const selected = await store.select({ ...lease, name: "MergeHero" }),
        bytes = Buffer.alloc(760, 255),
        potion = testItem(449, 0);
      potion[2] = 1;
      potion.copy(bytes, 120);
      await f.db("Character").where("Name", "MergeHero").update({ Money: 1000, Inventory: bytes });
      const input = {
          ...lease,
          name: "MergeHero",
          epoch: selected.epoch,
          request: randomUUID(),
          revision: 0,
          shop: 5,
          kind: "buy" as const,
          slot: 0,
        },
        row = () => f.db("Character").where("Name", "MergeHero").first();
      const replies = await Promise.all(Array.from({ length: 8 }, () => store.commerce(input)));
      assert.ok(
        replies.every(
          (r) => r.ok && r.slot === 255 && r.revision === 1 && r.quantityUpdate.quantity === 2 && r.Money === 917,
        ),
      );
      assert.equal((await row()).Inventory[122], 2);
      const before = await row();
      await f.db.raw(
        "CREATE FUNCTION public.reject_merge() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected merge failure'; END; $$",
      );
      await f.db.raw(
        'CREATE TRIGGER reject_merge AFTER UPDATE OF "Inventory" ON "Character" FOR EACH ROW EXECUTE FUNCTION public.reject_merge()',
      );
      const next = { ...input, request: randomUUID(), revision: 1 };
      await assert.rejects(store.commerce(next), { code: "P0001" });
      assert.deepEqual((await row()).Inventory, before.Inventory);
      assert.equal((await row()).Money, 917);
      await f.db.raw('DROP TRIGGER reject_merge ON "Character"');
      await f.db.raw("DROP FUNCTION public.reject_merge()");
      const race = await Promise.allSettled([next, { ...next, request: randomUUID() }].map((r) => store.commerce(r)));
      assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
      assert.equal((await row()).Inventory[122], 3);
      assert.equal((await row()).Money, 834);
      await assert.rejects(store.commerce(input), { status: 409 });
    } finally {
      await f.close();
    }
  },
);
