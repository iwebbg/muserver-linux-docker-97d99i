import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { resetCharacter, grandResetCharacter, resetPkFields } from "../src/reset.ts";
import { readResetRuleTables, parseResetRules } from "../src/config/reset-rules.ts";
import type { ResetRuleTables } from "../src/config/reset-rules.ts";
import { characterTemplate } from "../src/character-template.ts";
import { Characters } from "../src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { worldFixture } from "../../gameserver/tests/world-fixture.ts";
function configured(rules: ResetRuleTables, clear: number, empty = 0): ResetRuleTables {
  const reset = JSON.parse(JSON.stringify(rules.reset)),
    grand = JSON.parse(JSON.stringify(rules.grandReset));
  for (const row of [...reset, ...grand]) {
    row.clearPlayerKills = clear;
    row.normal.requireEmptyInventory = empty;
    row.vip.requireEmptyInventory = empty;
  }
  return { reset: parseResetRules(reset), grandReset: parseResetRules(grand, true) };
}
async function setup(grand: boolean, classCode = 0) {
  const f = await worldFixture();
  try {
    const rules = await readResetRuleTables("config/commands"),
      active = configured(rules, 1),
      store = new Characters(f.db, undefined, undefined, undefined, undefined, active),
      owner = randomUUID(),
      connection = randomUUID(),
      login = await new Sessions(f.db, f.secret).login({
        account: "Audio",
        password: "TestPass",
        owner,
        connection,
        ip: "127.0.0.1",
        server: "ResetPk",
      });
    if (login.result !== 1) throw Error("login failed");
    const lease = { account: login.account, owner, connection, token: login.token };
    await store.create({ ...lease, name: "PkReset", classCode });
    await f
      .db("Character")
      .where("Name", "PkReset")
      .update({ cLevel: 350, Resets: 51, GrandResets: 2, Money: 5000000, PkLevel: 6, PkCount: 7, PkTime: 12345 });
    const selected = await store.select({ ...lease, name: "PkReset" });
    const request = { ...lease, name: "PkReset", epoch: selected.epoch, request: randomUUID(), revision: 0 };
    const apply = (target: Characters, input = request) => (grand ? target.grandReset(input) : target.reset(input));
    return { ...f, rules, store, request, apply };
  } catch (error) {
    await f.close();
    throw error;
  }
}
test("clearPlayerKills is opt-in per rule, normal/VIP both normalize3/0/0, and legacy null/signed values survive flag0", async () => {
  const rules = await readResetRuleTables("config/commands"),
    base = {
      ...characterTemplate(0)!,
      cLevel: 350,
      Experience: 12345,
      Resets: 51,
      GrandResets: 2,
      LevelUpPoint: 100,
      Money: 5000000,
      CtlCode: 0,
      IsVip: 0,
      VipExpirationTime: 2000,
      PkLevel: 6,
      PkCount: 4,
      PkTime: 12345,
    };
  for (const grand of [false, true])
    for (const IsVip of [0, 1])
      for (const pk of [
        { PkLevel: 6, PkCount: 4, PkTime: 12345 },
        { PkLevel: 1, PkCount: -3, PkTime: -1 },
        { PkLevel: null, PkCount: null, PkTime: null },
      ]) {
        const hero = { ...base, ...pk, IsVip };
        for (const flag of [0, 1]) {
          const active = configured(rules, flag),
            result = grand
              ? grandResetCharacter(hero, hero.Inventory, active.grandReset, { enabled: true }, 0, 1000)
              : resetCharacter(hero, hero.Inventory, active.reset, { enabled: true }, 0, 1000);
          assert.equal(result.ok, true);
          assert.deepEqual(
            resetPkFields.map((key) => result[key]),
            flag ? [3, 0, 0] : resetPkFields.map((key) => pk[key]),
          );
          assert.deepEqual(
            resetPkFields.map((key) => hero[key]),
            resetPkFields.map((key) => pk[key]),
          );
        }
        const active = configured(rules, 1),
          low = { ...hero, cLevel: 1 },
          denied = grand
            ? grandResetCharacter(low, low.Inventory, active.grandReset, { enabled: true }, 0, 1000)
            : resetCharacter(low, low.Inventory, active.reset, { enabled: true }, 0, 1000);
        assert.equal(denied.ok, false);
        assert.deepEqual(
          resetPkFields.map((key) => denied[key]),
          resetPkFields.map((key) => pk[key]),
        );
      }
  for (const bad of [undefined, NaN, 1.5, 2147483648, -2147483649])
    for (const key of resetPkFields)
      assert.throws(() =>
        resetCharacter({ ...base, [key]: bad } as any, base.Inventory, rules.reset, { enabled: true }, 0, 1000),
      );
});
for (const grand of [false, true])
  test(
    `${grand ? "grandreset" : "reset"} PK, rewards and counters roll back together; same-ID retries clear once and changed PK fences receipts`,
    { timeout: 20000 },
    async () => {
      const f = await setup(grand);
      try {
        const before = await f.db("Character").first(),
          receipt = await f.db.withSchema("mu_runtime").table("session_leases").first();
        await f.db.raw(
          "CREATE FUNCTION public.reject_pk_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected PK receipt failure'; END; $$",
        );
        await f.db.raw(
          "CREATE TRIGGER reject_pk_receipt AFTER UPDATE OF item_operation_id ON mu_runtime.session_leases FOR EACH ROW EXECUTE FUNCTION public.reject_pk_receipt()",
        );
        await assert.rejects(f.apply(f.store));
        assert.deepEqual(await f.db("Character").first(), before);
        assert.equal((await f.db("MEMB_CREDITS")).length, 0);
        assert.deepEqual(await f.db.withSchema("mu_runtime").table("session_leases").first(), receipt);
        await f.db.raw("DROP TRIGGER reject_pk_receipt ON mu_runtime.session_leases");
        const results = await Promise.all(Array.from({ length: 8 }, () => f.apply(f.store)));
        assert.ok(
          results.every((r) => r.ok && r.PkLevel === 3 && r.PkCount === 0 && r.PkTime === 0 && r.revision === 1),
        );
        const after = await f.db("Character").first();
        assert.deepEqual(
          resetPkFields.map((key) => after[key]),
          [3, 0, 0],
        );
        assert.equal(after.Resets, grand ? 1 : 52);
        assert.equal(after.GrandResets, grand ? 3 : 2);
        assert.equal((await f.db("MEMB_CREDITS").first()).credits, grand ? 1000 : 20);
        assert.deepEqual(after.Inventory, before.Inventory);
        assert.deepEqual(after.MagicList, before.MagicList);
        assert.equal(after.Money, 0);
        await f.db("Character").where("Name", "PkReset").update({ PkTime: 1 });
        await assert.rejects(f.apply(f.store), { status: 409 });
      } finally {
        await f.close();
      }
    },
  );
