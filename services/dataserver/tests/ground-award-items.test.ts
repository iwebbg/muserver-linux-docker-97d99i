import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Characters } from "../src/characters.ts";
import { readItemCatalog } from "../src/items/catalog.ts";
import { generatedItem } from "../src/items/generated.ts";
import { auditItemLocations } from "../src/items/audit.ts";
import { World } from "../../gameserver/src/world.ts";
import { readItemDefinitions } from "../../gameserver/src/items/definitions.ts";
import { until, worldFixture, source, clientRoot } from "../../gameserver/tests/world-fixture.ts";
const item = (definition: number, patch = {}) => ({
  definition,
  level: 0,
  durability: 0,
  skill: 0,
  luck: 0,
  option: 0,
  excellent: 0,
  ...patch,
});
const location = { map: 0, x: 182, y: 128 };
const reserved = { account: "Audio", name: "LootHero" };
test(
  "mixed item/Zen SQL award rolls back reservations/locations/receipt, replays once and burns blocked/full serials once",
  { timeout: 30000 },
  async () => {
    const f = await worldFixture();
    try {
      const catalog = await readItemCatalog(""),
        store = new Characters(f.db, catalog),
        owner = randomUUID();
      const claim = await store.groundClaim({ owner }),
        input = {
          owner,
          source: 512,
          generation: 1,
          request: randomUUID(),
          revision: claim.revision,
          drops: [
            {
              ...location,
              allowed: true,
              item: item(1, { level: 5, skill: 1, luck: 1, option: 4, excellent: 63 }),
              looter: reserved,
            },
            { ...location, allowed: false, item: item(461), looter: null },
            { ...location, allowed: true, money: 12345 },
            { ...location, allowed: true, item: item(449), looter: reserved },
          ],
        },
        ledger = () => f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial"),
        before = await ledger(),
        post = (body: unknown, auth = true) =>
          fetch(f.dataUrl + "/characters/ground-award-items", {
            method: "POST",
            headers: { ...(auth ? { authorization: "Bearer " + f.secret } : {}), "content-type": "application/json" },
            body: JSON.stringify(body),
          });
      assert.equal((await post(input, false)).status, 401);
      for (const edit of [
        { source: 4800 },
        { generation: 0 },
        { revision: -1 },
        { request: "bad" },
        ...[
          {},
          { item: null, looter: null },
          { item: item(1, { excellent: 64 }), looter: null },
          { item: item(463), looter: null },
          { item: item(389), looter: null },
          { item: item(471), looter: null },
          { item: item(1) },
          { item: item(1), money: 7, looter: null },
          { item: item(1), looter: { account: "invalid_long", name: "LootHero" } },
        ].map((d) => ({ drops: [{ ...location, allowed: true, ...d }] })),
      ])
        assert.equal((await post({ ...input, ...edit })).status, 400, JSON.stringify(edit));
      await f.db.raw(
        "CREATE FUNCTION public.reject_item_award() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected award failure'; END; $$",
      );
      await f.db.raw(
        "CREATE TRIGGER reject_item_award AFTER INSERT ON mu_runtime.ground_rewards FOR EACH ROW EXECUTE FUNCTION public.reject_item_award()",
      );
      await assert.rejects(store.groundAwardItems(input), { code: "P0001" });
      assert.deepEqual(await ledger(), before);
      assert.equal((await f.db.withSchema("mu_runtime").table("ground_items")).length, 0);
      assert.equal((await f.db.withSchema("mu_runtime").table("item_locations")).length, 0);
      assert.equal((await f.db.withSchema("mu_runtime").table("ground_rewards")).length, 0);
      assert.equal((await store.groundSnapshot({ owner })).revision, claim.revision);
      await f.db.raw("DROP TRIGGER reject_item_award ON mu_runtime.ground_rewards");
      const replies = await Promise.all(Array.from({ length: 6 }, () => store.groundAwardItems(input))),
        result = replies[0]!;
      for (const response of replies) assert.deepEqual(response, result);
      assert.equal(result.revision, claim.revision + 1);
      assert.equal(result.results[1], null);
      assert.equal(result.results[2]!.money, 12345);
      const encoded = Buffer.from(result.results[0]!.item, "hex"),
        serial = encoded.readUInt32BE(3);
      const firstItem = input.drops[0]!;
      assert.ok("item" in firstItem);
      assert.deepEqual(encoded, generatedItem(catalog.definitions.get(1)!, firstItem.item, serial));
      assert.equal(
        (await ledger()).length,
        before.length + 2,
        "blocked serial is reserved once, nonserial and Zen never mint",
      );
      const potion = await f.db
        .withSchema("mu_runtime")
        .table("ground_items")
        .where("slot", result.results[3]!.slot)
        .first();
      assert.equal(potion.owner_account, "Audio");
      assert.equal(potion.owner_name, "LootHero");
      assert.equal(potion.item[2], 0, "nonserial MapItem does not refill durability");
      assert.equal(new Date(potion.expires_at).getTime() - new Date(potion.loot_until).getTime(), 117000);
      assert.equal((await auditItemLocations(f.db)).ok, true);
      await assert.rejects(store.groundAwardItems({ ...input, request: randomUUID() }), { status: 409 });
      const changed = structuredClone(input);
      const changedFirst = changed.drops[0]!;
      assert.ok("looter" in changedFirst);
      changedFirst.looter = { account: "Other", name: "OtherHero" };
      await assert.rejects(store.groundAwardItems(changed), { status: 409 });
      const filler = Buffer.from("c0000100000000800000", "hex");
      for (let slot = 3; slot < 300; slot++)
        await f.db
          .withSchema("mu_runtime")
          .table("ground_items")
          .insert({
            ground_id: randomUUID(),
            map_id: 0,
            slot,
            x: 182,
            y: 128,
            item: filler,
            created_account: "",
            owner_account: null,
            owner_name: null,
            loot_until: new Date(),
            expires_at: new Date(Date.now() + 120000),
          });
      const full = {
          ...input,
          generation: 2,
          request: randomUUID(),
          revision: result.revision,
          drops: [input.drops[0]!],
        },
        denied = await store.groundAwardItems(full);
      assert.deepEqual(denied.results, [null]);
      assert.equal(denied.revision, result.revision);
      assert.equal((await ledger()).length, before.length + 3);
      assert.deepEqual(await store.groundAwardItems(full), denied);
      assert.equal((await ledger()).length, before.length + 3);
      await assert.rejects(store.groundAwardItems(input), { status: 409 });
      const otherOwner = randomUUID();
      await store.groundClaim({ owner: otherOwner });
      await assert.rejects(store.groundAwardItems(full), { status: 409 });
      assert.equal((await auditItemLocations(f.db)).ok, true);
    } finally {
      await f.close();
    }
  },
);
for (const lost of [1, 2])
  test(
    `world item/Zen award survives ${lost} lost commit replies and native reserved valuable pickup/reentry`,
    { timeout: 30000 },
    async () => {
      const definitions = await readItemDefinitions("config/items"),
        terrain = Buffer.alloc(65536);
      terrain[128 * 256 + 184] = 4;
      const fresh = () => new World(new Map([[0, terrain]]), () => 0, undefined, undefined, undefined, definitions),
        f = await worldFixture({ world: fresh(), dropItemAwardReplies: lost, dropFirstGroundReply: "pickup" }),
        clients: any[] = [];
      try {
        const { NativeSession } = await source("/apps/desktop/session.ts"),
          { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
          profile = await readBundledLoginProfile(clientRoot);
        async function connect(create = false) {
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
          c.login("Audio", "TestPass");
          await until(() => c.snapshot().phase === "characters", "roster missing");
          if (create) {
            c.createCharacter("LootHero", 0);
            await until(() => c.snapshot().characters.length === 1, "create missing");
          }
          c.chooseCharacter(0);
          await until(() => c.snapshot().phase === "selected" && c.snapshot().inventory !== null, "entry missing");
          return c;
        }
        const c = await connect(true),
          packets: { p: Buffer; s: number | null }[] = [],
          recv = c.receive.bind(c),
          award = {
            source: 512,
            generation: 1,
            request: randomUUID(),
            drops: [
              {
                ...location,
                item: item(1, { level: 5, skill: 1, luck: 1, option: 4, excellent: 63 }),
                looter: reserved,
              },
              { ...location, money: 12345 },
              { ...location, x: 184, item: item(461), looter: null },
            ],
          },
          before = await f.db.withSchema("mu_runtime").table("item_serials");
        c.receive = (p: Uint8Array, s: number | null) => {
          packets.push({ p: Buffer.from(p), s });
          recv(p, s);
        };
        if (lost === 2) await assert.rejects(f.world.ground.awardItems(award));
        const result = await f.world.ground.awardItems(award);
        assert.equal(result.results[2], null);
        await until(() => c.snapshot().groundItems.length === 2, "awarded viewport missing");
        assert.equal(f.itemAwardAttempts.length, lost === 2 ? 3 : 2);
        for (const attempt of f.itemAwardAttempts) assert.deepEqual(attempt, f.itemAwardAttempts[0]);
        assert.equal((await f.db.withSchema("mu_runtime").table("item_serials")).length, before.length + 2);
        const encoded = Buffer.from(result.results[0].item, "hex"),
          serial = encoded.readUInt32BE(3),
          catalog = await readItemCatalog("");
        const firstItem = award.drops[0]!;
        assert.ok("item" in firstItem);
        assert.deepEqual(encoded, generatedItem(catalog.definitions.get(1)!, firstItem.item, serial));
        const rows = await f.db.withSchema("mu_runtime").table("ground_items").orderBy("slot");
        assert.equal(rows[0].owner_name, "LootHero");
        assert.equal(rows[1].owner_name, null);
        assert.equal((await auditItemLocations(f.db)).ok, true);
        assert.equal(f.world.ground.get(0, result.results[0].slot)!.key, result.results[0].key);
        for (let at = 0; at < 2; at++) {
          packets.length = 0;
          c.pickupItem(result.results[at].slot);
          await until(
            () => c.snapshot().itemPickup?.pending === false && c.snapshot().groundItems.length === 1 - at,
            "native pickup missing",
          );
          const response = packets.find(({ p }) => p[2] === 0x22)!;
          assert.equal(typeof response.s, "number");
          assert.ok(packets.indexOf(response) < packets.findIndex(({ p }) => p[0] === 0xc2 && p[3] === 0x21));
          if (at === 0) {
            const row = await f.db("Character").where("Name", "LootHero").first();
            assert.deepEqual(row.Inventory.subarray(response.p[3]! * 10, response.p[3]! * 10 + 10), encoded);
          } else assert.equal(response.p[3], 254);
        }
        const calls = f.itemAwardAttempts.length;
        assert.deepEqual(await f.world.ground.awardItems(award), result);
        assert.equal(f.itemAwardAttempts.length, calls);
        assert.equal(c.snapshot().groundItems.length, 0);
        const after = await f.db("Character").where("Name", "LootHero").first();
        assert.equal(after.Money, 12345);
        await f.restartGame(fresh());
        await connect();
        assert.deepEqual((await f.db("Character").where("Name", "LootHero").first()).Inventory, after.Inventory);
        assert.equal((await f.db.withSchema("mu_runtime").table("ground_items")).length, 0);
        assert.equal((await auditItemLocations(f.db)).ok, true);
      } finally {
        clients.forEach((c) => c.disconnect());
        await f.close();
      }
    },
  );
test(
  "queued mixed reward freezes nested item/looter fields and refuses unsupported input before SQL",
  { timeout: 30000 },
  async () => {
    const world = new World(
        new Map([[0, Buffer.alloc(65536)]]),
        () => 0,
        undefined,
        undefined,
        undefined,
        await readItemDefinitions("config/items"),
      ),
      f = await worldFixture({ world, dropItemAwardReplies: 1 });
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
          drops: [{ ...location, item: item(461), looter: { ...reserved }, extra: "ignored" }],
        },
        original = structuredClone(input),
        pending = world.ground.awardItems(input);
      input.drops[0]!.item.definition = 1;
      input.drops[0]!.looter.name = "Changed";
      release();
      await blocker;
      const result = await pending;
      assert.equal(Buffer.from(result.results[0].item, "hex")[0], 461 & 255);
      assert.equal((await f.db.withSchema("mu_runtime").table("ground_items").first()).owner_name, "LootHero");
      assert.deepEqual(await world.ground.awardItems(original), result);
      const attempts = f.itemAwardAttempts.length;
      for (const drops of [
        [{ ...location, item: item(1, { level: 16 }), looter: null }],
        [{ ...location, item: item(389), looter: null }],
        [{ ...location, item: item(1), money: 1, looter: null }],
        [{ ...location, item: item(1), looter: { account: "invalid_long", name: "LootHero" } }],
      ])
        await assert.rejects(world.ground.awardItems({ ...original, generation: 2, request: randomUUID(), drops }));
      assert.equal(f.itemAwardAttempts.length, attempts);
    } finally {
      await f.close();
    }
  },
);
test("world award rejects forged item bytes/serial/tail then reconciles the same owner without publishing them", async () => {
  const definitions = await readItemDefinitions("config/items"),
    world = new World(new Map([[0, Buffer.alloc(65536)]]), () => 0, undefined, undefined, undefined, definitions),
    q = item(1, { level: 5, excellent: 63 }),
    catalog = await readItemCatalog(""),
    valid = generatedItem(catalog.definitions.get(1)!, q, 12345);
  let snapshotCount = 0,
    response = valid.toString("hex");
  try {
    await world.ground.start(async (path) => {
      if (path === "ground-claim" || path === "ground-snapshot") {
        if (path === "ground-snapshot") snapshotCount++;
        return { revision: 0, now: 0, items: [] };
      }
      assert.equal(path, "ground-award-items");
      return { revision: 1, results: [{ ...location, key: randomUUID(), slot: 0, item: response, expiresAt: 120000 }] };
    }, randomUUID());
    for (const [at, replacement] of [
      [0, 2],
      [1, 0],
      [2, 0],
      [3, 0],
      [7, 0],
      [8, 1],
      [9, 1],
    ]) {
      const corrupt = Buffer.from(valid);
      corrupt[at!] = replacement!;
      if (corrupt.equals(valid)) {
        corrupt.writeUInt32BE(0, 3);
      }
      response = corrupt.toString("hex");
      await assert.rejects(
        world.ground.awardItems({
          source: snapshotCount,
          generation: 1,
          request: randomUUID(),
          drops: [{ ...location, item: q, looter: null }],
        }),
      );
      assert.equal(world.ground.get(0, 0), undefined);
      assert.equal(world.ground.available, true);
    }
    assert.equal(snapshotCount, 7);
  } finally {
    await world.close();
  }
});
test("world batch validates unique ground UUID, map-slot and minted serial before publication", async () => {
  const world = new World(
      new Map([[0, Buffer.alloc(65536)]]),
      () => 0,
      undefined,
      undefined,
      undefined,
      await readItemDefinitions("config/items"),
    ),
    catalog = await readItemCatalog(""),
    q = item(1);
  let duplicate = "key",
    snapshots = 0;
  try {
    await world.ground.start(async (path) => {
      if (path === "ground-claim" || path === "ground-snapshot") {
        if (path === "ground-snapshot") snapshots++;
        return { revision: 0, now: 0, items: [] };
      }
      const a = {
          ...location,
          key: randomUUID(),
          slot: 0,
          item: generatedItem(catalog.definitions.get(1)!, q, 12345).toString("hex"),
          expiresAt: 120000,
        },
        b = {
          ...a,
          key: randomUUID(),
          slot: 1,
          item: generatedItem(catalog.definitions.get(1)!, q, 12346).toString("hex"),
        };
      if (duplicate === "key") b.key = a.key;
      if (duplicate === "slot") b.slot = a.slot;
      if (duplicate === "serial") b.item = a.item;
      return { revision: 1, results: [a, b] };
    }, randomUUID());
    for (duplicate of ["key", "slot", "serial"]) {
      await assert.rejects(
        world.ground.awardItems({
          source: snapshots,
          generation: 1,
          request: randomUUID(),
          drops: Array.from({ length: 2 }, () => ({ ...location, item: q, looter: null })),
        }),
      );
      assert.equal(world.ground.get(0, 0), undefined);
      assert.equal(world.ground.get(0, 1), undefined);
    }
    assert.equal(snapshots, 3);
  } finally {
    await world.close();
  }
});
