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
  const make = (name: string, level = 100, x = 100) => {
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
  return { world, make, time: (v: number) => (now = v) };
}
test("an accepted invitation creates a party with the inviter as leader and rosters both", async () => {
  const { world, make } = fixture(),
    a = make("Leader"),
    b = make("Member");
  world.parties.request(a, b.id);
  assert.deepEqual(b.of(0x40), [[0xc1, 5, 0x40, a.id >> 8, a.id & 255]]);
  world.parties.answer(b, true, a.id);
  for (const actor of [a, b]) {
    const roster = actor.packets.filter((p) => p[2] === 0x42).at(-1)!;
    assert.equal(roster[4], 2);
    assert.equal(roster.subarray(5, 11).toString("ascii").replace(/\0/g, ""), "Leader");
    assert.equal(roster.subarray(29, 35).toString("ascii").replace(/\0/g, ""), "Member");
    assert.equal(roster[15], 0, "leader slot 0");
    assert.equal(roster[39], 1, "second slot");
    assert.equal(roster.readInt32LE(21), 50, "life");
    assert.equal(roster.readInt32LE(25), 100, "max life");
  }
  assert.equal(world.parties.sameParty(a, b), true);
  await world.close();
});
test("refusals: distance, unknown target, busy, party membership, level gap, repeated requests", async () => {
  const { world, make } = fixture(),
    a = make("A", 100),
    far = make("Far", 100, 200),
    busy = make("Busy"),
    high = make("High", 400),
    b = make("B"),
    c = make("C");
  world.parties.request(a, 5000);
  assert.deepEqual(a.results(), [3], "unknown actor");
  world.parties.request(a, far.id);
  assert.deepEqual(a.results(), [3, 3], "the invitee must be nearby (the source accepted any index)");
  busy.busy = () => true;
  world.parties.request(a, busy.id);
  assert.equal(a.results().at(-1), 0);
  world.parties.request(a, high.id);
  assert.equal(a.results().at(-1), 5, "400 - 100 > 130");
  world.parties.request(a, b.id);
  world.parties.request(a, c.id);
  assert.equal(b.of(0x40).length, 1);
  assert.equal(c.of(0x40).length, 0, "one open request at a time");
  world.parties.request(c, b.id);
  assert.equal(c.results().at(-1), 0, "the invitee is already answering someone else");
  world.parties.answer(b, true, a.id);
  world.parties.request(c, b.id);
  assert.equal(c.results().at(-1), 4, "already in a party");
  world.parties.request(b, c.id);
  assert.equal(b.results().at(-1), 0, "only the leader may invite");
  assert.equal(b.of(0x40).length, 1);
  assert.equal(c.of(0x40).length, 0, "no invitation reached C from a non-leader");
  await world.close();
});
test("decline, timeout and forged answers", async () => {
  const { world, make, time } = fixture(),
    a = make("A"),
    b = make("B"),
    c = make("C");
  world.parties.request(a, b.id);
  world.parties.answer(c, true, a.id);
  assert.equal(world.parties.isMember(a) || world.parties.isMember(c), false, "C has no request from A");
  world.parties.answer(b, false, a.id);
  assert.equal(a.results().at(-1), 1, "declined");
  world.parties.request(a, b.id);
  time(4999);
  world.tick();
  assert.equal(a.results().length, 1);
  time(5000);
  world.tick();
  assert.equal(a.results().at(-1), 0, "cancelled after 5 s");
  world.parties.answer(b, true, a.id);
  assert.equal(world.parties.isMember(b), false, "a late answer joins nothing");
  world.parties.request(a, b.id);
  world.parties.answer(b, true, a.id);
  assert.equal(world.parties.isMember(a), true);
  await world.close();
});
test("five members at most; removal rules; leaving the world and disbanding", async () => {
  const { world, make } = fixture(),
    all = ["L", "M1", "M2", "M3", "M4", "M5"].map((n) => make(n)),
    [l, m1, m2, m3, m4, m5] = all as [
      (typeof all)[0],
      (typeof all)[0],
      (typeof all)[0],
      (typeof all)[0],
      (typeof all)[0],
      (typeof all)[0],
    ];
  for (const m of [m1, m2, m3, m4]) {
    world.parties.request(l, m.id);
    world.parties.answer(m, true, l.id);
  }
  world.parties.request(l, m5.id);
  world.parties.answer(m5, true, l.id);
  assert.equal(l.results().at(-1), 2, "party full");
  assert.equal(m5.results().at(-1), 2);
  assert.equal(world.parties.isMember(m5), false);
  m1.packets.length = 0;
  world.parties.remove(m1, 2);
  assert.equal(world.parties.isMember(m2), true, "a member cannot remove somebody else");
  world.parties.remove(l, 2);
  assert.equal(world.parties.isMember(m2), false);
  assert.deepEqual(m2.of(0x43), [[0xc1, 3, 0x43]]);
  assert.equal(m1.packets.filter((p) => p[2] === 0x42).at(-1)![4], 4, "the rest get a fresh roster");
  world.remove(m3);
  assert.equal(world.parties.isMember(m3), false);
  assert.equal(world.parties.isMember(l), true, "three left");
  world.parties.remove(m1, 1);
  assert.equal(world.parties.isMember(m1), false);
  assert.equal(world.parties.isMember(l) && world.parties.isMember(m4), true, "two members remain");
  l.packets.length = 0;
  m4.packets.length = 0;
  world.parties.remove(m4, world.parties.book.slotOf(m4)!);
  assert.equal(world.parties.isMember(m4) || world.parties.isMember(l), false, "two members: leaving ends it");
  assert.deepEqual(l.of(0x43), [[0xc1, 3, 0x43]]);
  assert.deepEqual(m4.of(0x43), [[0xc1, 3, 0x43]]);
  world.parties.roster(l);
  assert.deepEqual([...l.packets.at(-1)!], [0xc1, 5, 0x42, 0, 0], "no party: empty roster");
  await world.close();
});
test("every member receives the life summary once a second", async () => {
  const { world, make, time } = fixture(),
    a = make("A"),
    b = make("B");
  world.parties.request(a, b.id);
  world.parties.answer(b, true, a.id);
  a.packets.length = 0;
  time(1000);
  world.tick();
  assert.deepEqual(a.of(0x44), [[0xc1, 6, 0x44, 2, 0x05, 0x15]]);
  assert.equal(b.of(0x44).length, 1);
  time(1500);
  world.tick();
  assert.equal(a.of(0x44).length, 1, "not before another second");
  time(2000);
  world.tick();
  assert.equal(a.of(0x44).length, 2);
  await world.close();
});