test(
  "empty-worn and empty-all prerequisites keep PK unchanged on refusal; bag bytes survive an eligible PK-clearing reset",
  { timeout: 20000 },
  async () => {
    for (const grand of [false, true]) {
      const f = await setup(grand, 16);
      try {
        const storeFor = (empty: number) =>
            new Characters(f.db, undefined, undefined, undefined, undefined, configured(f.rules, 1, empty)),
          before = await f.db("Character").first();
        assert.equal((await f.apply(storeFor(1))).reason, "equipment");
        assert.deepEqual(await f.db("Character").first(), before);
        const bag = Buffer.from(before.Inventory);
        bag.copy(bag, 120, 0, 10);
        bag.fill(255, 0, 10);
        await f.db("Character").where("Name", "PkReset").update({ Inventory: bag });
        const request = { ...f.request, request: randomUUID() };
        assert.equal((await f.apply(storeFor(2), request)).reason, "inventory");
        const denied = await f.db("Character").first();
        assert.deepEqual(
          resetPkFields.map((key) => denied[key]),
          [6, 7, 12345],
        );
        assert.equal(denied.Money, 5000000);
        assert.equal((await f.db("MEMB_CREDITS")).length, 0);
        const accepted = await f.apply(storeFor(1), { ...request, request: randomUUID() });
        assert.equal(accepted.ok, true);
        assert.equal(accepted.PkLevel, 3);
        assert.deepEqual((await f.db("Character").first()).Inventory, bag);
      } finally {
        await f.close();
      }
    }
  },
);
