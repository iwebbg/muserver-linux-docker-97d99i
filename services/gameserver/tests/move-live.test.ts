import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { World } from "../src/world.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { readMoveSystem } from "../src/config/move-system.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
function plain(text: string) {
  const packet = Buffer.alloc(14 + text.length);
  packet.set([0xc1, packet.length, 0]);
  packet.write("Imposter", 3, "ascii");
  packet.write(text, 13, "ascii");
  return packet;
}
test(
  "a native /move <name> checks the gates, debits the price durably and warps to a cell of the destination",
  { timeout: 40000 },
  async () => {
    const terrain = new Map([0, 3, 6].map((map) => [map, Buffer.alloc(65536)])),
      world = new World(terrain, undefined, undefined, readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" })),
      f = await worldFixture({ world, moveSystem: await readMoveSystem() }),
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
        row = () => f.db("Character").where("Name", "MoveHero").first();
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
      client.createCharacter("MoveHero", 0);
      await until(() => client.snapshot().characters.length === 1, "create ready");
      await f
        .db("Character")
        .where("Name", "MoveHero")
        .update({ cLevel: 60, Money: 5000, MapNumber: 0, MapPosX: 130, MapPosY: 130 });
      client.chooseCharacter(0);
      await until(() => client.snapshot().phase === "selected", "entry ready");
      const notice = async (text: string) => {
        packets.length = 0;
        client.send(rollingEncode(plain(text), profile.rolling));
        await until(() => packets.some((p) => p[0] === 0xc1 && p[2] === 0x0d), "notice missing");
        return Buffer.from(decodeSystemNotice(packets.find((p) => p[2] === 0x0d)!)!.textBytes).toString("ascii");
      };
      assert.equal(await notice("/move"), "Usage: /move <map name>.");
      assert.equal(await notice("/move nowhere"), "Usage: /move <map name>.");
      assert.equal(await notice("/move stadium"), "You must be at least level 200 to use the move command.");
      assert.equal((await row()).Money, 5000, "a refusal debits nothing");
      assert.equal((await row()).MapNumber, 0);
      const murderer = [...world.actors.values()].find((a) => a.hero.Name === "MoveHero")!;
      murderer.hero.PkLevel = 6;
      assert.equal(await notice("/move noria"), "Killers are not allowed to move.");
      assert.equal((await row()).Money, 5000, "a killer pays nothing");
      murderer.hero.PkLevel = 3;
      packets.length = 0;
      client.send(rollingEncode(plain("/move noria"), profile.rolling));
      await until(() => packets.some((p) => p[2] === 0x1c), "warp reply missing");
      const reply = packets.find((p) => p[2] === 0x1c)!;
      assert.deepEqual([reply[3], reply[4]], [1, 3], "the client is sent to Noria");
      assert.ok(reply[5]! >= 171 && reply[5]! <= 177 && reply[6]! >= 108 && reply[6]! <= 117, "inside the rectangle");
      await until(async () => (await row()).Money === 3000, "price debit missing");
      const actor = [...world.actors.values()].find((a) => a.hero.Name === "MoveHero")!;
      assert.deepEqual([actor.hero.MapNumber, actor.hero.MapPosX, actor.hero.MapPosY], [3, reply[5], reply[6]]);
      assert.equal(actor.hero.Money, 3000, "the live hero follows the debit");
    } finally {
      for (const c of clients) c.disconnect?.();
      await f.close();
    }
  },
);
test("AllowKillersToMove lets a murderer use /move and pays the price", { timeout: 40000 }, async () => {
  const terrain = new Map([0, 3, 6].map((map) => [map, Buffer.alloc(65536)])),
    world = new World(terrain, undefined, undefined, readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" })),
    f = await worldFixture({
      world,
      moveSystem: await readMoveSystem(),
      gameOptions: { allowKillers: { move: true, shops: false } },
    }),
    clients: any[] = [];
  try {
    const { NativeSession } = await source("/apps/desktop/session.ts"),
      { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
      { rollingEncode } = await source("/packages/protocol/src/game-login.ts"),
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
      receive = client.receive.bind(client);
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
    client.createCharacter("KillerMove", 0);
    await until(() => client.snapshot().characters.length === 1, "create ready");
    await f
      .db("Character")
      .where("Name", "KillerMove")
      .update({ cLevel: 60, Money: 5000, MapNumber: 0, MapPosX: 130, MapPosY: 130 });
    client.chooseCharacter(0);
    await until(() => client.snapshot().phase === "selected", "entry ready");
    [...world.actors.values()].find((a) => a.hero.Name === "KillerMove")!.hero.PkLevel = 6;
    packets.length = 0;
    client.send(rollingEncode(plain("/move noria"), profile.rolling));
    await until(() => packets.some((p) => p[2] === 0x1c), "warp reply missing");
    await until(async () => (await f.db("Character").where("Name", "KillerMove").first()).Money === 3000, "debit");
    assert.equal([...world.actors.values()].find((a) => a.hero.Name === "KillerMove")!.hero.MapNumber, 3);
  } finally {
    for (const c of clients) c.disconnect?.();
    await f.close();
  }
});
test(
  "/resetskills charges, restores the class skills and refuses when nothing was learned",
  { timeout: 40000 },
  async () => {
    const terrain = new Map([0].map((map) => [map, Buffer.alloc(65536)])),
      world = new World(terrain, undefined, undefined, readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" })),
      f = await worldFixture({ world }),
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
        row = () => f.db("Character").where("Name", "SkillReset").first();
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
      client.createCharacter("SkillReset", 0);
      await until(() => client.snapshot().characters.length === 1, "create ready");
      const magic = Buffer.from((await row()).MagicList);
      assert.equal(magic[0], 17, "a new Dark Wizard owns Energy Ball");
      const learned = Buffer.from(magic);
      learned.set([4, 0, 0], 3);
      await f.db("Character").where("Name", "SkillReset").update({ Money: 15000000, MagicList: learned });
      client.chooseCharacter(0);
      await until(() => client.snapshot().phase === "selected", "entry ready");
      const notice = async (text: string) => {
        packets.length = 0;
        client.send(rollingEncode(plain(text), profile.rolling));
        await until(() => packets.some((p) => p[0] === 0xc1 && p[2] === 0x0d), "notice missing");
        return Buffer.from(decodeSystemNotice(packets.find((p) => p[2] === 0x0d)!)!.textBytes).toString("ascii");
      };
      await f.db("Character").where("Name", "SkillReset").update({ Money: 5000000 });
      [...world.actors.values()].find((a) => a.hero.Name === "SkillReset")!.hero.Money = 5000000;
      assert.equal(await notice("/resetskills"), "You need 10000000 zen to reset your skills.");
      assert.deepEqual(Buffer.from((await row()).MagicList), learned, "a refusal changes nothing");
      const hero = [...world.actors.values()].find((a) => a.hero.Name === "SkillReset")!.hero;
      await f.db("Character").where("Name", "SkillReset").update({ Money: 15000000 });
      hero.Money = 15000000;
      assert.equal(await notice("/resetskills"), "Your skills has been successfully resetted.");
      assert.ok(
        packets.some((p) => p[0] === 0xc1 && p[2] === 0xf3 && p[3] === 0x11),
        "the skill list is sent again",
      );
      const after = await row();
      assert.deepEqual(Buffer.from(after.MagicList), magic);
      assert.equal(after.Money, 5000000);
      assert.equal(await notice("/resetskills"), "You don't have any skills.");
      assert.equal((await row()).Money, 5000000, "nothing is charged when there is nothing to reset");
    } finally {
      for (const c of clients) c.disconnect?.();
      await f.close();
    }
  },
);
