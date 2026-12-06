import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { World } from "../src/world.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { parseGmSystem } from "../src/config/gm-system.ts";
import { broadcastPacket, broadcastTextLimit, readBroadcastCommand } from "../src/post-command.ts";
import { readMessagesSync } from "../src/config/messages.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
function plain(text: string) {
  const packet = Buffer.alloc(14 + text.length);
  packet.set([0xc1, packet.length, 0]);
  packet.write("Imposter", 3, "ascii");
  packet.write(text, 13, "ascii");
  return packet;
}
const permissions = Object.fromEntries(
  ["moveall", "gg", "drop", "banpost", "unbanpost", "banchar", "unbanchar", "reload", "setlevel", "setzen"].map((k) => [
    k,
    1,
  ]),
);
test("post lines are built per colour and settings are validated", () => {
  assert.equal(broadcastPacket(0, "Poster", "hi")[2], 2, "private: whisper packet");
  assert.equal(broadcastPacket(1, "Poster", "hi").toString("ascii", 13, 16), "~hi");
  assert.equal(broadcastPacket(2, "Poster", "hi").toString("ascii", 13, 16), "@hi");
  const blue = broadcastPacket(3, "Poster", "hi");
  assert.deepEqual([blue[2], blue[3]], [0x0d, 1]);
  assert.equal(blue.toString("ascii", 4, blue.length - 1), "Poster: hi");
  assert.equal(broadcastTextLimit(1), 58);
  assert.equal(broadcastTextLimit(0), 59);
  const d = { minLevel: 50, price: 100000, color: 0 as const };
  assert.deepEqual(readBroadcastCommand({}, "MU_P", d, true), {
    enabled: true,
    minLevel: 50,
    price: 100000,
    onlyForGm: false,
    onlyForVips: false,
    minResets: 0,
    requiredCredits: 0,
    color: 0,
    delay: 0,
  });
  assert.equal(readBroadcastCommand({ MU_P_DELAY: "30", MU_P_COLOR: "3" }, "MU_P", d, true).delay, 30);
  assert.equal(readBroadcastCommand({ MU_P_DELAY: "30" }, "MU_P", d, false).delay, 0, "buy/sell have no delay");
  for (const [k, v] of [
    ["COLOR", "4"],
    ["DELAY", "3601"],
    ["DELAY", "-1"],
    ["COLOR", "x"],
  ])
    assert.throws(() => readBroadcastCommand({ [`MU_P_${k}`]: v }, "MU_P", d, true), new RegExp(`MU_P_${k}`));
  assert.equal(readMessagesSync().text(10, 5), "You can post again in 5 seconds.");
});
test(
  "a native /post charges once, posts to everyone, honours the delay and BanPost; Game Masters ban and unban",
  { timeout: 40000 },
  async () => {
    const terrain = new Map([0].map((map) => [map, Buffer.alloc(65536)])),
      world = new World(terrain, undefined, undefined, readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" })),
      f = await worldFixture({
        world,
        gameOptions: {
          gameMasters: parseGmSystem({
            enabled: 1,
            gameMasters: [{ name: "PostHero", expireDay: 1, expireMonth: 1, expireYear: 2100, ...permissions }],
          }),
          buyCommand: readBroadcastCommand({}, "MU_B", { minLevel: 50, price: 300, color: 2 }, false),
          sellCommand: readBroadcastCommand({}, "MU_S", { minLevel: 50, price: 300, color: 1 }, false),
          postCommand: readBroadcastCommand({ MU_P_DELAY: "1" }, "MU_P", { minLevel: 50, price: 500, color: 0 }, true),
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
        row = (name = "PostHero") => f.db("Character").where("Name", name).first();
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
      client.createCharacter("PostHero", 0);
      await until(() => client.snapshot().characters.length === 1, "create ready");
      client.createCharacter("PostTarget", 0);
      await until(() => client.snapshot().characters.length === 2, "second create ready");
      await f
        .db("Character")
        .where("Name", "PostHero")
        .update({ cLevel: 60, Money: 2000, MapNumber: 0, MapPosX: 130, MapPosY: 130 });
      client.chooseCharacter(0);
      await until(() => client.snapshot().phase === "selected", "entry ready");
      const notice = async (text: string) => {
        packets.length = 0;
        client.send(rollingEncode(plain(text), profile.rolling));
        await until(() => packets.some((p) => p[0] === 0xc1 && p[2] === 0x0d), "notice missing");
        return Buffer.from(decodeSystemNotice(packets.find((p) => p[2] === 0x0d)!)!.textBytes).toString("ascii");
      };
      const heroName = [...world.actors.values()][0]!.hero.Name;
      assert.equal(heroName, "PostHero", "chose the first character");
      assert.equal(await notice("/post"), "Usage: /post <message>.");
      assert.equal(await notice("/banpost"), "Usage: /banpost <player name>.");
      assert.equal(await notice("/banpost Nobody"), "No such character.");
      assert.equal(await notice("/banpost PostTarget"), "PostTarget's post has been banned.");
      assert.equal((await row("PostTarget")).BanPost, 1);
      packets.length = 0;
      client.send(rollingEncode(plain("/post hello all"), profile.rolling));
      await until(() => packets.some((p) => p[0] === 0xc1 && p[2] === 0x02), "post line missing");
      const line = packets.find((p) => p[2] === 0x02)!;
      assert.equal(line.toString("ascii", 3, 11), "PostHero");
      assert.equal(line.toString("ascii", 13, line.indexOf(0, 13)), "hello all");
      assert.equal((await row()).Money, 1500, "one debit");
      assert.equal(await notice("/post again"), "You can post again in 1 second.");
      assert.equal((await row()).Money, 1500, "a delayed post debits nothing");
      await new Promise((resolve) => setTimeout(resolve, 1100));
      assert.equal(await notice("/banpost PostHero"), "PostHero's post has been banned.");
      assert.equal(await notice("/post banned now"), "Your post chatting is banned.");
      assert.equal((await row()).Money, 1500, "a banned post debits nothing");
      assert.equal(await notice("/unbanpost PostHero"), "PostHero post has been unbanned.");
      assert.equal((await row()).BanPost, 0);
      // /buy and /sell: the same charge without the delay and ban rules
      assert.equal(await notice("/buy"), "Usage: /buy <message>.");
      packets.length = 0;
      client.send(rollingEncode(plain("/buy jewel of bless"), profile.rolling));
      await until(() => packets.some((p) => p[0] === 0xc1 && p[2] === 0x00 && p[13] === 0x40), "buy line missing");
      const buyLine = packets.find((p) => p[2] === 0x00 && p[13] === 0x40)!;
      assert.equal(buyLine.toString("ascii", 14, buyLine.indexOf(0, 14)), "jewel of bless");
      assert.equal((await row()).Money, 1200, "one buy debit");
      await f.db("Character").where("Name", "PostHero").update({ BanPost: 1 });
      client.send(rollingEncode(plain("/buy again"), profile.rolling));
      await until(async () => (await row()).Money === 900, "second buy debit missing (BanPost and delay do not apply)");
      await f.db("Character").where("Name", "PostHero").update({ cLevel: 10, BanPost: 0 });
      assert.equal(await notice("/post low level"), "You must be at least level 50 to use the post command.");
      assert.equal(await notice("/sell low level"), "You must be at least level 50 to use the sell command.");
    } finally {
      for (const c of clients) c.disconnect?.();
      await f.close();
    }
  },
);
