import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { vaultMoneyPackets } from "../src/vault-packets.ts";
import type { Hero } from "../src/character-packets.ts";
import { transferVaultMoney } from "../../dataserver/src/items/vault.ts";
import { Characters } from "../../dataserver/src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { testInventory } from "../../dataserver/tests/item-fixtures.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
test("native Zen reply order follows source, including duplicate81 on a vault-funded fee", () => {
  for (const [money, stored, mode, amount, expected] of [
    [1000, 0, 0, 500, ["c10c8101f4010000f4010000"]],
    [500, 500, 1, 500, ["c10822fe00000258", "c10c81010000000058020000"]],
    [0, 1000, 1, 100, ["c10c8101f401000064000000", "c10c8101f401000064000000"]],
    [0, 400, 1, 100, ["c10c81000000000000000000"]],
  ] as const) {
    const hero = { Inventory: testInventory().toString("hex"), Money: money, cLevel: 100 } as Hero,
      prior = { Items: Buffer.alloc(1200, 255).toString("hex"), WarehouseMoney: stored, vaultHash: "a".repeat(64) },
      result = transferVaultMoney(money, stored, 100, mode, amount),
      reply = {
        ...result,
        Inventory: hero.Inventory,
        Items: prior.Items,
        vaultHash: (result.ok ? "b" : "a").repeat(64),
      };
    assert.deepEqual(
      vaultMoneyPackets(hero, prior, mode, amount, reply).map((p) => p.toString("hex")),
      expected,
    );
    assert.throws(() => vaultMoneyPackets(hero, prior, mode, amount, { ...reply, Money: reply.Money + 1 }), /delta/);
    assert.throws(
      () => vaultMoneyPackets(hero, prior, mode, amount, { ...reply, Items: "00" + prior.Items.slice(2) }),
      /blobs/,
    );
  }
});
for (const fromVault of [false, true])
  test(
    `actual client Zen deposit/withdrawal, lost reply and reconnect, fee from ${fromVault ? "vault" : "carried"}`,
    { timeout: 25000 },
    async () => {
      const f = await worldFixture({ dropFirstVaultMoneyWithdrawalReply: true }),
        clients: any[] = [];
      try {
        const store = new Characters(f.db),
          sessions = new Sessions(f.db, f.secret),
          owner = randomUUID(),
          connection = randomUUID(),
          login = await sessions.login({
            account: "Audio",
            password: "TestPass",
            owner,
            connection,
            ip: "127.0.0.1",
            server: "ZenSetup",
          });
        if (login.result !== 1) throw Error("login failed");
        const lease = { account: login.account, owner, connection, token: login.token };
        await store.create({ ...lease, name: "ZenHero", classCode: 0 });
        const npc = [...f.world.merchants.values()].find(
          (m) => m.definition === 240 && m.map === 0 && m.x === 147 && m.y === 145,
        )!;
        assert.ok(f.world.valid(0, npc.x, npc.y - 1));
        const original = testInventory(),
          initialMoney = fromVault ? 0 : 1000;
        await f
          .db("Character")
          .where("Name", "ZenHero")
          .update({ Inventory: original, Money: initialMoney, cLevel: 100, MapPosX: npc.x, MapPosY: npc.y - 1 });
        await f.db("warehouse").insert({
          AccountID: "Audio",
          Items: Buffer.alloc(1200, 255),
          Money: fromVault ? 1000 : 0,
          DbVersion: 1,
          pw: 0,
          MultiVault: 1,
        });
        await sessions.release(lease);
        const { NativeSession } = await source("/apps/desktop/session.ts"),
          { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
          { readInventoryMetadata } = await source("/apps/desktop/inventory-assets.ts"),
          { warehouseMoneyRequest } = await source("/packages/protocol/src/warehouse.ts"),
          profile = await readBundledLoginProfile(clientRoot),
          metadata = await readInventoryMetadata(clientRoot + "/assets/client"),
          dimensions = new Map(metadata.map((m: any) => [m.definition, { width: m.width, height: m.height }]));
        async function connect(count = 3) {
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
            { inventoryDimensions: dimensions },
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
              client.snapshot().inventory?.length === count &&
              client.snapshot().creatures?.some((m: any) => m.id === npc.id),
            "Entry not ready",
          );
          return client;
        }
        let client = await connect();
        const packets: string[] = [],
          receive = client.receive.bind(client);
        client.receive = (packet: Uint8Array, sequence: number | null) => {
          if (packet[0] === 0xc1 && [0x81, 0x22].includes(packet[2]!))
            packets.push(Buffer.from(packet).toString("hex"));
          receive(packet, sequence);
        };
        client.send(warehouseMoneyRequest(0, 1, profile));
        await until(() => packets.length === 1, "No unadmitted refusal");
        assert.equal(packets[0], "c10c81000000000000000000");
        assert.equal(f.vaultMoneyAttempts.length, 0);
        client.talkToVault(npc.id);
        await until(() => client.snapshot().warehouseLock?.authorized === true, "Vault not ready");
        const { rollingEncode } = await source("/packages/protocol/src/game-login.ts");
        const negativeStart = packets.length;
        client.send(rollingEncode(Uint8Array.from([0xc1, 8, 0x81, 0, 255, 255, 255, 255]), profile.rolling));
        await until(() => packets.length > negativeStart, "Negative signed amount did not refuse");
        assert.equal(packets.at(-1), "c10c81000000000000000000");
        assert.equal(client.snapshot().phase, "selected");
        assert.equal(client.snapshot().entry.money, initialMoney);
        if (!fromVault) {
          client.transferWarehouseMoney(0, 500);
          await until(() => client.snapshot().warehouseTransfer?.pending === false, "Deposit did not finish");
          assert.equal(client.snapshot().warehouseTransfer.result, "accepted");
          assert.equal(client.snapshot().entry.money, 500);
          assert.equal(client.snapshot().warehouseMoney, 500);
        }
        const before = packets.length;
        client.transferWarehouseMoney(1, fromVault ? 100 : 500);
        await until(() => client.snapshot().warehouseTransfer?.pending === false, "Withdrawal did not finish");
        assert.equal(client.snapshot().warehouseTransfer.result, "accepted");
        await until(
          () =>
            client.snapshot().entry.money === (fromVault ? 100 : 600) &&
            client.snapshot().warehouseMoney === (fromVault ? 500 : 0),
          "Final balances missing",
        );
        await until(() => packets.length >= before + 2, "Incomplete final money packet sequence");
        assert.deepEqual(
          packets.slice(before),
          fromVault
            ? ["c10c8101f401000064000000", "c10c8101f401000064000000"]
            : ["c10822fe00000258", "c10c81010000000058020000"],
        );
        const attempts = f.vaultMoneyAttempts;
        assert.equal(attempts.length, fromVault ? 3 : 4);
        assert.equal(attempts.at(-2)!.request, attempts.at(-1)!.request);
        assert.deepEqual((await f.db("Character").where("Name", "ZenHero").first()).Inventory, original);
        assert.deepEqual((await f.db("warehouse").where("AccountID", "Audio").first()).Items, Buffer.alloc(1200, 255));
        if (fromVault) {
          client.transferWarehouseMoney(1, 200);
          await until(() => client.snapshot().warehouseTransfer?.pending === false, "Fee refusal not received");
          assert.equal(client.snapshot().warehouseTransfer.result, "refused");
          assert.equal(client.snapshot().entry.money, 100);
          assert.equal(client.snapshot().warehouseMoney, 500);
          assert.equal(packets.at(-1), "c10c81000000000000000000");
        }
        client.beginWarehouseItemHold(0, 12);
        client.moveWarehouseItem(0, 12, 2, 0, dimensions);
        await until(
          () => client.snapshot().warehouseItemMove?.pending === false,
          "Item move after money transfer failed",
        );
        assert.equal(client.snapshot().warehouseItemMove.result, "accepted");
        client.closeNpcConversation();
        await until(() => client.snapshot().npcConversation === null, "Close failed");
        const count = packets.length,
          operationCount = f.vaultMoneyAttempts.length;
        client.send(warehouseMoneyRequest(0, 1, profile));
        await until(() => packets.length > count, "Missing closed-vault refusal");
        assert.equal(packets.at(-1), "c10c81000000000000000000");
        assert.equal(f.vaultMoneyAttempts.length, operationCount);
        client.disconnect();
        await until(
          async () => (await f.db("MEMB_STAT").where("memb___id", "Audio").first()).ConnectStat === 0,
          "Disconnect cleanup",
        );
        // The test intentionally left a staff in vault, so the reconnect bag contains two rows.
        const again = await connect(2);
        again.talkToVault(npc.id);
        await until(() => again.snapshot().warehouseLock?.authorized === true, "Reconnect bank");
        assert.equal(again.snapshot().entry.money, fromVault ? 100 : 600);
        assert.equal(again.snapshot().warehouseMoney, fromVault ? 500 : 0);
        assert.equal(again.snapshot().npcConversation.items.length, 1);
      } finally {
        for (const client of clients) client.disconnect();
        await f.close();
      }
    },
  );
