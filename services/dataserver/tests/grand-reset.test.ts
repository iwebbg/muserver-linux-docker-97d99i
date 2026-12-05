import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { grandResetCharacter } from "../src/reset.ts";
import { readGrandResetCommandSettings } from "../src/config/reset-command.ts";
import { readResetRuleTables, parseResetRules } from "../src/config/reset-rules.ts";
import { characterTemplate } from "../src/character-template.ts";
import { Characters } from "../src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { createDataServer } from "../src/server.ts";
import { worldFixture, listen } from "../../gameserver/tests/world-fixture.ts";
type Mutable<T> = { -readonly [K in keyof T]: Mutable<T[K]> };
function editable<T>(value: T) {
  return structuredClone(value) as Mutable<T>;
}
const enabled = readGrandResetCommandSettings();
function hero(Class = 0) {
  return {
    ...characterTemplate(Class & 0xf0)!,
    Class,
    cLevel: 350,
    Experience: 12345,
    Resets: 55,
    GrandResets: 2,
    Strength: 100,
    Dexterity: 100,
    Vitality: 100,
    Energy: 100,
    LevelUpPoint: 50,
    Money: 15000000,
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
async function setup() {
  const f = await worldFixture();
  try {
    const rules = await readResetRuleTables("config/commands"),
      store = new Characters(f.db, undefined, undefined, undefined, undefined, rules),
      owner = randomUUID(),
      connection = randomUUID(),
      login = await new Sessions(f.db, f.secret).login({
        account: "Audio",
        password: "TestPass",
        owner,
        connection,
        ip: "127.0.0.1",
        server: "GrandReset",
      });
    if (login.result !== 1) throw Error("login failed");
    const lease = { account: login.account, owner, connection, token: login.token };
    await store.create({ ...lease, name: "GrandHero", classCode: 0 });
    await f.db("Character").where("Name", "GrandHero").update({
      cLevel: 350,
      Experience: 12345,
      Resets: 55,
      GrandResets: 2,
      Strength: 100,
      Dexterity: 100,
      Vitality: 100,
      Energy: 100,
      LevelUpPoint: 50,
      Money: 5000000,
    });
    const selected = await store.select({ ...lease, name: "GrandHero" });
    return {
      ...f,
      store,
      rules,
      request: { ...lease, name: "GrandHero", epoch: selected.epoch, request: randomUUID(), revision: 0 },
    };
  } catch (error) {
    await f.close();
    throw error;
  }
}
test("grandreset Enable and Syntax retain independent source defaults, fallback, collisions and explicit Compose ownership", async () => {
  assert.deepEqual(enabled, { enabled: true });
  for (const value of ["", "2", "true", "-1", " 1"])
    assert.throws(() => readGrandResetCommandSettings({ MU_GRAND_RESET_COMMAND_ENABLED: value }));
  assert.equal(
    readGrandResetCommandSettings({ MU_GRAND_RESET_COMMAND_ENABLED: "0", MU_RESET_COMMAND_ENABLED: "1" }).enabled,
    false,
  );
  const { readCommandSyntax } = await import("../../gameserver/src/config/commands.ts");
  assert.equal(readCommandSyntax().grandReset, "/grandreset");
  for (const text of ["", "   "])
    assert.equal(readCommandSyntax({ MU_GRAND_RESET_COMMAND_SYNTAX: text }).grandReset, "/grandreset");
  assert.equal(readCommandSyntax({ MU_GRAND_RESET_COMMAND_SYNTAX: "/rebirth " }).grandReset, "/rebirth");
  assert.throws(() => readCommandSyntax({ MU_GRAND_RESET_COMMAND_SYNTAX: "/RESET" }), /Duplicate/);
  assert.throws(() => readCommandSyntax({ MU_ADD_STR_SYNTAX: "/GRANDRESET" }), /Duplicate/);
  assert.throws(() => readCommandSyntax({ MU_GRAND_RESET_COMMAND_SYNTAX: "/bad name" }));
  const out = spawnSync(
    "docker",
    ["compose", "--env-file", "/dev/null", "--profile", "game", "config", "--format", "json"],
    {
      encoding: "utf8",
      timeout: 10000,
      env: {
        ...process.env,
        POSTGRES_PASSWORD: "grand-config-test",
        MU_GRAND_RESET_COMMAND_ENABLED: "0",
        MU_GRAND_RESET_COMMAND_SYNTAX: "/gr",
        MU_RESET_COMMAND_ENABLED: "1",
      },
    },
  );
  assert.ifError(out.error);
  assert.equal(out.status, 0);
  const config = JSON.parse(out.stdout),
    data = config.services["data-server"],
    game = config.services["game-server"];
  assert.equal(data.environment.MU_GRAND_RESET_COMMAND_ENABLED, "0");
  assert.equal(game.environment.MU_GRAND_RESET_COMMAND_ENABLED, undefined);
  assert.equal(game.environment.MU_GRAND_RESET_COMMAND_SYNTAX, "/gr");
  assert.equal(data.environment.MU_GRAND_RESET_COMMAND_SYNTAX, undefined);
  assert.equal(data.environment.MU_RESET_COMMAND_ENABLED, "1");
});
test("grandreset uses its own count, normal/VIP requirements, next-count formulas and exact reset consumption", async () => {
  const rules = await readResetRuleTables("config/commands"),
    base = hero();
  for (const [formula, expected] of [
    [0, 1050],
    [1, 3050],
    [2, 3000],
    [3, 1000],
    [4, 1450],
    [7, 1400],
  ]) {
    const rows = editable(rules.grandReset);
    rows[0]!.normal.bonusPoints = 1000;
    rows[0]!.normal.bonusPointsFormula = formula!;
    rows[0]!.normal.priceFormula = 1;
    const result = grandResetCharacter(base, base.Inventory, parseResetRules(rows, true), enabled, 100, 1000);
    assert.equal(result.ok, true);
    assert.equal(result.reason, "grand_reset");
    assert.equal(result.GrandResets, 3);
    assert.equal(result.Resets, 5);
    assert.equal(result.Money, 0);
    assert.equal(result.LevelUpPoint, expected);
    assert.equal(result.credits, 1100);
    assert.equal(result.Experience, 0);
    assert.equal(result.cLevel, 1);
    assert.equal(result.Life, 10);
    assert.equal(result.Mana, 5);
  }
  for (const Class of [0, 1, 16, 17, 32, 33, 48]) {
    const current = hero(Class),
      result = grandResetCharacter(current, current.Inventory, rules.grandReset, enabled, 0, 1000),
      baseStats = characterTemplate(Class & 0xf0)!;
    assert.equal(result.LevelUpPoint, 0, "source formula3/bonus0 replaces points");
    for (const key of ["Strength", "Dexterity", "Vitality", "Energy", "MaxLife", "MaxMana"] as const)
      assert.equal(result[key], baseStats[key]);
  }
  const ownerExample = { ...base, Resets: 51 };
  assert.equal(
    grandResetCharacter(ownerExample, ownerExample.Inventory, rules.grandReset, enabled, 0, 1000).Resets,
    1,
    "owner contract: 51 - 50 = 1",
  );
  const vip = { ...base, cLevel: 330, Resets: 50, Money: 4000000, IsVip: 1, VipExpirationTime: 1001 };
  const accepted = grandResetCharacter(vip, vip.Inventory, rules.grandReset, enabled, 0, 1000);
  assert.equal(accepted.ok, true);
  assert.equal(accepted.Resets, 0);
  assert.equal(accepted.Money, 0);
  assert.equal(grandResetCharacter(vip, vip.Inventory, rules.grandReset, enabled, 0, 1001).reason, "level");
  const differing = editable(rules.grandReset);
  differing[0]!.vip.requiredResets = 40;
  assert.equal(grandResetCharacter(vip, vip.Inventory, parseResetRules(differing, true), enabled, 0, 1000).Resets, 10);
  assert.equal(base.Resets, 55, "calculator preserves input");
});
test("grandreset refuses missing/overlapping ranges, level/reset thresholds, unsupported flags and numeric limits", async () => {
  const rules = await readResetRuleTables("config/commands"),
    base = hero();
  for (const [patch, reason] of [
    [{ Resets: 49 }, "resets"],
    [{ GrandResets: 999 }, "reset_limit"],
    [{ cLevel: 349 }, "level"],
    [{ Money: 4999999 }, "money"],
    [{ Life: 0 }, "dead"],
  ] as const)
    assert.equal(
      grandResetCharacter({ ...base, ...patch }, base.Inventory, rules.grandReset, enabled, 0, 1000).reason,
      reason,
    );
  assert.equal(grandResetCharacter(base, base.Inventory, [], enabled, 0, 1000).reason, "no_rule");
  assert.equal(
    grandResetCharacter(base, base.Inventory, [...rules.grandReset, ...rules.grandReset], enabled, 0, 1000).reason,
    "ambiguous_rule",
  );
  assert.equal(
    grandResetCharacter(base, base.Inventory, rules.grandReset, { enabled: false }, 0, 1000).reason,
    "disabled",
  );
  assert.equal(
    grandResetCharacter(base, base.Inventory, rules.grandReset, enabled, 2147483000, 1000).reason,
    "numeric_limit",
  );
  for (const [key, value] of [
    ["bonusPointsFormula", 5],
    ["bonusPointsFormula", 6],
    ["clearInventory", 1],
    ["requireItem", 1],
  ] as const) {
    const rows = editable(rules.grandReset);
    rows[0]!.normal[key] = value;
    rows[0]!.requiredItem.count = 1;
    assert.equal(
      grandResetCharacter(base, base.Inventory, parseResetRules(rows, true), enabled, 0, 1000).reason,
      "unsupported_policy",
    );
  }
  const rows = editable(rules.grandReset);
  rows[0]!.normal.bonusPoints = 65536;
  assert.equal(
    grandResetCharacter(base, base.Inventory, parseResetRules(rows, true), enabled, 0, 1000).reason,
    "numeric_limit",
  );
  rows[0]!.normal.bonusPoints = 0;
  rows[0]!.minGrandResets = 3;
  assert.equal(
    grandResetCharacter(base, base.Inventory, parseResetRules(rows, true), enabled, 0, 1000).reason,
    "no_rule",
  );
  rows[0]!.minGrandResets = 0;
  rows[0]!.classCode = 16;
  assert.equal(
    grandResetCharacter(base, base.Inventory, parseResetRules(rows, true), enabled, 0, 1000).reason,
    "no_rule",
  );
});
test(
  "grandreset replay commits resets/fee/credits once and cannot be reused as reset or in a new epoch",
  { timeout: 20000 },
  async () => {
    const f = await setup();
    try {
      const before = await f.db("Character").first(),
        outcomes = await Promise.all(Array.from({ length: 8 }, () => f.store.grandReset(f.request)));
      assert.ok(
        outcomes.every(
          (r) =>
            r.ok && r.GrandResets === 3 && r.Resets === 5 && r.credits === 1000 && r.Money === 0 && r.revision === 1,
        ),
      );
      const after = await f.db("Character").first();
      assert.equal(after.cLevel, 1);
      assert.equal(after.LevelUpPoint, 0);
      assert.equal(after.Strength, 18);
      for (const key of [
        "Inventory",
        "MagicList",
        "Quest",
        "MapNumber",
        "MapPosX",
        "MapPosY",
        "Class",
        "PkLevel",
        "PkCount",
        "PkTime",
      ])
        assert.deepEqual(after[key], before[key]);
      assert.deepEqual(await f.db("MEMB_CREDITS"), [{ memb___id: "Audio", credits: 1000 }]);
      await assert.rejects(f.store.reset(f.request), { status: 409 });
      await assert.rejects(f.store.grandReset({ ...f.request, revision: 1 }), { status: 409 });
      await assert.rejects(f.store.grandReset({ ...f.request, request: randomUUID() }), { status: 409 });
      await assert.rejects(f.store.grandReset({ ...f.request, account: "Other" }), { status: 403 });
      await f.store.leave(f.request);
      await f.store.select(f.request);
      await assert.rejects(f.store.grandReset(f.request), { status: 403 });
    } finally {
      await f.close();
    }
  },
);
test(
  "grandreset SQL receipt failure rolls back hero and credits; competing requests spend exactly once",
  { timeout: 20000 },
  async () => {
    const f = await setup();
    try {
      await f.db("MEMB_CREDITS").insert({ memb___id: "audio", credits: 100 });
      const before = await f.db("Character").first(),
        receipt = await f.db.withSchema("mu_runtime").table("session_leases").first();
      await f.db.raw(
        "CREATE FUNCTION public.reject_grand() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected grand reset failure'; END; $$",
      );
      await f.db.raw(
        "CREATE TRIGGER reject_grand AFTER UPDATE OF item_operation_id ON mu_runtime.session_leases FOR EACH ROW EXECUTE FUNCTION public.reject_grand()",
      );
      await assert.rejects(f.store.grandReset(f.request));
      assert.deepEqual(await f.db("Character").first(), before);
      assert.equal((await f.db("MEMB_CREDITS").first()).credits, 100);
      assert.deepEqual(await f.db.withSchema("mu_runtime").table("session_leases").first(), receipt);
      await f.db.raw("DROP TRIGGER reject_grand ON mu_runtime.session_leases");
      const outcomes = await Promise.allSettled([
        f.store.grandReset(f.request),
        f.store.grandReset({ ...f.request, request: randomUUID() }),
      ]);
      assert.equal(outcomes.filter((r) => r.status === "fulfilled").length, 1);
      assert.equal((outcomes.find((r) => r.status === "rejected") as PromiseRejectedResult).reason.status, 409);
      assert.deepEqual(await f.db("MEMB_CREDITS"), [{ memb___id: "audio", credits: 1100 }]);
    } finally {
      await f.close();
    }
  },
);
test(
  "grandreset HTTP authentication and independent Enable gate deny without mutation",
  { timeout: 20000 },
  async () => {
    const f = await setup();
    let app: ReturnType<typeof createDataServer> | undefined;
    try {
      const disabled = new Characters(
        f.db,
        undefined,
        undefined,
        undefined,
        undefined,
        f.rules,
        { enabled: true },
        { enabled: false },
      );
      app = createDataServer(disabled, f.secret, async () => true);
      const url = `http://127.0.0.1:${await listen(app.server)}/characters/grand-reset`,
        before = await f.db("Character").first();
      const denied = await fetch(url, { method: "POST", body: JSON.stringify(f.request) });
      assert.equal(denied.status, 401);
      await denied.arrayBuffer();
      const response = await fetch(url, {
        method: "POST",
        headers: { authorization: `Bearer ${f.secret}` },
        body: JSON.stringify(f.request),
      });
      assert.equal(response.status, 200);
      assert.equal((await response.json()).reason, "disabled");
      assert.deepEqual(await f.db("Character").first(), before);
      assert.equal((await f.db("MEMB_CREDITS")).length, 0);
      await assert.rejects(f.store.grandReset({ ...f.request, request: "bad" }), { status: 400 });
    } finally {
      await app?.close();
      await f.close();
    }
  },
);
