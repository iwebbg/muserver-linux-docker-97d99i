import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readItemCatalog } from "../src/items/catalog.ts";
import { moveInventory, wireItem, storedInventory } from "../src/items/inventory.ts";
import { stackInventory } from "./stack-fixtures.ts";
import { worldFixture } from "../../gameserver/tests/world-fixture.ts";
import { Characters } from "../src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
const root = "/home/zdev/Downloads/muserver 97d+99i/Data",
  wearer = { Class: 0, Strength: 1000, Dexterity: 1000 };
test("partial/full potion/ammo transfers conserve quantities, preserve surviving bytes and never swap modified items", async () => {
  const catalog = await readItemCatalog(root);
  const move = (bytes: Buffer, source = 12, destination = 13) =>
    moveInventory(bytes, catalog, wearer, source, destination, wireItem(bytes.subarray(source * 10, source * 10 + 10)));
  for (const definition of [449, 135, 143]) {
    const maximum = definition === 449 ? 3 : 255;
    for (const source of [1, 2, 3, 20, 254, 255])
      for (const target of [1, 2, 3, 20, 254, 255]) {
        const before = stackInventory(source, target, definition),
          original = Buffer.from(before),
          result = move(before);
        assert.deepEqual(before, original);
        const after = Buffer.from(result.Inventory, "hex");
        const total = (bytes: Buffer) =>
          storedInventory(bytes, catalog)
            .filter((i) => i.definition === definition)
            .reduce((sum, i) => sum + i.bytes[2]!, 0);
        assert.equal(total(after), source + target);
        assert.deepEqual(after.subarray(140), before.subarray(140));
        if (target >= maximum) {
          assert.equal(result.ok, false);
          assert.deepEqual(after, before);
          continue;
        }
        assert.equal(result.ok, true);
        const amount = Math.min(source, maximum - target),
          remaining = source - amount;
        assert.equal(after[132], target + amount);
        assert.deepEqual(after.subarray(133, 140), before.subarray(133, 140));
        if (remaining === 0) assert.deepEqual(after.subarray(120, 130), Buffer.alloc(10, 255));
        else {
          assert.equal(after[122], remaining);
          assert.deepEqual(after.subarray(123, 130), before.subarray(123, 130));
        }
      }
  }
  for (const definition of [449, 135, 143]) {
    const mismatch = stackInventory(2, 2, definition);
    mismatch[130] = definition === 449 ? 0xc2 : definition === 135 ? 143 : 135;
    assert.equal(move(mismatch).ok, false);
    for (const offset of [121, 131]) {
      const bytes = stackInventory(2, 2, definition);
      bytes[offset] = 8;
      assert.equal(move(bytes).ok, false);
    }
    for (const offset of [127, 137]) {
      const bytes = stackInventory(2, 2, definition);
      bytes[offset]! |= 1;
      assert.equal(move(bytes).ok, false);
    }
    for (const offset of [122, 132]) {
      const bytes = stackInventory(2, 2, definition);
      bytes[offset] = 0;
      assert.equal(move(bytes).ok, false);
    }
    const wrongSnapshot = stackInventory(2, 2, definition);
    assert.equal(
      moveInventory(wrongSnapshot, catalog, wearer, 12, 13, Buffer.from("c1000180", "hex")).reason,
      "source_changed",
    );
    for (const [source, destination] of [
      [0, 13],
      [12, 0],
    ]) {
      const bytes = stackInventory(2, 2, definition);
      bytes.copy(bytes, 0, (source === 0 ? 12 : 13) * 10, (source === 0 ? 13 : 14) * 10);
      bytes.fill(255, (source === 0 ? 12 : 13) * 10, (source === 0 ? 13 : 14) * 10);
      assert.equal(move(bytes, source, destination).ok, false, "Worn stacks remain outside this slice");
    }
    const serialized = {
      ...catalog,
      definitions: new Map(catalog.definitions).set(definition, {
        ...catalog.definitions.get(definition)!,
        serial: true,
      }),
    };
    assert.equal(
      moveInventory(wrongSnapshot, serialized, wearer, 12, 13, wireItem(wrongSnapshot.subarray(120, 130))).ok,
      false,
    );
  }
});
for (const definition of [449, 135, 143])
  test(
    `stack ${definition} commits are revision-fenced/idempotent and SQL failure rolls back both quantities and receipt`,
    { timeout: 15000 },
    async () => {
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
            server: "Stacks",
          });
        if (login.result !== 1) throw Error("login failed");
        const lease = { account: login.account, owner, connection, token: login.token };
        await store.create({ ...lease, name: "StackHero", classCode: 0 });
        const selected = await store.select({ ...lease, name: "StackHero" }),
          maximum = definition === 449 ? 3 : 255,
          initial = stackInventory(2, maximum - 1, definition),
          row = () => f.db("Character").where("Name", "StackHero").first(),
          state = () => f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first();
        await f.db("Character").where("Name", "StackHero").update({ Inventory: initial, Money: 123456 });
        const request = {
          ...lease,
          name: "StackHero",
          epoch: selected.epoch,
          request: randomUUID(),
          revision: 0,
          source: 12,
          destination: 13,
          item: wireItem(initial.subarray(120, 130)).toString("hex"),
        };
        const copies = await Promise.all(Array.from({ length: 8 }, () => store.move(request)));
        assert.ok(
          copies.every((r) => r.ok && r.revision === 1 && r.merge.remaining === 1 && r.merge.quantity === maximum),
        );
        assert.equal((await row()).Inventory[122], 1);
        assert.equal((await row()).Inventory[132], maximum);
        assert.equal((await row()).Money, 123456);
        assert.equal((await state()).inventory_revision, 1);
        await assert.rejects(store.move({ ...request, request: randomUUID() }), { status: 409 });
        await assert.rejects(store.move({ ...request, epoch: randomUUID() }), { status: 403 });
        const before = await row(),
          rollback = {
            ...request,
            request: randomUUID(),
            revision: 1,
            source: 14,
            destination: 12,
            item: wireItem(before.Inventory.subarray(140, 150)).toString("hex"),
          };
        // Same-type destination for the rollback case; fixture mutation only.
        const next = Buffer.from(before.Inventory);
        next[140] = definition & 255;
        await f.db("Character").where("Name", "StackHero").update({ Inventory: next });
        rollback.item = wireItem(next.subarray(140, 150)).toString("hex");
        await f.db.raw(
          "CREATE FUNCTION public.reject_stack() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected stack failure'; END; $$",
        );
        await f.db.raw(
          'CREATE TRIGGER reject_stack AFTER UPDATE OF "Inventory" ON "Character" FOR EACH ROW EXECUTE FUNCTION public.reject_stack()',
        );
        await assert.rejects(store.move(rollback), { code: "P0001" });
        assert.deepEqual((await row()).Inventory, next);
        assert.equal((await row()).Money, 123456);
        assert.equal((await state()).inventory_revision, 1);
        assert.equal((await state()).item_operation_id, request.request);
        await f.db.raw('DROP TRIGGER reject_stack ON "Character"');
        await f.db.raw("DROP FUNCTION public.reject_stack()");
        const race = await Promise.allSettled(
          [rollback, { ...rollback, request: randomUUID() }].map((r) => store.move(r)),
        );
        assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
        assert.equal((await row()).Inventory[122], 2);
        assert.equal((await row()).Inventory[140], 255);
        assert.equal((await state()).inventory_revision, 2);
        assert.equal((await f.db.withSchema("mu_runtime").table("item_serials").count("* as n"))[0]!.n, "0");
      } finally {
        await f.close();
      }
    },
  );
