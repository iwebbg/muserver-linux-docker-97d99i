import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readCommandSyntax } from "../src/config/commands.ts";
import { statCommand } from "../src/stat-command.ts";
import { vaultCommand } from "../src/vault-command.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
import { Characters } from "../../dataserver/src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { readAddCommandSettings } from "../../dataserver/src/config/add-command.ts";
import { readVaultCommandSettings } from "../../dataserver/src/config/vault-command.ts";
function plain(text: string) {
  const packet = Buffer.alloc(14 + text.length);
  packet.set([0xc1, packet.length, 0]);
  packet.write("SpoofName", 3, "ascii");
  packet.write(text, 13, "ascii");
  return packet;
}
test("syntax fallback uses DarksTeam defaults; blanks/trailing source spaces work and invalid/colliding names fail", () => {
  const defaults = readCommandSyntax();
  assert.deepEqual(defaults, {
    vault: "/vault",
    add: ["/addstr", "/addagi", "/addvit", "/addene"],
    reset: "/reset",
    grandReset: "/grandreset",
    pkClear: "/pkclear",
    time: "/time",
    move: "/move",
    online: "/online",
    clearInventory: "/clearinventory",
    post: "/post",
    buy: "/buy",
    sell: "/sell",
    banPost: "/banpost",
    unbanPost: "/unbanpost",
    buyVip: "/buyvip",
    exit: "/exit",
    unbanChar: "/unbanchar",
    banChar: "/banchar",
    traceMarry: "/tracemarry",
    marryStatus: "/marrystatus",
    divorce: "/divorce",
    charInfo: "/charinfo",
    resetSkills: "/resetskills",
    drop: "/drop",
    reload: "/reload",
    evo: "/evo",
    setLevel: "/setlevel",
    setZen: "/setzen",
    moveAll: "/moveall",
    gmove: "/gmove",
    marry: "/marry",
    accept: "/accept",
  });
  assert.deepEqual(readCommandSyntax({ MU_VAULT_COMMAND_SYNTAX: "", MU_ADD_STR_SYNTAX: "   " }), defaults);
  assert.equal(readCommandSyntax({ MU_ADD_STR_SYNTAX: "/strength " }).add[0], "/strength");
  for (const name of ["vault", "/bad name", "/bad\n", "/" + "a".repeat(25), "/bad;"])
    assert.throws(() => readCommandSyntax({ MU_VAULT_COMMAND_SYNTAX: name }));
  assert.throws(() => readCommandSyntax({ MU_VAULT_COMMAND_SYNTAX: "/RESET" }), /Duplicate/);
  const custom = readCommandSyntax({ MU_VAULT_COMMAND_SYNTAX: "/bank", MU_ADD_STR_SYNTAX: "/str" });
  assert.deepEqual(vaultCommand(plain("/bank 2"), custom.vault), { kind: "select", bank: 2 });
  assert.equal(vaultCommand(plain("/vault 2"), custom.vault).kind, "unsupported");
  assert.deepEqual(statCommand("/str 2", custom.add), { kind: "add", stat: 0, amount: 2 });
  assert.equal(statCommand("/addstr 2", custom.add).kind, "unsupported");
});
test(
  "custom command names and grouped Enable gates are active over the real TCP route",
  { timeout: 20000 },
  async () => {
    const syntax = readCommandSyntax({
        MU_VAULT_COMMAND_SYNTAX: "/bank",
        MU_ADD_STR_SYNTAX: "/str",
        MU_ADD_AGI_SYNTAX: "/agi",
        MU_ADD_VIT_SYNTAX: "/vit",
        MU_ADD_ENE_SYNTAX: "/ene",
      }),
      f = await worldFixture({
        commandSyntax: syntax,
        addCommandSettings: readAddCommandSettings({ MU_ADD_COMMAND_ENABLED: "0" }),
        vaultCommandSettings: readVaultCommandSettings({ MU_VAULT_COMMAND_ENABLED: "0" }),
      });
    let client: any;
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
          server: "Syntax",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "SyntaxHero", classCode: 0 });
      await sessions.release(lease);
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        { rollingEncode } = await source("/packages/protocol/src/game-login.ts"),
        { decodeSystemNotice } = await source("/packages/protocol/src/system-notice.ts"),
        profile = await readBundledLoginProfile(clientRoot),
        notices: string[] = [];
      client = new NativeSession(
        { host: "127.0.0.1", port: f.csPort },
        profile,
        () => {},
        (name: string) => Buffer.from(name, "ascii"),
      );
      const receive = client.receive.bind(client);
      client.receive = (packet: Uint8Array, sequence: number | null) => {
        if (packet[0] === 0xc1 && packet[2] === 0x0d)
          notices.push(Buffer.from(decodeSystemNotice(packet)!.textBytes).toString("ascii"));
        receive(packet, sequence);
      };
      await client.refresh();
      await client.chooseServer(0);
      await until(() => client.snapshot().phase === "login", "login ready");
      client.login("Audio", "TestPass");
      await until(() => client.snapshot().phase === "characters", "roster ready");
      client.chooseCharacter(0);
      await until(() => client.snapshot().phase === "selected", "entry ready");
      const command = async (text: string) => {
        notices.length = 0;
        client.send(rollingEncode(plain(text), profile.rolling));
        await until(() => notices.length === 1, "notice missing");
        return notices[0];
      };
      assert.equal(await command("/bank"), "Usage: /bank <number>.");
      assert.equal(await command("/vault 2"), "Unsupported chat command.");
      assert.equal(await command("/bank 2"), "Vault command is currently disabled.");
      for (const name of syntax.add) {
        assert.equal(await command(name), `Usage: ${name} <points>.`);
        assert.equal(await command(name + " 1"), "Add command is currently disabled.");
      }
      assert.equal((await f.db("Character").where("Name", "SyntaxHero").first()).LevelUpPoint, 0);
      assert.equal((await f.db("warehouse")).length, 0);
    } finally {
      client?.disconnect();
      await f.close();
    }
  },
);
