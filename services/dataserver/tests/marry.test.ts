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
  "marry pays both, marks both durably, fences both leases, replays, refuses and select reports spouse, VIP and resets",
  { timeout: 30000 },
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
            server: "M",
          });
        if (login.result !== 1) throw Error("login failed");
        const lease = { account: login.account, owner, connection, token: login.token };
        await store.create({ ...lease, name, classCode });
        const selected = await store.select({ ...lease, name });
        return { lease, name, selected };
      }
      const husband = await select("Audio", "MarryHusb", 16),
        wife = await select("Other", "MarryWife", 32),
        row = (name: string) => f.db("Character").where("Name", name).first();
      assert.equal(husband.selected.marryName, "");
      assert.equal(husband.selected.resets, 0);
      await f
        .db("Character")
        .where("Name", "MarryHusb")
        .update({ cLevel: 120, Money: 30000, Resets: 4, IsVip: 1, VipExpirationTime: 2000000000 });
      await f.db("Character").where("Name", "MarryWife").update({ cLevel: 120, Money: 20000 });
      const request = async (extra: object = {}, spouse: object = {}) => ({
        ...husband.lease,
        name: husband.name,
        epoch: husband.selected.epoch,
        request: randomUUID(),
        revision: 0,
        inventoryHash: hash((await row("MarryHusb")).Inventory),
        price: 10000,
        minLevel: 100,
        spouse: {
          account: "Other",
          name: "MarryWife",
          epoch: wife.selected.epoch,
          revision: 0,
          inventoryHash: hash((await row("MarryWife")).Inventory),
          ...spouse,
        },
        ...extra,
      });
      // refusals change nothing and replay-safe fences are 409
      await assert.rejects(store.marry(await request({ revision: 5 })), { status: 409 }, "stale own revision");
      await assert.rejects(store.marry(await request({}, { revision: 5 })), { status: 409 }, "stale spouse revision");
      await assert.rejects(store.marry(await request({}, { inventoryHash: "0".repeat(64) })), { status: 409 });
      await assert.rejects(store.marry(await request({}, { epoch: "nope" })), { status: 409 }, "spouse not in game");
      await assert.rejects(store.marry(await request({}, { account: "Audio" })), { status: 400 });
      await assert.rejects(store.marry(await request({ token: "0".repeat(64) })), { status: 403 });
      const poor = await store.marry(await request({ price: 25000 }));
      assert.deepEqual([poor.ok, poor.reason, poor.revision], [false, "spouse_money", 0]);
      const level = await store.marry(await request({ minLevel: 121 }));
      assert.deepEqual([level.ok, level.reason], [false, "level"]);
      assert.equal((await row("MarryHusb")).IsMarried, 0);
      const first = await request();
      const done = await store.marry(first);
      assert.deepEqual(
        [done.ok, done.reason, done.Money, done.spouseMoney, done.revision, done.spouseRevision],
        [true, "married_now", 20000, 10000, 1, 1],
      );
      const [h, w] = [await row("MarryHusb"), await row("MarryWife")];
      assert.deepEqual([h.Money, h.IsMarried, h.MarryName], [20000, 1, "MarryWife"]);
      assert.deepEqual([w.Money, w.IsMarried, w.MarryName], [10000, 1, "MarryHusb"]);
      assert.deepEqual(await store.marry(first), done, "replay returns the stored result and pays nothing more");
      assert.equal((await row("MarryHusb")).Money, 20000);
      const again = await store.marry(await request({ revision: 1 }, { revision: 1 }));
      assert.deepEqual([again.ok, again.reason, again.revision], [false, "married", 1]);
      // the next entry reports the spouse, the VIP expiry and the resets
      await store.leave?.({ ...husband.lease, name: husband.name, epoch: husband.selected.epoch } as never);
      const entered = await store.select({ ...husband.lease, name: husband.name });
      assert.equal(entered.marryName, "MarryWife");
      assert.equal(entered.resets, 4);
      assert.equal(entered.vipUntil, 2000000000, "a bought VIP survives the next entry");
    } finally {
      await f.close();
    }
  },
);
