import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { clearPk } from "../src/pk-clear.ts";
import { readPkClearSettings } from "../src/config/pk-clear.ts";
import { Characters } from "../src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { createDataServer } from "../src/server.ts";
import { worldFixture, listen } from "../../gameserver/tests/world-fixture.ts";
const policy = readPkClearSettings();
function configured(db: any, settings = policy) {
  return new Characters(db, undefined, undefined, undefined, undefined, undefined, undefined, undefined, settings);
}
async function setup() {
  const f = await worldFixture();
  try {
    const store = configured(f.db),
      owner = randomUUID(),
      connection = randomUUID(),
      login = await new Sessions(f.db, f.secret).login({
        account: "Audio",
        password: "TestPass",
        owner,
        connection,
        ip: "127.0.0.1",
        server: "PkClear",
      });
    if (login.result !== 1) throw Error("login failed");
    const lease = { account: login.account, owner, connection, token: login.token };
    await store.create({ ...lease, name: "PkHero", classCode: 0 });
    await f
      .db("Character")
      .where("Name", "PkHero")
      .update({ cLevel: 100, Money: 100000, PkLevel: 6, PkCount: 4, PkTime: 12345 });
    const selected = await store.select({ ...lease, name: "PkHero" });
    return {
      ...f,
      store,
      request: { ...lease, name: "PkHero", epoch: selected.epoch, request: randomUUID(), revision: 0 },
    };
  } catch (error) {
    await f.close();
    throw error;
  }
}
test("PKClearCommand retains every numeric source default and validates policy before startup", () => {
  assert.deepEqual(policy, {
    enabled: true,
    minLevel: 100,
    price: 100000,
    zenFormula: 0,
    onlyGm: false,
    onlyVip: false,
  });
  for (const [name, high] of Object.entries({
    MU_PK_CLEAR_COMMAND_ENABLED: "2",
    MU_PK_CLEAR_COMMAND_MIN_LEVEL: "401",
    MU_PK_CLEAR_COMMAND_PRICE: "2000000001",
    MU_PK_CLEAR_COMMAND_ZEN_FORMULA: "3",
    MU_PK_CLEAR_COMMAND_ONLY_GM: "2",
    MU_PK_CLEAR_COMMAND_ONLY_VIP: "2",
  }))
    for (const value of ["", "-1", "1.5", "NaN", " 1", high])
      assert.throws(() => readPkClearSettings({ [name]: value }));
});
test("PK clear formulas use current PK level/count with safe limits, source gates and no charge to non-killers", () => {
  const hero = {
    cLevel: 100,
    Money: 1000000,
    PkLevel: 6,
    PkCount: 4,
    PkTime: 12345,
    CtlCode: 0,
    IsVip: 0,
    VipExpirationTime: 0,
  };
  for (const [formula, price] of [
    [0, 100000],
    [1, 600000],
    [2, 400000],
  ]) {
    const result = clearPk(hero, { ...policy, zenFormula: formula! }, 1000);
    assert.equal(result.Money, 1000000 - price!);
    assert.equal(result.ok, true);
    assert.deepEqual([result.PkLevel, result.PkCount, result.PkTime], [3, 0, 0]);
  }
  for (const [patch, settings, reason] of [
    [{}, { ...policy, enabled: false }, "disabled"],
    [{ cLevel: 99 }, policy, "level"],
    [{ CtlCode: 32 }, { ...policy, onlyGm: true }, "gm"],
    [{ IsVip: 1, VipExpirationTime: 1000 }, { ...policy, onlyVip: true }, "vip"],
    [{ PkLevel: 3 }, policy, "no_kills"],
    [{ PkLevel: 1, PkCount: -3 }, policy, "no_kills"],
    [{ Money: 99999 }, policy, "money"],
    [{}, { ...policy, zenFormula: 1, price: 2000000000 }, "price_limit"],
  ] as const) {
    const current = { ...hero, ...patch },
      result = clearPk(current, settings, 1000);
    assert.equal(result.reason, reason);
    assert.equal(result.ok, false);
    assert.deepEqual(
      [result.Money, result.PkLevel, result.PkCount, result.PkTime],
      [current.Money, current.PkLevel, current.PkCount, current.PkTime],
    );
  }
  assert.equal(
    clearPk(
      { ...hero, CtlCode: 8, IsVip: 1, VipExpirationTime: 1001 },
      { ...policy, onlyGm: true, onlyVip: true },
      1000,
    ).ok,
    true,
  );
  assert.equal(
    clearPk({ ...hero, Money: 100000, PkCount: null, PkTime: null }, { ...policy, zenFormula: 2 }, 1000).Money,
    0,
  );
  assert.equal(clearPk({ ...hero, Money: 0 }, { ...policy, price: 0 }, 1000).ok, true);
  for (const patch of [{ PkCount: 1.5 }, { PkTime: 2147483648 }, { PkLevel: 7 }, { Money: -1 }])
    assert.throws(() => clearPk({ ...hero, ...patch }, policy, 1000));
});
test(
  "PK clear concurrent replay spends once, preserves every unrelated column and rejects changed IDs/epochs/state",
  { timeout: 20000 },
  async () => {
    const f = await setup();
    try {
      const before = await f.db("Character").first(),
        outcomes = await Promise.all(Array.from({ length: 8 }, () => f.store.pkClear(f.request)));
      assert.ok(
        outcomes.every(
          (r) => r.ok && r.Money === 0 && r.PkLevel === 3 && r.PkCount === 0 && r.PkTime === 0 && r.revision === 1,
        ),
      );
      const after = await f.db("Character").first();
      const { Money, PkLevel, PkCount, PkTime, ...unchanged } = after,
        { Money: oldMoney, PkLevel: oldLevel, PkCount: oldCount, PkTime: oldTime, ...oldUnchanged } = before;
      assert.deepEqual(unchanged, oldUnchanged);
      assert.equal((await f.db("MEMB_CREDITS")).length, 0);
      await assert.rejects(f.store.pkClear({ ...f.request, revision: 1 }), { status: 409 });
      await assert.rejects(f.store.pkClear({ ...f.request, request: randomUUID() }), { status: 409 });
      await assert.rejects(f.store.pkClear({ ...f.request, account: "Other" }), { status: 403 });
      await assert.rejects(f.store.pkClear({ ...f.request, epoch: randomUUID() }), { status: 403 });
      await assert.rejects(f.store.reset(f.request), { status: 409 });
      await f.db("Character").where("Name", "PkHero").update({ PkTime: 1 });
      await assert.rejects(f.store.pkClear(f.request), { status: 409 });
      await assert.rejects(f.store.pkClear({ ...f.request, request: "bad" }), { status: 400 });
    } finally {
      await f.close();
    }
  },
);
test("PK clear receipt failure rolls back fee and PK; competing IDs cannot both pay", { timeout: 20000 }, async () => {
  const f = await setup();
  try {
    const before = await f.db("Character").first(),
      receipt = await f.db.withSchema("mu_runtime").table("session_leases").first();
    await f.db.raw(
      "CREATE FUNCTION public.reject_pk_clear() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected PK clear failure'; END; $$",
    );
    await f.db.raw(
      "CREATE TRIGGER reject_pk_clear AFTER UPDATE OF item_operation_id ON mu_runtime.session_leases FOR EACH ROW EXECUTE FUNCTION public.reject_pk_clear()",
    );
    await assert.rejects(f.store.pkClear(f.request));
    assert.deepEqual(await f.db("Character").first(), before);
    assert.deepEqual(await f.db.withSchema("mu_runtime").table("session_leases").first(), receipt);
    await f.db.raw("DROP TRIGGER reject_pk_clear ON mu_runtime.session_leases");
    const outcomes = await Promise.allSettled([
      f.store.pkClear(f.request),
      f.store.pkClear({ ...f.request, request: randomUUID() }),
    ]);
    assert.equal(outcomes.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal((outcomes.find((r) => r.status === "rejected") as PromiseRejectedResult).reason.status, 409);
  } finally {
    await f.close();
  }
});
test(
  "PK clear uses locked GM/VIP state and database clock; HTTP auth and disabled gates preserve the hero",
  { timeout: 20000 },
  async () => {
    const f = await setup();
    let app: ReturnType<typeof createDataServer> | undefined;
    try {
      const gated = configured(f.db, { ...policy, onlyGm: true, onlyVip: true });
      assert.equal((await gated.pkClear(f.request)).reason, "gm");
      await f.db("Character").where("Name", "PkHero").update({ CtlCode: 8, IsVip: 1, VipExpirationTime: 1 });
      assert.equal((await gated.pkClear({ ...f.request, request: randomUUID() })).reason, "vip");
      await f.db("Character").where("Name", "PkHero").update({ VipExpirationTime: 2147483647 });
      const disabled = configured(f.db, { ...policy, enabled: false });
      assert.equal((await disabled.pkClear({ ...f.request, request: randomUUID() })).reason, "disabled");
      app = createDataServer(gated, f.secret, async () => true);
      const url = `http://127.0.0.1:${await listen(app.server)}/characters/pk-clear`;
      const bad = await fetch(url, { method: "POST", body: JSON.stringify(f.request) });
      assert.equal(bad.status, 401);
      await bad.arrayBuffer();
      const response = await fetch(url, {
        method: "POST",
        headers: { authorization: `Bearer ${f.secret}` },
        body: JSON.stringify({ ...f.request, request: randomUUID() }),
      });
      assert.equal(response.status, 200);
      assert.equal((await response.json()).ok, true);
      assert.equal((await f.db("Character").first()).Money, 0);
    } finally {
      await app?.close();
      await f.close();
    }
  },
);
