import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { World } from "../src/world.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
function plain(text: string) {
  const packet = Buffer.alloc(14 + text.length);
  packet.set([0xc1, packet.length, 0]);
  packet.write("Imposter", 3, "ascii");
  packet.write(text, 13, "ascii");
  return packet;
}
async function withHero(
  classCode: number,
  hero: object,
  steps: (c: { notice: (t: string) => Promise<string>; db: any }) => Promise<void>,
) {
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
    client.createCharacter("EvoHero", 0);
    await until(() => client.snapshot().characters.length === 1, "create ready");
    await f
      .db("Character")
      .where("Name", "EvoHero")
      .update({ MapNumber: 0, MapPosX: 130, MapPosY: 130, Class: classCode, ...hero });
    client.chooseCharacter(0);
    await until(() => client.snapshot().phase === "selected", "entry ready");
    await steps({
      db: f.db,
      notice: async (text) => {
        packets.length = 0;
        client.send(rollingEncode(plain(text), profile.rolling));
        await until(() => packets.some((p) => p[0] === 0xc1 && p[2] === 0x0d), "notice missing");
        return Buffer.from(
          decodeSystemNotice(packets.find((p) => p[0] === 0xc1 && p[2] === 0x0d)!)!.textBytes,
        ).toString("ascii");
      },
    });
  } finally {
    for (const c of clients) c.disconnect?.();
    await f.close();
  }
}
test("/evo changes the class to its second form for the fee and leaves the world", { timeout: 40000 }, async () => {
  await withHero(0, { cLevel: 100, Money: 500000 }, async ({ notice, db }) => {
    assert.equal(await notice("/evo x"), "Usage: /evo.");
    assert.equal(await notice("/evo"), "You must be at least level 150 to use the evo command.");
    await db("Character").where("Name", "EvoHero").update({ cLevel: 150, Money: 99999 });
  });
  await withHero(0, { cLevel: 150, Money: 99999 }, async ({ notice, db }) => {
    assert.equal(await notice("/evo"), "You need 100000 zen to use the evo command.");
    assert.equal((await db("Character").where("Name", "EvoHero").first()).Class, 0);
  });
  await withHero(0, { cLevel: 150, Money: 500000 }, async ({ notice, db }) => {
    assert.equal(await notice("/evo"), "Quest completed.");
    const row = await db("Character").where("Name", "EvoHero").first();
    assert.equal(row.Class, 1, "Dark Wizard became Soul Master");
    assert.equal(row.Money, 400000);
  });
});
test("/evo refuses an evolved class and a Magic Gladiator", { timeout: 40000 }, async () => {
  await withHero(0, { cLevel: 150, Money: 500000, Class: 1 }, async ({ notice, db }) => {
    assert.equal(await notice("/evo"), "You have already completed the quest.");
    assert.equal((await db("Character").where("Name", "EvoHero").first()).Money, 500000);
  });
  await withHero(48, { cLevel: 150, Money: 500000 }, async ({ notice }) => {
    assert.equal(await notice("/evo"), "Magic Gladiators dont have a quest.");
  });
});
