import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseNpcBuffers, readNpcBuffers } from "../src/config/npc-buffers.ts";
import { bufferMerchants, merchantPacket } from "../src/merchants.ts";
const row = (change: object = {}) => ({
  npc: 249,
  type: 2,
  map: 0,
  x: 10,
  y: 10,
  direction: 1,
  price: 100,
  vipOnly: 0,
  minLevel: 0,
  maxLevel: 0,
  minResets: 0,
  maxResets: 0,
  minGrandResets: 0,
  maxGrandResets: 0,
  message: "hi",
  ...change,
});
test("the shipped table is the 48 DarksTeam NPCBuffers.dat rows", async () => {
  const rows = await readNpcBuffers("config/commands");
  assert.equal(rows.length, 48);
  assert.deepEqual(rows[1], {
    ...row({ x: 167, y: 129, price: 100000 }),
    message: "Talk to me to get blessed with Mana Shield",
  });
  assert.deepEqual([...new Set(rows.map((r) => r.type))].sort(), [1, 2, 3, 4]);
});
test("rows are validated", () => {
  for (const bad of [
    {},
    { rows: [row({ type: 5 })] },
    { rows: [row({ direction: 8 })] },
    { rows: [row({ price: -1 })] },
    { rows: [row({ minLevel: 50, maxLevel: 10 })] },
    { rows: [row({ message: 5 })] },
    { rows: [row(), row()] },
  ])
    assert.throws(() => parseNpcBuffers(bad));
  assert.equal(parseNpcBuffers({ rows: [row(), row({ x: 11 })] }).length, 2);
});
test("buffer NPCs continue the merchant ids and cannot share a cell with another NPC", () => {
  const shop = { id: 3, definition: 253, map: 0, x: 10, y: 10, direction: 1, shop: 5 };
  assert.throws(() => bufferMerchants(parseNpcBuffers({ rows: [row()] }), [shop]));
  const [npc] = bufferMerchants(parseNpcBuffers({ rows: [row({ x: 12 })] }), [shop]);
  assert.equal(npc!.id, 4);
  assert.equal(npc!.shop, -1);
  assert.equal(npc!.buffer!.type, 2);
  const packet = merchantPacket([npc!]);
  assert.equal(packet.readUInt16BE(5), 4 | 0x8000);
  assert.equal(packet[7], 249);
});
