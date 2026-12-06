import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
import { Characters } from "../../dataserver/src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { auditItemLocations } from "../../dataserver/src/items/audit.ts";
test(
  "a worn Fairy Wings regenerates Life through the socket and its wear closure commits durability durably",
  { timeout: 60000 },
  async () => {
    const f = await worldFixture(),
      clients: any[] = [];
    try {
      const store = new Characters(f.db),
        sessions = new Sessions(f.db, f.secret),
        owner = randomUUID(),
        connection = randomUUID(),
        login = await sessions.login({
          account: "Audio",
          password: "TestPass",
          owner,
          connection,
          ip: "127.0.0.1",
          server: "Wing",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "WingElf", classCode: 32 });
      const inventory = Buffer.from((await f.db("Character").where("Name", "WingElf").first()).Inventory);
      inventory.set([128, 2, 20, 0, 0, 0, 0, 128, 17, 29], 70); // Fairy Wings 12/0 with a +2 option
      await f.db("Character").where("Name", "WingElf").update({ Inventory: inventory, Life: 50, MaxLife: 500 });
      await sessions.release(lease);
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        profile = await readBundledLoginProfile(clientRoot),
        client = new NativeSession(
          { host: "127.0.0.1", port: f.csPort },
          profile,
          () => {},
          (name: string) => Buffer.from(name, "ascii"),
        );
      clients.push(client);
      await client.refresh();
      await client.chooseServer(0);
      await until(() => client.snapshot().phase === "login", "login ready");
      client.login("Audio", "TestPass");
      await until(() => client.snapshot().phase === "characters", "roster ready");
      client.chooseCharacter(0);
      await until(() => client.snapshot().phase === "selected", "entry ready");
      const actor = [...f.world.actors.values()].find((x) => x.hero.Name === "WingElf")!,
        row = () => f.db("Character").where("Name", "WingElf").first();
      await until(async () => (await row()).Life > 50, "wing regeneration commit missing");
      assert.equal((await row()).Life, 60, "2% of MaxLife 500 once");
      assert.equal(actor.hero.Life, 60, "the live hero follows the durable Life");
      await actor.wingWear!();
      assert.equal((await row()).Inventory[72], 19, "one durability point is gone durably");
      assert.equal(Buffer.from(actor.hero.Inventory, "hex")[72], 19, "the live hero follows it");
      assert.equal((await auditItemLocations(f.db)).ok, true);
    } finally {
      for (const c of clients) c.close?.();
      await f.close();
    }
  },
);
