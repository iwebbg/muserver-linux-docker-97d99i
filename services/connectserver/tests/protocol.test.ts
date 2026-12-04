import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import assert from "node:assert/strict";
import { test } from "node:test";
import { PacketFramer } from "../src/protocol/framing.ts";
import { ConnectSession, parseRealms, serverList } from "../src/protocol/connect.ts";
const realm = { code: 513, host: "203.0.113.7", port: 55901, load: 42, online: true };
test("all split points preserve C1/C2 frames and coalesced order", () => {
  const packets = [Buffer.from("c104f402", "hex"), serverList([realm])],
    all = Buffer.concat(packets);
  for (let at = 0; at <= all.length; at++) {
    const framer = new PacketFramer();
    assert.deepEqual([...framer.push(all.subarray(0, at)), ...framer.push(all.subarray(at))], packets);
  }
  const framer = new PacketFramer();
  const frames: Buffer[] = [];
  for (const byte of all) frames.push(...framer.push(Buffer.from([byte])));
  assert.deepEqual(frames, packets);
});
test("reject malformed, encrypted, oversize and flooding input", () => {
  for (const hex of ["c102", "c20002", "c300", "c2ffff", "0000"])
    assert.throws(() => new PacketFramer().push(Buffer.from(hex, "hex")));
  assert.throws(() => new PacketFramer().push(Buffer.alloc(1028).fill(Buffer.from("c104f402", "hex"))));
});
test("list/redirect golden bytes preserve raw LE code, BE size, IPv4 and LE port", () => {
  const session = new ConnectSession([realm, { ...realm, code: 0, online: false }]);
  assert.equal(session.receive(Buffer.from("c104f402", "hex")).toString("hex"), "c2000af4020101022acc");
  const redirect = session.receive(Buffer.from("c106f4030102", "hex"));
  assert.equal(redirect.toString("hex"), "c116f4033230332e302e3131332e3700000000005dda");
  assert.throws(() => session.receive(Buffer.from("c104f402", "hex")));
});
test("selection before list, unknown/offline codes and invalid configuration fail", () => {
  assert.throws(() => new ConnectSession([realm]).receive(Buffer.from("c106f4030102", "hex")));
  const s = new ConnectSession([realm]);
  s.receive(Buffer.from("c104f402", "hex"));
  assert.throws(() => s.receive(Buffer.from("c106f4030000", "hex")));
  for (const input of [
    [realm, realm],
    [{ ...realm, host: "gameserver" }],
    [{ ...realm, load: 101 }],
    [{ ...realm, code: -1 }],
  ])
    assert.throws(() => parseRealms(input));
  assert.equal(new ConnectSession([]).receive(Buffer.from("c104f402", "hex")).toString("hex"), "c20006f40200");
});
