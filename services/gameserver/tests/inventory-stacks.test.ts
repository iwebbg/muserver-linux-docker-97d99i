import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { stackInventory } from "../../dataserver/tests/stack-fixtures.ts";
import { readItemCatalog } from "../../dataserver/src/items/catalog.ts";
import { moveInventory, wireItem } from "../../dataserver/src/items/inventory.ts";
import { inventoryStackPackets } from "../src/inventory-stack-packets.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { Characters } from "../../dataserver/src/characters.ts";
const root = "/home/zdev/Downloads/muserver 97d+99i/Data";
test("native full and partial merge vectors, order and invalid private-peer delta rejection", async () => {
  const catalog = await readItemCatalog(root);
  for (const [quantity, expected] of [
    [2, ["c10924ff0000000000", "c1062a0c0100", "c1062a0d0300"]],
    [1, ["c105280c00", "c10924000dc1000180", "c1062a0d0300"]],
  ] as const) {
    const before = stackInventory(quantity, 2),
      result = moveInventory(
        before,
        catalog,
        { Class: 0, Strength: 1000, Dexterity: 1000 },
        12,
        13,
        wireItem(before.subarray(120, 130)),
      );
    assert.ok(result.ok && "merge" in result);
    const after = Buffer.from(result.Inventory, "hex"),
      packets = inventoryStackPackets(before, after, 12, 13, wireItem(before.subarray(120, 130)), result.merge!);
    assert.deepEqual(
      packets.map((p) => p.toString("hex")),
      expected,
    );
    const changed = Buffer.from(after);
    changed[139] = changed[139]! ^ 1;
    assert.throws(
      () => inventoryStackPackets(before, changed, 12, 13, wireItem(before.subarray(120, 130)), result.merge!),
      /delta/,
    );
    assert.throws(
      () => inventoryStackPackets(before, after, 12, 13, Buffer.from("c1000980", "hex"), result.merge!),
      /result/,
    );
  }
  const before = stackInventory(2, 1),
    after = Buffer.from(before);
  after[122] = 1;
  after[132] = 2;
  assert.throws(
    () =>
      inventoryStackPackets(before, after, 12, 13, wireItem(before.subarray(120, 130)), { remaining: 1, quantity: 2 }),
    /result/,
    "A conserving but nonmaximal transfer does not match the source rule",
  );
});

test("ammo merge receipts use the255 limit and reject forged peer deltas", async () => {
  const catalog = await readItemCatalog(root);
  for (const definition of [135, 143]) {
    const item = definition.toString(16);
    for (const sourceQuantity of [1, 2]) {
      const before = stackInventory(sourceQuantity, 254, definition),
        expected = wireItem(before.subarray(120, 130)),
        result = moveInventory(before, catalog, { Class: 32, Strength: 1000, Dexterity: 1000 }, 12, 13, expected);
      assert.ok(result.ok && "merge" in result);
      const after = Buffer.from(result.Inventory, "hex");
      assert.deepEqual(
        inventoryStackPackets(before, after, 12, 13, expected, result.merge!).map((p) => p.toString("hex")),
        sourceQuantity === 1
          ? ["c105280c00", `c10924000d${item}000100`, "c1062a0dff00"]
          : ["c10924ff0000000000", "c1062a0c0100", "c1062a0dff00"],
      );
      for (const forged of [
        { remaining: 0, quantity: 256 },
        { remaining: 2, quantity: 254 },
        { remaining: -1, quantity: 255 },
      ])
        assert.throws(() => inventoryStackPackets(before, after, 12, 13, expected, forged), /result/);
      const changed = Buffer.from(after);
      changed[139] = changed[139]! ^ 1;
      assert.throws(() => inventoryStackPackets(before, changed, 12, 13, expected, result.merge!), /delta/);
    }
  }
});

