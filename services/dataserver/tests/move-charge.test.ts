import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { Characters } from "../src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { readItemCatalog } from "../src/items/catalog.ts";
import { worldFixture } from "../../gameserver/tests/world-fixture.ts";
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
test(
  "move charge debits the price once, names the missing requirement, fences stale state and replays",
  {
    timeout: 30000,
  },
  async () => {
    const f = await worldFixture();
    try {
      const store = new Characters(f.db, await readItemCatalog("")),
        sessions = new Sessions(f.db, f.secret),
        owner = randomUUID(),
        connection = randomUUID(),
        login = await sessions.login({
          account: "Audio",
          password: "TestPass",
          owner,
          connection,
          ip: "127.0.0.1",
          server: "Move",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "MoveHero", classCode: 16 });
      const selected = await store.select({ ...lease, name: "MoveHero" }),
        row = () => f.db("Character").where("Name", "MoveHero").first();
      await f.db("Character").where("Name", "MoveHero").update({ cLevel: 60, Money: 5000, Resets: 2, GrandResets: 0 });
      const inventory = (await row()).Inventory as Buffer;
      let revision = 0;
      const call = (extra: object = {}) =>
        store.moveCharge({
          ...lease,
          name: "MoveHero",
          epoch: selected.epoch,
          request: randomUUID(),
          revision,
          inventoryHash: hash(inventory),
          destination: "noria",
          price: 2000,
          minLevel: 50,
          minResets: 0,
          minGrandResets: 0,
          vipOnly: 0,
          ...extra,
        });
      for (const [extra, reason, limit] of [
        [{ minLevel: 100 }, "level", 100],
        [{ minResets: 3 }, "resets", 3],
        [{ minGrandResets: 1 }, "grand_resets", 1],
        [{ vipOnly: 1 }, "vip", null],
        [{ price: 5001 }, "money", 5001],
      ] as const) {
        const refused = await call(extra);
        assert.deepEqual(
          [refused.ok, refused.reason, refused.limit, refused.revision],
          [false, reason, limit, 0],
          reason,
        );
        assert.equal((await row()).Money, 5000, "a refusal debits nothing");
      }
      const request = randomUUID(),
        done = await call({ request });
      assert.deepEqual([done.ok, done.reason, done.Money, done.revision], [true, "moved", 3000, 1]);
      assert.equal((await row()).Money, 3000);
      assert.deepEqual(await call({ request }), done, "replay returns the stored result");
      assert.equal((await row()).Money, 3000, "a replay debits nothing more");
      revision = 1;
      await f.db("Character").where("Name", "MoveHero").update({ IsVip: 1, VipExpirationTime: 2147483647 });
      assert.equal((await call({ vipOnly: 1, price: 0 })).ok, true, "an active VIP passes a VIP destination");
      assert.equal((await row()).Money, 3000, "a free destination debits nothing");
      revision = 2;
      const command = (extra: object = {}) => {
        const { destination, ...rest } = {
          ...lease,
          name: "MoveHero",
          epoch: selected.epoch,
          request: randomUUID(),
          revision,
          inventoryHash: hash(inventory),
          destination: "",
          command: "online",
          price: 500,
          minLevel: 1,
          minResets: 0,
          minGrandResets: 0,
          vipOnly: 0 as const,
          ...extra,
        };
        void destination;
        return store.commandCharge(rest as Parameters<typeof store.commandCharge>[0]);
      };
      const credits = await command({ minCredits: 5 });
      assert.deepEqual([credits.ok, credits.reason, credits.limit], [false, "credits", 5], "no credits row");
      await f.db("MEMB_CREDITS").insert({ memb___id: login.account, credits: 5 });
      const charged = await command({ minCredits: 5 }),
        before = charged.Money;
      assert.deepEqual([charged.ok, charged.reason, charged.revision], [true, "charged", 3]);
      assert.equal((await row()).Money, before);
      assert.equal((await f.db("MEMB_CREDITS").where("memb___id", login.account).first()).credits, 5, "never debited");
      revision = 3;
      await assert.rejects(command({ command: "Bad Name" }), { status: 400 });
      await assert.rejects(command({ minCredits: -1 }), { status: 400 });
      const bag = Buffer.from(inventory);
      bag.set([128, 2, 20, 0, 0, 0, 0, 128, 17, 29], 70);
      bag.set([128, 2, 20, 0, 0, 0, 0, 128, 17, 29], 130);
      await f.db("Character").where("Name", "MoveHero").update({ Inventory: bag });
      const clear = (extra: object = {}) =>
        store.clearInventory({
          ...lease,
          name: "MoveHero",
          epoch: selected.epoch,
          request: randomUUID(),
          revision,
          inventoryHash: hash(bag),
          price: 100,
          minLevel: 1,
          minResets: 0,
          minGrandResets: 0,
          vipOnly: 0,
          ...extra,
        });
      const refusedClear = await clear({ minResets: 9 });
      assert.deepEqual([refusedClear.ok, refusedClear.reason, refusedClear.limit], [false, "resets", 9]);
      assert.equal(Buffer.compare((await row()).Inventory, bag), 0, "a refusal keeps the bag");
      const clearRequest = randomUUID(),
        cleared = await clear({ request: clearRequest });
      assert.deepEqual([cleared.ok, cleared.reason, cleared.revision], [true, "cleared", 4]);
      const stored = (await row()).Inventory as Buffer;
      assert.ok(
        stored.subarray(120).every((b) => b === 255),
        "the bag is emptied",
      );
      assert.deepEqual([...stored.subarray(0, 120)], [...bag.subarray(0, 120)], "worn slots stay");
      assert.equal(cleared.Inventory, stored.toString("hex"));
      assert.deepEqual(await clear({ request: clearRequest }), cleared, "replay returns the stored result");
      revision = 4;
      await assert.rejects(call({ revision: 0 }), { status: 409 }, "stale revision");
      await assert.rejects(call({ inventoryHash: "0".repeat(64) }), { status: 409 });
      await assert.rejects(call({ price: -1 }), { status: 400 });
      await assert.rejects(call({ destination: "No Where" }), { status: 400 });
      await assert.rejects(call({ vipOnly: 2 }), { status: 400 });
      await assert.rejects(call({ token: "0".repeat(64) }), { status: 403 });
    } finally {
      await f.close();
    }
  },
);
