import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { Characters } from "../../dataserver/src/characters.ts";
import { readVaultCommandSettings } from "../../dataserver/src/config/vault-command.ts";
import { testItem } from "../../dataserver/tests/item-fixtures.ts";
import { vaultCommand, commandNotice } from "../src/vault-command.ts";
function plain(text: string) {
  const packet = Buffer.alloc(14 + text.length);
  packet.set([0xc1, packet.length, 0]);
  packet.write("Imposter", 3, "ascii");
  packet.write(text, 13, "ascii");
  return packet;
}
test("command framing, exact syntax and native0D notice vector", () => {
  assert.deepEqual(vaultCommand(plain("/vault 2")), { kind: "select", bank: 2 });
  for (const text of ["/vault", "/vault 0", "/vault 11", "/vault 02", "/vault 2 extra"])
    assert.equal(vaultCommand(plain(text)).kind, "usage");
  assert.equal(vaultCommand(plain("/reset")).kind, "unsupported");
  const bad = plain("/vault 2");
  bad[bad.length - 1] = 65;
  assert.throws(() => vaultCommand(bad));
  assert.equal(commandNotice("OK").toString("hex"), "c1070d014f4b00");
});
test("Compose forwards .env vault command policy to DataServer without expanding GameServer policy", () => {
  const result = spawnSync(
    "docker",
    [
      "compose",
      "--env-file",
      "/dev/null",
      "-f",
      new URL("../../../compose.yaml", import.meta.url).pathname,
      "--profile",
      "game",
      "config",
      "--format",
      "json",
    ],
    {
      env: {
        ...process.env,
        POSTGRES_PASSWORD: "isolated-test-password",
        AUTH_SHARED_SECRET: "isolated-test-secret-for-compose-config",
        MU_VAULT_COMMAND_ENABLED: "0",
        MU_VAULT_COMMAND_MIN_LEVEL: "123",
        MU_VAULT_COMMAND_PRICE: "456",
        MU_VAULT_COMMAND_MAX_VAULTS: "10",
        MU_VAULT_COMMAND_ONLY_GM: "1",
        MU_VAULT_COMMAND_ONLY_VIP: "1",
        MU_VAULT_COMMAND_MIN_RESETS: "2",
        MU_VAULT_COMMAND_REQUIRED_CREDITS: "3",
        MU_VAULT_COMMAND_SYNTAX: "/bank_test",
        MU_ADD_STR_SYNTAX: "",
      },
      encoding: "utf8",
      timeout: 10000,
    },
  );
  assert.equal(result.status, 0, "Compose policy config must parse");
  const config = JSON.parse(result.stdout);
  assert.equal(config.services["data-server"].environment.MU_VAULT_COMMAND_ONLY_GM, "1");
  assert.equal(config.services["data-server"].environment.MU_VAULT_COMMAND_ONLY_VIP, "1");
  assert.equal(config.services["data-server"].environment.MU_VAULT_COMMAND_MIN_RESETS, "2");
  assert.equal(config.services["data-server"].environment.MU_VAULT_COMMAND_REQUIRED_CREDITS, "3");
  assert.equal(config.services["game-server"].environment.MU_ADD_STR_SYNTAX, "");
  assert.equal(config.services["game-server"].environment.MU_VAULT_COMMAND_SYNTAX, "/bank_test");
  for (const [name, value] of Object.entries({
    MU_VAULT_COMMAND_ENABLED: "0",
    MU_VAULT_COMMAND_MIN_LEVEL: "123",
    MU_VAULT_COMMAND_PRICE: "456",
    MU_VAULT_COMMAND_MAX_VAULTS: "10",
  }))
    assert.equal(config.services["data-server"].environment[name], value);
});
test(
  "native /vault pays once after lost HTTP reply, refuses an open NPC window and reconnects with exact bank items",
  { timeout: 25000 },
  async () => {
    const f = await worldFixture({
        dropFirstVaultSelectReply: true,
        vaultCommandSettings: readVaultCommandSettings({ MU_VAULT_COMMAND_PRICE: "300" }),
      }),
      clients: any[] = [];
    try {
      const sessions = new Sessions(f.db, f.secret),
        store = new Characters(f.db),
        owner = randomUUID(),
        connection = randomUUID(),
        login = await sessions.login({
          account: "Audio",
          password: "TestPass",
          owner,
          connection,
          ip: "127.0.0.1",
          server: "VaultCommandSetup",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "VaultHero", classCode: 0 });
      const npc = [...f.world.merchants.values()].find(
          (m) => m.definition === 240 && m.map === 0 && m.x === 147 && m.y === 145,
        )!,
        a = Buffer.alloc(1200, 255),
        b = Buffer.alloc(1200, 255);
      testItem(0, 42).copy(a, 0);
      testItem(1, 43).copy(b, 10);
      await f.db("warehouse").insert({
        AccountID: "Audio",
        DbVersion: 1,
        MultiVault: 1,
        Items: a,
        Items01: a,
        Items02: b,
        Money: 100,
        pw: 0,
      });
      await f
        .db("Character")
        .where("Name", "VaultHero")
        .update({ Money: 1000, MapPosX: npc.x, MapPosY: npc.y - 1 });
      await sessions.release(lease);
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        { rollingEncode } = await source("/packages/protocol/src/game-login.ts"),
        { decodeSystemNotice } = await source("/packages/protocol/src/system-notice.ts"),
        { readInventoryMetadata } = await source("/apps/desktop/inventory-assets.ts"),
        metadata = await readInventoryMetadata(clientRoot + "/assets/client"),
        dimensions = new Map(metadata.map((m: any) => [m.definition, { width: m.width, height: m.height }])),
        profile = await readBundledLoginProfile(clientRoot),
        packets: Buffer[] = [];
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
        const receive = client.receive.bind(client);
        client.receive = (packet: Uint8Array, sequence: number | null) => {
          if (packet[0] === 0xc1 && [0x22, 0x0d].includes(packet[2]!)) packets.push(Buffer.from(packet));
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
            client.snapshot().phase === "selected" && client.snapshot().creatures?.some((m: any) => m.id === npc.id),
          "entry ready",
        );
        return client;
      }
      async function command(client: any, text: string) {
        packets.length = 0;
        client.send(rollingEncode(plain(text), profile.rolling));
        await until(() => packets.some((p) => p[2] === 0x0d), "command notice missing");
        return Buffer.from(decodeSystemNotice(packets.find((p) => p[2] === 0x0d)!)!.textBytes).toString("ascii");
      }
      let client = await connect();
      assert.equal(await command(client, "/vault 0"), "Usage: /vault <number>.");
      assert.match(await command(client, "/time"), /^The server time is: \d\d:\d\d, \d\d\.\d\d\.\d\d$/);
      assert.equal(await command(client, "/time now"), "Usage: /time.");
      assert.equal(f.vaultSelectAttempts.length, 0);
      assert.equal(await command(client, "/vault 2"), "You have opened vault number 2.");
      assert.equal(packets[0]!.toString("hex"), "c10822fe000002bc");
      assert.equal(client.snapshot().entry.money, 700);
      assert.equal(f.vaultSelectAttempts.length, 2);
      assert.equal(f.vaultSelectAttempts[0]!.request, f.vaultSelectAttempts[1]!.request);
      assert.equal(await command(client, "/vault 2"), "Vault number 2 is already selected.");
      assert.equal(client.snapshot().entry.money, 700);
      client.talkToVault(npc.id);
      await until(() => client.snapshot().npcConversation?.items?.length === 1, "target bank items missing");
      assert.equal(client.snapshot().npcConversation.items[0].definition, 1);
      const attempts = f.vaultSelectAttempts.length;
      assert.equal(await command(client, "/vault 1"), "Close your NPC window first.");
      assert.equal(f.vaultSelectAttempts.length, attempts);
      client.beginWarehouseItemHold(2, 1);
      client.moveWarehouseItem(2, 1, 0, 12, dimensions);
      await until(() => client.snapshot().warehouseItemMove?.pending === false, "withdrawal after select missing");
      assert.equal(client.snapshot().entry.money, 699);
      client.closeNpcConversation();
      assert.equal(await command(client, "/vault 1"), "You have opened vault number 1.");
      assert.equal(client.snapshot().entry.money, 399);
      client.disconnect();
      await until(
        async () => (await f.db("MEMB_STAT").where("memb___id", "Audio").first()).ConnectStat === 0,
        "disconnect cleanup",
      );
      client = await connect();
      assert.equal(client.snapshot().entry.money, 399);
      assert.equal(client.snapshot().inventory[0].definition, 1);
      client.talkToVault(npc.id);
      await until(
        () => client.snapshot().npcConversation?.items?.length === 1,
        "original bank missing after reconnect",
      );
      assert.equal(client.snapshot().npcConversation.items[0].definition, 0);
      const row = await f.db("warehouse").where("AccountID", "Audio").first();
      assert.equal(row.MultiVault, 1);
      assert.deepEqual(row.Items, a);
      assert.equal(row.Items02.toString("hex"), "ff".repeat(1200));
      const locations = await f.db.withSchema("mu_runtime").table("item_locations").orderBy("serial");
      assert.deepEqual(
        locations.map((r) => [Number(r.serial), r.container, r.bank]),
        [
          [42, "warehouse", 1],
          [43, "Character", -1],
        ],
      );
    } finally {
      for (const client of clients) client.disconnect();
      await f.close();
    }
  },
);
