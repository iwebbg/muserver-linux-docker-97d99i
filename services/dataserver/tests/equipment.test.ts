import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { worldFixture, source, clientRoot, until } from "../../gameserver/tests/world-fixture.ts";
import { readItemCatalog } from "../src/items/catalog.ts";
import {
  armorDurability,
  armorPrice,
  equipmentDurability,
  equipmentPrice,
  nativeWeaponSkill,
} from "../src/items/equipment-price.ts";
import { shopStock, commerce } from "../src/items/commerce.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { Characters } from "../src/characters.ts";
const root = "/home/zdev/Downloads/muserver 97d+99i/Data";
test("Blacksmith plain/luck armor prices and durability follow native source and Windows display", async () => {
  const catalog = await readItemCatalog(root),
    stock = shopStock(catalog, 0).filter((row) => (row.bytes[0]! | ((row.bytes[7]! & 128) << 1)) >= 224),
    { readInventoryMetadata } = await source("/apps/desktop/inventory-assets.ts"),
    { itemPrice } = await source("/packages/game/src/item-price.ts"),
    metadata = await readInventoryMetadata("/home/zdev/Downloads/DarksTeam 97d99i Client");
  assert.equal(stock.length, 5);
  for (const row of stock) {
    const id = row.bytes[0]! | ((row.bytes[7]! & 128) << 1),
      definition = catalog.definitions.get(id)!,
      original = metadata.find((m: any) => m.definition === id);
    assert.equal(row.bytes[1], 76);
    assert.equal(row.bytes[2], armorDurability(definition, 9));
    for (const durability of [row.bytes[2]!, Math.floor(row.bytes[2]! / 2), 0]) {
      const price = armorPrice(definition, 76, row.bytes[7]!, durability)!;
      for (const mode of ["buy", "sell"] as const)
        assert.equal(
          price[mode],
          itemPrice({ definition: id, level: 9, flags: 76, options: row.bytes[7]!, durability }, original, mode),
          `${id} ${mode} wear${durability}`,
        );
    }
  }
  // Plenty of empty single cells must not be mistaken for an armor rectangle.
  const fragmented = Buffer.alloc(760, 255);
  for (let slot = 12; slot < 68; slot++) fragmented.set([0xc1, 0, 3, 0, 0, 0, 0, 0x80, 0, 0], slot * 10);
  const refused = commerce(fragmented, 2000000, catalog, 0, "buy", stock[0]!.slot);
  assert.equal(refused.reason, "inventory_full");
  assert.equal(refused.Money, 2000000);
  assert.equal(refused.Inventory, fragmented.toString("hex"));
  for (const slot of [66, 67, 74, 75]) fragmented.fill(255, slot * 10, slot * 10 + 10);
  const edge = commerce(fragmented, 2000000, catalog, 0, "buy", stock[0]!.slot);
  assert.equal(edge.ok, true);
  assert.equal(edge.slot, 66, "2x2 helm fits exactly at the lower right edge");
  const helm = catalog.definitions.get(229)!;
  assert.equal(armorPrice(helm, 128, 0, 1), null);
  assert.ok(armorPrice(helm, 1, 0, 1));
  assert.ok(armorPrice(helm, 0, 1, 1));
  assert.equal(armorDurability(helm, 12), null);
  const bytes = Buffer.alloc(760, 255),
    bought = commerce(bytes, 2000000, catalog, 0, "buy", stock[0]!.slot);
  assert.equal(bought.ok, true);
  assert.equal(bought.slot, 12);
  const next = Buffer.from(bought.Inventory, "hex");
  next.writeUInt32BE(42, 123);
  const sold = commerce(next, bought.Money, catalog, 0, "sell", 12);
  assert.equal(sold.ok, true);
  assert.equal(sold.Inventory, bytes.toString("hex"));
  assert.equal(2000000 - bought.Money, stock[0]!.buy);
});
test(
  "serial allocator is shared, permanent across sale, concurrent and non-recycling after rollback",
  { timeout: 20000 },
  async () => {
    const f = await worldFixture();
    try {
      const rows = await Promise.all(
        Array.from({ length: 20 }, () => f.db.raw('SELECT public."WZ_GetItemSerial"() AS serial')),
      );
      const serials = rows.map((r) => Number(r.rows[0].serial));
      assert.equal(new Set(serials).size, 20);
      assert.ok(serials.every((s) => s > 0 && s < 0xffffffff));
      const operation = randomUUID();
      await f.db.raw("SELECT mu_runtime.reserve_item_serial(?::uuid)", [operation]);
      await assert.rejects(f.db.raw("SELECT mu_runtime.reserve_item_serial(?::uuid)", [operation]), { code: "23505" });
      let burned = 0;
      await assert.rejects(
        f.db.transaction(async (trx) => {
          burned = Number((await trx.raw("SELECT mu_runtime.reserve_item_serial() AS serial")).rows[0].serial);
          throw Error("rollback");
        }),
        /rollback/,
      );
      const later = Number((await f.db.raw("SELECT mu_runtime.reserve_item_serial() AS serial")).rows[0].serial);
      assert.ok(later > burned);
      assert.equal((await f.db.withSchema("mu_runtime").table("item_serials").where("serial", burned)).length, 0);
      const blob = Buffer.alloc(760, 255);
      blob.set([0, 0, 20, 0x12, 0x34, 0x56, 0x78, 0, 0, 0], 120);
      assert.equal(
        Number((await f.db.raw("SELECT * FROM mu_runtime.blob_serials(?::bytea,76)", [blob])).rows[0].serial),
        0x12345678,
      );
      await assert.rejects(f.db.raw("SELECT * FROM mu_runtime.blob_serials(?::bytea,76)", [Buffer.alloc(5)]), {
        code: "22023",
      });
      const sessions = new Sessions(f.db, f.secret),
        owner = randomUUID(),
        connection = randomUUID(),
        store = new Characters(f.db, await readItemCatalog(root)),
        login = await sessions.login({
          account: "Audio",
          password: "TestPass",
          owner,
          connection,
          ip: "127.0.0.1",
          server: "Armor",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "ArmorHero", classCode: 0 });
      const selection = await store.select({ ...lease, name: "ArmorHero" }),
        request = {
          ...lease,
          name: "ArmorHero",
          epoch: selection.epoch,
          request: randomUUID(),
          revision: 0,
          shop: 0,
          kind: "buy" as const,
          slot: 0,
        };
      await f.db("Character").where("Name", "ArmorHero").update({ Money: 2000000 });
      const purchases = await Promise.all(Array.from({ length: 6 }, () => store.commerce(request)));
      const serial = Buffer.from(purchases[0].Inventory, "hex").readUInt32BE(123);
      assert.ok(purchases.every((p) => p.ok && p.Inventory === purchases[0].Inventory));
      assert.equal(
        (await f.db.withSchema("mu_runtime").table("item_serials").where("operation_id", request.request)).length,
        1,
      );
      const sale = await store.commerce({ ...request, request: randomUUID(), revision: 1, kind: "sell", slot: 12 });
      assert.equal(sale.ok, true);
      assert.equal((await f.db.withSchema("mu_runtime").table("item_serials").where("serial", serial)).length, 1);
      // SQL failure after serial allocation must roll back money, blob, ledger and receipt.
      await f.db.raw(
        "CREATE FUNCTION public.reject_armor() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected armor failure'; END; $$",
      );
      await f.db.raw(
        'CREATE TRIGGER reject_armor AFTER UPDATE OF "Inventory" ON "Character" FOR EACH ROW EXECUTE FUNCTION public.reject_armor()',
      );
      const failed = { ...request, request: randomUUID(), revision: 2 };
      await assert.rejects(store.commerce(failed), { code: "P0001" });
      assert.equal(
        (await f.db.withSchema("mu_runtime").table("item_serials").where("operation_id", failed.request)).length,
        0,
      );
      const hero = await f.db("Character").where("Name", "ArmorHero").first();
      assert.equal(hero.Money, sale.Money);
      assert.deepEqual(hero.Inventory, Buffer.alloc(760, 255));
    } finally {
      await f.close();
    }
  },
);

