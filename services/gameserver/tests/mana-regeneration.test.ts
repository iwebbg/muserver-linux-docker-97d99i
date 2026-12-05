import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { maximumAbility, regenerateMana, ManaRegeneration } from "../src/mana-regeneration.ts";
import { readManaRegenerationSettings } from "../src/config/mana-regeneration.ts";
import { manaRegenerationReply } from "../src/combat-replies.ts";
import { World, type Actor } from "../src/world.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { readItemDefinitions } from "../src/items/definitions.ts";
import { characterTemplate } from "../../dataserver/src/character-template.ts";
import { readCharacterSettings } from "../../dataserver/src/config/characters.ts";
import { source, clientRoot, until, worldFixture } from "./world-fixture.ts";
function actor(): Actor {
  const h = characterTemplate(0)!;
  return {
    id: 4800,
    account: "Audio",
    epoch: "epoch",
    revision: 0,
    visible: new Set(),
    send() {},
    disconnect() {},
    hero: {
      ...h,
      Name: "RegenMage",
      cLevel: 1,
      LevelUpPoint: 0,
      Experience: 0,
      Money: 0,
      PkLevel: 3,
      CtlCode: 0,
      DbVersion: 1,
      MapNumber: 0,
      MapPosX: 182,
      MapPosY: 128,
      MapDir: 3,
      Inventory: h.Inventory.toString("hex"),
      MagicList: h.MagicList.toString("hex"),
      Quest: "ff".repeat(50),
    },
  };
}
test("natural MP/AG configuration defaults1 and is strict and GameServer-only", async () => {
  assert.equal(readManaRegenerationSettings().enabled, true);
  for (const value of ["", " ", "2", "true", "01"])
    assert.throws(() => readManaRegenerationSettings({ MU_MANA_REGEN_ENABLED: value }));
  const compose = await readFile("compose.yaml", "utf8"),
    main = await readFile("services/gameserver/src/main.ts", "utf8");
  assert.equal(compose.match(/MU_MANA_REGEN_ENABLED:/g)?.length, 1);
  assert.match(compose, /MU_MANA_REGEN_ENABLED: \$\{MU_MANA_REGEN_ENABLED-1\}/);
  assert.match(main, /readManaRegenerationSettings\(process.env\)/);
});
test("third second tick coalesces pending cycles, never catches up and isolates selected actor identities", async () => {
  const settings = readManaRegenerationSettings(),
    pulse = new ManaRegeneration(settings, 0),
    a = actor(),
    actors = new Map([[a.id, a]]);
  let count = 0,
    done: () => void = () => {};
  a.regenerateMana = () => {
    count++;
    return new Promise<void>((yes) => (done = yes));
  };
  pulse.tick(actors, 1000);
  pulse.tick(actors, 2000);
  pulse.tick(actors, 2999);
  assert.equal(count, 0);
  pulse.tick(actors, 3000);
  assert.equal(count, 1);
  pulse.tick(actors, 6000);
  pulse.tick(actors, 7000);
  pulse.tick(actors, 8000);
  assert.equal(count, 1);
  done();
  await new Promise((yes) => setImmediate(yes));
  const replacement = { ...a };
  actors.set(a.id, replacement);
  pulse.tick(actors, 9000);
  pulse.tick(actors, 10000);
  assert.equal(count, 1);
  pulse.tick(actors, 11000);
  assert.equal(count, 2);
  done();
  const off = new ManaRegeneration(readManaRegenerationSettings({ MU_MANA_REGEN_ENABLED: "0" }), 0);
  off.tick(actors, 100000);
  assert.equal(count, 2);
});
test("MP recovery and AG packet are exact, preserve source half-AG entry and reject malformed committed replies", () => {
  const a = actor(),
    h = { ...a.hero, Mana: 30 },
    step = regenerateMana(h, 9, false),
    result = {
      ok: true,
      revision: 1,
      Mana: step.Mana,
      Ability: step.Ability,
      MaxAbility: step.MaxAbility,
      Inventory: h.Inventory,
    },
    reply = manaRegenerationReply(h, result, 0, 9, false);
  assert.equal(reply.packet!.toString("hex"), "c10827ff0020000b");
  assert.equal(reply.next.Life, h.Life);
  assert.equal(maximumAbility(h), 19);
  for (const edit of [
    { revision: 2 },
    { Mana: 33 },
    { Ability: 12 },
    { MaxAbility: 20 },
    { Inventory: "00" + h.Inventory.slice(2) },
    { ok: false },
  ])
    assert.throws(() => manaRegenerationReply(h, { ...result, ...edit }, 0, 9, false));
  const world = new World(new Map([[0, Buffer.alloc(65536)]]));
  world.add(a);
  assert.equal(a.ability, 9);
  void world.close();
});
test(
  "native automatic mana/AG packets repeat one committed MP cycle, avoid AG-only SQL writes and retain half AG on reconnect",
  { timeout: 30000 },
  async () => {
    let now = 0;
    const items = await readItemDefinitions("config/items"),
      terrain = Buffer.alloc(65536, 1),
      world = new World(
        new Map([[0, terrain]]),
        () => now,
        undefined,
        readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }),
        undefined,
        items,
        undefined,
        undefined,
        undefined,
        undefined,
        readManaRegenerationSettings(),
      ),
      settings = readCharacterSettings({ MU_STARTING_LEVEL_UP_POINTS: "1" }),
      f = await worldFixture({ world, characterSettings: settings, dropFirstManaRegenerationReply: true }),
      clients: any[] = [];
    try {
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        profile = await readBundledLoginProfile(clientRoot);
      async function connect(create = false) {
        const c = new NativeSession(
          { host: "127.0.0.1", port: f.csPort },
          profile,
          () => {},
          (s: string) => Buffer.from(s, "ascii"),
        );
        clients.push(c);
        await c.refresh();
        await c.chooseServer(0);
        await until(() => c.snapshot().phase === "login", "login missing");
        c.login("Audio", "TestPass");
        await until(() => c.snapshot().phase === "characters", "roster missing");
        if (create) {
          c.createCharacter("RegenMage", 0);
          await until(() => c.snapshot().characters.length === 1, "create missing");
        }
        c.chooseCharacter(0);
        await until(() => c.snapshot().phase === "selected", "entry missing");
        return c;
      }
      const client = await connect(true),
        a = [...world.actors.values()][0]!,
        packets: Buffer[] = [];
      assert.equal(client.snapshot().entry.ability, 9);
      const receive = client.receive.bind(client);
      client.receive = (p: Uint8Array, s: number | null) => {
        if (p[2] === 0x27) {
          assert.equal(s, null);
          packets.push(Buffer.from(p));
        }
        receive(p, s);
      };
      client.allocateStat(3);
      await until(() => client.snapshot().entry.maxMana === 62, "energy point missing");
      const row = () => f.db("Character").where("Name", "RegenMage").first();
      assert.equal((await row()).Mana, 60);
      for (const t of [1000, 2000, 2999]) {
        now = t;
        world.tick();
      }
      assert.equal(f.manaRegenerationAttempts.length, 0);
      now = 3000;
      world.tick();
      await until(() => client.snapshot().entry.mana === 62, "natural mana missing");
      assert.equal(client.snapshot().entry.ability, 14);
      assert.equal((await row()).Mana, 62);
      assert.equal(a.ability, 14);
      assert.equal((await row()).Life, 60);
      assert.equal(f.manaRegenerationAttempts.length, 2);
      assert.deepEqual(f.manaRegenerationAttempts[0], f.manaRegenerationAttempts[1]);
      assert.equal(packets.length, 1);
      await f.db.raw(
        "CREATE FUNCTION public.reject_natural_mana() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'AG-only wrote Mana'; END; $$",
      );
      await f.db.raw(
        'CREATE TRIGGER reject_natural_mana BEFORE UPDATE OF "Mana" ON "Character" FOR EACH ROW EXECUTE FUNCTION public.reject_natural_mana()',
      );
      for (const t of [6000, 7000, 8000]) {
        now = t;
        world.tick();
      }
      await until(() => client.snapshot().entry.ability === 19, "natural AG missing");
      assert.equal((await row()).Mana, 62);
      assert.equal(a.ability, 19);
      assert.equal(packets.length, 2);
      assert.equal(f.manaRegenerationAttempts.length, 2);
      for (const t of [11000, 12000, 13000]) {
        now = t;
        world.tick();
      }
      await new Promise((yes) => setTimeout(yes, 60));
      assert.equal(f.manaRegenerationAttempts.length, 2, "full resources must not issue DB/API work");
      await f.db.raw('DROP TRIGGER reject_natural_mana ON "Character"');
      await f.db.raw("DROP FUNCTION public.reject_natural_mana()");
      client.disconnect();
      await until(() => !world.actors.has(a.id), "old actor remains");
      await until(
        async () => !(await f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first()),
        "lease remains",
      );
      const reconnect = await connect();
      assert.equal(reconnect.snapshot().entry.mana, 62);
      assert.equal(reconnect.snapshot().entry.ability, 9);
      assert.equal(reconnect.snapshot().entry.maxAbility, 19);
    } finally {
      clients.forEach((c) => c.disconnect());
      await f.close();
    }
  },
);
