import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { World } from "../src/world.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { readFixedCommand } from "../src/fixed-command.ts";
import { readTimeCommandSettings } from "../src/time-command.ts";
import { buyVipMessages, vipActive, vipDate } from "../src/vip-command.ts";
import { readMessagesSync } from "../src/config/messages.ts";
import { readVipSettings } from "../../dataserver/src/config/vip.ts";
import { readGameplaySettings } from "../src/config/gameplay.ts";
import { monsterExperienceOf, monsterExperience, partyExperience } from "../src/monster-experience.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
function plain(text: string) {
  const packet = Buffer.alloc(14 + text.length);
  packet.set([0xc1, packet.length, 0]);
  packet.write("Imposter", 3, "ascii");
  packet.write(text, 13, "ascii");
  return packet;
}
test("VIP settings, dates, texts and the experience bonus keep their rules", () => {
  assert.deepEqual(readVipSettings({}), {
    enabled: true,
    minLevel: 50,
    zen: 50000000,
    durationDays: 7,
    bonusExp: 100,
    requiredCredits: 0,
    minResets: 0,
    minGrandResets: 0,
  });
  assert.throws(() => readVipSettings({ MU_VIP_TYPE: "1" }), /MU_VIP_TYPE/, "per-account VIP is refused");
  for (const [k, v] of [
    ["DURATION_DAYS", "0"],
    ["DURATION_DAYS", "3651"],
    ["MIN_LEVEL", "401"],
    ["ENABLED", "2"],
    ["ZEN", "2000000001"],
  ])
    assert.throws(() => readVipSettings({ [`MU_VIP_${k}`]: v }), new RegExp(`MU_VIP_${k}`));
  assert.equal(readGameplaySettings({}).vipBonusExperience, 100);
  assert.equal(
    readGameplaySettings({ MU_VIP_ENABLED: "0" }).vipBonusExperience,
    0,
    "a disabled VIP system gives no bonus",
  );
  assert.equal(readGameplaySettings({ MU_VIP_BONUS_EXP: "50" }).vipBonusExperience, 50);
  assert.equal(readTimeCommandSettings({ MU_TIME_COMMAND_ONLY_FOR_VIPS: "1" }).onlyForVips, true);
  assert.equal(readFixedCommand({ MU_X_ONLY_FOR_VIPS: "1" }, "MU_X", { minLevel: 1, price: 0 }).onlyForVips, true);
  assert.equal(vipDate(1798761600 + 3600 * 5 + 60 * 7), "01.01.2027 05:07");
  assert.ok(vipActive(Math.trunc(Date.now() / 1000) + 100));
  assert.ok(!vipActive(Math.trunc(Date.now() / 1000) - 1));
  assert.ok(!vipActive(0) && !vipActive(undefined));
  const messages = readMessagesSync();
  assert.deepEqual(
    buyVipMessages({ ok: true, reason: "bought", limit: null, vipUntil: 1798761600 }, messages, 100, 7),
    ["You have successfully purchased vip status for 7 days.", "Bonus exp: +100x", "Expiration date: 01.01.2027 00:00"],
  );
  assert.equal(
    buyVipMessages({ ok: true, reason: "bought", limit: null, vipUntil: 1798761600 }, messages, 0, 1)[0],
    "You have successfully purchased vip status for 1 day.",
  );
  assert.deepEqual(
    buyVipMessages({ ok: false, reason: "already", limit: 1798761600, vipUntil: 1798761600 }, messages, 0, 7),
    ["You are already a vip member.", "Your vip status expires on 01.01.2027 00:00."],
  );
  assert.equal(
    buyVipMessages({ ok: false, reason: "money", limit: 5, vipUntil: 0 }, messages, 0, 7)[0],
    "You need 5 zen to use the buyvip command.",
  );
  // experience: the bonus is added to the rate, the plain value stays available for the money
  const draws = () => 0;
  const parts = monsterExperienceOf(100, 60, 0, 1000, 1000, 400, draws, 100);
  assert.equal(parts.base, monsterExperience(100, 60, 0, 1000, 1000, 400, draws));
  assert.equal(parts.experience, monsterExperience(100, 60, 0, 1000, 1000, 500, draws));
  assert.equal(monsterExperienceOf(100, 60, 0, 1000, 1000, 400, draws, 0).experience, parts.base);
  const m = (level: number) => ({ level, heroClass: 0, map: 0 });
  const plainParty = partyExperience([m(100), m(100)], 100, 100, 400, draws),
    vipParty = partyExperience([m(100), m(100)], 100, 100, 400, draws, undefined, [500, 400]);
  assert.equal(vipParty.money, plainParty.money, "the party money keeps the plain rate");
  assert.equal(vipParty.experiences[1], plainParty.experiences[1]);
  assert.equal(vipParty.experiences[0], partyExperience([m(100), m(100)], 100, 100, 500, draws).experiences[0]);
  assert.throws(() => partyExperience([m(1), m(1)], 1, 1, 1, draws, undefined, [1]), /Unsupported/);
});
test(
  "a native /buyvip charges once, sets the VIP, shows the bonus; OnlyForVIPs commands open for the new VIP",
  { timeout: 40000 },
  async () => {
    const terrain = new Map([0].map((map) => [map, Buffer.alloc(65536)])),
      world = new World(terrain, undefined, undefined, readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" })),
      f = await worldFixture({
        world,
        vipSettings: readVipSettings({ MU_VIP_ZEN: "1000", MU_VIP_MIN_LEVEL: "20", MU_VIP_DURATION_DAYS: "3" }),
        gameOptions: {
          vipSettings: { durationDays: 3 },
          onlineCommand: {
            ...readFixedCommand({ MU_O_ONLY_FOR_VIPS: "1" }, "MU_O", { minLevel: 1, price: 0 }),
            minResets: 0,
            requiredCredits: 0,
          },
        },
      }),
      clients: any[] = [];
    try {
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        { rollingEncode } = await source("/packages/protocol/src/game-login.ts"),
        { decodeSystemNotice } = await source("/packages/protocol/src/system-notice.ts"),
        profile = await readBundledLoginProfile(clientRoot),
        packets: Buffer[] = [],
        client = new NativeSession(
          { host: "127.0.0.1", port: f.csPort },
          profile,
          () => {},
          (name: string) => Buffer.from(name, "ascii"),
          undefined,
          undefined,
          terrain.get(0),
        ),
        receive = client.receive.bind(client),
        row = () => f.db("Character").where("Name", "VipHero").first();
      clients.push(client);
      client.receive = (packet: Uint8Array, sequence: number | null) => {
        packets.push(Buffer.from(packet));
        receive(packet, sequence);
      };
      await client.refresh();
      await client.chooseServer(0);
      await until(() => client.snapshot().phase === "login", "login ready");
      client.login("Audio", "TestPass");
      await until(() => client.snapshot().phase === "characters", "roster ready");
      client.createCharacter("VipHero", 0);
      await until(() => client.snapshot().characters.length === 1, "create ready");
      await f
        .db("Character")
        .where("Name", "VipHero")
        .update({ cLevel: 10, Money: 1500, MapNumber: 0, MapPosX: 130, MapPosY: 130 });
      client.chooseCharacter(0);
      await until(() => client.snapshot().phase === "selected", "entry ready");
      const notices = async (text: string, count = 1) => {
        packets.length = 0;
        client.send(rollingEncode(plain(text), profile.rolling));
        await until(() => packets.filter((p) => p[0] === 0xc1 && p[2] === 0x0d).length >= count, "notice missing");
        return packets
          .filter((p) => p[2] === 0x0d)
          .map((p) => Buffer.from(decodeSystemNotice(p)!.textBytes).toString("ascii"));
      };
      assert.deepEqual(await notices("/buyvip now"), ["Usage: /buyvip."]);
      assert.deepEqual(await notices("/online"), ["This command can only be used by VIP players."]);
      assert.deepEqual(await notices("/buyvip"), ["You must be at least level 20 to use the buyvip command."]);
      await f.db("Character").where("Name", "VipHero").update({ cLevel: 30, Money: 500 });
      const actor = [...world.actors.values()].find((a) => a.hero.Name === "VipHero")!;
      actor.hero.Money = 500;
      assert.deepEqual(await notices("/buyvip"), ["You need 1000 zen to use the buyvip command."]);
      await f.db("Character").where("Name", "VipHero").update({ Money: 1500 });
      actor.hero.Money = 1500;
      const bought = await notices("/buyvip", 3);
      assert.equal(bought[0], "You have successfully purchased vip status for 3 days.");
      assert.equal(bought[1], "Bonus exp: +100x");
      assert.match(bought[2]!, /^Expiration date: \d\d\.\d\d\.\d{4} \d\d:\d\d$/);
      const stored = await row();
      assert.equal(stored.Money, 500, "the zen is debited once");
      assert.equal(stored.IsVip, 1);
      const days = (stored.VipExpirationTime - Date.now() / 1000) / 86400;
      assert.ok(days > 2.99 && days <= 3.001, `three days ahead (${days})`);
      assert.ok(vipActive(actor.vipUntil), "the live actor follows");
      const again = await notices("/buyvip", 2);
      assert.equal(again[0], "You are already a vip member.");
      assert.match(again[1]!, /^Your vip status expires on \d\d\.\d\d\.\d{4} \d\d:\d\d\.$/);
      assert.equal((await row()).Money, 500, "an active VIP pays nothing more");
      assert.deepEqual(
        await notices("/online"),
        ["Currently there are 1 online players and 0 Game Masters."],
        "the VIP passes OnlyForVIPs",
      );
    } finally {
      for (const c of clients) c.disconnect?.();
      await f.close();
    }
  },
);
test("/charinfo lines follow their switches", async () => {
  const { readCharInfoSettings, charInfoLines } = await import("../src/charinfo-command.ts");
  const messages = readMessagesSync(),
    who = { resets: 3, grandResets: 1, marryName: "Wifey", vipUntil: 1798761600 };
  const now = Date.UTC(2026, 11, 1);
  assert.deepEqual(charInfoLines(readCharInfoSettings({}), messages, who, now), [
    "Resets: 3",
    "Grand Resets: 1",
    "Married to: Wifey",
    "VIP status expires on: 01.01.2027 00:00",
  ]);
  assert.deepEqual(
    charInfoLines(
      readCharInfoSettings({ MU_CHARINFO_COMMAND_SHOW_RESETS: "0", MU_CHARINFO_COMMAND_SHOW_GRAND_RESETS: "0" }),
      messages,
      { ...who, marryName: "", vipUntil: 0 },
      now,
    ),
    ["Married to: Not married", "VIP Status: Not a vip"],
  );
  assert.throws(() => readCharInfoSettings({ MU_CHARINFO_COMMAND_ENABLED: "2" }), /MU_CHARINFO_COMMAND_ENABLED/);
});
test("/charinfo lines follow their switches", async () => {
  const { readCharInfoSettings, charInfoLines } = await import("../src/charinfo-command.ts");
  const messages = readMessagesSync(),
    who = { resets: 3, grandResets: 1, marryName: "Wifey", vipUntil: 1798761600 };
  const now = Date.UTC(2026, 11, 1);
  assert.deepEqual(charInfoLines(readCharInfoSettings({}), messages, who, now), [
    "Resets: 3",
    "Grand Resets: 1",
    "Married to: Wifey",
    "VIP status expires on: 01.01.2027 00:00",
  ]);
  assert.deepEqual(
    charInfoLines(
      readCharInfoSettings({ MU_CHARINFO_COMMAND_SHOW_RESETS: "0", MU_CHARINFO_COMMAND_SHOW_GRAND_RESETS: "0" }),
      messages,
      { ...who, marryName: "", vipUntil: 0 },
      now,
    ),
    ["Married to: Not married", "VIP Status: Not a vip"],
  );
  assert.throws(() => readCharInfoSettings({ MU_CHARINFO_COMMAND_ENABLED: "2" }), /MU_CHARINFO_COMMAND_ENABLED/);
});