for (const selectedDefinition of [229, 4, 1])
  test(
    `encrypted client buys serialized equipment${selectedDefinition}, moves it, reconnects and sells it`,
    { timeout: 20000 },
    async () => {
      const f = await worldFixture({ dropFirstCommerceReply: true }),
        clients: any[] = [];
      try {
        const catalog = await readItemCatalog(root),
          selectedStock = shopStock(catalog, 0).find(
            (row) => (row.bytes[0]! | ((row.bytes[7]! & 128) << 1)) === selectedDefinition,
          )!,
          price = selectedStock.buy,
          store = new Characters(f.db, catalog),
          sessions = new Sessions(f.db, f.secret),
          owner = randomUUID(),
          connection = randomUUID(),
          login = await sessions.login({
            account: "Audio",
            password: "TestPass",
            owner,
            connection,
            ip: "127.0.0.1",
            server: "ArmorSetup",
          });
        if (login.result !== 1) throw Error("login failed");
        const lease = { account: login.account, owner, connection, token: login.token };
        await store.create({ ...lease, name: "ArmorHero", classCode: 0 });
        const npc = [...f.world.merchants.values()].find((m) => m.definition === 251)!;
        assert.deepEqual([npc.x, npc.y, npc.shop], [116, 141, 0]);
        const cell = Array.from({ length: 121 }, (_, i) => ({
          x: npc.x - 5 + (i % 11),
          y: npc.y - 5 + Math.floor(i / 11),
        }))
          .filter((p) => f.world.valid(0, p.x, p.y) && (p.x !== npc.x || p.y !== npc.y))
          .sort(
            (a, b) => Math.abs(a.x - npc.x) + Math.abs(a.y - npc.y) - Math.abs(b.x - npc.x) - Math.abs(b.y - npc.y),
          )[0]!;
        assert.ok(cell);
        await f.db("Character").where("Name", "ArmorHero").update({ Money: 2000000, MapPosX: cell.x, MapPosY: cell.y });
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
        await until(() => client.snapshot().npcConversation?.items?.length === 16, "Armor stock not received");
        client.purchaseShopItem(selectedStock.slot);
        await until(
          () => client.snapshot().shopPurchase?.pending === false && client.snapshot().entry.money === 2000000 - price,
          "Armor purchase missing",
        );
        assert.equal(client.snapshot().inventory[0].definition, selectedDefinition);
        assert.equal(client.snapshot().inventory[0].flags, selectedStock.bytes[1]);
        assert.equal(client.snapshot().inventory[0].level, 9);
        assert.equal(f.commerceAttempts.length, 2);
        assert.equal(f.commerceAttempts[0]!.request, f.commerceAttempts[1]!.request);
        const bought = (await f.db("Character").where("Name", "ArmorHero").first()).Inventory.subarray(120, 130),
          serial = bought.readUInt32BE(3);
        assert.ok(serial > 0);
        const location = () =>
          f.db
            .withSchema("mu_runtime")
            .table("item_locations")
            .where("serial", serial)
            .select("container", "owner", "bank", "slot");
        assert.deepEqual(await location(), [{ container: "Character", owner: "ArmorHero", bank: -1, slot: 12 }]);
        assert.equal((await f.db.withSchema("mu_runtime").table("item_serials").count("* as n"))[0]!.n, "1");
        client.closeNpcConversation();
        client.moveInventoryItem(12, 14, dimensions);
        await until(() => client.snapshot().inventoryMove?.pending === false, "Armor bag move missing");
        assert.equal(client.snapshot().inventoryMove.result, "accepted");
        assert.deepEqual(
          (await f.db("Character").where("Name", "ArmorHero").first()).Inventory.subarray(140, 150),
          bought,
        );
        client.disconnect();
        await until(
          async () => (await f.db("MEMB_STAT").where("memb___id", "Audio").first()).ConnectStat === 0,
          "Armor disconnect cleanup",
        );
        assert.deepEqual(await location(), [{ container: "Character", owner: "ArmorHero", bank: -1, slot: 14 }]);
        client = await connect();
        assert.equal(client.snapshot().inventory[0].slot, 14);
        assert.deepEqual(await location(), [{ container: "Character", owner: "ArmorHero", bank: -1, slot: 14 }]);
        client.talkToShop(npc.id);
        await until(() => client.snapshot().npcConversation?.items?.length === 16, "Armor shop reopen");
        client.sellInventoryPotion(14);
        await until(() => client.snapshot().shopSale?.pending === false, "Armor sale missing");
        assert.equal(client.snapshot().shopSale.result, "sold");
        assert.equal(client.snapshot().inventory.length, 0);
        assert.deepEqual(await location(), []);
        assert.equal((await f.db.withSchema("mu_runtime").table("item_serials").where("serial", serial)).length, 1);
      } finally {
        for (const client of clients) client.disconnect();
        await f.close();
      }
    },
  );

