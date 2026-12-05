import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { World } from "../src/world.ts";
import { groundSpawn, validateGround } from "../src/ground.ts";
import { readItemDefinitions } from "../src/items/definitions.ts";
import { source, clientRoot, until, worldFixture } from "./world-fixture.ts";
const zen = (slot: number, money: number) => ({
  key: randomUUID(),
  map: 0,
  slot,
  x: 182,
  y: 128,
  item: "cf000000000000800000",
  money,
  expiresAt: Date.now() + 30000,
});
test("source mixed viewport records use Zen9/item8 and preserve low24/full32 money distinction", async () => {
  const { decodeGroundItems } = await source("/packages/protocol/src/ground-items.ts"),
    { decodeItemPickup } = await source("/packages/protocol/src/item-pickup.ts"),
    a = zen(0, 0x12345678),
    b = {
      key: randomUUID(),
      map: 0,
      slot: 1,
      x: 182,
      y: 128,
      item: "c000020000000080111d",
      expiresAt: Date.now() + 30000,
    },
    p = groundSpawn([a, b], new Set([a.key]));
  assert.equal(p.toString("hex"), "c2001620028000b680cf345680780001b680c0000280");
  const rows = decodeGroundItems(p);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].zen, 0x345678);
  assert.equal(rows[1].definition, 448);
  assert.deepEqual(decodeItemPickup(Buffer.from("c10822fe12345678", "hex")), { kind: "zen", money: 0x12345678 });
  for (const bad of [{ money: 0 }, { money: 2147483648 }, { money: NaN }, { item: "cf000000000001800000" }])
    assert.throws(() => validateGround({ ...a, ...bad }));
  assert.throws(() => validateGround({ ...b, money: 1 }));
});
test(
  "private world Zen creation retries once; native full-bag pickup races/caps, replays and survives restart/expiry",
  { timeout: 30000 },
  async () => {
    let now = 0;
    const items = await readItemDefinitions("config/items"),
      fresh = () => new World(new Map([[0, Buffer.alloc(65536)]]), () => now, undefined, undefined, undefined, items),
      f = await worldFixture({ world: fresh(), dropFirstGroundReply: "pickup", dropFirstZenAwardReply: true }),
      clients: any[] = [];
    try {
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        profile = await readBundledLoginProfile(clientRoot);
      async function connect(account: string, create = false) {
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
          c.createCharacter(account === "Audio" ? "ZenKnight" : "ZenMage", account === "Audio" ? 1 : 0);
          await until(() => c.snapshot().characters.length === 1, "create missing");
          if (account === "Audio") {
            const r = await f.db("Character").where("Name", "ZenKnight").first(),
              bytes = Buffer.from(r.Inventory);
            for (let i = 12; i < 76; i++) Buffer.from([192, 0, 2, 0, 0, 0, 0, 128, 17, 29]).copy(bytes, i * 10);
            await f.db("Character").where("Name", "ZenKnight").update({ Inventory: bytes, Money: 1999999999 });
          }
        }
        c.chooseCharacter(0);
        await until(() => c.snapshot().phase === "selected" && c.snapshot().inventory !== null, "entry missing");
        return c;
      }
      const a = await connect("Audio", true),
        b = await connect("Other", true),
        before = await f.db("Character").where("Name", "ZenKnight").first(),
        packets: { p: Buffer; s: number | null }[] = [],
        recv = a.receive.bind(a);
      a.receive = (p: Uint8Array, s: number | null) => {
        packets.push({ p: Buffer.from(p), s });
        recv(p, s);
      };
      const award = {
          source: 512,
          generation: 1,
          request: randomUUID(),
          drops: [
            { map: 0, x: 182, y: 128, money: 256 },
            { map: 0, x: 182, y: 128, money: 0x12345678 },
            { map: 0, x: 182, y: 128, money: 1234 },
          ],
        },
        result = await f.world.ground.awardZen(award);
      await until(
        () => a.snapshot().groundItems.length === 3 && b.snapshot().groundItems.length === 3,
        "Zen viewport missing",
      );
      assert.equal(f.zenAwardAttempts.length, 2);
      assert.deepEqual(f.zenAwardAttempts[0], f.zenAwardAttempts[1]);
      assert.equal(a.snapshot().groundItems[1].zen, 0x345678);
      assert.equal(a.snapshot().inventory.length, 65);
      a.pickupItem(0);
      b.pickupItem(0);
      await until(
        () =>
          a.snapshot().itemPickup?.pending === false &&
          b.snapshot().itemPickup?.pending === false &&
          a.snapshot().groundItems.length === 2 &&
          b.snapshot().groundItems.length === 2,
        "race missing",
      );
      assert.equal([a, b].filter((c) => c.snapshot().itemPickup.result === "zen").length, 1);
      packets.length = 0;
      a.pickupItem(1);
      await until(
        () => a.snapshot().itemPickup?.pending === false && a.snapshot().groundItems.length === 1,
        "capped pickup missing",
      );
      assert.equal(a.snapshot().entry.money, 2000000000);
      const first = await f.db("Character").where("Name", "ZenKnight").first();
      assert.deepEqual(first.Inventory, before.Inventory);
      assert.equal(first.Money, 2000000000);
      const money = packets.find(({ p }) => p[2] === 0x22 && p[3] === 254)!;
      assert.equal(typeof money.s, "number");
      assert.ok(packets.indexOf(money) < packets.findIndex(({ p }) => p[0] === 0xc2 && p[3] === 0x21));
      assert.deepEqual(await f.world.ground.awardZen(award), result);
      assert.equal(a.snapshot().groundItems.length, 1);
      const count = f.zenAwardAttempts.length;
      await assert.rejects(f.world.ground.awardZen({ ...award, request: randomUUID() }));
      assert.equal(f.zenAwardAttempts.length, count);
      const saved = await f.db.withSchema("mu_runtime").table("ground_items").first();
      await f.restartGame(fresh());
      const again = await connect("Audio");
      await until(() => again.snapshot().groundItems.length === 1, "restored Zen missing");
      assert.equal(f.world.ground.get(0, saved.slot)!.money, 1234);
      assert.equal(again.snapshot().entry.money, 2000000000);
      assert.equal((await f.db.withSchema("mu_runtime").table("ground_rewards")).length, 0);
      await f.db
        .withSchema("mu_runtime")
        .table("ground_items")
        .update({ expires_at: new Date(Date.now() - 1000) });
      now = 31001;
      await until(() => again.snapshot().groundItems.length === 0, "Zen expiry missing");
      assert.equal((await f.db("Character").where("Name", "ZenKnight").first()).Money, 2000000000);
    } finally {
      clients.forEach((c) => c.disconnect());
      await f.close();
    }
  },
);

