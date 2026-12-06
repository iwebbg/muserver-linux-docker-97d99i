import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { World } from "../src/world.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { parseGmSystem } from "../src/config/gm-system.ts";
import { parseGmove, parseMoveAll } from "../src/gm-move.ts";
import { hasHeartOfLove, marryRefusal, readMarrySettings, type MarryParty } from "../src/marry-command.ts";
import { readEntryNotices } from "../src/entry-notices.ts";
import { readExitSettings } from "../src/exit-command.ts";
import { readMessagesSync } from "../src/config/messages.ts";
import { readCommandSyntax } from "../src/config/commands.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
function plain(text: string) {
  const packet = Buffer.alloc(14 + text.length);
  packet.set([0xc1, packet.length, 0]);
  packet.write("Imposter", 3, "ascii");
  packet.write(text, 13, "ascii");
  return packet;
}
const heart = [203, 24, 1, 0, 0, 0x44, 0x55, 128, 17, 29];
test("marry rules, Heart of Love detection, settings and the GM move operands", () => {
  const s = readMarrySettings({}),
    m = readMessagesSync(),
    party = (extra: Partial<MarryParty>): MarryParty => ({
      name: "A",
      heroClass: 16,
      level: 120,
      money: 20000,
      map: 2,
      x: 209,
      y: 16,
      married: false,
      heart: true,
      ...extra,
    }),
    wife = party({ name: "B", heroClass: 32, x: 210 });
  assert.deepEqual(
    [s.enabled, s.minLevel, s.price, s.map, s.husbandX, s.husbandY, s.wifeX, s.wifeY, s.requireHeart],
    [true, 100, 10000, 2, 209, 16, 210, 16, true],
  );
  assert.throws(() => readMarrySettings({ MU_MARRY_COMMAND_MIN_LEVEL: "401" }), /MU_MARRY_COMMAND_MIN_LEVEL/);
  assert.equal(marryRefusal(party({}), wife, s, m), null);
  assert.equal(marryRefusal(wife, party({}), s, m), null, "either side may propose");
  const refusal = (self: Partial<MarryParty>, mate: Partial<MarryParty> = {}) =>
    marryRefusal(party(self), { ...wife, ...mate }, s, m);
  assert.equal(refusal({ level: 99 }), "The required level is 100");
  assert.equal(refusal({ money: 9999 }), "You need 10000 zen to marry.");
  assert.equal(refusal({ married: true }), "You are already married.");
  assert.equal(refusal({}, { married: true }), "This player is already married.");
  assert.equal(marryRefusal(party({}), party({ name: "C" }), s, m), "Homo-sexual weddings are not allowed.");
  assert.equal(refusal({ heart: false }), "You need a Heart of Love.");
  assert.equal(refusal({}, { heart: false }), "Your wife doesnt have Heart of Love.");
  assert.equal(marryRefusal(wife, party({ heart: false }), s, m), "Your husband doesnt have Heart of Love.");
  assert.equal(refusal({}, { money: 1 }), "Your wife doesnt have enough money.");
  assert.equal(refusal({}, { level: 1 }), "Your wife doesnt have the required level.");
  assert.equal(refusal({ x: 5 }), "You must be at coordinates 209/16");
  assert.equal(refusal({}, { y: 17 }), "Your wife is not in the right coordinates 210/16");
  assert.equal(marryRefusal(party({}), wife, { ...s, requireHeart: false }, m) ?? "", "");
  assert.ok(
    hasHeartOfLove(Buffer.concat([Buffer.alloc(120, 255), Buffer.from(heart), Buffer.alloc(630, 255)]).toString("hex")),
  );
  const wrong = [...heart];
  wrong[1] = 16;
  assert.ok(
    !hasHeartOfLove(
      Buffer.concat([Buffer.alloc(120, 255), Buffer.from(wrong), Buffer.alloc(630, 255)]).toString("hex"),
    ),
  );
  assert.ok(!hasHeartOfLove(Buffer.alloc(760, 255).toString("hex")));
  assert.deepEqual([readExitSettings({}).force, readExitSettings({ MU_EXIT_COMMAND_TYPE: "1" }).force], [false, true]);
  assert.throws(() => readExitSettings({ MU_EXIT_COMMAND_ENABLED: "2" }), /MU_EXIT_COMMAND_ENABLED/);
  assert.equal(readEntryNotices({}).connectNotice, "");
  assert.throws(() => readEntryNotices({ MU_CONNECT_NOTICE: "bad\u00e9" }), /MU_CONNECT_NOTICE/);
  assert.throws(() => readEntryNotices({ MU_GM_NOTICE_ENABLED: "2" }), /MU_GM_NOTICE_ENABLED/);
  assert.deepEqual(parseGmove("Bob 2 10 20"), { name: "Bob", map: 2, x: 10, y: 20 });
  assert.equal(parseGmove("Bob 2 10"), null);
  assert.equal(parseGmove("Bob 2 10 256"), null);
  assert.equal(parseGmove("Bob a 1 2"), null);
  assert.deepEqual(parseMoveAll("2 10 20"), { map: 2, x: 10, y: 20 });
  assert.equal(parseMoveAll("2 10"), null);
  assert.equal(parseMoveAll(""), null);
  assert.equal(readCommandSyntax({}).accept, "/accept");
  assert.throws(() => readCommandSyntax({ MU_GMOVE_COMMAND_SYNTAX: "/marry" }), /Duplicate/);
});
test(
  "two players marry with /marry and /accept (paid, durable, announced); a Game Master moves players with /gmove and /moveall",
  { timeout: 60000 },
  async () => {
    const terrain = new Map([0, 2].map((map) => [map, Buffer.alloc(65536)])),
      world = new World(terrain, undefined, undefined, readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" })),
      f = await worldFixture({
        world,
        gameOptions: {
          entryNotices: readEntryNotices({ MU_CONNECT_NOTICE: "Welcome here", MU_VIP_ENABLED: "1" }),
          exitCommand: readExitSettings({ MU_EXIT_COMMAND_TYPE: "1" }),
          gameMasters: parseGmSystem({
            enabled: 1,
            gameMasters: [
              {
                name: "MarryHusb",
                expireDay: 1,
                expireMonth: 1,
                expireYear: 2100,
                ...Object.fromEntries(
                  [
                    "moveall",
                    "gg",
                    "drop",
                    "banpost",
                    "unbanpost",
                    "banchar",
                    "unbanchar",
                    "reload",
                    "setlevel",
                    "setzen",
                  ].map((k) => [k, 1]),
                ),
              },
            ],
          }),
        },
      }),
      clients: any[] = [];
    try {
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        { rollingEncode } = await source("/packages/protocol/src/game-login.ts"),
        { decodeSystemNotice } = await source("/packages/protocol/src/system-notice.ts"),
        profile = await readBundledLoginProfile(clientRoot);
      const connect = async (account: string, name: string, classCode: number, row: Record<string, unknown>) => {
        const packets: Buffer[] = [],
          client = new NativeSession(
            { host: "127.0.0.1", port: f.csPort },
            profile,
            () => {},
            (n: string) => Buffer.from(n, "ascii"),
            undefined,
            undefined,
            terrain.get(0),
          ),
          receive = client.receive.bind(client);
        clients.push(client);
        client.receive = (packet: Uint8Array, sequence: number | null) => {
          packets.push(Buffer.from(packet));
          receive(packet, sequence);
        };
        await client.refresh();
        await client.chooseServer(0);
        await until(() => client.snapshot().phase === "login", "login ready");
        client.login(account, "TestPass");
        await until(() => client.snapshot().phase === "characters", "roster ready");
        client.createCharacter(name, classCode);
        await until(() => client.snapshot().characters.length === 1, "create ready");
        const inventory = Buffer.alloc(760, 255);
        Buffer.from(heart).copy(inventory, 120);
        inventory[126] = 0x55 + clients.length; // a distinct serial per character
        await f
          .db("Character")
          .where("Name", name)
          .update({ ...row, Inventory: inventory });
        client.chooseCharacter(0);
        await until(() => client.snapshot().phase === "selected", "entry ready");
        const texts = () =>
          packets
            .filter((p) => p[0] === 0xc1 && p[2] === 0x0d)
            .map((p) => Buffer.from(decodeSystemNotice(p)!.textBytes).toString("ascii"));
        return {
          client,
          packets,
          texts,
          say: async (text: string, count = 1) => {
            packets.length = 0;
            client.send(rollingEncode(plain(text), profile.rolling));
            await until(() => texts().length >= count, `notice missing after ${text}`);
            return texts();
          },
        };
      };
      const husband = await connect("Audio", "MarryHusb", 1, {
          cLevel: 120,
          Money: 30000,
          MapNumber: 2,
          MapPosX: 209,
          MapPosY: 16,
        }),
        wife = await connect("Other", "MarryWife", 2, {
          cLevel: 120,
          Money: 20000,
          MapNumber: 2,
          MapPosX: 210,
          MapPosY: 16,
        }),
        row = (name: string) => f.db("Character").where("Name", name).first();
      await until(
        () =>
          ["Welcome here", "[GM System] Your GM status expires on 1.1.2100.", "MarryHusb has logged in!"].every(
            (line) => husband.texts().includes(line),
          ),
        "entry notices",
      );
      assert.ok(husband.texts().includes("You are currently not a vip member."));
      assert.ok(husband.texts().includes("- Use /buyvip to buy a vip membership now!"));
      assert.ok(!wife.texts().includes("[GM System] Your GM status expires on 1.1.2100."));
      assert.deepEqual(await husband.say("/marry"), ["Usage: /marry <player name>."]);
      assert.deepEqual(await husband.say("/marry Nobody"), ["Nobody is offline or doesnt exist."]);
      assert.deepEqual(await husband.say("/marry MarryHusb"), ["Are you kidding me?"]);
      assert.deepEqual(await wife.say("/accept"), ["You dont have any requests."]);
      assert.deepEqual(await husband.say("/marry MarryWife", 2), [
        "Request was sent to your fiance.",
        "You have 10 seconds to answer.",
      ]);
      await until(() => wife.texts().length >= 2, "the invitation");
      assert.ok(wife.texts().includes("MarryHusb wants to marry with you."));
      wife.packets.length = 0;
      husband.packets.length = 0;
      wife.client.send(rollingEncode(plain("/accept"), profile.rolling));
      await until(
        () =>
          husband.texts().includes("Congratulations, you are now married!") &&
          wife.texts().includes("Congratulations, you are now married!") &&
          wife.texts().includes("Congratulations to the new couple: MarryHusb and MarryWife!"),
        "marriage announcement",
      );
      const [h, w] = [await row("MarryHusb"), await row("MarryWife")];
      assert.deepEqual([h.Money, h.IsMarried, h.MarryName], [20000, 1, "MarryWife"]);
      assert.deepEqual([w.Money, w.IsMarried, w.MarryName], [10000, 1, "MarryHusb"]);
      assert.deepEqual(await wife.say("/accept"), ["You dont have any requests."], "a request is used once");
      assert.deepEqual(await husband.say("/marry MarryWife"), ["You are already married."]);
      // the spouse's own later operation still works with the advanced fence
      assert.equal((await husband.say("/online")).length, 1);
      assert.deepEqual(await husband.say("/charinfo", 4), [
        "Resets: 0",
        "Grand Resets: 0",
        "Married to: MarryWife",
        "VIP Status: Not a vip",
      ]);
      assert.deepEqual(await husband.say("/marrystatus", 2), ["You are married to MarryWife", "Your wife is online."]);
      assert.deepEqual(await wife.say("/marrystatus", 2), ["You are married to MarryHusb", "Your husband is online."]);
      assert.deepEqual(await husband.say("/tracemarry"), ["You have been traced to your wife."]);
      assert.match((await husband.say("/tracemarry"))[0]!, /^You can trace again in [1-5] second\(s\)\.$/);
      assert.deepEqual(await wife.say("/divorce"), ["You have been successfully divorced."]);
      await until(() => husband.texts().includes("You are now divorced."), "the husband is told");
      const [dh, dw] = [await row("MarryHusb"), await row("MarryWife")];
      assert.deepEqual([dh.IsMarried, dh.MarryName, dw.IsMarried, dw.MarryName], [0, null, 0, null]);
      assert.deepEqual(await wife.say("/divorce"), ["You are not married."]);
      assert.deepEqual(await husband.say("/marrystatus"), ["You are not married."]);
      // Game Master moves
      assert.deepEqual(await wife.say("/moveall 0 100 100"), ["Only Game Masters can use the moveall command."]);
      assert.deepEqual(await husband.say("/gmove MarryWife 0 100"), ["Usage: /gmove <name> <map> <x> <y>."]);
      assert.deepEqual(await husband.say("/gmove Nobody 0 100 100"), ["Nobody is offline or doesnt exist."]);
      wife.packets.length = 0;
      assert.deepEqual(await husband.say("/gmove MarryWife 0 100 101"), ["Moved 1 player."]);
      await until(() => wife.packets.some((p) => p[2] === 0x1c), "warp packet");
      const warp = wife.packets.find((p) => p[2] === 0x1c)!;
      assert.deepEqual([warp[4], warp[5], warp[6]], [0, 100, 101]);
      const target = [...world.actors.values()].find((a) => a.hero.Name === "MarryWife")!;
      assert.deepEqual([target.hero.MapNumber, target.hero.MapPosX, target.hero.MapPosY], [0, 100, 101]);
      assert.deepEqual(await husband.say("/moveall 0 90 91"), ["Moved 1 player."]);
      assert.deepEqual([target.hero.MapPosX, target.hero.MapPosY], [90, 91]);
      // /banchar and /unbanchar
      assert.deepEqual(await wife.say("/banchar MarryHusb"), ["Only Game Masters can use banchar command."]);
      assert.deepEqual(await husband.say("/banchar"), ["Usage: /banchar <player name>."]);
      assert.deepEqual(await husband.say("/banchar MarryWife"), ["MarryWife has been banned."]);
      assert.equal((await row("MarryWife")).CtlCode & 1, 1);
      await until(
        () => ![...world.actors.values()].some((a) => a.hero.Name === "MarryWife"),
        "the banned player is disconnected",
      );
      assert.deepEqual(await husband.say("/unbanchar MarryWife"), ["MarryWife has been unbanned."]);
      assert.equal((await row("MarryWife")).CtlCode & 1, 0);
      assert.deepEqual(await husband.say("/banchar Nobody"), ["No such character."]);
      // /exit (type 1) closes the connection at once
      assert.deepEqual(await husband.say("/exit now"), ["Usage: /exit."]);
      husband.client.send(rollingEncode(plain("/exit"), profile.rolling));
      await until(
        () => ![...world.actors.values()].some((a) => a.hero.Name === "MarryHusb"),
        "the exiting player leaves",
      );
    } finally {
      for (const c of clients) c.disconnect?.();
      await f.close();
    }
  },
);
