import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { source } from "../../gameserver/tests/world-fixture.ts";
import { readItemCatalog } from "../src/items/catalog.ts";
import { equipmentDurability, equipmentPrice } from "../src/items/equipment-price.ts";
import { shopStock } from "../src/items/commerce.ts";
const root = "/home/zdev/Downloads/muserver 97d+99i/Data";
test("additional/excellent packing, durability and original resource-backed buy values", async () => {
  const catalog = await readItemCatalog(root),
    { readInventoryMetadata } = await source("/apps/desktop/inventory-assets.ts"),
    { itemPrice } = await source("/packages/game/src/item-price.ts"),
    metadata = await readInventoryMetadata("/home/zdev/Downloads/DarksTeam 97d99i Client");
  const saleDifferences: unknown[] = [],
    buyDifferences: unknown[] = [];
  let comparisons = 0;
  for (const id of [4, 196, 229, 271]) {
    const definition = catalog.definitions.get(id)!,
      peer = metadata.find((m: any) => m.definition === id);
    for (const level of [0, 9, 11])
      for (const additional of [0, 1, 2, 3, 4])
        for (const excellent of Array.from({ length: 64 }, (_, i) => i)) {
          const flags = level * 8 + 4 + (id === 4 || id === 196 ? 128 : 0) + (additional & 3),
            options = (id >= 256 ? 128 : 0) | (additional === 4 ? 64 : 0) | excellent,
            maximum = equipmentDurability(definition, level, excellent)!;
          assert.equal(maximum, equipmentDurability(definition, level)! + (excellent ? 15 : 0));
          for (const durability of [maximum, Math.floor(maximum / 2), 0]) {
            const price = equipmentPrice(definition, flags, options, durability);
            assert.ok(price, "Canonical reviewed combinations remain in uint32 range");
            comparisons++;
            const item = { definition: id, level, flags, options, durability };
            const displayedBuy = itemPrice(item, peer, "buy");
            if (price.buy !== displayedBuy) assert.equal(Math.abs(price.buy - displayedBuy), 100);
            if (price.buy !== displayedBuy && durability === maximum)
              buyDifferences.push({ id, level, additional, excellent, source: price.buy, display: displayedBuy });
            const displayed = itemPrice(item, peer, "sell");
            if (price.sell !== displayed) assert.equal(Math.abs(price.sell - displayed), 100);
            if (price.sell !== displayed)
              saleDifferences.push({
                id,
                level,
                additional,
                excellent,
                durability,
                source: price.sell,
                display: displayed,
              });
          }
        }
  }
  assert.equal(comparisons, 11520);
  assert.equal(buyDifferences.length, 57, "Reviewed source-vs-client buy rounding gaps");
  assert.equal(saleDifferences.length, 95, "Reviewed source-vs-client sale rounding gaps");
  console.log(
    JSON.stringify({
      comparisons,
      buyDifferenceCount: buyDifferences.length,
      saleDifferenceCount: saleDifferences.length,
      buyExamples: buyDifferences.slice(0, 6),
      saleExamples: saleDifferences.slice(0, 6),
    }),
  );
  const scimitar = catalog.definitions.get(4)!;
  assert.equal(equipmentDurability(scimitar, 9, 1), 53);
  assert.deepEqual(equipmentPrice(scimitar, 206, 63, 53), { buy: 135029700, sell: 45009900 });
  assert.equal(
    itemPrice(
      { definition: 4, level: 9, flags: 206, options: 63, durability: 53 },
      metadata.find((m: any) => m.definition === 4),
      "buy",
    ),
    135029600,
  );
  assert.deepEqual(equipmentPrice(scimitar, 204, 127, 53), { buy: 371331800, sell: 123777200 });
  assert.equal(equipmentDurability(scimitar, 9, 0), 38);
  assert.ok(equipmentPrice(scimitar, 204, 64, 38), "Additional4 is not excellent");
  for (const additional of [5, 6, 7]) assert.equal(equipmentPrice(scimitar, 204 + (additional & 3), 64, 38), null);
  assert.equal(equipmentPrice({ ...scimitar, option: false }, 204, 1, 53), null);
  assert.equal(equipmentPrice({ ...scimitar, level: 10000 }, 204, 63, 53), null, "No uint32 price wrapping");
  const stock = shopStock(catalog, 5);
  assert.equal(stock.length, 18);
  for (const row of stock.slice(-4)) {
    const id = row.bytes[0]! | ((row.bytes[7]! & 128) << 1),
      item = { definition: id, level: 0, flags: row.bytes[1]!, options: row.bytes[7]!, durability: row.bytes[2]! },
      price = equipmentPrice(catalog.definitions.get(id)!, item.flags, item.options, item.durability)!;
    for (const mode of ["buy", "sell"] as const)
      assert.equal(
        price[mode],
        itemPrice(
          item,
          metadata.find((m: any) => m.definition === id),
          mode,
        ),
      );
  }
  assert.deepEqual(
    stock.slice(-4).map((s) => s.bytes[1]),
    [1, 1, 1, 1],
  );
  const fixture = {
    ...catalog,
    shops: new Map(catalog.shops).set(0, [
      { definition: 4, level: 9, durability: 53, skill: 1, luck: 1, option: 4, excellent: 63 },
    ]),
  };
  const [excellent] = shopStock(fixture, 0);
  assert.ok(excellent);
  assert.equal(
    Buffer.from([excellent.bytes[0]!, excellent.bytes[1]!, excellent.bytes[2]!, excellent.bytes[7]!]).toString("hex"),
    "04cc357f",
  );
  fixture.shops.set(0, [{ ...fixture.shops.get(0)![0]!, durability: 0 }]);
  assert.equal(
    shopStock(fixture, 0).length,
    0,
    "Upgraded excellent default durability is unverified; require explicit source value",
  );
});