test(
  "two lost creation replies reconcile the committed world and later replay never republishes a consumed pile",
  { timeout: 30000 },
  async () => {
    const world = new World(
        new Map([[0, Buffer.alloc(65536)]]),
        undefined,
        undefined,
        undefined,
        undefined,
        await readItemDefinitions("config/items"),
      ),
      f = await worldFixture({ world, dropZenAwardReplies: 2 });
    try {
      const input = {
        source: 512,
        generation: 1,
        request: randomUUID(),
        drops: [{ map: 0, x: 182, y: 128, money: 777 }],
      };
      await assert.rejects(world.ground.awardZen(input));
      assert.equal(world.ground.revision, 1);
      const item = world.ground.get(0, 0)!;
      assert.equal(item.money, 777);
      const again = await world.ground.awardZen(input);
      assert.equal(again.results[0].key, item.key);
      assert.equal(f.zenAwardAttempts.length, 3);
      for (const request of f.zenAwardAttempts) assert.deepEqual(request, f.zenAwardAttempts[0]);
      // Expiry is a later world mutation: old creation truth cannot resurrect it.
      await f.db
        .withSchema("mu_runtime")
        .table("ground_items")
        .update({ expires_at: new Date(Date.now() - 1000) });
      const owner = (await f.db.withSchema("mu_runtime").table("ground_world").first()).owner_id,
        response = await fetch(f.dataUrl + "/characters/ground-expire", {
          method: "POST",
          headers: { authorization: "Bearer " + f.secret, "content-type": "application/json" },
          body: JSON.stringify({ owner }),
        });
      assert.equal(response.status, 200);
      await world.ground.reconcile();
      assert.equal(world.ground.get(0, 0), undefined);
      assert.deepEqual(await world.ground.awardZen(input), again);
      assert.equal(world.ground.get(0, 0), undefined);
      for (const bad of [
        { source: 4800 },
        { generation: 0 },
        { request: "bad" },
        { drops: Array(17).fill(input.drops[0]) },
      ])
        await assert.rejects(world.ground.awardZen({ ...input, ...bad }));
    } finally {
      await f.close();
    }
  },
);
test(
  "queued world reward freezes caller values and ignores extra metadata before the first DB await",
  { timeout: 30000 },
  async () => {
    const world = new World(
        new Map([[0, Buffer.alloc(65536)]]),
        undefined,
        undefined,
        undefined,
        undefined,
        await readItemDefinitions("config/items"),
      ),
      f = await worldFixture({ world });
    try {
      let release = () => {};
      const blocker = world.ground.run(
        () =>
          new Promise<void>((yes) => {
            release = yes;
          }),
      );
      await new Promise((yes) => setImmediate(yes));
      const input = {
          source: 512,
          generation: 1,
          request: randomUUID(),
          drops: [{ map: 0, x: 182, y: 128, money: 321 }],
          extra: "ignored",
        },
        pending = world.ground.awardZen(input);
      input.drops[0]!.money = 999;
      release();
      await blocker;
      const reply = await pending;
      assert.equal(reply.results[0].money, 321);
      assert.equal(world.ground.get(0, 0)!.money, 321);
      const same = {
        drops: [{ money: 321, y: 128, x: 182, map: 0 }],
        request: input.request,
        generation: 1,
        source: 512,
      };
      assert.deepEqual(await world.ground.awardZen(same), reply);
    } finally {
      await f.close();
    }
  },
);
