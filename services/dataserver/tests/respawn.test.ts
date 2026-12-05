import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { worldFixture } from "../../gameserver/tests/world-fixture.ts";
import { Characters } from "../src/characters.ts";
import { readItemCatalog } from "../src/items/catalog.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
const catalog = await readItemCatalog("");
test(
  "respawn API heals and relocates once, fencing old checkpoints and retaining money/inventory/serials",
  { timeout: 30000 },
  async () => {
    const f = await worldFixture({ dropFirstRespawnReply: true });
    try {
      const sessions = new Sessions(f.db, f.secret),
        store = new Characters(f.db, catalog),
        owner = randomUUID(),
        connection = randomUUID(),
        login = await sessions.login({
          account: "Audio",
          password: "TestPass",
          owner,
          connection,
          ip: "127.0.0.1",
          server: "Respawn",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "RegenHero", classCode: 16 });
      const selected = await store.select({ ...lease, name: "RegenHero" });
      await f
        .db("Character")
        .where("Name", "RegenHero")
        .update({ Life: 0, Mana: 0, Money: 1234, Experience: -2147483648, MapNumber: 1, MapPosX: 100, MapPosY: 100 });
      const row = () => f.db("Character").where("Name", "RegenHero").first(),
        before = await row(),
        request = {
          ...lease,
          name: "RegenHero",
          epoch: selected.epoch,
          request: randomUUID(),
          revision: 0,
          positionRevision: 1,
          sourceMap: 1,
          map: 0,
          x: 130,
          y: 116,
          direction: 3,
          inventoryHash: createHash("sha256").update(before.Inventory).digest("hex"),
        },
        url = f.dataUrl + "/characters/respawn",
        post = (input: unknown) =>
          fetch(url, {
            method: "POST",
            headers: { authorization: "Bearer " + f.secret, "content-type": "application/json" },
            body: JSON.stringify(input),
          });
      assert.equal((await fetch(url, { method: "POST", body: JSON.stringify(request) })).status, 401);
      for (const invalid of [
        { positionRevision: 0 },
        { positionRevision: 1.5 },
        { map: -1 },
        { x: 256 },
        { direction: 8 },
        { revision: -1 },
        { inventoryHash: "bad" },
        { request: "bad" },
      ])
        assert.equal((await post({ ...request, ...invalid })).status, 400);
      assert.equal((await post({ ...request, epoch: randomUUID() })).status, 403);
      const serials = await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial"),
        locations = await f.db.withSchema("mu_runtime").table("item_locations").orderBy("serial"),
        receipt = () => f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first(),
        initial = await receipt();
      await f.db.raw(
        "CREATE FUNCTION public.reject_respawn() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected respawn failure'; END; $$",
      );
      await f.db.raw(
        'CREATE TRIGGER reject_respawn AFTER UPDATE OF "Life" ON "Character" FOR EACH ROW EXECUTE FUNCTION public.reject_respawn()',
      );
      await assert.rejects(store.respawn(request), { code: "P0001" });
      assert.deepEqual(await row(), before);
      assert.deepEqual(await receipt(), initial);
      await f.db.raw('DROP TRIGGER reject_respawn ON "Character"');
      await f.db.raw("DROP FUNCTION public.reject_respawn()");
      await assert.rejects(post(request));
      const response = await post(request);
      assert.equal(response.status, 200);
      const result = await response.json();
      assert.equal(result.ok, true);
      assert.equal(result.revision, 1);
      assert.equal(result.Experience, 2147483648);
      const replies = await Promise.all(Array.from({ length: 8 }, () => store.respawn(request)));
      for (const replay of replies) assert.deepEqual(replay, result);
      const after = await row();
      assert.equal(after.Life, 110);
      assert.equal(after.Mana, 20);
      assert.equal(after.MapNumber, 0);
      assert.equal(after.MapPosX, 130);
      assert.equal(after.MapPosY, 116);
      assert.equal(after.Money, 1234);
      assert.deepEqual(after.Inventory, before.Inventory);
      assert.equal(after.Experience, -2147483648);
      assert.equal(
        (
          await store.save({
            ...lease,
            name: "RegenHero",
            epoch: selected.epoch,
            revision: 1,
            map: 1,
            x: 100,
            y: 100,
            direction: 3,
          })
        ).ok,
        false,
      );
      assert.equal((await row()).MapNumber, 0);
      assert.equal((await receipt()).vault_authorization, null);
      for (const changed of [{ x: 131 }, { request: randomUUID() }, { positionRevision: 2 }])
        await assert.rejects(store.respawn({ ...request, ...changed }), { status: 409 });
      await assert.rejects(store.receivedDamage({ ...request, life: 110, damage: 1, wear: null }), { status: 409 });
      assert.deepEqual(await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial"), serials);
      assert.deepEqual(await f.db.withSchema("mu_runtime").table("item_locations").orderBy("serial"), locations);
      // New operation cannot heal a living hero; competing respawns of a new death race once.
      const again = { ...request, request: randomUUID(), revision: 1, positionRevision: 2, sourceMap: 0 };
      assert.equal((await store.respawn(again)).ok, false);
      assert.equal((await row()).Life, 110);
      await f.db("Character").where("Name", "RegenHero").update({ Life: 0 });
      const raced = await Promise.allSettled([
        store.respawn({ ...again, request: randomUUID() }),
        store.respawn({ ...again, request: randomUUID() }),
      ]);
      assert.equal(raced.filter((r) => r.status === "fulfilled").length, 1);
      assert.equal((await row()).Life, 110);
    } finally {
      await f.close();
    }
  },
);
