import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
import { readResetRuleTables } from "../../dataserver/src/config/reset-rules.ts";
import { Characters } from "../../dataserver/src/characters.ts";
import { characterTemplate } from "../../dataserver/src/character-template.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { readCommandSyntax } from "../src/config/commands.ts";
import { resetCommand, validateResetReply } from "../src/reset-command.ts";
function plain(text: string) {
  const packet = Buffer.alloc(14 + text.length);
  packet.set([0xc1, packet.length, 0]);
  packet.write("OtherHero", 3, "ascii");
  packet.write(text, 13, "ascii");
  return packet;
}
test("grandreset syntax takes no arguments and snapshot validation rejects denial mutations, overflow and healing", () => {
  assert.equal(resetCommand("/grandreset", "/grandreset"), "reset");
  for (const text of ["/grandreset 1", "/grandreset ", "/grandreset extra"])
    assert.equal(resetCommand(text, "/grandreset"), "usage");
  assert.equal(resetCommand("/rebirth", "/rebirth"), "reset");
  assert.equal(resetCommand("/reset", "/rebirth"), "unsupported");
  const base = characterTemplate(0)!,
    hero = {
      ...base,
      Name: "ResetHero",
      cLevel: 300,
      LevelUpPoint: 50,
      Money: 5000000,
      Experience: 12345,
      Quest: "ff".repeat(50),
      Inventory: base.Inventory.toString("hex"),
      MagicList: base.MagicList.toString("hex"),
      inventoryClear: 0,
      PkLevel: 3,
      PkCount: 0,
      PkTime: null,
      CtlCode: 0,
      DbVersion: 1,
      MapDir: 0,
    },
    reply = {
      ...hero,
      ok: true,
      reason: "grand_reset",
      revision: 1,
      Resets: 0,
      GrandResets: 1,
      credits: 20,
      cLevel: 1,
      Experience: 0,
      Money: 0,
      LevelUpPoint: 1000,
    };
  validateResetReply(hero, reply, 0, true);
  assert.throws(() => validateResetReply(hero, reply, 0));
  assert.throws(() => validateResetReply(hero, { ...reply, reason: "reset" }, 0, true));
  for (const patch of [
    { Life: 61 },
    { GrandResets: 0 },
    { LevelUpPoint: 65536 },
    { cLevel: 300 },
    { Experience: 1 },
    { revision: 0 },
    { Inventory: "ff" },
    { Money: 5000001 },
  ])
    assert.throws(() => validateResetReply(hero, { ...reply, ...patch }, 0, true));
  const denied = { ...hero, ok: false, reason: "level", revision: 0, Resets: 0, GrandResets: 0, credits: 0 };
  validateResetReply(hero, denied, 0, true);
  assert.throws(() => validateResetReply(hero, { ...denied, Money: 1 }, 0, true));
});
for (const Class of [0, 32])
  test(
    `NativeSession class${Class} grandresets once after lost HTTP response and returns through real character selection`,
    { timeout: 25000 },
    async () => {
      const f = await worldFixture({
        resetRules: await readResetRuleTables("config/commands"),
        dropFirstGrandResetReply: true,
        resetCommandSettings: { enabled: false },
        commandSyntax: readCommandSyntax({ MU_GRAND_RESET_COMMAND_SYNTAX: "/rebirth" }),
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
            server: "ResetSetup",
          });
        if (login.result !== 1) throw Error("login failed");
        const lease = { account: login.account, owner, connection, token: login.token };
        await store.create({ ...lease, name: "ResetHero", classCode: Class });
        const npc = [...f.world.merchants.values()].find(
          (m) => m.definition === 240 && m.map === 0 && m.x === 147 && m.y === 145,
        )!;
        await f
          .db("Character")
          .where("Name", "ResetHero")
          .update({
            cLevel: 350,
            Resets: Class === 0 ? 51 : 55,
            GrandResets: 2,
            Experience: 12345,
            LevelUpPoint: 50,
            Money: 5000000,
            Strength: 100,
            Dexterity: 100,
            Vitality: 100,
            Energy: 100,
            MapNumber: 0,
            MapPosX: npc.x,
            MapPosY: npc.y - 1,
          });
        const before = await f.db("Character").where("Name", "ResetHero").first();
        await sessions.release(lease);
        const { NativeSession } = await source("/apps/desktop/session.ts"),
          { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
          { rollingEncode } = await source("/packages/protocol/src/game-login.ts"),
          { decodeSystemNotice } = await source("/packages/protocol/src/system-notice.ts"),
          profile = await readBundledLoginProfile(clientRoot),
          packets: Buffer[] = [];
        client = new NativeSession(
          { host: "127.0.0.1", port: f.csPort },
          profile,
          () => {},
          (name: string) => Buffer.from(name, "ascii"),
        );
        const receive = client.receive.bind(client);
        client.receive = (packet: Uint8Array, sequence: number | null) => {
          if (packet[0] === 0xc1 && [0x0d, 0x22, 0xf1].includes(packet[2]!)) packets.push(Buffer.from(packet));
          receive(packet, sequence);
        };
        await client.refresh();
        await client.chooseServer(0);
        await until(() => client.snapshot().phase === "login", "login ready");
        client.login("Audio", "TestPass");
        await until(() => client.snapshot().phase === "characters", "roster ready");
        client.chooseCharacter(0);
        await until(() => client.snapshot().phase === "selected", "entry ready");
        async function command(text: string) {
          packets.length = 0;
          client.send(rollingEncode(plain(text), profile.rolling));
          await until(() => packets.some((p) => p[2] === 0x0d), "reset notice missing");
          return Buffer.from(decodeSystemNotice(packets.find((p) => p[2] === 0x0d)!)!.textBytes).toString("ascii");
        }
        assert.equal(await command("/rebirth 1"), "Usage: /rebirth.");
        assert.equal(await command("/grandreset"), "Unsupported chat command.");
        assert.equal(f.grandResetAttempts.length, 0);
        client.talkToVault(npc.id);
        await until(() => client.snapshot().warehouseLock?.authorized === true, "vault ready");
        assert.equal(await command("/rebirth"), "Close your NPC window first.");
        assert.equal(f.grandResetAttempts.length, 0);
        client.closeNpcConversation();
        assert.equal(await command("/rebirth"), "You have successfully completed a grand reset.");
        await until(() => client.snapshot().phase === "characters", "reset must return to actual roster");
        assert.equal(f.grandResetAttempts.length, 2);
        assert.equal(f.grandResetAttempts[0]!.request, f.grandResetAttempts[1]!.request);
        assert.equal(f.grandResetAttempts[0]!.revision, f.grandResetAttempts[1]!.revision);
        const close = packets.find((p) => p[2] === 0xf1 && p[3] === 2)!;
        assert.equal(close.toString("hex"), "c105f10201");
        assert.ok(packets.findIndex((p) => p[2] === 0x22) < packets.findIndex((p) => p[2] === 0x0d));
        assert.ok(packets.findIndex((p) => p[2] === 0x0d) < packets.indexOf(close));
        assert.equal(
          (await f.db("MEMB_STAT").where("memb___id", "Audio").first()).ConnectStat,
          1,
          "same authenticated session remains online",
        );
        assert.equal(
          (await f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first())
            .character_name,
          null,
        );
        assert.equal(client.snapshot().characters[0].level, 1);
        client.chooseCharacter(0);
        await until(() => client.snapshot().phase === "selected", "reset hero reentry");
        const entry = client.snapshot().entry,
          base = characterTemplate(Class)!;
        assert.equal(entry.experience, 0);
        assert.equal(entry.points, 0);
        assert.equal(entry.money, 0);
        assert.deepEqual(
          [entry.strength, entry.agility, entry.vitality, entry.energy],
          [base.Strength, base.Dexterity, base.Vitality, base.Energy],
        );
        assert.equal(entry.maxLife, base.MaxLife);
        assert.equal(entry.maxMana, base.MaxMana);
        assert.equal(await command("/rebirth"), "You do not have enough resets for a grand reset.");
        assert.equal(client.snapshot().phase, "selected");
        const saved = await f.db("Character").where("Name", "ResetHero").first();
        assert.equal(saved.Resets, Class === 0 ? 1 : 5);
        assert.equal(saved.Experience, 0);
        assert.equal(saved.GrandResets, 3);
        assert.deepEqual(saved.Inventory, before.Inventory);
        assert.deepEqual(saved.MagicList, before.MagicList);
        assert.deepEqual(saved.Quest, before.Quest);
        assert.deepEqual(
          [saved.MapNumber, saved.MapPosX, saved.MapPosY],
          [before.MapNumber, before.MapPosX, before.MapPosY],
        );
        assert.equal((await f.db("MEMB_CREDITS").where("memb___id", "Audio").first()).credits, 1000);
      } finally {
        client?.disconnect();
        await f.close();
      }
    },
  );
