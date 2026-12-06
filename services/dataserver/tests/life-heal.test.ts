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
test("life heal adds Life up to MaxLife atomically, fences stale state and replays", { timeout: 30000 }, async () => {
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
        server: "Heal",
      });
    if (login.result !== 1) throw Error("login failed");
    const lease = { account: login.account, owner, connection, token: login.token };
    await store.create({ ...lease, name: "HealMate", classCode: 16 });
    const selected = await store.select({ ...lease, name: "HealMate" }),
      row = () => f.db("Character").where("Name", "HealMate").first();
    await f.db("Character").where("Name", "HealMate").update({ Life: 50, MaxLife: 100 });
    const inventory = (await row()).Inventory as Buffer;
    const call = (revision: number, life: number, heal: number, extra: object = {}) =>
      store.lifeHeal({
        ...lease,
        name: "HealMate",
        epoch: selected.epoch,
        request: randomUUID(),
        revision,
        life,
        heal,
        inventoryHash: hash(inventory),
        ...extra,
      });
    const request = randomUUID(),
      first = await call(0, 50, 30, { request });
    assert.deepEqual([first.ok, first.Life, first.revision], [true, 80, 1]);
    assert.equal((await row()).Life, 80);
    assert.deepEqual(await call(0, 50, 30, { request }), first, "replay returns the stored result");
    assert.equal((await row()).Life, 80, "a replay heals nothing more");
    const capped = await call(1, 80, 60);
    assert.deepEqual([capped.Life, capped.revision], [100, 2], "capped at MaxLife");
    await f.db("Character").where("Name", "HealMate").update({ Life: 10 });
    const fraction = await call(2, 10, 1.5);
    assert.deepEqual([fraction.Life, fraction.revision], [11.5, 3], "a regeneration percentage can be fractional");
    await f.db("Character").where("Name", "HealMate").update({ Life: 100 });
    await assert.rejects(call(1, 100, 5), { status: 409 }, "stale revision");
    await assert.rejects(call(3, 90, 5), { status: 409 }, "stale Life");
    await assert.rejects(call(2, 100, 0), { status: 400 });
    await assert.rejects(call(2, 100, -1), { status: 400 });
    await assert.rejects(call(2, 100, 0.1), { status: 400 }, "the heal must be a float32 value");
    await assert.rejects(call(3, 100, 70000), { status: 400 });
    await assert.rejects(call(3, 100, 5, { inventoryHash: "0".repeat(64) }), { status: 409 });
    await assert.rejects(call(3, 100, 5, { token: "0".repeat(64) }), { status: 403 });
  } finally {
    await f.close();
  }
});
