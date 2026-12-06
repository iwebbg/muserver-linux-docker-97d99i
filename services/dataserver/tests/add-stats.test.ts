import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readAddCommandSettings } from "../src/config/add-command.ts";
import { addStats, statFields } from "../src/add-stats.ts";
import { characterTemplate } from "../src/character-template.ts";
import { worldFixture } from "../../gameserver/tests/world-fixture.ts";
import { Characters } from "../src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
const policy = readAddCommandSettings({ MU_ADD_COMMAND_MIN_LEVEL: "1", MU_ADD_COMMAND_PRICE: "100" });
async function fixture() {
  const f = await worldFixture();
  try {
    const store = new Characters(f.db, undefined, undefined, undefined, policy),
      owner = randomUUID(),
      connection = randomUUID(),
      login = await new Sessions(f.db, f.secret).login({
        account: "Audio",
        password: "TestPass",
        owner,
        connection,
        ip: "127.0.0.1",
        server: "AddStats",
      });
    if (login.result !== 1) throw Error("login failed");
    const lease = { account: login.account, owner, connection, token: login.token };
    await store.create({ ...lease, name: "StatHero", classCode: 0 });
    await f.db("Character").where("Name", "StatHero").update({ LevelUpPoint: 100, Money: 1000 });
    const selection = await store.select({ ...lease, name: "StatHero" });
    return {
      ...f,
      store,
      request: {
        ...lease,
        name: "StatHero",
        epoch: selection.epoch,
        request: randomUUID(),
        revision: 0,
        stat: 0,
        amount: 10,
      },
    };
  } catch (error) {
    await f.close();
    throw error;
  }
}
test("add policy validates defaults, flags, limits and refuses65535 stat mode without changing the legacy schema", () => {
  assert.deepEqual(readAddCommandSettings(), {
    enabled: true,
    minLevel: 50,
    price: 100000,
    maxPoints: 1000,
    maxStat: 32767,
    onlyGm: false,
    onlyVip: false,
  });
  const invalid = {
    MU_ADD_COMMAND_ENABLED: "2",
    MU_ADD_COMMAND_MIN_LEVEL: "401",
    MU_ADD_COMMAND_PRICE: "2000000001",
    MU_ADD_COMMAND_MAX_POINTS: "32768",
    MU_MAX_STAT: "65535",
    MU_ADD_COMMAND_ONLY_GM: "2",
    MU_ADD_COMMAND_ONLY_VIP: "2",
  };
  for (const [name, value] of Object.entries(invalid))
    for (const bad of ["", value, "-1", "1.5", "NaN"]) assert.throws(() => readAddCommandSettings({ [name]: bad }));
});
test("all four class growth coefficients conserve points, keep current HP/MP and handle smallint/cost boundaries", () => {
  for (const [Class, vitLife, eneMana] of [
    [0, 1, 2],
    [16, 3, 1],
    [32, 2, 1.5],
    [48, 2, 2],
  ]) {
    const hero = {
      ...characterTemplate(Class!)!,
      Class: Class!,
      cLevel: 1,
      CtlCode: 0,
      IsVip: 0,
      VipExpirationTime: 0,
      LevelUpPoint: 1000,
      Money: 100,
      Life: 10,
      Mana: 5,
    };
    for (const stat of [0, 1, 2, 3]) {
      const next = addStats(hero, stat, 10, policy, 1000);
      assert.equal(next.ok, true);
      assert.equal(next.Money, 0);
      assert.equal(next.LevelUpPoint, 990);
      assert.equal(
        statFields.reduce((sum, key) => sum + next[key], next.LevelUpPoint),
        statFields.reduce((sum, key) => sum + hero[key], hero.LevelUpPoint),
      );
      assert.equal(next.Life, 10);
      assert.equal(next.Mana, 5);
      assert.equal(next.MaxLife, hero.MaxLife + (stat === 2 ? 10 * vitLife! : 0));
      assert.equal(next.MaxMana, hero.MaxMana + (stat === 3 ? 10 * eneMana! : 0));
    }
    const edge = { ...hero, Strength: 32766 };
    assert.equal(addStats(edge, 0, 1, policy, 1000).Strength, 32767);
    assert.equal(addStats(edge, 0, 2, policy, 1000).reason, "stat_limit");
    assert.equal(addStats({ ...hero, LevelUpPoint: 9 }, 0, 10, policy, 1000).reason, "points");
    assert.equal(addStats({ ...hero, Money: 99 }, 0, 10, policy, 1000).reason, "money");
    assert.equal(addStats(hero, 0, 1001, policy, 1000).reason, "amount");
    assert.equal(addStats(hero, 0, 1, { ...policy, enabled: false }, 1000).reason, "disabled");
    assert.equal(addStats(hero, 0, 1, { ...policy, minLevel: 2 }, 1000).reason, "level");
    assert.equal(addStats(hero, 0, 1, { ...policy, onlyGm: true }, 1000).reason, "gm");
    assert.equal(addStats({ ...hero, CtlCode: 8 }, 0, 1, { ...policy, onlyGm: true }, 1000).ok, true);
    assert.equal(
      addStats({ ...hero, CtlCode: 32 }, 0, 1, { ...policy, onlyGm: true }, 1000).reason,
      "gm",
      "Supplied source grants administrator via bit8, not32",
    );
    assert.equal(
      addStats({ ...hero, IsVip: 1, VipExpirationTime: 1000 }, 0, 1, { ...policy, onlyVip: true }, 1000).reason,
      "vip",
    );
    assert.equal(
      addStats({ ...hero, IsVip: 1, VipExpirationTime: 1001 }, 0, 1, { ...policy, onlyVip: true }, 1000).ok,
      true,
    );
  }
});
test(
  "durable point allocation races/replay fence generations and SQL rollback restores every field and receipt",
  { timeout: 15000 },
  async () => {
    const f = await fixture();
    try {
      const row = () => f.db("Character").where("Name", "StatHero").first(),
        before = await row(),
        requests = await Promise.all(Array.from({ length: 8 }, () => f.store.addStats(f.request)));
      assert.ok(
        requests.every(
          (r) => r.ok && r.Strength === 28 && r.LevelUpPoint === 90 && r.Money === 900 && r.revision === 1,
        ),
      );
      assert.deepEqual((await row()).Inventory, before.Inventory);
      const receipt = async () =>
        f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first();
      await assert.rejects(f.store.addStats({ ...f.request, amount: 11 }), { status: 409 });
      await assert.rejects(f.store.addStats({ ...f.request, request: randomUUID() }), { status: 409 });
      await assert.rejects(f.store.addStats({ ...f.request, account: "Other" }), { status: 403 });
      await assert.rejects(f.store.addStats({ ...f.request, epoch: randomUUID() }), { status: 403 });
      await assert.rejects(f.store.addStats({ ...f.request, stat: 4 }), { status: 400 });
      await f.db.raw(
        "CREATE FUNCTION public.reject_added_points() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected stats failure'; END; $$",
      );
      await f.db.raw(
        'CREATE TRIGGER reject_added AFTER UPDATE OF "Vitality" ON public."Character" FOR EACH ROW EXECUTE FUNCTION public.reject_added_points()',
      );
      const saved = await row(),
        state = await receipt(),
        next = { ...f.request, request: randomUUID(), revision: 1, stat: 2, amount: 20 };
      await assert.rejects(f.store.addStats(next), { code: "P0001" });
      assert.deepEqual(await row(), saved);
      assert.deepEqual(await receipt(), state);
      await f.db.raw('DROP TRIGGER reject_added ON public."Character"');
      const race = await Promise.allSettled([
        f.store.addStats(next),
        f.store.addStats({ ...next, request: randomUUID(), stat: 3 }),
      ]);
      assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
      const final = await row();
      assert.equal(final.LevelUpPoint, 70);
      assert.equal(final.Money, 800);
      assert.equal(final.Strength + final.Dexterity + final.Vitality + final.Energy + final.LevelUpPoint, 181);
      assert.deepEqual(final.Inventory, before.Inventory);
      assert.deepEqual(final.MagicList, before.MagicList);
      assert.equal((await f.db.withSchema("mu_runtime").table("item_serials")).length, 0);
    } finally {
      await f.close();
    }
  },
);