for (const definition of [449, 135, 143])
  for (const sourceQuantity of [2, 1])
    test(
      `real encrypted request for ${definition} commits ${sourceQuantity === 1 ? "full" : "partial"} merge once and survives reconnect`,
      { timeout: 20000 },
      async () => {
        const f = await worldFixture({ dropFirstMoveReply: true }),
          clients: any[] = [];
        try {
          const catalog = await readItemCatalog(root),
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
              server: "StackSetup",
            });
          if (login.result !== 1) throw Error("login failed");
          const lease = { account: login.account, owner, connection, token: login.token };
          await store.create({ ...lease, name: "StackHero", classCode: 0 });
          const maximum = definition === 449 ? 3 : 255,
            original = stackInventory(sourceQuantity, maximum - 1, definition);
          await f.db("Character").where("Name", "StackHero").update({ Inventory: original, Money: 123456 });
          await sessions.release(lease);
          const { NativeSession } = await source("/apps/desktop/session.ts"),
            { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
            { inventoryMoveRequest } = await source("/packages/protocol/src/inventory-move.ts"),
            { readInventoryMetadata } = await source("/apps/desktop/inventory-assets.ts"),
            profile = await readBundledLoginProfile(clientRoot),
            metadata = await readInventoryMetadata(clientRoot + "/assets/client"),
            dimensions = new Map(metadata.map((m: any) => [m.definition, { width: m.width, height: m.height }]));
          async function connect(count = 3) {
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
              () => client.snapshot().phase === "selected" && client.snapshot().inventory?.length === count,
              "Stack inventory not received",
            );
            return client;
          }
          let client = await connect();
          const packets: string[] = [],
            receive = client.receive.bind(client);
          client.receive = (packet: Uint8Array, sequence: number | null) => {
            if (packet[0] === 0xc1 && [0x24, 0x28, 0x2a].includes(packet[2]!))
              packets.push(Buffer.from(packet).toString("hex"));
            receive(packet, sequence);
          };
          // Use the actual original C3 encoder/socket, with no synthetic pending/held state.
          const item = client.snapshot().inventory.find((i: any) => i.slot === 12);
          client.send(inventoryMoveRequest(item, 13, client.outgoingSequence, profile));
          client.outgoingSequence = (client.outgoingSequence + 1) & 255;
          await until(
            () =>
              client.snapshot().inventory?.find((i: any) => i.slot === 13)?.durability === maximum &&
              (sourceQuantity === 1
                ? !client.snapshot().inventory.some((i: any) => i.slot === 12)
                : client.snapshot().inventory.find((i: any) => i.slot === 12)?.durability === 1),
            "Native quantity/removal receipts not applied",
          );
          assert.deepEqual(
            packets,
            sourceQuantity === 1
              ? [
                  "c105280c00",
                  `c10924000d${wireItem(original.subarray(120, 130)).toString("hex")}`,
                  `c1062a0d${maximum.toString(16).padStart(2, "0")}00`,
                ]
              : ["c10924ff0000000000", "c1062a0c0100", `c1062a0d${maximum.toString(16).padStart(2, "0")}00`],
          );
          assert.equal(f.moveAttempts.length, 2);
          assert.equal(f.moveAttempts[0]!.request, f.moveAttempts[1]!.request);
          assert.equal(
            (await f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first())
              .inventory_revision,
            1,
          );
          const saved = await f.db("Character").where("Name", "StackHero").first();
          assert.equal(saved.Money, 123456);
          assert.deepEqual(saved.Inventory.subarray(133, 140), original.subarray(133, 140));
          client.disconnect();
          await until(
            async () => (await f.db("MEMB_STAT").where("memb___id", "Audio").first()).ConnectStat === 0,
            "Stack disconnect cleanup",
          );
          // Reconnect through the same actual discovery/auth path; no client inventory seed.
          client = await connect(sourceQuantity === 1 ? 2 : 3);
          assert.equal(client.snapshot().inventory.find((i: any) => i.slot === 13).durability, maximum);
          assert.equal(client.snapshot().entry.money, 123456);
          if (sourceQuantity === 2)
            assert.equal(client.snapshot().inventory.find((i: any) => i.slot === 12).durability, 1);
          client.moveInventoryItem(13, 15, dimensions);
          await until(() => client.snapshot().inventoryMove?.pending === false, "Ordinary empty-slot move regression");
          assert.equal(client.snapshot().inventoryMove.result, "accepted");
          assert.deepEqual(
            (await f.db("Character").where("Name", "StackHero").first()).Inventory.subarray(150, 160),
            saved.Inventory.subarray(130, 140),
          );
          assert.equal((await f.db.withSchema("mu_runtime").table("item_serials").count("* as n"))[0]!.n, "0");
        } finally {
          for (const client of clients) client.disconnect();
          await f.close();
        }
      },
    );
