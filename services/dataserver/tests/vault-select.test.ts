import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readVaultCommandSettings } from "../src/config/vault-command.ts";
import { readItemCatalog } from "../src/items/catalog.ts";
import { Characters } from "../src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { worldFixture } from "../../gameserver/tests/world-fixture.ts";
import { testItem } from "./item-fixtures.ts";
const root = "/home/zdev/Downloads/muserver 97d+99i/Data";
async function setup(env: NodeJS.ProcessEnv = {}) {
  const f = await worldFixture();
  try {
    const store = new Characters(f.db, await readItemCatalog(root), undefined, readVaultCommandSettings(env)),
      owner = randomUUID(),
      connection = randomUUID(),
      login = await new Sessions(f.db, f.secret).login({
        account: "Audio",
        password: "TestPass",
        owner,
        connection,
        ip: "127.0.0.1",
        server: "SelectVault",
      });
    if (login.result !== 1) throw Error("login failed");
    const lease = { account: login.account, owner, connection, token: login.token };
    await store.create({ ...lease, name: "VaultHero", classCode: 0 });
    await f.db("Character").where("Name", "VaultHero").update({ Money: 300000, cLevel: 100 });
    const selected = await store.select({ ...lease, name: "VaultHero" }),
      active = Buffer.alloc(1200, 255),
      target = Buffer.alloc(1200, 255),
      stale = Buffer.alloc(1200, 255);
    testItem(0, 42).copy(active, 0);
    testItem(1, 43).copy(target, 10);
    testItem(2, 44).copy(stale, 20);
    await f.db("warehouse").insert({
      AccountID: "Audio",
      DbVersion: 1,
      MultiVault: 1,
      Items: active,
      Items01: stale,
      Items02: target,
      Money: 500,
      pw: 1234,
    });
    const request = { ...lease, name: "VaultHero", epoch: selected.epoch, request: randomUUID(), revision: 0, bank: 2 };
    return { ...f, store, request, active, target, stale };
  } catch (e) {
    await f.close();
    throw e;
  }
}
test("vault command policy rejects blank/invalid values and keeps DarksTeam supported defaults", () => {
  assert.deepEqual(readVaultCommandSettings(), {
    enabled: true,
    minLevel: 1,
    price: 100000,
    maxBank: 3,
    maxZen: 100000000,
    onlyGm: false,
    onlyVip: false,
    minResets: 0,
    requiredCredits: 0,
  });
  for (const [name, bad] of Object.entries({
    MU_VAULT_COMMAND_ENABLED: "2",
    MU_VAULT_COMMAND_MIN_LEVEL: "401",
    MU_VAULT_COMMAND_PRICE: "2000000001",
    MU_VAULT_COMMAND_MAX_VAULTS: "11",
    MU_VAULT_COMMAND_ONLY_GM: "2",
    MU_VAULT_COMMAND_ONLY_VIP: "2",
    MU_VAULT_COMMAND_MIN_RESETS: "2147483648",
    MU_VAULT_COMMAND_REQUIRED_CREDITS: "2147483648",
  })) {
    for (const value of ["", bad, "-1", "1.5", "NaN"]) assert.throws(() => readVaultCommandSettings({ [name]: value }));
  }
  assert.equal(readVaultCommandSettings({ MU_VAULT_COMMAND_PRICE: "0" }).price, 0);
  assert.equal(readVaultCommandSettings({ MU_VAULT_COMMAND_MAX_BANK: "10" }).maxBank, 10);
  assert.equal(
    readVaultCommandSettings({ MU_VAULT_COMMAND_MAX_BANK: "10", MU_VAULT_COMMAND_MAX_VAULTS: "2" }).maxBank,
    2,
  );
  assert.throws(() => readVaultCommandSettings({ MU_VAULT_COMMAND_MAX_BANK: "1.5" }));
});
test(
  "vault selection swaps logical banks atomically, pays once, preserves unrelated data and fences lost-response replays",
  { timeout: 15000 },
  async () => {
    const f = await setup();
    try {
      const { db, store, request } = f,
        old = await db("warehouse").first(),
        hero = await db("Character").first(),
        epoch = async () =>
          (await db.withSchema("mu_runtime").table("warehouse_bank_epochs").where("account_id", "audio").first()).epoch,
        oldEpoch = await epoch(),
        responses = await Promise.all(Array.from({ length: 8 }, () => store.vaultSelect(request)));
      assert.ok(
        responses.every(
          (r) => r.ok && r.reason === "selected" && r.revision === 1 && r.Money === 200000 && r.bank === 2,
        ),
      );
      assert.ok(responses.every((r) => r.vaultHash === responses[0].vaultHash));
      const row = await db("warehouse").first();
      assert.deepEqual(row.Items, f.target);
      assert.deepEqual(row.Items01, f.active);
      assert.deepEqual(row.Items02, f.target);
      assert.equal(row.MultiVault, 2);
      assert.equal(row.Money, old.Money);
      assert.equal(row.pw, old.pw);
      for (const field of [
        "Items00",
        "Items03",
        "Items04",
        "Items05",
        "Items06",
        "Items07",
        "Items08",
        "Items09",
        "Items10",
      ])
        assert.deepEqual(row[field], old[field]);
      assert.deepEqual((await db("Character").first()).Inventory, hero.Inventory);
      assert.notEqual(await epoch(), oldEpoch);
      const locations = await db.withSchema("mu_runtime").table("item_locations").orderBy("serial");
      assert.deepEqual(
        locations.map((r) => [Number(r.serial), r.bank]),
        [
          [42, 1],
          [43, 2],
        ],
      );
      assert.equal(
        (await db.withSchema("mu_runtime").table("item_serials").where("serial", 44)).length,
        1,
        "Discarded stale snapshots keep reservations",
      );
      await assert.rejects(store.vaultSelect({ ...request, bank: 3 }), { status: 409 });
      await assert.rejects(store.vaultSelect({ ...request, request: randomUUID() }), { status: 409 });
      await assert.rejects(store.vaultSelect({ ...request, epoch: randomUUID() }), { status: 403 });
      const currentEpoch = await epoch(),
        noop = await store.vaultSelect({ ...request, revision: 1, request: randomUUID() });
      assert.equal(noop.reason, "already_selected");
      assert.equal(noop.Money, 200000);
      assert.equal(noop.revision, 1);
      assert.equal(await epoch(), currentEpoch);
      const back = await store.vaultSelect({ ...request, revision: 1, request: randomUUID(), bank: 1 });
      assert.equal(back.Money, 100000);
      assert.deepEqual((await db("warehouse").first()).Items, f.active);
      const free = await store.vaultSelect({ ...request, revision: 2, request: randomUUID(), bank: 3 });
      assert.equal(free.Money, 0);
      assert.equal(free.ok, true);
      assert.equal((await db("warehouse").first()).Items.toString("hex"), "ff".repeat(1200));
    } finally {
      await f.close();
    }
  },
);
test(
  "vault selection SQL failure rolls back bank bytes, Zen, epoch, grant and receipt; competing revisions commit once",
  { timeout: 15000 },
  async () => {
    const f = await setup();
    try {
      const { db, store, request } = f,
        before = await db("warehouse").first(),
        hero = await db("Character").first(),
        marker = await db.withSchema("mu_runtime").table("warehouse_bank_epochs").first();
      const grant = Buffer.alloc(32, 7);
      await db
        .withSchema("mu_runtime")
        .table("session_leases")
        .where("account_id", "Audio")
        .update({ vault_authorization: grant });
      await db.raw(
        "CREATE FUNCTION public.reject_vault_select() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected bank failure'; END; $$",
      );
      await db.raw(
        'CREATE TRIGGER z_reject_bank AFTER UPDATE OF "MultiVault" ON public.warehouse FOR EACH ROW EXECUTE FUNCTION public.reject_vault_select()',
      );
      await assert.rejects(store.vaultSelect(request), { code: "P0001" });
      assert.deepEqual(await db("warehouse").first(), before);
      assert.deepEqual(await db("Character").first(), hero);
      assert.deepEqual(await db.withSchema("mu_runtime").table("warehouse_bank_epochs").first(), marker);
      assert.deepEqual(
        (await db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first())
          .vault_authorization,
        grant,
      );
      await db.raw("DROP TRIGGER z_reject_bank ON public.warehouse");
      const race = await Promise.allSettled([
        store.vaultSelect(request),
        store.vaultSelect({ ...request, request: randomUUID(), bank: 3 }),
      ]);
      assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
      assert.equal((await db("Character").first()).Money, 200000);
      assert.equal(
        (await db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first())
          .vault_authorization,
        null,
      );
    } finally {
      await f.close();
    }
  },
);
test("disabled/level/bank/funds limits refuse without charging or rotating banks", { timeout: 15000 }, async () => {
  const f = await setup();
  try {
    for (const [env, bank, reason] of [
      [{ MU_VAULT_COMMAND_ENABLED: "0" }, 2, "disabled"],
      [{ MU_VAULT_COMMAND_MIN_LEVEL: "101" }, 2, "level"],
      [{ MU_VAULT_COMMAND_MAX_BANK: "1" }, 2, "bank_limit"],
      [{ MU_VAULT_COMMAND_PRICE: "300001" }, 2, "money"],
    ] as const) {
      const store = new Characters(f.db, await readItemCatalog(root), undefined, readVaultCommandSettings(env));
      assert.equal((await store.vaultSelect({ ...f.request, request: randomUUID(), bank })).reason, reason);
    }
    assert.equal((await f.db("Character").first()).Money, 300000);
    assert.equal((await f.db("warehouse").first()).MultiVault, 1);
    await f.db("warehouse").where("AccountID", "Audio").delete();
    const disabled = new Characters(
      f.db,
      await readItemCatalog(root),
      undefined,
      readVaultCommandSettings({ MU_VAULT_COMMAND_ENABLED: "0" }),
    );
    assert.equal((await disabled.vaultSelect({ ...f.request, request: randomUUID() })).reason, "disabled");
    assert.equal((await f.db("warehouse")).length, 0, "Denied commands do not initialize storage");
    const created = await f.store.vaultSelect({ ...f.request, request: randomUUID() });
    assert.equal(created.ok, true);
    assert.equal(created.Money, 200000);
    assert.equal((await f.db("warehouse").first()).MultiVault, 2);
  } finally {
    await f.close();
  }
});