test(
  "excellent/additional mint and sale stay atomic, idempotent and preserve serial/options on SQL failure",
  { timeout: 15000 },
  async () => {
    const { worldFixture } = await import("../../gameserver/tests/world-fixture.ts"),
      { Sessions } = await import("../../authserver/src/sessions.ts"),
      { Characters } = await import("../src/characters.ts"),
      { randomUUID } = await import("node:crypto");
    const base = await readItemCatalog(root),
      catalog = {
        ...base,
        shops: new Map(base.shops).set(0, [
          { definition: 4, level: 9, durability: 53, skill: 1, luck: 1, option: 4, excellent: 63 },
        ]),
      },
      f = await worldFixture({ catalog });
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
          server: "Options",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "OptionHero", classCode: 0 });
      await f.db("Character").where("Name", "OptionHero").update({ Money: 1000000000 });
      const selection = await store.select({ ...lease, name: "OptionHero" }),
        request = {
          ...lease,
          name: "OptionHero",
          epoch: selection.epoch,
          request: randomUUID(),
          revision: 0,
          shop: 0,
          kind: "buy" as const,
          slot: 0,
        };
      const results = await Promise.all(Array.from({ length: 8 }, () => store.commerce(request)));
      assert.ok(
        results.every((r) => r.ok && r.revision === 1 && r.Money === 628668200 && r.Inventory === results[0].Inventory),
      );
      const row = () => f.db("Character").where("Name", "OptionHero").first(),
        before = await row(),
        serial = before.Inventory.readUInt32BE(123);
      assert.ok(serial > 0);
      assert.equal(before.Inventory[121], 204);
      assert.equal(before.Inventory[122], 53);
      assert.equal(before.Inventory[127], 127);
      assert.equal((await f.db.withSchema("mu_runtime").table("item_serials").count("* as n"))[0]!.n, "1");
      await f.db.raw(
        "CREATE FUNCTION public.reject_option_sale() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected option sale failure'; END; $$",
      );
      await f.db.raw(
        'CREATE TRIGGER reject_option_sale AFTER UPDATE OF "Inventory" ON "Character" FOR EACH ROW EXECUTE FUNCTION public.reject_option_sale()',
      );
      const sale = { ...request, request: randomUUID(), revision: 1, kind: "sell" as const, slot: 12 };
      await assert.rejects(store.commerce(sale), { code: "P0001" });
      assert.equal((await row()).Money, before.Money);
      assert.deepEqual((await row()).Inventory, before.Inventory);
      assert.equal(
        (await f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first())
          .item_operation_id,
        request.request,
      );
      await f.db.raw('DROP TRIGGER reject_option_sale ON "Character"');
      await f.db.raw("DROP FUNCTION public.reject_option_sale()");
      const sold = await store.commerce(sale);
      assert.equal(sold.Money, 752445400);
      assert.equal(sold.ok, true);
      assert.equal((await f.db.withSchema("mu_runtime").table("item_serials").where("serial", serial)).length, 1);
    } finally {
      await f.close();
    }
  },
);
test(
  "encrypted client receives all excellent/additional bits, moves/reconnects and sells without duplicate minting",
  { timeout: 20000 },
  async () => {
    const { worldFixture, clientRoot, until } = await import("../../gameserver/tests/world-fixture.ts"),
      { Sessions } = await import("../../authserver/src/sessions.ts"),
      { Characters } = await import("../src/characters.ts"),
      { randomUUID } = await import("node:crypto"),
      { moveInventory, wireItem } = await import("../src/items/inventory.ts");
    const base = await readItemCatalog(root),
      catalog = {
        ...base,
        shops: new Map(base.shops).set(0, [
          { definition: 4, level: 9, durability: 53, skill: 1, luck: 1, option: 4, excellent: 63 },
        ]),
      },
      f = await worldFixture({ catalog, dropFirstCommerceReply: true }),
      clients: any[] = [];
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
          server: "OptionSetup",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "OptionHero", classCode: 0 });
      const npc = [...f.world.merchants.values()].find((m) => m.definition === 251)!;
      assert.ok(f.world.valid(0, npc.x, npc.y - 1));
      await f
        .db("Character")
        .where("Name", "OptionHero")
        .update({ Money: 1000000000, MapPosX: npc.x, MapPosY: npc.y - 1 });
      await sessions.release(lease);
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        { readInventoryMetadata } = await source("/apps/desktop/inventory-assets.ts"),
        profile = await readBundledLoginProfile(clientRoot),
        metadata = await readInventoryMetadata(clientRoot + "/assets/client"),
        dimensions = new Map(metadata.map((m: any) => [m.definition, { width: m.width, height: m.height }]));
      async function connect() {
        const client = new NativeSession(
          { host: "127.0.0.1", port: f.csPort },
          profile,
          () => {},
          (name: string) => Buffer.from(name, "ascii"),
        );
        clients.push(client);
        await client.refresh();
        await client.chooseServer(0);
        await until(() => client.snapshot().phase === "login", "Login not ready");
        client.login("Audio", "TestPass");
        await until(() => client.snapshot().phase === "characters", "Roster not ready");
        client.chooseCharacter(0);
        await until(
          () =>
            client.snapshot().phase === "selected" &&
            client.snapshot().creatures?.some((m: any) => m.definition === 251),
          "Blacksmith not visible",
        );
        return client;
      }
      let client = await connect();
      client.talkToShop(npc.id);
      await until(() => client.snapshot().npcConversation?.items?.length === 1, "Option stock missing");
      const stock = client.snapshot().npcConversation.items[0];
      assert.equal(stock.flags, 204);
      assert.equal(stock.options, 127);
      assert.equal(stock.durability, 53);
      client.purchaseShopItem(0);
      await until(
        () => client.snapshot().shopPurchase?.pending === false && client.snapshot().entry.money === 628668200,
        "Option purchase not committed",
      );
      const inventory = (await f.db("Character").where("Name", "OptionHero").first()).Inventory,
        original = Buffer.from(inventory.subarray(120, 130)),
        serial = original.readUInt32BE(3);
      assert.equal(f.commerceAttempts.length, 2);
      assert.equal(f.commerceAttempts[0]!.request, f.commerceAttempts[1]!.request);
      const noSkill = Buffer.from(inventory);
      noSkill[121] = 76;
      assert.equal(
        moveInventory(
          noSkill,
          catalog,
          { Class: 16, Strength: 1000, Dexterity: 1000 },
          12,
          0,
          wireItem(noSkill.subarray(120, 130)),
        ).ok,
        false,
        "Excellent worn effects remain refused even without skill",
      );
      client.closeNpcConversation();
      client.moveInventoryItem(12, 14, dimensions);
      await until(() => client.snapshot().inventoryMove?.pending === false, "Option bag move missing");
      assert.equal(client.snapshot().inventoryMove.result, "accepted");
      assert.deepEqual(
        (await f.db("Character").where("Name", "OptionHero").first()).Inventory.subarray(140, 150),
        original,
      );
      client.disconnect();
      await until(
        async () => (await f.db("MEMB_STAT").where("memb___id", "Audio").first()).ConnectStat === 0,
        "Option disconnect cleanup",
      );
      client = await connect();
      const item = client.snapshot().inventory[0];
      assert.equal(item.slot, 14);
      assert.equal(item.options, 127);
      assert.equal(item.flags, 204);
      assert.equal(item.durability, 53);
      client.talkToShop(npc.id);
      await until(() => client.snapshot().npcConversation?.items?.length === 1, "Option shop reopen");
      client.sellInventoryPotion(14);
      await until(() => client.snapshot().shopSale?.pending === false, "Option sale missing");
      assert.equal(client.snapshot().shopSale.result, "sold");
      assert.equal(client.snapshot().entry.money, 752445400);
      assert.equal((await f.db.withSchema("mu_runtime").table("item_serials").where("serial", serial)).length, 1);
      assert.deepEqual((await f.db("Character").where("Name", "OptionHero").first()).Inventory, Buffer.alloc(760, 255));
    } finally {
      for (const client of clients) client.disconnect();
      await f.close();
    }
  },
);
