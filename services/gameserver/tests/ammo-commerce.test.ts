import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { Characters } from "../../dataserver/src/characters.ts";
import { testItem } from "../../dataserver/tests/item-fixtures.ts";
import { parseMerchants, merchantPacket } from "../src/merchants.ts";
test("Noria Craftsman map admission and original viewport bytes", () => {
  const npcs = parseMerchants("0\n243 3 0 195 124 2\n243 0 0 195 124 2\n242 3 0 173 125 1\nend");
  assert.deepEqual(npcs, [{ id: 1, definition: 243, map: 3, x: 195, y: 124, direction: 2, shop: 9 }]);
  assert.equal(merchantPacket(npcs).toString("hex"), "c2001113018001f3000000c37cc37c2000");
});

for (const definition of [135, 143])
  test(
    `native encrypted Craftsman ammo${definition} packets, lost reply and reconnect`,
    { timeout: 20000 },
    async () => {
      const f = await worldFixture({ dropFirstCommerceReply: true }),
        clients: any[] = [];
      try {
        const sessions = new Sessions(f.db, f.secret),
          owner = randomUUID(),
          connection = randomUUID(),
          login = await sessions.login({
            account: "Audio",
            password: "TestPass",
            owner,
            connection,
            ip: "127.0.0.1",
            server: "AmmoSetup",
          });
        if (login.result !== 1) throw Error("login failed");
        const lease = { account: login.account, owner, connection, token: login.token },
          store = new Characters(f.db);
        assert.equal((await store.create({ ...lease, name: "AmmoElf", classCode: 32 })).result, 1);
        const npc = [...f.world.merchants.values()].find((m) => m.definition === 243)!;
        assert.deepEqual([npc.map, npc.x, npc.y, npc.shop], [3, 195, 124, 9]);
        const position = Array.from({ length: 121 }, (_, i) => ({
          x: npc.x - 5 + (i % 11),
          y: npc.y - 5 + Math.floor(i / 11),
        })).find((p) => f.world.valid(3, p.x, p.y) && (p.x !== npc.x || p.y !== npc.y))!;
        assert.ok(position);
        const original = Buffer.alloc(760, 255),
          old = testItem(definition, 0);
        old[2] = 127;
        old.copy(original, 120);
        await f
          .db("Character")
          .where("Name", "AmmoElf")
          .update({ Money: 1000, Inventory: original, MapPosX: position.x, MapPosY: position.y });
        await sessions.release(lease);
        const { NativeSession } = await source("/apps/desktop/session.ts"),
          { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
          { npcTalkRequest, decodeNpcTalk, decodeShopItems } = await source("/packages/protocol/src/npc-talk.ts"),
          { shopPurchaseRequest, decodeShopPurchase } = await source("/packages/protocol/src/shop-purchase.ts"),
          { shopSaleRequest, decodeShopSale } = await source("/packages/protocol/src/shop-sale.ts"),
          profile = await readBundledLoginProfile(clientRoot);
        const receipts: Buffer[] = [];
        async function connect() {
          const client = new NativeSession(
            { host: "127.0.0.1", port: f.csPort },
            profile,
            () => {},
            (name: string) => Buffer.from(name, "ascii"),
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            { movementMapAvailable: (map: number) => map === 0 || map === 3 },
          );
          clients.push(client);
          const receive = client.receive.bind(client);
          client.receive = (packet: Uint8Array, sequence: number | null) => {
            if (
              (packet[0] === 0xc1 && [0x22, 0x30, 0x32, 0x33].includes(packet[2]!)) ||
              (packet[0] === 0xc2 && packet[3] === 0x31)
            )
              receipts.push(Buffer.from(packet));
            // Craftsman is absent from the reference UI guard. Observe actual responses
            // with its public decoders; never fabricate pending UI state for32/33.
            if (packet[0] === 0xc1 && [0x32, 0x33].includes(packet[2]!)) return;
            receive(packet, sequence);
          };
          await client.refresh();
          await client.chooseServer(0);
          await until(() => client.snapshot().phase === "login", "login ready");
          client.login("Audio", "TestPass");
          await until(() => client.snapshot().phase === "characters", "roster ready");
          client.chooseCharacter(0);
          await until(
            () =>
              client.snapshot().phase === "selected" &&
              client.snapshot().creatures?.some((m: any) => m.definition === 243),
            "Noria Craftsman viewport",
          );
          return client;
        }
        function send(client: any, encoder: any, value: number) {
          client.send(encoder(value, client.outgoingSequence, profile));
          client.outgoingSequence = (client.outgoingSequence + 1) & 255;
        }
        async function talk(client: any) {
          receipts.length = 0;
          send(client, npcTalkRequest, npc.id);
          await until(() => receipts.some((p) => p[0] === 0xc2 && p[3] === 0x31), "Craftsman real stock");
          assert.equal(decodeNpcTalk(receipts.find((p) => p[0] === 0xc1 && p[2] === 0x30)!).result, 0);
          const stock = decodeShopItems(receipts.find((p) => p[0] === 0xc2 && p[3] === 0x31)!);
          assert.equal(stock.length, 17);
          return stock;
        }
        let client = await connect();
        const stock = await talk(client),
          ammo = stock.find((i: any) => i.definition === definition);
        assert.equal(ammo.durability, 255);
        receipts.length = 0;
        send(client, shopPurchaseRequest, ammo.slot);
        await until(() => receipts.some((p) => p[2] === 0x32), "ammo purchase receipt");
        const bought = definition === 143 ? 70 : 100,
          balance = 1000 - bought;
        assert.deepEqual(
          receipts.map((p) => p.toString("hex")),
          [`c10822fe${balance.toString(16).padStart(8, "0")}`, `c108320d${definition.toString(16)}00ff00`],
        );
        const purchase = decodeShopPurchase(receipts.find((p) => p[2] === 0x32)!);
        assert.equal(purchase.kind, "item");
        assert.equal(purchase.item.definition, definition);
        assert.equal(purchase.item.durability, 255);
        assert.equal(f.commerceAttempts.length, 2);
        assert.equal(f.commerceAttempts[0]!.request, f.commerceAttempts[1]!.request);
        const saved = await f.db("Character").where("Name", "AmmoElf").first();
        assert.deepEqual(saved.Inventory.subarray(120, 130), old);
        assert.equal(saved.Inventory[132], 255);
        assert.equal(saved.Inventory.readUInt32BE(133), 0);
        client.disconnect();
        await until(
          async () => (await f.db("MEMB_STAT").where("memb___id", "Audio").first()).ConnectStat === 0,
          "lease cleanup",
        );
        client = await connect();
        assert.equal(client.snapshot().entry.money, balance);
        assert.equal(client.snapshot().inventory.find((i: any) => i.slot === 13).durability, 255);
        assert.equal(client.snapshot().inventory.find((i: any) => i.slot === 12).durability, 127);
        await talk(client);
        receipts.length = 0;
        send(client, shopSaleRequest, 13);
        await until(() => receipts.some((p) => p[2] === 0x33), "ammo sale receipt");
        const sale = decodeShopSale(receipts.find((p) => p[2] === 0x33)!);
        assert.equal(sale.kind, "sold");
        const final = await f.db("Character").where("Name", "AmmoElf").first();
        assert.equal(final.Money, balance + (definition === 143 ? 23 : 33));
        assert.deepEqual(final.Inventory, original);
        const saleMoney = Buffer.alloc(4);
        saleMoney.writeUInt32LE(final.Money);
        assert.deepEqual(
          receipts.map((p) => p.toString("hex")),
          [`c1083301${saleMoney.toString("hex")}`],
        );
        assert.equal((await f.db.withSchema("mu_runtime").table("item_serials").count("* as n"))[0]!.n, "1");
        client.disconnect();
        await until(
          async () => (await f.db("MEMB_STAT").where("memb___id", "Audio").first()).ConnectStat === 0,
          "sale lease cleanup",
        );
        client = await connect();
        assert.equal(client.snapshot().entry.money, final.Money);
        assert.equal(client.snapshot().inventory.length, 1);
        await talk(client);
        receipts.length = 0;
        send(client, shopSaleRequest, 12);
        await until(() => receipts.some((p) => p[2] === 0x33), "partial ammo sale receipt");
        const partial = decodeShopSale(receipts.find((p) => p[2] === 0x33)!);
        assert.deepEqual(partial, { kind: "sold", money: final.Money + (definition === 143 ? 8 : 12) });
        const empty = await f.db("Character").where("Name", "AmmoElf").first();
        assert.equal(empty.Money, partial.money);
        assert.deepEqual(empty.Inventory, Buffer.alloc(760, 255));
      } finally {
        for (const client of clients) client.disconnect();
        await f.close();
      }
    },
  );
