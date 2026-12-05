import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { unsignedExperience, storedExperience, experienceThreshold } from "../src/experience.ts";
import { grantExperience, type ProgressionHero, progressionFields } from "../src/progression.ts";
import { readCharacterSettings } from "../src/config/characters.ts";
import { characterTemplate } from "../src/character-template.ts";
import { Characters } from "../src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { readItemCatalog } from "../src/items/catalog.ts";
import { worldFixture, source, clientRoot, until } from "../../gameserver/tests/world-fixture.ts";
import { buildProgressionReference } from "./progression-reference.ts";
const policy = readCharacterSettings(),
  catalog = await readItemCatalog("");
function hero(Class = 0, level = 1): ProgressionHero {
  const base = characterTemplate(Class)!;
  const growth = [
    [1, 2],
    [2, 0.5],
    [1, 1.5],
    [1, 1],
  ][Class >> 4]!;
  return {
    Class,
    cLevel: level,
    Experience: 0,
    LevelUpPoint: 0,
    Vitality: base.Vitality,
    Energy: base.Energy,
    MaxLife: base.MaxLife + (level - 1) * growth[0]!,
    Life: 1,
    MaxMana: base.MaxMana + (level - 1) * growth[1]!,
    Mana: 1,
  };
}
test("legacy int storage preserves all32 experience bits and the announced threshold curve", () => {
  for (const value of [0, 1, 2147483647, 2147483648, 3892250000, 0xffffffff])
    assert.equal(unsignedExperience(storedExperience(value)), value);
  assert.equal(storedExperience(0xffffffff), -1);
  assert.equal(unsignedExperience(-2147483648), 2147483648);
  assert.equal(experienceThreshold(1), 100);
  assert.equal(experienceThreshold(400), 3892250000);
  for (const value of [null, NaN, 1.5, 4294967296, -2147483649]) assert.throws(() => unsignedExperience(value));
  for (const value of [-1, 0x100000000]) assert.throws(() => storedExperience(value));
});
test("source one-level/discarded surplus, configured points, level limit, refill and uint32 wrap are preserved", () => {
  const h = hero(),
    small = grantExperience(h, 99, policy);
  assert.equal(small.cLevel, 1);
  assert.equal(small.Experience, 99);
  assert.equal(small.Life, 1);
  const up = grantExperience(h, 1000000, policy);
  assert.equal(up.cLevel, 2);
  assert.equal(up.Experience, 100);
  assert.equal(up.LevelUpPoint, 8);
  assert.equal(up.Life, 61);
  assert.equal(up.Mana, 62);
  const knight = grantExperience(hero(16), 100, policy);
  assert.equal(knight.Mana, 20.5);
  assert.equal(knight.Life, 112);
  assert.equal(grantExperience(hero(48), 100, policy).LevelUpPoint, 10);
  const zero = grantExperience({ ...h, Experience: 100 }, 0, policy);
  assert.equal(zero.ok, false);
  assert.equal(zero.cLevel, 1);
  const capped = grantExperience({ ...hero(0, 400), Experience: 0xffffffff }, 2, policy);
  assert.equal(capped.Experience, 1);
  assert.equal(capped.cLevel, 400);
  assert.equal(capped.Life, 1);
  assert.equal(capped.reason, "level_limit");
  assert.equal(grantExperience({ ...h, LevelUpPoint: 2147483647 }, 100, policy).reason, "points_overflow");
  assert.equal(grantExperience(h, 100, readCharacterSettings({ MU_MAX_LEVEL: "1" })).cLevel, 1);
  const signed = grantExperience({ ...h, Experience: 0x80000000 }, 1, policy);
  assert.equal(signed.cLevel, 1);
  assert.equal(signed.Experience, 0x80000001);
  for (const value of ["", "0", "401", "1.5"])
    assert.throws(() => readCharacterSettings({ MU_MAX_LEVEL: value }), /MU_MAX_LEVEL/);
});
test(
  "level/EXP/points/vitals match the compiled source body across504 deterministic states",
  { timeout: 30000 },
  async () => {
    const temp = await mkdtemp(join(tmpdir(), "mu-progress-reference-"));
    try {
      const binary = await buildProgressionReference(temp),
        basePolicy = { ...policy, maxLevel: 350, pointsPerLevel: [5, 5, 5, 7] };
      let seed = 3151741;
      const random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed;
      };
      const cases = [] as { hero: ProgressionHero; amount: number; max: number }[];
      for (let i = 0; i < 500; i++) {
        const Class = [0, 16, 32, 48][random() % 4]!,
          level = 1 + (random() % 349),
          h = hero(Class, level);
        h.Experience = random();
        h.LevelUpPoint = random() % 2000;
        cases.push({ hero: h, amount: random() % 1000000, max: 350 });
      }
      for (const level of [350, 369, 399, 400])
        cases.push({ hero: { ...hero(0, level), Experience: experienceThreshold(level) - 1 }, amount: 100, max: 400 });
      const input =
          [
            cases.length,
            ...cases.map(({ hero: h, amount, max }) =>
              [
                h.Class >> 4,
                h.cLevel,
                unsignedExperience(h.Experience),
                h.LevelUpPoint,
                h.Life,
                h.MaxLife,
                h.Mana,
                h.MaxMana,
                max,
                amount,
              ].join(" "),
            ),
          ].join("\n") + "\n",
        run = spawnSync(binary, [], { input, encoding: "utf8", timeout: 10000, maxBuffer: 1048576 });
      assert.ifError(run.error);
      assert.equal(run.status, 0, run.stderr);
      const lines = run.stdout.trim().split("\n");
      assert.equal(lines.length, cases.length);
      lines.forEach((line, i) => {
        const entry = cases[i]!,
          result = grantExperience(entry.hero, entry.amount, { ...basePolicy, maxLevel: entry.max });
        assert.equal(progressionFields.map((key) => result[key]).join(" "), line, `state${i}`);
      });
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  },
);
test(
  "authenticated EXP awards are exactly-once under concurrent retries, shared revisions, rollback and lost HTTP replies",
  { timeout: 30000 },
  async () => {
    const f = await worldFixture();
    try {
      const store = new Characters(f.db, catalog),
        sessions = new Sessions(f.db, f.secret),
        owner = randomUUID(),
        connection = randomUUID(),
        login = await sessions.login({
          account: "Audio",
          password: "TestPass",
          owner,
          connection,
          ip: "127.0.0.1",
          server: "Experience",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "ExpHero", classCode: 0 });
      const selected = await store.select({ ...lease, name: "ExpHero" }),
        before = await f.db("Character").where("Name", "ExpHero").first(),
        request = {
          ...lease,
          name: "ExpHero",
          epoch: selected.epoch,
          request: randomUUID(),
          revision: 0,
          experience: 1000,
        },
        url = f.dataUrl + "/characters/experience";
      const post = async (input: unknown, authenticated = true) =>
        fetch(url, {
          method: "POST",
          headers: authenticated ? { authorization: "Bearer " + f.secret, "content-type": "application/json" } : {},
          body: JSON.stringify(input),
        });
      assert.equal((await post(request, false)).status, 401);
      assert.equal((await post({ ...request, experience: -1 })).status, 400);
      assert.equal((await post({ ...request, token: "bad" })).status, 403);
      const replies = await Promise.all(Array.from({ length: 8 }, () => store.experience(request)));
      assert.deepEqual(replies[0].levelRules, { startingLevelUpPoints: 0, pointsPerLevel: 8 });
      assert.ok(
        replies.every(
          (r) => r.ok && r.cLevel === 2 && r.Experience === 100 && r.LevelUpPoint === 8 && r.revision === 1,
        ),
      );
      const row = () => f.db("Character").where("Name", "ExpHero").first();
      assert.deepEqual((await row()).Inventory, before.Inventory);
      assert.equal((await row()).Money, before.Money);
      await assert.rejects(store.experience({ ...request, experience: 1 }), { status: 409 });
      await assert.rejects(store.experience({ ...request, request: randomUUID() }), { status: 409 });
      await assert.rejects(store.experience({ ...request, epoch: randomUUID() }), { status: 403 });
      await assert.rejects(
        store.combatCost({ ...request, request: randomUUID(), ammo: false, wear: 0, inventoryHash: "0".repeat(64) }),
        { status: 409 },
      );
      const response = await post(request);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), replies[0]);
      const next = { ...request, request: randomUUID(), revision: 1, experience: 1000 },
        state = await row(),
        serials = await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial");
      await f.db.raw(
        "CREATE FUNCTION public.reject_experience() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected XP failure'; END; $$",
      );
      await f.db.raw(
        'CREATE TRIGGER reject_experience AFTER UPDATE OF "Experience" ON "Character" FOR EACH ROW EXECUTE FUNCTION public.reject_experience()',
      );
      await assert.rejects(store.experience(next), { code: "P0001" });
      assert.deepEqual(await row(), state);
      const rollback = await f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first();
      assert.equal(rollback.inventory_revision, 1);
      assert.equal(rollback.item_operation_id, request.request);
      await f.db.raw('DROP TRIGGER reject_experience ON "Character"');
      await f.db.raw("DROP FUNCTION public.reject_experience()");
      const raced = await Promise.allSettled([
        store.experience(next),
        store.experience({ ...next, request: randomUUID() }),
      ]);
      assert.equal(raced.filter((r) => r.status === "fulfilled").length, 1);
      assert.equal((await row()).cLevel, 3);
      assert.equal((await row()).Experience, 440);
      assert.deepEqual(await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial"), serials);
    } finally {
      await f.close();
    }
  },
);
test(
  "high-bit EXP round-trips signed PostgreSQL, selected/reentered native hero and reset refusal receipts",
  { timeout: 30000 },
  async () => {
    const f = await worldFixture();
    let client: any;
    try {
      const store = new Characters(f.db, catalog),
        sessions = new Sessions(f.db, f.secret),
        owner = randomUUID(),
        connection = randomUUID(),
        login = await sessions.login({
          account: "Audio",
          password: "TestPass",
          owner,
          connection,
          ip: "127.0.0.1",
          server: "HighExperience",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "HighHero", classCode: 0 });
      const high = experienceThreshold(398);
      await f
        .db("Character")
        .where("Name", "HighHero")
        .update({ cLevel: 399, Experience: storedExperience(high) });
      const selected = await store.select({ ...lease, name: "HighHero" });
      assert.equal(selected.hero.Experience, high);
      const request = {
          ...lease,
          name: "HighHero",
          epoch: selected.epoch,
          request: randomUUID(),
          revision: 0,
          experience: 200000000,
        },
        awarded = await store.experience(request);
      assert.equal(awarded.cLevel, 400);
      assert.equal(awarded.Experience, experienceThreshold(399));
      const row = await f.db("Character").where("Name", "HighHero").first();
      assert.equal(row.Experience, storedExperience(awarded.Experience));
      assert.ok(row.Experience < 0);
      const column = await f
        .db("information_schema.columns")
        .where({ table_schema: "public", table_name: "Character", column_name: "Experience" })
        .first();
      assert.equal(column.data_type, "integer");
      assert.deepEqual(await store.experience(request), awarded);
      const reset = { ...request, request: randomUUID(), revision: 1 },
        refused = await store.reset(reset);
      assert.equal(refused.ok, false);
      assert.equal(refused.Experience, awarded.Experience);
      assert.deepEqual(await store.reset(reset), refused);
      await store.leave({ ...lease, name: "HighHero", epoch: selected.epoch });
      await sessions.release(lease);
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts");
      client = new NativeSession(
        { host: "127.0.0.1", port: f.csPort },
        await readBundledLoginProfile(clientRoot),
        () => {},
        (name: string) => Buffer.from(name, "ascii"),
      );
      await client.refresh();
      await client.chooseServer(0);
      await until(() => client.snapshot().phase === "login", "login");
      client.login("Audio", "TestPass");
      await until(() => client.snapshot().phase === "characters", "roster");
      client.chooseCharacter(0);
      await until(() => client.snapshot().phase === "selected", "high EXP entry");
      assert.equal(client.snapshot().entry.experience, awarded.Experience);
      client.switchCharacter();
      await until(() => client.snapshot().phase === "characters", "switch");
      client.chooseCharacter(0);
      await until(() => client.snapshot().phase === "selected", "reentry");
      assert.equal(client.snapshot().entry.experience, awarded.Experience);
    } finally {
      client?.disconnect();
      await f.close();
    }
  },
);
