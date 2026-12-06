import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resetCharacter } from "../src/reset.ts";
import { readResetCommandSettings } from "../src/config/reset-command.ts";
import { readResetRuleTables, parseResetRules } from "../src/config/reset-rules.ts";
import { characterTemplate } from "../src/character-template.ts";
import { Characters } from "../src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { worldFixture, listen } from "../../gameserver/tests/world-fixture.ts";
import { createDataServer } from "../src/server.ts";
type Mutable<T> = { -readonly [K in keyof T]: Mutable<T[K]> };
function editable<T>(value: T): Mutable<T> {
  return structuredClone(value) as Mutable<T>;
}
const enabled = readResetCommandSettings();
async function setup() {
  const f = await worldFixture();
  try {
    const rules = await readResetRuleTables("config/commands"),
      store = new Characters(f.db, undefined, undefined, undefined, undefined, rules),
      sessions = new Sessions(f.db, f.secret),
      owner = randomUUID(),
      connection = randomUUID(),
      login = await sessions.login({
        account: "Audio",
        password: "TestPass",
        owner,
        connection,
        ip: "127.0.0.1",
        server: "Reset",
      });
    if (login.result !== 1) throw Error("login failed");
    const lease = { account: login.account, owner, connection, token: login.token };
    await store.create({ ...lease, name: "ResetHero", classCode: 0 });
    await f.db("Character").where("Name", "ResetHero").update({
      cLevel: 300,
      Experience: 12345,
      Strength: 100,
      Dexterity: 100,
      Vitality: 100,
      Energy: 100,
      LevelUpPoint: 50,
      Money: 5000000,
      Life: 100,
      MaxLife: 444,
      Mana: 10,
      MaxMana: 798,
    });
    const selected = await store.select({ ...lease, name: "ResetHero" });
    return {
      ...f,
      store,
      sessions,
      rules,
      request: { ...lease, name: "ResetHero", epoch: selected.epoch, request: randomUUID(), revision: 0 },
    };
  } catch (error) {
    await f.close();
    throw error;
  }
}
function hero(Class = 0) {
  return {
    ...characterTemplate(Class & 0xf0)!,
    Class,
    cLevel: 300,
    Experience: 1000,
    Resets: 1,
    GrandResets: 3,
    Strength: 100,
    Dexterity: 100,
    Vitality: 100,
    Energy: 100,
    LevelUpPoint: 50,
    Money: 10000000,
    Life: 10,
    Mana: 5,
    MaxLife: 1000,
    MaxMana: 1000,
    IsVip: 0,
    VipExpirationTime: 0,
    CtlCode: 0,
    PkLevel: 3,
    PkCount: 0,
    PkTime: null,
  };
}
test("reset Enable uses source defaults, rejects invalid flags and is explicitly forwarded only to DataServer", () => {
  assert.deepEqual(enabled, { enabled: true });
  assert.equal(readResetCommandSettings({ MU_RESET_COMMAND_ENABLED: "0" }).enabled, false);
  for (const value of ["", "2", "true", "-1", " 1"])
    assert.throws(() => readResetCommandSettings({ MU_RESET_COMMAND_ENABLED: value }));
  const out = spawnSync(
    "docker",
    ["compose", "--env-file", "/dev/null", "--profile", "game", "config", "--format", "json"],
    {
      encoding: "utf8",
      timeout: 10000,
      env: { ...process.env, POSTGRES_PASSWORD: "reset-test", MU_RESET_COMMAND_ENABLED: "0" },
    },
  );
  assert.ifError(out.error);
  assert.equal(out.status, 0);
  const config = JSON.parse(out.stdout);
  assert.equal(config.services["data-server"].environment.MU_RESET_COMMAND_ENABLED, "0");
  assert.equal(config.services["game-server"].environment.MU_RESET_COMMAND_ENABLED, undefined);
});
test("documented point formulas and next-reset pricing preserve classes, VIP expiry, no-heal maxima and WORD limits", async () => {
  const rules = await readResetRuleTables("config/commands"),
    base = hero();
  for (const [formula, expected] of [
    [0, 1050],
    [1, 2050],
    [2, 2000],
    [3, 1000],
    [4, 1450],
    [7, 1400],
  ]) {
    const changed = editable(rules.reset);
    changed[0]!.normal.bonusPointsFormula = formula!;
    changed[0]!.normal.priceFormula = 1;
    const result = resetCharacter(base, base.Inventory, parseResetRules(changed), enabled, 100, 1000);
    assert.equal(result.ok, true);
    assert.equal(result.LevelUpPoint, expected);
    assert.equal(result.Money, 0, "price multiplier uses resulting reset2");
    assert.equal(result.Resets, 2);
    assert.equal(result.GrandResets, 3);
    assert.equal(result.credits, 120);
    assert.equal(result.Experience, 0);
    assert.equal(result.cLevel, 1);
    assert.equal(result.Life, 10);
    assert.equal(result.Mana, 5);
  }
  for (const Class of [0, 1, 16, 17, 32, 33, 48]) {
    const current = hero(Class),
      result = resetCharacter(current, current.Inventory, rules.reset, enabled, 0, 1000),
      template = characterTemplate(Class & 0xf0)!;
    assert.equal(result.ok, true);
    for (const field of ["Strength", "Dexterity", "Vitality", "Energy", "MaxLife", "MaxMana"] as const)
      assert.equal(result[field], template[field]);
    assert.equal(current.cLevel, 300, "calculation does not mutate input");
  }
  const vip = { ...base, IsVip: 1, VipExpirationTime: 1001 };
  assert.equal(resetCharacter(vip, vip.Inventory, rules.reset, enabled, 0, 1000).Money, 6000000);
  assert.equal(resetCharacter(vip, vip.Inventory, rules.reset, enabled, 0, 1001).Money, 5000000);
  const kept = editable(rules.reset);
  kept[0]!.normal.resetStats = 0;
  const retained = resetCharacter(base, base.Inventory, parseResetRules(kept), enabled, 0, 1000);
  assert.equal(retained.Vitality, 100);
  assert.equal(retained.MaxLife, 145);
  assert.equal(retained.MaxMana, 200);
  for (const patch of [{ Resets: 65 }, { Resets: 999 }, { Life: 0 }, { Money: 4999999 }])
    assert.equal(resetCharacter({ ...base, ...patch }, base.Inventory, rules.reset, enabled, 0, 1000).ok, false);
  assert.equal(resetCharacter(base, base.Inventory, rules.reset, enabled, 2147483640, 1000).reason, "numeric_limit");
});
test("unique class/current-range selection, prerequisites and unsupported policy fail closed", async () => {
  const rules = await readResetRuleTables("config/commands"),
    current = hero();
  assert.equal(resetCharacter(current, current.Inventory, [], enabled, 0, 1000).reason, "no_rule");
  assert.equal(
    resetCharacter(current, current.Inventory, [rules.reset[0]!, rules.reset[0]!], enabled, 0, 1000).reason,
    "ambiguous_rule",
  );
  assert.equal(resetCharacter(current, current.Inventory, rules.reset, { enabled: false }, 0, 1000).reason, "disabled");
  for (const [field, value] of [
    ["bonusPointsFormula", 5],
    ["bonusPointsFormula", 6],
  ] as const) {
    const changed = editable(rules.reset);
    changed[0]!.normal[field] = value;
    changed[0]!.requiredItem.count = 1;
    assert.equal(
      resetCharacter(current, current.Inventory, parseResetRules(changed), enabled, 0, 1000).reason,
      "unsupported_policy",
    );
  }
  const changed = editable(rules.reset);
  changed[0]!.clearPlayerKills = 1;
  const cleared = resetCharacter(current, current.Inventory, parseResetRules(changed), enabled, 0, 1000);
  assert.equal(cleared.ok, true);
  assert.deepEqual([cleared.PkLevel, cleared.PkCount, cleared.PkTime], [3, 0, 0]);
  changed[0]!.clearPlayerKills = 0;
  changed[0]!.classCode = 16;
  assert.equal(
    resetCharacter(current, current.Inventory, parseResetRules(changed), enabled, 0, 1000).reason,
    "no_rule",
  );
  changed[0]!.classCode = -1;
  changed[0]!.minResets = 2;
  assert.equal(
    resetCharacter(current, current.Inventory, parseResetRules(changed), enabled, 0, 1000).reason,
    "no_rule",
  );
  for (const mode of [1, 2]) {
    const row = editable(rules.reset);
    row[0]!.normal.requireEmptyInventory = mode;
    const inventory = Buffer.alloc(760, 255);
    Buffer.from("2000120000000000ffff", "hex").copy(inventory, mode === 1 ? 0 : 120);
    assert.equal(
      resetCharacter(current, inventory, parseResetRules(row), enabled, 0, 1000).reason,
      mode === 1 ? "equipment" : "inventory",
    );
    assert.equal(resetCharacter(current, Buffer.alloc(760, 255), parseResetRules(row), enabled, 0, 1000).ok, true);
  }
  for (const patch of [{ Resets: -1 }, { Strength: 32768 }, { Experience: null }, { IsVip: 2 }])
    assert.throws(() =>
      resetCharacter({ ...current, ...patch } as any, current.Inventory, rules.reset, enabled, 0, 1000),
    );
});
test(
  "concurrent same-ID reset commits fee, base stats, credit creation and receipt once while preserving unrelated state",
  { timeout: 20000 },
  async () => {
    const f = await setup();
    try {
      const before = await f.db("Character").first(),
        serials = await f.db.withSchema("mu_runtime").table("item_serials"),
        results = await Promise.all(Array.from({ length: 8 }, () => f.store.reset(f.request)));
      assert.ok(
        results.every(
          (r) =>
            r.ok &&
            r.reason === "reset" &&
            r.Money === 0 &&
            r.Resets === 1 &&
            r.LevelUpPoint === 1000 &&
            r.credits === 20 &&
            r.creditsAdded === 20 &&
            r.revision === 1,
        ),
      );
      const after = await f.db("Character").first();
      assert.equal(after.cLevel, 1);
      assert.equal(after.Experience, 0);
      assert.equal(after.Life, 60);
      assert.equal(after.Mana, 10);
      assert.equal(after.Strength, 18);
      assert.equal(after.MaxLife, 60);
      assert.equal(after.MaxMana, 60);
      for (const field of [
        "Class",
        "GrandResets",
        "Inventory",
        "MagicList",
        "Quest",
        "MapNumber",
        "MapPosX",
        "MapPosY",
        "MapDir",
        "PkLevel",
        "PkCount",
        "PkTime",
        "CtlCode",
      ])
        assert.deepEqual(after[field], before[field], field);
      assert.deepEqual(await f.db("MEMB_CREDITS"), [{ memb___id: "Audio", credits: 20 }]);
      assert.deepEqual(await f.db.withSchema("mu_runtime").table("item_serials"), serials);
      assert.equal((await f.db("warehouse")).length, 0);
      await assert.rejects(f.store.reset({ ...f.request, revision: 1 }), { status: 409 });
      await assert.rejects(f.store.reset({ ...f.request, request: randomUUID() }), { status: 409 });
      await assert.rejects(f.store.reset({ ...f.request, account: "Other" }), { status: 403 });
      await assert.rejects(f.store.reset({ ...f.request, epoch: randomUUID() }), { status: 403 });
      await assert.rejects(f.store.reset({ ...f.request, request: "bad" }), { status: 400 });
      await f.db("MEMB_CREDITS").update({ credits: 21 });
      await assert.rejects(f.store.reset(f.request), { status: 409 });
    } finally {
      await f.close();
    }
  },
);
test(
  "receipt failure rolls back hero, credits and revision; retry succeeds once and competing IDs cannot both reset",
  { timeout: 20000 },
  async () => {
    const f = await setup();
    try {
      const before = await f.db("Character").first(),
        receipt = await f.db.withSchema("mu_runtime").table("session_leases").first();
      await f.db.raw(
        "CREATE FUNCTION public.reject_reset_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected reset receipt failure'; END; $$",
      );
      await f.db.raw(
        "CREATE TRIGGER reject_reset AFTER UPDATE OF item_operation_id ON mu_runtime.session_leases FOR EACH ROW EXECUTE FUNCTION public.reject_reset_receipt()",
      );
      await assert.rejects(f.store.reset(f.request));
      assert.deepEqual(await f.db("Character").first(), before);
      assert.equal((await f.db("MEMB_CREDITS")).length, 0);
      assert.deepEqual(await f.db.withSchema("mu_runtime").table("session_leases").first(), receipt);
      await f.db.raw("DROP TRIGGER reject_reset ON mu_runtime.session_leases");
      const outcomes = await Promise.allSettled([
        f.store.reset(f.request),
        f.store.reset({ ...f.request, request: randomUUID() }),
      ]);
      assert.equal(outcomes.filter((r) => r.status === "fulfilled").length, 1);
      assert.equal((outcomes.find((r) => r.status === "rejected") as PromiseRejectedResult).reason.status, 409);
      assert.equal((await f.db("Character").first()).Resets, 1);
      assert.equal((await f.db("MEMB_CREDITS").first()).credits, 20);
      await f.store.leave(f.request);
      const newSelection = await f.store.select(f.request);
      await assert.rejects(f.store.reset(f.request), { status: 403 });
      assert.notEqual(newSelection.epoch, f.request.epoch);
    } finally {
      await f.close();
    }
  },
);
test(
  "SQL VIP clock, case-folded credit ownership, disabled/refused replay and authenticated HTTP reject without partial effects",
  { timeout: 20000 },
  async () => {
    const f = await setup();
    let app: ReturnType<typeof createDataServer> | undefined;
    try {
      await f.db("Character").where("Name", "ResetHero").update({ Money: 4000000, IsVip: 1, VipExpirationTime: 1 });
      const refused = await f.store.reset(f.request);
      assert.equal(refused.reason, "money");
      assert.equal(refused.revision, 0);
      assert.equal((await f.db("MEMB_CREDITS")).length, 0);
      assert.deepEqual(await f.store.reset(f.request), refused);
      await f.db("Character").where("Name", "ResetHero").update({ VipExpirationTime: 2147483647 });
      await f.db("MEMB_CREDITS").insert({ memb___id: "audio", credits: 100 });
      const disabled = new Characters(f.db, undefined, undefined, undefined, undefined, f.rules, { enabled: false });
      assert.equal((await disabled.reset({ ...f.request, request: randomUUID() })).reason, "disabled");
      app = createDataServer(f.store, f.secret, async () => true);
      const port = await listen(app.server),
        endpoint = `http://127.0.0.1:${port}/characters/reset`;
      const unauthorized = await fetch(endpoint, { method: "POST", body: JSON.stringify(f.request) });
      assert.equal(unauthorized.status, 401);
      await unauthorized.arrayBuffer();
      await f.db("MEMB_CREDITS").insert({ memb___id: "Audio", credits: 500 });
      await assert.rejects(f.store.reset({ ...f.request, request: randomUUID() }), { status: 409 });
      assert.equal((await f.db("Character").first()).Resets, 0);
      await f.db("MEMB_CREDITS").where("memb___id", "Audio").delete();
      const request = { ...f.request, request: randomUUID() },
        response = await fetch(endpoint, {
          method: "POST",
          headers: { authorization: `Bearer ${f.secret}`, "content-type": "application/json" },
          body: JSON.stringify(request),
        });
      assert.equal(response.status, 200);
      const result = await response.json();
      assert.equal(result.ok, true);
      assert.equal(result.Money, 0);
      assert.equal(result.credits, 120);
      assert.deepEqual(await f.db("MEMB_CREDITS"), [{ memb___id: "audio", credits: 120 }]);
      assert.equal((await f.store.reset(request)).credits, 120, "HTTP response loss retries the same receipt");
    } finally {
      await app?.close();
      await f.close();
    }
  },
);