test(
  "all VaultCommand restriction fields use locked character/account state; RequiredCredits is eligibility only",
  { timeout: 15000 },
  async () => {
    const f = await setup();
    try {
      const settings = readVaultCommandSettings({
          MU_VAULT_COMMAND_ONLY_GM: "1",
          MU_VAULT_COMMAND_ONLY_VIP: "1",
          MU_VAULT_COMMAND_MIN_RESETS: "2",
          MU_VAULT_COMMAND_REQUIRED_CREDITS: "10",
        }),
        store = new Characters(f.db, await readItemCatalog(root), undefined, settings),
        attempt = () => store.vaultSelect({ ...f.request, request: randomUUID() });
      assert.equal((await attempt()).reason, "gm");
      await f.db("Character").where("Name", "VaultHero").update({ CtlCode: 8 });
      assert.equal((await attempt()).reason, "vip");
      await f
        .db("Character")
        .where("Name", "VaultHero")
        .update({ IsVip: 1, VipExpirationTime: f.db.raw("floor(extract(epoch from clock_timestamp()))::integer+60") });
      assert.equal((await attempt()).reason, "resets");
      await f.db("Character").where("Name", "VaultHero").update({ Resets: 2 });
      assert.equal((await attempt()).reason, "credits");
      await f.db("MEMB_CREDITS").insert({ memb___id: "Audio", credits: 10 });
      assert.equal((await attempt()).ok, true);
      assert.equal((await f.db("MEMB_CREDITS").where("memb___id", "Audio").first()).credits, 10);
    } finally {
      await f.close();
    }
  },
);
