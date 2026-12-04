import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { createDevelopmentAccount } from "../../dataserver/src/dev-account.ts";
import { Characters } from "../../dataserver/src/characters.ts";
test(
  "actual NativeSession creates, enters Lorencia, sees another player and reconnects at saved position",
  { timeout: 45000 },
  async () => {
    const fixture = await worldFixture(),
      clients: any[] = [];
    try {
      await createDevelopmentAccount(fixture.db, "NewAccount", "NewPass");
      await assert.rejects(createDevelopmentAccount(fixture.db, "newaccount", "Changed"), { code: "23505" });
      assert.equal((await fixture.db("MEMB_INFO").where("memb___id", "NewAccount").first()).memb__pwd, "NewPass");
      assert.equal((await fixture.db("AccountCharacter").where("Id", "newaccount")).length, 0);
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts");
      const profile = await readBundledLoginProfile(clientRoot);
      async function login(account: string) {
        const session = new NativeSession(
          { host: "127.0.0.1", port: fixture.csPort },
          profile,
          () => {},
          (name: string) => Buffer.from(name, "ascii"),
          undefined,
          new Map(),
        );
        clients.push(session);
        await session.refresh();
        assert.equal(session.snapshot().phase, "servers");
        await session.chooseServer(0);
        await until(() => session.snapshot().phase === "login", JSON.stringify(session.snapshot()));
        session.login(account, "TestPass");
        await until(
          () => session.snapshot().phase === "characters",
          "Roster failed: " + JSON.stringify(session.snapshot()),
        );
        return session;
      }
      const one = await login("Audio");
      one.createCharacter("AudioHero", 0);
      await until(
        () => one.snapshot().phase === "characters" && one.snapshot().characters.length === 1,
        "Create failed: " + JSON.stringify(one.snapshot()),
      );
      one.chooseCharacter(0);
      await until(() => one.snapshot().phase === "selected", "Admission failed: " + JSON.stringify(one.snapshot()));
      const { decodeCharacterAppearance } = await source("/packages/game/src/character-appearance.ts");
      assert.equal(decodeCharacterAppearance(one.snapshot().characters[0].appearance).wings, null);
      assert.equal(one.snapshot().entry.map, 0);
      assert.equal(one.snapshot().entry.strength, 18);
      assert.equal(one.snapshot().entry.money, 0);
      await until(
        () => Array.isArray(one.snapshot().inventory) && Array.isArray(one.snapshot().skills),
        "Inventory/skill load failed",
      );
      assert.deepEqual(one.snapshot().inventory, []);
      assert.deepEqual(one.snapshot().skills, [{ slot: 0, definition: 17, opaque: 1 }]);

      const two = await login("Other");
      two.createCharacter("OtherHero", 0);
      await until(
        () => two.snapshot().phase === "characters" && two.snapshot().characters.length === 1,
        "Second creation failed",
      );
      two.chooseCharacter(0);
      await until(
        () => one.snapshot().players?.length === 1 && two.snapshot().players?.length === 1,
        "Two-player viewport failed",
      );
      assert.equal(one.snapshot().players[0].name, "OtherHero");
      const oldLease = await fixture.db
        .withSchema("mu_runtime")
        .table("session_leases")
        .where("account_id", "Audio")
        .first();
      one.requestMovement([
        { x: 182, y: 128 },
        { x: 183, y: 128 },
      ]);
      await until(() => one.snapshot().position?.x === 183, "Move ACK failed");
      await until(() => two.snapshot().playerMovements?.some((p: any) => p.x === 183), "Peer movement failed");
      await until(
        () => [...fixture.world.actors.values()].some((a) => a.hero.Name === "AudioHero" && a.hero.MapPosX === 183),
        "Authoritative movement did not advance",
      );
      one.switchCharacter();
      await until(() => one.snapshot().phase === "characters", "Switch failed");
      assert.equal((await fixture.db("Character").where("Name", "AudioHero").first()).MapPosX, 183);
      one.chooseCharacter(0);
      await until(() => one.snapshot().phase === "selected", "Reselect failed");
      assert.equal(one.snapshot().position.x, 183);
      // The previous selection generation must never overwrite this one.
      const actor = [...fixture.world.actors.values()].find((a) => a.hero.Name === "AudioHero")!;
      const newLease = await fixture.db
        .withSchema("mu_runtime")
        .table("session_leases")
        .where("account_id", "Audio")
        .first();
      assert.notEqual(newLease.character_epoch, oldLease.character_epoch);
      assert.equal(actor.hero.MapPosX, 183);
      const token = await new Sessions(fixture.db, fixture.secret).login({
        account: "Audio",
        password: "TestPass",
        owner: oldLease.owner_id,
        connection: oldLease.connection_id,
        ip: "127.0.0.1",
        server: "AudioTest",
      });
      assert.equal(token.result, 1);
      if (token.result !== 1) throw Error("Lease recovery failed");
      const stale = {
        account: "Audio",
        owner: oldLease.owner_id,
        connection: oldLease.connection_id,
        token: token.token,
        name: "AudioHero",
        epoch: oldLease.character_epoch,
      };
      const store = new Characters(fixture.db);
      assert.deepEqual(await store.save({ ...stale, revision: 999, x: 190, y: 128, map: 0, direction: 0 }), {
        ok: false,
      });
      assert.deepEqual(await store.leave(stale), { ok: false });
      assert.equal((await fixture.db("Character").where("Name", "AudioHero").first()).MapPosX, 183);

      one.disconnect();
      await until(
        async () => (await fixture.db("MEMB_STAT").where("memb___id", "Audio").first()).ConnectStat === 0,
        "Disconnect cleanup failed",
      );
      await until(() => two.snapshot().players?.length === 0, "Viewport removal failed");
      const again = await login("Audio");
      again.chooseCharacter(0);
      await until(() => again.snapshot().phase === "selected", "Reconnect failed");
      assert.equal(again.snapshot().position.x, 183);
      await new Promise((yes) => setTimeout(yes, 21000));
      assert.equal(again.snapshot().phase, "selected", "Periodic client check disconnected hero");
    } finally {
      for (const session of clients) session.disconnect();
      await fixture.close();
    }
  },
);