test("requireItem consumes the required bag items, refuses a missing or stacking item and keeps equipment", async () => {
  const rules = await readResetRuleTables("config/commands"),
    current = hero(),
    rows = editable(rules.reset);
  rows[0]!.normal.requireItem = 1;
  rows[0]!.vip.requireItem = 1;
  // Jewel of Bless (group 14, index 13) +0, twice.
  rows[0]!.requiredItem = { group: 14, index: 13, name: "Jewel of Bless", level: 0, count: 2 };
  const parsed = parseResetRules(rows),
    bag = Buffer.alloc(760, 255),
    put = (slot: number, definition: number, level: number) => {
      bag.fill(0, slot * 10, slot * 10 + 10);
      bag[slot * 10] = definition & 255;
      bag[slot * 10 + 1] = level << 3;
      bag[slot * 10 + 7] = definition > 255 ? 128 : 0;
    };
  put(0, 14 * 32 + 13, 0); // worn slots are never consumed
  put(12, 14 * 32 + 13, 0);
  const missing = resetCharacter(current, bag, parsed, enabled, 0, 1000);
  assert.equal(missing.ok, false);
  assert.equal(missing.reason, "item");
  assert.equal((missing as { limit?: number }).limit, 2);
  assert.equal((missing as { itemName?: string }).itemName, "Jewel of Bless");
  assert.deepEqual(missing.itemSlots, []);
  put(13, 14 * 32 + 13, 1); // wrong level
  assert.equal(resetCharacter(current, bag, parsed, enabled, 0, 1000).reason, "item");
  put(14, 14 * 32 + 13, 0);
  const done = resetCharacter(current, bag, parsed, enabled, 0, 1000);
  assert.equal(done.ok, true);
  assert.deepEqual(done.itemSlots, [12, 14]);
  const after = Buffer.from(done.Inventory, "hex");
  assert.equal(after.subarray(0, 10).equals(bag.subarray(0, 10)), true, "worn slot kept");
  assert.equal(after.subarray(120, 130).equals(Buffer.alloc(10, 255)), true);
  assert.equal(after.subarray(130, 140).equals(bag.subarray(130, 140)), true, "wrong-level item kept");
  assert.equal(after.subarray(140, 150).equals(Buffer.alloc(10, 255)), true);
  rows[0]!.requiredItem = { group: 14, index: 3, name: "Large Healing Potion", level: 0, count: 1 };
  assert.equal(resetCharacter(current, bag, parseResetRules(rows), enabled, 0, 1000).reason, "unsupported_policy");
});
