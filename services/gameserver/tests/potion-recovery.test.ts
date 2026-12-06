import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { PotionRecovery } from "../src/potion-recovery.ts";
import { potionLife, recoverPotion, potionRecoveryReply, potionReply } from "../src/potion.ts";
import { World, type Actor } from "../src/world.ts";
import { readItemDefinitions } from "../src/items/definitions.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { characterTemplate } from "../../dataserver/src/character-template.ts";
import type { Hero } from "../src/character-packets.ts";
import { readPotionSettings } from "../src/config/potions.ts";
import { source, clientRoot, until, worldFixture } from "./world-fixture.ts";
function hero(): Hero {
  const t = characterTemplate(0)!;
  return {
    ...t,
    Name: "RedMage",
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
    Life: 1,
    Mana: 12,
    Inventory: t.Inventory.toString("hex"),
    MagicList: t.MagicList.toString("hex"),
    Quest: "ff".repeat(50),
  };
}
test("one-second potion owner coalesces waits, never catches up and clears dead/replaced selection debt", async () => {
  const pulse = new PotionRecovery(0),
    a: Actor = {
      id: 4800,
      account: "Audio",
      epoch: "epoch",
      revision: 0,
      visible: new Set(),
      send() {},
      disconnect() {},
      hero: hero(),
      potionFill: { maximum: 57, remaining: 57 },
    },
    actors = new Map([[a.id, a]]);
  let count = 0,
    done = () => {};
  a.recoverPotion = () => {
    count++;
    return new Promise<void>((yes) => (done = yes));
  };
  pulse.tick(actors, 999);
  assert.equal(count, 0);
  pulse.tick(actors, 1000);
  assert.equal(count, 1);
  pulse.tick(actors, 2000);
  pulse.tick(actors, 5000);
  assert.equal(count, 1);
  done();
  await new Promise((yes) => setImmediate(yes));
  pulse.tick(actors, 6000);
  assert.equal(count, 2);
  done();
  await new Promise((yes) => setImmediate(yes));
  a.hero.Life = 0;
  pulse.tick(actors, 7000);
  assert.equal(a.potionFill, undefined);
  assert.equal(count, 2);
  const replacement = { ...a, hero: hero() };
  actors.set(a.id, replacement);
  pulse.tick(actors, 8000);
  assert.equal(count, 2);
});
test("HP consumption acknowledges quantity before future heals; exact26/FF reply validation preserves mana/items", async () => {
  const items = await readItemDefinitions("config/items"),
    h = hero(),
    bytes = Buffer.alloc(760, 255);
  Buffer.from([192, 0, 1, 0, 0, 0, 0, 128, 17, 29]).copy(bytes, 120);
  h.Inventory = bytes.toString("hex");
  const fill = potionLife(h.MaxLife, h.cLevel, 448, items.get(448)!.value),
    result = { ok: true, Life: 1, Mana: 12, fillLife: fill, Inventory: "ff".repeat(760), revision: 1 },
    reply = potionReply(h, result, 0, 12, 9, items.get(448));
  assert.deepEqual(
    reply.packets.map((p) => p.toString("hex")),
    ["c105280c01"],
  );
  assert.equal(reply.next.Life, 1);
  assert.deepEqual(reply.fillLife, { maximum: fill, remaining: fill });
  const step = recoverPotion(1, h.MaxLife, reply.fillLife!),
    recovered = { ok: true, ...step, Inventory: reply.next.Inventory, revision: 2 },
    heal = potionRecoveryReply(reply.next, recovered, 1, reply.fillLife!);
  assert.equal(heal.packet.toString("hex"), "c10726ff001200");
  assert.equal(heal.next.Mana, 12);
  assert.equal(heal.next.Inventory, reply.next.Inventory);
  for (const edit of [
    { Life: 18 },
    { maximum: 58 },
    { remaining: 40 },
    { revision: 3 },
    { Inventory: h.Inventory },
    { ok: false },
  ])
    assert.throws(() => potionRecoveryReply(reply.next, { ...recovered, ...edit }, 1, reply.fillLife!));
  assert.throws(() => potionReply(h, { ...result, fillLife: fill + 1 }, 0, 12, 9, items.get(448)));
});
test(
  "native HP potion has four durable float32 ticks, exact lost-reply replay, replacement/reentry/death boundaries with natural MP disabled",
  { timeout: 30000 },
  async () => {
    let now = 0;
    const items = await readItemDefinitions("config/items"),
      world = new World(
        new Map([[0, Buffer.alloc(65536)]]),
        () => now,
        undefined,
        readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }),
        undefined,
        items,
      ),
      f = await worldFixture({
        world,
        dropFirstPotionRecoveryReply: true,
        gameOptions: { potions: readPotionSettings({ MU_POTION_HEAL_DELAY_MS: "0", MU_POTION_MANA_DELAY_MS: "0" }) },
      }),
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
          c.createCharacter("RedMage", 0);
          await until(() => c.snapshot().characters.length === 1, "create missing");
          const bytes = Buffer.alloc(760, 255);
          Buffer.from([192, 0, 4, 0, 0, 0, 0, 128, 17, 29]).copy(bytes, 120);
          await f.db("Character").where("Name", "RedMage").update({ Life: 1, Mana: 12, Inventory: bytes });
        }
        c.chooseCharacter(0);
        await until(() => c.snapshot().phase === "selected" && c.snapshot().inventory?.length === 1, "entry missing");
        return c;
      }
      let c = await connect(true);
      const packets: Buffer[] = [],
        row = () => f.db("Character").where("Name", "RedMage").first();
      function capture(client: any) {
        const receive = client.receive.bind(client);
        client.receive = (p: Uint8Array, s: number | null) => {
          if ([0x26, 0x27, 0x2a, 0x28].includes(p[2]!)) {
            assert.equal(s, null);
            packets.push(Buffer.from(p));
          }
          receive(p, s);
        };
      }
      capture(c);
      c.useInventoryPotion(12);
      await until(() => c.snapshot().itemUse?.pending === false, "HP use missing");
      assert.deepEqual(
        packets.map((p) => p.toString("hex")),
        ["c1062a0c0301"],
      );
      assert.equal(c.snapshot().entry.life, 1);
      assert.equal((await row()).Life, 1);
      const dose = potionLife(60, 1, 448, items.get(448)!.value);
      let life = 1,
        fill = { maximum: dose, remaining: dose };
      for (let i = 1; i <= 4; i++) {
        const step = recoverPotion(life, 60, fill);
        now = i * 1000;
        world.tick();
        await until(async () => (await row()).Life === step.Life, "durable heal missing");
        await until(() => c.snapshot().entry.life === Math.trunc(step.Life), "native heal missing");
        life = step.Life;
        fill = { maximum: step.maximum, remaining: step.remaining };
      }
      assert.equal(fill.remaining, 0);
      assert.equal(life, 58.000003814697266);
      assert.equal(c.snapshot().entry.mana, 12);
      assert.equal(f.potionRecoveryAttempts.length, 5);
      assert.deepEqual(f.potionRecoveryAttempts[0], f.potionRecoveryAttempts[1]);
      assert.equal(packets.filter((p) => p[2] === 0x26).length, 4);
      assert.equal(packets.filter((p) => p[2] === 0x27).length, 0);
      const a = [...world.actors.values()][0]!;
      assert.equal(a.potionFill, undefined);
      // Two later HP doses replace FillLife rather than accumulating it.
      for (let i = 0; i < 2; i++) {
        c.useInventoryPotion(12);
        await until(() => c.snapshot().itemUse?.pending === false, "replacement potion missing");
        assert.deepEqual(a.potionFill, { maximum: dose, remaining: dose });
      }
      c.disconnect();
      await until(
        async () => !(await f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first()),
        "lease remains",
      );
      c = await connect();
      capture(c);
      const replacement = [...world.actors.values()][0]!;
      assert.equal(replacement.potionFill, undefined);
      now = 5000;
      world.tick();
      await new Promise((yes) => setTimeout(yes, 60));
      assert.equal((await row()).Life, life);
      assert.equal(f.potionRecoveryAttempts.length, 5);
      c.useInventoryPotion(12);
      await until(() => c.snapshot().itemUse?.pending === false, "last potion missing");
      assert.equal(c.snapshot().inventory.length, 0);
      assert.ok(replacement.potionFill);
      // The existing authoritative damage hook commits Life0 and cancels pending recovery.
      assert.equal(await replacement.receivedDamage!({ damage: 65535, wear: null }), true);
      assert.equal(replacement.hero.Life, 0);
      assert.equal(replacement.potionFill, undefined);
      now = 6000;
      world.tick();
      await new Promise((yes) => setTimeout(yes, 60));
      assert.equal((await row()).Life, 0);
      assert.equal(f.potionRecoveryAttempts.length, 5);
    } finally {
      clients.forEach((c) => c.disconnect());
      await f.close();
    }
  },
);
