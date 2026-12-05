import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { World } from "../src/world.ts";
import { readItemDefinitions } from "../src/items/definitions.ts";
import { readMonsterResources } from "../src/monsters.ts";
import { readMonsterCombatSettings } from "../src/config/monster-combat.ts";
import { ordinaryDeathPenalty } from "../src/death-penalty.ts";
import { Characters } from "../../dataserver/src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { experienceThreshold } from "../../dataserver/src/experience.ts";
import { auditItemLocations } from "../../dataserver/src/items/audit.ts";
import { source, clientRoot, until, worldFixture } from "./world-fixture.ts";
for (const mode of ["unopened", "closed", "open", "disconnect", "moving"] as const)
  test(
    `native TCP lethal transfer and lost reply preserve source order and ${mode} warehouse loading`,
    { timeout: 30000 },
    async () => {
      let now = 0,
        draws = 0;
      const raw = [32767, 0, 2, 1, 0, 2],
        world = new World(
          new Map([[0, Buffer.alloc(65536)]]),
          () => now,
          undefined,
          undefined,
          undefined,
          await readItemDefinitions("config/items"),
          undefined,
          () => raw[draws++] ?? 2,
          () => 0,
          readMonsterCombatSettings({ MU_MONSTER_ATTACKS_ENABLED: "1" }),
        );
      const npc = { id: 1000, definition: 240, map: 0, x: 181, y: 128, direction: 3, shop: 11 };
      world.merchants.set(npc.id, npc);
      let onCommit = async () => {};
      const loaded = mode === "closed" || mode === "open";
      const f = await worldFixture({
          world,
          dropFirstReceivedDamageReply: true,
          onLethalCommit: mode === "disconnect" || mode === "moving" ? () => onCommit() : undefined,
        }),
        clients: any[] = [];
      try {
        const sessions = new Sessions(f.db, f.secret),
          store = new Characters(f.db),
          bytes = Buffer.alloc(760, 255);
        Buffer.from([224, 0, 2, 0, 0, 0, 42, 0, 17, 29]).copy(bytes, 20);
        Buffer.from([192, 0, 2, 0, 0, 0, 0, 128, 3, 7]).copy(bytes, 120);
        for (const [account, name] of [
          ["Audio", "DyingK"],
          ["Other", "WatchingW"],
        ]) {
          const owner = randomUUID(),
            connection = randomUUID(),
            login = await sessions.login({
              account: account!,
              password: "TestPass",
              owner,
              connection,
              ip: "127.0.0.1",
              server: "Seed",
            });
          if (login.result !== 1) throw Error("seed login failed");
          const lease = { account: login.account, owner, connection, token: login.token };
          await store.create({ ...lease, name: name!, classCode: account === "Audio" ? 16 : 0 });
          if (account === "Audio")
            await f
              .db("Character")
              .where("Name", name)
              .update({
                Inventory: bytes,
                Life: 1,
                cLevel: 151,
                MaxLife: 410,
                Experience: experienceThreshold(151),
                Money: 12345,
                PkLevel: 4,
              });
          await sessions.release(lease);
        }
        await f.db("warehouse").insert({
          AccountID: "Audio",
          Items: Buffer.alloc(1200, 255),
          DbVersion: 1,
          MultiVault: 1,
          Money: 23456,
          pw: 0,
        });
        const { NativeSession } = await source("/apps/desktop/session.ts"),
          { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
          profile = await readBundledLoginProfile(clientRoot);
        async function connect(account: string) {
          const c = new NativeSession(
            { host: "127.0.0.1", port: f.csPort },
            profile,
            () => {},
            (s: string) => Buffer.from(s, "ascii"),
          );
          clients.push(c);
          await c.refresh();
          await c.chooseServer(0);
          await until(() => c.snapshot().phase === "login", "login missing");
          c.login(account, "TestPass");
          await until(() => c.snapshot().phase === "characters", "roster missing");
          c.chooseCharacter(0);
          await until(() => c.snapshot().phase === "selected" && c.snapshot().inventory !== null, "entry missing");
          return c;
        }
        const a = await connect("Audio"),
          b = await connect("Other"),
          packets: Buffer[] = [],
          peer: Buffer[] = [],
          receive = a.receive.bind(a),
          recv = b.receive.bind(b);
        // The unfinished headless client requires a manual pendingDrop for23. Observe
        // source death23 directly; do not fabricate a pending operation/client state.
        a.receive = (p: Uint8Array, s: number | null) => {
          packets.push(Buffer.from(p));
          if (p[0] === 0xc1 && p[2] === 0x23) return;
          receive(p, s);
        };
        b.receive = (p: Uint8Array, s: number | null) => {
          peer.push(Buffer.from(p));
          recv(p, s);
        };
        if (loaded) {
          a.talkToVault(npc.id);
          await until(
            () => a.snapshot().warehouseLock?.authorized === true && a.snapshot().warehouseMoney === 23456,
            "vault open missing",
          );
          if (mode === "closed") {
            a.closeNpcConversation();
            await until(() => a.snapshot().npcConversation === null, "vault close missing");
          }
        }
        packets.length = 0;
        peer.length = 0;
        const actor = [...world.actors.values()].find((a) => a.account === "Audio")!,
          before = await f.db("Character").where("Name", "DyingK").first(),
          attrs = (await readMonsterResources("config/monsters")).definitions.get(0)!,
          m = {
            id: 512,
            definition: 0,
            attributes: {
              ...attrs,
              level: 1,
              damageMin: 100000,
              damageMax: 100000,
              attackRating: 65535,
              attackType: 0,
              attackRange: 1,
              viewRange: 12,
              moveRange: 0,
            },
            spawn: { section: 0, definition: 0, map: 0, distance: 0, x: 183, y: 128, direction: 7 },
            map: 0,
            x: 183,
            y: 128,
            direction: 7,
            life: 100,
            maxLife: 100,
          };
        world.monsters.set(m.id, m);
        world.tick();
        if (mode === "disconnect")
          onCommit = async () => {
            a.disconnect();
            await until(() => !world.actors.has(actor.id), "disconnected actor remains");
          };
        if (mode === "moving") {
          a.requestMovement([
            { x: 182, y: 128 },
            { x: 183, y: 128 },
            { x: 184, y: 128 },
          ]);
          await until(() => packets.some((p) => p[2] === 0x10), "movement ack missing");
          onCommit = async () => {
            now = 1000;
            world.tick();
            assert.equal(actor.hero.MapPosX, 182, "lethal position advanced during SQL wait");
          };
        }
        await actor.monsterAttack!(m);
        if (mode === "disconnect") {
          world.monsters.clear();
          await until(() => b.snapshot().groundItems.length === 1, "committed ground lost on disconnect");
          const ground = await f.db.withSchema("mu_runtime").table("ground_items").first();
          assert.equal(world.ground.get(0, ground.slot)!.key, ground.ground_id);
          assert.equal(world.ground.revision, 1);
          const corpse = await f.db("Character").where("Name", "DyingK").first(),
            expected = ordinaryDeathPenalty({ ...before, Experience: before.Experience >>> 0 });
          assert.equal(corpse.Life, 0);
          assert.equal(corpse.Money, expected.Money);
          assert.equal(corpse.Experience >>> 0, expected.Experience);
          assert.equal(f.receivedDamageAttempts.length, 1);
          await until(
            async () =>
              !(await f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first()),
            "lease remains",
          );
          const again = await connect("Audio");
          assert.equal(again.snapshot().entry.life, 1);
          assert.equal(again.snapshot().entry.money, expected.Money);
          assert.equal(
            again.snapshot().inventory.some((i: any) => i.slot === 2),
            false,
          );
          await f.db
            .withSchema("mu_runtime")
            .table("ground_items")
            .update({ loot_until: new Date(Date.now() - 1000) });
          b.pickupItem(ground.slot);
          await until(
            () => b.snapshot().itemPickup?.pending === false && b.snapshot().groundItems.length === 0,
            "reconciled pickup missing",
          );
          assert.equal(world.ground.revision, 2);
          assert.equal((await auditItemLocations(f.db)).ok, true);
          return;
        }
        await until(() => packets.some((p) => p[2] === 0x17), "death missing");
        world.monsters.clear();
        const expected = ordinaryDeathPenalty(actor.hero, loaded ? 23456 : 0),
          sourceExpected = ordinaryDeathPenalty({ ...before, Experience: before.Experience >>> 0 }, loaded ? 23456 : 0),
          row = await f.db("Character").where("Name", "DyingK").first();
        assert.equal(row.Life, 0);
        assert.equal(row.Money, sourceExpected.Money);
        assert.equal(row.Experience >>> 0, sourceExpected.Experience);
        assert.equal(actor.hero.Experience, sourceExpected.Experience);
        assert.equal(
          (await f.db("warehouse").where("AccountID", "Audio").first()).Money,
          loaded ? sourceExpected.WarehouseMoney : 23456,
        );
        assert.equal(f.receivedDamageAttempts.length, 2);
        assert.deepEqual(f.receivedDamageAttempts[0], f.receivedDamageAttempts[1]);
        assert.equal(draws, mode === "open" ? 93 : 6);
        assert.equal(packets.filter((p) => p[2] === 0x17).length, 1);
        assert.equal(peer.filter((p) => p[2] === 0x17).length, 1);
        const op = (p: Buffer) => p[p[0] === 0xc2 ? 3 : 2],
          order = packets.map(op);
        assert.ok(order.indexOf(0x2a) < order.indexOf(0x17));
        if (mode === "open") {
          assert.equal(order.includes(0x23), false);
          assert.equal(order.includes(0x20), false);
          assert.equal(row.Inventory[22], 1);
        } else {
          assert.ok(order.indexOf(0x2a) < order.indexOf(0x23));
          assert.ok(order.indexOf(0x23) < order.indexOf(0x25));
          assert.ok(order.indexOf(0x25) < order.indexOf(0x17));
          assert.ok(order.indexOf(0x17) < order.indexOf(0x20));
          const ground = await f.db.withSchema("mu_runtime").table("ground_items").first();
          assert.equal(ground.item[2], 1);
          assert.equal(ground.item.readUInt32BE(3), 42);
          assert.equal(b.snapshot().groundItems[0].id, ground.slot);
          // Grace applies to the dead dropper as well; advance only its SQL fixture deadline.
          await f.db
            .withSchema("mu_runtime")
            .table("ground_items")
            .update({ loot_until: new Date(Date.now() - 1000) });
          b.pickupItem(ground.slot);
          await until(
            () => b.snapshot().itemPickup?.pending === false && b.snapshot().groundItems.length === 0,
            "peer pickup missing",
          );
          assert.equal((await f.db("Character").where("Name", "WatchingW").first()).Inventory.readUInt32BE(123), 42);
        }
        assert.equal((await auditItemLocations(f.db)).ok, true);
        now += 5001;
        world.tick();
        await until(() => packets.some((p) => p[2] === 0xf3 && p[3] === 4), "respawn missing");
        const respawn = packets.find((p) => p[2] === 0xf3 && p[3] === 4)!;
        assert.equal(respawn.readUInt32LE(16), sourceExpected.Experience);
        assert.equal(respawn.readUInt32LE(20), sourceExpected.Money);
        assert.equal(a.snapshot().entry.money, sourceExpected.Money);
      } finally {
        clients.forEach((c) => c.disconnect());
        await f.close();
      }
    },
  );
