import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  GroundWorld,
  validateGround,
  groundSpawn,
  groundRemoval,
  dropResult,
  pickupResult,
  pickupRefused,
} from "../src/ground.ts";
import { World } from "../src/world.ts";
import { readItemDefinitions } from "../src/items/definitions.ts";
import { readGroundSettings } from "../../dataserver/src/config/ground.ts";
import { source, clientRoot, until, worldFixture } from "./world-fixture.ts";
const ground = () => ({
  key: randomUUID(),
  map: 0,
  slot: 0,
  x: 182,
  y: 128,
  item: "c000020000000080111d",
  expiresAt: Date.now() + 120000,
});
test("source ground20/21/22/23 vectors preserve item4 and distinguish fresh admission", () => {
  const g = ground();
  assert.equal(groundSpawn([g], g.key).toString("hex"), "c2000d20018000b680c0000280");
  assert.equal(groundSpawn([g]).toString("hex"), "c2000d20010000b680c0000280");
  assert.equal(groundRemoval([0]).toString("hex"), "c2000721010000");
  assert.equal(dropResult(0, true).toString("hex"), "c105230100");
  assert.equal(pickupResult(12, g.item).toString("hex"), "c108220cc0000280");
  assert.equal(pickupRefused().toString("hex"), "c10422ff");
  for (const bad of [
    { slot: 300 },
    { map: 17 },
    { x: 256 },
    { item: "ff".repeat(10) },
    { key: "bad" },
    { expiresAt: NaN },
  ])
    assert.throws(() => validateGround({ ...g, ...bad }));
});
test("ground owner bounds FIFO at128, fences revisions and removes old UUID before reusing a wire slot", async () => {
  const world = new World(
      new Map([[0, Buffer.alloc(65536)]]),
      undefined,
      undefined,
      undefined,
      undefined,
      await readItemDefinitions("config/items"),
    ),
    g = ground(),
    owner = new GroundWorld(world, () => 0),
    packets: Buffer[] = [];
  try {
    await owner.start(async () => ({ revision: 0, now: 0, items: [g] }), randomUUID());
    const actor: any = { hero: { MapNumber: 0, MapPosX: 182, MapPosY: 128 }, send: (p: Buffer) => packets.push(p) },
      actors = new Map([[4800, actor]]);
    owner.refresh(actors);
    assert.equal(packets[0]!.readUInt16BE(5), 0);
    packets.length = 0;
    owner.remove(g, 1);
    const next = { ...g, key: randomUUID() };
    owner.add(next, 2);
    owner.refresh(actors, next.key);
    assert.deepEqual(
      packets.map((p) => p[3]),
      [0x21, 0x20],
    );
    assert.equal(packets[1]!.readUInt16BE(5), 32768);
    assert.throws(() => owner.remove(g, 3));
    const order: number[] = [],
      pending = Array.from({ length: 128 }, (_, i) =>
        owner.run(async () => {
          order.push(i);
        }),
      );
    await assert.rejects(owner.run(async () => {}));
    await Promise.all(pending);
    assert.deepEqual(
      order,
      Array.from({ length: 128 }, (_, i) => i),
    );
  } finally {
    await owner.close();
    await world.close();
  }
});
for (const lost of ["drop", "pickup"] as const)
  test(
    `native ground transfers survive lost ${lost} commit reply, owner grace and restart`,
    { timeout: 40000 },
    async () => {
      let now = 0;
      const items = await readItemDefinitions("config/items"),
        terrain = Buffer.alloc(65536);
      terrain[128 * 256 + 184] = 4;
      const fresh = () => new World(new Map([[0, terrain]]), () => now, undefined, undefined, undefined, items);
      const f = await worldFixture({
          world: fresh(),
          groundSettings: readGroundSettings({ MU_LOOTING_TIME_SECONDS: "3600" }),
          dropFirstGroundReply: lost,
        }),
        clients: any[] = [];
      try {
        const { NativeSession } = await source("/apps/desktop/session.ts"),
          { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
          profile = await readBundledLoginProfile(clientRoot);
        const row = (name: string) => f.db("Character").where("Name", name).first();
        async function connect(account: string, name: string, create = false) {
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
          if (create) {
            c.createCharacter(name, account === "Audio" ? 1 : 0);
            await until(() => c.snapshot().characters.length === 1, "create missing");
            if (account === "Audio") {
              const r = await row(name),
                b = Buffer.from(r.Inventory);
              Buffer.from(ground().item, "hex").copy(b, 120);
              await f.db("Character").where("Name", name).update({ Inventory: b });
            }
          }
          c.chooseCharacter(0);
          await until(() => c.snapshot().phase === "selected" && c.snapshot().inventory !== null, "entry missing");
          return c;
        }
        const a = await connect("Audio", "GroundK", true),
          b = await connect("Other", "GroundW", true),
          before = await row("GroundK"),
          packets: { p: Buffer; s: number | null }[] = [],
          receive = a.receive.bind(a);
        a.receive = (p: Uint8Array, s: number | null) => {
          packets.push({ p: Buffer.from(p), s });
          receive(p, s);
        };
        a.dropInventoryItem(0, 184, 128);
        await until(() => a.snapshot().itemDrop?.pending === false, "blocked drop missing");
        assert.equal(a.snapshot().itemDrop.accepted, false);
        assert.equal(f.groundTransferAttempts.length, 0);
        assert.deepEqual((await row("GroundK")).Inventory, before.Inventory);
        packets.length = 0;
        a.dropInventoryItem(0, 182, 128);
        await until(
          () => a.snapshot().groundItems.length === 1 && b.snapshot().groundItems.length === 1,
          "drop viewport missing",
        );
        assert.equal(a.snapshot().itemDrop.accepted, true);
        const ops = packets.map(({ p }) => p[p[0] === 0xc2 ? 3 : 2]);
        assert.ok(ops.indexOf(0x23) < ops.indexOf(0x25));
        assert.ok(ops.indexOf(0x25) < ops.indexOf(0x20));
        assert.equal(packets.find(({ p }) => p[0] === 0xc2 && p[3] === 0x20)!.p.readUInt16BE(5), 32768);
        b.pickupItem(0);
        await until(() => b.snapshot().itemPickup?.pending === false, "owner grace refusal missing");
        assert.equal(b.snapshot().itemPickup.result, "refused");
        assert.equal(b.snapshot().groundItems.length, 1);
        await f.db
          .withSchema("mu_runtime")
          .table("ground_items")
          .update({ loot_until: new Date(Date.now() - 1000) });
        const received: { p: Buffer; s: number | null }[] = [],
          recv = b.receive.bind(b);
        b.receive = (p: Uint8Array, s: number | null) => {
          received.push({ p: Buffer.from(p), s });
          recv(p, s);
        };
        b.pickupItem(0);
        await until(
          () => b.snapshot().itemPickup?.pending === false && b.snapshot().groundItems.length === 0,
          "pickup missing",
        );
        const picked = received.find(({ p }) => p[2] === 0x22)!;
        assert.equal(typeof picked.s, "number");
        assert.equal(picked.p[3], 12);
        assert.ok(received.indexOf(picked) < received.findIndex(({ p }) => p[0] === 0xc2 && p[3] === 0x21));
        assert.deepEqual((await row("GroundW")).Inventory.subarray(120, 130), before.Inventory.subarray(0, 10));
        const attempts = f.groundTransferAttempts.filter((r) => r.kind === lost);
        assert.ok(attempts.length >= 2);
        const duplicate = attempts.findIndex((r, i) => i > 0 && r.request === attempts[i - 1]!.request);
        assert.ok(duplicate > 0);
        assert.deepEqual(attempts[duplicate], attempts[duplicate - 1]);
        // Leave the unreserved apple on the ground, then restore the same physical item after GS restart.
        a.dropInventoryItem(12, 182, 128);
        await until(
          () => a.snapshot().itemDrop?.pending === false && a.snapshot().groundItems.length === 1,
          "apple drop missing",
        );
        const saved = await f.db.withSchema("mu_runtime").table("ground_items").first();
        await f.restartGame(fresh());
        const again = await connect("Audio", "GroundK");
        await until(() => again.snapshot().groundItems.length === 1, "restored viewport missing");
        assert.equal(again.snapshot().groundItems[0].id, saved.slot);
        assert.equal(f.world.ground.get(0, saved.slot)!.key, saved.ground_id);
        again.pickupItem(saved.slot);
        await until(
          () => again.snapshot().itemPickup?.pending === false && again.snapshot().groundItems.length === 0,
          "restored pickup missing",
        );
        assert.equal((await row("GroundK")).Inventory.subarray(120, 130).toString("hex"), ground().item);
        again.dropInventoryItem(12, 182, 128);
        await until(() => again.snapshot().groundItems.length === 1, "expiry drop missing");
        await f.db
          .withSchema("mu_runtime")
          .table("ground_items")
          .update({ expires_at: new Date(Date.now() - 1000) });
        now = 130001;
        await until(
          async () =>
            again.snapshot().groundItems.length === 0 &&
            (await f.db.withSchema("mu_runtime").table("ground_items")).length === 0,
          "expiry missing",
        );
        assert.ok((await row("GroundK")).Inventory.subarray(120, 130).every((n: number) => n === 255));
      } finally {
        clients.forEach((c) => c.disconnect());
        await f.close();
      }
    },
  );
test("failed ground reconciliation refuses further work and never claims ownership again", async () => {
  const world = new World(new Map([[0, Buffer.alloc(65536)]])),
    owner = new GroundWorld(world, () => 0);
  let claims = 0,
    snapshots = 0,
    disconnected = 0;
  try {
    await owner.start(async (path) => {
      if (path === "ground-claim") {
        claims++;
        return { revision: 0, now: 0, items: [] };
      }
      snapshots++;
      throw Error("owner fenced");
    }, randomUUID());
    world.actors.set(4800, {
      disconnect() {
        disconnected++;
      },
    } as any);
    await assert.rejects(owner.reconcile(), /owner fenced/);
    assert.equal(owner.available, false);
    assert.equal(claims, 1);
    assert.equal(snapshots, 1);
    assert.equal(disconnected, 1);
    await assert.rejects(owner.run(async () => {}));
  } finally {
    world.actors.clear();
    await owner.close();
    await world.close();
  }
});
