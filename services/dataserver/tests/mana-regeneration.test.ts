import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { randomUUID, createHash } from "node:crypto";
import { maximumAbility, regenerateMana } from "../src/mana-regeneration.ts";
import { regenerateMana as worldRegenerate } from "../../gameserver/src/mana-regeneration.ts";
import { buildManaRegenerationReference } from "../../gameserver/tests/mana-regeneration-reference.ts";
import { worldFixture } from "../../gameserver/tests/world-fixture.ts";
import { Characters } from "../src/characters.ts";
import { readItemCatalog } from "../src/items/catalog.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
test(
  "service-owned mana/AG formulas match800 actual compiled source states including float bits and safe-zone rounding",
  { timeout: 30000 },
  async () => {
    const temp = await mkdtemp(join(tmpdir(), "mu-mana-regen-"));
    try {
      const binary = await buildManaRegenerationReference(temp),
        cases: { input: string; expected: string }[] = [];
      let seed = 93171;
      const rand = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed >>> 17;
      };
      for (let i = 0; i < 800; i++) {
        const h = {
          Class: (i % 4) * 16,
          Strength: rand() % 32768,
          Dexterity: rand() % 32768,
          Vitality: rand() % 32768,
          Energy: rand() % 32768,
          Mana: (rand() % 1000) * 0.25,
          MaxMana: (rand() % 1000) * 0.25,
        };
        if (i % 3 === 0) h.Mana = h.MaxMana;
        const max = maximumAbility(h),
          ability = i % 3 === 0 ? max : rand() % Math.max(1, max),
          safe = i % 2 === 0,
          step = regenerateMana(h, ability, safe),
          bytes = Buffer.alloc(4);
        bytes.writeFloatLE(step.Mana);
        assert.deepEqual(worldRegenerate(h, ability, safe), step);
        cases.push({
          input: [
            h.Class >> 4,
            h.Strength,
            h.Dexterity,
            h.Vitality,
            h.Energy,
            h.Mana,
            h.MaxMana,
            ability,
            Number(safe),
          ].join(" "),
          expected: [bytes.readUInt32LE(), step.Ability, step.MaxAbility, Number(step.changed), 0].join(" "),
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
  "mana regeneration API persists MP once without touching HP/items/Zen, including dead actors and AG-only cycles",
  { timeout: 30000 },
  async () => {
    const f = await worldFixture({ dropFirstManaRegenerationReply: true });
    try {
      const catalog = await readItemCatalog(""),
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
          server: "Mana",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "ManaHero", classCode: 0 });
      const selected = await store.select({ ...lease, name: "ManaHero" });
      await f.db("Character").where("Name", "ManaHero").update({ Life: 0, Mana: 30, Money: 1000 });
      const row = () => f.db("Character").where("Name", "ManaHero").first(),
        before = await row(),
        request = {
          ...lease,
          name: "ManaHero",
          epoch: selected.epoch,
          request: randomUUID(),
          revision: 0,
          mana: 30,
          ability: 9,
          safe: false,
          inventoryHash: createHash("sha256").update(before.Inventory).digest("hex"),
        },
        url = f.dataUrl + "/characters/mana-regeneration",
        post = (body: unknown) =>
          fetch(url, {
            method: "POST",
            headers: { authorization: "Bearer " + f.secret, "content-type": "application/json" },
            body: JSON.stringify(body),
          });
      assert.equal((await fetch(url, { method: "POST", body: JSON.stringify(request) })).status, 401);
      for (const edit of [
        { mana: -1 },
        { ability: 65536 },
        { safe: 1 },
        { safe: undefined },
        { revision: -1 },
        { request: "bad" },
        { inventoryHash: "bad" },
      ])
        assert.equal((await post({ ...request, ...edit })).status, 400);
      assert.equal((await post({ ...request, epoch: randomUUID() })).status, 403);
      await assert.rejects(post(request));
      const response = await post(request);
      assert.equal(response.status, 200);
      const result = await response.json();
      assert.equal(result.ok, true);
      assert.equal(result.Mana, Math.fround(30 + Math.fround(60 * 0.037)));
      assert.equal(result.Ability, 11);
      assert.equal(result.revision, 1);
      for (const replay of await Promise.all(Array.from({ length: 8 }, () => store.regenerateMana(request))))
        assert.deepEqual(replay, result);
      for (const edit of [{ request: randomUUID() }, { safe: true }])
        await assert.rejects(store.regenerateMana({ ...request, ...edit }), { status: 409 });
      const first = await row(),
        receipt = () => f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first(),
        old = await receipt(),
        next = { ...request, request: randomUUID(), revision: 1, mana: result.Mana, ability: result.Ability },
        serials = await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial");
      await f.db.raw(
        "CREATE FUNCTION public.reject_mana() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected mana failure'; END; $$",
      );
      await f.db.raw(
        'CREATE TRIGGER reject_mana AFTER UPDATE OF "Mana" ON "Character" FOR EACH ROW EXECUTE FUNCTION public.reject_mana()',
      );
      await assert.rejects(store.regenerateMana(next), { code: "P0001" });
      assert.deepEqual(await row(), first);
      assert.deepEqual(await receipt(), old);
      await f.db.raw('DROP TRIGGER reject_mana ON "Character"');
      const raced = await Promise.allSettled([
        store.regenerateMana(next),
        store.regenerateMana({ ...next, request: randomUUID() }),
      ]);
      assert.equal(raced.filter((r) => r.status === "fulfilled").length, 1);
      const after = await row();
      assert.equal(after.Life, 0);
      assert.equal(after.Money, 1000);
      assert.deepEqual(after.Inventory, before.Inventory);
      await f.db("Character").where("Name", "ManaHero").update({ Mana: 60 });
      await f.db.raw(
        'CREATE TRIGGER reject_mana BEFORE UPDATE OF "Mana" ON "Character" FOR EACH ROW EXECUTE FUNCTION public.reject_mana()',
      );
      const ag = await store.regenerateMana({
        ...request,
        request: randomUUID(),
        revision: 2,
        mana: 60,
        ability: 0,
        safe: true,
      });
      assert.equal(ag.Ability, 5);
      assert.equal(ag.Mana, 60);
      assert.equal(ag.revision, 3);
      assert.equal((await row()).Life, 0);
      const full = await store.regenerateMana({
        ...request,
        request: randomUUID(),
        revision: 3,
        mana: 60,
        ability: 19,
        safe: true,
      });
      assert.equal(full.ok, false);
      assert.equal(full.revision, 3);
      assert.equal(full.Ability, 19);
      assert.deepEqual(await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial"), serials);
      await f.db.raw('DROP TRIGGER reject_mana ON "Character"');
      await f.db.raw("DROP FUNCTION public.reject_mana()");
    } finally {
      await f.close();
    }
  },
);
