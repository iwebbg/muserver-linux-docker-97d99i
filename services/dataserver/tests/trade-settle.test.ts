import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { Characters } from "../src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { readItemCatalog } from "../src/items/catalog.ts";
import { auditItemLocations } from "../src/items/audit.ts";
import { tradeInventories } from "../src/items/trade.ts";
import { worldFixture } from "../../gameserver/tests/world-fixture.ts";
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex"),
  apple = (serial: number) => Buffer.from([192, 0, 2, 0, 0, 0, serial, 128, 17, 29]),
  cherry = (serial: number) => Buffer.from([193, 0, 1, 0, 0, 0, serial, 128, 17, 29]);
test("pure trade planning removes offers first, places the partner's items first-fit and refuses bad states", async () => {
  const catalog = await readItemCatalog(""),
    bag = (items: [number, Buffer][]) => {
      const b = Buffer.alloc(760, 255);
      for (const [slot, item] of items) item.copy(b, slot * 10);
      return b;
    },
    side = (items: [number, Buffer][], offers: number[], Money = 1000, offeredMoney = 0) => ({
      Inventory: bag(items),
      Money,
      offers: offers.map((slot) => ({ slot, item: items.find(([s]) => s === slot)![1] })),
      offeredMoney,
    });
  const ok = tradeInventories(side([[12, apple(1)]], [12], 1000, 100), side([[20, cherry(2)]], [20], 500, 40), catalog);
  assert.equal(ok.ok, true);
  if (!ok.ok) return;
  assert.deepEqual([ok.moneyA, ok.moneyB], [940, 560]);
  assert.deepEqual(
    ok.aFinal.subarray(120, 130),
    cherry(2),
    "A receives B's item in the first free slot (A's own was removed)",
  );
  assert.deepEqual(ok.bFinal.subarray(120, 130), apple(1));
  assert.deepEqual(ok.aOut.subarray(120, 130), Buffer.alloc(10, 255));
  const stale = side([[12, apple(1)]], [12]);
  stale.offers[0]!.item[2] = 1;
  assert.equal(tradeInventories(stale, side([], []), catalog).reason, "offer_changed");
  assert.equal(tradeInventories(side([], [], 10, 11), side([], []), catalog).reason, "invalid_money");
  assert.equal(tradeInventories(side([], [], 1999999999, 0), side([], [], 5, 5), catalog).reason, "money_cap");
  const full: [number, Buffer][] = Array.from({ length: 64 }, (_, i) => [12 + i, apple(100 + i)]);
  assert.equal(tradeInventories(side([[12, apple(1)]], [12]), side(full, []), catalog).reason, "no_room");
  assert.equal(
    tradeInventories({ ...side([[12, apple(1)]], [12]), offers: [{ slot: 5, item: apple(1) }] }, side([], []), catalog)
      .reason,
    "invalid_offer",
  );
});
test(
  "trade settlement is atomic, fenced, replay-safe and leaves one copy of every item",
  { timeout: 40000 },
  async () => {
    const f = await worldFixture();
    try {
      const store = new Characters(f.db, await readItemCatalog("")),
        sessions = new Sessions(f.db, f.secret),
        owner = randomUUID();
      async function select(account: string, name: string, classCode: number) {
        const connection = randomUUID(),
          login = await sessions.login({
            account,
            password: "TestPass",
            owner,
            connection,
            ip: "127.0.0.1",
            server: "Trade",
          });
        if (login.result !== 1) throw Error("login failed");
        const lease = { account: login.account, owner, connection, token: login.token };
        await store.create({ ...lease, name, classCode });
        const selected = await store.select({ ...lease, name });
        return { ...lease, name, epoch: selected.epoch };
      }
      const a = await select("Audio", "TrdSeller", 16),
        b = await select("Other", "TrdBuyer", 0),
        row = (name: string) => f.db("Character").where("Name", name).first(),
        lease = (account: string) =>
          f.db.withSchema("mu_runtime").table("session_leases").where("account_id", account).first();
      const put = async (name: string, items: [number, Buffer][], Money: number) => {
        const inventory = Buffer.alloc(760, 255);
        for (const [slot, item] of items) item.copy(inventory, slot * 10);
        await f.db("Character").where("Name", name).update({ Inventory: inventory, Money });
        return inventory;
      };
      const invA = await put(
          a.name,
          [
            [12, apple(1)],
            [13, apple(3)],
          ],
          1000,
        ),
        invB = await put(b.name, [[14, cherry(2)]], 500);
      const party = async (who: typeof a, inventory: Buffer, money: number, offers: [number, Buffer][]) => ({
          ...who,
          revision: (await lease(who.account)).inventory_revision,
          inventoryHash: hash(inventory),
          money,
          offers: offers.map(([slot, item]) => ({ slot, item: item.toString("hex") })),
        }),
        request = randomUUID(),
        input = async () => ({
          request,
          a: await party(a, invA, 100, [[12, apple(1)]]),
          b: await party(b, invB, 40, [[14, cherry(2)]]),
        });
      const before = [await row(a.name), await row(b.name)],
        stale = await input();
      stale.a.revision = 5;
      await assert.rejects(store.tradeSettle(stale), { status: 409 }, "revision fence");
      await assert.rejects(
        store.tradeSettle({ ...(await input()), b: { ...(await input()).b, inventoryHash: "00".repeat(32) } }),
        {
          status: 409,
        },
      );
      await assert.rejects(
        store.tradeSettle({ ...(await input()), b: { ...(await input()).b, token: "0".repeat(64) } }),
        {
          status: 403,
        },
      );
      await assert.rejects(store.tradeSettle({ ...(await input()), request: "bad" }), { status: 400 });
      await assert.rejects(store.tradeSettle({ ...(await input()), b: { ...(await input()).a } }), { status: 400 });
      assert.deepEqual([await row(a.name), await row(b.name)], before, "rejections change nothing");
      const refused = await store.tradeSettle({
        ...(await input()),
        a: await party(a, invA, 100, [[12, apple(9)]]),
      });
      assert.equal(refused.ok, false);
      assert.equal(refused.reason, "offer_changed");
      assert.deepEqual([await row(a.name), await row(b.name)], before, "a refusal changes nothing");
      const original = await input(),
        done = await store.tradeSettle(original);
      assert.equal(done.ok, true);
      assert.deepEqual([done.a.revision, done.b.revision], [1, 1]);
      const afterA = await row(a.name),
        afterB = await row(b.name);
      assert.deepEqual(afterA.Inventory.subarray(120, 130), cherry(2), "the seller got the cherry in the freed slot");
      assert.deepEqual(afterA.Inventory.subarray(130, 140), apple(3), "unoffered items stay");
      assert.deepEqual(afterB.Inventory.subarray(120, 130), apple(1));
      assert.equal(
        afterB.Inventory.subarray(140, 150).every((x: number) => x === 255),
        true,
      );
      assert.deepEqual([afterA.Money, afterB.Money], [940, 560]);
      assert.equal(done.a.Inventory, afterA.Inventory.toString("hex"));
      assert.deepEqual(await store.tradeSettle(original), done, "replay returns the same settlement");
      assert.equal((await row(a.name)).Money, 940, "a replay moves nothing");
      assert.equal((await auditItemLocations(f.db)).ok, true);
    } finally {
      await f.close();
    }
  },
);
