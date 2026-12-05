import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { World, type Actor } from "../src/world.ts";
import { appearance, type Hero } from "../src/character-packets.ts";
import { source } from "./world-fixture.ts";
function hero(): Hero {
  return {
    Name: "TestHero",
    Class: 0,
    cLevel: 1,
    LevelUpPoint: 0,
    Experience: 0,
    Strength: 18,
    Dexterity: 18,
    Vitality: 15,
    Energy: 30,
    Inventory: Buffer.alloc(760, 255).toString("hex"),
    MagicList: Buffer.alloc(60, 255).toString("hex"),
    Quest: Buffer.alloc(50, 255).toString("hex"),
    Money: 0,
    Life: 60,
    MaxLife: 60,
    Mana: 60,
    MaxMana: 60,
    MapNumber: 0,
    MapPosX: 100,
    MapPosY: 100,
    MapDir: 3,
    PkLevel: 3,
    CtlCode: 0,
    DbVersion: 1,
  };
}
const route = (x: number, y: number, count: number, dir = 3) => {
  const bytes = Buffer.alloc(6 + Math.ceil(count / 2));
  bytes.set([0xc1, bytes.length, 0x10, x, y, (dir << 4) | count]);
  for (let i = 0; i < count; i++) bytes[6 + (i >> 1)]! |= dir << (i % 2 === 0 ? 4 : 0);
  return bytes;
};
test("empty and equipped wing previews decode exactly like inventory in the real client", async () => {
  const { decodeCharacterAppearance } = await source("/packages/game/src/character-appearance.ts");
  const h = hero(),
    naked = appearance(h);
  assert.equal(naked.toString("hex"), "00ffffffffFF000000f800".toLowerCase());
  assert.equal(decodeCharacterAppearance(naked).wings, null);
  assert.equal(decodeCharacterAppearance(naked).helper, null);
  for (let wing = 0; wing <= 6; wing++) {
    const data = Buffer.alloc(760, 255);
    data[70] = (384 + wing) & 255;
    data[77] = 128;
    h.Inventory = data.toString("hex");
    assert.equal(decodeCharacterAppearance(appearance(h)).wings, 0x310 + wing);
  }
});
test("redirected clicks use reachable timed progress, never the previous destination as current position", () => {
  let now = 0;
  const terrain = Buffer.alloc(65536),
    world = new World(new Map([[0, terrain]]), () => now),
    sent: Buffer[] = [];
  const actor: Actor = {
    id: 4800,
    hero: hero(),
    account: "test",
    epoch: "test",
    revision: 0,
    visible: new Set(),
    send: (b) => sent.push(b),
    disconnect: () => {},
  };
  world.add(actor);
  world.move(actor, route(100, 100, 10));
  assert.equal(sent.at(-1)![2], 0x10);
  assert.equal(sent.at(-1)![5], 110);
  assert.equal(actor.hero.MapPosX, 100, "ACK must not teleport server state to future destination");
  now = 800;
  world.tick();
  assert.equal(actor.hero.MapPosX, 102);
  // The renderer has progressed to103 while the native400ms simulation is at102.
  world.move(actor, route(103, 100, 7));
  assert.equal(sent.at(-1)![2], 0x10);
  assert.equal(actor.hero.MapPosX, 103);
  now = 1600;
  world.move(actor, route(106, 100, 4));
  assert.equal(sent.at(-1)![2], 0x10);
  assert.equal(actor.hero.MapPosX, 106);
  now = 3200;
  world.tick();
  assert.equal(actor.hero.MapPosX, 110);
  // Long routes do not lose their elapsed walking credit at the three-cell bank cap.
  world.move(actor, route(110, 100, 13));
  now += 3200;
  world.move(actor, route(122, 100, 3));
  assert.equal(sent.at(-1)![2], 0x10);
  assert.equal(actor.hero.MapPosX, 122);
  // A position report must be validated/stored rather than answered with a future endpoint.
  world.setPosition(actor, Buffer.from([0xc1, 5, 0x11, 122, 100]));
  assert.equal(sent.at(-1)![5], 122);
  const before = actor.hero.MapPosX;
  world.move(actor, route(200, 100, 3));
  assert.equal(sent.at(-1)![2], 0x11);
  assert.equal(actor.hero.MapPosX, before);
  // A wall separating even nearby coordinates cannot be crossed by replacement origins.
  for (let y = 0; y < 256; y++) terrain[y * 256 + 123] = 4;
  now += 10000;
  world.move(actor, route(124, 100, 1));
  assert.equal(sent.at(-1)![2], 0x11);
  assert.equal(actor.hero.MapPosX, before);
});
test("changing routes cannot reset movement time debt; diagonal simulation takes520ms", () => {
  let now = 0;
  const world = new World(new Map([[0, Buffer.alloc(65536)]]), () => now),
    sent: Buffer[] = [];
  const actor: Actor = {
    id: 4800,
    hero: hero(),
    account: "test",
    epoch: "test",
    revision: 0,
    visible: new Set(),
    send: (b) => sent.push(b),
    disconnect: () => {},
  };
  world.add(actor);
  world.move(actor, route(100, 100, 10));
  world.move(actor, route(101, 100, 10));
  world.move(actor, route(102, 100, 10));
  world.move(actor, route(103, 100, 10));
  assert.equal(sent.at(-1)![2], 0x11);
  assert.equal(actor.hero.MapPosX, 102);
  now = 1000;
  world.tick();
  const x = actor.hero.MapPosX,
    y = actor.hero.MapPosY;
  world.move(actor, route(x, y, 1, 4));
  now += 519;
  world.tick();
  assert.equal(actor.hero.MapPosX, x);
  now++;
  world.tick();
  assert.equal(actor.hero.MapPosX, x + 1);
  assert.equal(actor.hero.MapPosY, y + 1);
});
test("refused lethal intent resumes its held route without turning SQL wait time into movement credit", async () => {
  let now = 0;
  const world = new World(new Map([[0, Buffer.alloc(65536)]]), () => now),
    actor: Actor = {
      id: 4800,
      hero: hero(),
      account: "Audio",
      epoch: "held",
      revision: 0,
      visible: new Set(),
      send() {},
      disconnect() {},
    };
  try {
    world.add(actor);
    world.move(actor, route(100, 100, 2));
    now = 100;
    const release = world.holdForLethal(actor);
    assert.throws(() => world.holdForLethal(actor), /Concurrent lethal/);
    now = 1000;
    world.tick();
    assert.equal(actor.hero.MapPosX, 100);
    release();
    now = 1299;
    world.tick();
    assert.equal(actor.hero.MapPosX, 100);
    now = 1300;
    world.tick();
    assert.equal(actor.hero.MapPosX, 101);
    now = 1700;
    world.tick();
    assert.equal(actor.hero.MapPosX, 102);
  } finally {
    await world.close();
  }
});
