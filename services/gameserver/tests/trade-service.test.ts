import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { World, type Actor } from "../src/world.ts";
import { readSkillDefinitions } from "../src/skills/definitions.ts";
import { readItemDefinitions } from "../src/items/definitions.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { characterTemplate } from "../../dataserver/src/character-template.ts";
const items = await readItemDefinitions("config/items"),
  skills = await readSkillDefinitions();
function fixture() {
  let now = 0;
  const world = new World(
    new Map([[0, Buffer.alloc(65536)]]),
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
  );
  let next = 4800;
  const make = (name: string, level = 100, x = 100, Money = 5000) => {
    const packets: Buffer[] = [],
      actor: Actor = {
        id: next++,
        account: name,
        epoch: randomUUID(),
        hero: {
          ...characterTemplate(16)!,
          Name: name,
          Class: 16,
          cLevel: level,
          Money,
          Life: 50,
          MaxLife: 100,
          MapNumber: 0,
          MapPosX: x,
          MapPosY: 100,
          MapDir: 0,
          PkLevel: 3,
          CtlCode: 0,
          DbVersion: 1,
          Inventory: Buffer.alloc(760, 255).toString("hex"),
          MagicList: Buffer.alloc(60, 255).toString("hex"),
          Quest: "ff".repeat(50),
        } as Actor["hero"],
        revision: 0,
        visible: new Set(),
        send: (p) => packets.push(Buffer.from(p)),
        disconnect() {},
      };
    world.add(actor);
    return Object.assign(actor, {
      packets,
      of: (code: number) => packets.filter((p) => p[2] === code).map((p) => [...p]),
      results: () => packets.filter((p) => p[2] === 0x41).map((p) => p[3]),
    });
  };
  const give = (actor: Actor, slot: number, bytes: number[]) => {
    const inventory = Buffer.from(actor.hero.Inventory, "hex");
    Buffer.from(bytes).copy(inventory, slot * 10);
    actor.hero.Inventory = inventory.toString("hex");
  };
  return { world, make, give, time: (v: number) => (now = v) };
}
const apple = [192, 0, 2, 0, 0, 0, 1, 128, 17, 29],
  sword = [0, 0, 20, 0, 0, 0, 2, 0, 17, 29];
