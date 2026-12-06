import { readGameProfile, encodeServerC3 } from "../src/protocol.ts";
import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { vaultBalance, vaultClosed, vaultOpenPackets, vaultMovePackets } from "../src/vault-packets.ts";
import { parseMerchants } from "../src/merchants.ts";
import { World, type Actor } from "../src/world.ts";
import type { Hero } from "../src/character-packets.ts";
import { moveVault } from "../../dataserver/src/items/vault.ts";
import { readItemCatalog } from "../../dataserver/src/items/catalog.ts";
import { testInventory } from "../../dataserver/tests/item-fixtures.ts";
import { Characters } from "../../dataserver/src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
const dataRoot = "/home/zdev/Downloads/muserver 97d+99i/Data";
test("native vault packets, keeper gates and exact money/delta validation", async () => {
  const catalog = await readItemCatalog(dataRoot),
    bag = testInventory(),
    empty = Buffer.alloc(1200, 255),
    items = Buffer.from(empty);
  bag.subarray(120, 130).copy(items, 0);
  const state = { Items: items.toString("hex"), WarehouseMoney: 0, vaultHash: "a".repeat(64) };
  assert.deepEqual(
    vaultOpenPackets(state, 1000).map((p) => p.toString("hex")),
    ["c108300200000000", "c2000b31000100a0001400", "c10c810100000000e8030000", "c1048300"],
  );
  assert.equal(vaultClosed().toString("hex"), "c10382");
  const serverProfile = await readGameProfile(dataRoot),
    { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
    { decodeGameWire } = await source("/packages/protocol/src/game-login.ts"),
    clientProfile = await readBundledLoginProfile(clientRoot);
  for (const sequence of [0, 1, 254, 255])
    for (const hex of ["c108300200000000", "c109240200a0001400", "c10924ff0000000000"]) {
      const plain = Buffer.from(hex, "hex"),
        wire = encodeServerC3(plain, sequence, serverProfile),
        decoded = decodeGameWire(wire, clientProfile.decrypt);
      assert.equal(wire[0], 0xc3);
      assert.equal(wire[1], wire.length);
      assert.equal(decoded.sequence, sequence);
      assert.deepEqual(Buffer.from(decoded.packet), plain);
    }

  for (const length of [3, 8, 9, 10, 17, 185]) {
    const plain = Buffer.from(Array.from({ length }, (_, i) => (i * 31) & 255));
    plain[0] = 0xc1;
    plain[1] = length;
    const wire = encodeServerC3(plain, 255, serverProfile),
      decoded = decodeGameWire(wire, clientProfile.decrypt);
    assert.deepEqual(Buffer.from(decoded.packet), plain);
    assert.equal(decoded.sequence, 255);
    assert.ok(wire.length <= 255);
  }
  assert.throws(() => encodeServerC3(Buffer.from([0xc1, 3, 0x24]), 256, serverProfile), /Invalid/);
  const oversized = Buffer.alloc(186);
  oversized[0] = 0xc1;
  oversized[1] = 186;
  assert.throws(() => encodeServerC3(oversized, 0, serverProfile), /Invalid/);
  assert.equal(vaultBalance(400, 600).toString("hex"), "c10c81015802000090010000");
  const hero = { Inventory: bag.toString("hex"), Money: 1000, cLevel: 100 } as Hero,
    request = { sourceLocation: 0, destinationLocation: 2, source: 12, destination: 0, item: "a0001400" },
    blank = { Items: empty.toString("hex"), WarehouseMoney: 0, vaultHash: "a".repeat(64) },
    result = moveVault(bag, empty, 1000, 0, 100, catalog, request),
    reply = { ...result, vaultHash: "b".repeat(64) };
  assert.deepEqual(
    vaultMovePackets(hero, blank, request, reply).map((p) => p.toString("hex")),
    ["c109240200a0001400"],
  );
  const withdrawal = { ...request, sourceLocation: 2, destinationLocation: 0, source: 0, destination: 12 };
  for (const [money, warehouseMoney, expected] of [
    [1000, 0, ["c10924000ca0001400", "c10822fe00000258"]],
    [400, 1000, ["c10924000ca0001400", "c10c81015802000090010000"]],
  ] as const) {
    const prior = { ...blank, Items: result.Items, WarehouseMoney: warehouseMoney },
      next = moveVault(
        Buffer.from(result.Inventory, "hex"),
        Buffer.from(result.Items, "hex"),
        money,
        warehouseMoney,
        100,
        catalog,
        withdrawal,
      ),
      packets = vaultMovePackets({ ...hero, Inventory: result.Inventory, Money: money }, prior, withdrawal, {
        ...next,
        vaultHash: "b".repeat(64),
      });
    assert.deepEqual(
      packets.map((p) => p.toString("hex")),
      expected,
    );
    assert.throws(
      () =>
        vaultMovePackets({ ...hero, Inventory: result.Inventory, Money: money }, prior, withdrawal, {
          ...next,
          fee: next.fee + 1,
          vaultHash: "b".repeat(64),
        }),
      /delta/,
    );
  }
  const altered = Buffer.from(result.Items, "hex");
  altered[9]! ^= 1;
  assert.throws(() => vaultMovePackets(hero, blank, request, { ...reply, Items: altered.toString("hex") }), /delta/);
  const keeper = parseMerchants("0\n240 0 0 147 145 1\n240 3 0 172 96 3\nend");
  assert.deepEqual(
    keeper.map((k) => [k.definition, k.map, k.shop]),
    [
      [240, 0, 11],
      [240, 3, 11],
    ],
  );
  const world = new World(new Map([[0, Buffer.alloc(65536)]]));
  world.merchants.set(keeper[0]!.id, keeper[0]!);
  const actor = { hero: { MapNumber: 0, MapPosX: 152, MapPosY: 150, PkLevel: 4 } } as Actor;
  assert.ok(world.merchant(actor, keeper[0]!.id));
  actor.hero.PkLevel = 5;
  assert.equal(world.merchant(actor, keeper[0]!.id), null);
  actor.hero.PkLevel = 3;
  actor.hero.MapPosX = 153;
  assert.equal(world.merchant(actor, keeper[0]!.id), null);
  actor.hero.MapPosX = 147;
  actor.hero.MapNumber = 3;
  assert.equal(world.merchant(actor, keeper[0]!.id), null);
});
for (const [activeBank, payFromVault] of [
  [1, false],
  [3, true],
  [0, false],
  [10, true],
] as const)
  test(
    `actual NativeSession bank${activeBank} roundtrip persists, retries lost withdrawal once and pays from ${payFromVault ? "vault" : "carried"} Zen`,
    { timeout: 25000 },
    async () => {
      const f = await worldFixture({ dropFirstVaultWithdrawalReply: true }),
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
            server: "VaultSetup",
          });
        if (login.result !== 1) throw Error("login failed");
        const lease = { account: login.account, owner, connection, token: login.token };
        await store.create({ ...lease, name: "VaultHero", classCode: 0 });
        const npc = [...f.world.merchants.values()].find(
          (m) => m.definition === 240 && m.map === 0 && m.x === 147 && m.y === 145,
        )!;
        assert.ok(npc);
        const position = [
          { x: npc.x, y: npc.y - 1 },
          { x: npc.x - 1, y: npc.y },
          { x: npc.x + 1, y: npc.y },
        ].find((p) => f.world.valid(npc.map, p.x, p.y))!;
        assert.ok(position);
        const original = testInventory(),
          initialMoney = payFromVault ? 400 : 1000;
        await f.db("Character").where("Name", "VaultHero").update({
          Inventory: original,
          Money: initialMoney,
          cLevel: 100,
          MapNumber: npc.map,
          MapPosX: position.x,
          MapPosY: position.y,
        });
        const snapshotColumn = `Items${String(activeBank).padStart(2, "0")}`,
          staleSnapshot = Buffer.alloc(1200, 255);
        original.subarray(120, 130).copy(staleSnapshot, 0);
        await f.db("warehouse").insert({
          AccountID: "Audio",
          Items: Buffer.alloc(1200, 255),
          Money: payFromVault ? 1000 : 0,
          DbVersion: 1,
          pw: 0,
          MultiVault: activeBank,
          [snapshotColumn]: staleSnapshot,
        });
        await sessions.release(lease);
        const { NativeSession } = await source("/apps/desktop/session.ts"),
          { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
          { readInventoryMetadata } = await source("/apps/desktop/inventory-assets.ts"),
          { warehouseItemMoveRequest } = await source("/packages/protocol/src/inventory-move.ts"),
          profile = await readBundledLoginProfile(clientRoot),
          metadata = await readInventoryMetadata(clientRoot + "/assets/client"),
          dimensions = new Map(metadata.map((m: any) => [m.definition, { width: m.width, height: m.height }]));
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
              Array.isArray(client.snapshot().inventory) &&
              client.snapshot().creatures?.some((m: any) => m.id === npc.id),
            "Entry/keeper not received",
          );
          return client;
        }
        let client = await connect();
        const encryptedSequences: { opcode: number; sequence: number }[] = [];
        const packets: string[] = [],
          receive = client.receive.bind(client);
        client.receive = (packet: Uint8Array, sequence: number | null) => {
          const opcode = packet[packet[0] === 0xc2 ? 3 : 2];
          if (opcode === 0x24 || opcode === 0x30) {
            assert.notEqual(sequence, null);
          }
          if (sequence !== null) encryptedSequences.push({ opcode: opcode!, sequence });
          if ([0x24, 0x30, 0x31, 0x81, 0x82, 0x83, 0x22].includes(opcode!))
            packets.push(Buffer.from(packet).toString("hex"));
          receive(packet, sequence);
        };
        async function unadmitted() {
          const count = packets.length,
            item = client.snapshot().inventory.find((i: any) => i.slot === 12);
          client.send(warehouseItemMoveRequest(item, 0, client.outgoingSequence, profile, 0, 2));
          client.outgoingSequence = (client.outgoingSequence + 1) & 255;
          await until(() => packets.length > count, "Missing unadmitted refusal");
          assert.equal(packets.at(-1), "c10924ff0000000000");
        }
        await unadmitted();
        assert.equal(f.vaultAttempts.length, 0);
        const start = packets.length;
        client.talkToVault(npc.id);
        await until(
          () =>
            client.snapshot().warehouseLock?.authorized === true && client.snapshot().npcConversation?.items !== null,
          "Vault did not load",
        );
        assert.deepEqual(
          packets.slice(start).map((p) => p.slice(0, 6)),
          ["c10830", "c20006", "c10c81", "c10483"],
        );
        assert.equal(client.snapshot().npcConversation.response.result, 2);
        assert.deepEqual(client.snapshot().npcConversation.items, []);
        async function move(from: number, sourceSlot: number, to: number, destination: number) {
          client.beginWarehouseItemHold(from, sourceSlot);
          client.moveWarehouseItem(from, sourceSlot, to, destination, dimensions);
          await until(() => client.snapshot().warehouseItemMove?.pending === false, "Vault move did not finish");
          assert.equal(client.snapshot().warehouseItemMove.result, "accepted");
        }
        const serial = original.readUInt32BE(123),
          location = () =>
            f.db
              .withSchema("mu_runtime")
              .table("item_locations")
              .where("serial", serial)
              .select("container", "owner", "bank", "slot");
        await move(0, 12, 2, 0);
        assert.deepEqual(await location(), [{ container: "warehouse", owner: "Audio", bank: activeBank, slot: 0 }]);
        assert.equal(client.snapshot().npcConversation.items[0].slot, 0);
        await move(2, 0, 2, 8);
        assert.deepEqual(await location(), [{ container: "warehouse", owner: "Audio", bank: activeBank, slot: 8 }]);
        assert.equal(client.snapshot().npcConversation.items[0].slot, 8);
        const beforeWithdrawal = packets.length;
        await move(2, 8, 0, 12);
        assert.deepEqual(await location(), [{ container: "Character", owner: "VaultHero", bank: -1, slot: 12 }]);
        await until(
          () =>
            client.snapshot().entry.money === (payFromVault ? 400 : 600) &&
            client.snapshot().warehouseMoney === (payFromVault ? 600 : 0),
          "Final fee balance missing",
        );
        assert.deepEqual(
          packets.slice(beforeWithdrawal),
          payFromVault
            ? ["c10924000ca0001400", "c10c81015802000090010000"]
            : ["c10924000ca0001400", "c10822fe00000258"],
        );
        assert.equal(f.vaultAttempts.length, 4);
        assert.equal(f.vaultAttempts[2]!.request, f.vaultAttempts[3]!.request);
        assert.deepEqual((await f.db("Character").where("Name", "VaultHero").first()).Inventory, original);
        assert.equal(
          (await f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first())
            .inventory_revision,
          3,
        );
        client.closeNpcConversation();
        await until(() => client.snapshot().npcConversation === null, "Close82 not applied");
        assert.equal(packets.at(-1), "c10382");
        const attempts = f.vaultAttempts.length;
        await unadmitted();
        assert.equal(f.vaultAttempts.length, attempts);
        client.talkToVault(npc.id);
        await until(
          () =>
            client.snapshot().warehouseLock?.authorized === true &&
            Array.isArray(client.snapshot().npcConversation?.items),
          "Reopen failed",
        );
        await move(0, 12, 2, 0);
        client.closeNpcConversation();
        await until(() => client.snapshot().npcConversation === null, "Second close failed");
        client.disconnect();
        await until(
          async () => (await f.db("MEMB_STAT").where("memb___id", "Audio").first()).ConnectStat === 0,
          "Disconnect cleanup",
        );
        // The carried-Zen fee is encrypted22/FE on the SAME global C3 sequence.
        const encryptedOpcodes = [0x24, 0x30, 0x24, 0x24, 0x24, ...(payFromVault ? [] : [0x22]), 0x24, 0x30, 0x24];
        assert.deepEqual(
          encryptedSequences,
          encryptedOpcodes.map((opcode, sequence) => ({ opcode, sequence })),
        );
        client = await connect();
        client.talkToVault(npc.id);
        await until(
          () =>
            client.snapshot().warehouseLock?.authorized === true &&
            client.snapshot().npcConversation?.items?.length === 1,
          "Persisted vault not received",
        );
        assert.equal(client.snapshot().npcConversation.items[0].definition, 160);
        assert.deepEqual(await location(), [{ container: "warehouse", owner: "Audio", bank: activeBank, slot: 0 }]);
        assert.ok(!client.snapshot().inventory.some((i: any) => i.slot === 12));
        assert.equal(client.snapshot().entry.money, payFromVault ? 400 : 600);
        assert.equal(client.snapshot().warehouseMoney, payFromVault ? 600 : 0);
        assert.deepEqual(
          (await f.db("warehouse").where("AccountID", "Audio").first()).Items.subarray(0, 10),
          original.subarray(120, 130),
        );
        assert.deepEqual((await f.db("warehouse").where("AccountID", "Audio").first())[snapshotColumn], staleSnapshot);
        assert.equal((await f.db("warehouse").where("AccountID", "Audio").first()).MultiVault, activeBank);
        assert.equal((await f.db.withSchema("mu_runtime").table("item_serials").count("* as n"))[0]!.n, "2");
      } finally {
        for (const client of clients) client.disconnect();
        await f.close();
      }
    },
  );