test("GM/VIP restrictions use locked SQL character state and database expiry time", { timeout: 15000 }, async () => {
  const f = await fixture();
  try {
    const gm = new Characters(f.db, undefined, undefined, undefined, { ...policy, onlyGm: true }),
      vip = new Characters(f.db, undefined, undefined, undefined, { ...policy, onlyVip: true });
    await f.db("Character").where("Name", "StatHero").update({ CtlCode: 32 });
    assert.equal((await gm.addStats(f.request)).reason, "gm");
    await f.db("Character").where("Name", "StatHero").update({ CtlCode: 8 });
    const added = await gm.addStats({ ...f.request, request: randomUUID() });
    assert.equal(added.ok, true);
    assert.equal(added.Money, 900);
    await f.db("Character").where("Name", "StatHero").update({ CtlCode: 0 });
    assert.equal((await gm.addStats({ ...f.request, request: randomUUID(), revision: 1, amount: 1 })).reason, "gm");
    await f
      .db("Character")
      .where("Name", "StatHero")
      .update({ IsVip: 1, VipExpirationTime: f.db.raw("floor(extract(epoch from clock_timestamp()))::integer-60") });
    assert.equal((await vip.addStats({ ...f.request, request: randomUUID(), revision: 1, amount: 1 })).reason, "vip");
    await f
      .db("Character")
      .where("Name", "StatHero")
      .update({ VipExpirationTime: f.db.raw("floor(extract(epoch from clock_timestamp()))::integer+60") });
    const allowed = await vip.addStats({ ...f.request, request: randomUUID(), revision: 1, stat: 2, amount: 1 });
    assert.equal(allowed.ok, true);
    assert.equal(allowed.Money, 800);
    assert.equal(allowed.LevelUpPoint, 89);
    assert.equal(allowed.MaxLife, 61);
  } finally {
    await f.close();
  }
});
test("Character.ini per-class limits cap /add and point allocation below MU_MAX_STAT", async () => {
  const { parseStatLimits, readStatLimits, statCap } = await import("../src/config/stat-limits.ts"),
    { allocateStat } = await import("../src/stat-allocation.ts");
  const shipped = await readStatLimits();
  assert.equal(shipped.size, 7);
  assert.ok([...shipped.values()].every((l) => statFields.every((f) => l[f] === 32767)));
  const limits = parseStatLimits({ classes: [{ class: 0, Strength: 50, Dexterity: 60, Vitality: 70, Energy: 80 }] }),
    capped = { ...policy, classLimits: limits };
  assert.deepEqual(
    statFields.map((f) => statCap(capped, 0, f)),
    [50, 60, 70, 80],
  );
  assert.equal(statCap(capped, 16, "Strength"), 32767, "a class without a row keeps MU_MAX_STAT");
  assert.equal(statCap({ ...capped, maxStat: 40 }, 0, "Energy"), 40, "MU_MAX_STAT stays the upper bound");
  const hero = {
    ...characterTemplate(0)!,
    Class: 0,
    cLevel: 100,
    CtlCode: 0,
    IsVip: 0,
    VipExpirationTime: 0,
    LevelUpPoint: 100,
    Money: 1000,
    Strength: 45,
  };
  const ok = addStats(hero, 0, 5, capped, 1000);
  assert.deepEqual([ok.ok, ok.Strength], [true, 50]);
  const refused = addStats(hero, 0, 6, capped, 1000);
  assert.deepEqual([refused.ok, refused.reason, (refused as { limit?: unknown }).limit], [false, "stat_limit", 50]);
  assert.equal(allocateStat({ ...hero, Strength: 49, Life: 10, Mana: 10 }, 0, statCap(capped, 0, "Strength")).ok, true);
  assert.equal(
    allocateStat({ ...hero, Strength: 50, Life: 10, Mana: 10 }, 0, statCap(capped, 0, "Strength")).reason,
    "stat_limit",
  );
  for (const bad of [
    { classes: [{ class: 2, Strength: 5, Dexterity: 5, Vitality: 5, Energy: 5 }] },
    { classes: [{ class: 0, Strength: 0, Dexterity: 5, Vitality: 5, Energy: 5 }] },
    { classes: [{ class: 0, Strength: 5, Dexterity: 5, Vitality: 5, Energy: 32768 }] },
    {
      classes: [
        { class: 0, Strength: 5, Dexterity: 5, Vitality: 5, Energy: 5 },
        { class: 0, Strength: 5, Dexterity: 5, Vitality: 5, Energy: 5 },
      ],
    },
    {},
  ])
    assert.throws(() => parseStatLimits(bad), /stat limit/);
});
