import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { World, type Actor } from "../src/world.ts";
import { RestRecovery, restVitals, restRecoveryReply } from "../src/rest-recovery.ts";
import { readManaRegenerationSettings } from "../src/config/mana-regeneration.ts";
import { regenerateMana } from "../src/mana-regeneration.ts";
import { potionLife, recoverPotion } from "../src/potion.ts";
import { readItemDefinitions } from "../src/items/definitions.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { characterTemplate } from "../../dataserver/src/character-template.ts";
import type { Hero } from "../src/character-packets.ts";
import { source, clientRoot, until, worldFixture } from "./world-fixture.ts";
function hero(): Hero {
  const t = characterTemplate(0)!;
  return {
    ...t,
    Name: "RestMage",
    cLevel: 1,
    LevelUpPoint: 0,
    Experience: 0,
    Money: 0,
    Life: 10,
    Mana: 12,
    PkLevel: 3,
    CtlCode: 0,
    DbVersion: 1,
    MapNumber: 0,
    MapPosX: 100,
    MapPosY: 100,
    MapDir: 3,
    Inventory: t.Inventory.toString("hex"),
    MagicList: t.MagicList.toString("hex"),
    Quest: "ff".repeat(50),
  };
}
function actor(id = 4800): Actor {
  return {
    id,
    hero: hero(),
    account: "Audio",
    epoch: "epoch",
    revision: 0,
    visible: new Set(),
    send() {},
    disconnect() {},
  };
}
test("rest scheduler bounds/coalesces tasks without catch-up, death or old-selection inheritance", async () => {
  const a = actor(),
    pulse = new RestRecovery(0),
    actors = new Map([[a.id, a]]);
  a.rest = 108;
  let count = 0,
    done = () => {};
  a.restRecovery = () => {
    count++;
    return new Promise<void>((yes) => (done = yes));
  };
  pulse.tick(actors, 999);
  assert.equal(count, 0);
  pulse.tick(actors, 1000);
  assert.equal(count, 1);
  pulse.tick(actors, 5000);
  assert.equal(count, 1);
  done();
  await new Promise((yes) => setImmediate(yes));
  a.rest = undefined;
  pulse.tick(actors, 6000);
  assert.equal(count, 1);
  a.rest = 109;
  pulse.tick(actors, 7000);
  assert.equal(count, 2);
  done();
  await new Promise((yes) => setImmediate(yes));
  a.hero.Life = 0;
  pulse.tick(actors, 8000);
  assert.equal(count, 2);
  const replacement = { ...a, hero: hero(), rest: undefined };
  actors.set(a.id, replacement);
  pulse.tick(actors, 9000);
  assert.equal(count, 2);
});
test("rest action has peer-only18, late12 posture bits, movement interruption and source11 position preservation", async () => {
  const world = new World(new Map([[0, Buffer.alloc(65536)]])),
    a = actor(),
    b = actor(4801),
    own: Buffer[] = [],
    peer: Buffer[] = [];
  b.hero.Name = "OtherMage";
  a.send = (p) => own.push(Buffer.from(p));
  b.send = (p) => peer.push(Buffer.from(p));
  try {
    world.add(a);
    world.add(b);
    own.length = peer.length = 0;
    for (const action of [108, 109, 110]) {
      world.turn(a, Buffer.from([0xc1, 5, 0x18, 5, action]));
      assert.equal(own.length, 0);
      assert.equal(peer.at(-1)!.toString("hex"), "c1071812c005" + action.toString(16));
      assert.equal(a.rest, action);
      assert.equal(a.viewState, action - 106);
    }
    world.remove(b);
    peer.length = 0;
    world.add({ ...b, visible: new Set<number>() });
    const packet = peer.find((p) => p[3] === 0x12)!;
    assert.equal(packet[9]! & 15, 4);
    world.turn(a, Buffer.from([0xc1, 5, 0x18, 3, 102]));
    assert.equal(a.rest, 110, "ordinary turn retains source rest");
    world.setPosition(a, Buffer.from([0xc1, 5, 0x11, 100, 100]));
    assert.equal(a.rest, 110, "client11 reports preserve source rest");
    world.turn(a, Buffer.from([0xc1, 5, 0x18, 3, 108]));
    world.move(a, Buffer.from([0xc1, 6, 0x10, 100, 100, 0x30]));
    assert.equal(a.rest, undefined);
    assert.equal(a.viewState, 0);
    for (const p of [
      [0xc1, 5, 0x18, 8, 108],
      [0xc1, 5, 0x18, 3, 111],
      [0xc1, 6, 0x18, 3, 108, 0],
    ])
      assert.throws(() => world.turn(a, Buffer.from(p)));
  } finally {
    await world.close();
  }
});
test("rest result validates exact two-vital delta and source26-before27 while preserving transient AG", () => {
  const h = hero(),
    step = restVitals(h),
    result = { ok: true, ...step, Inventory: h.Inventory, revision: 1 },
    reply = restRecoveryReply(h, result, 0, 9);
  assert.deepEqual(
    reply.packets.map((p) => p.toString("hex")),
    ["c10726ff000b00", "c10827ff000d0009"],
  );
  for (const edit of [
    { Life: 12 },
    { Mana: 14 },
    { revision: 2 },
    { Inventory: "00" + h.Inventory.slice(2) },
    { ok: false },
  ])
    assert.throws(() => restRecoveryReply(h, { ...result, ...edit }, 0, 9));
});
test(
  "native registered-action encoder drives fifth resting seconds, MP-disabled recovery, peer/late views, potion ordering and durable reentry",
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
      f = await worldFixture({ world, dropFirstRestRecoveryReply: true }),
      clients: any[] = [];
    try {
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        profile = await readBundledLoginProfile(clientRoot),
        { registeredActionRequest } = await source("/packages/protocol/src/registered-action.ts"),
        { movementRequest } = await source("/packages/protocol/src/movement.ts");
      async function connect(account: string, create = false) {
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
        c.login(account, "TestPass");
        await until(() => c.snapshot().phase === "characters", "roster missing");
        if (create) {
          c.createCharacter(account === "Audio" ? "RestMage" : "RestPeer", 0);
          await until(() => c.snapshot().characters.length === 1, "create missing");
          if (account === "Audio") {
            const bytes = Buffer.alloc(760, 255);
            Buffer.from([192, 0, 1, 0, 0, 0, 0, 128, 17, 29]).copy(bytes, 120);
            await f.db("Character").where("Name", "RestMage").update({ Life: 10, Mana: 12, Inventory: bytes });
          }
        }
        c.chooseCharacter(0);
        await until(() => c.snapshot().phase === "selected", "entry missing");
        return c;
      }
      let c = await connect("Audio", true);
      const a = [...world.actors.values()][0]!,
        packets: Buffer[] = [],
        capture = (client: any, list: Buffer[]) => {
          const receive = client.receive.bind(client);
          client.receive = (p: Uint8Array, s: number | null) => {
            if ([0x18, 0x26, 0x27].includes(p[2]!)) {
              assert.equal(s, null);
              list.push(Buffer.from(p));
            }
            receive(p, s);
          };
        },
        row = () => f.db("Character").where("Name", "RestMage").first();
      capture(c, packets);
      c.send(registeredActionRequest("sit", 5, profile));
      await until(() => a.rest === 108, "sit missing");
      for (const t of [1000, 2000]) {
        now = t;
        world.tick();
        await until(() => a.restCount === t / 1000, "rest count missing");
      }
      assert.equal(packets.length, 0);
      assert.equal(f.restRecoveryAttempts.length, 0);
      const peer = await connect("Other", true),
        peerPackets: Buffer[] = [];
      capture(peer, peerPackets);
      assert.equal(peer.snapshot().players.find((p: any) => p.name === "RestMage").appearance[0] & 15, 2);
      c.send(movementRequest([{ x: 182, y: 128 }], 3, profile));
      await until(() => a.rest === undefined, "move did not interrupt rest");
      now = 3000;
      world.tick();
      await new Promise((yes) => setTimeout(yes, 60));
      assert.equal(a.restCount, 2);
      c.send(registeredActionRequest("lean", 3, profile));
      await until(() => a.rest === 109, "lean missing");
      await until(
        () => peer.snapshot().actorActions.some((p: any) => p.id === a.id && p.action === 109),
        "peer action missing",
      );
      for (const t of [4000, 5000]) {
        now = t;
        world.tick();
        await until(() => a.restCount === (t === 4000 ? 3 : 4), "continued rest count missing");
      }
      assert.equal((await row()).Life, 10);
      now = 6000;
      world.tick();
      const first = restVitals(a.hero);
      await until(() => c.snapshot().entry.life === 11 && c.snapshot().entry.mana === 13, "rest resources missing");
      assert.equal((await row()).Life, first.Life);
      assert.equal((await row()).Mana, first.Mana);
      assert.equal(f.restRecoveryAttempts.length, 2);
      assert.deepEqual(f.restRecoveryAttempts[0], f.restRecoveryAttempts[1]);
      assert.equal(packets.filter((p) => p[2] === 0x18).length, 0);
      for (const t of [7000, 8000, 9000, 10000]) {
        now = t;
        world.tick();
        await until(() => a.restCount === (t - 6000) / 1000, "second rest count missing");
      }
      c.useInventoryPotion(12);
      await until(() => c.snapshot().itemUse?.pending === false, "HP use missing");
      packets.length = 0;
      const restStep = restVitals(a.hero),
        dose = potionLife(a.hero.MaxLife, 1, 448, items.get(448)!.value),
        potionStep = recoverPotion(restStep.Life, a.hero.MaxLife, { maximum: dose, remaining: dose });
      now = 11000;
      world.tick();
      await until(() => a.hero.Life === potionStep.Life, "ordered HP recovery missing");
      await until(() => packets.length === 3, "ordered resource packets missing");
      assert.deepEqual(
        packets.map((p) => p[2]),
        [0x26, 0x27, 0x26],
      );
      assert.equal(f.potionRecoveryAttempts.at(-1)!.life, restStep.Life);
      assert.equal((await row()).Mana, restStep.Mana);
      c.send(movementRequest([{ x: 182, y: 128 }], 3, profile));
      await until(() => a.rest === undefined, "rest stop missing");
      // A full peer still receives the source pair every fifth rest call, with no SQL/API work.
      const b = [...world.actors.values()].find((x) => x.hero.Name === "RestPeer")!;
      peer.send(registeredActionRequest("pose", 3, profile));
      await until(() => b.rest === 110, "pose missing");
      peerPackets.length = 0;
      for (const t of [12000, 13000, 14000, 15000, 16000]) {
        now = t;
        world.tick();
        await until(() => b.restCount === ((t - 11000) / 1000) % 5, "full rest count missing");
      }
      await until(() => peerPackets.length === 2, "full resources pair missing");
      assert.deepEqual(
        peerPackets.map((p) => p.toString("hex")),
        ["c10726ff003c00", "c10827ff003c0009"],
      );
      assert.equal(f.restRecoveryAttempts.length, 3);
      const saved = await row();
      c.disconnect();
      await until(
        async () => !(await f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first()),
        "lease remains",
      );
      c = await connect("Audio");
      const replacement = [...world.actors.values()].find((x) => x.hero.Name === "RestMage")!;
      assert.equal(replacement.rest, undefined);
      assert.equal(replacement.restCount, undefined);
      assert.equal(c.snapshot().entry.mana, Math.trunc(saved.Mana));
      assert.equal(c.snapshot().entry.life, Math.trunc(saved.Life));
    } finally {
      clients.forEach((c) => c.disconnect());
      await f.close();
    }
  },
);

