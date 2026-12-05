import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { pkLevelPacket, validatePkClearReply } from "../src/pk-clear.ts";
import { readCommandSyntax } from "../src/config/commands.ts";
import { characterTemplate } from "../../dataserver/src/character-template.ts";
import { Characters } from "../../dataserver/src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
function plain(text: string) {
  const p = Buffer.alloc(14 + text.length);
  p.set([0xc1, p.length, 0]);
  p.write("OtherHero", 3, "ascii");
  p.write(text, 13, "ascii");
  return p;
}
test("PK wire vector and reply invariants preserve source layout and reject malformed changes", () => {
  assert.equal(pkLevelPacket(4800, 3).toString("hex"), "c107f30812c003");
  for (const [id, level] of [
    [-1, 3],
    [65536, 3],
    [1, 7],
  ])
    assert.throws(() => pkLevelPacket(id!, level!));
  const base = characterTemplate(0)!,
    hero = {
      ...base,
      Name: "PkHero",
      cLevel: 100,
      Experience: 0,
      Money: 100000,
      LevelUpPoint: 0,
      PkLevel: 6,
      CtlCode: 0,
      DbVersion: 1,
      MapDir: 0,
      Quest: "ff".repeat(50),
      MagicList: base.MagicList.toString("hex"),
      Inventory: base.Inventory.toString("hex"),
    },
    result = {
      ok: true,
      reason: "cleared",
      Money: 0,
      PkLevel: 3,
      PkCount: 0,
      PkTime: 0,
      Inventory: hero.Inventory,
      revision: 1,
    };
  validatePkClearReply(hero, result, 0);
  for (const patch of [{ Money: 100001 }, { Inventory: "ff" }, { PkLevel: 4 }, { PkCount: 1 }, { revision: 0 }])
    assert.throws(() => validatePkClearReply(hero, { ...result, ...patch }, 0));
  assert.throws(() => validatePkClearReply(hero, { ...result, ok: false, reason: "money", revision: 0 }, 0));
  assert.equal(readCommandSyntax({ MU_PK_CLEAR_COMMAND_SYNTAX: "   " }).pkClear, "/pkclear");
  assert.throws(() => readCommandSyntax({ MU_PK_CLEAR_COMMAND_SYNTAX: "/RESET" }), /Duplicate/);
});
test("Compose forwards PK policy only to DataServer and syntax only to GameServer", () => {
  const values = {
      MU_PK_CLEAR_COMMAND_ENABLED: "0",
      MU_PK_CLEAR_COMMAND_MIN_LEVEL: "123",
      MU_PK_CLEAR_COMMAND_PRICE: "456",
      MU_PK_CLEAR_COMMAND_ZEN_FORMULA: "2",
      MU_PK_CLEAR_COMMAND_ONLY_GM: "1",
      MU_PK_CLEAR_COMMAND_ONLY_VIP: "1",
    },
    out = spawnSync(
      "docker",
      ["compose", "--env-file", "/dev/null", "--profile", "game", "config", "--format", "json"],
      {
        encoding: "utf8",
        timeout: 10000,
        env: {
          ...process.env,
          ...values,
          POSTGRES_PASSWORD: "pk-compose-test",
          MU_PK_CLEAR_COMMAND_SYNTAX: "/cleanpk",
        },
      },
    );
  assert.ifError(out.error);
  assert.equal(out.status, 0);
  const config = JSON.parse(out.stdout),
    data = config.services["data-server"],
    game = config.services["game-server"];
  for (const [key, value] of Object.entries(values)) {
    assert.equal(data.environment[key], value);
    assert.equal(game.environment[key], undefined);
  }
  assert.equal(game.environment.MU_PK_CLEAR_COMMAND_SYNTAX, "/cleanpk");
  assert.equal(data.environment.MU_PK_CLEAR_COMMAND_SYNTAX, undefined);
});
test(
  "native PK clear keeps the actor selected, sends F3/08 to visible peer, retries once and relogs durable PK",
  { timeout: 25000 },
  async () => {
    const f = await worldFixture({
        dropFirstPkClearReply: true,
        commandSyntax: readCommandSyntax({ MU_PK_CLEAR_COMMAND_SYNTAX: "/cleanpk" }),
      }),
      clients: any[] = [];
    try {
      const store = new Characters(f.db),
        sessions = new Sessions(f.db, f.secret);
      for (const [account, name, pk] of [
        ["Audio", "PkHero", 6],
        ["Other", "PeerHero", 3],
      ] as const) {
        const owner = randomUUID(),
          connection = randomUUID(),
          login = await sessions.login({
            account,
            password: "TestPass",
            owner,
            connection,
            ip: "127.0.0.1",
            server: "PkSetup",
          });
        if (login.result !== 1) throw Error("login failed");
        const lease = { account: login.account, owner, connection, token: login.token };
        await store.create({ ...lease, name, classCode: 0 });
        await f
          .db("Character")
          .where("Name", name)
          .update({
            cLevel: 100,
            Money: 100000,
            PkLevel: pk,
            PkCount: pk === 6 ? 4 : 0,
            PkTime: 12345,
            MapNumber: 0,
            MapPosX: 147,
            MapPosY: 144,
          });
        await sessions.release(lease);
      }
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        { rollingEncode } = await source("/packages/protocol/src/game-login.ts"),
        { decodeSystemNotice } = await source("/packages/protocol/src/system-notice.ts"),
        profile = await readBundledLoginProfile(clientRoot);
      async function connect(account: string) {
        const packets: Buffer[] = [],
          client = new NativeSession(
            { host: "127.0.0.1", port: f.csPort },
            profile,
            () => {},
            (name: string) => Buffer.from(name, "ascii"),
          );
        clients.push(client);
        const receive = client.receive.bind(client);
        client.receive = (packet: Uint8Array, seq: number | null) => {
          packets.push(Buffer.from(packet));
          receive(packet, seq);
        };
        await client.refresh();
        await client.chooseServer(0);
        await until(() => client.snapshot().phase === "login", "login ready");
        client.login(account, "TestPass");
        await until(() => client.snapshot().phase === "characters", "roster ready");
        client.chooseCharacter(0);
        await until(() => client.snapshot().phase === "selected", "entry ready");
        return { client, packets };
      }
      const owner = await connect("Audio"),
        peer = await connect("Other");
      await until(() => owner.client.snapshot().players?.length === 1, "peer visibility");
      const actor = [...f.world.actors.values()].find((a) => a.hero.Name === "PkHero")!,
        before = await f.db("Character").where("Name", "PkHero").first();
      async function command(text: string) {
        owner.packets.length = 0;
        owner.client.send(rollingEncode(plain(text), profile.rolling));
        await until(() => owner.packets.some((p) => p[2] === 0x0d), "notice missing");
        return Buffer.from(decodeSystemNotice(owner.packets.find((p) => p[2] === 0x0d)!)!.textBytes).toString("ascii");
      }
      assert.equal(await command("/cleanpk 1"), "Usage: /cleanpk.");
      assert.equal(f.pkClearAttempts.length, 0);
      peer.packets.length = 0;
      assert.equal(await command("/cleanpk"), "You have been successfully cleared.");
      await until(() => peer.packets.some((p) => p[2] === 0xf3 && p[3] === 8), "peer PK update missing");
      const expected = pkLevelPacket(actor.id, 3);
      assert.ok(owner.packets.some((p) => p.equals(expected)));
      assert.ok(peer.packets.some((p) => p.equals(expected)));
      assert.equal(peer.packets.filter((p) => p[2] === 0x22).length, 0);
      assert.equal(f.pkClearAttempts.length, 2);
      assert.equal(f.pkClearAttempts[0]!.request, f.pkClearAttempts[1]!.request);
      assert.equal(owner.client.snapshot().phase, "selected");
      assert.equal(actor.hero.PkLevel, 3);
      assert.equal(actor.hero.Money, 0);
      assert.equal(
        owner.client.snapshot().entry.pkLevel,
        6,
        "unfinished reference client keeps F3/08 opaque; no fabricated UI state",
      );
      assert.equal(owner.client.snapshot().entry.money, 0);
      assert.equal(await command("/cleanpk"), "You dont have any kills.");
      const npc = [...f.world.merchants.values()].find(
        (m) => m.definition === 240 && m.map === 0 && m.x === 147 && m.y === 145,
      )!;
      owner.client.talkToVault(npc.id);
      await until(
        () => owner.client.snapshot().warehouseLock?.authorized === true,
        "cleared server PK must permit vault access",
      );
      const attempts = f.pkClearAttempts.length;
      assert.equal(await command("/cleanpk"), "Close your NPC window first.");
      assert.equal(f.pkClearAttempts.length, attempts);
      owner.client.closeNpcConversation();
      await until(() => owner.client.snapshot().npcConversation == null, "warehouse close acknowledgement");
      owner.client.switchCharacter();
      await until(() => owner.client.snapshot().phase === "characters", "switch roster");
      owner.client.chooseCharacter(0);
      await until(() => owner.client.snapshot().phase === "selected", "reentry ready");
      assert.equal(owner.client.snapshot().entry.pkLevel, 3);
      const saved = await f.db("Character").where("Name", "PkHero").first();
      assert.deepEqual([saved.PkLevel, saved.PkCount, saved.PkTime], [3, 0, 0]);
      assert.equal(saved.Money, 0);
      assert.deepEqual(saved.Inventory, before.Inventory);
      assert.equal(saved.cLevel, before.cLevel);
      assert.equal(saved.Resets, before.Resets);
    } finally {
      for (const client of clients) client.disconnect();
      await f.close();
    }
  },
);
