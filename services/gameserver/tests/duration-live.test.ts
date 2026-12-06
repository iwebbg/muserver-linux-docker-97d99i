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
        magicDefense: 1000000,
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

async function clientFactory(f: any, sim: ReturnType<typeof fixture>, clients: any[]) {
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
          .update({ MagicList: Buffer.from([9, 0, 0, ...Array(57).fill(255)]), Energy: 300, Mana: 300, MaxMana: 300 });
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
  "encrypted Evil Spirits cast commits MP once after a lost reply, accepts only the encrypted 1D hit and persists MP on reentry",
  { timeout: 30000 },
  async () => {
    const sim = fixture(5000),
      f = await worldFixture({ world: sim.world, dropSpellCostReplies: 1 }),
      clients: any[] = [];
    try {
      const connect = await clientFactory(f, sim, clients),
        c = await connect(true),
        own: { p: Buffer; s: number | null }[] = [],
        recv = c.receive.bind(c),
        { evilSpiritsRequest, evilSpiritsHitRequest } = await source("/packages/protocol/src/evil-spirits.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        profile = await readBundledLoginProfile(clientRoot);
      c.receive = (p: Uint8Array, s: number | null) => {
        own.push({ p: Buffer.from(p), s });
        recv(p, s);
      };
      const send = (packet: Uint8Array) => {
        c.send(packet);
        c.outgoingSequence = (c.outgoingSequence + 1) & 255;
      };
      send(evilSpiritsHitRequest(183, 128, 1, [512], c.outgoingSequence, profile));
      await new Promise((resolve) => setTimeout(resolve, 200));
      assert.equal(sim.monster.life, 5000, "a hit without a cast is ignored");
      send(evilSpiritsRequest(182, 128, 64, c.outgoingSequence, profile));
      await until(() => c.snapshot().entry.mana === 210, "Evil Spirits MP commit missing");
      assert.equal(f.spellCostAttempts.length, 2);
      assert.deepEqual(f.spellCostAttempts[0], f.spellCostAttempts[1]);
      const notice = own.filter(({ p }) => p[2] === 0x1e).at(-1)!;
      assert.equal(notice.p[3], 9);
      assert.ok(Number.isInteger(notice.s), "1E notice is encrypted");
      send(evilSpiritsHitRequest(183, 128, 1, [512], c.outgoingSequence, profile));
      await until(() => sim.monster.life < 5000, "Evil Spirits hit missing");
      assert.ok(
        own.some(({ p }) => p[2] === 0x15),
        "damage packet reaches the owner",
      );
      c.disconnect();
      await until(
        () => ![...sim.world.actors.values()].some((a) => a.hero.Name === "EvilHero"),
        "caster leave missing",
      );
      const again = await connect();
      assert.equal(again.snapshot().entry.mana, 210);
      assert.equal((await f.db("Character").where("Name", "EvilHero").first()).Mana, 210);
      assert.equal((await auditItemLocations(f.db)).ok, true);
    } finally {
      clients.forEach((c) => c.disconnect());
      await f.close();
    }
  },
);
