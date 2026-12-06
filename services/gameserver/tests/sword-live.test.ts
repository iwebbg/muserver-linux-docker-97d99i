import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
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
/** A worn item with the skill bit: (0,12) grants Falling Slash through weapon-skills.ts. */
function weapon(definition: number) {
  const bytes = Buffer.alloc(760, 255);
  bytes.set([definition, 128, 30, 0, 0, 0, 1, 0, 0, 0], 0);
  return bytes;
}
function fixture(hp = 500) {
  let now = 0;
  const terrain = Buffer.alloc(65536),
    world = new World(
      new Map([[0, terrain]]),
      () => now,
      undefined,
      readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }),
      () => 0,
      items,
      undefined,
      () => 0,
      undefined,
      undefined,
      undefined,
      skills,
    ),
    monster: Monster = {
      id: 512,
      definition: 0,
      attributes: {
        ...resources.definitions.get(0)!,
        attribute: 0,
        level: 30,
        defense: 0,
        blocking: 0,
        magicDefense: 0,
        moveRange: 0,
        regenTime: 1,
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

async function clientFactory(
  f: any,
  sim: ReturnType<typeof fixture>,
  clients: any[],
  setup: Record<string, unknown> = { Class: 16, Inventory: weapon(12) },
) {
  const { NativeSession } = await source("/apps/desktop/session.ts"),
    { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
    profile = await readBundledLoginProfile(clientRoot);
  return async (create = false, account = "Audio") => {
    const c = new NativeSession(
      { host: "127.0.0.1", port: f.csPort },
      profile,
      () => {},
      (s: string) => Buffer.from(s, "ascii"),
      undefined,
      undefined,
      sim.terrain,
    );
    clients.push(c);
    await c.refresh();
    await c.chooseServer(0);
    await until(() => c.snapshot().phase === "login", "login missing");
    c.login(account, "TestPass");
    await until(() => c.snapshot().phase === "characters", "roster missing");
    if (create) {
      c.createCharacter(account === "Audio" ? "EvilHero" : "Observer", 0);
      await until(() => c.snapshot().characters.length === 1, "create missing");
      if (account === "Audio")
        await f
          .db("Character")
          .where("Name", "EvilHero")
          .update({ MagicList: Buffer.alloc(60, 255), Energy: 100, Mana: 300, MaxMana: 300, ...setup });
    }
    c.chooseCharacter(0);
    await until(
      () =>
        c.snapshot().phase === "selected" &&
        c.snapshot().creatures?.some((m: any) => m.id === 512) &&
        c.snapshot().inventory !== null,
      "monster viewport missing",
    );
    return c;
  };
}
test(
  "a worn skill weapon lists its skill at login and a native C3/19 cast pays MP, damages the monster and persists MP",
  { timeout: 30000 },
  async () => {
    const sim = fixture(100000),
      f = await worldFixture({ world: sim.world }),
      clients: any[] = [];
    try {
      const connect = await clientFactory(f, sim, clients),
        c = await connect(true),
        own: Buffer[] = [],
        recv = c.receive.bind(c),
        { weaponSkillRequest } = await source("/packages/protocol/src/skill-cast.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        profile = await readBundledLoginProfile(clientRoot);
      c.receive = (p: Uint8Array, s: number | null) => {
        own.push(Buffer.from(p));
        recv(p, s);
      };
      assert.equal(
        (await f.db("Character").where("Name", "EvilHero").first()).MagicList.compare(Buffer.alloc(60, 255)),
        0,
      );
      c.send(weaponSkillRequest(19, 512, c.outgoingSequence, profile));
      c.outgoingSequence = (c.outgoingSequence + 1) & 255;
      await until(() => c.snapshot().entry.mana === 291, "sword skill MP commit missing");
      assert.ok(sim.monster.life < 100000);
      assert.ok(
        own.some((p) => p[2] === 0x19),
        "0x19 animation reaches the owner",
      );
      c.disconnect();
      await until(
        () => ![...sim.world.actors.values()].some((a) => a.hero.Name === "EvilHero"),
        "caster leave missing",
      );
      const row = await f.db("Character").where("Name", "EvilHero").first();
      assert.equal(row.Mana, 291);
      assert.equal(row.MagicList.compare(Buffer.alloc(60, 255)), 0, "the weapon skill is never stored");
    } finally {
      clients.forEach((c) => c.disconnect());
      await f.close();
    }
  },
);
test(
  "an elf with a worn crossbow casts native Multi Arrow 1E and each 1D target spends one bolt",
  { timeout: 30000 },
  async () => {
    const sim = fixture(100000),
      bolts = Buffer.alloc(760, 255);
    bolts.set([136, 128, 30, 0, 0, 0, 2, 0, 0, 0], 0);
    bolts.set([135, 0, 50, 0, 0, 0, 3, 0, 0, 0], 10);
    const f = await worldFixture({ world: sim.world }),
      clients: any[] = [];
    try {
      const connect = await clientFactory(f, sim, clients, { Class: 32, Inventory: bolts }),
        c = await connect(true),
        { elfMultishot24Request } = await source("/packages/protocol/src/skill-cast.ts"),
        { ownHitRequest } = await source("/packages/protocol/src/own-hit-request.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        profile = await readBundledLoginProfile(clientRoot),
        send = (packet: Uint8Array) => {
          c.send(packet);
          c.outgoingSequence = (c.outgoingSequence + 1) & 255;
        };
      send(elfMultishot24Request(182, 128, 2, c.outgoingSequence, profile, 0));
      await until(() => c.snapshot().entry.mana === 295, "Multi Arrow MP commit missing");
      send(ownHitRequest(24, 183, 128, 1, [512], c.outgoingSequence, profile, 0));
      await until(() => sim.monster.life < 100000, "Multi Arrow hit missing");
      c.disconnect();
      await until(
        () => ![...sim.world.actors.values()].some((a) => a.hero.Name === "EvilHero"),
        "caster leave missing",
      );
      const row = await f.db("Character").where("Name", "EvilHero").first();
      assert.equal(row.Mana, 295);
      assert.equal(row.Inventory[10 + 2], 49, "one bolt was spent and persisted");
    } finally {
      clients.forEach((c) => c.disconnect());
      await f.close();
    }
  },
);
test(
  "native Soul Shield C3/19 on oneself pays MP, answers with the 0x19 animation and ignores another player id",
  { timeout: 30000 },
  async () => {
    const sim = fixture(100000),
      f = await worldFixture({ world: sim.world }),
      clients: any[] = [];
    try {
      const connect = await clientFactory(f, sim, clients, {
          Class: 0,
          Energy: 400, // starting AG is half of the maximum; Soul Shield costs 22 AG
          Inventory: Buffer.alloc(760, 255),
          MagicList: Buffer.from([16, 0, 0, ...Array(57).fill(255)]),
        }),
        c = await connect(true),
        own: Buffer[] = [],
        recv = c.receive.bind(c),
        { soulShieldRequest } = await source("/packages/protocol/src/skill-cast.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        profile = await readBundledLoginProfile(clientRoot),
        send = (packet: Uint8Array) => {
          c.send(packet);
          c.outgoingSequence = (c.outgoingSequence + 1) & 255;
        };
      c.receive = (p: Uint8Array, s: number | null) => {
        own.push(Buffer.from(p));
        recv(p, s);
      };
      const id = [...sim.world.actors.values()].find((a) => a.hero.Name === "EvilHero")!.id,
        before = c.snapshot().entry.mana;
      send(soulShieldRequest(id + 1, c.outgoingSequence, profile));
      await new Promise((resolve) => setTimeout(resolve, 200));
      assert.equal(c.snapshot().entry.mana, before, "another player id is refused for free");
      send(soulShieldRequest(id, c.outgoingSequence, profile));
      await until(() => c.snapshot().entry.mana < before, "Soul Shield MP commit missing");
      assert.ok(own.some((p) => p[2] === 0x19 && p[3] === 16));
      const mana = c.snapshot().entry.mana;
      c.disconnect();
      await until(
        () => ![...sim.world.actors.values()].some((a) => a.hero.Name === "EvilHero"),
        "caster leave missing",
      );
      assert.equal((await f.db("Character").where("Name", "EvilHero").first()).Mana, mana);
    } finally {
      clients.forEach((c) => c.disconnect());
      await f.close();
    }
  },
);
test(
  "an elf learns Heal from an orb over the socket, casts it on itself and the Life gain persists with the MP cost",
  { timeout: 30000 },
  async () => {
    const sim = fixture(100000),
      bag = Buffer.alloc(760, 255);
    bag.set([136, 0, 1, 0, 0, 0, 9, 128, 0, 0], 12 * 10); // Orb of Heal, definition 392
    const f = await worldFixture({ world: sim.world }),
      clients: any[] = [];
    try {
      const connect = await clientFactory(f, sim, clients, {
          Class: 32,
          Energy: 400,
          Life: 50,
          MaxLife: 500,
          Inventory: bag,
          MagicList: Buffer.alloc(60, 255),
        }),
        c = await connect(true),
        { potionUseRequest } = await source("/packages/protocol/src/item-use.ts"),
        { elfSupportRequest } = await source("/packages/protocol/src/skill-cast.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        profile = await readBundledLoginProfile(clientRoot),
        send = (packet: Uint8Array) => {
          c.send(packet);
          c.outgoingSequence = (c.outgoingSequence + 1) & 255;
        },
        row = () => f.db("Character").where("Name", "EvilHero").first();
      send(potionUseRequest(12, c.outgoingSequence, profile));
      await until(async () => (await row()).MagicList[0] === 26, "orb learning missing");
      assert.equal((await row()).Inventory[12 * 10], 255, "the orb is consumed with the learning");
      const id = [...sim.world.actors.values()].find((a) => a.hero.Name === "EvilHero")!.id,
        before = (await row()).Mana;
      send(elfSupportRequest(26, id, c.outgoingSequence, profile, 0));
      await until(async () => (await row()).Life > 50, "Heal commit missing");
      const after = await row();
      assert.equal(after.Life, 50 + 5 + 80, "(level+1)*5 + energy/5");
      assert.ok(after.Mana < before);
    } finally {
      clients.forEach((c) => c.disconnect());
      await f.close();
    }
  },
);
