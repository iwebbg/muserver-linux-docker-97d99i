import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { Characters } from "../src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { readItemCatalog } from "../src/items/catalog.ts";
import { auditItemLocations } from "../src/items/audit.ts";
import { worldFixture } from "../../gameserver/tests/world-fixture.ts";
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
test(
  "wing wear takes one durability point atomically, fences stale state, refuses non-wings and replays",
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
          server: "Wing",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "WingHero", classCode: 16 });
      const selected = await store.select({ ...lease, name: "WingHero" }),
        row = () => f.db("Character").where("Name", "WingHero").first(),
        wear = async (id: number, durability: number, extra = 0) => {
          const inventory = Buffer.from((await row()).Inventory);
          inventory.fill(255, 70, 80);
          inventory.set([id & 255, 0, durability, 0, 0, 0x44, 0x55, ((id >> 1) & 128) | extra, 17, 29], 70);
          await f.db("Character").where("Name", "WingHero").update({ Inventory: inventory });
          return inventory;
        };
      let revision = 0;
      const call = (inventory: Buffer, extra: object = {}) =>
        store.wingWear({
          ...lease,
          name: "WingHero",
          epoch: selected.epoch,
          request: randomUUID(),
          revision,
          inventoryHash: hash(inventory),
          ...extra,
        });
      let inventory = await wear(385, 10);
      const request = randomUUID(),
        first = await call(inventory, { request });
      assert.deepEqual([first.ok, first.durability, first.revision], [true, 9, 1]);
      assert.equal((await row()).Inventory[72], 9);
      assert.deepEqual(await call(inventory, { request }), first, "replay returns the stored result");
      assert.equal((await row()).Inventory[72], 9, "a replay wears nothing more");
      revision = 1;
      inventory = Buffer.from((await row()).Inventory);
      await assert.rejects(call(inventory, { revision: 0 }), { status: 409 }, "stale revision");
      await assert.rejects(call(Buffer.alloc(760, 1)), { status: 409 }, "stale inventory");
      await assert.rejects(call(inventory, { request: "bad" }), { status: 400 });
      await assert.rejects(call(inventory, { token: "0".repeat(64) }), { status: 403 });
      inventory = await wear(385, 0);
      const spent = await call(inventory);
      assert.deepEqual(
        [spent.ok, spent.reason, spent.revision],
        [false, "no_wing", 1],
        "a spent wing wears no further",
      );
      inventory = await wear(387, 10);
      assert.equal((await call(inventory)).ok, false, "second-generation wings are not supported");
      inventory = await wear(386, 10, 1);
      assert.equal((await call(inventory)).ok, false, "an excellent wing is not supported");
      assert.equal((await auditItemLocations(f.db)).ok, true);
    } finally {
      await f.close();
    }
  },
);
