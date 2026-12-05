import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { Characters } from "../../dataserver/src/characters.ts";
import { testInventory } from "../../dataserver/tests/item-fixtures.ts";
test(
  "actual client protected vault, lost unlock response, surcharge, relock and native set/remove frames",
  { timeout: 25000 },
  async () => {
    const f = await worldFixture({ dropFirstVaultPasswordReply: true }),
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
          server: "PinSetup",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "PinHero", classCode: 0 });
      const npc = [...f.world.merchants.values()].find(
        (m) => m.definition === 240 && m.map === 0 && m.x === 147 && m.y === 145,
      )!;
      await f
        .db("Character")
        .where("Name", "PinHero")
        .update({ Inventory: testInventory(), Money: 1000, cLevel: 100, MapPosX: npc.x, MapPosY: npc.y - 1 });
      await f.db("MEMB_INFO").where("memb___id", "Audio").update({ sno__numb: "1234567890123" });
      await f.db("warehouse").insert({
        AccountID: "Audio",
        Items: Buffer.alloc(1200, 255),
        Money: 1000,
        DbVersion: 1,
        pw: 1234,
        MultiVault: 1,
      });
      await sessions.release(lease);
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        { rollingEncode } = await source("/packages/protocol/src/game-login.ts"),
        { encryptModulus } = await source("/packages/protocol/src/modulus.ts"),
        profile = await readBundledLoginProfile(clientRoot);
      const client = new NativeSession(
        { host: "127.0.0.1", port: f.csPort },
        profile,
        () => {},
        (name: string) => Buffer.from(name, "ascii"),
      );
      clients.push(client);
      await client.refresh();
      await client.chooseServer(0);
      await until(() => client.snapshot().phase === "login", "login");
      client.login("Audio", "TestPass");
      await until(() => client.snapshot().phase === "characters", "roster");
      client.chooseCharacter(0);
      await until(
        () => client.snapshot().phase === "selected" && client.snapshot().creatures?.some((m: any) => m.id === npc.id),
        "entry",
      );
      client.talkToVault(npc.id);
      await until(() => client.snapshot().warehouseLock?.authorized === false, "locked bank missing");
      client.transferWarehouseMoney(0, 100);
      await until(() => client.snapshot().warehouseTransfer?.pending === false, "locked deposit failed");
      assert.equal(client.snapshot().warehouseTransfer.result, "accepted");
      client.unlockWarehouse("1234");
      await until(() => client.snapshot().warehouseUnlock?.pending === false, "unlock missing");
      assert.equal(client.snapshot().warehouseUnlock.result, "authorized");
      assert.equal(client.snapshot().warehouseLock.locked, true);
      assert.equal(f.vaultPasswordAttempts.length, 2);
      assert.equal(f.vaultPasswordAttempts[0]!.request, f.vaultPasswordAttempts[1]!.request);
      client.transferWarehouseMoney(1, 100);
      await until(() => client.snapshot().warehouseTransfer?.pending === false, "protected withdrawal missing");
      assert.equal(client.snapshot().entry.money, 400);
      assert.equal(client.snapshot().warehouseMoney, 1000);
      client.closeNpcConversation();
      await until(() => client.snapshot().npcConversation === null, "close");
      client.talkToVault(npc.id);
      await until(() => client.snapshot().warehouseLock?.authorized === false, "relock missing");
      client.unlockWarehouse("4321");
      await until(() => client.snapshot().warehouseUnlock?.pending === false, "wrong PIN missing");
      assert.equal(client.snapshot().warehouseUnlock.result, "wrong-password");
      const replies: number[] = [],
        receive = client.receive.bind(client);
      client.receive = (packet: Uint8Array, sequence: number | null) => {
        if (packet[0] === 0xc1 && packet[2] === 0x83) replies.push(packet[3]!);
        receive(packet, sequence);
      };
      async function manage(mode: number, pin: number, personal: string) {
        const plain = Buffer.alloc(16);
        plain.set([0xc1, 16, 0x83, mode]);
        plain.writeInt16LE(pin, 4);
        Buffer.from(personal, "ascii").copy(plain, 6, 0, 10);
        const encoded = rollingEncode(plain, profile.rolling);
        encoded[1] = client.outgoingSequence;
        client.outgoingSequence = (client.outgoingSequence + 1) & 255;
        const encrypted = encryptModulus(encoded.subarray(1), profile.encrypt);
        const wire = Buffer.concat([Buffer.from([0xc3, encrypted.length + 2]), Buffer.from(encrypted)]),
          count = replies.length;
        client.send(wire);
        await until(() => replies.length > count, "management reply missing");
        return replies.at(-1);
      }
      assert.equal(await manage(1, 5678, "234567890X"), 11);
      assert.equal(await manage(2, 0, "234567890X"), 0);
      assert.equal((await f.db("warehouse").first()).pw, 0);
      assert.equal(await manage(1, 5678, "234567890X"), 12);
      assert.equal((await f.db("warehouse").first()).pw, 5678);
      client.closeNpcConversation();
      await until(() => client.snapshot().npcConversation === null, "final close");
      client.talkToVault(npc.id);
      await until(() => client.snapshot().warehouseLock?.authorized === false, "new PIN relock");
      client.unlockWarehouse("5678");
      await until(() => client.snapshot().warehouseUnlock?.pending === false, "new PIN unlock");
      assert.equal(client.snapshot().warehouseUnlock.result, "authorized");
      client.closeNpcConversation();
      await until(() => client.snapshot().npcConversation === null, "rate-test close");
      client.talkToVault(npc.id);
      await until(() => client.snapshot().warehouseLock?.authorized === false, "rate-test locked load");
      for (let i = 0; i < 5; i++) {
        client.unlockWarehouse("1111");
        if (i < 4) {
          await until(() => client.snapshot().warehouseUnlock?.pending === false, "wrong-attempt reply");
          assert.equal(client.snapshot().warehouseUnlock.result, "wrong-password");
        } else await until(() => client.snapshot().phase === "error", "fifth failure did not disconnect");
      }
      await until(
        async () => (await f.db("MEMB_STAT").where("memb___id", "Audio").first()).ConnectStat === 0,
        "PIN-disconnect cleanup",
      );
      const throttle = await f.db.withSchema("mu_runtime").table("vault_security").where("account_id", "Audio").first();
      assert.ok(throttle.blocked_until.getTime() > Date.now());
    } finally {
      for (const client of clients) client.disconnect();
      await f.close();
    }
  },
);
