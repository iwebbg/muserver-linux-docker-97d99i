import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { transferVaultMoney } from "../src/items/vault.ts";
import { readItemCatalog } from "../src/items/catalog.ts";
import { Characters } from "../src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { worldFixture } from "../../gameserver/tests/world-fixture.ts";
import { testInventory, testItem } from "./item-fixtures.ts";
test("source Zen limits, pre-fee cap and strict fee/refund boundaries conserve balances", () => {
  const cases = [
    [100, 0, 0, 100, true, 0, 100, 0],
    [100, 99999950, 0, 50, true, 50, 100000000, 0],
    [100, 100000000, 0, 1, false, 100, 100000000, 0],
    [100, 0, 0, 101, false, 100, 0, 0],
    [0, 400, 1, 100, false, 0, 400, 0],
    [0, 1000, 1, 100, true, 100, 500, 400],
    [300, 1000, 1, 100, true, 400, 500, 400],
    [301, 1000, 1, 100, true, 1, 900, 400],
    [0, 401, 1, 400, false, 0, 401, 0],
    [1999999900, 1000, 1, 100, true, 1999999600, 900, 400],
    [1999999901, 1000, 1, 100, false, 1999999901, 1000, 0],
    [1000, 100000001, 1, 1, true, 601, 100000000, 400],
  ] as const;
  for (const [money, stored, mode, amount, ok, carried, vault, fee] of cases) {
    const result = transferVaultMoney(money, stored, 100, mode, amount);
    assert.deepEqual([result.ok, result.Money, result.WarehouseMoney, result.fee], [ok, carried, vault, fee]);
  }
  for (const amount of [-2147483648, -1, 0, 100000001, 2147483647, 0.5])
    assert.equal(transferVaultMoney(2000000000, 100000000, 100, 0, amount).ok, false);
  assert.equal(transferVaultMoney(1000, 1000, 100, 2, 100).ok, false);
  for (const level of [1, 49, 100, 220, 400])
    for (const mode of [0, 1])
      for (const amount of [1, 100, 100000000])
        for (const money of [0, 100, 1000, 1999999900])
          for (const stored of [0, 100, 1000, 100000000]) {
            const result = transferVaultMoney(money, stored, level, mode, amount);
            assert.equal(result.Money + result.WarehouseMoney, money + stored - result.fee);
            assert.ok(result.Money >= 0 && result.Money <= 2000000000 && result.WarehouseMoney >= 0);
            if (result.ok && mode === 0) assert.ok(result.WarehouseMoney <= 100000000);
            if (!result.ok) assert.deepEqual([result.Money, result.WarehouseMoney, result.fee], [money, stored, 0]);
          }
});
test(
  "Zen transactions are replay-safe, serialize competing revisions and never write item blobs",
  { timeout: 20000 },
  async () => {
    const f = await worldFixture();
    try {
      const catalog = await readItemCatalog("/home/zdev/Downloads/muserver 97d+99i/Data"),
        store = new Characters(f.db, catalog),
        owner = randomUUID(),
        connection = randomUUID(),
        login = await new Sessions(f.db, f.secret).login({
          account: "Audio",
          password: "TestPass",
          owner,
          connection,
          ip: "127.0.0.1",
          server: "Zen",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "ZenHero", classCode: 0 });
      const selected = await store.select({ ...lease, name: "ZenHero" }),
        base = { ...lease, name: "ZenHero", epoch: selected.epoch };
      await f.db("Character").where("Name", "ZenHero").update({ Inventory: testInventory(), Money: 1000, cLevel: 100 });
      const opened = await store.vault(base);
      const inactive = Buffer.alloc(1200, 255);
      testItem(0, 0x76543210).copy(inactive, 0);
      await f.db("warehouse").where("AccountID", "Audio").update({ Items00: inactive });
      await f.db.raw(
        "CREATE FUNCTION public.no_zen_blob_write() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'money operation wrote an item blob'; END; $$",
      );
      await f.db.raw(
        'CREATE TRIGGER no_zen_inv BEFORE UPDATE OF "Inventory" ON "Character" FOR EACH ROW EXECUTE FUNCTION public.no_zen_blob_write()',
      );
      await f.db.raw(
        'CREATE TRIGGER no_zen_items BEFORE UPDATE OF "Items" ON warehouse FOR EACH ROW EXECUTE FUNCTION public.no_zen_blob_write()',
      );
      const hero = () => f.db("Character").where("Name", "ZenHero").first(),
        bank = () => f.db("warehouse").where("AccountID", "Audio").first(),
        state = () => f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first(),
        request = { ...base, request: randomUUID(), revision: 0, vaultHash: opened.vaultHash, mode: 0, amount: 500 };
      const results = await Promise.all(Array.from({ length: 8 }, () => store.vaultMoney(request)));
      assert.ok(results.every((r) => r.ok && r.revision === 1 && r.Money === 500 && r.WarehouseMoney === 500));
      await assert.rejects(store.vaultMoney({ ...request, request: randomUUID() }), { status: 409 });
      await assert.rejects(store.vaultMoney({ ...request, amount: 501 }), { status: 409 });
      await assert.rejects(store.vaultMoney({ ...request, epoch: randomUUID() }), { status: 403 });
      await assert.rejects(store.vaultMoney({ ...request, account: "Other" }), { status: 403 });
      await assert.rejects(
        store.vaultMove({
          ...request,
          sourceLocation: 0,
          destinationLocation: 2,
          source: 12,
          destination: 0,
          item: "a0001400",
        }),
        { status: 409 },
      );
      const withdrawal = { ...request, request: randomUUID(), revision: 1, vaultHash: results[0]!.vaultHash, mode: 1 };
      await f.db.raw(
        "CREATE FUNCTION public.reject_zen() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected Zen failure'; END; $$",
      );
      await f.db.raw(
        'CREATE TRIGGER reject_zen AFTER UPDATE OF "Money" ON warehouse FOR EACH ROW EXECUTE FUNCTION public.reject_zen()',
      );
      const beforeHero = await hero(),
        beforeBank = await bank(),
        beforeLease = await state();
      await assert.rejects(store.vaultMoney(withdrawal), { code: "P0001" });
      assert.deepEqual(await hero(), beforeHero);
      assert.deepEqual(await bank(), beforeBank);
      assert.deepEqual(await state(), beforeLease);
      await f.db.raw("DROP TRIGGER reject_zen ON warehouse");
      await f.db.raw("DROP FUNCTION public.reject_zen()");
      const repeated = await Promise.all(Array.from({ length: 8 }, () => store.vaultMoney(withdrawal)));
      assert.ok(
        repeated.every((r) => r.ok && r.revision === 2 && r.Money === 600 && r.WarehouseMoney === 0 && r.fee === 400),
      );
      assert.deepEqual((await hero()).Inventory, testInventory());
      assert.deepEqual((await bank()).Items, Buffer.alloc(1200, 255));
      assert.deepEqual((await bank()).Items00, inactive);
      const next = { ...request, request: randomUUID(), revision: 2, vaultHash: repeated[0]!.vaultHash, amount: 100 },
        competitor = { ...next, request: randomUUID() };
      const race = await Promise.allSettled([store.vaultMoney(next), store.vaultMoney(competitor)]);
      assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
      assert.equal((await hero()).Money, 500);
      assert.equal((await bank()).Money, 100);
      assert.equal((await state()).inventory_revision, 3);
      const winner = race.findIndex((r) => r.status === "fulfilled"),
        cached = winner === 0 ? next : competitor;
      await f.db("warehouse").where("AccountID", "Audio").update({ Money: 101 });
      await assert.rejects(store.vaultMoney(cached), { status: 409 });
      assert.equal((await hero()).Money, 500);
      assert.equal((await f.db.withSchema("mu_runtime").table("item_serials").count("* as n"))[0]!.n, "3");
      await assert.rejects(store.vaultMoney({ ...next, amount: 0.1 }), { status: 400 });
    } finally {
      await f.close();
    }
  },
);
test("MU_MAX_ZEN_IN_VAULT moves the vault and transfer limits", async () => {
  const { readVaultCommandSettings } = await import("../src/config/vault-command.ts");
  assert.equal(readVaultCommandSettings({}).maxZen, 100000000);
  assert.equal(readVaultCommandSettings({ MU_MAX_ZEN_IN_VAULT: "500" }).maxZen, 500);
  for (const bad of ["0", "2000000001", "x"])
    assert.throws(() => readVaultCommandSettings({ MU_MAX_ZEN_IN_VAULT: bad }), /MU_MAX_ZEN_IN_VAULT/);
  assert.equal(transferVaultMoney(1000, 0, 100, 0, 500, false, 500).ok, true);
  assert.equal(transferVaultMoney(1000, 100, 100, 0, 500, false, 500).reason, "deposit_limit");
  assert.equal(transferVaultMoney(1000, 0, 100, 0, 501, false, 500).reason, "invalid_transfer");
  assert.equal(transferVaultMoney(1000, 0, 100, 0, 150000000, false, 2000000000).ok, false, "money is only 1000");
  assert.equal(transferVaultMoney(300000000, 0, 100, 0, 200000000, false, 2000000000).ok, true, "raised limit");
});
