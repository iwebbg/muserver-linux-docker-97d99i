import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { World } from "../src/world.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { parseGmSystem } from "../src/config/gm-system.ts";
import { readFixedCommand } from "../src/fixed-command.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
function plain(text: string) {
  const packet = Buffer.alloc(14 + text.length);
  packet.set([0xc1, packet.length, 0]);
  packet.write("Imposter", 3, "ascii");
  packet.write(text, 13, "ascii");
  return packet;
}
const gm = (name: string, expireYear: number) => ({
  name,
  expireDay: 1,
  expireMonth: 1,
  expireYear,
  ...Object.fromEntries(
    ["moveall", "gg", "drop", "banpost", "unbanpost", "banchar", "unbanchar", "reload", "setlevel", "setzen"].map(
      (k) => [k, 1],
    ),
  ),
});
test("GMSystem rows are validated and expire", () => {
  const table = parseGmSystem({ enabled: 1, gameMasters: [gm("OnlineHero", 2100), gm("Old", 2001)] });
  assert.ok(table.isGameMaster("onlinehero"));
  assert.ok(table.can("OnlineHero", "banpost"));
  assert.ok(!table.isGameMaster("Old"), "expired");
  assert.ok(!table.isGameMaster("nobody"));
  assert.ok(!parseGmSystem({ enabled: 0, gameMasters: [gm("OnlineHero", 2100)] }).isGameMaster("OnlineHero"));
  for (const bad of [
    { enabled: 2, gameMasters: [] },
    { enabled: 1 },
    { enabled: 1, gameMasters: [{ ...gm("a", 2100), gg: 2 }] },
    { enabled: 1, gameMasters: [gm("a", 2100), gm("A", 2100)] },
    { enabled: 1, gameMasters: [{ ...gm("bad name", 2100) }] },
    { enabled: 1, gameMasters: [{ ...gm("a", 2100), expireMonth: 13 }] },
  ])
    assert.throws(() => parseGmSystem(bad));
});
test("fixed command settings are validated", () => {
  const d = { minLevel: 1, price: 100000 };
  assert.deepEqual(readFixedCommand({}, "MU_X", d), {
    enabled: true,
    minLevel: 1,
    price: 100000,
    onlyForGm: false,
    onlyForVips: false,
    minResets: 0,
    requiredCredits: 0,
  });
  assert.equal(readFixedCommand({ MU_X_ENABLED: "0", MU_X_PRICE: "5" }, "MU_X", d).price, 5);
  for (const [k, v] of [
    ["ENABLED", "2"],
    ["MIN_LEVEL", "0"],
    ["MIN_LEVEL", "401"],
    ["PRICE", "-1"],
    ["PRICE", "2000000001"],
    ["ONLY_FOR_GM", "x"],
    ["MIN_RESETS", "1.5"],
  ])
    assert.throws(() => readFixedCommand({ [`MU_X_${k}`]: v }, "MU_X", d), new RegExp(`MU_X_${k}`));
});
test(
  "a native /online charges once, answers with player and Game Master counts and refuses by level, GM-only and zen",
  { timeout: 40000 },
  async () => {
    const terrain = new Map([0].map((map) => [map, Buffer.alloc(65536)])),
      world = new World(terrain, undefined, undefined, readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" })),
      settings = (extra: object = {}) => ({
        ...readFixedCommand({}, "MU_ONLINE_COMMAND", { minLevel: 5, price: 1000 }),
        ...extra,
      }),
      f = await worldFixture({
        world,
        gameOptions: {
          clearInventoryCommand: readFixedCommand({}, "MU_CLEAR_INVENTORY_COMMAND", {
            minLevel: 5,
            price: 400,
            minResets: 1,
          }),
          gameMasters: parseGmSystem({ enabled: 1, gameMasters: [gm("OnlineHero", 2100)] }),
          onlineCommand: settings(),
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
        row = () => f.db("Character").where("Name", "OnlineHero").first();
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
      client.createCharacter("OnlineHero", 0);
      await until(() => client.snapshot().characters.length === 1, "create ready");
      await f
        .db("Character")
        .where("Name", "OnlineHero")
        .update({ cLevel: 3, Money: 1500, MapNumber: 0, MapPosX: 130, MapPosY: 130 });
      client.chooseCharacter(0);
      await until(() => client.snapshot().phase === "selected", "entry ready");
      const notice = async (text: string) => {
        packets.length = 0;
        client.send(rollingEncode(plain(text), profile.rolling));
        await until(() => packets.some((p) => p[0] === 0xc1 && p[2] === 0x0d), "notice missing");
        return Buffer.from(decodeSystemNotice(packets.find((p) => p[2] === 0x0d)!)!.textBytes).toString("ascii");
      };
      assert.equal(await notice("/online now"), "Usage: /online.");
      assert.equal(await notice("/online"), "You must be at least level 5 to use the online command.");
      assert.equal((await row()).Money, 1500, "a refusal debits nothing");
      await f.db("Character").where("Name", "OnlineHero").update({ cLevel: 10, Money: 500 });
      // the DataServer row is only read at the next charge; the live hero copy is checked against the reply
      const actor = [...world.actors.values()].find((a) => a.hero.Name === "OnlineHero")!;
      actor.hero.Money = 500;
      assert.equal(await notice("/online"), "You need 1000 zen to use the online command.");
      await f.db("Character").where("Name", "OnlineHero").update({ Money: 2500 });
      actor.hero.Money = 2500;
      assert.equal(await notice("/online"), "Currently there are 0 online players and 1 Game Masters.");
      assert.equal((await row()).Money, 1500, "the price is debited once");
      assert.equal(actor.hero.Money, 1500);
      // /clearinventory: the same charge, then the bag is emptied and the worn items stay
      const full = Buffer.from(actor.hero.Inventory, "hex");
      full.set([128, 2, 20, 0, 0, 0, 0, 128, 17, 29], 70); // worn wings
      full.set([128, 2, 20, 0, 0, 0, 0, 128, 17, 29], 120); // bag slot 12
      await f.db("Character").where("Name", "OnlineHero").update({ Inventory: full });
      actor.hero.Inventory = full.toString("hex");
      assert.equal(await notice("/clearinventory x"), "Usage: /clearinventory.");
      assert.equal(
        await notice("/clearinventory"),
        "You must have at least 1 resets to use the clearinventory command.",
      );
      assert.equal(Buffer.from(actor.hero.Inventory, "hex")[120], 128, "a refusal keeps the bag");
      await f.db("Character").where("Name", "OnlineHero").update({ Resets: 1 });
      assert.equal(await notice("/clearinventory"), "Inventory cleared.");
      assert.equal((await row()).Money, 1100, "the price is debited");
      const after = Buffer.from((await row()).Inventory);
      assert.deepEqual(
        [...after.subarray(120)].every((b) => b === 255),
        true,
        "bag emptied durably",
      );
      assert.deepEqual([...after.subarray(70, 80)], [128, 2, 20, 0, 0, 0, 0, 128, 17, 29], "worn wings stay");
      assert.equal(actor.hero.Inventory, after.toString("hex"), "the live hero follows");
      assert.ok(
        packets.some((p) => p[0] === 0xc2 && p[3] === 0xf3 && p[4] === 0x10),
        "the inventory list is resent",
      );
    } finally {
      for (const c of clients) c.disconnect?.();
      await f.close();
    }
  },
);
