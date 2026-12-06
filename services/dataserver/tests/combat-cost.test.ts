import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readItemCatalog } from "../src/items/catalog.ts";
import { consumeCombatCost } from "../src/items/combat-cost.ts";
import { worldFixture } from "../../gameserver/tests/world-fixture.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { Characters } from "../src/characters.ts";
const catalog = await readItemCatalog(""),
  hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
function inventory(right = 143, left = 128, quantity = 2) {
  const bytes = Buffer.alloc(760, 255);
  for (const [slot, id] of [
    [0, right],
    [1, left],
  ] as const)
    if (id >= 0) {
      bytes.fill(0, slot * 10, slot * 10 + 10);
      bytes[slot * 10] = id & 255;
      bytes[slot * 10 + 2] = id === 143 || id === 135 ? quantity : 10;
      bytes[slot * 10 + 7] = id >= 256 ? 128 : 0;
      bytes[slot * 10 + 8] = 0xa5;
      bytes[slot * 10 + 9] = 0x5a;
    }
  return bytes;
}
const cost = (bytes: Buffer, ammo = true, wear: number | null = 1) => ({ ammo, wear, inventoryHash: hash(bytes) });
test("ammo and weapon wear change only the source durability bytes; last ammo clears its complete record", () => {
  const before = inventory(),
    result = consumeCombatCost(before, 32, catalog, cost(before)),
    expected = Buffer.from(before);
  expected[2] = 1;
  expected[12] = 9;
  assert.equal(result.ok, true);
  assert.equal(result.Inventory, expected.toString("hex"));
  assert.equal(before[2], 2);
  assert.deepEqual(result.changes, [
    { slot: 0, durability: 1, removed: false },
    { slot: 1, durability: 9, removed: false },
  ]);
  const last = inventory(143, 128, 1),
    cleared = consumeCombatCost(last, 32, catalog, cost(last, true, null));
  assert.equal(Buffer.from(cleared.Inventory, "hex").subarray(0, 10).toString("hex"), "ff".repeat(10));
  assert.deepEqual(Buffer.from(cleared.Inventory, "hex").subarray(10), last.subarray(10));
  assert.equal(cleared.changes[0]!.removed, true);
  const knight = inventory(0, 32),
    dual = consumeCombatCost(knight, 16, catalog, cost(knight, false, 0));
  assert.equal(dual.ok, true);
  assert.equal(Buffer.from(dual.Inventory, "hex")[2], 9);
});
test("a skill cast with an ammunition weapon spends no ammunition but still refuses a plain attack without the charge", () => {
  const bag = inventory(),
    plain = cost(bag, false, null);
  assert.equal(consumeCombatCost(bag, 32, catalog, plain).reason, "missing_ammunition_charge");
  const cast = consumeCombatCost(bag, 32, catalog, { ...plain, cast: true });
  assert.equal(cast.ok, true);
  assert.deepEqual(cast.changes, []);
  assert.equal(cast.Inventory, bag.toString("hex"));
});
test("combat costs reject stale, missing/wrong ammo, wrong wear hand, broken and unsupported effects atomically", () => {
  for (const [right, left, Class, ammo, wear, reason] of [
    [143, 128, 32, false, 1, "missing_ammunition_charge"],
    [-1, 128, 32, true, 1, "no_ammunition"],
    [135, 128, 32, true, 1, "no_ammunition"],
    [143, 145, 32, true, 1, "invalid_weapon_wear"],
    [0, 32, 16, true, 0, "not_an_ammunition_attack"],
    [0, -1, 16, false, 1, "invalid_weapon_wear"],
  ] as const) {
    const bytes = inventory(right, left);
    const result = consumeCombatCost(bytes, Class, catalog, cost(bytes, ammo, wear));
    assert.equal(result.reason, reason);
    assert.equal(result.Inventory, bytes.toString("hex"));
    assert.equal(result.changes.length, 0);
  }
  const empty = inventory(143, 128, 0);
  assert.equal(consumeCombatCost(empty, 32, catalog, cost(empty)).reason, "no_ammunition");
  const broken = inventory();
  broken[12] = 0;
  assert.equal(consumeCombatCost(broken, 32, catalog, cost(broken)).reason, "invalid_weapon_wear");
  const skill = inventory();
  skill[11]! |= 128;
  assert.notEqual(consumeCombatCost(skill, 32, catalog, cost(skill)).reason, "unsupported_equipment_effects");
  const mount = inventory();
  mount.set(
    [419, 0, 255, 0, 0, 0, 0, 0, 0, 0].map((v, i) => (i === 0 ? 419 & 255 : v)),
    80,
  );
  mount[87]! |= 128;
  assert.notEqual(
    consumeCombatCost(mount, 32, catalog, cost(mount)).reason,
    "unsupported_equipment_effects",
    "plain Dinorant",
  );
  mount[87]! |= 1;
  assert.equal(consumeCombatCost(mount, 32, catalog, cost(mount)).reason, "unsupported_equipment_effects", "excellent");
  const misplaced = inventory();
  misplaced.set([0, 0, 10, 0, 0, 0, 0, 0, 0, 0], 20);
  const refused = consumeCombatCost(misplaced, 32, catalog, cost(misplaced));
  assert.equal(refused.reason, "unsupported_equipment_effects");
  assert.equal(refused.Inventory, misplaced.toString("hex"));
  const changed = inventory();
  assert.equal(
    consumeCombatCost(changed, 32, catalog, { ...cost(changed), inventoryHash: "0".repeat(64) }).reason,
    "inventory_changed",
  );
});
test(
  "authenticated combat-cost HTTP and SQL operation is replay-safe, revision-fenced, atomic and byte-conserving",
  { timeout: 30000 },
  async () => {
    const f = await worldFixture();
    try {
      const sessions = new Sessions(f.db, f.secret),
        store = new Characters(f.db, catalog),
        owner = randomUUID(),
        connection = randomUUID(),
        login = await sessions.login({
          account: "Audio",
          password: "TestPass",
          owner,
          connection,
          ip: "127.0.0.1",
          server: "CombatCost",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "CostHero", classCode: 32 });
      const bytes = inventory(143, 128, 2);
      bytes.writeUInt32BE(42, 13);
      await f.db("Character").where("Name", "CostHero").update({ Inventory: bytes, Money: 1234 });
      const selected = await store.select({ ...lease, name: "CostHero" }),
        request = {
          ...lease,
          name: "CostHero",
          epoch: selected.epoch,
          request: randomUUID(),
          revision: 0,
          ...cost(bytes),
        },
        url = f.dataUrl + "/characters/combat-cost";
      assert.equal((await fetch(url, { method: "POST", body: JSON.stringify(request) })).status, 401);
      const post = async (input: unknown) =>
        fetch(url, {
          method: "POST",
          headers: { authorization: "Bearer " + f.secret, "content-type": "application/json" },
          body: JSON.stringify(input),
        });
      assert.equal((await post({ ...request, ammo: 1 })).status, 400);
      assert.equal((await post({ ...request, token: "bad" })).status, 403);
      const replies = await Promise.all(Array.from({ length: 8 }, () => store.combatCost(request)));
      assert.ok(replies.every((r) => r.ok && r.revision === 1 && r.Inventory === replies[0].Inventory));
      const row = () => f.db("Character").where("Name", "CostHero").first(),
        first = await row();
      assert.equal(first.Money, 1234);
      assert.deepEqual(first.Inventory, Buffer.from(replies[0].Inventory, "hex"));
      assert.equal(first.Inventory.readUInt32BE(13), 42);
      assert.equal(first.Inventory[18], 0xa5);
      assert.equal(first.Inventory[19], 0x5a);
      await assert.rejects(store.combatCost({ ...request, wear: null }), { status: 409 });
      await assert.rejects(store.combatCost({ ...request, request: randomUUID() }), { status: 409 });
      await assert.rejects(store.combatCost({ ...request, epoch: randomUUID() }), { status: 403 });
      await assert.rejects(store.combatCost({ ...request, account: "Other" }), { status: 403 });
      const response = await post(request);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), replies[0]);
      const next = { ...request, request: randomUUID(), revision: 1, inventoryHash: hash(first.Inventory) },
        beforeReceipt = await f.db
          .withSchema("mu_runtime")
          .table("session_leases")
          .where("account_id", "Audio")
          .first(),
        serials = await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial");
      await f.db.raw(
        "CREATE FUNCTION public.reject_combat_cost() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected combat cost failure'; END; $$",
      );
      await f.db.raw(
        'CREATE TRIGGER reject_combat_cost AFTER UPDATE OF "Inventory" ON "Character" FOR EACH ROW EXECUTE FUNCTION public.reject_combat_cost()',
      );
      await assert.rejects(store.combatCost(next), { code: "P0001" });
      assert.deepEqual((await row()).Inventory, first.Inventory);
      const rollback = await f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first();
      assert.equal(rollback.inventory_revision, 1);
      assert.equal(rollback.item_operation_id, beforeReceipt.item_operation_id);
      await f.db.raw('DROP TRIGGER reject_combat_cost ON "Character"');
      await f.db.raw("DROP FUNCTION public.reject_combat_cost()");
      const raced = await Promise.allSettled([
        store.combatCost(next),
        store.combatCost({ ...next, request: randomUUID() }),
      ]);
      assert.equal(raced.filter((r) => r.status === "fulfilled").length, 1);
      assert.equal((await row()).Inventory.subarray(0, 10).toString("hex"), "ff".repeat(10));
      assert.deepEqual(await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial"), serials);
      assert.equal((await row()).Money, 1234);
      const locations = await f.db.withSchema("mu_runtime").table("item_locations").where("serial", 42);
      assert.equal(locations.length, 1);
      await assert.rejects(
        store.move({ ...request, request: randomUUID(), source: 0, destination: 12, item: "8f000100" }),
        { status: 409 },
      );
    } finally {
      await f.close();
    }
  },
);
