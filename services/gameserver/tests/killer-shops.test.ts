import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { World } from "../src/world.ts";
test("a murderer reaches a merchant only while AllowKillersToUseShops is on", () => {
  const world = new World(new Map([[0, Buffer.alloc(65536)]])),
    npc = { id: 1, definition: 254, map: 0, x: 118, y: 113, direction: 3, shop: 2 };
  world.merchants.set(1, npc);
  const actor = (PkLevel: number) =>
    ({
      id: 4800,
      hero: { Name: "Killer", MapNumber: 0, MapPosX: 118, MapPosY: 114, MapDir: 3, Life: 60, PkLevel },
    }) as any;
  assert.equal(world.merchant(actor(4), 1), npc, "a commoner PK is served");
  assert.equal(world.merchant(actor(5), 1), null, "a murderer is refused by default");
  assert.equal(world.merchant(actor(6), 1), null);
  world.allowKillersToUseShops = true;
  assert.equal(world.merchant(actor(5), 1), npc);
  assert.equal(world.merchant(actor(6), 1), npc);
  assert.equal(
    world.merchant({ ...actor(6), hero: { ...actor(6).hero, MapNumber: 3 } }, 1),
    null,
    "distance/map rules stay",
  );
});
