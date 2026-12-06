import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { World, type Actor } from "../src/world.ts";
import { readGates } from "../src/gates.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { characterTemplate } from "../../dataserver/src/character-template.ts";
const gates = await readGates("config/gates");
function actor(id: number, name: string, Class: number, map: number, x: number, y: number, level = 100) {
  const base = characterTemplate(Class)!,
    packets: Buffer[] = [],
    a: Actor & { packets: Buffer[] } = {
      id,
      account: name,
      epoch: randomUUID(),
      revision: 0,
      visible: new Set(),
      send: (p) => {
        packets.push(Buffer.from(p));
      },
      disconnect() {},
      awardExperience() {},
      packets,
      hero: {
        ...base,
        Name: name,
        Class,
        cLevel: level,
        LevelUpPoint: 0,
        Experience: 0,
        Money: 0,
        PkLevel: 3,
        CtlCode: 0,
        DbVersion: 1,
        MapNumber: map,
        MapPosX: x,
        MapPosY: y,
        MapDir: 0,
        Inventory: Buffer.alloc(760, 255).toString("hex"),
        MagicList: base.MagicList.toString("hex"),
        Quest: "ff".repeat(50),
      },
    };
  return a;
}
function fixture(draws = () => 0) {
  let now = 0;
  const terrain = new Map([0, 1, 3, 7, 10].map((map) => [map, Buffer.alloc(65536)])),
    world = new World(terrain, () => now, undefined, readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }));
  world.enableGates(gates, draws);
  return {
    world,
    terrain,
    time: (t: number) => {
      now = t;
    },
  };
}
const gateReply = (a: { packets: Buffer[] }) => a.packets.filter((p) => p[2] === 0x1c).map((p) => p.toString("hex"));
const removals = (a: { packets: Buffer[] }) => a.packets.filter((p) => p[2] === 0x14).length;
test("gate success replaces the world, hides the traveller until F3/12 and rebuilds both viewports", async () => {
  const f = fixture(),
    mover = actor(4800, "Mover", 0, 0, 122, 232),
    lorencia = actor(4801, "Lorencia", 0, 0, 125, 232),
    dungeon = actor(4802, "Dungeon", 0, 1, 108, 247);
  [mover, lorencia, dungeon].forEach((a) => f.world.add(a));
  assert.ok(mover.visible.has(4801) && lorencia.visible.has(4800));
  const before = mover.revision;
  lorencia.packets.length = dungeon.packets.length = mover.packets.length = 0;
  assert.equal(f.world.moveGate(mover, 1), true);
  assert.deepEqual(gateReply(mover), ["c108" + "1c" + "01" + "01" + "6b" + "f7" + "01"]);
  assert.equal(mover.hero.MapNumber, 1);
  assert.deepEqual([mover.hero.MapPosX, mover.hero.MapPosY, mover.hero.MapDir], [107, 247, 1]);
  assert.ok(mover.revision > before);
  assert.equal(mover.visible.size, 0);
  assert.equal(removals(lorencia), 1, "origin peer sees the departure");
  assert.equal(
    dungeon.packets.filter((p) => p[3] === 0x12).length,
    0,
    "destination peer waits for the acknowledgement",
  );
  mover.packets.length = 0;
  f.world.move(mover, Buffer.from([0xc1, 6, 0x10, 107, 247, 0x10]));
  assert.deepEqual([mover.hero.MapPosX, mover.hero.MapPosY], [107, 247], "movement is ignored before F3/12");
  f.world.travelReady(mover);
  assert.ok(mover.visible.has(4802) && dungeon.visible.has(4800));
  assert.ok(dungeon.packets.some((p) => p[3] === 0x12));
  f.world.travelReady(mover); // idempotent
  f.world.move(mover, Buffer.from([0xc1, 6, 0x10, 107, 247, 0x10]));
  assert.notEqual(mover.revision, before);
});
test("gate refusals reply with the current coordinates; only gObjMoveGate refusals wait for F3/12", async () => {
  const f = fixture(),
    peer = actor(4801, "Peer", 0, 0, 125, 232);
  f.world.add(peer);
  const cases: [string, ReturnType<typeof actor>, number][] = [
    ["level", actor(4800, "Low", 0, 0, 122, 232, 19), 1],
    ["range", actor(4800, "Far", 0, 0, 100, 100), 1],
    ["map", actor(4800, "Elsewhere", 0, 1, 122, 232), 1],
    ["unknown", actor(4800, "Unknown", 0, 0, 122, 232), 200],
  ];
  for (const [name, mover, gate] of cases) {
    f.world.add(mover);
    const x = mover.hero.MapPosX,
      y = mover.hero.MapPosY,
      map = mover.hero.MapNumber;
    mover.packets.length = 0;
    assert.equal(f.world.moveGate(mover, gate), false, name);
    assert.deepEqual(
      gateReply(mover),
      [
        `c108${(0x1c).toString(16)}${gate.toString(16).padStart(2, "0")}${map.toString(16).padStart(2, "0")}${x.toString(16).padStart(2, "0")}${y.toString(16).padStart(2, "0")}00`,
      ],
      name,
    );
    assert.equal(mover.travel ?? false, false, name);
    assert.deepEqual([mover.hero.MapNumber, mover.hero.MapPosX, mover.hero.MapPosY], [map, x, y]);
    f.world.remove(mover);
  }
  const busy = actor(4800, "Busy", 0, 0, 122, 232);
  f.world.add(busy);
  assert.equal(f.world.moveGate(busy, 1, true), false);
  assert.equal(busy.travel, true, "gObjMoveGateFail waits for F3/12");
  assert.equal(busy.hero.MapNumber, 0);
  assert.equal(f.world.moveGate(busy, 1), false, "RegenOk refuses a second gate");
  f.world.travelReady(busy);
  assert.equal(f.world.moveGate(busy, 1), true);
  const dead = actor(4803, "Dead", 0, 0, 122, 232);
  dead.hero.Life = 0;
  f.world.add(dead);
  assert.equal(f.world.moveGate(dead, 1), false);
});
test("Magic Gladiators use two thirds of the destination gate level while Devil Square gates stay silent", async () => {
  const f = fixture(),
    mg = actor(4800, "Mg", 48, 0, 122, 232, 12),
    dw = actor(4801, "Dw", 0, 0, 122, 232, 12),
    square = actor(4802, "Square", 0, 9, 135, 95, 100);
  f.terrain.set(9, Buffer.alloc(65536));
  [mg, dw, square].forEach((a) => f.world.add(a));
  assert.equal(f.world.moveGate(mg, 1), true, "level 12 = trunc(20/3)*2");
  dw.packets.length = 0;
  assert.equal(f.world.moveGate(dw, 1), false);
  assert.ok(
    dw.packets.some((p) => p.toString("ascii", 4, p.length - 1) === "You must be at least level 20 to teleport there."),
    "MSG319 tells the destination level",
  );
  assert.ok(
    mg.packets.every((p) => !p.toString("ascii").includes("teleport there")),
    "an allowed gate sends no notice",
  );
  square.packets.length = 0;
  assert.equal(f.world.moveGate(square, 58), false);
  assert.equal(square.packets.length, 0, "source returns without a reply");
});
test("Atlans refuses Uniria/Dinorant and Icarus requires wings or Dinorant without Uniria or transformation rings", async () => {
  const equip = (a: Actor, slot: number, definition: number) => {
    const bytes = Buffer.from(a.hero.Inventory, "hex");
    bytes.fill(0, slot * 10, slot * 10 + 10);
    bytes[slot * 10] = definition & 255;
    bytes[slot * 10 + 7] = definition > 255 ? 128 : 0;
    a.hero.Inventory = bytes.toString("hex");
  };
  const f = fixture();
  const atlans = (items: [number, number][]) => {
    const a = actor(4800, "Atlans", 0, 3, 243, 241, 100);
    for (const [slot, id] of items) equip(a, slot, id);
    return a;
  };
  for (const [items, moves] of [
    [[], true],
    [[[8, 13 * 32 + 2]], false],
    [[[8, 13 * 32 + 3]], false],
  ] as [[number, number][], boolean][]) {
    const a = atlans(items);
    f.world.add(a);
    assert.equal(f.world.moveGate(a, 45), moves);
    f.world.remove(a);
  }
  const icarus = (items: [number, number][]) => {
    const a = actor(4800, "Icarus", 0, 4, 18, 250, 100);
    for (const [slot, id] of items) equip(a, slot, id);
    return a;
  };
  f.terrain.set(4, Buffer.alloc(65536));
  for (const [items, moves] of [
    [[], false],
    [[[7, 12 * 32]], true],
    [[[7, 12 * 32 + 6]], true],
    [[[7, 12 * 32 + 7]], false],
    [[[8, 13 * 32 + 3]], true],
    [
      [
        [7, 12 * 32],
        [8, 13 * 32 + 2],
      ],
      false,
    ],
    [
      [
        [7, 12 * 32],
        [10, 13 * 32 + 10],
      ],
      false,
    ],
    [
      [
        [7, 12 * 32],
        [9, 13 * 32 + 10],
      ],
      false,
    ],
  ] as [[number, number][], boolean][]) {
    const a = icarus(items);
    f.world.add(a);
    assert.equal(f.world.moveGate(a, 62), moves, JSON.stringify(items));
    f.world.remove(a);
  }
});
test("path cells reached within two source steps count for the gate rectangle and blocked destinations refuse", async () => {
  const f = fixture();
  const a = actor(4800, "Runner", 0, 0, 115, 232);
  f.world.add(a);
  f.world.move(a, Buffer.from([0xc1, 8, 0x10, 115, 232, 0x34, 0x33, 0x33]));
  assert.equal(
    f.world.moveGate(a, 1),
    true,
    "the start cell is outside, but the next path cell is within two source steps",
  );
  const slow = actor(4802, "Slow", 0, 0, 114, 232);
  f.world.add(slow);
  f.world.move(slow, Buffer.from([0xc1, 8, 0x10, 114, 232, 0x34, 0x33, 0x33]));
  assert.equal(f.world.moveGate(slow, 1), false, "cells later than the slack do not count");
  const b = actor(4801, "Blocked", 0, 0, 122, 232);
  f.world.add(b);
  f.terrain.get(1)!.fill(4);
  assert.equal(f.world.moveGate(b, 1), false);
  assert.equal(b.travel, true);
  assert.equal(b.hero.MapNumber, 0);
});
test("a successful gate warp cancels the traveller's open trade and tells the partner", async () => {
  const f = fixture(),
    mover = actor(4810, "Trader1", 0, 0, 122, 232),
    partner = actor(4811, "Trader2", 0, 0, 123, 232);
  [mover, partner].forEach((a) => f.world.add(a));
  f.world.trades.request(mover, partner.id);
  f.world.trades.answer(partner, true);
  assert.equal(f.world.trades.isOpen(mover), true);
  assert.equal(f.world.moveGate(mover, 1), true);
  assert.equal(f.world.trades.has(mover) || f.world.trades.has(partner), false);
  assert.equal(partner.packets.filter((p) => p[2] === 0x3d).at(-1)![3], 0);
  await f.world.close();
});