test(
  "serial migration backfills inventory/all vault columns, honors old counter, rejects unknown encoding and never wraps",
  { timeout: 20000 },
  async () => {
    const { nativePostgres } = await import("../../../tools/testing/native-postgres.mjs"),
      { createDatabase } = await import("../src/database/client.ts"),
      { migrateDatabase } = await import("../src/database/migrations.ts"),
      { readdir } = await import("node:fs/promises");
    const pg = await nativePostgres(),
      db = createDatabase(pg.connection, 4),
      directory = new URL("../database/knex/", import.meta.url);
    try {
      await db.schema.createSchema("mu_runtime");
      const names = (await readdir(directory))
        .filter((name) => /^\d{3}-.+\.ts$/.test(name) && name !== "001-legacy.ts" && name < "028")
        .sort();
      await db.migrate.latest({
        schemaName: "mu_runtime",
        migrationSource: {
          async getMigrations() {
            return names;
          },
          getMigrationName(name: string) {
            return name;
          },
          async getMigration(name: string) {
            return import(new URL(name, directory).href);
          },
        },
      });
      const inventory = Buffer.alloc(760, 255);
      inventory.set([0, 0, 20, 0, 0, 0, 23, 0, 0, 0], 120);
      await db("Character").insert({ AccountID: "Import", Name: "Imported", DbVersion: 0, Inventory: inventory });
      await assert.rejects(migrateDatabase(db), /Convert Character item encoding/);
      assert.equal(await db.schema.withSchema("mu_runtime").hasTable("item_serials"), false);
      await db("Character").where("Name", "Imported").update({ DbVersion: 1 });
      const vault = Buffer.alloc(1200, 255);
      vault.set([0, 0, 20, 0, 0, 0, 42, 0, 0, 0], 0);
      const vaultColumns: Record<string, Buffer> = {};
      for (let index = 0; index <= 10; index++) {
        const bytes = Buffer.from(vault);
        bytes.writeUInt32BE(index === 9 ? 0xf2345678 : 43 + index, 3);
        vaultColumns["Items" + String(index).padStart(2, "0")] = bytes;
      }
      await db("warehouse").insert({ AccountID: "Import", DbVersion: 1, Items: vault, ...vaultColumns });
      await db("GameServerInfo").insert({ Number: 0, ItemCount: 1000, ZenCount: 0 });
      await migrateDatabase(db);
      assert.deepEqual(
        (await db.withSchema("mu_runtime").table("item_serials").orderBy("serial").select("serial")).map((r) =>
          Number(r.serial),
        ),
        [23, 42, ...Array.from({ length: 11 }, (_, i) => 43 + i).filter((n) => n !== 52), 0xf2345678],
      );
      assert.equal(Number((await db.raw('SELECT public."WZ_GetItemSerial"() AS serial')).rows[0].serial), 1001);
      assert.deepEqual((await db("Character").first()).Inventory, inventory);
      const importedVault = await db("warehouse").first();
      assert.deepEqual(importedVault.Items, vault);
      for (const [column, bytes] of Object.entries(vaultColumns)) assert.deepEqual(importedVault[column], bytes);
      await db.raw("SELECT setval('mu_runtime.item_serial_sequence',2147483647,false)");
      assert.equal(
        Number((await db.raw("SELECT mu_runtime.reserve_item_serial() AS serial")).rows[0].serial),
        2147483647,
      );
      await assert.rejects(db.raw("SELECT mu_runtime.reserve_item_serial()"), { code: "2200H" });
    } finally {
      await db.destroy();
      await pg.close();
    }
  },
);

