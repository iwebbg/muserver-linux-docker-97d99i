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
  "helper cost takes 3 Life for Satan and 1 for Dinorant atomically, refuses a lethal or mismatched cost and replays",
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
          server: "Helper",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "PetHero", classCode: 16 });
      const selected = await store.select({ ...lease, name: "PetHero" }),
        row = () => f.db("Character").where("Name", "PetHero").first(),
        wear = async (id: number, durability: number, Life: number) => {
          const inventory = Buffer.from((await row()).Inventory);
          inventory.set([id & 255, 0, durability, 0, 0, 0x44, 0x55, (id >> 1) & 128, 17, 29], 80);
          await f.db("Character").where("Name", "PetHero").update({ Inventory: inventory, Life });
          return inventory;
        };
      let revision = 0;
      const call = async (cost: number, inventory: Buffer, life: number, extra: object = {}) =>
        store.helperCost({
          ...lease,
          name: "PetHero",
          epoch: selected.epoch,
          request: randomUUID(),
          revision,
          life,
          cost,
          inventoryHash: hash(inventory),
          ...extra,
        });
      let inventory = await wear(417, 10, 100);
      const request = randomUUID(),
        input = { request, cost: 3 },
        first = await call(3, inventory, 100, input);
      assert.equal(first.ok, true);
      assert.equal(first.Life, 97);
      assert.equal(first.revision, 1);
      assert.equal((await row()).Life, 97);
      assert.deepEqual(await call(3, inventory, 100, input), first, "replay is idempotent");
      revision = 1;
      assert.equal((await call(1, inventory, 97)).ok, false, "Satan costs 3, not 1");
      assert.equal((await row()).Life, 97);
      await assert.rejects(call(3, inventory, 90), { status: 409 }, "stale Life");
      await assert.rejects(call(2, inventory, 97), { status: 400 });
      await assert.rejects(call(3, Buffer.alloc(760, 1), 97), { status: 409 }, "stale inventory");
      await f.db("Character").where("Name", "PetHero").update({ Life: 3 });
      const lethal = await call(3, inventory, 3);
      assert.equal(lethal.ok, false, "a cost that would leave 0 Life is refused");
      assert.equal(lethal.revision, 1);
      assert.equal((await row()).Life, 3);
      inventory = await wear(417, 0, 50);
      assert.equal((await call(3, inventory, 50)).ok, false, "no durability, no effect");
      inventory = await wear(418, 10, 50);
      assert.equal((await call(3, inventory, 50)).ok, false, "Unilia has no life cost");
      inventory = await wear(419, 10, 50);
      const dino = await call(1, inventory, 50);
      assert.equal(dino.ok, true);
      assert.equal(dino.Life, 49);
      assert.equal((await row()).Life, 49);
    } finally {
      await f.close();
    }
  },
);
