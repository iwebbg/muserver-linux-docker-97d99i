import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { readAttackSpeedSettings } from "../src/config/attack-speed.ts";
import { World } from "../src/world.ts";
import { readSkillDefinitions } from "../src/skills/definitions.ts";
import { readItemDefinitions } from "../src/items/definitions.ts";
import { readMonsterResources, type Monster } from "../src/monsters.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
import { auditItemLocations } from "../../dataserver/src/items/audit.ts";
const items = await readItemDefinitions("config/items"),
  skills = await readSkillDefinitions(),
  resources = await readMonsterResources("config/monsters");
function fixture(settings = readAttackSpeedSettings(), hp = 5000) {
  let now = 10000;
  const terrain = Buffer.alloc(65536),
    world = new World(
      new Map([[0, terrain]]),
      () => now,
      undefined,
      readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }),
      undefined,
      items,
      undefined,
      () => 0,
      undefined,
      undefined,
      undefined,
      skills,
      settings,
    ),
    monster: Monster = {
      id: 512,
      definition: 0,
      attributes: {
        ...resources.definitions.get(0)!,
        level: 30,
        defense: 0,
        blocking: 0,
        magicDefense: 1000000,
        moveRange: 0,
        regenTime: 60,
      },
      spawn: { section: 0, definition: 0, map: 0, distance: 0, x: 183, y: 128, direction: 0 },
      map: 0,
      x: 183,
      y: 128,
      direction: 0,
      life: hp,
      maxLife: hp,
    };
  world.monsters.set(512, monster);
  return {
    world,
    monster,
    terrain,
    time: (value: number) => {
      now = value;
    },
  };
}
async function clientFactory(f: any, terrain: Buffer, clients: any[]) {
  const { NativeSession } = await source("/apps/desktop/session.ts"),
    { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
    { readSkillMetadata, readInventoryMetadata } = await source("/apps/desktop/inventory-assets.ts"),
    profile = await readBundledLoginProfile(clientRoot),
    costRows = await readSkillMetadata(join(clientRoot, "assets/client")),
    itemRows = await readInventoryMetadata(join(clientRoot, "assets/client")),
    costs = new Map(costRows.map((row: any) => [row.definition, row])),
    speed = new Map(itemRows.map((row: any) => [row.definition, row]));
  return async (create = false, all = false, staff = false, account = "Audio") => {
    const name = account === "Audio" ? "SpellHero" : "Observer";
    const c = new NativeSession(
      { host: "127.0.0.1", port: f.csPort },
      profile,
      () => {},
      (s: string) => Buffer.from(s, "ascii"),
      costs,
      speed,
      terrain,
    );
    clients.push(c);
    await c.refresh();
    await c.chooseServer(0);
    await until(() => c.snapshot().phase === "login", "login missing");
    c.login(account, "TestPass");
    await until(() => c.snapshot().phase === "characters", "roster missing");
    if (create) {
      c.createCharacter(name, 0);
      await until(() => c.snapshot().characters.length === 1, "create missing");
      const update: any = {};
      if (all) {
        const magic = Buffer.alloc(60, 255);
        [17, 4, 11, 2].forEach((id, slot) => magic.set([id, 0, 0], slot * 3));
        update.MagicList = magic;
      }
      if (staff) {
        const inventory = Buffer.alloc(760, 255);
        Buffer.from([160, 0, 10, 0, 10, 174, 97, 0, 17, 29]).copy(inventory);
        Object.assign(update, { Inventory: inventory, Strength: 30 });
      }
      if (Object.keys(update).length) await f.db("Character").where("Name", name).update(update);
    }
    c.chooseCharacter(0);
    await until(
      () =>
        c.snapshot().phase === "selected" &&
        c.snapshot().inventory !== null &&
        c.snapshot().creatures?.some((m: any) => m.id === 512) &&
        c.snapshot().speeds !== null,
      "entry missing",
    );
    return c;
  };
}
test(
  "native mixed attack/spell speed penalties reject before staff/MP costs, survive slow input and reset on reentry",
  { timeout: 30000 },
  async () => {
    const sim = fixture(readAttackSpeedSettings({ MU_IS_IGNORE_PACKET_HACK_DETECT: "1", MU_HACK_CHECK_COUNT: "0" })),
      f = await worldFixture({ world: sim.world, dropSpellCostReplies: 1 }),
      clients: any[] = [];
    try {
      const connect = await clientFactory(f, sim.terrain, clients),
        c = await connect(true, false, true),
        peer = await connect(true, false, false, "Other"),
        packets: Buffer[] = [],
        peerPackets: Buffer[] = [],
        recv = c.receive.bind(c),
        peerRecv = peer.receive.bind(peer),
        { normalAttackRequest } = await source("/packages/protocol/src/normal-attack.ts"),
        { energyBallRequest } = await source("/packages/protocol/src/skill-cast.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        profile = await readBundledLoginProfile(clientRoot);
      c.receive = (p: Uint8Array, seq: number | null) => {
        packets.push(Buffer.from(p));
        recv(p, seq);
      };
      peer.receive = (p: Uint8Array, seq: number | null) => {
        peerPackets.push(Buffer.from(p));
        peerRecv(p, seq);
      };
      // The real client encoder/transport emits both packet kinds; actor owner queues them serially.
      c.send(normalAttackRequest(512, 3, profile));
      await until(() => packets.some((p) => p[2] === 0x15), "physical hit missing");
      const before = await f.db("Character").where("Name", "SpellHero").first(),
        hp = sim.monster.life;
      const cast = () => {
        c.send(energyBallRequest(512, c.outgoingSequence, profile));
        c.outgoingSequence = (c.outgoingSequence + 1) & 255;
      };
      // Use observed server admission of a following peer action as a deterministic rejection barrier.
      const marker = async () => {
        peerPackets.length = 0;
        c.idleDirection(4);
        await until(() => peerPackets.some((p) => p[2] === 0x18), "selected queue marker missing");
      };
      sim.time(10001);
      cast();
      await marker();
      assert.equal(f.spellCostAttempts.length, 0);
      assert.equal(sim.monster.life, hp);
      assert.equal((await f.db("Character").where("Name", "SpellHero").first()).Mana, before.Mana);
      sim.time(20000);
      c.send(normalAttackRequest(512, 3, profile));
      await marker();
      sim.time(30000);
      cast();
      await marker();
      assert.equal(f.spellCostAttempts.length, 0, "slow inputs still drain outstanding penalty");
      assert.equal(sim.monster.life, hp);
      sim.time(40000);
      cast();
      await until(() => packets.some((p) => p[2] === 0x19), "accepted spell missing");
      assert.equal(f.spellCostAttempts.length, 2);
      assert.deepEqual(f.spellCostAttempts[0], f.spellCostAttempts[1]);
      assert.equal((await f.db("Character").where("Name", "SpellHero").first()).Mana, before.Mana - 1);
      assert.equal((await auditItemLocations(f.db)).ok, true);
      // A new selected actor starts fresh; the persistent MP/staff snapshot stays authoritative.
      c.disconnect();
      await until(
        () => ![...sim.world.actors.values()].some((a) => a.hero.Name === "SpellHero"),
        "disconnect cleanup missing",
      );
      sim.time(50000);
      const again = await connect();
      again.castAtMonster(0, 512);
      await until(() => again.snapshot().entry.mana === before.Mana - 2, "fresh selection cast missing");
      assert.equal(f.spellCostAttempts.length, 3);
    } finally {
      clients.forEach((c) => c.disconnect());
      await f.close();
    }
  },
);
test(
  "native kick policy closes on the strict count boundary and fences coalesced queued requests before durable spell costs",
  { timeout: 30000 },
  async () => {
    const sim = fixture(
        readAttackSpeedSettings({
          MU_HACK_CHECK_COUNT: "0",
          MU_IS_KICK_DETEC_HACK_COUNT_LIMIT: "1",
          MU_DETECTED_HACK_KICK_COUNT: "0",
        }),
      ),
      f = await worldFixture({ world: sim.world, dropSpellCostReplies: 1 }),
      clients: any[] = [];
    try {
      const connect = await clientFactory(f, sim.terrain, clients),
        c = await connect(true, false, true),
        { energyBallRequest } = await source("/packages/protocol/src/skill-cast.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        profile = await readBundledLoginProfile(clientRoot);
      c.castAtMonster(0, 512);
      await until(() => c.snapshot().entry.mana === 59, "initial native cast missing");
      const before = await f.db("Character").where("Name", "SpellHero").first(),
        hp = sim.monster.life;
      sim.time(10001);
      const seq = c.outgoingSequence;
      c.send(Buffer.concat([energyBallRequest(512, seq, profile), energyBallRequest(512, (seq + 1) & 255, profile)]));
      c.outgoingSequence = (seq + 2) & 255;
      await until(
        () => ![...sim.world.actors.values()].some((a) => a.hero.Name === "SpellHero"),
        "speed kick cleanup missing",
      );
      const after = await f.db("Character").where("Name", "SpellHero").first();
      assert.equal(after.Mana, before.Mana);
      assert.deepEqual(after.Inventory, before.Inventory);
      assert.equal(sim.monster.life, hp);
      assert.equal(f.spellCostAttempts.length, 2, "only the initial cast and its same-ID retry reached DataServer");
      assert.equal((await auditItemLocations(f.db)).ok, true);
    } finally {
      clients.forEach((c) => c.disconnect());
      await f.close();
    }
  },
);