test("Blacksmith's sixteen offered items preserve native skill conversion, prices and durability", async () => {
  const catalog = await readItemCatalog(root),
    stock = shopStock(catalog, 0),
    { readInventoryMetadata } = await source("/apps/desktop/inventory-assets.ts"),
    { itemPrice } = await source("/packages/game/src/item-price.ts"),
    original = await readInventoryMetadata("/home/zdev/Downloads/DarksTeam 97d99i Client");
  const ids = stock.map((s) => s.bytes[0]! | ((s.bytes[7]! & 128) << 1));
  assert.deepEqual(ids, [229, 261, 293, 325, 357, 1, 2, 4, 5, 6, 7, 11, 192, 193, 196, 198]);
  const wire = (id: number) => {
    const bytes = stock.find((s) => (s.bytes[0]! | ((s.bytes[7]! & 128) << 1)) === id)!.bytes;
    return Buffer.from([bytes[0]!, bytes[1]!, bytes[2]!, bytes[7]!]).toString("hex");
  };
  assert.equal(wire(1), "014c2400", "Short Sword shop skill request is cleared");
  assert.equal(wire(4), "04cc2600", "Scimitar keeps its valid skill21");
  assert.equal(wire(192), "c04c2400", "Round Shield has no native blocking skill");
  const skilled = [4, 5, 6, 7, 11, 196, 198];
  for (const row of stock) {
    const id = row.bytes[0]! | ((row.bytes[7]! & 128) << 1),
      metadata = catalog.definitions.get(id)!,
      peer = original.find((m: any) => m.definition === id);
    assert.equal(row.bytes[1], skilled.includes(id) ? 204 : 76, `native skill conversion for${id}`);
    assert.equal(row.bytes[2], equipmentDurability(metadata, 9));
    for (const durability of [row.bytes[2]!, Math.floor(row.bytes[2]! / 2), 0]) {
      const price: { buy: number; sell: number } = equipmentPrice(metadata, row.bytes[1]!, row.bytes[7]!, durability)!;
      for (const mode of ["buy", "sell"] as const)
        assert.equal(
          price[mode],
          itemPrice({ definition: id, level: 9, flags: row.bytes[1]!, options: row.bytes[7]!, durability }, peer, mode),
          `item${id} ${mode} wear${durability}`,
        );
    }
  }
  // The shop may request an invalid skill; existing stored bytes must not be rewritten.
  for (const id of [1, 2, 192, 193]) {
    const metadata = catalog.definitions.get(id)!;
    assert.equal(nativeWeaponSkill(metadata), null);
    assert.equal(equipmentPrice(metadata, 204, id >= 256 ? 128 : 0, 1), null);
  }
  const mappings = [
    [4, 21],
    [6, 20],
    [5, 22],
    [12, 19],
    [15, 23],
    [196, 18],
    [128, 24],
  ];
  for (const [id, skill] of mappings) assert.equal(nativeWeaponSkill(catalog.definitions.get(id!)!), skill);
  const scimitar = catalog.definitions.get(4)!;
  assert.equal(nativeWeaponSkill({ ...scimitar, classes: [1, 0, 0, 0] }), null);
  for (const id of [135, 143])
    assert.equal(equipmentPrice(catalog.definitions.get(id)!, 0, 0, 1), null, "Ammo uses a different value rule");
  assert.ok(equipmentPrice(scimitar, 205, 0, 1), "Reviewed additional options are priced");
  assert.ok(equipmentPrice(scimitar, 204, 1, 1), "Reviewed excellent masks are priced");
  // Sell uses stored, legitimate flags; no skill stripping or serial mutation.
  const bytes = Buffer.alloc(760, 255),
    row = stock.find((s) => s.bytes[0] === 4)!;
  row.bytes.copy(bytes, 120);
  bytes.writeUInt32BE(42, 123);
  const before = Buffer.from(bytes),
    sale = commerce(bytes, 0, catalog, 0, "sell", 12);
  assert.equal(sale.ok, true);
  assert.deepEqual(bytes, before, "Pricing/sale plan never mutates the input buffer");
  assert.equal(sale.Inventory, Buffer.alloc(760, 255).toString("hex"));
});
