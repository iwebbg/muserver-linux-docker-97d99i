import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { World, type Actor } from "../src/world.ts";
import { wornWing } from "../src/wing-wear.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { characterTemplate } from "../../dataserver/src/character-template.ts";
function fixture() {
  let now = 0;
  const world = new World(
    new Map([[0, Buffer.alloc(65536)]]),
    () => now,
    undefined,
    readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }),
  );
  let next = 4800;
  const make = (name: string, wing: number[] | null) => {
    const inventory = Buffer.alloc(760, 255);
    if (wing) Buffer.from(wing).copy(inventory, 70);
    const calls = { count: 0 },
      actor: Actor = {
        id: next++,
        account: name,
        epoch: randomUUID(),
        hero: {
          ...characterTemplate(16)!,
          Name: name,
          Class: 16,
          cLevel: 100,
          Life: 50,
          MaxLife: 100,
          MapNumber: 0,
          MapPosX: 100,
          MapPosY: 100,
          MapDir: 0,
          PkLevel: 3,
          CtlCode: 0,
          DbVersion: 1,
          Inventory: inventory.toString("hex"),
          MagicList: Buffer.alloc(60, 255).toString("hex"),
          Quest: "ff".repeat(50),
        } as Actor["hero"],
        revision: 0,
        visible: new Set(),
        send() {},
        disconnect() {},
        wingWear: () => void calls.count++,
      };
    world.add(actor);
    return Object.assign(actor, { calls });
  };
  return {
    world,
    make,
    async run(seconds: number) {
      for (let i = 0; i < seconds; i++) {
        now += 1000;
        world.tick();
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
    },
  };
}
const wing = (id: number, durability: number, additional = 0) => [
  id & 255,
  additional & 3,
  durability,
  0,
  0,
  0,
  0,
  ((id >> 1) & 128) | (additional >= 4 ? 64 : 0),
  17,
  29,
];
test("the wing wears one point after 565 ten-second calls and the counter restarts", async () => {
  const f = fixture(),
    winged = f.make("Winged", wing(386, 20)),
    bare = f.make("Bare", null),
    spent = f.make("Spent", wing(385, 0)),
    second = f.make("Second", wing(391, 20));
  await f.run(5649);
  assert.equal(winged.calls.count, 0, "564 counted calls are not enough");
  await f.run(1);
  assert.equal(winged.calls.count, 1, "the 565th call (second 5650) wears one point");
  await f.run(5649);
  assert.equal(winged.calls.count, 1, "the counter restarted");
  await f.run(1);
  assert.equal(winged.calls.count, 2);
  assert.deepEqual([bare.calls.count, spent.calls.count, second.calls.count], [0, 0, 0]);
  await f.world.close();
});
test("wornWing recognizes only supported wings (12/0..6) that still have durability", () => {
  const hex = (bytes: number[]) => Buffer.concat([Buffer.alloc(70, 255), Buffer.from(bytes)]).toString("hex");
  assert.equal(wornWing(hex(wing(384, 1))), true);
  assert.equal(wornWing(hex(wing(386, 200))), true);
  assert.equal(wornWing(hex(wing(386, 0))), false);
  assert.equal(wornWing(hex(wing(387, 20))), true);
  assert.equal(wornWing(hex(wing(390, 20))), true);
  assert.equal(wornWing(hex(wing(391, 20))), false);
  assert.equal(wornWing(Buffer.alloc(760, 255).toString("hex")), false);
});
test("Fairy Wings regenerate their option percent of MaxLife every seventh second outside resting and never on the dead", async () => {
  const { wingRegenerationPercent } = await import("../src/wing-regeneration.ts");
  const f = fixture(),
    fairy = f.make("Fairy", wing(384, 20, 2)), // +2 option = 2%
    plain = f.make("Plain", wing(384, 20)),
    heaven = f.make("Heaven", wing(385, 20, 2)),
    dead = f.make("Dead", wing(384, 20, 2)),
    resting = f.make("Resting", wing(384, 20, 2)),
    full = f.make("Full", wing(384, 20, 2));
  const gains = new Map<string, number[]>();
  for (const a of [fairy, plain, heaven, dead, resting, full])
    a.healed = async (heal) => {
      gains.set(a.hero.Name, [...(gains.get(a.hero.Name) ?? []), heal]);
      a.hero.Life = Math.min(a.hero.MaxLife, a.hero.Life + heal);
      return true;
    };
  [fairy, plain, heaven, dead, resting, full].forEach((a) => (a.hero.MaxLife = 150));
  dead.hero.Life = 0;
  resting.rest = 108;
  full.hero.Life = 150;
  await f.run(6);
  assert.equal(gains.size, 0, "six counted seconds are not enough");
  await f.run(1);
  assert.deepEqual([...gains.keys()], ["Fairy"], "only the winged, living, non-resting, wounded player regenerates");
  assert.deepEqual(gains.get("Fairy"), [3], "2% of 150");
  await f.run(7);
  assert.deepEqual(gains.get("Fairy"), [3, 3]);
  assert.equal(wingRegenerationPercent(Buffer.alloc(760, 255).toString("hex")), 0);
  const worn = (bytes: number[]) => Buffer.concat([Buffer.alloc(70, 255), Buffer.from(bytes)]).toString("hex");
  const picked = (bytes: number[]) => {
    bytes[7]! |= 0x20;
    return bytes;
  };
  assert.equal(wingRegenerationPercent(worn(wing(388, 20, 3))), 3, "12/4 regenerates without the 0x20 bit");
  assert.equal(wingRegenerationPercent(worn(picked(wing(388, 20, 3)))), 0, "...and picks magic with it");
  assert.equal(wingRegenerationPercent(worn(picked(wing(387, 20, 2)))), 2, "12/3 regenerates with the 0x20 bit");
  assert.equal(wingRegenerationPercent(worn(wing(387, 20, 2))), 0, "...and adds damage without it");
  assert.equal(wingRegenerationPercent(worn(wing(390, 20, 2))), 0, "12/6 never regenerates");
  const { wingBonus, withWingBonus } = await import("../src/wing-bonus.ts");
  const bonus = (id: number, level: number, flags: number) => {
    const bytes = wing(id, 20);
    bytes[1]! |= level << 3;
    bytes[7]! |= flags;
    return worn(bytes);
  };
  assert.deepEqual(wingBonus(bonus(387, 0, 1)), { life: 50, mana: 0 });
  assert.deepEqual(wingBonus(bonus(390, 3, 3)), { life: 65, mana: 65 });
  assert.deepEqual(wingBonus(bonus(386, 0, 3)), { life: 0, mana: 0 }, "first generation has no such bits");
  assert.deepEqual(wingBonus(bonus(388, 0, 4)), { life: 0, mana: 0 }, "the +1% damage bit adds no vitals");
  const hero = { Inventory: bonus(387, 2, 1), MaxLife: 200, MaxMana: 100 };
  assert.deepEqual([withWingBonus(hero).MaxLife, withWingBonus(hero).MaxMana], [260, 100]);
  assert.equal(wornWing(bonus(387, 0, 3)), true);
  await f.world.close();
});
