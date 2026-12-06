import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isPartyRosterRequest,
  parsePartyAnswer,
  parsePartyRemove,
  parsePartyRequest,
  partyLifePacket,
  partyRemovedPacket,
  partyRequestPacket,
  partyResultPacket,
  partyRosterPacket,
} from "../src/party-packets.ts";
import { source } from "./world-fixture.ts";
test("server party packets match the source layouts and the unchanged web client decoders", async () => {
  const { decodePartyInvitation, decodePartyResult } = await source("/packages/protocol/src/party-invitation.ts"),
    { decodePartyRoster, decodePartyLife, decodePartyRemoved } = await source("/packages/protocol/src/party-roster.ts");
  assert.equal(partyRequestPacket(4800).toString("hex"), "c1054012c0");
  assert.equal(decodePartyInvitation(partyRequestPacket(4801)), 4801);
  for (const code of [0, 1, 2, 3, 4, 5]) assert.equal(decodePartyResult(partyResultPacket(code)), code);
  assert.throws(() => partyResultPacket(6));
  const rows = [
    { name: "Leader", slot: 0, map: 0, x: 130, y: 120, life: 99.9, maxLife: 200 },
    { name: "Second", slot: 1, map: 2, x: 5, y: 6, life: 1, maxLife: 1 },
  ];
  const roster = partyRosterPacket(rows);
  assert.equal(roster.length, 5 + 48);
  assert.deepEqual([...roster.subarray(0, 5)], [0xc1, 53, 0x42, 1, 2]);
  assert.deepEqual(
    decodePartyRoster(roster).map((m: any) => [m.name, m.partyIndex, m.map, m.x, m.y, m.life, m.maxLife]),
    [
      ["Leader", 0, 0, 130, 120, 99, 200],
      ["Second", 1, 2, 5, 6, 1, 1],
    ],
  );
  assert.deepEqual([...partyRosterPacket([])], [0xc1, 5, 0x42, 0, 0]);
  assert.throws(() => partyRosterPacket(Array(6).fill(rows[0])));
  assert.deepEqual([...partyRemovedPacket()], [0xc1, 3, 0x43]);
  assert.doesNotThrow(() => decodePartyRemoved(partyRemovedPacket()));
  const life = partyLifePacket([
    { slot: 0, life: 100, maxLife: 100 },
    { slot: 3, life: 55, maxLife: 100 },
    { slot: 4, life: 0, maxLife: 100 },
  ]);
  assert.deepEqual([...life], [0xc1, 7, 0x44, 3, 0x0a, 0x35, 0x40]);
  assert.deepEqual(
    decodePartyLife(life).map((r: any) => [r.row, r.steps]),
    [
      [0, 10],
      [3, 5],
      [4, 0],
    ],
  );
});
test("client party requests are accepted only in their original wire form", () => {
  assert.equal(parsePartyRequest(Buffer.from([0xc1, 5, 0x40, 0x12, 0xc0]), 0xc3), 4800);
  assert.throws(() => parsePartyRequest(Buffer.from([0xc1, 5, 0x40, 0x12, 0xc0]), 0xc1), "plain C1 is refused");
  assert.throws(() => parsePartyRequest(Buffer.from([0xc1, 5, 0x40, 0x16, 0xe0]), 0xc3), "index 5600");
  assert.deepEqual(parsePartyAnswer(Buffer.from([0xc1, 6, 0x41, 1, 0x12, 0xc0]), 0xc3), {
    accept: true,
    inviter: 4800,
  });
  assert.deepEqual(parsePartyAnswer(Buffer.from([0xc1, 6, 0x41, 0, 0, 5]), 0xc3), { accept: false, inviter: 5 });
  assert.throws(() => parsePartyAnswer(Buffer.from([0xc1, 6, 0x41, 2, 0, 5]), 0xc3));
  assert.throws(() => parsePartyAnswer(Buffer.from([0xc1, 6, 0x41, 1, 0, 5]), 0xc1));
  assert.equal(isPartyRosterRequest(Buffer.from([0xc1, 3, 0x42]), 0xc1), true);
  assert.equal(isPartyRosterRequest(Buffer.from([0xc1, 3, 0x42]), 0xc3), false);
  assert.equal(parsePartyRemove(Buffer.from([0xc1, 4, 0x43, 4]), 0xc1), 4);
  assert.throws(() => parsePartyRemove(Buffer.from([0xc1, 4, 0x43, 5]), 0xc1));
  assert.throws(() => parsePartyRemove(Buffer.from([0xc1, 4, 0x43, 1]), 0xc3));
});
