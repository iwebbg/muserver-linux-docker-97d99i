import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { Characters } from "../../dataserver/src/characters.ts";
import { readItemCatalog } from "../../dataserver/src/items/catalog.ts";
import { testInventory } from "../../dataserver/tests/item-fixtures.ts";
test(
  "real encrypted client moves/equips items, peers see gear, refusals stay connected and reconnect retains bytes",
  { timeout: 20000 },
  async () => {
    const f = await worldFixture({ dropFirstMoveReply: true }),
      clients: any[] = [];
    try {
      const catalog = await readItemCatalog("/home/zdev/Downloads/muserver 97d+99i/Data"),
        sessions = new Sessions(f.db, f.secret),
        owner = randomUUID(),
        connection = randomUUID();
      const admin = await sessions.login({
        account: "Audio",
        password: "TestPass",
        owner,
        connection,
        ip: "127.0.0.1",
        server: "ItemFixture",
      });
      if (admin.result !== 1) throw Error("setup login failed");
      const lease = { account: admin.account, owner, connection, token: admin.token },
        store = new Characters(f.db, catalog);
      await store.create({ ...lease, name: "ItemHero", classCode: 0 });
      const original = testInventory(9 << 3);
      await f
        .db("Character")
        .where("Name", "ItemHero")
        .update({ Inventory: original, Strength: 1000, Dexterity: 1000 });
      await sessions.release(lease);
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        { readInventoryMetadata } = await source("/apps/desktop/inventory-assets.ts");
      const profile = await readBundledLoginProfile(clientRoot),
        metadata = await readInventoryMetadata(clientRoot + "/assets/client"),
        dimensions = new Map(metadata.map((i: any) => [i.definition, { width: i.width, height: i.height }]));
      async function login(account: string) {
        const s = new NativeSession(
          { host: "127.0.0.1", port: f.csPort },
          profile,
          () => {},
          (name: string) => Buffer.from(name, "ascii"),
          undefined,
          new Map(metadata.map((i: any) => [i.definition, { speed: i.speed, twoHanded: i.twoHanded }])),
        );
        clients.push(s);
        await s.refresh();
        await s.chooseServer(0);
        await until(() => s.snapshot().phase === "login", "Login stage failed");
        s.login(account, "TestPass");
        await until(() => s.snapshot().phase === "characters", "Roster failed");
        return s;
      }
      const one = await login("Audio");
      one.chooseCharacter(0);
      await until(
        () => one.snapshot().phase === "selected" && one.snapshot().inventory?.length === 3,
        "Seeded inventory not received",
      );
      const two = await login("Other");
      two.createCharacter("PeerHero", 0);
      await until(
        () => two.snapshot().phase === "characters" && two.snapshot().characters.length === 1,
        "Peer create failed",
      );
      two.chooseCharacter(0);
      await until(() => two.snapshot().players?.length === 1, "Peer viewport failed");
      async function move(source: number, destination: number, expected = "accepted") {
        one.moveInventoryItem(source, destination, dimensions);
        await until(
          () => one.snapshot().inventoryMove?.pending === false || one.snapshot().phase === "error",
          "Inventory move response missing",
        );
        assert.equal(one.snapshot().phase, "selected", one.snapshot().message);
        assert.equal(one.snapshot().inventoryMove.result, expected);
      }
      await move(12, 13);
      assert.equal(f.moveAttempts.length, 2, "Dropped post-commit response should retry once");
      assert.equal(f.moveAttempts[0]!.request, f.moveAttempts[1]!.request);
      assert.equal(
        (await f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first())
          .inventory_revision,
        1,
      );
      assert.deepEqual(
        (await f.db("Character").where("Name", "ItemHero").first()).Inventory.subarray(130, 140),
        original.subarray(120, 130),
      );
      await move(13, 0);
      await until(
        () => two.snapshot().players[0]?.equipment?.some((i: any) => i.slot === 0 && i.definition === 160),
        "Peer equipment packet missing",
      );
      assert.equal(one.snapshot().inventory.find((i: any) => i.slot === 0).definition, 160);
      assert.equal(
        two.snapshot().players[0].equipment.find((i: any) => i.slot === 0).level,
        9,
        "Right-hand25 must preserve the actual client raw level nibble",
      );
      await move(0, 12);
      await until(
        () => two.snapshot().players[0]?.equipment?.some((i: any) => i.slot === 0 && i.definition === null),
        "Peer unequip missing",
      );
      await f.db("Character").where("Name", "ItemHero").update({ Strength: 18 });
      await move(44, 2, "refused");
      assert.ok(one.snapshot().inventory.some((i: any) => i.slot === 44));
      await move(16, 17);
      one.disconnect();
      await until(
        async () => (await f.db("MEMB_STAT").where("memb___id", "Audio").first()).ConnectStat === 0,
        "Disconnect cleanup",
      );
      const again = await login("Audio");
      again.chooseCharacter(0);
      await until(
        () => again.snapshot().phase === "selected" && again.snapshot().inventory?.length === 3,
        "Reconnect inventory missing",
      );
      assert.equal(again.snapshot().inventory.find((i: any) => i.definition === 160).slot, 12);
      assert.equal(again.snapshot().inventory.find((i: any) => i.definition === 449).slot, 17);
      assert.deepEqual(
        (await f.db("Character").where("Name", "ItemHero").first()).Inventory.subarray(120, 130),
        original.subarray(120, 130),
      );
    } finally {
      for (const s of clients) s.disconnect();
      await f.close();
    }
  },
);