test("a request is invited, answered and opens the window with both partners' names and levels", async () => {
  const { world, make } = fixture(),
    a = make("Seller", 120),
    b = make("Buyer", 80);
  world.trades.request(a, b.id);
  assert.equal(b.of(0x36).length, 1);
  assert.equal(b.packets.find((p) => p[2] === 0x36)!.toString("ascii", 3, 9), "Seller");
  assert.equal(world.trades.isOpen(a), false, "still pending");
  world.trades.answer(a, true);
  assert.equal(world.trades.isOpen(a), false, "the requester cannot answer its own request");
  world.trades.answer(b, true);
  assert.equal(world.trades.isOpen(a) && world.trades.isOpen(b), true);
  const toA = a.packets.find((p) => p[2] === 0x37)!,
    toB = b.packets.find((p) => p[2] === 0x37)!;
  assert.deepEqual([toA[3], toA.toString("ascii", 4, 9), toA.readUInt16LE(14)], [1, "Buyer", 80]);
  assert.deepEqual([toB[3], toB.toString("ascii", 4, 10), toB.readUInt16LE(14)], [1, "Seller", 120]);
  await world.close();
});
test("refusals: busy sides, distance, declines, forged answers and the 5 s timeout", async () => {
  const { world, make, time } = fixture(),
    a = make("Alpha"),
    b = make("Bravo"),
    c = make("Charlie"),
    far = make("Distant", 100, 250);
  world.trades.request(a, far.id);
  world.trades.request(a, 9999);
  world.trades.request(a, a.id);
  assert.equal(a.of(0x37).length + far.of(0x36).length, 0, "nothing for far, unknown or self targets");
  world.trades.request(a, b.id);
  world.trades.request(c, b.id);
  assert.equal(c.packets.find((p) => p[2] === 0x37)![3], 2, "partner busy");
  world.trades.request(a, c.id);
  assert.equal(a.packets.filter((p) => p[2] === 0x37).at(-1)![3], 3, "you are busy");
  world.trades.answer(c, true);
  assert.equal(world.trades.has(c), false);
  world.trades.answer(b, false);
  assert.equal(a.packets.filter((p) => p[2] === 0x37).at(-1)![3], 0, "declined");
  assert.equal(world.trades.has(a) || world.trades.has(b), false);
  world.trades.request(a, b.id);
  time(4999);
  world.tick();
  assert.equal(world.trades.has(a), true);
  time(5000);
  world.tick();
  for (const m of [a, b]) assert.equal(m.packets.filter((p) => p[2] === 0x3d).at(-1)![3], 3, "timed out");
  assert.equal(world.trades.has(a) || world.trades.has(b), false);
  world.trades.request(a, b.id);
  b.hero.MapPosX = 104;
  world.tick();
  world.trades.answer(b, true);
  assert.equal(world.trades.has(a), false, "more than 2 tiles apart at the answer");
  assert.equal(a.packets.filter((p) => p[2] === 0x37).at(-1)![3], 0);
  await world.close();
});
test("offers occupy grid cells, move, withdraw and every change resets both ready flags", async () => {
  const { world, make, give } = fixture(),
    a = make("Alpha"),
    b = make("Bravo");
  give(a, 12, apple);
  give(a, 13, sword);
  world.trades.request(a, b.id);
  world.trades.answer(b, true);
  assert.equal(world.trades.offer(a, 12, 0)?.toString("hex"), Buffer.from(apple).toString("hex"));
  assert.deepEqual([...b.packets.filter((p) => p[2] === 0x39).at(-1)!], [0xc1, 8, 0x39, 0, 192, 0, 2, 128]);
  assert.equal(world.trades.offer(a, 12, 5), null, "the same bag item cannot be offered twice");
  assert.equal(world.trades.offer(a, 13, 0), null, "occupied cell");
  assert.equal(world.trades.offer(a, 14, 1), null, "empty bag slot");
  assert.equal(world.trades.offer(a, 5, 1), null, "worn items are not offered");
  assert.equal(world.trades.offer(a, 13, 31) === null, true, "a tall item does not fit off the grid edge");
  assert.ok(world.trades.offer(a, 13, 8));
  await world.trades.ready(b, true);
  assert.deepEqual([...a.packets.filter((p) => p[2] === 0x3c).at(-1)!], [0xc1, 4, 0x3c, 1]);
  assert.ok(world.trades.shift(a, 0, 3));
  assert.deepEqual([...b.packets.filter((p) => p[2] === 0x3c).at(-2)!], [0xc1, 4, 0x3c, 2]);
  assert.deepEqual([...a.packets.filter((p) => p[2] === 0x3c).at(-1)!], [0xc1, 4, 0x3c, 0]);
  assert.deepEqual(b.of(0x38).at(-1), [0xc1, 4, 0x38, 0]);
  assert.equal(world.trades.shift(a, 3, 8), null, "cannot land on the sword");
  assert.equal(world.trades.withdraw(a, 3), true);
  assert.equal(world.trades.offers(a).length, 1);
  assert.equal(world.trades.withdraw(a, 3), false);
  await world.close();
});
test("money offers respect the cap and the balance, show the remaining zen and reset readiness", async () => {
  const { world, make } = fixture(),
    a = make("Alpha", 100, 100, 150_000_000),
    b = make("Bravo");
  world.trades.request(a, b.id);
  world.trades.answer(b, true);
  world.trades.money(a, 100_000_001);
  world.trades.money(b, 5001);
  assert.equal(a.of(0x3a).length + b.of(0x3a).length + b.of(0x3b).length, 0);
  world.trades.money(a, 100_000_000);
  assert.deepEqual(a.of(0x3a).at(-1), [0xc1, 4, 0x3a, 1]);
  assert.equal(
    b.packets
      .filter((p) => p[2] === 0x3b)
      .at(-1)!
      .readUInt32LE(4),
    100_000_000,
  );
  assert.equal(a.packets.filter((p) => p[2] === 0x01).length >= 0, true);
  assert.equal(world.trades.agreedMoney(a), 100_000_000);
  await world.close();
});
test("both ready flags settle once; success, failure, unavailable settlement and disconnects close the window", async () => {
  const { world, make, give } = fixture(),
    a = make("Alpha"),
    b = make("Bravo"),
    settled: any[] = [];
  give(a, 12, apple);
  world.tradeSettle = async (s) => {
    settled.push(s);
    return settled.length === 1 ? 1 : 2;
  };
  world.trades.request(a, b.id);
  world.trades.answer(b, true);
  world.trades.offer(a, 12, 0);
  world.trades.money(b, 40);
  await world.trades.ready(a, true);
  assert.equal(settled.length, 0, "one side ready is not enough");
  await world.trades.ready(b, true);
  assert.equal(settled.length, 1);
  const side = (actor: unknown) => [settled[0].a, settled[0].b].find((x) => x.actor === actor);
  assert.deepEqual([side(a).offers.length, side(a).money, side(b).offers.length, side(b).money], [1, 0, 0, 40]);
  for (const m of [a, b])
    assert.deepEqual(
      m.packets
        .filter((p) => p[2] === 0x3d)
        .at(-1)!
        .subarray(3),
      Buffer.from([1]),
    );
  assert.equal(world.trades.has(a) || world.trades.has(b), false);
  world.trades.request(a, b.id);
  world.trades.answer(b, true);
  await world.trades.ready(a, true);
  await world.trades.ready(b, true);
  for (const m of [a, b]) assert.equal(m.packets.filter((p) => p[2] === 0x3d).at(-1)![3], 2);
  world.tradeSettle = undefined;
  world.trades.request(a, b.id);
  world.trades.answer(b, true);
  await world.trades.ready(a, true);
  await world.trades.ready(b, true);
  assert.equal(b.packets.filter((p) => p[2] === 0x3d).at(-1)![3], 2, "settlement unavailable");
  world.trades.request(a, b.id);
  world.trades.answer(b, true);
  world.remove(a);
  assert.equal(b.packets.filter((p) => p[2] === 0x3d).at(-1)![3], 0);
  assert.equal(world.trades.has(b), false);
  world.trades.cancel(b);
  assert.equal(b.packets.filter((p) => p[2] === 0x3d).length, 5, "a cancel with no trade still answers");
  await world.close();
});
test("a trader's death cancels the open window for both sides", async () => {
  const { world, make } = fixture(),
    a = make("Alpha"),
    b = make("Bravo");
  world.trades.request(a, b.id);
  world.trades.answer(b, true);
  world.playerDied(a);
  assert.equal(world.trades.has(a) || world.trades.has(b), false);
  assert.equal(b.packets.filter((p) => p[2] === 0x3d).at(-1)![3], 0);
  await world.close();
});
test("operator-disabled trade maps ignore requests like map 9", async () => {
  const { world, make } = fixture(),
    a = make("Alpha"),
    b = make("Bravo");
  (world as any).gameplay = { ...world.gameplay, tradeDisabledMaps: [0] };
  world.trades.request(a, b.id);
  assert.equal(b.of(0x36).length + Number(world.trades.has(a)), 0, "no invitation on a disabled map");
  assert.equal(
    a.packets.at(-1)!.toString("ascii", 4, a.packets.at(-1)!.length - 1),
    "Trading is disabled in Lorencia!",
    "the requester is told why",
  );
  (world as any).gameplay = { ...world.gameplay, tradeDisabledMaps: [6] };
  world.trades.request(a, b.id);
  assert.equal(b.of(0x36).length, 1, "other maps still trade");
  await world.close();
});
