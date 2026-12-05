import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { worldFixture } from "../../gameserver/tests/world-fixture.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { Characters } from "../src/characters.ts";
import { readItemCatalog } from "../src/items/catalog.ts";
import { vaultFee, vaultState } from "../src/items/vault.ts";
import { testInventory } from "./item-fixtures.ts";
async function setup(pin = 1234) {
  const f = await worldFixture();
  try {
    const catalog = await readItemCatalog("/home/zdev/Downloads/muserver 97d+99i/Data"),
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
        server: "PIN",
      });
    if (login.result !== 1) throw Error("login failed");
    const lease = { account: login.account, owner, connection, token: login.token };
    await store.create({ ...lease, name: "PinHero", classCode: 0 });
    await f.db("MEMB_INFO").where("memb___id", "Audio").update({ sno__numb: "1234567890123" });
    await f.db("Character").where("Name", "PinHero").update({ Inventory: testInventory(), Money: 1000, cLevel: 100 });
    const selected = await store.select({ ...lease, name: "PinHero" }),
      base = { ...lease, name: "PinHero", epoch: selected.epoch };
    await f.db("warehouse").insert({
      AccountID: "Audio",
      Items: Buffer.alloc(1200, 255),
      Money: 1000,
      DbVersion: 1,
      pw: pin,
      MultiVault: 1,
    });
    return { ...f, store, sessions, base, lease };
  } catch (error) {
    await f.close();
    throw error;
  }
}
const personal = Buffer.from("234567890X", "ascii").toString("hex");
test("protected fee preserves integer-before-surcharge rules", () => {
  assert.equal(vaultFee(1, true), 2);
  assert.equal(vaultFee(100, true), 600);
  assert.equal(vaultFee(220, true), 2300);
});
test(
  "PIN authority gates withdrawals, changes/removes via exact personal bytes and rolls back atomically",
  { timeout: 20000 },
  async () => {
    const f = await setup();
    try {
      let opened = await f.store.vault(f.base);
      assert.equal(opened.Protected, true);
      assert.equal(opened.Authorized, false);
      assert.equal("pw" in opened, false);
      const money = {
        ...f.base,
        request: randomUUID(),
        revision: 0,
        vaultHash: opened.vaultHash,
        mode: 1,
        amount: 100,
      };
      const denied = await f.store.vaultMoney(money);
      assert.equal(denied.ok, false);
      assert.equal(denied.reason, "vault_locked");
      const attempt = {
        ...f.base,
        request: randomUUID(),
        revision: 0,
        vaultHash: opened.vaultHash,
        mode: 0,
        pin: 4321,
        personal: "00".repeat(10),
      };
      const failed = await Promise.all(Array.from({ length: 8 }, () => f.store.vaultPassword(attempt)));
      assert.ok(failed.every((r) => r.result === 10));
      const security = () => f.db.withSchema("mu_runtime").table("vault_security").where("account_id", "Audio").first();
      assert.equal((await security()).failures, 1);
      assert.equal(failed[0]!.revision, 1);
      const newer = await f.store.vaultPassword({ ...attempt, request: randomUUID(), revision: 1 });
      assert.equal(newer.revision, 2);
      await assert.rejects(f.store.vaultPassword(attempt), { status: 409 });
      assert.equal((await security()).failures, 2);
      const success = { ...attempt, request: randomUUID(), revision: 2, pin: 1234 };
      await f.db.raw(
        "CREATE FUNCTION public.reject_pin_auth() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected PIN authorization failure'; END; $$",
      );
      await f.db.raw(
        "CREATE TRIGGER reject_pin_auth AFTER UPDATE OF vault_authorization ON mu_runtime.session_leases FOR EACH ROW EXECUTE FUNCTION public.reject_pin_auth()",
      );
      await assert.rejects(f.store.vaultPassword(success), { code: "P0001" });
      assert.equal((await security()).failures, 2);
      await f.db.raw("DROP TRIGGER reject_pin_auth ON mu_runtime.session_leases");
      await f.db.raw("DROP FUNCTION public.reject_pin_auth()");
      const accepted = await Promise.all(Array.from({ length: 8 }, () => f.store.vaultPassword(success)));
      assert.ok(accepted.every((r) => r.result === 12 && r.Authorized && r.revision === 3));
      assert.equal((await security()).failures, 0);
      const paid = await f.store.vaultMoney({ ...money, request: randomUUID(), revision: 3 });
      assert.equal(paid.ok, true);
      assert.equal(paid.fee, 600);
      assert.deepEqual([paid.Money, paid.WarehouseMoney], [500, 900]);
      await assert.rejects(f.store.vaultPassword(success), { status: 409 });
      const set = {
        ...success,
        request: randomUUID(),
        revision: 4,
        vaultHash: paid.vaultHash,
        mode: 1,
        pin: 5678,
        personal,
      };
      const original = await f.db("warehouse").where("AccountID", "Audio").first();
      await f.db.raw(
        "CREATE FUNCTION public.reject_pin_save() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected PIN save failure'; END; $$",
      );
      await f.db.raw(
        "CREATE TRIGGER reject_pin_save AFTER UPDATE OF pw ON warehouse FOR EACH ROW EXECUTE FUNCTION public.reject_pin_save()",
      );
      await assert.rejects(f.store.vaultPassword(set), { code: "P0001" });
      assert.equal((await f.db("warehouse").first()).pw, 1234);
      await f.db.raw("DROP TRIGGER reject_pin_save ON warehouse");
      await f.db.raw("DROP FUNCTION public.reject_pin_save()");
      const changed = await f.store.vaultPassword(set);
      assert.equal(changed.result, 12);
      assert.equal(changed.revision, 5);
      assert.equal((await f.db("warehouse").first()).pw, 5678);
      assert.deepEqual((await f.db("warehouse").first()).Items, original.Items);
      assert.equal((await f.db("warehouse").first()).Money, 900);
      await f.store.vaultClose(f.base);
      await assert.rejects(f.store.vaultPassword(set), { status: 409 });
      opened = await f.store.vault(f.base);
      assert.equal(opened.Authorized, false);
      const old = await f.store.vaultPassword({
        ...attempt,
        request: randomUUID(),
        revision: 5,
        vaultHash: opened.vaultHash,
        pin: 1234,
      });
      assert.equal(old.result, 10);
      const removed = await f.store.vaultPassword({
        ...set,
        request: randomUUID(),
        revision: 6,
        vaultHash: opened.vaultHash,
        mode: 2,
      });
      assert.equal(removed.result, 0);
      assert.equal(removed.Protected, false);
      assert.equal((await f.db("warehouse").first()).pw, 0);
      await assert.rejects(f.store.vaultPassword({ ...set, request: randomUUID(), epoch: randomUUID() }), {
        status: 403,
      });
      const receipt = await security();
      assert.equal(JSON.stringify(receipt.last_result).includes("5678"), false);
      assert.equal(JSON.stringify(receipt.last_result).includes(personal), false);
      assert.ok(Buffer.isBuffer(receipt.last_hash));
    } finally {
      await f.close();
    }
  },
);
test(
  "five failures survive reconnect/factory restart and expired blocks allow a real unlock",
  { timeout: 20000 },
  async () => {
    const f = await setup();
    try {
      const opened = await f.store.vault(f.base),
        attempt = {
          ...f.base,
          request: randomUUID(),
          revision: 0,
          vaultHash: opened.vaultHash,
          mode: 0,
          pin: 4321,
          personal: "00".repeat(10),
        };
      for (let i = 0; i < 5; i++) {
        const r = await f.store.vaultPassword({ ...attempt, request: randomUUID(), revision: i });
        assert.equal(r.result, 10);
        assert.equal(r.disconnect, i === 4);
      }
      await f.sessions.release(f.lease);
      const owner = randomUUID(),
        connection = randomUUID(),
        login = await f.sessions.login({
          account: "audio",
          password: "TestPass",
          owner,
          connection,
          ip: "127.0.0.1",
          server: "PIN2",
        });
      if (login.result !== 1) throw Error("relogin failed");
      const lease = { account: login.account, owner, connection, token: login.token },
        selected = await f.store.select({ ...lease, name: "PinHero" }),
        base = { ...lease, name: "PinHero", epoch: selected.epoch },
        openedAgain = await f.store.vault(base);
      const store = new Characters(f.db, await readItemCatalog("/home/zdev/Downloads/muserver 97d+99i/Data"));
      const retry = {
        ...base,
        request: randomUUID(),
        revision: 0,
        vaultHash: openedAgain.vaultHash,
        mode: 0,
        pin: 1234,
        personal: "00".repeat(10),
      };
      assert.equal((await store.vaultPassword(retry)).result, 10);
      await f.db
        .withSchema("mu_runtime")
        .table("vault_security")
        .where("account_id", "Audio")
        .update({ blocked_until: f.db.raw("clock_timestamp()-interval '1 second'") });
      const unlocked = await store.vaultPassword({ ...retry, request: randomUUID() });
      assert.equal(unlocked.result, 12);
      assert.equal(unlocked.Authorized, true);
    } finally {
      await f.close();
    }
  },
);
test("no-op unlock cannot reset personal-code failure limits on an unprotected bank", { timeout: 15000 }, async () => {
  const f = await setup(0);
  try {
    const state = await f.store.vault(f.base),
      base = { ...f.base, revision: 0, vaultHash: state.vaultHash, pin: 1234, personal: "00".repeat(10) };
    for (let i = 0; i < 4; i++)
      assert.equal((await f.store.vaultPassword({ ...base, request: randomUUID(), mode: 1, revision: i })).result, 13);
    assert.equal((await f.store.vaultPassword({ ...base, request: randomUUID(), mode: 0, revision: 4 })).result, 0);
    const final = await f.store.vaultPassword({ ...base, request: randomUUID(), mode: 2, revision: 4 });
    assert.equal(final.result, 13);
    assert.equal(final.disconnect, true);
  } finally {
    await f.close();
  }
});

