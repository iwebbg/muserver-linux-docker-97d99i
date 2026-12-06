import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isTradeCancel,
  parseTradeAnswer,
  parseTradeMoney,
  parseTradeReady,
  parseTradeRequest,
  tradeInvitationPacket,
  tradeMoneyResultPacket,
  tradeOkPacket,
  tradeOtherAddPacket,
  tradeOtherDelPacket,
  tradeOtherMoneyPacket,
  tradeResponsePacket,
  tradeResultPacket,
} from "../src/trade-packets.ts";
import { source } from "./world-fixture.ts";
test("server trade packets match the source layouts and the unchanged web client decoders", async () => {
  const { decodeTradeInvitation, decodeTradeResponse } = await source("/packages/protocol/src/trade.ts"),
    { decodeTradeEvent } = await source("/packages/protocol/src/trade-lifecycle.ts");
  const invitation = tradeInvitationPacket("Seller");
  assert.equal(invitation.length, 13);
  assert.equal(
    Buffer.from(decodeTradeInvitation(invitation, { sequence: 1 }).nameBytes).toString("ascii", 0, 6),
    "Seller",
  );
  const response = tradeResponsePacket(1, "Buyer", 123, 7),
    decoded = decodeTradeResponse(response);
  assert.equal(decoded.result, 1);
  assert.equal(Buffer.from(decoded.nameBytes).toString("ascii", 0, 5), "Buyer");
  assert.equal(decoded.level, 123);
  assert.equal(decoded.rawPartnerField, 7);
  assert.deepEqual(decodeTradeEvent(tradeOtherDelPacket(31)), { kind: "peer-item-removed", slot: 31 });
  const item = Buffer.from([193, 0x28, 20, 0, 0, 1, 2, 128, 17, 29]),
    offer = decodeTradeEvent(tradeOtherAddPacket(5, item));
  assert.equal(offer.kind, "peer-item");
  assert.deepEqual(
    [offer.item.slot, offer.item.definition, offer.item.level, offer.item.durability, offer.item.options],
    [5, 449, 5, 20, 128],
  );
  assert.deepEqual(decodeTradeEvent(tradeMoneyResultPacket(1)), { kind: "money-result", result: 1 });
  assert.deepEqual(decodeTradeEvent(tradeOtherMoneyPacket(100_000_000)), {
    kind: "peer-money",
    rawPadding: 0,
    money: 100_000_000,
  });
  for (const flag of [0, 1, 2])
    assert.deepEqual(decodeTradeEvent(tradeOkPacket(flag)), { kind: "ready", result: flag });
  for (const result of [0, 1, 2, 3])
    assert.deepEqual(decodeTradeEvent(tradeResultPacket(result)), { kind: "finished", result });
  for (const bad of [
    () => tradeInvitationPacket("has space"),
    () => tradeResponsePacket(4, "A", 1, 0),
    () => tradeOtherDelPacket(32),
    () => tradeOtherAddPacket(0, Buffer.alloc(9)),
    () => tradeOtherMoneyPacket(100_000_001),
    () => tradeOkPacket(3),
    () => tradeResultPacket(4),
    () => tradeMoneyResultPacket(2),
  ])
    assert.throws(bad);
});
test("client trade packets are accepted only with their documented wire type and field ranges", () => {
  assert.equal(parseTradeRequest(Buffer.from([0xc1, 5, 0x36, 0x12, 0xc0]), 0xc3), 4800);
  assert.throws(() => parseTradeRequest(Buffer.from([0xc1, 5, 0x36, 0x12, 0xc0]), 0xc1));
  assert.throws(() => parseTradeRequest(Buffer.from([0xc1, 5, 0x36, 0x15, 0xe0]), 0xc3));
  assert.equal(parseTradeAnswer(Buffer.from([0xc1, 4, 0x37, 1]), 0xc1), true);
  assert.equal(parseTradeAnswer(Buffer.from([0xc1, 4, 0x37, 0]), 0xc1), false);
  assert.throws(() => parseTradeAnswer(Buffer.from([0xc1, 4, 0x37, 2]), 0xc1));
  assert.throws(() => parseTradeAnswer(Buffer.from([0xc1, 4, 0x37, 1]), 0xc3));
  assert.equal(parseTradeMoney(Buffer.from([0xc1, 8, 0x3a, 0, 0x40, 0x42, 0x0f, 0]), 0xc1), 1_000_000);
  assert.throws(() => parseTradeMoney(Buffer.from([0xc1, 8, 0x3a, 0, 0, 0, 0, 0]), 0xc3));
  assert.equal(parseTradeReady(Buffer.from([0xc1, 4, 0x3c, 1]), 0xc3), true);
  assert.throws(() => parseTradeReady(Buffer.from([0xc1, 4, 0x3c, 1]), 0xc1));
  assert.throws(() => parseTradeReady(Buffer.from([0xc1, 4, 0x3c, 2]), 0xc3));
  assert.equal(isTradeCancel(Buffer.from([0xc1, 3, 0x3d]), 0xc3), true);
  assert.equal(isTradeCancel(Buffer.from([0xc1, 3, 0x3d]), 0xc1), false);
});
