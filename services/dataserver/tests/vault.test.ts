import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { worldFixture } from "../../gameserver/tests/world-fixture.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { Characters } from "../src/characters.ts";
import { readItemCatalog } from "../src/items/catalog.ts";
import { moveVault, vaultState, vaultFee } from "../src/items/vault.ts";
import { wireItem, storedInventory, storedWarehouse } from "../src/items/inventory.ts";
import { testInventory, testItem } from "./item-fixtures.ts";
import { up as enforceAccountUnique } from "../database/knex/029-warehouse-account.ts";
const root = "/home/zdev/Downloads/muserver 97d+99i/Data";
async function setup() {
  const f = await worldFixture();
  try {
    const catalog = await readItemCatalog(root),
      store = new Characters(f.db, catalog),
      owner = randomUUID(),
      connection = randomUUID(),
      login = await new Sessions(f.db, f.secret).login({
        account: "Audio",
        password: "TestPass",
        owner,
        connection,
        ip: "127.0.0.1",
        server: "Vault",
      });
    if (login.result !== 1) throw Error("login failed");
    const lease = { account: login.account, owner, connection, token: login.token };
    await store.create({ ...lease, name: "VaultHero", classCode: 0 });
    const selected = await store.select({ ...lease, name: "VaultHero" });
    await f.db("Character").where("Name", "VaultHero").update({ Inventory: testInventory(), Money: 1000, cLevel: 100 });
    return { ...f, store, input: { ...lease, name: "VaultHero", epoch: selected.epoch } };
  } catch (error) {
    await f.close();
    throw error;
  }
}
test("source fee boundaries, vault geometry, raw-byte conservation and explicit refusal", async () => {
  const catalog = await readItemCatalog(root);
  for (const [level, fee] of [
    [1, 1],
    [4, 1],
    [5, 1],
    [49, 96],
    [50, 100],
    [51, 100],
    [100, 400],
    [159, 1000],
    [219, 1900],
    [220, 1900],
    [400, 6400],
  ])
    assert.equal(vaultFee(level!), fee);
  assert.throws(() => vaultFee(0));
  assert.throws(() => vaultFee(401));
  const nullable = { Items: null, Money: null, DbVersion: 1, pw: null, MultiVault: 1 };
  const normalized = vaultState(nullable);
  assert.equal(normalized.Items, "ff".repeat(1200));
  assert.equal(normalized.WarehouseMoney, 0);
  assert.deepEqual(vaultState({ ...nullable, Items: Buffer.alloc(0) }), normalized);
  for (const bank of [0, 1, 3, 10]) assert.equal(vaultState({ ...nullable, MultiVault: bank }).Items, normalized.Items);
  for (const bank of [-1, 11, 1.5, NaN]) assert.throws(() => vaultState({ ...nullable, MultiVault: bank }));

  const bag = testInventory(),
    original = Buffer.from(bag),
    empty = Buffer.alloc(1200, 255),
    request = {
      sourceLocation: 0,
      destinationLocation: 2,
      source: 12,
      destination: 0,
      item: wireItem(bag.subarray(120, 130)).toString("hex"),
    },
    deposit = moveVault(bag, empty, 1000, 0, 100, catalog, request);
  assert.equal(deposit.ok, true);
  assert.equal(deposit.fee, 0);
  assert.deepEqual(bag, original);
  assert.deepEqual(empty, Buffer.alloc(1200, 255));
  const nextBag = Buffer.from(deposit.Inventory, "hex"),
    vault = Buffer.from(deposit.Items, "hex");
  assert.deepEqual(vault.subarray(0, 10), bag.subarray(120, 130));
  assert.deepEqual(nextBag.subarray(120, 130), Buffer.alloc(10, 255));
  const contents = (inventory: Buffer, items: Buffer) =>
    [...storedInventory(inventory, catalog), ...storedWarehouse(items, catalog)]
      .map((row) => row.bytes.toString("hex"))
      .sort();
  assert.deepEqual(contents(nextBag, vault), contents(bag, empty));
  const rearranged = moveVault(nextBag, vault, 1000, 0, 100, catalog, {
    ...request,
    sourceLocation: 2,
    destinationLocation: 2,
    source: 0,
    destination: 8,
  });
  assert.equal(rearranged.ok, true);
  assert.equal(rearranged.fee, 0);
  assert.deepEqual(Buffer.from(rearranged.Items, "hex").subarray(80, 90), bag.subarray(120, 130));
  const withdraw = { ...request, sourceLocation: 2, destinationLocation: 0, source: 0, destination: 12 };
  for (const [money, warehouseMoney, ok, carried, stored] of [
    [400, 400, false, 400, 400],
    [401, 0, true, 1, 0],
    [400, 401, true, 400, 1],
    [0, 401, true, 0, 1],
  ] as const) {
    const result = moveVault(nextBag, vault, money, warehouseMoney, 100, catalog, withdraw);
    assert.equal(result.ok, ok);
    assert.equal(result.Money, carried);
    assert.equal(result.WarehouseMoney, stored);
    assert.equal(result.fee, ok ? 400 : 0);
    if (ok) assert.deepEqual(Buffer.from(result.Inventory, "hex"), bag);
  }
  for (const patch of [
    { destination: 119 },
    { source: 0 },
    { sourceLocation: 1 },
    { destinationLocation: 0 },
    { item: "a0001300" },
  ])
    assert.equal(moveVault(bag, empty, 1000, 0, 100, catalog, { ...request, ...patch }).ok, false);
  const occupied = Buffer.alloc(1200, 255);
  testItem(226, 0x76543210).copy(occupied, 0);
  assert.equal(
    moveVault(bag, occupied, 1000, 0, 100, catalog, { ...request, destination: 1 }).reason,
    "occupied_destination",
  );
  const duplicate = Buffer.alloc(1200, 255);
  bag.subarray(120, 130).copy(duplicate, 0);
  assert.equal(moveVault(bag, duplicate, 1000, 0, 100, catalog, request).reason, "duplicate_serial");
  const invalid = Buffer.from(bag);
  invalid[120] = 0xfe;
  invalid[127] = 0;
  assert.equal(moveVault(invalid, empty, 1000, 0, 100, catalog, request).reason, "invalid_container");
});
test(
  "PostgreSQL paired transfers charge once, fence snapshots and roll back both blobs, balances and receipt",
  { timeout: 20000 },
  async () => {
    const f = await setup();
    try {
      const initial = await f.store.vault(f.input),
        before = await f.db("Character").where("Name", "VaultHero").first(),
        inactive = Buffer.alloc(1200, 255),
        request = {
          ...f.input,
          request: randomUUID(),
          revision: 0,
          vaultHash: initial.vaultHash,
          sourceLocation: 0,
          destinationLocation: 2,
          source: 12,
          destination: 0,
          item: wireItem(before.Inventory.subarray(120, 130)).toString("hex"),
        };
      testItem(1, 0x76543210).copy(inactive, 0);
      await f.db("warehouse").where("AccountID", "Audio").update({ Items00: inactive });
      const copies = await Promise.all(Array.from({ length: 8 }, () => f.store.vaultMove(request)));
      assert.ok(copies.every((r) => r.ok && r.revision === 1));
      const deposited = copies[0]!,
        saved = () => f.db("Character").where("Name", "VaultHero").first(),
        vault = () => f.db("warehouse").where("AccountID", "Audio").first(),
        state = () => f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first();
      assert.deepEqual((await vault()).Items.subarray(0, 10), before.Inventory.subarray(120, 130));
      assert.equal((await saved()).Money, 1000);
      assert.equal((await state()).inventory_revision, 1);
      await assert.rejects(f.store.vaultMove({ ...request, request: randomUUID() }), { status: 409 });
      await assert.rejects(f.store.vaultMove({ ...request, epoch: randomUUID() }), { status: 403 });
      await assert.rejects(f.store.vaultMove({ ...request, destination: 1 }), { status: 409 });
      await assert.rejects(
        f.store.move({
          ...request,
          source: 16,
          destination: 17,
          item: wireItem(before.Inventory.subarray(160, 170)).toString("hex"),
        }),
        { status: 409 },
      );
      const withdrawal = {
        ...request,
        request: randomUUID(),
        revision: 1,
        vaultHash: deposited.vaultHash,
        sourceLocation: 2,
        destinationLocation: 0,
        source: 0,
        destination: 12,
      };
      await f.db.raw(
        "CREATE FUNCTION public.reject_vault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected vault failure'; END; $$",
      );
      await f.db.raw(
        "CREATE TRIGGER reject_vault AFTER UPDATE ON warehouse FOR EACH ROW EXECUTE FUNCTION public.reject_vault()",
      );
      const beforeBag = await saved(),
        beforeVault = await vault(),
        beforeLease = await state();
      await assert.rejects(f.store.vaultMove(withdrawal), { code: "P0001" });
      assert.deepEqual((await saved()).Inventory, beforeBag.Inventory);
      assert.equal((await saved()).Money, beforeBag.Money);
      assert.deepEqual(await vault(), beforeVault);
      assert.deepEqual(await state(), beforeLease);
      await f.db.raw("DROP TRIGGER reject_vault ON warehouse");
      await f.db.raw("DROP FUNCTION public.reject_vault()");
      const withdrawals = await Promise.all(Array.from({ length: 8 }, () => f.store.vaultMove(withdrawal)));
      assert.ok(withdrawals.every((r) => r.ok && r.revision === 2 && r.fee === 400 && r.Money === 600));
      assert.deepEqual((await saved()).Inventory, before.Inventory);
      assert.equal((await saved()).Money, 600);
      assert.deepEqual((await vault()).Items, Buffer.alloc(1200, 255));
      assert.deepEqual((await vault()).Items00, inactive);
      assert.equal((await f.db.withSchema("mu_runtime").table("item_serials").count("* as n"))[0]!.n, "3");
      const next = { ...request, request: randomUUID(), revision: 2, vaultHash: withdrawals[0]!.vaultHash };
      await f.db("warehouse").where("AccountID", "Audio").update({ Money: 50 });
      await assert.rejects(f.store.vaultMove(next), { status: 409 });
      await assert.rejects(f.store.vaultMove(withdrawal), { status: 409 });
      assert.deepEqual((await saved()).Inventory, before.Inventory);
      const validVault = await vault();
      for (const patch of [{ pw: -1 }, { DbVersion: 0 }, { Items: Buffer.alloc(11) }]) {
        const write = () =>
          f
            .db("warehouse")
            .where("AccountID", "Audio")
            .update({ ...validVault, ...patch });
        if ("Items" in patch || "DbVersion" in patch) {
          await assert.rejects(write(), { code: "22023" });
        } else {
          await write();
          await assert.rejects(f.store.vault(f.input), { status: 409 });
        }
      }
      await assert.rejects(f.db("warehouse").insert({ AccountID: "Audio" }), { code: "23505" });
    } finally {
      await f.close();
    }
  },
);
test(
  "authenticated internal HTTP vault routes preserve lease ownership and do not claim client admission",
  { timeout: 15000 },
  async () => {
    const f = await setup();
    try {
      const call = (path: string, input: unknown, authorized = true) =>
        fetch(f.dataUrl + "/characters/" + path, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(authorized ? { authorization: "Bearer " + f.secret } : {}),
          },
          body: JSON.stringify(input),
        });
      assert.equal((await call("vault", f.input, false)).status, 401);
      assert.equal((await call("vault", { ...f.input, account: "Other" })).status, 403);
      const opened = await call("vault", f.input);
      assert.equal(opened.status, 200);
      const initial = (await opened.json()) as any;
      const request = {
        ...f.input,
        request: randomUUID(),
        revision: 0,
        vaultHash: initial.vaultHash,
        sourceLocation: 0,
        destinationLocation: 2,
        source: 12,
        destination: 0,
        item: wireItem(testInventory().subarray(120, 130)).toString("hex"),
      };
      const contenders = [request, { ...request, request: randomUUID() }];
      const responses = await Promise.all(contenders.map((candidate) => call("vault-move", candidate)));
      assert.deepEqual(responses.map((response) => response.status).sort(), [200, 409]);
      const winner = responses.findIndex((response) => response.status === 200);
      const committed = (await responses[winner]!.json()) as any;
      assert.equal(committed.ok, true);
      assert.equal(committed.revision, 1);
      const retry = await call("vault-move", contenders[winner]!);
      assert.equal(retry.status, 200);
      assert.deepEqual(await retry.json(), committed);
      assert.equal((await call("vault-move", { ...request, request: randomUUID() })).status, 409);
      // Legacy casing must resolve to the existing vault, not create an empty one.
      await f.db("warehouse").where("AccountID", "Audio").update({ AccountID: "aUdIo" });
      const same = await f.store.vault(f.input);
      assert.equal(same.vaultHash, committed.vaultHash);
      const withdrawn = await call("vault-move", {
        ...request,
        request: randomUUID(),
        revision: 1,
        vaultHash: same.vaultHash,
        sourceLocation: 2,
        destinationLocation: 0,
        source: 0,
        destination: 12,
      });
      assert.equal(withdrawn.status, 200);
      const final = (await withdrawn.json()) as any;
      assert.equal(final.ok, true);
      assert.equal(final.Money, 600);
      assert.deepEqual((await f.db("warehouse").first()).Items, Buffer.alloc(1200, 255));
      assert.equal((await f.db("warehouse").count("* as n"))[0]!.n, "1");
      assert.equal((await f.db("warehouse").first()).AccountID, "aUdIo");
      await assert.rejects(f.db("warehouse").insert({ AccountID: "AUDIO" }), { code: "23505" });
    } finally {
      await f.close();
    }
  },
);
test(
  "warehouse uniqueness migration refuses legacy duplicate rows without deleting either copy",
  { timeout: 15000 },
  async () => {
    const { nativePostgres } = await import("../../../tools/testing/native-postgres.mjs"),
      { createDatabase } = await import("../src/database/client.ts"),
      { up: createLegacyWarehouse } = await import("../database/knex/024-create-warehouse.ts"),
      pg = await nativePostgres(),
      db = createDatabase(pg.connection, 2);
    try {
      // Actual pre029 table, without later triggers masking the uniqueness audit.
      await db.transaction((trx) => createLegacyWarehouse(trx));
      await db("warehouse").insert([
        { AccountID: "Audio", Money: 12 },
        { AccountID: "Audio", Money: 34 },
      ]);
      await assert.rejects(
        db.transaction((trx) => enforceAccountUnique(trx)),
        { code: "23505" },
      );
      assert.deepEqual(
        (await db("warehouse").where("AccountID", "Audio").orderBy("Money")).map((row) => row.Money),
        [12, 34],
      );
    } finally {
      await db.destroy();
      await pg.close();
    }
  },
);
