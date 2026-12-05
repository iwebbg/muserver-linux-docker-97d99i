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

test(
  "durable repair batches share revision/receipt: races, stale calls, SQL rollback and no serial allocation",
  { timeout: 20000 },
  async () => {
    const { worldFixture } = await import("../../gameserver/tests/world-fixture.ts"),
      { Sessions } = await import("../../authserver/src/sessions.ts"),
      { Characters } = await import("../src/characters.ts"),
      { randomUUID } = await import("node:crypto"),
      f = await worldFixture();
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
          server: "Repair",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "RepairHero", classCode: 0 });
      const inventory = Buffer.alloc(760, 255);
      inventory.set([0, 0, 1, 0, 0, 0, 42, 0, 17, 18], 120);
      inventory.set([0, 0, 0, 0, 0, 0, 43, 0, 19, 20], 130);
      await f.db("Character").where("Name", "RepairHero").update({ Inventory: inventory, Money: 1000, cLevel: 50 });
      const selection = await store.select({ ...lease, name: "RepairHero" }),
        request = {
          ...lease,
          name: "RepairHero",
          epoch: selection.epoch,
          request: randomUUID(),
          revision: 0,
          slot: 12,
          mode: 0,
        },
        replies = await Promise.all(Array.from({ length: 8 }, () => store.repair(request)));
      assert.ok(
        replies.every((r) => r.ok && r.revision === 1 && r.Money === 930 && r.Inventory === replies[0].Inventory),
      );
      await assert.rejects(store.repair({ ...request, slot: 13 }), { status: 409 });
      await assert.rejects(store.commerce({ ...request, kind: "sell", shop: 0 }), { status: 409 });
      await assert.rejects(store.repair({ ...request, request: randomUUID(), slot: 13 }), { status: 409 });
      await assert.rejects(store.repair({ ...request, epoch: randomUUID() }), { status: 403 });
      await assert.rejects(store.repair({ ...request, account: "Other" }), { status: 403 });
      const row = () => f.db("Character").where("Name", "RepairHero").first(),
        before = await row(),
        next = { ...request, request: randomUUID(), revision: 1, slot: 255 };
      await f.db.raw(
        "CREATE FUNCTION public.reject_repair() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected repair failure'; END; $$",
      );
      await f.db.raw(
        'CREATE TRIGGER reject_repair AFTER UPDATE OF "Inventory" ON "Character" FOR EACH ROW EXECUTE FUNCTION public.reject_repair()',
      );
      await assert.rejects(store.repair(next), { code: "P0001" });
      assert.deepEqual((await row()).Inventory, before.Inventory);
      assert.equal((await row()).Money, before.Money);
      assert.equal(
        (await f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first())
          .inventory_revision,
        1,
      );
      assert.equal(
        (await f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first())
          .item_operation_id,
        request.request,
      );
      await f.db.raw('DROP TRIGGER reject_repair ON "Character"');
      await f.db.raw("DROP FUNCTION public.reject_repair()");
      const concurrent = await Promise.allSettled([
        store.repair(next),
        store.repair({ ...next, request: randomUUID() }),
      ]);
      assert.equal(concurrent.filter((r) => r.status === "fulfilled").length, 1);
      assert.equal((await row()).Money, 900);
      assert.equal((await f.db.withSchema("mu_runtime").table("item_serials").count("* as n"))[0]!.n, "2");
      const locked = await store.repair({ ...next, request: randomUUID(), revision: 2, mode: 1 });
      assert.equal(locked.ok, false, "Full equipment does not charge again");
      await f.db("Character").where("Name", "RepairHero").update({ cLevel: 49 });
      assert.equal(
        (await store.repair({ ...next, request: randomUUID(), revision: 2, mode: 1 })).reason,
        "repair_level",
      );
    } finally {
      await f.close();
    }
  },
);