test(
  "shared15th second serializes natural MP/AG then rest HP/MP then potion HP with committed revisions",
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
        undefined,
        undefined,
        undefined,
        undefined,
        readManaRegenerationSettings(),
      ),
      f = await worldFixture({ world, dropFirstRestRecoveryReply: true });
    let client: any;
    try {
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        profile = await readBundledLoginProfile(clientRoot),
        { registeredActionRequest } = await source("/packages/protocol/src/registered-action.ts");
      client = new NativeSession(
        { host: "127.0.0.1", port: f.csPort },
        profile,
        () => {},
        (s: string) => Buffer.from(s, "ascii"),
      );
      await client.refresh();
      await client.chooseServer(0);
      await until(() => client.snapshot().phase === "login", "login missing");
      client.login("Audio", "TestPass");
      await until(() => client.snapshot().phase === "characters", "roster missing");
      client.createCharacter("RestMix", 0);
      await until(() => client.snapshot().characters.length === 1, "create missing");
      const bytes = Buffer.alloc(760, 255);
      Buffer.from([192, 0, 1, 0, 0, 0, 0, 128, 17, 29]).copy(bytes, 120);
      await f.db("Character").where("Name", "RestMix").update({ Life: 10, Mana: 12, Inventory: bytes });
      client.chooseCharacter(0);
      await until(() => client.snapshot().phase === "selected", "entry missing");
      const a = [...world.actors.values()][0]!;
      client.send(registeredActionRequest("sit", 3, profile));
      await until(() => a.rest === 108, "rest missing");
      for (let i = 1; i <= 14; i++) {
        let expected = { ...a.hero };
        if (i % 3 === 0) expected = { ...expected, Mana: regenerateMana(expected, a.ability!, false).Mana };
        if (i % 5 === 0) expected = { ...expected, ...restVitals(expected) };
        now = i * 1000;
        world.tick();
        await until(
          () => a.restCount === i % 5 && a.hero.Life === expected.Life && a.hero.Mana === expected.Mana,
          "mixed recovery stage missing",
        );
        await new Promise((yes) => setImmediate(yes));
      }
      client.useInventoryPotion(12);
      await until(() => client.snapshot().itemUse?.pending === false, "mixed potion missing");
      const packets: Buffer[] = [],
        receive = client.receive.bind(client);
      client.receive = (p: Uint8Array, s: number | null) => {
        if ([0x26, 0x27].includes(p[2]!)) {
          assert.equal(s, null);
          packets.push(Buffer.from(p));
        }
        receive(p, s);
      };
      const natural = regenerateMana(a.hero, a.ability!, false),
        rest = restVitals({ ...a.hero, Mana: natural.Mana }),
        dose = a.potionFill!,
        potion = recoverPotion(rest.Life, a.hero.MaxLife, dose);
      now = 15000;
      world.tick();
      await until(() => a.hero.Life === potion.Life && packets.length === 4, "shared15th-second order missing");
      assert.deepEqual(
        packets.map((p) => p[2]),
        [0x27, 0x26, 0x27, 0x26],
      );
      assert.equal(packets[0]!.readUInt16BE(4), Math.trunc(natural.Mana));
      assert.equal(packets[1]!.readUInt16BE(4), Math.trunc(rest.Life));
      assert.equal(packets[2]!.readUInt16BE(4), Math.trunc(rest.Mana));
      assert.equal(packets[3]!.readUInt16BE(4), Math.trunc(potion.Life));
      const mana = f.manaRegenerationAttempts.at(-1)!,
        restRequest = f.restRecoveryAttempts.at(-1)!,
        potionRequest = f.potionRecoveryAttempts.at(-1)!;
      assert.equal(restRequest.revision, Number(mana.revision) + 1);
      assert.equal(potionRequest.revision, Number(restRequest.revision) + 1);
      assert.equal(restRequest.mana, natural.Mana);
      assert.equal(potionRequest.life, rest.Life);
      const row = await f.db("Character").where("Name", "RestMix").first();
      assert.equal(row.Life, potion.Life);
      assert.equal(row.Mana, rest.Mana);
      assert.equal(a.ability, natural.Ability);
    } finally {
      client?.disconnect();
      await f.close();
    }
  },
);