test(
  "threshold revokes an existing grant even before the transport releases its lease",
  { timeout: 15000 },
  async () => {
    const f = await setup();
    try {
      const opened = await f.store.vault(f.base),
        base = { ...f.base, vaultHash: opened.vaultHash, pin: 1234, personal: "00".repeat(10) };
      await f.store.vaultPassword({ ...base, request: randomUUID(), revision: 0, mode: 0 });
      let last: any;
      for (let i = 0; i < 5; i++)
        last = await f.store.vaultPassword({ ...base, request: randomUUID(), revision: i + 1, mode: 1 });
      assert.equal(last.disconnect, true);
      assert.equal(last.Authorized, false);
      const denied = await f.store.vaultMoney({
        ...f.base,
        request: randomUUID(),
        revision: last.revision,
        vaultHash: last.vaultHash,
        mode: 1,
        amount: 100,
      });
      assert.equal(denied.ok, false);
      assert.equal(denied.reason, "vault_locked");
      assert.equal((await f.db("Character").where("Name", "PinHero").first()).Money, 1000);
    } finally {
      await f.close();
    }
  },
);

test(
  "bank epochs fence old PIN authority and receipts across change-and-back, rollback and warehouse recreation",
  { timeout: 20000 },
  async () => {
    const f = await setup();
    try {
      const epoch = async () =>
          (await f.db.withSchema("mu_runtime").table("warehouse_bank_epochs").where("account_id", "audio").first())
            .epoch,
        row = () => f.db("warehouse").whereRaw('lower("AccountID" COLLATE "C")=?', ["audio"]).first(),
        proof = async () =>
          (await f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first())
            .vault_authorization,
        hash = async () => vaultState({ ...(await row()), bankEpoch: await epoch() }).vaultHash;
      const opened = await f.store.vault(f.base),
        e1 = await epoch(),
        unlocked = await f.store.vaultPassword({
          ...f.base,
          revision: 0,
          request: randomUUID(),
          vaultHash: opened.vaultHash,
          mode: 0,
          pin: 1234,
          personal: "00".repeat(10),
        });
      assert.equal(unlocked.Authorized, true);
      const grant = await proof(),
        request = {
          ...f.base,
          revision: 1,
          request: randomUUID(),
          vaultHash: unlocked.vaultHash,
          mode: 1,
          amount: 100,
        },
        paid = await f.store.vaultMoney(request);
      assert.equal(paid.ok, true);
      assert.equal(await epoch(), e1, "Item/money/PIN operations do not rotate the bank epoch");
      const before = await row();
      await f.db.transaction(async (trx) => {
        await trx("warehouse").where("AccountID", "Audio").update({ MultiVault: 3 });
        await trx("warehouse").where("AccountID", "Audio").update({ MultiVault: 1 });
      });
      assert.deepEqual(await row(), before, "Selector roundtrip preserves all public fields");
      assert.notEqual(await epoch(), e1);
      assert.deepEqual(await proof(), grant, "Warehouse trigger does not reverse-lock the lease");
      await assert.rejects(
        f.store.vaultMoney(request),
        { status: 409 },
        "Old committed receipt cannot replay across bank generations",
      );
      const denied = await f.store.vaultMoney({
        ...request,
        request: randomUUID(),
        revision: paid.revision,
        vaultHash: await hash(),
      });
      assert.equal(denied.reason, "vault_locked");
      assert.equal(denied.ok, false);
      assert.deepEqual(await row(), before);
      const fresh = await f.store.vaultPassword({
        ...f.base,
        request: randomUUID(),
        revision: paid.revision,
        vaultHash: await hash(),
        mode: 0,
        pin: 1234,
        personal: "00".repeat(10),
      });
      assert.equal(fresh.Authorized, true);
      assert.notDeepEqual(await proof(), grant);
      const current = { ...request, request: randomUUID(), revision: fresh.revision, vaultHash: fresh.vaultHash },
        transferred = await f.store.vaultMoney(current),
        e2 = await epoch();
      assert.equal(transferred.ok, true);
      await f.db("warehouse").where("AccountID", "Audio").update({ MultiVault: 1 });
      assert.equal(await epoch(), e2, "No-op selector writes do not rotate authority");
      await assert.rejects(
        f.db.transaction(async (trx) => {
          await trx("warehouse").where("AccountID", "Audio").update({ MultiVault: 10 });
          throw Error("injected selector failure");
        }),
        /injected selector failure/,
      );
      assert.equal(await epoch(), e2);
      assert.deepEqual(await f.store.vaultMoney(current), transferred);
      const copy = await row();
      await f.db.transaction(async (trx) => {
        await trx("warehouse").where("AccountID", "Audio").delete();
        await trx("warehouse").insert(copy);
      });
      assert.notEqual(await epoch(), e2);
      await assert.rejects(f.store.vaultMoney(current), { status: 409 });
      const recreated = await f.store.vaultMoney({
        ...current,
        request: randomUUID(),
        revision: transferred.revision,
        vaultHash: await hash(),
      });
      assert.equal(recreated.reason, "vault_locked");
    } finally {
      await f.close();
    }
  },
);
