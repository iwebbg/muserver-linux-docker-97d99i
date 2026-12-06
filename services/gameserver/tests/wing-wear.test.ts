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
    run(seconds: number) {
      for (let i = 0; i < seconds; i++) {
        now += 1000;
        world.tick();
      }
    },
  };
}
const wing = (id: number, durability: number) => [id & 255, 0, durability, 0, 0, 0, 0, (id >> 1) & 128, 17, 29];
test("the wing wears one point after 565 ten-second calls and the counter restarts", async () => {
  const f = fixture(),
    winged = f.make("Winged", wing(386, 20)),
    bare = f.make("Bare", null),
    spent = f.make("Spent", wing(385, 0)),
    second = f.make("Second", wing(387, 20));
  f.run(5649);
  assert.equal(winged.calls.count, 0, "564 counted calls are not enough");
  f.run(1);
  assert.equal(winged.calls.count, 1, "the 565th call (second 5650) wears one point");
  f.run(5649);
  assert.equal(winged.calls.count, 1, "the counter restarted");
  f.run(1);
  assert.equal(winged.calls.count, 2);
  assert.deepEqual([bare.calls.count, spent.calls.count, second.calls.count], [0, 0, 0]);
  await f.world.close();
});
test("wornWing recognizes only the first-generation wings that still have durability", () => {
  const hex = (bytes: number[]) => Buffer.concat([Buffer.alloc(70, 255), Buffer.from(bytes)]).toString("hex");
  assert.equal(wornWing(hex(wing(384, 1))), true);
  assert.equal(wornWing(hex(wing(386, 200))), true);
  assert.equal(wornWing(hex(wing(386, 0))), false);
  assert.equal(wornWing(hex(wing(387, 20))), false);
  assert.equal(wornWing(Buffer.alloc(760, 255).toString("hex")), false);
});
