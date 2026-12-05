import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { allocateStat } from "../src/stat-allocation.ts";
import { characterTemplate } from "../src/character-template.ts";
import type { StatHero } from "../src/add-stats.ts";
import { readAddCommandSettings } from "../src/config/add-command.ts";
import { Characters } from "../src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { worldFixture } from "../../gameserver/tests/world-fixture.ts";
import { buildStatAllocationReference } from "../../gameserver/tests/stat-allocation-reference.ts";
function hero(Class = 16): StatHero {
  return {
    ...characterTemplate(Class)!,
    cLevel: 1,
    LevelUpPoint: 4,
    Money: 1000,
    CtlCode: 0,
    IsVip: 0,
    VipExpirationTime: 0,
  };
}
test("one-point allocation preserves vitals/Zen and increments maxima by the source class ratios", () => {
  for (const Class of [0, 16, 32, 48])
    for (let stat = 0; stat < 4; stat++) {
      const h = hero(Class),
        result = allocateStat(h, stat, 32767),
        field = ["Strength", "Dexterity", "Vitality", "Energy"][stat] as "Strength";
      assert.equal(result.ok, true);
      assert.equal(result[field], h[field] + 1);
      assert.equal(result.LevelUpPoint, 3);
      assert.equal(result.Money, h.Money);
      assert.equal(result.Life, h.Life);
      assert.equal(result.Mana, h.Mana);
      assert.equal(result.MaxLife, h.MaxLife + (stat === 2 ? [1, 3, 2, 2][Class >> 4]! : 0));
      assert.equal(result.MaxMana, h.MaxMana + (stat === 3 ? [2, 1, 1.5, 2][Class >> 4]! : 0));
    }
  assert.equal(allocateStat({ ...hero(), LevelUpPoint: 0 }, 0, 32767).reason, "points");
  assert.equal(allocateStat(hero(), 0, 28).reason, "stat_limit");
  assert.equal(allocateStat({ ...hero(), Strength: 32767 }, 0, 32767).reason, "stat_limit");
  assert.equal(allocateStat({ ...hero(), Life: 0 }, 0, 32767).reason, "dead");
  assert.equal(allocateStat({ ...hero(), Strength: 32767 }, 3, 32767).ok, true);
  assert.equal(allocateStat({ ...hero(), Strength: 100 }, 3, 20).ok, true);
  for (const stat of [-1, 4, 0.5, NaN]) assert.throws(() => allocateStat(hero(), stat, 32767));
});
test(
  "one-point effects match800 compiled original source calls for four classes without healing",
  { timeout: 30000 },
  async () => {
    const temp = await mkdtemp(join(tmpdir(), "mu-stat-point-"));
    try {
      const binary = await buildStatAllocationReference(temp),
        cases: { input: string; expected: string }[] = [];
      let seed = 19375;
      const rand = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed >>> 17;
      };
      for (let i = 0; i < 800; i++) {
        const Class = (i % 4) * 16,
          stat = Math.trunc(i / 4) % 4,
          h = {
            ...hero(Class),
            Strength: rand() % 32766,
            Dexterity: rand() % 32766,
            Vitality: rand() % 32766,
            Energy: rand() % 32766,
            LevelUpPoint: rand() % 3,
            Life: 10,
            MaxLife: 100 + (rand() % 500) * 0.5,
            Mana: 5,
            MaxMana: 50 + (rand() % 500) * 0.5,
          },
          result = allocateStat(h, stat, 32767);
        cases.push({
          input: [
            stat,
            Class >> 4,
            h.Strength,
            h.Dexterity,
            h.Vitality,
            h.Energy,
            h.LevelUpPoint,
            h.Life,
            h.MaxLife,
            h.Mana,
            h.MaxMana,
          ].join(" "),
          expected: [
            Number(result.ok),
            result.Strength,
            result.Dexterity,
            result.Vitality,
            result.Energy,
            result.LevelUpPoint,
            result.Life,
            result.MaxLife,
            result.Mana,
            result.MaxMana,
          ].join(" "),
        });
      }
      const run = spawnSync(binary, [], {
        input: [cases.length, ...cases.map((c) => c.input)].join("\n") + "\n",
        encoding: "utf8",
        timeout: 10000,
        maxBuffer: 1048576,
      });
      assert.ifError(run.error);
      assert.equal(run.status, 0, run.stderr);
      const lines = run.stdout.trim().split("\n");
      assert.equal(lines.length, cases.length);
      lines.forEach((v, i) => assert.equal(v, cases[i]!.expected, cases[i]!.input));
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  },
);
test(
  "authenticated stat button API ignores AddCommand eligibility, persists once, and rolls back/races on shared revisions",
  { timeout: 30000 },
  async () => {
    const policy = readAddCommandSettings({
        MU_ADD_COMMAND_ENABLED: "0",
        MU_ADD_COMMAND_MIN_LEVEL: "400",
        MU_ADD_COMMAND_PRICE: "2000000000",
        MU_ADD_COMMAND_ONLY_GM: "1",
        MU_ADD_COMMAND_ONLY_VIP: "1",
        MU_MAX_STAT: "29",
      }),
      f = await worldFixture({ addCommandSettings: policy, dropFirstStatAllocationReply: true });
    try {
      const sessions = new Sessions(f.db, f.secret),
        store = new Characters(f.db, undefined, undefined, undefined, policy),
        owner = randomUUID(),
        connection = randomUUID(),
        login = await sessions.login({
          account: "Audio",
          password: "TestPass",
          owner,
          connection,
          ip: "127.0.0.1",
          server: "Allocate",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "PointHero", classCode: 16 });
      await f.db("Character").where("Name", "PointHero").update({ LevelUpPoint: 2, Money: 1000 });
      const selected = await store.select({ ...lease, name: "PointHero" }),
        request = { ...lease, name: "PointHero", epoch: selected.epoch, request: randomUUID(), revision: 0, stat: 0 },
        url = f.dataUrl + "/characters/allocate-stat",
        post = (input: unknown) =>
          fetch(url, {
            method: "POST",
            headers: { authorization: "Bearer " + f.secret, "content-type": "application/json" },
            body: JSON.stringify(input),
          });
      assert.equal((await fetch(url, { method: "POST", body: JSON.stringify(request) })).status, 401);
      for (const edit of [{ stat: -1 }, { stat: 4 }, { stat: 0.5 }, { revision: -1 }, { request: "bad" }])
        assert.equal((await post({ ...request, ...edit })).status, 400);
      assert.equal((await post({ ...request, epoch: randomUUID() })).status, 403);
      await assert.rejects(post(request));
      const response = await post(request);
      assert.equal(response.status, 200);
      const result = await response.json();
      assert.equal(result.ok, true);
      assert.equal(result.Strength, 29);
      assert.equal(result.LevelUpPoint, 1);
      assert.equal(result.Money, 1000);
      const replies = await Promise.all(Array.from({ length: 8 }, () => store.allocateStat(request)));
      for (const reply of replies) assert.deepEqual(reply, result);
      for (const edit of [{ stat: 1 }, { request: randomUUID() }])
        await assert.rejects(store.allocateStat({ ...request, ...edit }), { status: 409 });
      await assert.rejects(store.addStats({ ...request, amount: 1 }), { status: 409 });
      const next = { ...request, request: randomUUID(), revision: 1 },
        cap = await store.allocateStat(next);
      assert.equal(cap.reason, "stat_limit");
      assert.equal(cap.revision, 1);
      const row = () => f.db("Character").where("Name", "PointHero").first(),
        receipt = () => f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first(),
        before = await row(),
        old = await receipt(),
        serials = await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial");
      await f.db.raw(
        "CREATE FUNCTION public.reject_point() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected point failure'; END; $$",
      );
      await f.db.raw(
        'CREATE TRIGGER reject_point AFTER UPDATE OF "Vitality" ON "Character" FOR EACH ROW EXECUTE FUNCTION public.reject_point()',
      );
      await assert.rejects(store.allocateStat({ ...next, request: randomUUID(), stat: 2 }), { code: "P0001" });
      assert.deepEqual(await row(), before);
      assert.deepEqual(await receipt(), old);
      await f.db.raw('DROP TRIGGER reject_point ON "Character"');
      await f.db.raw("DROP FUNCTION public.reject_point()");
      const race = await Promise.allSettled([
        store.allocateStat({ ...next, request: randomUUID(), stat: 2 }),
        store.allocateStat({ ...next, request: randomUUID(), stat: 3 }),
      ]);
      assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
      const after = await row();
      assert.equal(after.LevelUpPoint, 0);
      assert.equal(after.Money, 1000);
      assert.equal(after.Life, 110);
      assert.equal(after.Mana, 20);
      assert.deepEqual(after.Inventory, before.Inventory);
      assert.deepEqual(await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial"), serials);
      assert.equal(
        (await store.allocateStat({ ...next, request: randomUUID(), revision: 2, stat: 1 })).reason,
        "points",
      );
    } finally {
      await f.close();
    }
  },
);
