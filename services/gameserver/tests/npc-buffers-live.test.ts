import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { World } from "../src/world.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { parseNpcBuffers } from "../src/config/npc-buffers.ts";
import { bufferMerchants } from "../src/merchants.ts";
import { elfBuffValue } from "../src/pve-combat.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
const row = (change: object) => ({
  npc: 249,
  type: 2,
  map: 0,
  x: 132,
  y: 130,
  direction: 1,
  price: 100000,
  vipOnly: 0,
  minLevel: 0,
  maxLevel: 0,
  minResets: 0,
  maxResets: 0,
  minGrandResets: 0,
  maxGrandResets: 0,
  message: "",
  ...change,
});
/** Runs one native client next to the given buffer NPCs; `steps` talks to them through real encrypted C3/30 packets. */
async function withBuffers(
  rows: object[],
  hero: object,
  steps: (c: {
    f: any;
    world: World;
    talk: (index: number) => Promise<string[]>;
    money: () => Promise<number>;
    actor: () => any;
  }) => Promise<void>,
) {
  const terrain = new Map([0].map((map) => [map, Buffer.alloc(65536)])),
    world = new World(terrain, undefined, undefined, readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" })),
    f = await worldFixture({ world }),
    clients: any[] = [];
  try {
    const npcs = bufferMerchants(parseNpcBuffers({ rows }), [...world.merchants.values()]);
    for (const npc of npcs) world.merchants.set(npc.id, npc);
    const { NativeSession } = await source("/apps/desktop/session.ts"),
      { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
      { npcTalkRequest } = await source("/packages/protocol/src/npc-talk.ts"),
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
    client.createCharacter("BuffHero", 0);
    await until(() => client.snapshot().characters.length === 1, "create ready");
    await f
      .db("Character")
      .where("Name", "BuffHero")
      .update({ MapNumber: 0, MapPosX: 134, MapPosY: 131, ...hero });
    client.chooseCharacter(0);
    await until(() => client.snapshot().phase === "selected", "entry ready");
    const actor = () => [...world.actors.values()].find((a) => a.hero.Name === "BuffHero");
    await steps({
      f,
      world,
      actor,
      money: async () => (await f.db("Character").where("Name", "BuffHero").first()).Money,
      talk: async (index) => {
        packets.length = 0;
        client.send(npcTalkRequest(npcs[index]!.id, client.outgoingSequence, profile));
        client.outgoingSequence = (client.outgoingSequence + 1) & 255;
        await new Promise((r) => setTimeout(r, 400));
        return packets
          .filter((p) => p[0] === 0xc1 && p[2] === 0x0d)
          .map((p) => Buffer.from(decodeSystemNotice(p)!.textBytes).toString("ascii"));
      },
    });
  } finally {
    for (const c of clients) c.disconnect?.();
    await f.close();
  }
}
test(
  "a buffer NPC refuses unmet conditions without charging, then Mana Shield is paid, applied and not charged twice",
  {
    timeout: 40000,
  },
  async () => {
    await withBuffers(
      [
        row({ x: 132, minLevel: 100 }),
        row({ x: 133, vipOnly: 1 }),
        row({ x: 134 }),
        row({ x: 135, maxLevel: 50 }),
        row({ x: 136, minGrandResets: 2 }),
      ],
      { cLevel: 60, Money: 150000, Energy: 200 },
      async ({ talk, money, actor, world }) => {
        assert.deepEqual(await talk(0), ["You must be at least level 100 to use this npc."]);
        assert.deepEqual(await talk(1), ["Only VIP players can use this NPC buffer."]);
        assert.deepEqual(await talk(3), ["You cant use this npc after level 50."]);
        assert.deepEqual(await talk(4), ["You must have at least 2 grand reset(s)."]);
        assert.equal(await money(), 150000, "a refusal debits nothing");
        assert.equal(world.combat.npcBufferActive(actor(), 2), false);
        assert.deepEqual(await talk(2), ["You have been blessed with Mana Shield."]);
        assert.equal(await money(), 50000);
        assert.equal(actor().hero.Money, 50000);
        assert.equal(world.combat.npcBufferActive(actor(), 2), true);
        assert.deepEqual(await talk(2), ["You are already buffed with Mana Shield."]);
        assert.equal(await money(), 50000, "an active buff is not charged again");
      },
    );
  },
);
test("a buffer NPC refuses a poor player with the price and leaves the Zen alone", { timeout: 40000 }, async () => {
  await withBuffers([row({})], { cLevel: 60, Money: 99999 }, async ({ talk, money, world, actor }) => {
    assert.deepEqual(await talk(0), ["You need 100000 zen to use this npc."]);
    assert.equal(await money(), 99999);
    assert.equal(world.combat.npcBufferActive(actor(), 2), false);
  });
});
test("the Elf orb NPCs charge once and apply the skill 27/28 value for 60 seconds", { timeout: 40000 }, async () => {
  await withBuffers(
    [row({ type: 3, x: 132, price: 1000 }), row({ type: 4, x: 133, price: 2000 })],
    { cLevel: 60, Money: 10000, Energy: 80 },
    async ({ talk, money, world, actor }) => {
      assert.deepEqual(await talk(0), ["You have been blessed with Greater Defense."]);
      assert.deepEqual(await talk(0), ["You are already buffed with Greater Defense."]);
      assert.deepEqual(await talk(1), ["You have been blessed with Greater Damage."]);
      assert.equal(await money(), 7000);
      const buffs = (world.combat as any).buffs.get(actor()) as Map<number, { value: number; until: number }>;
      const hero = actor().hero;
      // Defense: raw 2 + 80/8 = 12; Damage: raw 3 + 80/7 = 14.43; Wizard loses and Knight gains 10%.
      assert.equal(buffs.get(27)!.value, elfBuffValue(27, 0, 80, hero.Class));
      assert.equal(buffs.get(28)!.value, elfBuffValue(28, 0, 80, hero.Class));
      assert.equal(elfBuffValue(27, 0, 80, 0), 10);
      assert.equal(elfBuffValue(28, 0, 80, 16), 15);
      assert.equal(elfBuffValue(27, 0, 80, 32), 12);
      assert.ok(buffs.get(27)!.until - world.combat["clock"]() <= 60000);
    },
  );
});
