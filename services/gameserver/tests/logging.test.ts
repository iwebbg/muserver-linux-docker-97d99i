import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { createLogger as game } from "../src/logger.ts";
import { createLogger as auth } from "../../authserver/src/logger.ts";
import { createLogger as data } from "../../dataserver/src/logger.ts";
import { createLogger as connect } from "../../connectserver/src/logger.ts";
test("all service loggers exclude credentials, packets and raw errors at every log level", () => {
  for (const factory of [game, auth, data, connect]) {
    const lines: string[] = [];
    const log = factory((line) => lines.push(line), "debug");
    log("debug", "test_event", {
      connection: "safe-id",
      account: "Audio",
      password: "SECRET_PASSWORD",
      token: "SECRET_TOKEN",
      authorization: "SECRET_AUTH",
      packet: Buffer.from("SECRET_WIRE"),
      body: { password: "SECRET_BODY" },
      error: new Error("SECRET_SQL"),
      status: 200,
      character: "Hero\nforged line",
      durationMs: NaN,
    });
    assert.equal(lines.length, 1);
    assert.equal(lines[0]!.split("\n").length, 2);
    assert.ok(!lines[0]!.includes("SECRET"));
    const row = JSON.parse(lines[0]!);
    assert.equal(row.connection, "safe-id");
    assert.equal(row.level, "debug");
    assert.equal(row.status, 200);
    assert.equal(row.character, "Hero\nforged line");
    assert.ok(Number.isFinite(Date.parse(row.timestamp)));
    assert.ok(!("durationMs" in row));
    const info = factory((line) => lines.push(line), "info");
    info("debug", "suppressed");
    assert.equal(lines.length, 1);
    info("error", "visible");
    assert.equal(lines.length, 2);
  }
});
