import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { readItemCatalog } from "../src/items/catalog.ts";
import { Characters } from "../src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { readGroundSettings } from "../src/config/ground.ts";
import { worldFixture } from "../../gameserver/tests/world-fixture.ts";
const hash = (b: Buffer) => createHash("sha256").update(b).digest("hex");
test("a reserved ground item may be taken early by a party mate of the owner only", { timeout: 30000 }, async () => {
  const f = await worldFixture({ groundSettings: readGroundSettings({ MU_LOOTING_TIME_SECONDS: "60" }) });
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
          server: "Ground",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name, classCode });
      const selected = await store.select({ ...lease, name });
      return { ...lease, name, epoch: selected.epoch };
    }
    const a = await select("Audio", "LootOwner", 16),
      b = await select("Other", "LootMate", 0);
    await store.groundClaim({ owner });
    const item = Buffer.from([192, 0, 2, 0, 0, 0, 0, 128, 17, 29]),
      key = randomUUID(),
      now = Date.now();
    await f.db
      .withSchema("mu_runtime")
      .table("ground_items")
      .insert({
        ground_id: key,
        map_id: 0,
        slot: 5,
        x: 182,
        y: 128,
        item,
        created_account: "Audio",
        owner_account: "Audio",
        owner_name: a.name,
        loot_until: new Date(now + 60000),
        expires_at: new Date(now + 120000),
      });
    const pickup = async (partyNames?: string[]) => {
      const row = await f.db("Character").where("Name", b.name).first();
      return {
        ...b,
        kind: "pickup" as const,
        slot: 5,
        key,
        map: 0,
        x: 182,
        y: 128,
        request: randomUUID(),
        revision: row.inventory_revision ?? 0,
        inventoryHash: hash(row.Inventory),
        ...(partyNames ? { partyNames } : {}),
      };
    };
    const refused = await store.groundTransfer(await pickup());
    assert.equal(refused.ok, false);
    assert.equal(refused.reason, "loot_reserved");
    const stranger = await store.groundTransfer(await pickup(["Someone"]));
    assert.equal(stranger.ok, false, "a party that does not include the owner changes nothing");
    for (const bad of [["x"], ["a b c d e"], [1], ["Fine1", "Fine2", "Fine3", "Fine4", "Fine5"]])
      await assert.rejects(store.groundTransfer(await pickup(bad as string[])), { status: 400 });
    const taken = await store.groundTransfer(await pickup([a.name]));
    assert.equal(taken.ok, true);
    assert.equal(taken.reason, null);
  } finally {
    await f.close();
  }
});
