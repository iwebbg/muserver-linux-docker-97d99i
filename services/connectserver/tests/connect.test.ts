import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import assert from "node:assert/strict";
import { test } from "node:test";
import { connect } from "node:net";
import { once } from "node:events";
import { createConnectServer } from "../src/server.ts";
import { PacketFramer } from "../src/protocol/framing.ts";
test("real TCP hello, fragmented list and selection; malformed client is disconnected", { timeout: 5000 }, async () => {
  const app = createConnectServer([{ code: 0, host: "127.0.0.1", port: 55901, load: 0, online: true }]);
  app.server.listen(0, "127.0.0.1");
  await once(app.server, "listening");
  const address = app.server.address();
  assert.ok(address && typeof address !== "string");
  const socket = connect(address.port, "127.0.0.1");
  socket.on("error", () => {});
  try {
    const frames: Buffer[] = [],
      waiters: ((frame: Buffer) => void)[] = [];
    const framer = new PacketFramer();
    socket.on("data", (data) => {
      for (const frame of framer.push(data)) {
        const waiter = waiters.shift();
        if (waiter) waiter(frame);
        else frames.push(frame);
      }
    });
    const next = () =>
      frames.length ? Promise.resolve(frames.shift()!) : new Promise<Buffer>((yes) => waiters.push(yes));
    assert.equal((await next()).toString("hex"), "c1040001");
    socket.write(Buffer.from("c104", "hex"));
    socket.write(Buffer.from("f402", "hex"));
    assert.equal((await next()).toString("hex"), "c2000af40201000000cc");
    socket.write(Buffer.from("c106f4030000", "hex"));
    assert.equal((await next()).toString("hex"), "c116f4033132372e302e302e31000000000000005dda");
    const closed = once(socket, "close");
    socket.write(Buffer.from([0xc1, 2]));
    await closed;
  } finally {
    socket.destroy();
    await app.close();
  }
});
