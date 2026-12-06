import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { readKillerRules, readMaxOnline, readVaultMaxZen } from "../src/entry-notices.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
test("killer and vault Zen settings are validated", () => {
  assert.deepEqual({ ...readKillerRules({}) }, { move: false, shops: false });
  assert.deepEqual(
    { ...readKillerRules({ MU_ALLOW_KILLERS_TO_MOVE: "1", MU_ALLOW_KILLERS_TO_USE_SHOPS: "1" }) },
    { move: true, shops: true },
  );
  assert.throws(() => readKillerRules({ MU_ALLOW_KILLERS_TO_MOVE: "2" }), /MU_ALLOW_KILLERS_TO_MOVE/);
  assert.equal(readVaultMaxZen({}), 100000000);
  assert.throws(() => readVaultMaxZen({ MU_MAX_ZEN_IN_VAULT: "0" }), /MU_MAX_ZEN_IN_VAULT/);
});
test("MU_MAX_ONLINE is validated", () => {
  assert.equal(readMaxOnline({}), 100);
  assert.equal(readMaxOnline({ MU_MAX_ONLINE: "0" }), 0);
  for (const bad of ["-1", "x", "100001", "1.5"])
    assert.throws(() => readMaxOnline({ MU_MAX_ONLINE: bad }), /MU_MAX_ONLINE/);
});
test(
  "a login over MU_MAX_ONLINE gets the client's server-full reply and a freed slot admits the next",
  { timeout: 40000 },
  async () => {
    const f = await worldFixture({ gameOptions: { maxOnline: 1 } }),
      clients: any[] = [];
    try {
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        profile = await readBundledLoginProfile(clientRoot),
        open = async () => {
          const client = new NativeSession(
            { host: "127.0.0.1", port: f.csPort },
            profile,
            () => {},
            (name: string) => Buffer.from(name, "ascii"),
          );
          clients.push(client);
          await client.refresh();
          await client.chooseServer(0);
          await until(() => client.snapshot().phase === "login", "login ready");
          return client;
        };
      const first = await open();
      first.login("Audio", "TestPass");
      await until(() => first.snapshot().phase === "characters", "first admitted");
      const second = await open();
      second.login("Other", "TestPass");
      await until(() => second.snapshot().loginFailure === 4, "server-full reply");
      first.disconnect();
      await until(async () => {
        const third = await open();
        third.login("Other", "TestPass");
        await until(
          () =>
            ["characters", "login"].includes(third.snapshot().phase) &&
            (third.snapshot().phase === "characters" || third.snapshot().loginFailure != null),
          "reply",
        );
        return third.snapshot().phase === "characters";
      }, "a freed slot admits the next login");
    } finally {
      for (const c of clients) c.disconnect?.();
      await f.close();
    }
  },
);
