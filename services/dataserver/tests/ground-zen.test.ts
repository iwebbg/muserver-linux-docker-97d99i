import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Characters } from "../src/characters.ts";
import { readItemCatalog } from "../src/items/catalog.ts";
import { readGroundSettings } from "../src/config/ground.ts";
import { auditItemLocations } from "../src/items/audit.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { worldFixture } from "../../gameserver/tests/world-fixture.ts";
const hash = (b: Buffer) => createHash("sha256").update(b).digest("hex");
test("ZenDurationTime defaults30 and is strict and DataServer-only", async () => {
  assert.equal(readGroundSettings().zenDuration, 30);
  assert.equal(readGroundSettings({ MU_ZEN_DURATION_SECONDS: "0" }).zenDuration, 0);
  for (const n of ["", " ", "-1", "3601", "1.5", "NaN"])
    assert.throws(() => readGroundSettings({ MU_ZEN_DURATION_SECONDS: n }));
  const compose = await readFile("compose.yaml", "utf8");
  assert.equal(compose.match(/MU_ZEN_DURATION_SECONDS:/g)?.length, 1);
  assert.match(compose, /MU_ZEN_DURATION_SECONDS: \$\{MU_ZEN_DURATION_SECONDS-30\}/);
});
test(
  "world Zen award is atomic, bounded by source generation, fenced and does not mint serials",
  { timeout: 30000 },
  async () => {
    const f = await worldFixture();
    try {
      const store = new Characters(f.db, await readItemCatalog("")),
        owner = randomUUID(),
        claim = await store.groundClaim({ owner }),
        input = {
          owner,
          source: 512,
          generation: 1,
          request: randomUUID(),
          revision: claim.revision,
          drops: [
            { map: 0, x: 182, y: 128, money: 305419896, allowed: true },
            { map: 0, x: 183, y: 128, money: 2, allowed: false },
          ],
        },
        before = await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial"),
        post = (body: unknown, auth = true) =>
          fetch(f.dataUrl + "/characters/ground-award-zen", {
            method: "POST",
            headers: { ...(auth ? { authorization: "Bearer " + f.secret } : {}), "content-type": "application/json" },
            body: JSON.stringify(body),
          });
      assert.equal((await post(input, false)).status, 401);
      for (const edit of [
        { source: 4800 },
        { source: -1 },
        { generation: 0 },
        { generation: 1.5 },
        { request: "bad" },
        { revision: -1 },
        { drops: [{ ...input.drops[0], money: 0 }] },
        { drops: Array(17).fill(input.drops[0]) },
      ])
        assert.equal((await post({ ...input, ...edit })).status, 400);
      await f.db.raw(
        "CREATE FUNCTION public.reject_reward() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected reward failure'; END; $$",
      );
      await f.db.raw(
        "CREATE TRIGGER reject_reward AFTER INSERT ON mu_runtime.ground_rewards FOR EACH ROW EXECUTE FUNCTION public.reject_reward()",
      );
      await assert.rejects(store.groundAwardZen(input), { code: "P0001" });
      assert.equal((await f.db.withSchema("mu_runtime").table("ground_items")).length, 0);
      assert.equal((await store.groundSnapshot({ owner })).revision, 0);
      await f.db.raw("DROP TRIGGER reject_reward ON mu_runtime.ground_rewards");
      const result = await store.groundAwardZen(input);
      assert.equal(result.revision, 1);
      assert.equal(result.results[0]!.money, 305419896);
      assert.equal(result.results[1], null);
      for (const response of await Promise.all(Array.from({ length: 6 }, () => store.groundAwardZen(input))))
        assert.deepEqual(response, result);
      const row = await f.db.withSchema("mu_runtime").table("ground_items").first();
      assert.equal(row.item, null);
      assert.equal(row.owner_account, null);
      assert.ok(new Date(row.expires_at).getTime() - Date.now() <= 30000);
      assert.equal((await auditItemLocations(f.db)).ok, true);
      assert.equal((await f.db.withSchema("mu_runtime").table("item_locations")).length, 0);
      const next = { ...input, generation: 2, request: randomUUID(), revision: 1, drops: [] };
      await store.groundAwardZen(next);
      await assert.rejects(store.groundAwardZen(input), { status: 409 });
      await assert.rejects(store.groundAwardZen({ ...next, request: randomUUID() }), { status: 409 });
      assert.equal((await f.db.withSchema("mu_runtime").table("ground_rewards")).length, 1);
      const nextOwner = randomUUID();
      await store.groundClaim({ owner: nextOwner });
      assert.equal((await f.db.withSchema("mu_runtime").table("ground_rewards")).length, 0);
      await assert.rejects(store.groundAwardZen(next), { status: 409 });
      assert.equal((await store.groundSnapshot({ owner: nextOwner })).items[0]!.key, result.results[0]!.key);
      await f.db
        .withSchema("mu_runtime")
        .table("ground_items")
        .update({ expires_at: new Date(Date.now() - 1000) });
      await store.groundExpire({ owner: nextOwner });
      assert.equal((await f.db.withSchema("mu_runtime").table("ground_items")).length, 0);
      assert.deepEqual(await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial"), before);
    } finally {
      await f.close();
    }
  },
);
test(
  "Zen pickup rolls back balance/ground/receipt together, bypasses full inventory, caps and races once",
  { timeout: 30000 },
  async () => {
    const f = await worldFixture();
    try {
      const store = new Characters(f.db, await readItemCatalog("")),
        sessions = new Sessions(f.db, f.secret),
        owner = randomUUID();
      await store.groundClaim({ owner });
      async function select(account: string, name: string) {
        const connection = randomUUID(),
          login = await sessions.login({
            account,
            password: "TestPass",
            owner,
            connection,
            ip: "127.0.0.1",
            server: "Zen",
          });
        if (login.result !== 1) throw Error("login failed");
        const lease = { account: login.account, owner, connection, token: login.token };
        await store.create({ ...lease, name, classCode: 16 });
        const b = (await f.db("Character").where("Name", name).first()).Inventory;
        for (let i = 12; i < 76; i++) Buffer.from([192, 0, 2, 0, 0, 0, 0, 128, 17, 29]).copy(b, i * 10);
        await f.db("Character").where("Name", name).update({ Money: 1999999999, Inventory: b });
        const selected = await store.select({ ...lease, name });
        return { ...lease, name, epoch: selected.epoch };
      }
      const a = await select("Audio", "ZenA"),
        b = await select("Other", "ZenB"),
        award = {
          owner,
          source: 512,
          generation: 1,
          request: randomUUID(),
          revision: 0,
          drops: [{ map: 0, x: 182, y: 128, money: 2147483647, allowed: true }],
        },
        result = await store.groundAwardZen(award),
        ground = result.results[0]!,
        row = (name: string) => f.db("Character").where("Name", name).first(),
        before = await row(a.name),
        receipt = () => f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first(),
        old = await receipt(),
        request = {
          ...a,
          kind: "pickup" as const,
          slot: ground.slot,
          key: ground.key,
          map: 0,
          x: 182,
          y: 128,
          request: randomUUID(),
          revision: 0,
          inventoryHash: hash(before.Inventory),
        },
        serials = await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial");
      await f.db.raw(
        "CREATE FUNCTION public.reject_zen() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected pickup failure'; END; $$",
      );
      await f.db.raw(
        'CREATE TRIGGER reject_zen AFTER UPDATE OF "Money" ON "Character" FOR EACH ROW EXECUTE FUNCTION public.reject_zen()',
      );
      await assert.rejects(store.groundTransfer(request), { code: "P0001" });
      assert.deepEqual(await row(a.name), before);
      assert.deepEqual(await receipt(), old);
      assert.equal((await f.db.withSchema("mu_runtime").table("ground_items")).length, 1);
      await f.db.raw('DROP TRIGGER reject_zen ON "Character"');
      // A Zen pickup must not write or validate bag geometry as an item insertion.
      await f.db.raw(
        'CREATE TRIGGER reject_inventory BEFORE UPDATE OF "Inventory" ON "Character" FOR EACH ROW EXECUTE FUNCTION public.reject_zen()',
      );
      const other = { ...request, ...b, inventoryHash: hash((await row(b.name)).Inventory), request: randomUUID() },
        raced = await Promise.all([store.groundTransfer(request), store.groundTransfer(other)]),
        winner = raced.find((r) => r.ok)!;
      assert.equal(raced.filter((r) => r.ok).length, 1);
      assert.equal(winner.Money, 2000000000);
      assert.equal(winner.slot, 254);
      assert.equal((await f.db.withSchema("mu_runtime").table("ground_items")).length, 0);
      assert.deepEqual((await row(a.name)).Inventory, before.Inventory);
      assert.deepEqual(await store.groundTransfer(request), raced[0]);
      assert.deepEqual(await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial"), serials);
      assert.equal((await auditItemLocations(f.db)).ok, true);
      assert.deepEqual(await store.groundAwardZen(award), result);
      assert.equal(
        (await f.db.withSchema("mu_runtime").table("ground_items")).length,
        0,
        "creation replay never restores consumed currency",
      );
    } finally {
      await f.close();
    }
  },
);
test(
  "Zen batch preserves source300-slot partial capacity and prevents all-null payloads",
  { timeout: 30000 },
  async () => {
    const f = await worldFixture();
    try {
      const store = new Characters(f.db, await readItemCatalog("")),
        owner = randomUUID();
      await store.groundClaim({ owner });
      const make = (source: number, generation: number, revision: number, n: number) => ({
        owner,
        source,
        generation,
        revision,
        request: randomUUID(),
        drops: Array.from({ length: n }, () => ({ map: 0, x: 182, y: 128, money: 1, allowed: true })),
      });
      for (let i = 0; i < 18; i++) await store.groundAwardZen(make(512 + i, 1, i, 16));
      const end = await store.groundAwardZen(make(530, 1, 18, 16));
      assert.equal(end.results.filter(Boolean).length, 12);
      assert.equal(end.revision, 19);
      const full = await store.groundAwardZen(make(531, 1, 19, 1));
      assert.deepEqual(full.results, [null]);
      assert.equal(full.revision, 19);
      assert.equal((await f.db.withSchema("mu_runtime").table("ground_items")).length, 300);
      const row = await f.db.withSchema("mu_runtime").table("ground_items").first();
      await assert.rejects(
        f.db.withSchema("mu_runtime").table("ground_items").where("ground_id", row.ground_id).update({ money: null }),
        { code: "23514" },
      );
    } finally {
      await f.close();
    }
  },
);
