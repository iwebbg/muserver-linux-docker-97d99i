import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { nativePostgres } from "../../../tools/testing/native-postgres.mjs";
import { createDatabase } from "../../dataserver/src/database/client.ts";
import { migrateDatabase } from "../../dataserver/src/database/migrations.ts";
import { Sessions } from "../src/sessions.ts";
import { createAuthServer } from "../src/server.ts";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import assert from "node:assert/strict";
const secret = "isolated-auth-test-secret-never-used-outside-tests";
test("durable login leases serialize competing owners and survive retries/restarts", { timeout: 30000 }, async () => {
  const pg = await nativePostgres(),
    database = createDatabase(pg.connection, 4);
  const sessions = new Sessions(database, secret);
  const input = {
    account: "AuDiO",
    password: "TestPass",
    owner: randomUUID(),
    connection: randomUUID(),
    ip: "127.0.0.1",
    server: "MU Test",
  };
  let app: ReturnType<typeof createAuthServer> | undefined;
  try {
    await migrateDatabase(database);
    await database("MEMB_INFO").insert({
      memb___id: "Audio",
      memb__pwd: "TestPass",
      memb_name: "Test",
      sno__numb: "0000000000000",
      bloc_code: "0",
      ctl1_code: "0",
    });
    await assert.rejects(
      database("MEMB_INFO").insert({
        memb___id: "audio",
        memb__pwd: "other",
        memb_name: "Test",
        sno__numb: "0000000000000",
        bloc_code: "0",
        ctl1_code: "0",
      }),
      { code: "23505" },
    );
    assert.deepEqual(await sessions.login({ ...input, account: "missing" }), { result: 2 });
    assert.deepEqual(await sessions.login({ ...input, password: "testpass" }), { result: 0 });
    await database("MEMB_INFO").update({ bloc_code: "1" });
    assert.deepEqual(await sessions.login(input), { result: 5 });
    await database("MEMB_INFO").update({ bloc_code: "0" });
    const replies = await Promise.all(
      Array.from({ length: 12 }, () => sessions.login({ ...input, connection: randomUUID() })),
    );
    const accepted = replies.filter((reply) => reply.result === 1);
    assert.equal(accepted.length, 1);
    assert.equal(replies.filter((reply) => reply.result === 3).length, 11);
    const stored = await database.withSchema("mu_runtime").table("session_leases").first();
    const winning = { ...input, account: "audio", connection: stored.connection_id };
    const retry = await new Sessions(database, secret).login(winning);
    assert.equal(retry.result, 1);
    if (retry.result !== 1) throw Error("missing lease");
    assert.equal(retry.account, "Audio");
    assert.equal(retry.token, accepted[0]!.token);
    const lease = { account: retry.account, owner: input.owner, connection: stored.connection_id, token: retry.token };
    assert.equal(await sessions.renew({ ...lease, token: "a".repeat(64) }), false);
    assert.equal(await sessions.renew(lease), true);
    assert.equal((await database("MEMB_STAT").first())!.ConnectStat, 1);
    assert.equal(await sessions.release(lease), true);
    assert.equal((await database("MEMB_STAT").first())!.ConnectStat, 0);
    const next = await sessions.login(input);
    assert.equal(next.result, 1);
    if (next.result !== 1) throw Error("missing new lease");
    assert.equal(await sessions.release(lease), false, "old disconnect must not clear a new owner");
    assert.equal((await database("MEMB_STAT").first())!.ConnectStat, 1);
    await database
      .withSchema("mu_runtime")
      .table("session_leases")
      .update({ expires_at: new Date(0) });
    assert.equal(await sessions.renew({ ...input, token: next.token }), false);
    assert.equal(await sessions.expire(), 1);
    assert.equal((await database("MEMB_STAT").first())!.ConnectStat, 0);
    // Respect an external legacy server's online flag; no global reset at restart.
    await database("MEMB_STAT").update({ ConnectStat: 1 });
    assert.deepEqual(await sessions.login(input), { result: 3 });
    await database("MEMB_STAT").update({ ConnectStat: 0 });
    app = createAuthServer(sessions, secret, () => database.raw("SELECT 1"));
    app.server.listen(0, "127.0.0.1");
    await once(app.server, "listening");
    const address = app.server.address();
    assert.ok(address && typeof address !== "string");
    const base = `http://127.0.0.1:${address.port}`;
    assert.equal((await fetch(base + "/health")).status, 401);
    const headers = { authorization: `Bearer ${secret}`, "content-type": "application/json" };
    assert.equal((await fetch(base + "/health", { headers })).status, 200);
    const result = await (
      await fetch(base + "/login", { method: "POST", headers, body: JSON.stringify(input) })
    ).json();
    assert.equal(result.result, 1);
    assert.equal(result.account, "Audio");
    assert.equal(JSON.stringify(result).includes("TestPass"), false);
    const released = await (
      await fetch(base + "/release", {
        method: "POST",
        headers,
        body: JSON.stringify({ ...input, account: result.account, token: result.token }),
      })
    ).json();
    assert.deepEqual(released, { ok: true });
  } finally {
    await app?.close();
    await database.destroy();
    await pg.close();
  }
});
