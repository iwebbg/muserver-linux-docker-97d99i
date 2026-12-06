import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readItemCatalog } from "../src/items/catalog.ts";
import { receiveDamage } from "../src/items/received-damage.ts";
import { worldFixture } from "../../gameserver/tests/world-fixture.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { Characters } from "../src/characters.ts";
const catalog = await readItemCatalog(""),
  hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex"),
  hero = { Class: 16, Life: 110.5, CtlCode: 0 };
function inventory(slot = 1, id = 192, durability = 2) {
  const bytes = Buffer.alloc(760, 255),
    at = slot * 10;
  bytes.fill(0, at, at + 10);
  bytes[at] = id & 255;
  bytes[at + 2] = durability;
  bytes[at + 7] = id >= 256 ? 128 : 0;
  bytes[at + 8] = 0xa5;
  bytes[at + 9] = 0x5a;
  return bytes;
}
const injury = (bytes: Buffer, wear: number | null = 1) => ({
  life: hero.Life,
  damage: 20,
  wear,
  inventoryHash: hash(bytes),
});
test("a worn wing (12/0..6) is accepted beside the damaged shield; other 12/x items and wing options refuse", () => {
  const worn = (wing: number, tweak?: (b: Buffer) => void) => {
    const bytes = inventory(1, 192, 2);
    bytes.fill(0, 70, 80);
    bytes[70] = wing & 255;
    bytes[72] = 200;
    bytes[77] = wing >= 256 ? 128 : 0;
    tweak?.(bytes);
    return bytes;
  };
  for (const id of [384, 385, 386, 387, 390]) {
    const bytes = worn(id),
      result = receiveDamage(bytes, hero, catalog, injury(bytes));
    assert.equal(result.ok, true, `${id}`);
    assert.deepEqual(
      Buffer.from(result.Inventory, "hex").subarray(70, 80),
      bytes.subarray(70, 80),
      "the wing never wears",
    );
  }
  for (const [label, bytes] of [
    ["not a wing", worn(391)],
    ["second generation excellent life bit", worn(387, (b) => (b[77]! |= 1))],
    ["excellent bits", worn(384, (b) => (b[77]! |= 1))],
    ["skill bit", worn(384, (b) => (b[71]! |= 128))],
  ] as const)
    assert.equal(receiveDamage(bytes, hero, catalog, injury(bytes)).reason, "unsupported_equipment_effects", label);
  const wrongSlot = inventory(1, 192, 2);
  wrongSlot.fill(0, 60, 70);
  wrongSlot[60] = 384 & 255;
  wrongSlot[67] = 128;
  assert.equal(receiveDamage(wrongSlot, hero, catalog, injury(wrongSlot)).ok, false, "a wing outside slot 7 refuses");
});
test("received damage subtracts float32 HP and changes only one shield/armor durability byte", () => {
  for (const [slot, id] of [
    [0, 192],
    [1, 192],
    [2, 224],
    [3, 256],
    [4, 288],
    [5, 320],
    [6, 352],
  ]) {
    const bytes = inventory(slot, id),
      result = receiveDamage(bytes, hero, catalog, injury(bytes, slot)),
      expected = Buffer.from(bytes);
    expected[slot! * 10 + 2] = 1;
    assert.equal(result.ok, true);
    assert.equal(result.Life, 90.5);
    assert.equal(result.damage, 20);
    assert.equal(result.Inventory, expected.toString("hex"));
    assert.equal(bytes[slot! * 10 + 2], 2);
    assert.deepEqual(result.changes, [{ slot, durability: 1 }]);
  }
  const bytes = inventory(1, 192, 1),
    lethal = receiveDamage(bytes, hero, catalog, { ...injury(bytes), damage: 1000 });
  assert.equal(lethal.Life, 0);
  assert.equal(Buffer.from(lethal.Inventory, "hex")[12], 0);
  assert.notEqual(Buffer.from(lethal.Inventory, "hex").subarray(10, 20).toString("hex"), "ff".repeat(10));
  const fractional = receiveDamage(bytes, { ...hero, Life: 0.1 }, catalog, {
    ...injury(bytes, null),
    life: 0.1,
    damage: 1,
  });
  assert.equal(fractional.Life, 0);
  assert.equal(fractional.Inventory, bytes.toString("hex"));
  const rounded = receiveDamage(bytes, { ...hero, Life: 16777216 }, catalog, {
    ...injury(bytes, null),
    life: 16777216,
    damage: 1,
  });
  assert.equal(rounded.Life, 16777215);
});
test("received damage refuses stale HP/inventory, GM, dead and unsupported equipment without partial mutation", () => {
  const bytes = inventory();
  for (const [h, input, reason] of [
    [{ ...hero, Class: 99 }, injury(bytes), "unsupported_class"],
    [{ ...hero, CtlCode: 8 }, injury(bytes), "gm_immune"],
    [hero, { ...injury(bytes), inventoryHash: "0".repeat(64) }, "inventory_changed"],
    [hero, { ...injury(bytes), life: 100 }, "health_changed"],
    [{ ...hero, Life: 0 }, { ...injury(bytes), life: 0 }, "already_dead"],
    [hero, { ...injury(bytes), wear: 0 }, "invalid_armor_wear"],
  ] as const) {
    const result = receiveDamage(bytes, h, catalog, input);
    assert.equal(result.reason, reason);
    assert.equal(result.Life, h.Life);
    assert.equal(result.damage, 0);
    assert.equal(result.Inventory, bytes.toString("hex"));
    assert.deepEqual(result.changes, []);
  }
  for (const [bad, wear] of [
    [inventory(0, 0), 0],
    [inventory(1, 192, 0), 1],
  ] as const)
    assert.equal(receiveDamage(bad, hero, catalog, injury(bad, wear)).reason, "invalid_armor_wear");
  for (const [offset, mask] of [
    [11, 96],
    [17, 1],
  ] as const) {
    const bad = inventory();
    bad[offset]! |= mask;
    assert.equal(receiveDamage(bad, hero, catalog, injury(bad)).reason, "unsupported_equipment_effects");
  }
  const skilled = inventory();
  skilled[11]! |= 128; // the skill bit only grants a skill
  assert.notEqual(receiveDamage(skilled, hero, catalog, injury(skilled)).reason, "unsupported_equipment_effects");
  const mount = inventory();
  mount.set([419 & 255, 0, 255, 0, 0, 0, 0, 128, 0, 0], 80);
  assert.notEqual(receiveDamage(mount, hero, catalog, injury(mount)).reason, "unsupported_equipment_effects");
  mount[87]! |= 1;
  assert.equal(receiveDamage(mount, hero, catalog, injury(mount)).reason, "unsupported_equipment_effects");
  const bad = inventory(2, 0);
  assert.equal(receiveDamage(bad, hero, catalog, injury(bad, null)).reason, "unsupported_equipment_effects");
  const unknown = inventory(1, 510);
  assert.equal(receiveDamage(unknown, hero, catalog, injury(unknown)).reason, "invalid_inventory");
});
test(
  "received-damage HTTP persists HP and armor atomically with replay, rollback, revision and serial fences",
  { timeout: 30000 },
  async () => {
    const f = await worldFixture({ dropFirstReceivedDamageReply: true });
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
          server: "Injury",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "ArmorHero", classCode: 16 });
      const bytes = inventory();
      bytes.writeUInt32BE(42, 13);
      await f.db("Character").where("Name", "ArmorHero").update({ Inventory: bytes, Life: hero.Life, Money: 1234 });
      const selected = await store.select({ ...lease, name: "ArmorHero" }),
        request = {
          ...lease,
          name: "ArmorHero",
          epoch: selected.epoch,
          request: randomUUID(),
          revision: 0,
          ...injury(bytes),
        },
        url = f.dataUrl + "/characters/received-damage";
      const post = (input: unknown) =>
        fetch(url, {
          method: "POST",
          headers: { authorization: "Bearer " + f.secret, "content-type": "application/json" },
          body: JSON.stringify(input),
        });
      assert.equal((await fetch(url, { method: "POST", body: JSON.stringify(request) })).status, 401);
      for (const invalid of [
        { damage: 0 },
        { damage: -1 },
        { damage: 1.5 },
        { damage: 2147483648 },
        { life: 0 },
        { life: "110.5" },
        { wear: 7 },
        { wear: -1 },
        { wear: "1" },
        { wear: undefined },
        { mana: -1 },
        { mana: "5" },
        { mana: 2147483648 },
        { revision: -1 },
        { inventoryHash: "bad" },
        { request: "bad" },
      ])
        assert.equal((await post({ ...request, ...invalid })).status, 400);
      assert.equal((await post({ ...request, token: "bad" })).status, 403);
      assert.equal((await post({ ...request, epoch: randomUUID() })).status, 403);
      await assert.rejects(post(request)); // committed upstream response deliberately lost
      const response = await post(request);
      assert.equal(response.status, 200);
      const committed = await response.json();
      assert.equal(committed.ok, true);
      assert.equal(committed.Life, 90.5);
      assert.equal(committed.revision, 1);
      const replies = await Promise.all(Array.from({ length: 8 }, () => store.receivedDamage(request)));
      for (const reply of replies) assert.deepEqual(reply, committed);
      const row = () => f.db("Character").where("Name", "ArmorHero").first(),
        first = await row();
      assert.equal(first.Life, 90.5);
      assert.equal(first.Inventory[12], 1);
      assert.equal(first.Money, 1234);
      assert.deepEqual(first.Inventory, Buffer.from(committed.Inventory, "hex"));
      for (const change of [{ damage: 21 }, { wear: null }, { request: randomUUID() }])
        await assert.rejects(store.receivedDamage({ ...request, ...change }), { status: 409 });
      await assert.rejects(store.combatCost({ ...request, ammo: false, wear: 0 }), { status: 409 });
      const next = {
          ...request,
          request: randomUUID(),
          revision: 1,
          life: first.Life,
          inventoryHash: hash(first.Inventory),
          mana: 7, // a Mana Shield absorption commits with the HP loss
        },
        receipt = () => f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first(),
        beforeReceipt = await receipt(),
        serials = await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial"),
        locations = await f.db.withSchema("mu_runtime").table("item_locations").orderBy("serial");
      await f.db.raw(
        "CREATE FUNCTION public.reject_injury() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected injury failure'; END; $$",
      );
      await f.db.raw(
        'CREATE TRIGGER reject_injury AFTER UPDATE OF "Life" ON "Character" FOR EACH ROW EXECUTE FUNCTION public.reject_injury()',
      );
      await assert.rejects(store.receivedDamage(next), { code: "P0001" });
      assert.deepEqual(await row(), first);
      assert.deepEqual(await receipt(), beforeReceipt);
      await f.db.raw('DROP TRIGGER reject_injury ON "Character"');

      const raced = await Promise.allSettled([
        store.receivedDamage(next),
        store.receivedDamage({ ...next, request: randomUUID() }),
      ]);
      assert.equal(raced.filter((r) => r.status === "fulfilled").length, 1);
      const second = await row();
      assert.equal(second.Life, 70.5);
      assert.equal(second.Mana, 7);
      assert.equal(second.Inventory[12], 0);
      assert.equal(second.Money, 1234);
      assert.deepEqual(await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial"), serials);
      assert.deepEqual(await f.db.withSchema("mu_runtime").table("item_locations").orderBy("serial"), locations);
      // HP-only hits do not write inventory; GM refusals preserve both and replay safely.
      await f.db("Character").where("Name", "ArmorHero").update({ CtlCode: 8 });
      const third = {
        ...next,
        request: randomUUID(),
        revision: 2,
        life: second.Life,
        inventoryHash: hash(second.Inventory),
        wear: null,
      };
      const refused = await store.receivedDamage(third);
      assert.equal(refused.reason, "gm_immune");
      assert.equal(refused.revision, 2);
      assert.deepEqual(await store.receivedDamage(third), refused);
      await f.db("Character").where("Name", "ArmorHero").update({ CtlCode: 0 });
      await f.db.raw(
        'CREATE TRIGGER reject_inventory_write BEFORE UPDATE OF "Inventory" ON "Character" FOR EACH ROW EXECUTE FUNCTION public.reject_injury()',
      );
      const ground = await store.groundClaim({ owner });
      const lethalRequest = {
        ...third,
        request: randomUUID(),
        damage: 1000,
        death: {
          map: 0,
          x: 182,
          y: 128,
          worldRevision: ground.revision,
          allowed: true,
          warehouseMoney: null,
          draws: [1],
        },
      };
      const lethal = await store.receivedDamage(lethalRequest);
      assert.equal(lethal.Life, 0);
      assert.equal(lethal.revision, 3);
      const final = await row();
      assert.deepEqual(final.Inventory, second.Inventory);
      assert.equal(final.Life, 0);
      await f.db("Character").where("Name", "ArmorHero").update({ Life: 1 });
      await assert.rejects(store.receivedDamage(lethalRequest), { status: 409 });
      await assert.rejects(store.receivedDamage({ ...third, request: randomUUID(), revision: 2 }), { status: 409 });
      await f.db.raw('DROP TRIGGER reject_inventory_write ON "Character"');
      await f.db.raw("DROP FUNCTION public.reject_injury()");
    } finally {
      await f.close();
    }
  },
);
