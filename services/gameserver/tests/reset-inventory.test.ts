import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
import { readResetRuleTables, parseResetRules } from "../../dataserver/src/config/reset-rules.ts";
import { characterTemplate } from "../../dataserver/src/character-template.ts";
import { Characters } from "../../dataserver/src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { validateResetReply } from "../src/reset-command.ts";
function plain(text: string) {
  const packet = Buffer.alloc(14 + text.length);
  packet.set([0xc1, packet.length, 0]);
  packet.write("OtherHero", 3, "ascii");
  packet.write(text, 13, "ascii");
  return packet;
}
for (const [grand, mode] of [
  [false, 1],
  [true, 2],
] as const)
  test(
    `native ${grand ? "grandreset" : "reset"} clears inventory mode${mode} once and reenters with exact item bytes`,
    { timeout: 20000 },
    async () => {
      const original = await readResetRuleTables("config/commands"),
        reset = JSON.parse(JSON.stringify(original.reset)),
        gr = JSON.parse(JSON.stringify(original.grandReset));
      reset[0].normal.clearInventory = mode;
      reset[0].vip.clearInventory = mode;
      reset[0].clearPlayerKills = 1;
      gr[0].normal.clearInventory = mode;
      gr[0].vip.clearInventory = mode;
      gr[0].clearPlayerKills = 1;
      // Price/points stay within the default native limits, while the hero has51 resets.
      const f = await worldFixture({
        resetRules: { reset: parseResetRules(reset), grandReset: parseResetRules(gr, true) },
        dropFirstResetReply: !grand,
        dropFirstGrandResetReply: grand,
      });
      let client: any;
      try {
        const store = new Characters(f.db),
          owner = randomUUID(),
          connection = randomUUID(),
          sessions = new Sessions(f.db, f.secret),
          login = await sessions.login({
            account: "Audio",
            password: "TestPass",
            owner,
            connection,
            ip: "127.0.0.1",
            server: "PkSetup",
          });
        if (login.result !== 1) throw Error("login failed");
        const lease = { account: login.account, owner, connection, token: login.token };
        await store.create({ ...lease, name: "PkHero", classCode: 16 });
        await f
          .db("Character")
          .where("Name", "PkHero")
          .update({ cLevel: 350, Resets: 51, GrandResets: 2, Money: 5000000, PkLevel: 6, PkCount: 4, PkTime: 12345 });
        const seeded = await f.db("Character").first(),
          bytes = Buffer.from(seeded.Inventory),
          extra = Buffer.from(bytes.subarray(0, 10)),
          serial = (await f.db.raw('SELECT public."WZ_GetItemSerial"() AS serial')).rows[0].serial;
        extra.writeUInt32BE(serial, 3);
        extra.copy(bytes, 120);
        await f.db("Character").where("Name", "PkHero").update({ Inventory: bytes });
        const expected = Buffer.from(bytes);
        expected.fill(255, 0, mode === 1 ? 120 : 760);
        await sessions.release(lease);
        const { NativeSession } = await source("/apps/desktop/session.ts"),
          { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
          { rollingEncode } = await source("/packages/protocol/src/game-login.ts"),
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
          packets.push(Buffer.from(packet));
          receive(packet, sequence);
        };
        await client.refresh();
        await client.chooseServer(0);
        await until(() => client.snapshot().phase === "login", "login ready");
        client.login("Audio", "TestPass");
        await until(() => client.snapshot().phase === "characters", "roster ready");
        client.chooseCharacter(0);
        await until(() => client.snapshot().phase === "selected", "entry ready");
        assert.equal(client.snapshot().entry.pkLevel, 6);
        packets.length = 0;
        client.send(rollingEncode(plain(grand ? "/grandreset" : "/reset"), profile.rolling));
        await until(() => client.snapshot().phase === "characters", "reset roster missing");
        const attempts = grand ? f.grandResetAttempts : f.resetAttempts;
        assert.equal(attempts.length, 2);
        assert.equal(attempts[0]!.request, attempts[1]!.request);
        assert.equal(packets.find((p) => p[2] === 0xf1 && p[3] === 2)!.toString("hex"), "c105f10201");
        client.chooseCharacter(0);
        await until(() => client.snapshot().phase === "selected", "reentry ready");
        assert.equal(client.snapshot().entry.pkLevel, 3);
        assert.equal(client.snapshot().inventory.length, mode === 1 ? 1 : 0);
        if (mode === 1) assert.equal(client.snapshot().inventory[0].slot, 12);
        const entry = packets.find((p) => p[2] === 0xf3 && p[3] === 3)!;
        assert.equal(entry[44], 3, "existing F3/03 offset44 carries neutral PK");
        const saved = await f.db("Character").first();
        assert.deepEqual([saved.PkLevel, saved.PkCount, saved.PkTime], [3, 0, 0]);
        assert.deepEqual(saved.Inventory, expected);
        assert.equal(saved.Resets, grand ? 1 : 52);
        assert.equal(saved.GrandResets, grand ? 3 : 2);
        assert.equal((await f.db("MEMB_CREDITS").first()).credits, grand ? 1000 : 20);
      } finally {
        client?.disconnect();
        await f.close();
      }
    },
  );
