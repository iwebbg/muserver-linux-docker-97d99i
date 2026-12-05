import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readResetRuleTables, parseResetRules } from "../src/config/reset-rules.ts";
import { readItemCatalog } from "../src/items/catalog.ts";
import { Characters } from "../src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { worldFixture } from "../../gameserver/tests/world-fixture.ts";
for (const grand of [false, true])
  for (const mode of [1, 2])
    test(
      `${grand ? "grandreset" : "reset"} clearInventory${mode} deletes only configured slots atomically and retains serial reservations`,
      { timeout: 20000 },
      async () => {
        const f = await worldFixture();
        try {
          const original = await readResetRuleTables("config/commands"),
            reset = JSON.parse(JSON.stringify(original.reset)),
            gr = JSON.parse(JSON.stringify(original.grandReset));
          for (const row of [...reset, ...gr]) {
            row.normal.clearInventory = mode;
            row.vip.clearInventory = mode;
          }
          const catalog = await readItemCatalog("/home/zdev/Downloads/muserver 97d+99i/Data"),
            rules = { reset: parseResetRules(reset), grandReset: parseResetRules(gr, true) },
            store = new Characters(f.db, catalog, undefined, undefined, undefined, rules),
            owner = randomUUID(),
            connection = randomUUID(),
            login = await new Sessions(f.db, f.secret).login({
              account: "Audio",
              password: "TestPass",
              owner,
              connection,
              ip: "127.0.0.1",
              server: "ClearInv",
            });
          if (login.result !== 1) throw Error("login failed");
          const lease = { account: login.account, owner, connection, token: login.token };
          await store.create({ ...lease, name: "ClearHero", classCode: 16 });
          const initial = await f.db("Character").first(),
            bytes = Buffer.from(initial.Inventory),
            extra = Buffer.from(bytes.subarray(0, 10)),
            serial = (await f.db.raw('SELECT public."WZ_GetItemSerial"() AS serial')).rows[0].serial;
          extra.writeUInt32BE(serial, 3);
          extra.copy(bytes, 120);
          await f
            .db("Character")
            .where("Name", "ClearHero")
            .update({ cLevel: 350, Resets: 51, Money: 5000000, Inventory: bytes });
          const selected = await store.select({ ...lease, name: "ClearHero" }),
            request = { ...lease, name: "ClearHero", epoch: selected.epoch, request: randomUUID(), revision: 0 },
            apply = () => (grand ? store.grandReset(request) : store.reset(request)),
            before = await f.db("Character").first(),
            locations = await f.db.withSchema("mu_runtime").table("item_locations").orderBy("serial"),
            reservations = await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial");
          assert.equal(locations.length, 2);
          const withoutCatalog = new Characters(f.db, undefined, undefined, undefined, undefined, rules);
          await assert.rejects(
            (grand ? withoutCatalog.grandReset : withoutCatalog.reset).call(withoutCatalog, request),
            { status: 409 },
          );
          const definitions = new Map(catalog.definitions);
          definitions.delete(32);
          const unknownItem = new Characters(f.db, { ...catalog, definitions }, undefined, undefined, undefined, rules);
          await assert.rejects((grand ? unknownItem.grandReset : unknownItem.reset).call(unknownItem, request), {
            status: 409,
          });
          assert.deepEqual(await f.db("Character").first(), before);
          const prerequisiteReset = JSON.parse(JSON.stringify(reset)),
            prerequisiteGrand = JSON.parse(JSON.stringify(gr));
          prerequisiteReset[0].normal.requireEmptyInventory = 1;
          prerequisiteGrand[0].normal.requireEmptyInventory = 1;
          const prerequisiteStore = new Characters(f.db, catalog, undefined, undefined, undefined, {
            reset: parseResetRules(prerequisiteReset),
            grandReset: parseResetRules(prerequisiteGrand, true),
          });
          const refused = await (grand ? prerequisiteStore.grandReset : prerequisiteStore.reset).call(
            prerequisiteStore,
            { ...request, request: randomUUID() },
          );
          assert.equal(refused.reason, "equipment");
          assert.equal(refused.inventoryClear, 0);
          assert.equal(refused.Inventory, bytes.toString("hex"));
          assert.deepEqual(await f.db("Character").first(), before);

          await f.db.raw(
            "CREATE FUNCTION public.reject_clear_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected clear rollback'; END; $$",
          );
          await f.db.raw(
            "CREATE TRIGGER reject_clear_receipt AFTER UPDATE OF item_operation_id ON mu_runtime.session_leases FOR EACH ROW EXECUTE FUNCTION public.reject_clear_receipt()",
          );
          await assert.rejects(apply());
          assert.deepEqual(await f.db("Character").first(), before);
          assert.deepEqual(await f.db.withSchema("mu_runtime").table("item_locations").orderBy("serial"), locations);
          assert.equal((await f.db("MEMB_CREDITS")).length, 0);
          await f.db.raw("DROP TRIGGER reject_clear_receipt ON mu_runtime.session_leases");
          const expected = Buffer.from(bytes);
          expected.fill(255, 0, mode === 1 ? 120 : 760);
          const results = await Promise.all(Array.from({ length: 8 }, apply));
          assert.ok(
            results.every(
              (r) => r.ok && r.Inventory === expected.toString("hex") && r.inventoryClear === mode && r.revision === 1,
            ),
          );
          const after = await f.db("Character").first();
          assert.deepEqual(after.Inventory, expected);
          assert.deepEqual(bytes, before.Inventory, "input copy stays immutable");
          const surviving = await f.db.withSchema("mu_runtime").table("item_locations").orderBy("serial");
          assert.equal(surviving.length, mode === 1 ? 1 : 0);
          if (mode === 1) assert.equal(surviving[0].slot, 12);
          assert.deepEqual(await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial"), reservations);
          assert.equal(after.Resets, grand ? 1 : 52);
          assert.equal(after.Money, 0);
          assert.equal((await f.db("MEMB_CREDITS").first()).credits, grand ? 1000 : 20);
          assert.deepEqual(after.MagicList, before.MagicList);
          assert.deepEqual(after.Quest, before.Quest);
          await assert.rejects(
            (grand ? store.grandReset : store.reset).call(store, { ...request, request: randomUUID() }),
            { status: 409 },
          );
        } finally {
          await f.close();
        }
      },
    );
