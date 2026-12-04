import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { Characters } from "../../dataserver/src/characters.ts";
import { parseMerchants, merchantPacket } from "../src/merchants.ts";
import { shopTalk, shopItems, purchaseResult, saleResult, moneyResult, quantityResult } from "../src/shop-packets.ts";
import { World } from "../src/world.ts";
import type { Actor } from "../src/world.ts";
test("merchant packets, admission and exact shop byte order follow native sender and receiver", async () => {
  const npcs = parseMerchants("0\n253 0 0 127 86 2\n240 0 0 147 145 1\nend\n1\n3 0 30 180 90 226 244 -1 21\nend"),
    { decodeViewportCreatures } = await source("/packages/protocol/src/viewport.ts");
  assert.equal(npcs.length, 2);
  assert.deepEqual(decodeViewportCreatures(merchantPacket(npcs)), [
    { id: 1, definition: 253, spawnFlag: true, rawEffects: 0, x: 127, y: 86, targetX: 127, targetY: 86, direction: 2 },
    {
      id: 2,
      definition: 240,
      spawnFlag: true,
      rawEffects: 0,
      x: 147,
      y: 145,
      targetX: 147,
      targetY: 145,
      direction: 1,
    },
  ]);
  assert.throws(() => parseMerchants("0\n253 0 0 127 86\nend"));
  assert.equal(shopTalk().toString("hex"), "c108300000000000");
  assert.equal(shopItems([{ slot: 0, item: "c1000180" }]).toString("hex"), "c2000b31000100c1000180");
  assert.equal(purchaseResult({} as any, 255, false).toString("hex"), "c10832ff00000000");
  assert.equal(saleResult(0x12345678, true).toString("hex"), "c108330178563412");
  assert.equal(moneyResult(0x12345678).toString("hex"), "c10822fe12345678");
  assert.equal(quantityResult(12, 3).toString("hex"), "c1062a0c0300");
  assert.equal(purchaseResult({} as any, 255, true).toString("hex"), "c10832ff00000000");
  const world = new World(new Map([[0, Buffer.alloc(65536)]]));
  world.merchants.set(1, npcs[0]!);
  const actor = { hero: { MapNumber: 0, MapPosX: 132, MapPosY: 91, PkLevel: 4 } } as Actor;
  assert.ok(world.merchant(actor, 1));
  actor.hero.MapPosX++;
  assert.equal(world.merchant(actor, 1), null);
  actor.hero.MapPosX--;
  actor.hero.PkLevel = 5;
  assert.equal(world.merchant(actor, 1), null);
  actor.hero.PkLevel = 3;
  actor.hero.MapNumber = 1;
  assert.equal(world.merchant(actor, 1), null);
  assert.equal(world.merchant(actor, 999), null);
});
test(
  "actual encrypted NativeSession buys and sells through Potion Girl, retries lost commit response and reconnects durably",
  { timeout: 25000 },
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
          server: "ShopSetup",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token },
        store = new Characters(f.db);
      await store.create({ ...lease, name: "ShopHero", classCode: 0 });
      const npc = [...f.world.merchants.values()][0]!;
      assert.deepEqual([npc.definition, npc.map, npc.x, npc.y], [253, 0, 127, 86]);
      const cells = Array.from({ length: 121 }, (_, i) => ({
        x: npc.x - 5 + (i % 11),
        y: npc.y - 5 + Math.floor(i / 11),
      }))
        .filter((p) => f.world.valid(0, p.x, p.y) && (p.x !== npc.x || p.y !== npc.y))
        .sort((a, b) => Math.abs(a.x - npc.x) + Math.abs(a.y - npc.y) - Math.abs(b.x - npc.x) - Math.abs(b.y - npc.y));
      assert.ok(cells.length, "Original terrain must permit approaching Potion Girl");
      const { x, y } = cells[0]!;
      const original = Buffer.alloc(760, 255);
      original.set([0xc1, 0, 1, 0, 0, 0, 0, 0x80, 0xa5, 0x5a], 120);
      await f
        .db("Character")
        .where("Name", "ShopHero")
        .update({ Money: 1000, Inventory: original, MapPosX: x, MapPosY: y });
      await sessions.release(lease);
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        { shopPurchaseRequest } = await source("/packages/protocol/src/shop-purchase.ts"),
        profile = await readBundledLoginProfile(clientRoot);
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
          () => client.snapshot().phase === "selected" && client.snapshot().creatures?.length === 1,
          "Merchant viewport not received",
        );
        return client;
      }
      let client = await connect();
      const receipts: string[] = [],
        receive = client.receive.bind(client);
      // Observe actual decoded TCP input, then pass it unchanged to NativeSession.
      client.receive = (packet: Uint8Array, sequence: number | null) => {
        if (packet[0] === 0xc1 && [0x2a, 0x22, 0x32].includes(packet[2]!))
          receipts.push(Buffer.from(packet).toString("hex"));
        receive(packet, sequence);
      };
      client.talkToShop(npc.id);
      await until(() => client.snapshot().npcConversation?.items?.length === 18, "Stock not received");
      client.purchaseShopItem(0);
      await until(
        () => client.snapshot().shopPurchase?.pending === false && client.snapshot().entry.money === 917,
        "Buy receipt/balance not received",
      );
      assert.equal(client.snapshot().inventory[0].definition, 449);
      assert.equal(client.snapshot().inventory[0].slot, 12);
      assert.equal(client.snapshot().inventory.length, 1);
      assert.equal(client.snapshot().inventory[0].durability, 2);
      assert.equal(client.snapshot().shopPurchase.result, "no-new-item");
      assert.equal((await f.db("Character").where("Name", "ShopHero").first()).Inventory[128], 0xa5);
      assert.equal(f.commerceAttempts.length, 2);
      assert.equal(f.commerceAttempts[0]!.request, f.commerceAttempts[1]!.request);
      assert.equal(
        (await f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first())
          .inventory_revision,
        1,
      );
      assert.deepEqual(
        receipts,
        ["c1062a0c0200", "c10822fe00000395", "c10832ff00000000"],
        "Lost reply must produce one quantity/balance/FF receipt in native order",
      );
      client.disconnect();
      await until(
        async () => (await f.db("MEMB_STAT").where("memb___id", "Audio").first()).ConnectStat === 0,
        "Merge reconnect lease cleanup",
      );
      client = await connect();
      assert.equal(client.snapshot().inventory[0].durability, 2);
      assert.equal(client.snapshot().entry.money, 917);
      client.talkToShop(npc.id);
      await until(() => client.snapshot().npcConversation?.items?.length === 18, "Merge reconnect shop reopen");
      client.sellInventoryPotion(12);
      await until(() => client.snapshot().shopSale?.pending === false, "Sale receipt missing");
      assert.equal(client.snapshot().shopSale.result, "sold");
      assert.equal(client.snapshot().entry.money, 972);
      assert.equal(client.snapshot().inventory.length, 0);
      client.purchaseShopItem(7); //20 small healing potions cost1600: refusal, no debit.
      await until(() => client.snapshot().shopPurchase?.pending === false, "Refusal missing");
      assert.equal(client.snapshot().shopPurchase.result, "no-new-item");
      assert.equal(client.snapshot().entry.money, 972);
      client.closeNpcConversation();
      const before = f.commerceAttempts.length;
      client.send(shopPurchaseRequest(0, client.outgoingSequence, profile));
      client.outgoingSequence = (client.outgoingSequence + 1) & 255;
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(f.commerceAttempts.length, before, "Closed interface must reject before DataServer");
      assert.equal((await f.db("Character").where("Name", "ShopHero").first()).Money, 972);
      client.talkToShop(npc.id);
      await until(() => client.snapshot().npcConversation?.items?.length === 18, "Reopen failed");
      client.purchaseShopItem(0);
      await until(
        () => client.snapshot().shopPurchase?.pending === false && client.snapshot().entry.money === 889,
        "Second buy missing",
      );
      client.disconnect();
      await until(
        async () => (await f.db("MEMB_STAT").where("memb___id", "Audio").first()).ConnectStat === 0,
        "Lease not released",
      );
      const again = await connect();
      assert.equal(again.snapshot().entry.money, 889);
      assert.equal(again.snapshot().inventory.length, 1);
      assert.equal(again.snapshot().inventory[0].definition, 449);
    } finally {
      for (const client of clients) client.disconnect();
      await f.close();
    }
  },
);
