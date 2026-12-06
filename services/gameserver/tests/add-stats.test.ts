import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { Characters } from "../../dataserver/src/characters.ts";
import { characterTemplate } from "../../dataserver/src/character-template.ts";
import { readAddCommandSettings } from "../../dataserver/src/config/add-command.ts";
import { readVaultCommandSettings } from "../../dataserver/src/config/vault-command.ts";
import { statCommand, validateStatReply } from "../src/stat-command.ts";
import { commandText, vaultCommand } from "../src/vault-command.ts";
function plain(text: string) {
  const packet = Buffer.alloc(14 + text.length);
  packet.set([0xc1, packet.length, 0]);
  packet.write("SpoofName", 3, "ascii");
  packet.write(text, 13, "ascii");
  return packet;
}
test("four aliases preserve chat framing and reject malformed amounts; server reply requires exact point/no-heal conservation", () => {
  for (const [stat, name] of ["addstr", "addagi", "addvit", "addene"].entries()) {
    assert.deepEqual(statCommand(commandText(plain(`/${name} 2`))), { kind: "add", stat, amount: 2 });
    for (const text of [`/${name}`, `/${name} 0`, `/${name} -1`, `/${name} 01`, `/${name} 1.5`, `/${name} 2 extra`])
      assert.equal(statCommand(commandText(plain(text))).kind, "usage");
  }
  assert.equal(statCommand("/reset").kind, "unsupported");
  assert.deepEqual(vaultCommand(plain("/vault 2")), { kind: "select", bank: 2 });
  const base = characterTemplate(0)!,
    hero = {
      ...base,
      Name: "StatHero",
      cLevel: 1,
      LevelUpPoint: 10,
      Money: 1000,
      Experience: 0,
      Quest: "ff".repeat(50),
      Inventory: base.Inventory.toString("hex"),
      MagicList: base.MagicList.toString("hex"),
      PkLevel: 3,
      CtlCode: 0,
      DbVersion: 1,
      MapDir: 0,
    },
    result = { ...hero, ok: true, reason: "added", Strength: 20, LevelUpPoint: 8, Money: 900, revision: 1 };
  assert.equal(validateStatReply(hero, { stat: 0, amount: 2 }, result, 0).Strength, 20);
  for (const patch of [{ LevelUpPoint: 9 }, { Life: 61 }, { Dexterity: 19 }, { revision: 2 }, { Money: 1001 }])
    assert.throws(() => validateStatReply(hero, { stat: 0, amount: 2 }, { ...result, ...patch }, 0));
});
test("Compose forwards all stat policy settings only to DataServer", () => {
  const values = {
      MU_ADD_COMMAND_ENABLED: "0",
      MU_ADD_COMMAND_MIN_LEVEL: "123",
      MU_ADD_COMMAND_PRICE: "456",
      MU_ADD_COMMAND_MAX_POINTS: "12",
      MU_MAX_STAT: "12345",
      MU_ADD_COMMAND_ONLY_GM: "1",
      MU_ADD_COMMAND_ONLY_VIP: "1",
    },
    result = spawnSync(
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
          ...values,
          POSTGRES_PASSWORD: "isolated-test-password",
          AUTH_SHARED_SECRET: "isolated-test-secret-for-compose-config",
        },
        encoding: "utf8",
        timeout: 10000,
      },
    );
  assert.equal(result.status, 0, "Compose stat policy must parse");
  const config = JSON.parse(result.stdout);
  for (const [name, value] of Object.entries(values)) {
    assert.equal(config.services["data-server"].environment[name], value);
    assert.equal(config.services["game-server"].environment[name], undefined);
  }
});
for (const [classCode, stats, vitals] of [
  [0, [20, 19, 18, 34], [60, 63, 60, 68]],
  [32, [24, 26, 23, 19], [80, 86, 30, 36]],
] as const)
  test(
    `NativeSession class${classCode} executes all four commands once, refuses NPC/point errors and relogs exact stats without healing`,
    { timeout: 25000 },
    async () => {
      const f = await worldFixture({
          dropFirstAddStatsReply: true,
          addCommandSettings: readAddCommandSettings({ MU_ADD_COMMAND_MIN_LEVEL: "1", MU_ADD_COMMAND_PRICE: "100" }),
          vaultCommandSettings: readVaultCommandSettings({ MU_VAULT_COMMAND_PRICE: "0" }),
        }),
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
            server: "StatsSetup",
          });
        if (login.result !== 1) throw Error("login failed");
        const lease = { account: login.account, owner, connection, token: login.token };
        await store.create({ ...lease, name: "StatHero", classCode });
        const npc = [...f.world.merchants.values()].find(
          (m) => m.definition === 240 && m.map === 0 && m.x === 147 && m.y === 145,
        )!;
        await f
          .db("Character")
          .where("Name", "StatHero")
          .update({ LevelUpPoint: 10, Money: 1000, MapNumber: 0, MapPosX: npc.x, MapPosY: npc.y - 1 });
        const before = await f.db("Character").where("Name", "StatHero").first();
        await sessions.release(lease);
        const { NativeSession } = await source("/apps/desktop/session.ts"),
          { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
          { rollingEncode } = await source("/packages/protocol/src/game-login.ts"),
          { decodeSystemNotice } = await source("/packages/protocol/src/system-notice.ts"),
          profile = await readBundledLoginProfile(clientRoot),
          packets: Buffer[] = [];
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
            if (packet[0] === 0xc1 && ([0x0d, 0x22].includes(packet[2]!) || (packet[2] === 0xf3 && packet[3] === 6)))
              packets.push(Buffer.from(packet));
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
            "world ready",
          );
          return client;
        }
        async function command(client: any, text: string) {
          packets.length = 0;
          client.send(rollingEncode(plain(text), profile.rolling));
          await until(() => packets.some((p) => p[2] === 0x0d), "stat notice missing");
          return Buffer.from(decodeSystemNotice(packets.find((p) => p[2] === 0x0d)!)!.textBytes).toString("ascii");
        }
        let client = await connect();
        assert.equal(await command(client, "/addstr 0"), "Usage: /addstr <points>.");
        assert.equal(f.addStatsAttempts.length, 0);
        const inputs = ["/addstr 2", "/addagi 1", "/addvit 3", "/addene 4"];
        for (const [i, input] of inputs.entries()) {
          assert.equal(await command(client, input), "Points added successfully, relog to refresh your stats.");
          assert.equal(client.snapshot().entry.money, 1000 - (i + 1) * 100);
          assert.ok(!packets.some((p) => p[2] === 0xf3), "Commands do not forge one-point button receipts");
        }
        assert.equal(f.addStatsAttempts.length, 5);
        assert.equal(f.addStatsAttempts[0]!.request, f.addStatsAttempts[1]!.request);
        assert.equal(client.snapshot().entry.points, 10, "Source MSG25 requires relog to refresh displayed points");
        assert.equal(await command(client, "/addstr 1"), "You do not have enough points.");
        assert.equal(client.snapshot().entry.money, 600);
        client.talkToVault(npc.id);
        await until(
          () =>
            client.snapshot().npcConversation?.items !== null && client.snapshot().warehouseLock?.authorized === true,
          "vault ready",
        );
        const attempts = f.addStatsAttempts.length;
        assert.equal(await command(client, "/addstr 1"), "Close your NPC window first.");
        assert.equal(f.addStatsAttempts.length, attempts);
        client.closeNpcConversation();
        assert.equal(await command(client, "/vault 2"), "You have opened vault number 2.");
        client.disconnect();
        await until(
          async () => (await f.db("MEMB_STAT").where("memb___id", "Audio").first()).ConnectStat === 0,
          "cleanup",
        );
        client = await connect();
        const entry = client.snapshot().entry;
        assert.deepEqual([entry.strength, entry.agility, entry.vitality, entry.energy], stats);
        assert.equal(entry.points, 0);
        assert.equal(entry.money, 600);
        assert.deepEqual([entry.life, entry.maxLife, entry.mana, entry.maxMana], vitals);
        const saved = await f.db("Character").where("Name", "StatHero").first();
        assert.deepEqual(saved.Inventory, before.Inventory);
        assert.deepEqual(saved.MagicList, before.MagicList);
        assert.equal((await f.db("warehouse").where("AccountID", "Audio").first()).MultiVault, 2);
      } finally {
        for (const client of clients) client.disconnect();
        await f.close();
      }
    },
  );
