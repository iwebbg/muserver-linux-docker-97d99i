import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { Characters } from "../../dataserver/src/characters.ts";
import { repairResult, repairedDurability } from "../src/repair-packets.ts";
test("repair native padding, endian and worn durability vectors", () => {
  assert.equal(repairResult(930).toString("hex"), "c1083400a2030000");
  assert.equal(repairResult().toString("hex"), "c108340000000000");
  assert.equal(repairedDurability(0, 20).toString("hex"), "c1062a001400");
  assert.throws(() => repairedDurability(76, 20));
});
test(
  "NativeSession repair admission, actual2a/34, lost commit response and durable reconnect",
  { timeout: 25000 },
  async () => {
    const f = await worldFixture({ dropFirstRepairReply: true }),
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
          server: "RepairSetup",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "RepairHero", classCode: 0 });
      const npc = [...f.world.merchants.values()].find((m) => m.definition === 251)!,
        bytes = Buffer.alloc(760, 255);
      bytes.set([0, 0, 1, 0, 0, 0, 42, 0, 17, 18], 120);
      bytes.set([0, 0, 0, 0, 0, 0, 43, 0, 19, 20], 130);
      await f
        .db("Character")
        .where("Name", "RepairHero")
        .update({ Inventory: bytes, Money: 1000, MapPosX: npc.x, MapPosY: npc.y - 1 });
      await sessions.release(lease);
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        { rollingEncode } = await source("/packages/protocol/src/game-login.ts"),
        { decodeRepairReceipt } = await source("/packages/protocol/src/item-repair.ts"),
        profile = await readBundledLoginProfile(clientRoot),
        receipts: Buffer[] = [];
      async function connect() {
        const client = new NativeSession(
          { host: "127.0.0.1", port: f.csPort },
          profile,
          () => {},
          (name: string) => Buffer.from(name, "ascii"),
        );
        clients.push(client);
        const receive = client.receive.bind(client);
        client.receive = (packet: Uint8Array, sequence: number | null) => {
          if (packet[0] === 0xc1 && [0x2a, 0x34].includes(packet[2]!)) receipts.push(Buffer.from(packet));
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
            client.snapshot().creatures?.some((m: any) => m.definition === 251),
          "Blacksmith ready",
        );
        return client;
      }
      function send(client: any, slot: number, mode: number) {
        receipts.length = 0;
        client.send(rollingEncode(Uint8Array.of(0xc1, 5, 0x34, slot, mode), profile.rolling));
      }
      let client = await connect();
      send(client, 12, 0);
      await until(() => receipts.length === 1, "no conversation refusal");
      assert.equal(decodeRepairReceipt(receipts[0]).kind, "no-update");
      send(client, 12, 1);
      await until(() => receipts.length === 1, "low-level inventory refusal");
      assert.equal(f.repairAttempts.length, 0);
      client.talkToShop(npc.id);
      await until(() => client.snapshot().npcConversation?.items?.length > 0, "shop open");
      send(client, 12, 0);
      await until(() => receipts.some((p) => p[2] === 0x34), "repair result");
      assert.deepEqual(
        receipts.map((p) => p.toString("hex")),
        ["c1062a0c1400", "c1083400a2030000"],
      );
      assert.equal(f.repairAttempts.length, 2);
      assert.equal(f.repairAttempts[0]!.request, f.repairAttempts[1]!.request);
      assert.equal(client.snapshot().entry.money, 930);
      send(client, 255, 0);
      await until(() => receipts.filter((p) => p[2] === 0x34).length === 2, "batch repair results");
      assert.deepEqual(
        receipts.map((p) => p.toString("hex")),
        ["c108340000000000", "c1062a0d1400", "c108340084030000"],
      );
      assert.equal(client.snapshot().entry.money, 900);
      client.closeNpcConversation();
      send(client, 12, 2);
      await until(() => receipts.length === 1, "invalid mode refusal");
      client.disconnect();
      await until(
        async () => (await f.db("MEMB_STAT").where("memb___id", "Audio").first()).ConnectStat === 0,
        "cleanup",
      );
      const expected = Buffer.from(bytes);
      expected[122] = 20;
      expected[132] = 20;
      assert.deepEqual((await f.db("Character").where("Name", "RepairHero").first()).Inventory, expected);
      // New damaged equipment/level50 are fixtures in this temporary database only.
      expected.set([0, 0, 1, 0, 0, 0, 44, 0, 21, 22], 140);
      await f.db("Character").where("Name", "RepairHero").update({ Inventory: expected, cLevel: 50 });
      client = await connect();
      assert.equal(client.snapshot().entry.money, 900);
      send(client, 14, 1);
      await until(() => receipts.some((p) => p[2] === 0x34), "level50 inventory repair");
      assert.deepEqual(
        receipts.map((p) => p.toString("hex")),
        ["c1062a0e1400", "c108340034030000"],
      );
      assert.equal(client.snapshot().entry.money, 820);
      send(client, 14, 1);
      await until(() => receipts.length === 1, "full item no-op");
      assert.equal(decodeRepairReceipt(receipts[0]).kind, "no-update");
      assert.equal(client.snapshot().entry.money, 820);
      expected[142] = 20;
      assert.deepEqual((await f.db("Character").where("Name", "RepairHero").first()).Inventory, expected);
    } finally {
      for (const c of clients) c.disconnect();
      await f.close();
    }
  },
);
